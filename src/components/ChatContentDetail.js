import React, { useCallback, useEffect, useRef, useState } from "react";
import { getContentDetail } from "../api/contentApi";
import { interactionApi } from "../api/interactionApi";
import ContentDetailModal from "./ContentDetailModal";

import { posterForCatalog } from "./ChatRecommendation";

function DetailArt({ backdrop, poster }) {
  const [failed, setFailed] = useState([]);
  const background = posterForCatalog(backdrop);
  const cover = posterForCatalog(poster);
  const wide = background && !failed.includes(background);
  const src = wide ? background : cover;
  return <div className="chat-hero" aria-hidden="true">
    {src && !failed.includes(src) && <>
      {!wide && <img className="chat-blur" src={src} alt="" />}
      <img key={src} className={wide ? "chat-wide" : "chat-cover"} src={src} alt=""
        onError={() => setFailed(previous => [...previous, src])} />
    </>}
  </div>;
}

const validState = value => value && ["liked", "disliked", "bookmarked"].every(key => typeof value[key] === "boolean");

export default function ChatContentDetail({ content, onClose }) {
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState(null);
  const [actionError, setActionError] = useState("");
  const [actionsBusy, setActionsBusy] = useState(false);
  const request = useRef(null);
  const actionPending = useRef(false);
  const token = localStorage.getItem("token");
  const current = useCallback(controller => request.current === controller && !controller.signal.aborted
    && localStorage.getItem("token") === token, [token]);

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    setLoading(true); setError(""); setItem(null); setState(null); setActionError("");
    async function load() {
      try {
        const detail = await getContentDetail(content.id, controller.signal);
        if (!current(controller)) return;
        if (detail?.id !== content.id || !detail.title?.trim()) throw new Error("Invalid content");
        setItem(detail); setLoading(false);
        // A view failure must not hide successfully loaded public information.
        interactionApi.view(content.id, controller.signal).catch(() => {});
        try {
          const result = await interactionApi.state(content.id, controller.signal);
          if (!current(controller)) return;
          if (!validState(result.data)) throw new Error("Invalid interaction state");
          setState(result.data);
        } catch {
          if (current(controller)) setActionError("반응 상태를 불러오지 못했습니다.");
        }
      } catch (failure) {
        if (!current(controller)) return;
        setLoading(false);
        setError(failure.response?.status === 404 ? "삭제되었거나 더 이상 제공되지 않는 작품입니다." : "작품 정보를 불러오지 못했습니다. 다시 시도해 주세요.");
      }
    }
    load();
    return () => { controller.abort(); if (request.current === controller) request.current = null; };
  }, [content.id, current, attempt]);

  async function react(kind) {
    const controller = request.current;
    if (!controller || !current(controller) || actionPending.current || (kind !== "state" && !state)) return;
    actionPending.current = true; setActionsBusy(true); setActionError("");
    try {
      const result = await interactionApi[kind](content.id, controller.signal);
      if (!current(controller)) return;
      if (!validState(result.data)) throw new Error("Invalid interaction state");
      setState(result.data);
    } catch {
      if (current(controller)) {
        setState(null);
        setActionError("반응 상태를 확인하지 못했습니다. 다시 확인해 주세요.");
      }
    } finally {
      actionPending.current = false;
      if (current(controller)) setActionsBusy(false);
    }
  }
  const detail = { ...content, ...item, reason: content.reason || item?.reason };
  return <ContentDetailModal inline item={detail}
    artwork={<DetailArt backdrop={item?.backdropUrl || content.backdropUrl} poster={item?.posterUrl || content.posterUrl} />} onClose={onClose} loading={loading} error={error}
    onRetry={() => setAttempt(value => value + 1)} interactionState={state} actionsDisabled={!state}
    actionsBusy={actionsBusy} actionError={actionError} onRetryState={() => react("state")}
    onLike={() => react("like")} onDislike={() => react("dislike")} onBookmark={() => react("bookmark")} />;
}
