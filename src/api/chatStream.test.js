import { TextDecoder, TextEncoder } from "util";
import { randomFillSync } from "crypto";
import { streamRoomMessage, stopRoomMessage } from "./chatStream";
import { chatErrorMessage } from "./chatApi";

const turn = { room: { id: 7 }, messages: [
  { id: 1, role: "user", text: "질문" }, { id: 2, role: "assistant", text: "검증된 답변 🎬" },
], catalogGrounded: true };
const event = (name, data) => `event:${name}\r\ndata:${JSON.stringify(data)}\r\n\r\n`;
const id = url => url.split("/").pop();
let readers;
beforeEach(() => {
  localStorage.setItem("token", "original-jwt"); readers = [];
  global.TextDecoder = TextDecoder; global.fetch = jest.fn();
  Object.defineProperty(window, "crypto", { configurable: true, value: { getRandomValues: randomFillSync } });
});
afterEach(() => { localStorage.clear(); jest.useRealTimers(); delete global.fetch; });
function response(text, fragment = 1) {
  const bytes = new TextEncoder().encode(text); let offset = 0;
  const reader = {
    read: jest.fn(async () => {
      if (offset === bytes.length) return { done: true };
      const value = bytes.slice(offset, offset += Math.min(fragment, bytes.length - offset));
      return { done: false, value };
    }), cancel: jest.fn(async () => {}), releaseLock: jest.fn(),
  };
  readers.push(reader);
  return { ok: true, headers: { get: () => "text/event-stream;charset=UTF-8" }, body: { getReader: () => reader } };
}

test("reads split CRLF/UTF-8 events, reports progress, returns only the completed turn", async () => {
  const progress = jest.fn();
  fetch.mockImplementation(async (url, options) => {
    expect(options.headers.Authorization).toBe("Bearer original-jwt");
    expect(options.method).toBe("POST"); expect(JSON.parse(options.body)).toEqual({ message: "질문" });
    return response(event("started", { requestId: id(url) }) + event("progress", { stage: "saving" })
      + event("heartbeat", {}) + event("completed", turn));
  });
  expect(await streamRoomMessage(7, "질문", undefined, progress)).toEqual(turn);
  expect(progress.mock.calls).toEqual([["generating"], ["saving"]]);
  expect(fetch).toHaveBeenCalledTimes(1); expect(readers[0].cancel).toHaveBeenCalledTimes(1);
});

test.each(["eof", "partial-completed", "invalid-id", "invalid-room", "invalid-json", "unknown", "oversized"])(
  "%s refuses incomplete/malformed output and never replays generation", async mode => {
    fetch.mockImplementation(async (url, options) => {
      if (options.method === "DELETE") return { ok: true };
      let text = event("started", { requestId: mode === "invalid-id" ? "other" : id(url) });
      if (mode === "partial-completed") text += event("progress", { stage: "saving" })
        + event("completed", turn).slice(0, -8);
      if (mode === "invalid-room") text += event("completed", { ...turn, room: { id: 8 } });
      if (mode === "invalid-json") text += "event:completed\ndata:{broken\n\n";
      if (mode === "unknown") text += event("unsafe", {});
      if (mode === "oversized") text += "x".repeat(512 * 1024 + 1);
      return response(text, 65536);
    });
    const code = { eof: "CHAT_STREAM_INCOMPLETE", "partial-completed": "CHAT_STREAM_INCOMPLETE", "invalid-id": "CHAT_STREAM_INVALID", "invalid-room": "CHAT_RESPONSE_INVALID",
      "invalid-json": "CHAT_STREAM_INVALID", unknown: "CHAT_STREAM_INVALID", oversized: "CHAT_STREAM_LIMIT" }[mode];
    await expect(streamRoomMessage(7, "질문")).rejects.toMatchObject({ code });
    expect(fetch.mock.calls.filter(([, options]) => options.method === "POST")).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  }
);

test.each(["text/html", "missing-body"])("%s distinguishes invalid responses from a transport failure", async mode => {
  fetch.mockImplementation(async (_url, options) => options.method === "DELETE" ? { ok: true }
    : { ok: true, headers: { get: () => mode === "text/html" ? "text/html" : "text/event-stream" }, body: mode === "missing-body" ? null : {} });
  let error;try { await streamRoomMessage(7, "질문"); } catch (failure) { error = failure; }
  expect(error.code).toBe("CHAT_STREAM_INVALID");expect(chatErrorMessage(error)).toContain("응답 형식");
  expect(chatErrorMessage(error)).not.toContain("연결 상태");expect(fetch.mock.calls.filter(([, o]) => o.method === "POST")).toHaveLength(1);
  expect(fetch.mock.calls.filter(([, o]) => o.method === "DELETE")).toHaveLength(1);
});

