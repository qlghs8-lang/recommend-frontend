import axiosInstance from "./axiosInstance";

export const CHAT_MAX_INPUT_CHARS = 2000;

const options = signal => ({ signal, timeout: 65000 });
// Client-observed failures only; never attach raw payloads, credentials or provider exceptions.
export const chatClientError = code => Object.assign(new Error(
  code === "CHAT_RESPONSE_INVALID" ? "Invalid chat response" : "Chat stream failed"
), { code });
export async function listChatRooms(signal, before) {
  return (await axiosInstance.get("/api/chat/rooms", { ...options(signal), params: { before } })).data;
}
export async function createChatRoom(signal) {
  return (await axiosInstance.post("/api/chat/rooms", undefined, options(signal))).data;
}
export async function loadChatHistory(roomId, signal, before) {
  return (await axiosInstance.get(`/api/chat/rooms/${roomId}/messages`,
    { ...options(signal), params: { before } })).data;
}
export async function sendRoomMessage(roomId, message, signal) {
  const { data } = await axiosInstance.post(`/api/chat/rooms/${roomId}/messages`, { message }, options(signal));
  if (!Array.isArray(data?.messages) || data.messages.length !== 2
      || data.messages[0]?.role !== "user" || data.messages[1]?.role !== "assistant"
      || data.messages.some(item => typeof item.text !== "string") || !data.room?.id) {
    throw chatClientError("CHAT_RESPONSE_INVALID");
  }
  return data;
}
export async function deleteChatRoom(roomId, signal) {
  await axiosInstance.delete(`/api/chat/rooms/${roomId}`, options(signal));
}

export async function sendChatMessage(message, signal) {
  const { data } = await axiosInstance.post(
    "/api/chat/messages",
    { message },
    // Longer than the backend's maximum configurable generation deadline (60s).
    { signal, timeout: 65000 }
  );
  if (typeof data?.message !== "string" || !data.message.trim()
      || typeof data.catalogGrounded !== "boolean") {
    throw chatClientError("CHAT_RESPONSE_INVALID");
  }
  return data;
}

export function chatErrorMessage(error) {
  // Never display arbitrary response bodies, stack traces or provider details.
  switch (error?.response?.status) {
    case 400: return "메시지 형식 또는 길이를 확인해 주세요.";
    case 401: return "세션이 만료되었습니다. 다시 로그인해 주세요.";
    case 403: return "채팅을 사용할 권한이 없습니다.";
    case 404: return "대화방을 찾을 수 없습니다. 대화 목록을 새로고침해 주세요.";
    case 409:
      if (error?.response?.data?.code === "CHAT_LIMIT")
        return "대화 저장 한도에 도달했습니다. 새 대화를 시작하거나 이전 대화방을 삭제해 주세요.";
      if (error?.response?.data?.code === "CHAT_CHANGED")
        return "다른 요청으로 대화가 변경되었습니다. 대화 목록에서 현재 방을 다시 선택해 주세요.";
      return "대화 요청을 처리하지 못했습니다. 기록을 확인한 뒤 다시 시도해 주세요.";
    case 500: return "대화를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.";
    case 429: return "요청이 많습니다. 1분 후 다시 전송해 주세요.";
    case 502: return "완성된 답변을 받지 못했습니다. 잠시 후 다시 전송해 주세요.";
    case 503: return "지금은 AI 채팅을 이용할 수 없습니다. 잠시 후 다시 시도해 주세요.";
    case 504: return "답변 대기 시간이 초과되었습니다. 잠시 후 다시 전송해 주세요.";
    default:
      switch (error?.code) {
        case "ECONNABORTED": return "답변 대기 시간이 초과되었습니다. 잠시 후 다시 전송해 주세요.";
        case "CHAT_RESPONSE_INVALID":
        case "CHAT_STREAM_INVALID": return "서버 응답 형식을 확인할 수 없습니다. 대화 기록을 먼저 확인해 주세요.";
        case "CHAT_STREAM_INCOMPLETE":
        case "CHAT_STREAM_INTERRUPTED": return "완료된 답변을 확인하기 전에 전송이 중단됐습니다. 저장 여부는 대화 기록에서 확인해 주세요.";
        case "CHAT_STREAM_LIMIT": return "답변 전송이 허용된 크기를 넘어 중단됐습니다. 대화 기록을 먼저 확인해 주세요.";
        case "ERR_NETWORK":
        case "CHAT_CONNECTION_UNCONFIRMED": return "서버와의 통신을 완료하지 못했습니다. 원인은 아직 확인되지 않았습니다. 대화 기록을 확인한 뒤 다시 시도해 주세요.";
        default: return "대화 요청을 완료하지 못했습니다. 대화 기록을 확인한 뒤 다시 시도해 주세요.";
      }
  }
}
