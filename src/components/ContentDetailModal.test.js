import React, { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ContentDetailModal from "./ContentDetailModal";

function Example() {
  const [open, setOpen] = useState(false);
  return <><button onClick={() => setOpen(true)}>작품 열기</button>{open && <ContentDetailModal
    item={{ title: "공통 상세", overview: "줄거리", reason: "추천 근거", source: "LOCAL" }}
    onClose={() => setOpen(false)} interactionState={{ liked: true }} />}</>;
}
test("keyboard entry, focus trap, Escape and focus restoration work", () => {
  render(<Example />);
  const trigger = screen.getByRole("button", { name: "작품 열기" });
  trigger.focus(); userEvent.keyboard("{Enter}");
  const close = screen.getByRole("button", { name: "작품 상세 닫기" });
  expect(close).toHaveFocus(); expect(document.body.style.overflow).toBe("hidden");
  expect(screen.getByText(/추천 근거/)).toBeInTheDocument();
  fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
  expect(screen.getByRole("button", { name: /찜/ })).toHaveFocus();
  fireEvent.keyDown(document, { key: "Tab" }); expect(close).toHaveFocus();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus(); expect(document.body.style.overflow).toBe("");
});
test("inside clicks keep the modal open; close and backdrop both dismiss it", () => {
  render(<Example />);
  fireEvent.click(screen.getByText("작품 열기"));
  fireEvent.click(screen.getByText("줄거리")); expect(screen.getByRole("dialog")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "작품 상세 닫기" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("작품 열기"));
  fireEvent.click(screen.getByRole("dialog").parentElement);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
