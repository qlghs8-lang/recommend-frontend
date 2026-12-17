import axiosInstance from "./axiosInstance";
import { chatErrorMessage, sendChatMessage, listChatRooms, createChatRoom, loadChatHistory,
  sendRoomMessage, deleteChatRoom } from "./chatApi";

const originalAdapter = axiosInstance.defaults.adapter;
beforeEach(() => localStorage.setItem("token", "test-jwt"));
afterEach(() => {
  axiosInstance.defaults.adapter = originalAdapter;
  localStorage.clear();
});

test("posts only the current message with JWT, deadline and abort signal", async () => {
  const signal = new AbortController().signal;
  const data = { message: "안녕하세요", catalogGrounded: false, usage: { totalTokens: 10 } };
  axiosInstance.defaults.adapter = jest.fn(config => {
    expect(config.url).toBe("/api/chat/messages");
    expect(config.method).toBe("post");
    expect(JSON.parse(config.data)).toEqual({ message: "질문" });
    expect(config.headers.Authorization).toBe("Bearer test-jwt");
    expect(config.signal).toBe(signal);
    expect(config.timeout).toBe(65000);
    return Promise.resolve({ data, status: 200, config });
  });
  expect(await sendChatMessage("질문", signal)).toEqual(data);
  expect(axiosInstance.defaults.adapter).toHaveBeenCalledTimes(1);
});

test.each([400, 403, 429, 502, 503, 504])("HTTP %s is safe, preserves login and is never retried", async status => {
  axiosInstance.defaults.adapter = jest.fn(config => Promise.reject({
    config, response: { status, data: { message: "PRIVATE PROVIDER BODY" } },
  }));
  let failure;
  try { await sendChatMessage("질문"); } catch (error) { failure = error; }
  expect(failure.response.status).toBe(status);
  expect(chatErrorMessage(failure)).not.toContain("PRIVATE PROVIDER BODY");
  expect(localStorage.getItem("token")).toBe("test-jwt");
  expect(axiosInstance.defaults.adapter).toHaveBeenCalledTimes(1);
});

test("chat 401 uses the existing session expiry event", async () => {
  const expired = jest.fn();
  window.addEventListener("auth:expired", expired);
  try {
    axiosInstance.defaults.adapter = config => Promise.reject({ config, response: { status: 401 } });
    await expect(sendChatMessage("질문")).rejects.toBeDefined();
    expect(localStorage.getItem("token")).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
  } finally {
    window.removeEventListener("auth:expired", expired);
  }
});

test.each([{}, { message: " " }, { message: "ok", catalogGrounded: "false" }])(
  "rejects malformed success responses: %j", async data => {
    axiosInstance.defaults.adapter = config => Promise.resolve({ config, status: 200, data });
    await expect(sendChatMessage("질문")).rejects.toThrow("Invalid chat response");
  }
);

test("network and client timeout errors use safe feedback", () => {
  expect(chatErrorMessage(new Error("private"))).toContain("대화 요청을 완료하지 못했습니다");
  expect(chatErrorMessage(new Error("private"))).not.toContain("private");
  expect(chatErrorMessage({ code: "ERR_NETWORK" })).toContain("원인은 아직 확인되지 않았습니다");
  expect(chatErrorMessage({ code: "ECONNABORTED" })).toContain("시간이 초과");
});

test("malformed successful turns are protocol failures and retain no response body in feedback", async () => {
  axiosInstance.defaults.adapter = jest.fn(config => Promise.resolve({ config, status: 200, data: { message: "PRIVATE RESPONSE BODY" } }));
  let error;
  try { await sendRoomMessage(7, "질문"); } catch (failure) { error = failure; }
  expect(error.code).toBe("CHAT_RESPONSE_INVALID");
  expect(chatErrorMessage(error)).toContain("응답 형식");expect(chatErrorMessage(error)).not.toContain("PRIVATE");
  expect(axiosInstance.defaults.adapter).toHaveBeenCalledTimes(1);expect(localStorage.getItem("token")).toBe("test-jwt");
});

test("known HTTP status retains precedence over an unrelated local error label", () => {
  const error = { code: "CHAT_CONNECTION_UNCONFIRMED", response: { status: 429, data: { message: "PRIVATE" } } };
  expect(chatErrorMessage(error)).toContain("요청이 많습니다");expect(chatErrorMessage(error)).not.toContain("PRIVATE");
  expect(chatErrorMessage(error)).not.toContain("원인은 아직");
});

test("only an explicit CHAT_CHANGED response is described as another request", () => {
  const error = data => ({ response: { status: 409, data } });
  expect(chatErrorMessage(error({ code: "CHAT_CHANGED" }))).toContain("다른 요청으로");
  expect(chatErrorMessage(error({ code: "CHAT_LIMIT" }))).toContain("저장 한도");
  for (const data of [undefined, "기존 데이터와 충돌하는 요청입니다.", { code: "OTHER", message: "PRIVATE" }]) {
    expect(chatErrorMessage(error(data))).not.toContain("다른 요청으로");
    expect(chatErrorMessage(error(data))).not.toContain("PRIVATE");
  }
  expect(chatErrorMessage({ response: { status: 500, data: "PRIVATE SQL" } })).toContain("저장하지 못했습니다");
});

test("persistent APIs use JWT and server cursors without client history or user IDs", async () => {
  const signal = new AbortController().signal;
  const turn = { room: { id: 7 }, messages: [
    { id: 1, role: "user", text: "질문" }, { id: 2, role: "assistant", text: "답변" },
  ], catalogGrounded: false };
  const calls = [];
  axiosInstance.defaults.adapter = config => {
    calls.push(config);
    expect(config.headers.Authorization).toBe("Bearer test-jwt");
    expect(config.signal).toBe(signal); expect(config.timeout).toBe(65000);
    return Promise.resolve({ config, status: 200, data: config.url.endsWith("/messages") && config.method === "post" ? turn : {} });
  };
  await listChatRooms(signal, 11); await createChatRoom(signal);
  await loadChatHistory(7, signal, 21); expect(await sendRoomMessage(7, "질문", signal)).toEqual(turn);
  await deleteChatRoom(7, signal);
  expect(calls.map(c => [c.method, c.url])).toEqual([
    ["get", "/api/chat/rooms"], ["post", "/api/chat/rooms"], ["get", "/api/chat/rooms/7/messages"],
    ["post", "/api/chat/rooms/7/messages"], ["delete", "/api/chat/rooms/7"],
  ]);
  expect(calls[0].params).toEqual({ before: 11 }); expect(calls[2].params).toEqual({ before: 21 });
  expect(JSON.parse(calls[3].data)).toEqual({ message: "질문" });
});
