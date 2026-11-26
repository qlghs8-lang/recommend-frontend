import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ChatPage from "./ChatPage";
import { listChatRooms, createChatRoom, loadChatHistory, sendRoomMessage, deleteChatRoom } from "../api/chatApi";
import { getContentDetail } from "../api/contentApi";
import { interactionApi } from "../api/interactionApi";

jest.mock("../api/contentApi", () => ({ getContentDetail: jest.fn() }));
jest.mock("../api/interactionApi", () => ({ interactionApi: { view: jest.fn(), state: jest.fn() } }));

jest.mock("../api/chatApi", () => ({
  ...jest.requireActual("../api/chatApi"), listChatRooms: jest.fn(), createChatRoom: jest.fn(),
  loadChatHistory: jest.fn(), sendRoomMessage: jest.fn(), deleteChatRoom: jest.fn(),
}));
const room = { id: 7, title: "첫 대화", messageCount: 0 };
const history = (messages = [], selected = room, more = false) => ({
  room: selected, messages, hasMore: more, nextBefore: more ? messages[0].id : null,
});
const turn = text => ({ room: { ...room, title: "질문", messageCount: 2 }, messages: [
  { id: 1, role: "user", text: "질문" }, { id: 2, role: "assistant", text },
], catalogGrounded: false });
const renderPage = (url = "/chat") => render(<MemoryRouter initialEntries={[url]}><ChatPage /></MemoryRouter>);
const input = () => screen.getByRole("textbox", { name: "메시지" });
const type = text => fireEvent.change(input(), { target: { value: text } });
const submit = () => fireEvent.submit(screen.getByRole("form", { name: "메시지 전송" }));
const ready = async () => waitFor(() => expect(input()).toBeEnabled());
function deferReply() {
  let resolve, reject;
  sendRoomMessage.mockImplementationOnce(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
  return { resolve: value => resolve(value), reject: value => reject(value) };
}
beforeEach(() => {
  jest.resetAllMocks(); localStorage.clear(); sessionStorage.clear();
  localStorage.setItem("token", "test-jwt");
  listChatRooms.mockResolvedValue({ rooms: [room], hasMore: false });
  loadChatHistory.mockResolvedValue(history());
  getContentDetail.mockResolvedValue({ id: 42, title: "추천 작품", overview: "상세 줄거리" });
  interactionApi.view.mockResolvedValue({ data: {} });
  interactionApi.state.mockResolvedValue({ data: { liked: false, disliked: false, bookmarked: false } });
});

test.each(["history", "send"])("%s cards open shared detail without changing the draft or sending AI requests", async source => {
  const answer = { id: 2, role: "assistant", text: "추천 답변", contents: [{ id: 42, title: "추천 작품", type: "MOVIE" }] };
  if (source === "history") loadChatHistory.mockResolvedValueOnce(history([answer]));
  else sendRoomMessage.mockResolvedValueOnce({ ...turn("추천 답변"), messages: [answer] });
  renderPage(); await ready();
  if (source === "send") { type("질문"); submit(); await screen.findByText("추천 답변"); }
  type("유지할 초안");
  const trigger = screen.getByRole("button", { name: "추천 작품 상세 보기" });
  trigger.focus(); fireEvent.click(trigger);
  expect(await screen.findByText("상세 줄거리")).toBeInTheDocument();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(trigger).toHaveFocus(); expect(input()).toHaveValue("유지할 초안");
  expect(sendRoomMessage).toHaveBeenCalledTimes(source === "send" ? 1 : 0);
});

test("switching rooms aborts an open detail and ignores its late response", async () => {
  let finish;
  getContentDetail.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const second = { ...room, id: 8, title: "다른 방" };
  listChatRooms.mockResolvedValueOnce({ rooms: [room, second], hasMore: false });
  loadChatHistory.mockResolvedValueOnce(history([{ id: 1, role: "assistant", text: "추천", contents: [{ id: 42, title: "추천 작품" }] }]))
    .mockResolvedValueOnce(history([], second));
  renderPage(); await ready(); fireEvent.click(screen.getByRole("button", { name: "추천 작품 상세 보기" }));
  const signal = getContentDetail.mock.calls[0][1];
  fireEvent.click(screen.getByRole("button", { name: "다른 방" })); await ready();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); expect(signal.aborted).toBe(true);
  await act(async () => finish({ id: 42, title: "늦은 제목", overview: "늦은 정보" }));
  expect(screen.queryByText("늦은 정보")).not.toBeInTheDocument();
  expect(interactionApi.view).not.toHaveBeenCalled();
});