test.each([null, [], 5])("non-object event %j is rejected without exposing payload text", async payload => {
  fetch.mockImplementation(async (url, options) => options.method === "DELETE" ? { ok: true }
    : response(event("started", { requestId: id(url) }) + event("completed", payload), 65536));
  await expect(streamRoomMessage(7, "질문")).rejects.toMatchObject({ code: "CHAT_STREAM_INVALID" });
  expect(fetch.mock.calls.filter(([, o]) => o.method === "POST")).toHaveLength(1);
});

test("invalid UTF-8 is a response format failure and releases the reader", async () => {
  fetch.mockImplementation(async (url, options) => {
    if (options.method === "DELETE") return { ok: true };
    const result = response(event("started", { requestId: id(url) }), 65536);
    readers[0].read.mockResolvedValueOnce({ done: false, value: Uint8Array.of(255) });return result;
  });
  await expect(streamRoomMessage(7, "질문")).rejects.toMatchObject({ code: "CHAT_STREAM_INVALID" });
  expect(readers[0].cancel).toHaveBeenCalledTimes(1);expect(readers[0].releaseLock).toHaveBeenCalledTimes(1);
});

test("a rejected read after saving leaves storage outcome unknown and never retries generation", async () => {
  fetch.mockImplementation(async (url, options) => {
    if (options.method === "DELETE") return { ok: true };
    const result = response(event("started", { requestId: id(url) }) + event("progress", { stage: "saving" }), 65536);
    const read = readers[0].read;read.mockImplementationOnce(read.getMockImplementation()).mockRejectedValue(new TypeError("PRIVATE READER DETAIL"));return result;
  });
  let error;try { await streamRoomMessage(7, "질문"); } catch (failure) { error = failure; }
  expect(error.code).toBe("CHAT_STREAM_INTERRUPTED");expect(chatErrorMessage(error)).toContain("저장 여부는 대화 기록");expect(chatErrorMessage(error)).not.toContain("PRIVATE");
  expect(fetch.mock.calls.filter(([, o]) => o.method === "POST")).toHaveLength(1);expect(readers[0].releaseLock).toHaveBeenCalledTimes(1);
});

test("a rejected fetch keeps the cause unconfirmed, cancels once and retains login", async () => {
  fetch.mockImplementation(async (_url, options) => {
    if (options.method === "DELETE") return { ok: true };throw new TypeError("PRIVATE TRANSPORT DETAIL");
  });
  let error;try { await streamRoomMessage(7, "질문"); } catch (failure) { error = failure; }
  expect(error.code).toBe("CHAT_CONNECTION_UNCONFIRMED");expect(chatErrorMessage(error)).toContain("원인은 아직 확인되지 않았습니다");
  expect(chatErrorMessage(error)).not.toContain("PRIVATE");expect(localStorage.getItem("token")).toBe("original-jwt");
  expect(fetch.mock.calls.map(([, o]) => o.method)).toEqual(["POST", "DELETE"]);
});

