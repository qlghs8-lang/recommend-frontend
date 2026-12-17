import React, { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import "./ContentDetailModal.css";
import {Icon} from "./Cinema";

export default function ContentDetailModal({ item, onClose, loading, error, onRetry,
  interactionState = {}, onLike, onDislike, onBookmark, actionsDisabled, actionsBusy,
  actionError, onRetryState, inline = false, artwork }) {
  const titleId = useId();
  const panel = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    if (!inline) document.body.style.overflow = "hidden";
    panel.current?.querySelector("button")?.focus({ preventScroll: true });
    const keydown = event => {
      if (event.key === "Escape") { event.preventDefault(); close.current(); }
      if (inline || event.key !== "Tab") return;
      const buttons = [...panel.current.querySelectorAll("button:not(:disabled)")];
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      if (!inline) document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [inline]);
  const detail = (
      <section ref={panel} className="content-detail-panel" role="dialog" aria-modal={!inline} aria-labelledby={titleId}>
        <button type="button" className="content-detail-close" onClick={onClose} aria-label="작품 상세 닫기">×</button>
        {artwork}
        <h2 id={titleId}>{item.title}</h2>
        {loading ? <p role="status">작품 정보를 불러오고 있습니다…</p> : error ?
          <div role="alert"><p>{error}</p><button type="button" onClick={onRetry}>다시 시도</button></div> : <>
            <div className="content-detail-meta">
              {item.type && <span>{item.type}</span>}
              {item.releaseDate && <span> · {inline?String(item.releaseDate):String(item.releaseDate).slice(0,4)}</span>}
              {item.genres && <span> · {item.genres}</span>}
              {!inline && (item.runtimeMinutes || item.episodeRuntimeMinutes) > 0 && <span> · {item.runtimeMinutes ? item.runtimeMinutes+"분":"회당 "+item.episodeRuntimeMinutes+"분"}</span>}
              {item.rating != null && item.rating !== "-" && <span> · {inline?"⭐":"★"} {item.rating}{item.ratingCount != null ? ` (${item.ratingCount})` : ""}</span>}
              {item.viewCount != null && <span> · {inline?"👀":"조회"} {item.viewCount}</span>}
            </div>
            {!inline && item.reason && <p className="content-detail-reason"><b>추천 이유</b>: {item.reason}{item.source && ` (${item.source})`}</p>}
            {inline && <b>줄거리</b>}
            <p className="content-detail-overview">{item.overview || "-"}</p>
            {inline && item.reason && <p className="content-detail-reason"><b>추천 이유</b>: {item.reason}{item.source && ` (${item.source})`}</p>}
            <div className="content-detail-actions" aria-busy={!!actionsBusy}>
              {[["👍 좋아요", "liked", onLike], ["👎 싫어요", "disliked", onDislike], ["⭐ 찜", "bookmarked", onBookmark]].map(([label, flag, action]) =>
                <button key={flag} type="button" aria-pressed={!!interactionState?.[flag]} disabled={!!actionsDisabled || !!actionsBusy}
                  onClick={action}>{inline?label:<><Icon name={flag==="bookmarked"?"bookmark":flag}/> {label.split(" ")[1]}</>}</button>)}
            </div>
            {actionError && <div role="alert"><p>{actionError}</p>{onRetryState &&
              <button type="button" disabled={!!actionsBusy} onClick={onRetryState}>반응 상태 다시 확인</button>}</div>}
          </>}
      </section>
  );
  return inline ? detail : createPortal(
    <div className="content-detail-backdrop" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      {detail}
    </div>, document.body);
}