test("legacy text and invalid or user-owned card fields never fabricate recommendation links", async () => {
  loadChatHistory.mockResolvedValueOnce(history([
    { id: 1, role: "user", text: "추천 작품 ID 42", contents: [{ id: 42, title: "사용자 작품" }] },
    { id: 2, role: "assistant", text: "제목만 있는 기존 답변" },
    { id: 3, role: "assistant", text: "잘못된 카드", contents: [{ id: -1, title: "오류" }, { id: 3, title: " " }] },
  ]));
  renderPage(); await ready(); expect(screen.queryByRole("button", { name: /상세 보기/ })).not.toBeInTheDocument();
});

test("restores server messages on mount and remount; scope and safe sample remain visible", async () => {
  loadChatHistory.mockResolvedValue(history([{ id: 10, role: "assistant", text: "저장된 답변" }]));
  const view = renderPage("/chat?room=7"); await ready();
  expect(screen.getByText("저장된 답변")).toBeInTheDocument();
  expect(screen.getByText(/계정에 저장/)).toBeInTheDocument();
  expect(screen.getByText(/현재 카탈로그에서 검색한 작품을 바탕/)).toBeInTheDocument();
  expect(loadChatHistory).toHaveBeenCalledWith("7", expect.any(AbortSignal));
  view.unmount(); renderPage(); await ready();
  expect(screen.getByText("저장된 답변")).toBeInTheDocument();
  expect(sendRoomMessage).not.toHaveBeenCalled();
});

test("creates a room explicitly and switches rooms without mixing their histories", async () => {
  listChatRooms.mockResolvedValueOnce({ rooms: [], hasMore: false });
  createChatRoom.mockResolvedValue(room);
  renderPage(); await screen.findByText(/저장된 대화가 없습니다/);
  expect(input()).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "새 대화" })); await ready();
  expect(createChatRoom).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "따뜻한 분위기의 영화를 추천해 줘." }));
  expect(input()).toHaveValue("따뜻한 분위기의 영화를 추천해 줘.");
  const second = { ...room, id: 8, title: "둘째 방" };
  listChatRooms.mockResolvedValueOnce({ rooms: [second, room], hasMore: false });
  fireEvent.click(screen.getByRole("button", { name: "대화 목록 새로고침" })); await ready();
  loadChatHistory.mockResolvedValueOnce(history([{ id: 21, role: "assistant", text: "둘째 기록" }], second));
  fireEvent.click(screen.getByRole("button", { name: "둘째 방" })); await ready();
  expect(screen.getByText("둘째 기록")).toBeInTheDocument();
  expect(input()).toHaveValue("");
  // Query-string updates must not trigger another bootstrap fetch.
  expect(listChatRooms).toHaveBeenCalledTimes(2);
});

test("sends room ID and current question only, blocks duplicates, renders text safely", async () => {
  const pending = deferReply(); const { container } = renderPage(); await ready();
  type("  질문  "); submit(); submit();
  expect(sendRoomMessage).toHaveBeenCalledTimes(1);
  expect(sendRoomMessage).toHaveBeenCalledWith(7, "질문", expect.any(AbortSignal));
  expect(input()).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("답변을 작성");
  const markup = '<img src=x onerror="alert(1)">\n안녕하세요';
  await act(async () => pending.resolve(turn(markup)));
  expect(within(screen.getByRole("list", { name: "메시지 목록" })).getAllByRole("listitem")).toHaveLength(2);
  expect(container.querySelector(".chat-message--assistant p").textContent).toBe(markup);
  expect(container.querySelector(".chat-message img")).toBeNull();
  expect(input()).toHaveValue(""); expect(input()).toHaveFocus();
  expect(localStorage.length).toBe(1); expect(sessionStorage.length).toBe(0);
  expect(listChatRooms).toHaveBeenCalledTimes(1);
});

test("blocks blank and oversized input, preserves Enter and Korean IME behavior", async () => {
  sendRoomMessage.mockResolvedValue(turn("완료")); renderPage(); await ready();
  type(" \n "); submit(); type("x".repeat(2001)); submit();
  expect(sendRoomMessage).not.toHaveBeenCalled();
  expect(input()).toHaveAttribute("maxlength", "2000");
  type("질문"); fireEvent.keyDown(input(), { key: "Enter" });
  fireEvent.compositionStart(input()); fireEvent.keyDown(input(), { key: "Enter", ctrlKey: true });
  expect(sendRoomMessage).not.toHaveBeenCalled();
  fireEvent.compositionEnd(input()); fireEvent.keyDown(input(), { key: "Enter", ctrlKey: true });
  await screen.findByText("완료"); expect(sendRoomMessage).toHaveBeenCalledTimes(1);
});

