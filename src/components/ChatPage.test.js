import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import ChatPage from "./ChatPage";
import { listChatRooms, createChatRoom, loadChatHistory, deleteChatRoom } from "../api/chatApi";
import { streamRoomMessage } from "../api/chatStream";
import { getContentDetail } from "../api/contentApi";
import { interactionApi } from "../api/interactionApi";

jest.mock("../api/contentApi", () => ({ getContentDetail: jest.fn() }));
jest.mock("../api/interactionApi", () => ({ interactionApi: { view: jest.fn(), state: jest.fn() } }));

jest.mock("../api/chatApi", () => ({
  ...jest.requireActual("../api/chatApi"), listChatRooms: jest.fn(), createChatRoom: jest.fn(),
  loadChatHistory: jest.fn(), deleteChatRoom: jest.fn(),
}));
jest.mock("../api/chatStream", () => ({ ...jest.requireActual("../api/chatStream"), streamRoomMessage: jest.fn() }));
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
const upcomingDateSource = "TMDB 컬렉션 날짜 · 국가 미지정";
test("an interrupted send checks committed history without replaying generation or losing the draft", async () => {
  streamRoomMessage.mockRejectedValueOnce(Object.assign(new Error("PRIVATE STREAM DETAIL"), { code: "CHAT_STREAM_INCOMPLETE" }));
  renderPage();await ready();type("질문");submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("저장 여부는 대화 기록");expect(screen.getByRole("alert")).not.toHaveTextContent("PRIVATE");
  expect(input()).toHaveValue("질문");expect(streamRoomMessage).toHaveBeenCalledTimes(1);
  expect(within(screen.getByRole("list", { name: "메시지 목록" })).queryAllByRole("listitem")).toHaveLength(0);
  loadChatHistory.mockResolvedValueOnce(history(turn("서버에 저장된 답변").messages));
  const check = screen.getByRole("button", { name: "현재 대화 기록 확인" });fireEvent.click(check);fireEvent.click(check);
  expect(await screen.findByText("서버에 저장된 답변")).toBeInTheDocument();await ready();
  expect(input()).toHaveValue("질문");expect(streamRoomMessage).toHaveBeenCalledTimes(1);expect(loadChatHistory).toHaveBeenCalledTimes(2);
  expect(loadChatHistory).toHaveBeenLastCalledWith(7, expect.any(AbortSignal));
  expect(within(screen.getByRole("list", { name: "메시지 목록" })).getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByRole("status")).toHaveTextContent("기록에 새로");
  expect(screen.getByRole("button", { name: "전송" })).toBeDisabled();
});

