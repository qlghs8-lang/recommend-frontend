import {Entrance} from "./Cinema";
import React from "react";
import { useNavigate } from "react-router-dom";
import "../styles/ui.css";
import "./MainPage.css";

function MainPage() {
  const navigate = useNavigate();
  const token = localStorage.getItem("token");

  return (
    <Entrance landing>
      <small>MOVIES　/　TV</small><h1>오늘은 어떤 이야기에<br/>빠져볼까요?</h1><p>취향에 맞는 영화와 시리즈를 만나보세요.<br/>AI 채팅에서 지금 보고 싶은 분위기를 말해도 좋아요.</p><div className="main-actions">
            {token ? (
              <button className="ui-btn ui-btn--primary" onClick={() => navigate("/home")}>
                홈으로 이동
              </button>
            ) : (
              <>
                <button className="ui-btn ui-btn--primary" onClick={() => navigate("/login")}>
                  로그인
                </button>
                <button className="ui-btn ui-btn--ghost" onClick={() => navigate("/terms")}>
                  회원가입
                </button>
              </>
            )}
          </div>
    </Entrance>
  );
}

export default MainPage;