test.each([[400, "형식 또는 길이"], [409, "처리하지 못했습니다"], [429, "1분 후"],
  [502, "완성된 답변"], [503, "이용할 수 없습니다"], [504, "시간이 초과"]])(
  "HTTP %s preserves the draft and avoids storing an incomplete pair in the UI", async (status, feedback) => {
    sendRoomMessage.mockRejectedValueOnce({ response: { status, data: { message: "PRIVATE BODY" } } });
    renderPage(); await ready(); type("질문"); submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(feedback);
    expect(screen.getByRole("alert")).not.toHaveTextContent("PRIVATE BODY");
    expect(input()).toHaveValue("질문");
    expect(within(screen.getByRole("list", { name: "메시지 목록" })).queryAllByRole("listitem")).toHaveLength(0);
    expect(sendRoomMessage).toHaveBeenCalledTimes(1);
  }
);

test("reselecting a changed room preserves the unsent draft", async () => {
  sendRoomMessage.mockRejectedValueOnce({ response: { status: 409, data: { code: "CHAT_CHANGED" } } });
  renderPage(); await ready(); type("보존할 질문"); submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("다른 요청으로");
  fireEvent.click(screen.getByRole("button", { name: "첫 대화" })); await ready();
  expect(input()).toHaveValue("보존할 질문");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("deletion requires the inline confirmation and removes saved messages", async () => {
  loadChatHistory.mockResolvedValue(history([{ id: 1, role: "user", text: "삭제할 기록" }]));
  deleteChatRoom.mockResolvedValue(); renderPage(); await ready();
  fireEvent.click(screen.getByRole("button", { name: "대화 삭제" }));
  expect(deleteChatRoom).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  expect(deleteChatRoom).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "대화 삭제" }));
  fireEvent.click(screen.getByRole("button", { name: "삭제 확인" }));
  await screen.findByText(/저장된 대화가 없습니다/);
  expect(deleteChatRoom).toHaveBeenCalledWith(7, expect.any(AbortSignal));
  expect(screen.queryByText("삭제할 기록")).not.toBeInTheDocument();
});

test("loads older messages in chronological order and room pages with server cursors", async () => {
  listChatRooms.mockResolvedValueOnce({ rooms: [room], hasMore: true, nextBefore: 7 });
  loadChatHistory.mockResolvedValueOnce(history([{ id: 10, role: "assistant", text: "최근 기록" }], room, true));
  renderPage(); await ready();
  loadChatHistory.mockResolvedValueOnce(history([{ id: 2, role: "user", text: "이전 기록" }]));
  fireEvent.click(screen.getByRole("button", { name: "이전 메시지 더 보기" })); await ready();
  expect(loadChatHistory).toHaveBeenLastCalledWith(7, expect.any(AbortSignal), 10);
  const items = within(screen.getByRole("list", { name: "메시지 목록" })).getAllByRole("listitem");
  expect(items[0]).toHaveTextContent("이전 기록"); expect(items[1]).toHaveTextContent("최근 기록");
  listChatRooms.mockResolvedValueOnce({ rooms: [{ ...room, id: 6, title: "오래된 방" }], hasMore: false });
  fireEvent.click(screen.getByRole("button", { name: "대화방 더 보기" })); await ready();
  expect(screen.getByRole("button", { name: "오래된 방" })).toBeInTheDocument();
  expect(listChatRooms).toHaveBeenLastCalledWith(expect.any(AbortSignal), 7);
});

test("unmount aborts requests and late replies from a previous account stay hidden", async () => {
  const pending = deferReply(); const view = renderPage(); await ready(); type("질문"); submit();
  const signal = sendRoomMessage.mock.calls[0][2]; view.unmount();
  expect(signal.aborted).toBe(true);
  renderPage(); await ready();
  await act(async () => pending.resolve(turn("늦은 답변")));
  expect(screen.queryByText("늦은 답변")).not.toBeInTheDocument();
  const otherPending = deferReply(); type("질문"); submit();
  localStorage.setItem("token", "another-login");
  await act(async () => otherPending.resolve(turn("이전 계정의 답변")));
  expect(screen.queryByText("이전 계정의 답변")).not.toBeInTheDocument();
});
