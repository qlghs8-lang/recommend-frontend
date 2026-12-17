import {Entrance, Icon} from "./Cinema";
import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { loginApi } from "../api/authApi";
import axiosInstance from "../api/axiosInstance";
import "../styles/ui.css";
import "./LoginPage.css";

function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");

  const navigate = useNavigate();
  const location = useLocation();

  // AuthWatcher 등에서 전달한 메시지 표시 (세션 만료/권한 없음 등)
  useEffect(() => {
    const m = location.state?.msg;
    if (m) setMsg(m);
  }, [location.state]);

  // 이미 로그인된 상태면 role 확인 후 이동
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;

    const redirectByRole = async () => {
      try {
        const res = await axiosInstance.get("/user/me");
        const role = res?.data?.role || "";

        // role 캐시(ProtectedRoute / 빠른 분기용)
        localStorage.setItem("role", role);

        const isAdmin = role === "ADMIN" || role === "ROLE_ADMIN";
        navigate(isAdmin ? "/admin" : "/home", { replace: true });
      } catch (e) {
        // 토큰이 깨졌거나 만료된 경우(axiosInstance에서 토큰 지울 수 있음)
        localStorage.removeItem("token");
        localStorage.removeItem("role");
      }
    };

    redirectByRole();
  }, [navigate]);

  const [visible,setVisible]=useState(false);
  const [busy,setBusy]=useState(false);
  const handleLogin = async (event) => {
    event.preventDefault();
    if (busy || !email || !password) return;
    setBusy(true);
    try {
      setMsg("");

      const res = await loginApi(email, password);

      // token / nickname 저장
      localStorage.setItem("token", res.token);
      localStorage.setItem("nickname", res.nickname);

      // 로그인 직후 role 확인 후 이동 + role 캐시
      const me = await axiosInstance.get("/user/me");
      const role = me?.data?.role || "";
      localStorage.setItem("role", role);

      const isAdmin = role === "ADMIN" || role === "ROLE_ADMIN";
      navigate(isAdmin ? "/admin" : "/home", { replace: true });
    } catch (e) {
      localStorage.removeItem("token");
      localStorage.removeItem("role");
      setMsg("로그인 실패. 이메일 혹은 비밀번호를 확인하세요.");
    } finally { setBusy(false);
    }
  };

  return (
    <Entrance>
      <h1>로그인</h1><form onSubmit={handleLogin}><div className="ui-field">
            <div className="ui-label">이메일</div>
            <input
              className="ui-input"
              aria-label="이메일" placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </div>

          <div className="ui-field">
            <div className="ui-label">비밀번호</div>
            <input
              className="ui-input"
              aria-label="비밀번호" placeholder="비밀번호"
              type={visible?"text":"password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              />
            <button className="reveal" type="button" aria-label={visible?"비밀번호 숨기기":"비밀번호 표시"} aria-pressed={visible} onClick={()=>setVisible(!visible)}><Icon name="eye"/></button>
          </div>
          <div className="login-actions">
            <button
              type="submit"
              className="ui-btn ui-btn--primary"

              disabled={busy || !email || !password}
              title={!email || !password ? "이메일/비밀번호를 입력하세요" : ""}
            >
              {busy?"로그인 중…":"로그인"}
            </button>

            <p>아직 계정이 없으신가요? <button type="button" onClick={() => navigate("/terms")}>회원가입</button></p>
          </div>

          {msg && <p role="alert" className="ui-msg ui-msg--error">{msg}</p>}</form>
    </Entrance>
  );
}

export default LoginPage;
