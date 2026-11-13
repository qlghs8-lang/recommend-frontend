import React from "react";
import { act, render, screen } from "@testing-library/react";
import { useRecommendationImpressions } from "./useRecommendationImpressions";
import { recommendApi } from "./recommendApi";

jest.mock("./recommendApi", () => ({ recommendApi: { impression: jest.fn() } }));
let observer;
let report;
function Harness({ enabled = true }) {
  report = useRecommendationImpressions([], enabled);
  return <><div data-testid="card" data-recommend-log-id="1" />
    <div data-testid="hero" data-recommend-log-id="1" />
    <div data-testid="offscreen" data-recommend-log-id="2" /></>;
}
async function visible(node, ratio = 0.5) {
  await act(async () => observer.callback([{ target: node, isIntersecting: ratio > 0, intersectionRatio: ratio }]));
}
beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  global.IntersectionObserver = jest.fn(function(callback) {
    observer = { callback, observe: jest.fn(), unobserve: jest.fn(), disconnect: jest.fn() };
    return observer;
  });
  recommendApi.impression.mockResolvedValue({});
});
afterEach(() => { delete global.IntersectionObserver; });

test("only visible recommendations count; hero/card and repeated callbacks share a request", async () => {
  render(<Harness />);
  expect(recommendApi.impression).not.toHaveBeenCalled();
  await visible(screen.getByTestId("offscreen"), 0.49);
  expect(recommendApi.impression).not.toHaveBeenCalled();
  await visible(screen.getByTestId("card"));
  await visible(screen.getByTestId("hero"));
  await act(async () => report(1)); // click waits for the same impression
  expect(recommendApi.impression).toHaveBeenCalledTimes(1);
  expect(recommendApi.impression).toHaveBeenCalledWith("1");
});

test("hidden tabs and covered content do not send impressions", async () => {
  const view = render(<Harness enabled={false} />);
  expect(global.IntersectionObserver).not.toHaveBeenCalled();
  view.rerender(<Harness />);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
  await visible(screen.getByTestId("card"));
  expect(recommendApi.impression).not.toHaveBeenCalled();
  view.unmount();
  expect(observer.disconnect).toHaveBeenCalled();
});

test("failed impressions can be retried before recording a click", async () => {
  recommendApi.impression.mockRejectedValueOnce(new Error("offline"));
  render(<Harness />);
  await visible(screen.getByTestId("card"));
  await act(async () => report(1));
  expect(recommendApi.impression).toHaveBeenCalledTimes(2);
});

test("unsupported observers do not assume all cards were viewed", () => {
  delete global.IntersectionObserver;
  render(<Harness />);
  expect(recommendApi.impression).not.toHaveBeenCalled();
});
