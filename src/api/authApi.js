import axios from "./axiosInstance";

/* ================= 로그인 ================= */
export async function loginApi(email, password) {
  const response = await axios.post("/login", {
    email,
    password
  });
  return response.data;
}

/* ================= 휴대폰 인증 요청 ================= */
export async function requestPhoneVerification(phone) {
  return axios.post("/user/phone/request", {
    phone
  });
}

/* ================= 휴대폰 인증 확인 ================= */
export async function verifyPhoneCode(phone, challengeId, code) {
  return axios.post("/user/phone/verify", {
    phone, challengeId, code
  });
}

export function clearSession() {
  localStorage.removeItem("token");
  localStorage.removeItem("nickname");
}

// Logging out revokes every token for this account, across devices.
export async function logoutApi() {
  try {
    await axios.post("/logout");
  } catch (error) {
    if (error?.response?.status !== 401) throw error;
  }
  clearSession();
}