test("a failed history check keeps the draft and allows only another explicit history read", async () => {
  streamRoomMessage.mockRejectedValueOnce(Object.assign(new Error("PRIVATE"), { code: "CHAT_CONNECTION_UNCONFIRMED" }));
  renderPage();await ready();type("질문");submit();await screen.findByRole("alert");
  loadChatHistory.mockRejectedValueOnce({ response: { status: 502 } });fireEvent.click(screen.getByRole("button", { name: "현재 대화 기록 확인" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("대화 기록을 불러오지 못했습니다"));
  expect(input()).toHaveValue("질문");expect(screen.getByRole("alert")).toHaveTextContent("다시 보내기 전에 대화 기록");
  loadChatHistory.mockResolvedValueOnce(history());fireEvent.click(screen.getByRole("button", { name: "현재 대화 기록 확인" }));await ready();
  expect(input()).toHaveValue("질문");expect(streamRoomMessage).toHaveBeenCalledTimes(1);expect(loadChatHistory).toHaveBeenCalledTimes(3);
});

test("account change aborts a pending recovery read and hides its late private history", async () => {
  streamRoomMessage.mockRejectedValueOnce(Object.assign(new Error("PRIVATE"), { code: "CHAT_STREAM_INCOMPLETE" }));
  renderPage();await ready();type("이전 계정 초안");submit();await screen.findByRole("alert");
  let finish;loadChatHistory.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.click(screen.getByRole("button", { name: "현재 대화 기록 확인" }));const signal = loadChatHistory.mock.calls[1][1];
  const second = { ...room, id: 8, title: "새 계정 방" };listChatRooms.mockResolvedValueOnce({ rooms: [second], hasMore: false });loadChatHistory.mockResolvedValueOnce(history([], second));
  await act(async () => {localStorage.setItem("token", "new-account");window.dispatchEvent(new StorageEvent("storage", { key: "token", storageArea: localStorage }));});
  await ready();expect(signal.aborted).toBe(true);expect(input()).toHaveValue("");
  await act(async () => finish(history(turn("이전 계정의 늦은 기록").messages)));
  expect(screen.queryByText("이전 계정의 늦은 기록")).not.toBeInTheDocument();expect(streamRoomMessage).toHaveBeenCalledTimes(1);
  expect(loadChatHistory).toHaveBeenLastCalledWith(8, expect.any(AbortSignal));
});
function deferReply() {
  let resolve, reject;
  streamRoomMessage.mockImplementationOnce(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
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

test.each(["history", "send"])("%s renders card summary, ordered facts, posters and independent plot disclosure", async source => {
  const overview = "별빛 편지를 배달하는 이야기. 다음 날, 우체부는 빈 마을을 발견한다.";
  const answer = { id: 2, role: "assistant", text: "이전 버전을 위한 텍스트", contents: [], recommendation: {
    summary: "판타지 영화 2편을 찾았어요.", note: "현재 시청 가능 여부는 확인하지 않았어요.",
    works: [
      { title: "별빛 우체국", year: 2024, reason: "따뜻하고 가벼운 판타지", overview,
        sourceUrl: "https://www.themoviedb.org/movie/12", posterUrl: "https://image.tmdb.org/t/p/w185/star.jpg" },
      { title: "안개 숲의 지도", year: 2023, reason: "마법 모험", overview: "지도 제작자가 길을 잃는 이야기.",
        sourceUrl: "https://www.themoviedb.org/movie/13" },
    ],
  } };
  if (source === "history") loadChatHistory.mockResolvedValueOnce(history([answer]));
  else streamRoomMessage.mockResolvedValueOnce({ ...turn(answer.text), messages: [turn(answer.text).messages[0], answer] });
  renderPage();
  await ready();
  if (source === "send") { type("질문"); submit(); }
  expect(await screen.findByText(answer.recommendation.summary)).toBeInTheDocument();
  expect(screen.queryByText(upcomingDateSource)).not.toBeInTheDocument();
  expect(screen.queryByText(answer.text)).not.toBeInTheDocument();
  const [first, second] = within(screen.getByRole("list", { name: "추천 작품" })).getAllByRole("listitem");
  expect(first.querySelector("img")).toHaveAttribute("src", answer.recommendation.works[0].posterUrl);
  expect(second.querySelector("img")).toBeNull();
  expect(within(first).getByRole("heading")).toHaveTextContent("별빛 우체국 (2024)");
  expect(within(first).getByText("따뜻하고 가벼운 판타지")).toHaveClass("chat-work-reason");
  expect(within(first).getByText(overview)).toHaveClass("chat-work-preview");
  const toggle = within(first).getByRole("button", { name: "줄거리 펼치기" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(toggle).toHaveAccessibleName("줄거리 접기");
  expect(within(first).getByText(overview)).toHaveClass("chat-work-plot");
  expect(within(second).getByRole("button", { name: "줄거리 펼치기" })).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(within(first).getByText(overview)).toHaveClass("chat-work-preview");
  fireEvent.error(first.querySelector("img"));
  expect(first.querySelector("img")).toBeNull();
  expect(within(first).getByRole("link", { name: "별빛 우체국 TMDB에서 보기" })).toHaveAttribute("href", answer.recommendation.works[0].sourceUrl);
});

test("a franchise can display eight release-ordered cards with matching numbered titles", async () => {
  const works = Array.from({ length: 8 }, (_, index) => ({
    title: `모험 ${index + 1}`, year: 2000 + index, reason: "TMDB 컬렉션 소속 확인",
    sourceUrl: `https://www.themoviedb.org/movie/${40 + index}`,
  }));
  const message = { id: 2, role: "assistant", text: "카드의 원본 텍스트", contents: [],
    recommendation: { summary: "8편을 확인했어요.", releaseOrdered: true, works },
  };
  loadChatHistory.mockResolvedValueOnce(history([message]));
  renderPage();
  const list = await screen.findByRole("list", { name: "개봉순 작품" });
  expect(screen.queryByRole("region", { name: "개봉 예정" })).not.toBeInTheDocument();
  expect(screen.queryByText(upcomingDateSource)).not.toBeInTheDocument();
  expect(list.tagName).toBe("OL");
  expect(within(list).getAllByRole("listitem")).toHaveLength(8);
  expect(within(list).getAllByRole("heading")[1]).toHaveTextContent("2. 모험 2 (2001)");
  expect(within(list).getAllByRole("heading")[7]).toHaveTextContent("8. 모험 8 (2007)");
});

test.each(["mixed", "upcoming only"])("%s franchise keeps the same upcoming cards after reopening the room", async kind => {
  const overview = "푸른 바다 너머에서 온 탐험가들은 오랜 세월 숨겨져 있던 섬을 발견하고, 마을 사람들과 함께 새로운 별의 지도를 그리기 시작한다. ".repeat(4).trim();
  const posterUrl = "https://image.tmdb.org/t/p/w185/series.jpg";
  const works = kind === "mixed" ? [
    { title: "첫 개봉작", overview, posterUrl, sourceUrl: "https://www.themoviedb.org/movie/91" },
    { title: "두 번째 개봉작", sourceUrl: "https://www.themoviedb.org/movie/92" },
  ] : [];
  const upcoming = [
    { title: "가까운 예정작", releaseDate: "2199-01-02", sourceUrl: "https://www.themoviedb.org/movie/93" },
    { title: "나중 예정작", releaseDate: "2199-03-04", sourceUrl: "https://www.themoviedb.org/movie/94" },
  ];
  const note = "TMDB의 예정 날짜는 변경될 수 있어요. 한국 개봉일과 시청 가능 여부는 별도 확인이 필요해요.";
  const sent = turn("시리즈 답변 본문");
  sent.messages[1].recommendation = { summary: "시리즈를 확인했어요.", releaseOrdered: true, works, upcoming, note };
  streamRoomMessage.mockResolvedValueOnce(sent);
  const page = renderPage("/chat?room=7");
  await ready();
  type("영화 시리즈 개봉순");
  submit();

  async function expectCards() {
    const section = await screen.findByRole("region", { name: "개봉 예정" });
    const source = screen.getByText(upcomingDateSource);
    expect(section).toContainElement(source);
    const list = within(section).getByRole("list", { name: "개봉 예정" });
    expect(list.tagName).toBe("UL");
    const cards = within(list).getAllByRole("listitem");
    expect(cards).toHaveLength(upcoming.length);
    upcoming.forEach((work, index) => {
      const card = within(cards[index]);
      expect(card.getByRole("heading")).toHaveTextContent(new RegExp(`^${work.title}$`));
      expect(card.getByText(work.releaseDate)).toHaveAttribute("datetime", work.releaseDate);
      const link = card.getByRole("link", { name: `${work.title} TMDB에서 보기` });
      expect(link).toHaveAttribute("href", work.sourceUrl);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    });
    const released = screen.queryByRole("list", { name: "개봉순 작품" });
    if (works.length) {
      expect(released.tagName).toBe("OL");
      expect(within(released).getAllByRole("heading").map(heading => heading.textContent))
        .toEqual(["1. 첫 개봉작", "2. 두 번째 개봉작"]);
      expect(released.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const firstCard = within(released).getAllByRole("listitem")[0];
      expect(firstCard.querySelector("img")).toHaveAttribute("src", posterUrl);
      const first = within(firstCard);
      expect(first.getByText(overview)).toHaveClass("chat-work-preview");
      const toggle = first.getByRole("button", { name: "줄거리 펼치기" });
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      expect(first.getByText(overview)).toHaveClass("chat-work-plot");
    } else {
      expect(released).toBeNull();
    }
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.queryByText("시리즈 답변 본문")).not.toBeInTheDocument();
  }

  await expectCards();
  page.unmount();
  loadChatHistory.mockResolvedValueOnce(history(sent.messages));
  renderPage("/chat?room=7");
  await expectCards();
  expect(loadChatHistory).toHaveBeenCalledTimes(2);
  expect(loadChatHistory).toHaveBeenLastCalledWith(String(room.id), expect.any(AbortSignal));
  expect(streamRoomMessage).toHaveBeenCalledTimes(1);
});

test("a paired catalog card keeps detail navigation and omits a missing or withheld plot", async () => {
  const answer = { id: 2, role: "assistant", text: "스포일러 없는 추천",
    contents: [{ id: 42, title: "추천 작품", posterUrl: "/poster.jpg" }], recommendation: {
      summary: "추천 작품 1편을 찾았어요.", works: [{ contentId: 42, title: "추천 작품", reason: "카탈로그 장르 · SF" }],
    },
  };
  loadChatHistory.mockResolvedValueOnce(history([answer]));
  renderPage();
  const list = await screen.findByRole("list", { name: "추천 작품" });
  expect(list.querySelector("img")).toHaveAttribute("src", "/poster.jpg");
  expect(within(list).queryByRole("button", { name: "줄거리 펼치기" })).not.toBeInTheDocument();
  fireEvent.click(within(list).getByRole("button", { name: "추천 작품 상세 보기" }));
  expect(await screen.findByText("상세 줄거리")).toBeInTheDocument();
});

test.each(["history", "send"])("%s cards open shared detail without changing the draft or sending AI requests", async source => {
  const answer = { id: 2, role: "assistant", text: "추천 답변", contents: [{ id: 42, title: "추천 작품", type: "MOVIE" }] };
  if (source === "history") loadChatHistory.mockResolvedValueOnce(history([answer]));
  else streamRoomMessage.mockResolvedValueOnce({ ...turn("추천 답변"), messages: [answer] });
  renderPage(); await ready();
  if (source === "send") { type("질문"); submit(); await screen.findByText("추천 답변"); }
  type("유지할 초안");
  const trigger = screen.getByRole("button", { name: "추천 작품 상세 보기" });
  trigger.focus(); fireEvent.click(trigger);
  expect(await screen.findByText("상세 줄거리")).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "false");
  expect(input()).toBeEnabled();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(trigger).toHaveFocus(); expect(input()).toHaveValue("유지할 초안");
  expect(streamRoomMessage).toHaveBeenCalledTimes(source === "send" ? 1 : 0);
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

test("the input describes recommendation sources and filter limits before sending", async () => {
  renderPage(); await ready();
  expect(input()).toHaveAccessibleDescription(/내부 카탈로그.*요청에 따라 외부 TMDB.*미등록 작품/);
  expect(input()).toHaveAccessibleDescription(/장르·공개 연도는 확인 가능한 범위.*제작 국가·최저 평점은 필터로 지원하지 않습니다/);
});

test("restores server messages on mount and remount; scope and safe sample remain visible", async () => {
  loadChatHistory.mockResolvedValue(history([{ id: 10, role: "assistant", text: "저장된 답변" }]));
  const view = renderPage("/chat?room=7"); await ready();
  expect(screen.getByText("저장된 답변")).toBeInTheDocument();
  expect(screen.getByText(/계정에 저장/)).toBeInTheDocument();
  expect(screen.getByText(/내부 카탈로그.*외부 TMDB/)).toBeVisible();
  expect(loadChatHistory).toHaveBeenCalledWith("7", expect.any(AbortSignal));
  view.unmount(); renderPage(); await ready();
  expect(screen.getByText("저장된 답변")).toBeInTheDocument();
  expect(streamRoomMessage).not.toHaveBeenCalled();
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
  expect(streamRoomMessage).toHaveBeenCalledTimes(1);
  expect(streamRoomMessage).toHaveBeenCalledWith(7, "질문", expect.any(AbortSignal), expect.any(Function));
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

test("shows saving progress and cancelling reloads committed history while preserving the draft", async () => {
  streamRoomMessage.mockImplementationOnce((id, text, signal, progress) => {
    progress("saving");
    return new Promise((_, reject) => signal.addEventListener("abort", () =>
      reject(new DOMException("Cancelled", "AbortError")), { once: true }));
  });
  renderPage(); await ready(); type("유지할 질문"); submit();
  expect(screen.getByRole("status")).toHaveTextContent("검증된 답변을 저장");
  loadChatHistory.mockResolvedValueOnce(history(turn("이미 저장된 답변").messages));
  fireEvent.click(screen.getByRole("button", { name: "답변 중단" }));
  await ready();
  expect(screen.getByText("이미 저장된 답변")).toBeInTheDocument();
  expect(input()).toHaveValue("유지할 질문");
  expect(screen.getByRole("button", { name: "전송" })).toBeDisabled();
  expect(streamRoomMessage).toHaveBeenCalledTimes(1);
  expect(loadChatHistory).toHaveBeenCalledTimes(2);
});

test("blocks blank and oversized input, preserves Enter and Korean IME behavior", async () => {
  streamRoomMessage.mockResolvedValue(turn("완료")); renderPage(); await ready();
  type(" \n "); submit(); type("x".repeat(2001)); submit();
  expect(streamRoomMessage).not.toHaveBeenCalled();
  expect(input()).toHaveAttribute("maxlength", "2000");
  type("질문"); fireEvent.keyDown(input(), { key: "Enter" });
  fireEvent.compositionStart(input()); fireEvent.keyDown(input(), { key: "Enter", ctrlKey: true });
  expect(streamRoomMessage).not.toHaveBeenCalled();
  fireEvent.compositionEnd(input()); fireEvent.keyDown(input(), { key: "Enter", ctrlKey: true });
  await screen.findByText("완료"); expect(streamRoomMessage).toHaveBeenCalledTimes(1);
});

test.each([[400, "형식 또는 길이"], [409, "처리하지 못했습니다"], [429, "1분 후"],
  [502, "완성된 답변"], [503, "이용할 수 없습니다"], [504, "시간이 초과"]])(
  "HTTP %s preserves the draft and avoids storing an incomplete pair in the UI", async (status, feedback) => {
    streamRoomMessage.mockRejectedValueOnce({ response: { status, data: { message: "PRIVATE BODY" } } });
    renderPage(); await ready(); type("질문"); submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(feedback);
    expect(screen.getByRole("alert")).not.toHaveTextContent("PRIVATE BODY");
    expect(input()).toHaveValue("질문");
    expect(within(screen.getByRole("list", { name: "메시지 목록" })).queryAllByRole("listitem")).toHaveLength(0);
    expect(streamRoomMessage).toHaveBeenCalledTimes(1);
  }
);

test("reselecting a changed room preserves the unsent draft", async () => {
  streamRoomMessage.mockRejectedValueOnce({ response: { status: 409, data: { code: "CHAT_CHANGED" } } });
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
  const signal = streamRoomMessage.mock.calls[0][2]; view.unmount();
  expect(signal.aborted).toBe(true);
  renderPage(); await ready();
  await act(async () => pending.resolve(turn("늦은 답변")));
  expect(screen.queryByText("늦은 답변")).not.toBeInTheDocument();
  const otherPending = deferReply(); type("질문"); submit();
  localStorage.setItem("token", "another-login");
  await act(async () => otherPending.resolve(turn("이전 계정의 답변")));
  expect(screen.queryByText("이전 계정의 답변")).not.toBeInTheDocument();
});

test("another tab switching accounts clears history, detail and draft and aborts the old send", async () => {
  loadChatHistory.mockResolvedValueOnce(history([{ id: 1, role: "assistant", text: "첫 계정의 기록",
    contents: [{ id: 42, title: "추천 작품" }] }]));
  const pending = deferReply();
  renderPage("/chat?room=7"); await ready();
  fireEvent.click(screen.getByRole("button", { name: "추천 작품 상세 보기" }));
  await screen.findByText("상세 줄거리");
  type("이전 계정 초안"); submit();
  const signal = streamRoomMessage.mock.calls[0][2];
  const second = { id: 8, title: "새 계정의 방", messageCount: 0 };
  listChatRooms.mockResolvedValueOnce({ rooms: [second], hasMore: false });
  loadChatHistory.mockResolvedValueOnce(history([], second));
  await act(async () => {
    localStorage.setItem("token", "new-account");
    window.dispatchEvent(new StorageEvent("storage", { key: "token", newValue: "new-account", storageArea: localStorage }));
  });
  await ready();
  expect(signal.aborted).toBe(true);
  expect(screen.queryByText("첫 계정의 기록")).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(input()).toHaveValue("");
  expect(loadChatHistory).toHaveBeenLastCalledWith(8, expect.any(AbortSignal));
  await act(async () => pending.resolve(turn("이전 계정 늦은 답변")));
  expect(screen.queryByText("이전 계정 늦은 답변")).not.toBeInTheDocument();
});

test.each(["token", null])("another tab logout/clear (%s) removes private chat and navigates to login", async key => {
  loadChatHistory.mockResolvedValueOnce(history([{ id: 1, role: "assistant", text: "비공개 기록" }]));
  render(<MemoryRouter initialEntries={["/chat"]}><Routes>
    <Route path="/chat" element={<ChatPage />} /><Route path="/login" element={<p>로그인 화면</p>} />
  </Routes></MemoryRouter>);
  await ready(); type("비공개 초안");
  await act(async () => {
    localStorage.clear();
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
  });
  expect(await screen.findByText("로그인 화면")).toBeInTheDocument();
  expect(screen.queryByText("비공개 기록")).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});

const clickButton = name => fireEvent.click(screen.getByRole("button", { name }));
async function interrupted(code = "CHAT_STREAM_INTERRUPTED") {
  streamRoomMessage.mockRejectedValueOnce({ code });
  renderPage(); await ready(); type("질문"); submit();
  await screen.findByRole("alert");
}

test("recovered pair blocks ordinary sends and permits one confirmed repeat", async () => {
  await interrupted();
  loadChatHistory.mockResolvedValueOnce(history(turn("저장됨").messages));
  clickButton("현재 대화 기록 확인");
  await screen.findByText("저장됨");
  for (let i = 0; i < 2; i++) {
    clickButton("전송"); submit(); fireEvent.keyDown(input(), { key: "Enter", ctrlKey: true });
  }
  expect(streamRoomMessage).toHaveBeenCalledTimes(1);
  clickButton("다시 보내기 확인"); clickButton("취소");
  expect(streamRoomMessage).toHaveBeenCalledTimes(1);
  streamRoomMessage.mockResolvedValueOnce({ room, messages: [
    { id: 3, role: "user", text: "질문" }, { id: 4, role: "assistant", text: "재전송 완료" },
  ] });
  clickButton("다시 보내기 확인"); clickButton("같은 질문 다시 전송");
  await screen.findByText("재전송 완료");
  expect(streamRoomMessage).toHaveBeenCalledTimes(2);
  expect(input()).toHaveValue("");
  expect(screen.getAllByText("질문")).toHaveLength(2);
});

test("old identical question is not evidence of a new turn after timeout", async () => {
  loadChatHistory.mockResolvedValue(history(turn("과거").messages));
  await interrupted("ECONNABORTED");
  clickButton("현재 대화 기록 확인");
  await screen.findByText(/최근 기록에서 새 답변/);
  expect(screen.getByRole("button", { name: "전송" })).toBeDisabled();
  expect(streamRoomMessage).toHaveBeenCalledTimes(1);
});

test("a new draft survives a pending history read and reverting restores the guard", async () => {
  await interrupted();
  let finish;
  loadChatHistory.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  clickButton("현재 대화 기록 확인");
  expect(input()).toBeEnabled(); type("새 질문"); submit();
  await act(async () => finish(history(turn("복원").messages)));
  expect(input()).toHaveValue("새 질문");
  expect(screen.getByRole("button", { name: "전송" })).toBeEnabled();
  type(" 질문 "); submit();
  expect(streamRoomMessage).toHaveBeenCalledTimes(1);
});

test("room switching is locked during send and failed drafts stay in their room", async () => {
  const other = { id: 8, title: "다른 방" };
  listChatRooms.mockResolvedValueOnce({ rooms: [room, other] });
  const pending = deferReply();
  renderPage(); await ready(); type("질문"); submit();
  expect(screen.getByRole("button", { name: other.title })).toBeDisabled();
  await act(async () => pending.reject({ code: "CHAT_STREAM_INCOMPLETE" }));
  loadChatHistory.mockResolvedValueOnce(history([], other));
  clickButton(other.title); await ready();
  expect(input()).toHaveValue(""); type("다른 초안");
  expect(screen.queryByText("다시 보내기 확인")).toBeNull();
  clickButton(room.title); await ready();
  expect(input()).toHaveValue("질문");
  expect(screen.getByRole("button", { name: "전송" })).toBeDisabled();
});

test("rate rejection allows manual retry and repeated shortcut submits once", async () => {
  streamRoomMessage.mockRejectedValueOnce({ response: { status: 429 } });
  renderPage(); await ready(); type("질문"); submit(); await screen.findByRole("alert");
  const pending = deferReply();
  expect(screen.getByRole("button", { name: "전송" })).toBeEnabled();
  for (let i = 0; i < 2; i++) fireEvent.keyDown(input(), { key: "Enter", metaKey: true });
  await act(async () => pending.resolve(turn("완료")));
  expect(streamRoomMessage).toHaveBeenCalledTimes(2);
  expect(input()).toHaveValue("");
});

test("a first prompt creates a room and prepares an editable draft without sending", async () => {
  listChatRooms.mockResolvedValueOnce({ rooms: [], hasMore: false });
  createChatRoom.mockResolvedValueOnce(room);
  renderPage();
  await screen.findByText(/저장된 대화가 없습니다/);
  fireEvent.click(screen.getByText("반전이 있는 스릴러"));
  await waitFor(() => expect(input()).toHaveValue("반전이 있는 스릴러를 추천해 줘."));
  expect(streamRoomMessage).not.toHaveBeenCalled();
});
