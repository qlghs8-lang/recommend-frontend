import React from "react";
import { render, screen } from "@testing-library/react";
import ChatSourceText from "./ChatSourceText";

test("assistant source lines are prominent safe links and preserve surrounding text", () => {
  const url = "https://namu.wiki/w/example";
  render(<p><ChatSourceText assistant text={`보조자료, 미확인\n출처: ${url}\n검색 시각: KST`} /></p>);
  const link = screen.getByRole("link", { name: url });
  expect(link).toHaveAttribute("href", url); expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer"); expect(screen.getByText(/보조자료, 미확인/)).toBeInTheDocument();
});
test.each(["javascript:alert(1)", "http://www.netflix.com/kr/title/1", "https://www.netflix.com.evil.example/x",
  "https://user@www.netflix.com/kr/title/1", "https://www.netflix.com/kr/title/1?next=evil", "https://unknown.example/x"])("untrusted source stays text: %s", url => {
  render(<ChatSourceText assistant text={`출처: ${url}`} />); expect(screen.queryByRole("link")).not.toBeInTheDocument();
});
test("user text and arbitrary Markdown or HTML never become links or markup", () => {
  const { container } = render(<ChatSourceText text={'출처: https://www.netflix.com/kr/title/1\n<a href="https://evil.example">evil</a>'} />);
  expect(screen.queryByRole("link")).not.toBeInTheDocument(); expect(container.querySelector("a")).toBeNull();
});
test("existing TMDB source is clickable without modifying message data", () => {
  const url = "https://www.themoviedb.org/movie/7";
  render(<ChatSourceText assistant text={`TMDB 출처: ${url}`} />); expect(screen.getByRole("link")).toHaveAttribute("href", url);
});
test.each(["https://pedia.watcha.com/ko/contents/mdEwAR2", "https://www.kobis.or.kr/kobis/business/mast/mvie/searchMovieDtl.do?movieCd=12345678"])("curated research source is linked: %s", url => {
  render(<ChatSourceText assistant text={`출처: ${url}`} />); expect(screen.getByRole("link")).toHaveAttribute("href", url);
});
test("KOBIS query exception never accepts API keys or redirects", () => {
  render(<ChatSourceText assistant text={"출처: https://www.kobis.or.kr/kobis/business/mast/mvie/searchMovieDtl.do?movieCd=12345678&key=secret"} />);
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});
