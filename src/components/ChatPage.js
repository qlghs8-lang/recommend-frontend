import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  CHAT_MAX_INPUT_CHARS, chatErrorMessage, listChatRooms, createChatRoom,
  loadChatHistory, sendRoomMessage, deleteChatRoom,
} from "../api/chatApi";
import "./ChatPage.css";
import CatalogCredits from "./CatalogCredits";
import ChatContentDetail from "./ChatContentDetail";

function contentLinks(message) {
  return message.role === "assistant" && Array.isArray(message.contents)
    ? message.contents.filter(item => Number.isSafeInteger(item?.id) && item.id > 0 && typeof item.title === "string" && item.title.trim()).slice(0, 5) : [];
}

export default function ChatPage() {
  const [rooms, setRooms] = useState([]);
  const [roomPage, setRoomPage] = useState(null);
  const [room, setRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const [historyPage, setHistoryPage] = useState(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState("load");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selectedContent, setSelectedContent] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const updateParams = useRef(setSearchParams);
  updateParams.current = setSearchParams;
  const initialRoom = useRef(searchParams.get("room"));
  const activeRequest = useRef(null);
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const composing = useRef(false);
  const token = localStorage.getItem("token");

  const perform = useCallback(async (kind, task) => {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    if (kind === "load") setSelectedContent(null);
    setBusy(kind); setError("");
    const current = () => activeRequest.current === controller
      && !controller.signal.aborted && localStorage.getItem("token") === token;
    try {
      await task(controller.signal, current);
    } catch (failure) {
      if (current()) setError(chatErrorMessage(failure));
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null; setBusy("");
      }
    }
  }, [token]);

  const showHistory = useCallback((data, keepDraft = false) => {
    setRoom(data.room); setMessages(data.messages); setHistoryPage(data);
    updateParams.current({ room: String(data.room.id) }, { replace: true });
    if (!keepDraft) setDraft("");
    setDeleting(false);
    setSelectedContent(null);
  }, []);

  useEffect(() => {
    setReady(false); setRoom(null); setMessages([]); setRooms([]); setDraft("");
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
    return () => { activeRequest.current?.abort(); activeRequest.current = null; };
  }, [perform, showHistory]);

  useEffect(() => {
    if (!busy && !document.querySelector(".content-detail-panel")) inputRef.current?.focus();
  }, [busy]);
  useEffect(() => {
    if (busy !== "older") endRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [room?.id, busy]);

  const openRoom = id => perform("load", async (signal, current) => {
    const data = await loadChatHistory(id, signal);
    if (current()) { showHistory(data, room?.id === data.room.id); setReady(true); }
  });
  const newRoom = () => perform("load", async (signal, current) => {
    const created = await createChatRoom(signal);
    if (!current()) return;
    setRooms(previous => [created, ...previous]);
    showHistory({ room: created, messages: [], hasMore: false, nextBefore: null });
    setReady(true);
  });
  const send = event => {
    event.preventDefault();
    const text = draft.trim();
    if (!ready || !room || busy || !text || draft.length > CHAT_MAX_INPUT_CHARS) return;
    perform("send", async (signal, current) => {
      const turn = await sendRoomMessage(room.id, text, signal);
      if (!current()) return;
      setMessages(previous => [...previous, ...turn.messages]);
      setRoom(turn.room);
      setRooms(previous => previous.map(item => item.id === turn.room.id ? turn.room : item));
      setDraft("");
    });
  };
  const removeRoom = () => perform("load", async (signal, current) => {
    await deleteChatRoom(room.id, signal);
    if (!current()) return;
    setRooms(previous => previous.filter(item => item.id !== room.id));
    setRoom(null); setMessages([]); setHistoryPage(null); setDraft(""); setDeleting(false);
    setSearchParams({}, { replace: true });
  });
  const olderMessages = () => perform("older", async (signal, current) => {
    const data = await loadChatHistory(room.id, signal, historyPage.nextBefore);
    if (!current()) return;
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

  return (
    <div className="chat-page">
      <header className="chat-header">
        <Link className="chat-brand" to="/home">Recommend</Link>
        <nav aria-label="채팅 메뉴"><Link to="/home">콘텐츠 홈</Link><Link to="/mypage">마이페이지</Link></nav>
      </header>
      <main className="chat-shell">
        <div className="chat-heading">
          <div><span className="chat-eyebrow">영화 · TV 이야기</span><h1>AI 채팅</h1>
            <p>지금 보고 싶은 이야기, 편하게 물어보세요.</p></div>
          <button className="chat-secondary" type="button" onClick={newRoom} disabled={!!busy}>새 대화</button>
        </div>
        <aside className="chat-notice" id="chat-scope">
          <p>대화는 계정에 저장되어 새로고침 후에도 이어집니다. 같은 방의 최근 대화 일부를 AI에 전달합니다.
            오래된 내용은 맥락에서 제외될 수 있습니다.</p>
          <p>새 추천은 현재 카탈로그에서 검색한 작품을 바탕으로 제공됩니다. 원하는 제목이나 장르를 알려 주세요.
            이전 답변의 작품 정보는 현재와 다를 수 있습니다. 개인정보는 입력하지 마세요.</p>
        </aside>
        <section className="chat-rooms" aria-label="저장된 대화">
          <h2>내 대화</h2>
          <button type="button" className="chat-secondary" disabled={!!busy} onClick={refreshRooms}>대화 목록 새로고침</button>
          <ul>{rooms.map(item => <li key={item.id}>
            <button type="button" disabled={!!busy} aria-pressed={room?.id === item.id}
              onClick={() => openRoom(item.id)}>{item.title}</button>
          </li>)}</ul>
          {roomPage?.hasMore && <button type="button" className="chat-secondary" disabled={!!busy}
            onClick={moreRooms}>대화방 더 보기</button>}
          {!rooms.length && !busy && <p>저장된 대화가 없습니다. 새 대화를 시작해 주세요.</p>}
        </section>
        {room && <div className="chat-room-actions">
          <h2>{room.title}</h2>
          <button type="button" className="chat-secondary" disabled={!!busy} onClick={() => setDeleting(true)}>대화 삭제</button>
        </div>}
        {deleting && <div className="chat-delete" role="group" aria-label="대화 삭제 확인">
          <p>이 대화방과 모든 메시지를 삭제할까요?</p>
          <button type="button" disabled={!!busy} onClick={removeRoom}>삭제 확인</button>
          <button type="button" disabled={!!busy} onClick={() => setDeleting(false)}>취소</button>
        </div>}
        <section className="chat-conversation" aria-label="대화">
          {historyPage?.hasMore && <button type="button" className="chat-secondary" disabled={!!busy}
            onClick={olderMessages}>이전 메시지 더 보기</button>}
          {ready && messages.length === 0 && <div className="chat-empty">
            <span aria-hidden="true">✦</span><h2>어떤 이야기가 끌리나요?</h2>
            <p>{room ? "장르나 분위기, 좋아하는 작품을 함께 알려주세요." : "새 대화를 눌러 시작해 주세요."}</p>
            {room && <button type="button" className="chat-suggestion" disabled={!!busy}
              onClick={() => { setDraft("따뜻한 분위기의 영화를 추천해 줘."); inputRef.current?.focus(); }}>
              따뜻한 분위기의 영화를 추천해 줘.</button>}
          </div>}
          <ol className="chat-messages" aria-label="메시지 목록" aria-live="polite" aria-relevant="additions text">
            {messages.map(message => <li key={message.id} className={`chat-message chat-message--${message.role}`}>
              <span className="chat-speaker">{message.role === "user" ? "나" : "AI"}</span><p>{message.text}</p>
              {contentLinks(message).length > 0 && <ul className="chat-content-list" aria-label="답변의 작품 목록">
                {contentLinks(message).map(content => <li key={content.id}>
                  <button type="button" className="chat-content-card" aria-haspopup="dialog"
                    aria-label={`${content.title} 상세 보기`} onClick={() => setSelectedContent(content)}>
                    {content.posterUrl && <img src={content.posterUrl} alt="" loading="lazy" />}
                    <span><strong>{content.title}</strong>{content.type && <small>{content.type}</small>}<small>상세 보기 ↗</small></span>
                  </button>
                </li>)}
              </ul>}
            </li>)}
          </ol>
          {busy && <p className="chat-status" role="status">{busy === "send" ? "AI가 답변을 작성하고 있습니다…" : "대화를 불러오고 있습니다…"}</p>}
          {error && <p className="chat-error" role="alert">{error} 초안은 전송 성공 전까지 유지됩니다.</p>}
          <div ref={endRef} />
        </section>
        <form className="chat-composer" onSubmit={send} aria-label="메시지 전송">
          <label htmlFor="chat-input">메시지</label>
          <textarea id="chat-input" ref={inputRef} rows={3} value={draft} disabled={!!busy || !ready || !room}
            maxLength={CHAT_MAX_INPUT_CHARS} aria-describedby="chat-input-help chat-scope"
            placeholder="어떤 영화나 TV 프로그램을 찾고 있나요?"
            onChange={event => setDraft(event.target.value)}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={() => { composing.current = false; }}
            onKeyDown={event => {
              if (event.key === "Enter" && (event.ctrlKey || event.metaKey)
                  && !composing.current && !event.nativeEvent.isComposing) send(event);
            }} />
          <div className="chat-composer-footer">
            <span id="chat-input-help">Ctrl / ⌘ + Enter로 전송 · {draft.length.toLocaleString()} / 2,000</span>
            <button className="chat-send" type="submit" disabled={!!busy || !ready || !room || !draft.trim()
              || draft.length > CHAT_MAX_INPUT_CHARS}>{busy === "send" ? "답변 대기 중…" : "전송"}</button>
          </div>
        </form>
      </main>
      <CatalogCredits />
      {selectedContent && <ChatContentDetail key={`${room?.id}-${selectedContent.id}`} content={selectedContent}
        onClose={() => setSelectedContent(null)} />}
    </div>
  );
}
