import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import RegisterPage from "./RegisterPage";
import MyPage from "./MyPage";
import axios from "../api/axiosInstance";
import { checkEmail, checkNickname, registerUser } from "../api/userApi";

jest.mock("../api/axiosInstance", () => ({ post: jest.fn(), get: jest.fn(), put: jest.fn() }));
jest.mock("../api/userApi", () => ({
  checkEmail: jest.fn(), checkNickname: jest.fn(), registerUser: jest.fn(),
}));
const change = (placeholder, value) => fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
const renderPage = Component => render(<MemoryRouter><Component /></MemoryRouter>);
beforeEach(() => {
  jest.clearAllMocks();
  sessionStorage.setItem("termsAgreements", JSON.stringify({ service: true, privacy: true, age14: true }));
  localStorage.setItem("token", "jwt");
  Object.defineProperty(window, "crypto", { configurable: true,
    value: { getRandomValues: bytes => { bytes.fill(12); return bytes; } } });
  checkEmail.mockResolvedValue("OK");
  checkNickname.mockResolvedValue("OK");
  window.alert = jest.fn();
  axios.get.mockImplementation(url => Promise.resolve({ data: url === "/user/me" ?
    { email: "a@example.com", nickname: "tester", phone: "", phoneVerified: false } : {} }));
});
afterEach(() => { jest.useRealTimers(); });

async function verifyRegistrationPhone() {
  axios.post.mockResolvedValueOnce({ data: { challengeId: "challenge", expiresInSeconds: 180, resendAfterSeconds: 60 } })
    .mockResolvedValueOnce({ data: { verificationTicket: "ticket", expiresInSeconds: 300 } });
  change("휴대폰 번호", "010-1234-5678");
  fireEvent.click(screen.getByRole("button", { name: "인증번호 전송" }));
  await screen.findByText("인증번호가 전송되었습니다.");
  change("인증번호 입력", "123456");
  fireEvent.click(screen.getByRole("button", { name: "인증확인" }));
  await screen.findByText("휴대폰 인증 완료 — 5분 이내에 가입해주세요.");
}
async function fillRequired() {
  change("이메일", "a@example.com");
  change("닉네임", "tester");
  change("비밀번호 (영문 + 숫자 + 8~72자리)", "password123");
  change("비밀번호 확인", "password123");
  const buttons = screen.getAllByRole("button", { name: "중복확인" });
  fireEvent.click(buttons[0]); fireEvent.click(buttons[1]);
  await screen.findByText("사용 가능한 이메일입니다.");
  await screen.findByText("사용 가능한 닉네임입니다.");
}

test("signup sends matching requester, challenge and one-use proof", async () => {
  renderPage(RegisterPage);
  fireEvent.click(screen.getByRole("button",{name:"펼치기"}));
  await verifyRegistrationPhone();
  const token = axios.post.mock.calls[0][1].requesterToken;
  expect(token).toMatch(/^[a-f0-9]{64}$/);
  expect(axios.post).toHaveBeenNthCalledWith(2, "/public/phone/verify", {
    phone: "01012345678", code: "123456", challengeId: "challenge", requesterToken: token,
  });
  await fillRequired();
  registerUser.mockResolvedValue({});
  fireEvent.click(screen.getByRole("button", { name: "회원가입 완료" }));
  await waitFor(() => expect(registerUser).toHaveBeenCalledWith(expect.objectContaining({
    phone: "01012345678", phoneRequesterToken: token, phoneVerificationTicket: "ticket",
  })));
});

test("editing phone invalidates proof and prevents signup", async () => {
  renderPage(RegisterPage);
  fireEvent.click(screen.getByRole("button",{name:"펼치기"}));
  await verifyRegistrationPhone(); await fillRequired();
  change("휴대폰 번호", "01099998888");
  expect(screen.getByPlaceholderText("인증번호 입력")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "회원가입 완료" }));
  expect(await screen.findByText("휴대폰 인증을 완료해주세요.")).toBeInTheDocument();
  expect(registerUser).not.toHaveBeenCalled();
});

