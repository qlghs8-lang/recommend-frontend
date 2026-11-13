import axios from "./axiosInstance";
import { logoutApi } from "./authApi";

jest.mock("./axiosInstance", () => ({ post: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.setItem("token", "current-token");
  localStorage.setItem("nickname", "tester");
});

test("logout waits for server revocation before clearing local credentials", async () => {
  let complete;
  axios.post.mockReturnValue(new Promise(resolve => { complete = resolve; }));
  const pending = logoutApi();
  expect(localStorage.getItem("token")).toBe("current-token");
  expect(axios.post).toHaveBeenCalledWith("/logout");
  complete({ status: 200 });
  await pending;
  expect(localStorage.getItem("token")).toBeNull();
  expect(localStorage.getItem("nickname")).toBeNull();
});

test("server failure preserves credentials so revocation can be retried", async () => {
  axios.post.mockRejectedValue({ response: { status: 500 } });
  await expect(logoutApi()).rejects.toBeDefined();
  expect(localStorage.getItem("token")).toBe("current-token");
});

test("an already invalid token can be cleared", async () => {
  axios.post.mockRejectedValue({ response: { status: 401 } });
  await logoutApi();
  expect(localStorage.getItem("token")).toBeNull();
});
