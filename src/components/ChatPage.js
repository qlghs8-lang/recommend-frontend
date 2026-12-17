import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import {
  CHAT_MAX_INPUT_CHARS, chatErrorMessage, listChatRooms, createChatRoom,
  loadChatHistory, deleteChatRoom,
} from "../api/chatApi";
import { streamRoomMessage, stopRoomMessage } from "../api/chatStream";
import "./ChatPage.css";
import CatalogCredits from "./CatalogCredits";
import ChatContentDetail from "./ChatContentDetail";
import ChatSourceText from "./ChatSourceText";
import ChatRecommendation, { recommendationFor } from "./ChatRecommendation";

function contentLinks(message) {
  return message.role === "assistant" && Array.isArray(message.contents)
    ? message.contents.filter(item => Number.isSafeInteger(item?.id) && item.id > 0 && typeof item.title === "string" && item.title.trim()).slice(0, 5) : [];
}

const sessionToken = () => localStorage.getItem("token");
function watchSession(notify) {
  const changed = event => {
    if (event.storageArea === localStorage && (event.key === "token" || event.key === null)) notify();
  };
  window.addEventListener("storage", changed);
  window.addEventListener("auth:expired", notify);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener("auth:expired", notify);
  };
}

export default function ChatPage() {
  const token = useSyncExternalStore(watchSession, sessionToken);
  const firstToken = useRef(token);
  const [params] = useSearchParams();
  const firstRoom = useRef(params.get("room"));
  // Replacing the session unmounts every private state and pending detail/send.
  // A room URL from the previous account must not bootstrap the new account.
  return token ? <ChatSession key={token} token={token}
    requestedRoom={token === firstToken.current ? firstRoom.current : null} /> : <Navigate to="/login" replace
      state={{ msg: "세션이 만료되었거나 로그아웃되었습니다. 다시 로그인해 주세요." }} />;
}