test("provider failure displays server message and cannot confirm", async () => {
  axios.post.mockRejectedValue({ response: { status: 503, data: "문자 발송 서비스가 설정되지 않았습니다." } });
  renderPage(RegisterPage);
  fireEvent.click(screen.getByRole("button",{name:"펼치기"}));
  change("휴대폰 번호", "01012345678");
  fireEvent.click(screen.getByRole("button", { name: "인증번호 전송" }));
  expect(await screen.findByText("문자 발송 서비스가 설정되지 않았습니다.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "인증확인" })).toBeDisabled();
});

test("phone cannot change while delivery is in flight", async () => {
  let resolve;
  axios.post.mockImplementation(() => new Promise(r => { resolve = r; }));
  renderPage(RegisterPage);
  fireEvent.click(screen.getByRole("button",{name:"펼치기"}));
  change("휴대폰 번호", "01012345678");
  fireEvent.click(screen.getByRole("button", { name: "인증번호 전송" }));
  expect(screen.getByPlaceholderText("휴대폰 번호")).toBeDisabled();
  expect(screen.getByRole("button", { name: "회원가입 완료" })).toBeDisabled();
  await act(async () => resolve({ data: { challengeId: "c", expiresInSeconds: 180, resendAfterSeconds: 60 } }));
});

test("expired signup ticket allows fresh verification", async () => {
  jest.useFakeTimers();
  renderPage(RegisterPage);
  fireEvent.click(screen.getByRole("button",{name:"펼치기"}));
  await verifyRegistrationPhone();
  act(() => { jest.advanceTimersByTime(301000); });
  expect(screen.getByText("인증 시간이 만료되었습니다. 다시 요청해주세요.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "인증번호 전송" })).toBeEnabled();
});

test("account confirmation sends phone and challenge then refreshes verified state", async () => {
  renderPage(MyPage);
  fireEvent.click(screen.getByRole("button",{name:"휴대폰 인증 메뉴"}));
  await waitFor(() => expect(screen.getByPlaceholderText("휴대폰 번호")).toBeEnabled());
  axios.post.mockResolvedValueOnce({ data: { challengeId: "account-challenge", expiresInSeconds: 180, resendAfterSeconds: 60 } })
    .mockResolvedValueOnce({ data: "휴대폰 인증 완료" });
  change("휴대폰 번호", "010-1234-5678");
  fireEvent.click(screen.getByRole("button", { name: "인증번호 요청" }));
  await screen.findByText("인증번호를 발송했습니다.");
  change("인증번호(6자리)", "123456");
  axios.get.mockResolvedValue({ data: { phone: "01012345678", verifiedPhone: "01012345678", phoneVerified: true } });
  fireEvent.click(screen.getByRole("button", { name: "인증 완료" }));
  await screen.findByText("휴대폰 인증 완료");
  expect(axios.post).toHaveBeenLastCalledWith("/user/phone/verify", {
    phone: "01012345678", challengeId: "account-challenge", code: "123456",
  });
  await screen.findByText("인증됨 (01012345678)");
});

test("editing account phone discards pending challenge", async () => {
  renderPage(MyPage);
  fireEvent.click(screen.getByRole("button",{name:"휴대폰 인증 메뉴"}));
  await waitFor(() => expect(screen.getByPlaceholderText("휴대폰 번호")).toBeEnabled());
  axios.post.mockResolvedValue({ data: { challengeId: "c", expiresInSeconds: 180, resendAfterSeconds: 60 } });
  change("휴대폰 번호", "01012345678");
  fireEvent.click(screen.getByRole("button", { name: "인증번호 요청" }));
  await screen.findByText("인증번호를 발송했습니다.");
  change("휴대폰 번호", "01099998888");
  expect(screen.getByRole("button", { name: "인증 완료" })).toBeDisabled();
});


test("password change success clears session while failure preserves it", async () => {
  renderPage(MyPage);
  await screen.findByDisplayValue("tester");
  fireEvent.click(screen.getByRole("button",{name:"비밀번호 변경 메뉴"}));
  change("현재 비밀번호", "oldpass123");
  change("새 비밀번호", "newpass123");
  axios.put.mockRejectedValueOnce({ response: { status: 400, data: "현재 비밀번호가 일치하지 않습니다." } });
  fireEvent.click(screen.getByRole("button", { name: "비밀번호 변경" }));
  await screen.findByText("현재 비밀번호가 일치하지 않습니다.");
  expect(localStorage.getItem("token")).toBe("jwt");
  axios.put.mockResolvedValueOnce({ data: "비밀번호가 변경되었습니다." });
  fireEvent.click(screen.getByRole("button", { name: "비밀번호 변경" }));
  await waitFor(() => expect(localStorage.getItem("token")).toBeNull());
  expect(window.alert).toHaveBeenCalledWith(expect.stringContaining("다시 로그인"));
});