test.each([429, 500, 502, 503, 504])("SSE error %s becomes safe UI feedback without retry", async status => {
  fetch.mockImplementation(async url => response(event("started", { requestId: id(url) })
    + event("error", { status, code: "AI_ERROR", message: "PRIVATE PROVIDER BODY" })));
  let error;
  try { await streamRoomMessage(7, "질문"); } catch (failure) { error = failure; }
  expect(error.response.status).toBe(status); expect(chatErrorMessage(error)).not.toContain("PRIVATE");
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each([false, true])("HTTP 401 expires only the credential used by that request (switched=%s)", async switched => {
  const expired = jest.fn(); window.addEventListener("auth:expired", expired);
  fetch.mockImplementation(async () => {
    if (switched) localStorage.setItem("token", "new-account");
    return { ok: false, status: 401 };
  });
  try {
    await expect(streamRoomMessage(7, "질문")).rejects.toMatchObject({ response: { status: 401 } });
    expect(localStorage.getItem("token")).toBe(switched ? "new-account" : null);
    expect(expired).toHaveBeenCalledTimes(switched ? 0 : 1);
  } finally { window.removeEventListener("auth:expired", expired); }
});

function waitingStream() {
  fetch.mockImplementation(async (url, options) => {
    if (options.method === "DELETE") return { ok: true };
    const r = response(event("started", { requestId: id(url) }), 65536);
    const read = readers[0].read;
    read.mockImplementationOnce(read.getMockImplementation()).mockImplementation(() => new Promise((_, reject) => {
      options.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));
    return r;
  });
}
test("abort reaches the server once with the original JWT after an account switch", async () => {
  waitingStream(); const controller = new AbortController(); let started;
  const ready = new Promise(resolve => { started = resolve; });
  const pending = streamRoomMessage(7, "질문", controller.signal, started);
  await ready; await Promise.resolve();
  localStorage.setItem("token", "new-jwt"); controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][0]).toBe(fetch.mock.calls[0][0]);
  expect(fetch.mock.calls[1][1]).toMatchObject({ method: "DELETE", headers: { Authorization: "Bearer original-jwt" } });
  expect(localStorage.getItem("token")).toBe("new-jwt");
});
test("client deadline cancels the server and never reconnects", async () => {
  jest.useFakeTimers(); waitingStream(); let started;
  const ready = new Promise(resolve => { started = resolve; });
  const pending = streamRoomMessage(7, "질문", undefined, started);
  const rejected = expect(pending).rejects.toMatchObject({ code: "ECONNABORTED" });
  await ready; await Promise.resolve(); jest.advanceTimersByTime(65000);
  await rejected; expect(fetch).toHaveBeenCalledTimes(2);
});

test("cancellation before response headers still sends the server request ID", async () => {
  fetch.mockImplementation((url, options) => options.method === "DELETE" ? Promise.resolve({ ok: true })
    : new Promise((_, reject) => options.signal.addEventListener("abort", () =>
      reject(new DOMException("Aborted", "AbortError")), { once: true })));
  const controller = new AbortController();
  const pending = streamRoomMessage(7, "질문", controller.signal);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][0]).toBe(fetch.mock.calls[0][0]);
});

describe("request diagnostics", () => {
  let info;
  beforeEach(() => { info = jest.spyOn(console, "info").mockImplementation(() => {}); });
  afterEach(() => info.mockRestore());

  test.each(["deadline", "stop"])("before headers: %s", async mode => {
    jest.useFakeTimers();
    fetch.mockImplementation((url, options) => options.method === "DELETE" ? Promise.resolve({})
      : new Promise((_, reject) => options.signal.addEventListener("abort", () =>
        reject(new DOMException("PRIVATE", "AbortError")))));
    const controller = new AbortController();
    const pending = streamRoomMessage(7, "PRIVATE", controller.signal);
    if (mode === "deadline") jest.advanceTimersByTime(65000);
    else stopRoomMessage(controller);
    await expect(pending).rejects.toBeDefined();
    expect(info).toHaveBeenCalledWith("CHAT_STREAM", expect.objectContaining({
      requestId: id(fetch.mock.calls[0][0]), headersMs: null, firstEventMs: null,
      outcome: mode === "deadline" ? "CLIENT_DEADLINE" : "USER_STOP",
    }));
  });

  test.each(["AI_TIMEOUT", "PRIVATE", "eof"])("delayed first event then %s", async code => {
    const now = jest.spyOn(performance, "now").mockReturnValue(0);
    try {
      fetch.mockImplementation(async (url, options) => {
        if (options.method === "DELETE") return {};
        const result = response(event("started", { requestId: id(url) }) +
          (code === "eof" ? "" : event("error", { status: 504, code, text: "PRIVATE" })), 65536);
        const read = readers[0].read;
        const original = read.getMockImplementation();
        read.mockImplementationOnce(() => { now.mockReturnValue(64999); return original(); });
        return { ...result, status: 200 };
      });
      await expect(streamRoomMessage(7, "PRIVATE")).rejects.toBeDefined();
      expect(info).toHaveBeenCalledWith("CHAT_STREAM", expect.objectContaining({
        headersMs: 0, firstEventMs: 64999, httpStatus: 200, lastEvent: code === "eof" ? "started" : "error",
        outcome: { AI_TIMEOUT: "AI_TIMEOUT", PRIVATE: "SERVER_ERROR", eof: "CHAT_STREAM_INCOMPLETE" }[code],
      }));
      expect(JSON.stringify(info.mock.calls)).not.toMatch(/PRIVATE|original-jwt/);
    } finally { now.mockRestore(); }
  });
});