function ChatSession({ token, requestedRoom }) {
  const [rooms, setRooms] = useState([]);
  const [roomPage, setRoomPage] = useState(null);
  const [room, setRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const [historyPage, setHistoryPage] = useState(null);
  // Session-local only. History reads never write into the editor.
  const [editors, setEditors] = useState({});
  const { draft = "", recovery } = editors[room?.id] ?? {};
  const [confirming, setConfirming] = useState(false);
  const guarded = !!recovery && draft.trim() === recovery.text;
  const updateEditor = patch => setEditors(previous => ({
    ...previous, [room.id]: { ...previous[room.id], ...patch },
  }));
  const setDraft = value => {
    setConfirming(false);
    updateEditor({ draft: value });
  };
  const clearEditor = () => setEditors(previous => {
    const next = { ...previous };
    delete next[room.id];
    return next;
  });
  const [busy, setBusy] = useState("load");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [failedAction, setFailedAction] = useState(null);
  const [ready, setReady] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selectedContent, setSelectedContent] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const returnPosition = useRef(null);
  const selectedCard = useRef(null);
  const selectContent = (content, card) => {
    selectedCard.current = card;
    if (!selectedContent) returnPosition.current = listRef.current.parentElement.scrollTop;
    setDrawer(false);
    setSelectedContent(content);
  };
  useLayoutEffect(() => {
    const list = listRef.current;
    if (selectedContent) {
      selectedCard.current?.scrollIntoView?.({ block: "nearest" });
    } else if (returnPosition.current !== null) {
      list.parentElement.scrollTop = returnPosition.current;
      returnPosition.current = null;
    }
  }, [selectedContent]);
  useEffect(() => {
    if (!drawer) return;
    const escape = event => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setDrawer(false);
    };
    document.addEventListener("keydown", escape, true);
    return () => document.removeEventListener("keydown", escape, true);
  }, [drawer]);
  const [, setSearchParams] = useSearchParams();
  const updateParams = useRef(setSearchParams);
  updateParams.current = setSearchParams;
  const initialRoom = useRef(requestedRoom);
  const activeRequest = useRef(null);
  const pendingSend = useRef(null);
  const mounted = useRef(false);
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const listRef = useRef(null);
  const olderButton = useRef(null);
  const readingPosition = useRef(null);
  const composing = useRef(false);

  const perform = useCallback(async (kind, task) => {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    if (kind === "load") { setSelectedContent(null); setDrawer(false); }
    setConfirming(false); setBusy(kind); setError(""); setFailedAction(null);
    const current = () => activeRequest.current === controller
      && !controller.signal.aborted && localStorage.getItem("token") === token;
    try {
      await task(controller.signal, current);
    } catch (failure) {
      if (current()) {
        setError(kind === "history-check" ? "대화 기록을 불러오지 못했습니다." : chatErrorMessage(failure));
        setFailedAction(kind);
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null; setBusy("");
      }
    }
  }, [token]);

  const showHistory = useCallback((data) => {
    setRoom(data.room); setMessages(data.messages); setHistoryPage(data);
    updateParams.current({ room: String(data.room.id) }, { replace: true });
    // A new pair is observable, but history has no request ID to prove attribution.
    setEditors(previous => {
      const editor = previous[data.room.id];
      if (!editor?.recovery) return previous;
      const { text, lastId } = editor.recovery;
      const pair = data.messages.some((item, index) => item.role === "user" && item.text === text
        && Number.isSafeInteger(item.id) && item.id > lastId
        && data.messages[index + 1]?.role === "assistant" && data.messages[index + 1].id > item.id);
      return { ...previous, [data.room.id]: { ...editor, recovery: { text, lastId, pair } } };
    });
    setDeleting(false);
    setSelectedContent(null);
  }, []);

  useEffect(() => {
    mounted.current = true;
    setReady(false); setRoom(null); setMessages([]); setRooms([]); setEditors({});
    setSelectedContent(null);
    perform("load", async (signal, current) => {
      const page = await listChatRooms(signal);
      if (!current()) return;
      setRooms(page.rooms); setRoomPage(page);
      const requested = initialRoom.current;
      const id = requested && /^[1-9]\d*$/.test(requested) ? requested : page.rooms[0]?.id;
      if (id) {
        const data = await loadChatHistory(id, signal);
        if (!current()) return;
        showHistory(data);
      }
      setReady(true);
    });
    return () => { mounted.current = false; activeRequest.current?.abort(); activeRequest.current = null; };
  }, [perform, showHistory]);

  useLayoutEffect(() => {
    const anchor = readingPosition.current;
    readingPosition.current = null;
    if (!anchor || !listRef.current?.contains(anchor.item)) return;
    // Correct only the displacement left after native scroll anchoring.
    listRef.current.parentElement.scrollTop += anchor.item.getBoundingClientRect().top - anchor.top;
    if (anchor.focused && !olderButton.current) anchor.item.focus({ preventScroll: true });
  }, [messages]);

  useEffect(() => {
    const viewport = window.visualViewport;
    let height = viewport?.height ?? window.innerHeight;
    const keepInputVisible = () => {
      const next = viewport?.height ?? window.innerHeight;
      const shrinking = next < height;
      height = next;
      const input = inputRef.current;
      if (!shrinking || !input || document.activeElement !== input || (viewport && viewport.scale !== 1)) return;
      const hidden = input.getBoundingClientRect().bottom - (viewport?.offsetTop ?? 0) - next;
      if (hidden > 0) window.scrollBy(0, Math.ceil(hidden));
    };
    const target = viewport ?? window;
    target.addEventListener("resize", keepInputVisible);
    return () => target.removeEventListener("resize", keepInputVisible);
  }, []);

  // Prepending history should leave both end-follow effects idle.
  const followBusy = busy === "older" ? "" : busy;
  useEffect(() => {
    if (!followBusy && !document.querySelector(".content-detail-panel")) inputRef.current?.focus();
  }, [followBusy]);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [room?.id, followBusy]);

  const openRoom = (id, kind = "load") => perform(kind, async (signal, current) => {
    const data = await loadChatHistory(id, signal);
    if (!current()) return;
    if (data.room?.id !== id) throw new Error("Invalid room");
    showHistory(data); setReady(true);
  });
  const newRoom = (question = "") => perform("load", async (signal, current) => {
    const created = await createChatRoom(signal);
    if (!current()) return;
    setRooms(previous => [created, ...previous]);
    if (question) setEditors(previous => ({ ...previous, [created.id]: { draft: question } }));
    showHistory({ room: created, messages: [], hasMore: false, nextBefore: null });
    setReady(true);
  });
  const rememberAttempt = () => updateEditor({ recovery: {
    text: draft.trim(), lastId: messages.length ? messages[messages.length - 1].id : 0,
  } });
  const send = (event, explicitRetry = false) => {
    event.preventDefault();
    const text = draft.trim();
    if (guarded && !(explicitRetry && confirming)) return;
    if (activeRequest.current || !ready || !room || busy || !text || draft.length > CHAT_MAX_INPUT_CHARS) return;
    setProgress("");
    pendingSend.current = perform("send", async (signal, current) => {
      let turn;
      try {
        turn = await streamRoomMessage(room.id, text, signal, stage => {
          if (current()) setProgress(stage);
        });
      } catch (failure) {
        // Explicit rejections did not save this turn. Transport failures can follow a commit.
        if (current() && ![400, 401, 403, 404, 409, 429].includes(failure?.response?.status)) {
          rememberAttempt();
        }
        throw failure;
      }
      if (!current()) return;
      setMessages(previous => [...previous, ...turn.messages]);
      setRoom(turn.room);
      setRooms(previous => previous.map(item => item.id === turn.room.id ? turn.room : item));
      clearEditor();
    });
  };
  const stop = async () => {
    if (busy !== "send" || !activeRequest.current) return;
    rememberAttempt();
    stopRoomMessage(activeRequest.current); // Stream client also sends authenticated server cancellation.
    setBusy("stopping"); setProgress("");
    await pendingSend.current;
    if (!mounted.current || localStorage.getItem("token") !== token) return;
    // A committed turn can win the cancellation race; never resubmit or invent partial messages.
    await openRoom(room.id, "history-check");
  };
  const removeRoom = () => perform("load", async (signal, current) => {
    await deleteChatRoom(room.id, signal);
    if (!current()) return;
    setRooms(previous => previous.filter(item => item.id !== room.id));
    setRoom(null); setMessages([]); setHistoryPage(null); clearEditor(); setDeleting(false);
    setSearchParams({}, { replace: true });
  });
  const olderMessages = () => perform("older", async (signal, current) => {
    const data = await loadChatHistory(room.id, signal, historyPage.nextBefore);
    if (!current()) return;
    const item = listRef.current?.firstElementChild;
    if (item) readingPosition.current = {
      item, top: item.getBoundingClientRect().top, focused: document.activeElement === olderButton.current,
    };
    setMessages(previous => [...data.messages, ...previous]); setHistoryPage(data);
  });
  const moreRooms = () => perform("load", async (signal, current) => {
    const data = await listChatRooms(signal, roomPage.nextBefore);
    if (!current()) return;
    setRooms(previous => [...previous, ...data.rooms.filter(item => !previous.some(old => old.id === item.id))]);
    setRoomPage(data);
  });
  const refreshRooms = () => perform("load", async (signal, current) => {
    const data = await listChatRooms(signal);
    if (current()) { setRooms(data.rooms); setRoomPage(data); setReady(true); }
  });
  const sendRelatedFailure = failedAction === "send" || failedAction === "history-check";

  return (
    <div className={`chat-page${selectedContent ? " inspecting" : ""}${drawer ? " drawer-open" : ""}`}>
      <header className="chat-header">
        <button className="chat-menu" aria-label="대화 목록 열기" aria-expanded={drawer} onClick={() => setDrawer(true)}>☰</button>
        <Link className="chat-brand" to="/home">Recommend</Link>
        <nav aria-label="채팅 메뉴"><Link to="/home">콘텐츠 홈</Link><Link to="/mypage">마이페이지</Link></nav>
      </header>
      <main className="chat-shell">
        {drawer && <button className="chat-shade" aria-label="대화 목록 닫기" onClick={() => setDrawer(false)} />}
        <div className="chat-rail">
          <button aria-label="대화 기록 펼치기" onClick={() => setDrawer(true)}>›</button>
          <button aria-label="새 대화 만들기" disabled={!!busy} onClick={() => newRoom()}>＋</button>
        </div>
        <section className="chat-rooms" aria-label="저장된 대화">
          <button className="chat-new" disabled={!!busy} onClick={() => newRoom()}><span aria-hidden="true">＋ </span>새 대화</button>
          <h2>최근 대화<button aria-label="대화 목록 새로고침" disabled={!!busy} onClick={refreshRooms}>⟳</button></h2>
          <ul>{rooms.map(item => <li key={item.id}>
            <button type="button" disabled={!!busy} aria-pressed={room?.id === item.id}
              onClick={() => openRoom(item.id)} title={item.title}><span>{item.title}</span>
              {item.updatedAt && <small aria-hidden="true">{new Date(item.updatedAt).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })}</small>}</button>
          </li>)}</ul>
          {roomPage?.hasMore && <button type="button" className="chat-secondary" disabled={!!busy}
            onClick={moreRooms}>대화방 더 보기</button>}
          {!rooms.length && !busy && <p>저장된 대화가 없습니다. 새 대화를 시작해 주세요.</p>}
          <p id="chat-catalog" className="chat-catalog">내부 카탈로그에서 작품을 추천하며, 요청에 따라 외부 TMDB에서도 찾습니다.
            TMDB 결과에는 미등록 작품도 포함될 수 있습니다.</p>
          <details><summary>이용 안내 · 출처</summary>
            <aside className="chat-notice" id="chat-scope">
              <p>대화는 계정에 저장되어 새로고침 후에도 이어집니다. 같은 방의 최근 대화 일부를 AI에 전달합니다.
                오래된 내용은 맥락에서 제외될 수 있습니다.</p>
              <p>장르·공개 연도는 확인 가능한 범위에서 반영합니다. 제작 국가·최저 평점은 필터로 지원하지 않습니다.</p>
              <p>
                이전 답변의 작품 정보는 현재와 다를 수 있습니다. 개인정보는 입력하지 마세요.</p>
            </aside>
            <CatalogCredits />
          </details>
        </section>
        <div className="chat-stage">
          <div className="chat-heading"><h1>AI 채팅</h1>
          {room && <div className="chat-room-actions">
            <h2>{room.title}</h2>
            <button type="button" className="chat-secondary" disabled={!!busy} onClick={() => setDeleting(true)}>대화 삭제</button>
          </div>}
          </div>
          {deleting && <div className="chat-delete" role="group" aria-label="대화 삭제 확인">
            <p>이 대화방과 모든 메시지를 삭제할까요?</p>
            <button type="button" disabled={!!busy} onClick={removeRoom}>삭제 확인</button>
            <button type="button" disabled={!!busy} onClick={() => setDeleting(false)}>취소</button>
          </div>}
          <section className="chat-conversation" aria-label="대화">
            {historyPage?.hasMore && <button ref={olderButton} type="button" className="chat-secondary"
              disabled={!!busy && busy !== "older"} aria-disabled={!!busy}
              onClick={olderMessages}>이전 메시지 더 보기</button>}
            {ready && messages.length === 0 && <div className="chat-empty">
              <div className="chat-star" aria-hidden="true">✧</div>
              <strong>✦　AI 큐레이터</strong>
              <h2>오늘은 어떤 이야기가 끌리세요?</h2>
              <div className="chat-prompts">
                {[
                  ["✈", "여행지에서 시작되는 로맨스", "여행지에서 시작되는 로맨스 영화를 추천해 줘."],
                  ["♧", "따뜻한 힐링 영화", "따뜻한 분위기의 영화를 추천해 줘."],
                  ["⚲", "반전이 있는 스릴러", "반전이 있는 스릴러를 추천해 줘."],
                  ["◇", "주말에 몰아볼 시리즈", "주말에 몰아볼 시리즈를 추천해 줘."],
                ].map(([icon, label, question]) => <button key={label} aria-label={question} disabled={!!busy}
                  onClick={() => {
                    if (!room) return newRoom(question);
                    setDraft(question); inputRef.current?.focus();
                  }}><span aria-hidden="true">{icon}</span>{label}</button>)}
              </div>
            </div>}
            <ol ref={listRef} className="chat-messages" aria-label="메시지 목록" aria-live="polite" aria-relevant="additions text">
              {messages.map(message => {
                const contents = contentLinks(message);
                const recommendation = recommendationFor(message, contents);
                return <li key={message.id} tabIndex={-1} className={`chat-message chat-message--${message.role}${recommendation ? " chat-message--recommendation" : ""}`}>
                  <span className="chat-speaker">{message.role === "user" ? "나" : "AI 큐레이터"}</span>
                  {recommendation ? <ChatRecommendation recommendation={recommendation} selectedId={selectedContent?.id} onSelectContent={selectContent} /> : <>
                    <p><ChatSourceText text={message.text} assistant={message.role === "assistant"} /></p>
                    {contents.length > 0 && <ul className="chat-content-list" aria-label="답변의 작품 목록">
                      {contents.map(content => <li key={content.id}>
                        <button type="button" className={`chat-content-card${selectedContent?.id === content.id ? " is-selected" : ""}`} aria-haspopup="dialog"
                          aria-label={`${content.title} 상세 보기`} onClick={event => selectContent(content, event.currentTarget)}>
                          {content.posterUrl && <img src={content.posterUrl} alt="" loading="lazy" />}
                          <span><strong>{content.title}</strong>{content.type && <small>{content.type}</small>}<small>상세 보기 ↗</small></span>
                        </button>
                      </li>)}
                    </ul>}
                  </>}
                </li>;
              })}
            </ol>
            {busy && <p className="chat-status" role="status">{busy === "send"
              ? progress === "saving" ? "검증된 답변을 저장하고 있습니다…" : "AI가 답변을 작성하고 있습니다…"
              : "대화를 불러오고 있습니다…"}</p>}
            {busy === "send" && <button type="button" className="chat-secondary" onClick={stop}>답변 중단</button>}
            {error && <p className="chat-error" role="alert">{error}
              {sendRelatedFailure && " 작성한 내용은 유지됩니다. 다시 보내기 전에 대화 기록을 확인해 주세요."}</p>}
            {guarded && !busy && <p className="chat-status" role="status">
              {recovery.pair === true ? "같은 질문과 답변이 기록에 새로 나타났습니다."
                : recovery.pair === false ? "최근 기록에서 새 답변을 찾지 못했습니다. 나중에 저장될 수 있습니다."
                : "이 질문의 저장 여부를 확인할 수 없습니다."}
              {" "}기록 확인은 대화만 불러옵니다. 다시 보내면 답변이 중복될 수 있습니다.
            </p>}
            {(guarded || (error && sendRelatedFailure)) && room && <button type="button" className="chat-secondary"
              disabled={!!busy} onClick={() => openRoom(room.id, "history-check")}>현재 대화 기록 확인</button>}
            {guarded && !busy && (confirming ? <>
              <button type="button" className="chat-secondary" onClick={() => setConfirming(false)}>취소</button>
              <button type="button" className="chat-secondary"
                onClick={event => { if (event.detail < 2) send(event, true); }}>같은 질문 다시 전송</button>
            </> : <button type="button" className="chat-secondary" onClick={() => setConfirming(true)}>다시 보내기 확인</button>)}
            <div ref={endRef} />
          </section>
          <form className="chat-composer" onSubmit={send} aria-label="메시지 전송">
            <label htmlFor="chat-input">메시지</label>
            <textarea id="chat-input" ref={inputRef} rows={1} value={draft} disabled={(!!busy && busy !== "history-check") || !ready || !room}
              maxLength={CHAT_MAX_INPUT_CHARS} aria-describedby="chat-input-help chat-catalog chat-scope"
              placeholder={room ? "어떤 영화나 TV 프로그램을 찾고 있나요?" : "새 대화 또는 추천 질문을 선택해 주세요"}
              onChange={event => setDraft(event.target.value)}
              onCompositionStart={() => { composing.current = true; }}
              onCompositionEnd={() => { composing.current = false; }}
              onKeyDown={event => {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)
                    && !composing.current && !event.nativeEvent.isComposing) send(event);
              }} />
            <div className="chat-composer-footer">
              <span id="chat-input-help">Ctrl / ⌘ + Enter로 전송 · {draft.length.toLocaleString()} / 2,000</span>
              <button className="chat-send" type="submit" disabled={guarded || !!busy || !ready || !room || !draft.trim()
                || draft.length > CHAT_MAX_INPUT_CHARS}>{busy === "send" ? "답변 대기 중…" : "전송"}</button>
            </div>
          </form>
        </div>
        {selectedContent && <ChatContentDetail key={`${room?.id}-${selectedContent.id}`} content={selectedContent}
          onClose={() => setSelectedContent(null)} />}
      </main>
    </div>
  );
}
