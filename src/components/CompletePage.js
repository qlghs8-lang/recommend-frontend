import {Entrance} from "./Cinema";
import React, { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "../styles/ui.css";
import "./CompletePage.css";

function CompletePage() {
  const navigate = useNavigate();
  const location = useLocation();

  const nickname = location.state?.nickname || "";
  const email = location.state?.email || "";

  useEffect(() => {
    sessionStorage.removeItem("termsAgreements");
  }, []);

  return (
    <Entrance>
      <h1>가입 완료</h1>
          <p className="ui-desc">
            {nickname ? `${nickname}님, 환영합니다.` : "환영합니다."}
          </p>

          {(email || nickname) && <div className="complete-summary">
            {email && (
              <div className="summary-line">
                <span className="key">이메일</span>
                <span className="val">{email}</span>
              </div>
            )}
            {nickname && (
              <div className="summary-line">
                <span className="key">닉네임</span>
                <span className="val">{nickname}</span>
              </div>
            )}
          </div>}

          <button
            className="ui-btn ui-btn--primary"
            onClick={() => navigate("/login", { replace: true })}
          >
            로그인 하러가기
          </button>

          <button
            className="ui-btn ui-btn--ghost"
            onClick={() => navigate("/", { replace: true })}
          >
            메인으로
          </button>
    </Entrance>
  );
}

export default CompletePage;
