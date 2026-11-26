import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HomePage from "./HomePage";
import axiosInstance from "../api/axiosInstance";
import { getTrending, getNewReleases, getTopRated, getContentDetail } from "../api/contentApi";
import { recommendApi } from "../api/recommendApi";
import { interactionApi } from "../api/interactionApi";

jest.mock("../api/axiosInstance", () => ({ get: jest.fn() }));
jest.mock("../api/contentApi", () => ({ getTrending: jest.fn(), getNewReleases: jest.fn(), getTopRated: jest.fn(), getContentDetail: jest.fn() }));
jest.mock("../api/recommendApi", () => ({ recommendApi: { forYouReason: jest.fn(), impression: jest.fn(), click: jest.fn() } }));
jest.mock("../api/interactionApi", () => ({ interactionApi: { view: jest.fn(), state: jest.fn(), like: jest.fn(), dislike: jest.fn(), bookmark: jest.fn() } }));

test("home keeps recommendation logging, detail and reactions through the shared modal", async () => {
  const empty = { liked: false, disliked: false, bookmarked: false };
  const recommended = { id: 42, title: "홈 작품", recommendLogId: 99, reason: "기존 추천 이유", source: "LOCAL" };
  axiosInstance.get.mockImplementation(url => Promise.resolve({ data: url === "/user/onboarding" ? { onboardingDone: true } : url === "/contents/genres" ? [] : { nickname: "사용자" } }));
  getTrending.mockResolvedValue([]); getNewReleases.mockResolvedValue([]); getTopRated.mockResolvedValue([]);
  recommendApi.forYouReason.mockResolvedValue({ data: [recommended] });
  recommendApi.impression.mockResolvedValue({}); recommendApi.click.mockResolvedValue({});
  getContentDetail.mockResolvedValue({ ...recommended, title: "홈 최신 제목", overview: "홈 전체 줄거리" });
  interactionApi.view.mockResolvedValue({ data: empty }); interactionApi.state.mockResolvedValue({ data: empty });
  interactionApi.bookmark.mockResolvedValue({ data: { ...empty, bookmarked: true } });
  render(<MemoryRouter><HomePage /></MemoryRouter>);
  const image = await screen.findByRole("img", { name: "홈 작품" });
  fireEvent.click(image.closest("button"));
  expect(await screen.findByRole("dialog", { name: "홈 최신 제목" })).toBeInTheDocument();
  expect(screen.getByText("홈 전체 줄거리")).toBeInTheDocument();
  expect(screen.getByText(/기존 추천 이유/, { selector: ".content-detail-reason" })).toBeInTheDocument();
  await waitFor(() => expect(interactionApi.state).toHaveBeenCalledWith(42));
  fireEvent.click(screen.getByRole("button", { name: /찜/ }));
  await waitFor(() => expect(screen.getByRole("button", { name: /찜/ })).toHaveAttribute("aria-pressed", "true"));
  expect(recommendApi.impression).toHaveBeenCalledWith(99); expect(recommendApi.click).toHaveBeenCalledWith(99);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
