import axiosInstance from "./axiosInstance";
import { chatClientError } from "./chatApi";

// DELETE is also used for transport cleanup. Only the stop button marks a user action.
const userStops = new WeakSet();
export function stopRoomMessage(controller) {
  userStops.add(controller.signal);
  controller.abort();
}

const clock = () => typeof performance === "undefined" ? Date.now() : performance.now();

const failure = (status, code) => Object.assign(new Error("Chat stream failed"), {
  response: { status, data: { code } },
});

function requestId() {
  const bytes = window.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// POST + Bearer JWT, with no automatic replay/reconnection of a billable request.
export async function streamRoomMessage(roomId, message, signal, onProgress = () => {}) {
  const token = localStorage.getItem("token");
  const id = requestId();
  const start = clock();
  const elapsed = () => Math.round(clock() - start);
  let headersMs = null, firstEventMs = null, httpStatus = null, lastEvent = null, stage = null;
  let outcome = "COMPLETED";
  const base = axiosInstance.defaults.baseURL.replace(/\/$/, "");
  const url = `${base}/api/chat/rooms/${roomId}/streams/${id}`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const controller = new AbortController();
  let reader, requested = false, started = false, terminal = false, cancelSent = false, timedOut = false, cancellation;
  const cancelServer = () => {
    if (!requested || terminal || cancelSent) return;
    cancelSent = true;
    // Use the credential captured for this turn, even after an account switch.
    const timeout = new AbortController();
    const deadline = setTimeout(() => timeout.abort(), 5000);
    cancellation = fetch(url, { method: "DELETE", headers, keepalive: true, signal: timeout.signal })
      .catch(() => {}).finally(() => clearTimeout(deadline));
  };
  const abort = () => { cancelServer(); controller.abort(); };
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => { timedOut = true; abort(); }, 65000);
  try {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    requested = true;
    let response;
    try {
      response = await fetch(url, {
        method: "POST", headers, body: JSON.stringify({ message }), signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted || error?.name === "AbortError") throw error;
      throw chatClientError("CHAT_CONNECTION_UNCONFIRMED");
    }
    headersMs = elapsed();
    if (Number.isInteger(response.status) && response.status >= 100 && response.status <= 599)
      httpStatus = response.status;
    if (!response.ok) {
      terminal = true;
      if (response.status === 401 && token && localStorage.getItem("token") === token) {
        localStorage.removeItem("token");
        window.dispatchEvent(new CustomEvent("auth:expired", { detail: { status: 401 } }));
      }
      // Pre-stream errors are bounded and only the known conflict code affects feedback.
      let code;
      if (response.status === 409) {
        try { code = (await response.json()).code; } catch (_) { /* safe generic conflict */ }
      }
      throw failure(response.status, code);
    }
    if (!response.headers.get("content-type")?.includes("text/event-stream") || !response.body)
      throw chatClientError("CHAT_STREAM_INVALID");
    reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let pending = "", size = 0;
    while (true) {
      let chunk;
      try { chunk = await reader.read(); }
      catch (error) {
        if (controller.signal.aborted || error?.name === "AbortError") throw error;
        throw chatClientError("CHAT_STREAM_INTERRUPTED");
      }
      const { value, done } = chunk;
      if (done) throw chatClientError("CHAT_STREAM_INCOMPLETE");
      size += value.byteLength;
      if (size > 1024 * 1024) throw chatClientError("CHAT_STREAM_LIMIT");
      try { pending += decoder.decode(value, { stream: true }); }
      catch (_) { throw chatClientError("CHAT_STREAM_INVALID"); }
      let boundary;
      // CRLF and LF framing, including delimiters split across network chunks.
      while ((boundary = /\r?\n\r?\n/.exec(pending))) {
        const frame = pending.slice(0, boundary.index);
        if (frame.length > 512 * 1024) throw chatClientError("CHAT_STREAM_LIMIT");
        pending = pending.slice(boundary.index + boundary[0].length);
        let event = "message";
        const data = [];
        for (const line of frame.split(/\r?\n/)) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        }
        if (!data.length) continue;
        if (firstEventMs === null) firstEventMs = elapsed();
        lastEvent = ["started", "progress", "heartbeat", "completed", "cancelled", "error"].includes(event)
          ? event : "unknown";
        let payload;
        try { payload = JSON.parse(data.join("\n")); }
        catch (_) { throw chatClientError("CHAT_STREAM_INVALID"); }
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw chatClientError("CHAT_STREAM_INVALID");
        if (event === "started") {
          if (started || payload.requestId !== id) throw chatClientError("CHAT_STREAM_INVALID");
          started = true;
          if (controller.signal.aborted) cancelServer();
          onProgress("generating");
        } else if (!started) throw chatClientError("CHAT_STREAM_INVALID");
        else if (event === "progress") {
          if (["generating", "saving"].includes(payload.stage)) { stage = payload.stage; onProgress(stage); }
        } else if (event === "completed") {
          if (payload.room?.id !== roomId || !Array.isArray(payload.messages) || payload.messages.length !== 2
              || payload.messages[0]?.role !== "user" || payload.messages[1]?.role !== "assistant"
              || payload.messages.some(item => typeof item.text !== "string")) throw chatClientError("CHAT_RESPONSE_INVALID");
          terminal = true;
          return payload;
        } else if (event === "cancelled") {
          terminal = true;
          throw new DOMException("Cancelled", "AbortError");
        } else if (event === "error") {
          terminal = true;
          throw failure(Number.isInteger(payload.status) ? payload.status : 502, payload.code);
        } else if (event !== "heartbeat") throw chatClientError("CHAT_STREAM_INVALID");
      }
      if (pending.length > 512 * 1024) throw chatClientError("CHAT_STREAM_LIMIT");
    }
  } catch (error) {
    const code = error?.response?.data?.code ?? error?.code;
    if (timedOut) outcome = "CLIENT_DEADLINE";
    else if (signal?.aborted) outcome = userStops.has(signal) ? "USER_STOP" : "CLIENT_ABORT";
    else if (lastEvent === "cancelled") outcome = "SERVER_CANCELLED";
    else if (["CHAT_STREAM_INCOMPLETE", "CHAT_STREAM_INTERRUPTED", "CHAT_STREAM_INVALID",
      "CHAT_STREAM_LIMIT", "CHAT_RESPONSE_INVALID", "CHAT_CONNECTION_UNCONFIRMED", "AI_TIMEOUT",
      "AI_BUSY", "AI_INVALID_RESPONSE", "AI_UNAVAILABLE", "CHAT_STORAGE_ERROR", "CHAT_CHANGED",
      "CHAT_LIMIT", "CHAT_ROOM_NOT_FOUND"].includes(code)) outcome = code;
    else outcome = terminal ? "SERVER_ERROR" : "INTERRUPTED";
    if (timedOut) throw Object.assign(new Error("Chat timeout"), { code: "ECONNABORTED" });
    throw error;
  } finally {
    clearTimeout(timer); signal?.removeEventListener("abort", abort);
    // Measure before DELETE cleanup. Never emit the URL, payload, exception or arbitrary server strings.
    try {
      console.info("CHAT_STREAM", { requestId: id, elapsedMs: elapsed(), headersMs, firstEventMs,
        httpStatus, lastEvent, stage, outcome });
    } catch (_) { /* Diagnostic output is optional. */ }
    cancelServer();
    if (reader) { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    await cancellation;
  }
}
