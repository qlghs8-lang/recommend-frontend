// src/api/axiosInstance.js
import axios from "axios";

const axiosInstance = axios.create({
  baseURL: process.env.REACT_APP_API_BASE_URL ?? "http://localhost:8080",
  headers: { "Content-Type": "application/json" },
});

axiosInstance.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const url = error?.config?.url || "";

    // 공개/인증/회원가입 관련 요청은 "세션 만료"로 취급하지 않음
    const skipAuthExpired =
      url.startsWith("/public/") ||
      url.split("?")[0] === "/users" ||
      url.split("?")[0] === "/login" ||
      url.startsWith("/users/check-email") ||
      url.startsWith("/users/check-nickname");

    // A delayed response must only expire the credential used by that request.
    const token = localStorage.getItem("token");
    const sentAuthorization = error?.config?.headers?.Authorization;
    if (!skipAuthExpired && status === 401 && token && sentAuthorization === `Bearer ${token}`) {
      localStorage.removeItem("token");

      window.dispatchEvent(
        new CustomEvent("auth:expired", {
          detail: {
            status,
            message: "세션이 만료되었습니다. 다시 로그인해주세요.",
          },
        })
      );
    }

    return Promise.reject(error);
  }
);

export default axiosInstance;
