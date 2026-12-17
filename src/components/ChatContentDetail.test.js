import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ChatContentDetail from "./ChatContentDetail";
import { getContentDetail } from "../api/contentApi";
import { interactionApi } from "../api/interactionApi";

jest.mock("../api/contentApi", () => ({ getContentDetail: jest.fn() }));
jest.mock("../api/interactionApi", () => ({ interactionApi: {
  view: jest.fn(), state: jest.fn(), like: jest.fn(), dislike: jest.fn(), bookmark: jest.fn(),
} }));
const card = { id: 12, title: "저장된 제목", type: "MOVIE" };
const detail = { ...card, title: "현재 제목", overview: "현재 카탈로그의 전체 줄거리", genres: "drama", releaseDate: "2024-01-01", rating: 8, ratingCount: 20, viewCount: 10 };
const empty = { liked: false, disliked: false, bookmarked: false };
const mount = () => render(<ChatContentDetail content={card} onClose={jest.fn()} />);
beforeEach(() => {
  jest.resetAllMocks(); localStorage.setItem("token", "owner-token");
  getContentDetail.mockResolvedValue(detail);
  interactionApi.view.mockResolvedValue({ data: empty });
  interactionApi.state.mockResolvedValue({ data: empty });
});

test("loads current detail and saved reactions, records a view, and toggles all reactions", async () => {
  interactionApi.like.mockResolvedValue({ data: { ...empty, liked: true } });
  interactionApi.dislike.mockResolvedValue({ data: { ...empty, disliked: true } });
  interactionApi.bookmark.mockResolvedValue({ data: { ...empty, disliked: true, bookmarked: true } });
  mount();
  expect(await screen.findByText(detail.overview)).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toHaveAccessibleName("현재 제목");
  expect(screen.getByText(/2024-01-01/)).toBeInTheDocument();
  expect(getContentDetail).toHaveBeenCalledWith(12, expect.any(AbortSignal));
  await waitFor(() => expect(screen.getByRole("button", { name: /좋아요/ })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: /좋아요/ }));
  await waitFor(() => expect(screen.getByRole("button", { name: /좋아요/ })).toHaveAttribute("aria-pressed", "true"));
  fireEvent.click(screen.getByRole("button", { name: /싫어요/ }));
  await waitFor(() => expect(screen.getByRole("button", { name: /싫어요/ })).toHaveAttribute("aria-pressed", "true"));
  expect(screen.getByRole("button", { name: /좋아요/ })).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(screen.getByRole("button", { name: /찜/ }));
  await waitFor(() => expect(screen.getByRole("button", { name: /찜/ })).toHaveAttribute("aria-pressed", "true"));
  expect(interactionApi.view).toHaveBeenCalledTimes(1);
});

test("404 has safe feedback and an explicit retry fetches fresh detail", async () => {
  getContentDetail.mockRejectedValueOnce({ response: { status: 404, data: "PRIVATE ERROR" } });
  mount();
  expect(await screen.findByRole("alert")).toHaveTextContent("더 이상 제공되지 않는 작품");
  expect(screen.queryByText(/PRIVATE ERROR/)).not.toBeInTheDocument();
  expect(interactionApi.view).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  expect(await screen.findByText(detail.overview)).toBeInTheDocument();
  expect(getContentDetail).toHaveBeenCalledTimes(2);
});

test("view failure preserves detail and state failure can be recovered without toggling", async () => {
  interactionApi.view.mockRejectedValueOnce(new Error("private"));
  interactionApi.state.mockRejectedValueOnce(new Error("private"));
  mount();
  expect(await screen.findByRole("alert")).toHaveTextContent("반응 상태를 불러오지 못했습니다");
  expect(screen.getByText(detail.overview)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /좋아요/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "반응 상태 다시 확인" }));
  await waitFor(() => expect(screen.getByRole("button", { name: /좋아요/ })).toBeEnabled());
  expect(interactionApi.like).not.toHaveBeenCalled();
  expect(interactionApi.state).toHaveBeenCalledTimes(2);
});

test("blocks duplicate toggles and checks state after an uncertain failure without repeating POST", async () => {
  let fail;
  interactionApi.like.mockImplementationOnce(() => new Promise((resolve, reject) => { fail = reject; }));
  mount();
  const like = await screen.findByRole("button", { name: /좋아요/ });
  await waitFor(() => expect(like).toBeEnabled());
  fireEvent.click(like); fireEvent.click(like);
  expect(interactionApi.like).toHaveBeenCalledTimes(1);
  await act(async () => fail(new Error("private")));
  expect(like).toBeDisabled();
  interactionApi.state.mockResolvedValueOnce({ data: { ...empty, liked: true } });
  fireEvent.click(screen.getByRole("button", { name: "반응 상태 다시 확인" }));
  await waitFor(() => expect(like).toHaveAttribute("aria-pressed", "true"));
  expect(interactionApi.like).toHaveBeenCalledTimes(1);
});

test.each(["unmount", "token"])("ignores late detail after %s and never records its view", async kind => {
  let finish;
  getContentDetail.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const view = mount();
  const signal = getContentDetail.mock.calls[0][1];
  if (kind === "unmount") { view.unmount(); expect(signal.aborted).toBe(true); }
  else localStorage.setItem("token", "another-owner");
  await act(async () => finish(detail));
  expect(screen.queryByText(detail.overview)).not.toBeInTheDocument();
  expect(interactionApi.view).not.toHaveBeenCalled();
});

test("a mismatched detail response cannot create a view or reaction", async () => {
  getContentDetail.mockResolvedValueOnce({ ...detail, id: 99 });
  mount();
  expect(await screen.findByRole("alert")).toHaveTextContent("작품 정보를 불러오지 못했습니다");
  expect(interactionApi.view).not.toHaveBeenCalled();
});

test("falls back from backdrop to blurred poster and finally to the empty hero", async () => {
  getContentDetail.mockResolvedValue({ ...detail, backdropUrl: "/wide.jpg", posterUrl: "/cover.jpg" });
  const { container } = mount();
  await screen.findByText(detail.overview);
  const hero = container.querySelector(".chat-hero");
  expect(hero.querySelector(".chat-wide")).toHaveAttribute("src", "/wide.jpg");
  fireEvent.error(hero.querySelector(".chat-wide"));
  expect(hero.querySelector(".chat-blur")).toHaveAttribute("src", "/cover.jpg");
  fireEvent.error(hero.querySelector(".chat-cover"));
  expect(hero.querySelector("img")).toBeNull();
});
