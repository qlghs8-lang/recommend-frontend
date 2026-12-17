import { logoutApi } from "../api/authApi";
import React, { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import "./HomePage.css";
import {Header,Art,Icon} from "./Cinema";

import axiosInstance from "../api/axiosInstance";
import {
  getTrending,
  getNewReleases,
  getTopRated,
  searchContents,
  getContentDetail,
} from "../api/contentApi";
import { useRecommendationImpressions } from "../api/useRecommendationImpressions";
import { recommendApi } from "../api/recommendApi";
import { interactionApi } from "../api/interactionApi";
import CatalogCredits from "./CatalogCredits";
import ContentDetailModal from "./ContentDetailModal";

const BASE_GENRES = [
  { key: "action", label: "Action" },
  { key: "adventure", label: "Adventure" },
  { key: "animation", label: "Animation" },
  { key: "comedy", label: "Comedy" },
  { key: "crime", label: "Crime" },
  { key: "documentary", label: "Documentary" },
  { key: "drama", label: "Drama" },
  { key: "family", label: "Family" },
  { key: "fantasy", label: "Fantasy" },
  { key: "history", label: "History" },
  { key: "horror", label: "Horror" },
  { key: "music", label: "Music" },
  { key: "mystery", label: "Mystery" },
  { key: "romance", label: "Romance" },
  { key: "sci-fi", label: "Sci-Fi" },
  { key: "thriller", label: "Thriller" },
  { key: "war", label: "War" },
  { key: "western", label: "Western" },
];

function HomePage() {
  const navigate = useNavigate();

  const [nickname, setNickname] = useState("");
  const [slide,setSlide]=useState(0);
  const [paused,pause]=useState(false);
  const [hover,hovering]=useState(false);
  const [popup,setPopup]=useState(()=>new URLSearchParams(window.location.search).has("search"));
  const [term,setTerm]=useState("");
  const [loading,setLoading]=useState(true);
  const [saved,setSaved]=useState({});
  const [saving,setSaving]=useState(false);
  const scroll=useRef(0);
  const input=useRef();
  const [showOnboarding, setShowOnboarding] = useState(false);
  const dialog=useRef();
  useEffect(()=>{
    const element=dialog.current;
    if(!element)return;
    element.showModal?.();
    return ()=>element.close?.();
  },[showOnboarding]);
  const [loadError,setLoadError]=useState(false);
  const [rows, setRows] = useState([]);
  const [modalItem, setModalItem] = useState(null);

  const [interactionState, setInteractionState] = useState({
    liked: false,
    disliked: false,
    bookmarked: false,
  });

  // 온보딩 상태

  const [selectedGenres, setSelectedGenres] = useState([]);
  const [onboardingMsg, setOnboardingMsg] = useState("");
  const [onboardingBusy, setOnboardingBusy] = useState(false);

  // 검색 상태
  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState(""); // "", "MOVIE", "TV"
  const [genreFilter, setGenreFilter] = useState(""); // "", "action"...
  const [sortKey, setSortKey] = useState("viewCount"); // id/releaseDate/rating/viewCount
  const [sortDir, setSortDir] = useState("desc");

  const [searchMode, setSearchMode] = useState(false);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchPage, setSearchPage] = useState(null); // spring Page
  const [searchPageIndex, setSearchPageIndex] = useState(0);

  // 장르 옵션(동적)
  const [genreOptions, setGenreOptions] = useState(BASE_GENRES);

  const getYear = useCallback((item) => {
    if (item?.releaseDate && typeof item.releaseDate === "string") {
      return item.releaseDate.slice(0, 4);
    }
    return item?.year || "";
  }, []);

  const normalizeItem = useCallback(
    (c) => ({
      id: c.id,
      title: c.title,
      year: getYear(c),
      overview: c.overview || "",
      posterUrl: c.posterUrl,
      backdropUrl: c.backdropUrl,
      runtimeMinutes:c.runtimeMinutes, episodeRuntimeMinutes:c.episodeRuntimeMinutes,
      rating: c.rating ?? "-",
      ratingCount: c.ratingCount ?? null,
      viewCount: c.viewCount ?? null,
      releaseDate: c.releaseDate ?? null,
      genres: c.genres || "",
      type: c.type || "",
      reason: c.reason || "",
      source: c.source || "",
      recommendLogId: c.recommendLogId ?? null,
    }),
    [getYear]
  );

  const prettyGenreLabel = useCallback((key) => {
    if (!key) return "";
    const k = String(key).trim().toLowerCase();
    if (k === "sci-fi" || k === "scifi" || k === "sci fi") return "Sci-Fi";

    // anime, k-drama, tv_movie 같은 케이스 커버
    const parts = k.split(/[-_ ]+/).filter(Boolean);
    return parts
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join(" ");
  }, []);

  // 내 정보 로드
  useEffect(() => {
    const loadUser = async () => {
      try {
        const res = await axiosInstance.get("/user/me");
        setNickname(res.data?.nickname || "");
      } catch (e) {
        navigate("/login", { replace: true });
      }
    };
    loadUser();
  }, [navigate]);

  // DB 기반 장르 로드 (/contents/genres)
  useEffect(() => {
    const loadGenres = async () => {
      try {
        const res = await axiosInstance.get("/contents/genres");
        const apiGenres = Array.isArray(res.data) ? res.data : [];

        // BASE + API merge (key 기준 distinct)
        const baseMap = new Map(
          BASE_GENRES.map((g) => [String(g.key).toLowerCase(), g.label])
        );

        const mergedSet = new Set([
          ...BASE_GENRES.map((g) => String(g.key).toLowerCase()),
          ...apiGenres.map((g) => String(g).trim().toLowerCase()).filter(Boolean),
        ]);

        const merged = Array.from(mergedSet)
          .map((k) => ({
            key: k,
            label: baseMap.get(k) || prettyGenreLabel(k),
          }))
          .sort((a, b) => a.label.localeCompare(b.label));

        setGenreOptions(merged);
      } catch (e) {
        // API 없거나 에러면 기본만 유지
        setGenreOptions(BASE_GENRES);
      }
    };

    loadGenres();
  }, [prettyGenreLabel]);

  // 온보딩 상태 로드
  useEffect(() => {
    const loadOnboarding = async () => {
      try {
        const res = await axiosInstance.get("/user/onboarding");
        const done = !!res.data?.onboardingDone;
        const pref = Array.isArray(res.data?.preferredGenres)
          ? res.data.preferredGenres
          : [];

        if (!done) {
          setSelectedGenres(pref);
          setShowOnboarding(true);
        }
      } catch (e) {
        // 백엔드 반영 전이면 무시
      }
    };

    loadOnboarding();
  }, []);

  // 콘텐츠 로드 (기본 홈)
  const loadContents = useCallback(async () => {
    try {
      const [trendingRaw, newRaw, topRaw, forYouReasonRaw] = await Promise.all([
        getTrending(60),
        getNewReleases(24),
        getTopRated(24),
        recommendApi.forYouReason(12),
      ]);

      const trending = (trendingRaw || []).map(normalizeItem);
      const newest = (newRaw || []).map(normalizeItem);
      const topRated = (topRaw || []).map(normalizeItem);
      const forYou = (forYouReasonRaw.data || []).map(normalizeItem);

      setSlide(0);

      setRows([
        { key: "forYou", title: "맞춤 추천", items: forYou.slice(0, 12), showReason: true },
        { key: "trending", title: "인기 급상승", items: trending.slice(0, 12), showReason: false },
        { key: "new", title: "최신 공개", items: newest.slice(0, 12), showReason: false },
        { key: "topRated", title: "평점 높은 콘텐츠", items: topRated.slice(0, 12), showReason: false },
      ]);
    } catch (e) {
      console.error("콘텐츠 로드 실패:", e);
      setLoadError(true);
      setRows([]);
    } finally {setLoading(false)}
  }, [normalizeItem]);

  useEffect(() => {
    loadContents();
  }, [loadContents]);

  const slides=(rows.find(row=>row.items.length)?.items || []).slice(0,5);
  const hero=slides[slide];
  const [metadata,setMetadata]=useState({});
  const info=metadata[hero?.id] || hero;
  useEffect(()=>{
    if (!hero || searchMode || hero.year || metadata[hero.id]) return;
    let active=true;
    getContentDetail(hero.id).then(raw=>{
      if(active && raw?.id===hero.id)setMetadata(old=>({...old,[hero.id]:normalizeItem(raw)}));
    }).catch(()=>{});
    return ()=>{active=false};
  },[hero,searchMode,metadata,normalizeItem]);
  const stop=paused || hover || popup || searchMode || showOnboarding || !!modalItem || saving;
  useEffect(()=>{
    if(stop || slides.length<2 || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)return;
    const timer=setTimeout(()=>setSlide(i=>(i+1)%slides.length),7000);
    return ()=>clearTimeout(timer);
  },[stop,slide,slides.length]);
  useEffect(()=>{
    if(!hero || searchMode || modalItem || saved[hero.id]!==undefined)return;
    let current=true;
    interactionApi.state(hero.id).then(({data})=>{
      if(current)setSaved(old=>({...old,[hero.id]:data.bookmarked}));
    }).catch(()=>{});
    return ()=>{current=false};
  },[hero,searchMode,modalItem,saved]);
  useEffect(()=>{
    if(!popup)return;
    input.current?.focus();
    const close=e=>{
      if(e.key==="Escape"){
        setPopup(false);
        document.querySelector(".cin-head [aria-label='검색 열기']")?.focus();
      }
      if(e.key!=="Tab")return;
      const controls=input.current.form.querySelectorAll("input,select,button");
      const last=controls[controls.length-1];
      if(e.shiftKey && document.activeElement===input.current){e.preventDefault();last.focus()}
      else if(!e.shiftKey && document.activeElement===last){e.preventDefault();input.current.focus()}
    };
    document.addEventListener("keydown",close);
    return ()=>document.removeEventListener("keydown",close);
  },[popup]);
  const bookmarkHero=async()=>{
    setSaving(true);
    try{
      const {data}=await interactionApi.bookmark(hero.id);
      setSaved(old=>({...old,[hero.id]:data.bookmarked}));
    }catch{window.alert("찜을 변경하지 못했습니다.")}
    finally{setSaving(false)}
  };

  const reportImpression = useRecommendationImpressions([rows, hero, searchMode, showOnboarding, modalItem,popup], !showOnboarding && !modalItem && !searchMode && !popup);

  const logout = async () => {
    try {
      await logoutApi();
      navigate("/login", { replace: true });
    } catch {
      window.alert("서버 로그아웃에 실패했습니다. 다시 시도해주세요.");
    }
  };

  const runSearch = useCallback(
    async (page = 0) => {
      if(!searchMode)scroll.current=window.scrollY;
      setPopup(false);
      setSearchMode(true);
      setTerm(q.trim());
      window.scrollTo?.(0,0);
      setSearchBusy(true);
      setSearchError("");

      try {
        const params = {
          q: q.trim() || undefined,
          type: typeFilter || undefined,
          genre: genreFilter || undefined,
          page,
          size: 12,
          sort: sortKey,
          direction: sortDir,
        };

        const data = await searchContents(params);
        const normalized = {
          ...data,
          content: (data?.content || []).map(normalizeItem),
        };

        setSearchPageIndex(page);
        setSearchPage(normalized);
      } catch (e) {

        setSearchError("검색에 실패했습니다.");
        setSearchPage(null);
      } finally {
        setSearchBusy(false);
      }
    },
    [searchMode,q, typeFilter, genreFilter, sortKey, sortDir, normalizeItem]
  );

  const clearSearch = () => {
    setQ("");
    setTypeFilter("");
    setGenreFilter("");
    setSearchMode(false);
    setSortKey("viewCount");setSortDir("desc");
    setSearchPage(null);
    setSearchError("");
    setSearchPageIndex(0);
    requestAnimationFrame(()=>window.scrollTo(0,scroll.current));
  };

  // 카드 클릭
  const onCardClick = async (item) => {
    // 1) 추천 클릭 로그 (forYou인 경우만)
    try {
      if (item.recommendLogId) {
        await reportImpression(item.recommendLogId);
        await recommendApi.click(item.recommendLogId);
      }
    } catch (e) {}

    // 2) 상세를 다시 로드해서 모달 풍부하게
    let detailed = item;
    try {
      const raw = await getContentDetail(item.id);
      detailed = {
        ...normalizeItem(raw),
        reason: item.reason || "",
        source: item.source || "",
        recommendLogId: item.recommendLogId ?? null,
      };
    } catch (e) {}

    setModalItem(detailed);

    // 3) view + state
    try {
      await interactionApi.view(item.id);
      const res = await interactionApi.state(item.id);
      setInteractionState(res.data);
    } catch (e) {
      console.error("onCardClick fail", e);
    }
  };

  const closeModal = () => {
    setModalItem(null);
    setInteractionState({ liked: false, disliked: false, bookmarked: false });
  };

  const toggleLike = async () => {
    const res = await interactionApi.like(modalItem.id);
    setInteractionState(res.data);
  };

  const toggleDislike = async () => {
    const res = await interactionApi.dislike(modalItem.id);
    setInteractionState(res.data);
  };

  const toggleBookmark = async () => {
    const res = await interactionApi.bookmark(modalItem.id);
    setSaved(old=>({...old,[modalItem.id]:res.data.bookmarked}));
    setInteractionState(res.data);
  };

  // 온보딩: 장르 선택 토글
  const toggleGenre = (g) => {
    setOnboardingMsg("");
    setSelectedGenres((prev) => {
      const set = new Set(prev);
      if (set.has(g)) set.delete(g);
      else set.add(g);
      return Array.from(set);
    });
  };

  const saveOnboarding = async () => {
    if (selectedGenres.length < 3) {
      setOnboardingMsg("장르는 최소 3개 이상 선택해야 합니다.");
      return;
    }

    setOnboardingBusy(true);
    setOnboardingMsg("");
    try {
      await axiosInstance.put("/user/onboarding/genres", { genres: selectedGenres });
      setShowOnboarding(false);
      await loadContents();
    } catch (e) {
      const msg = e?.response?.data;
      setOnboardingMsg(typeof msg === "string" ? msg : "저장에 실패했습니다.");
    } finally {
      setOnboardingBusy(false);
    }
  };

  return (
    <div className="cinema home-page">
      <Header logout={logout} search={()=>searchMode?input.current.focus():setPopup(!popup)}/>
      {popup && <div className="dim" onClick={()=>setPopup(false)}/>}
      {(popup || searchMode) && <form className={"finder "+(popup?"popup":"")} role="search" onSubmit={e=>{e.preventDefault(); if(!searchBusy)runSearch(0)}}>
        <div className="query"><Icon name="search"/>
                    <input
            ref={input} type="search" aria-label="제목 또는 줄거리 검색"
            placeholder="제목 또는 줄거리로 검색"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />

          <button type="button" aria-label="검색 종료" disabled={searchBusy} onClick={()=>popup?setPopup(false):clearSearch()}>×</button></div>
          <select
            className="home-search-select"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="콘텐츠 유형"
          >
            <option value="">전체 유형</option>
            <option value="MOVIE">영화</option>
            <option value="TV">TV</option>
          </select>

          <select
            className="home-search-select"
            value={genreFilter}
            onChange={(e) => setGenreFilter(e.target.value)}
            aria-label="장르"
          >
            <option value="">장르 전체</option>
            {genreOptions.map((g) => (
              <option key={g.key} value={g.key}>
                {g.label}
              </option>
            ))}
          </select>

          <select
            className="home-search-select"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value)}
            title="sort" aria-label="정렬 기준"
          >
            <option value="viewCount">조회수</option>
            <option value="releaseDate">개봉일</option>
            <option value="rating">평점</option>
            <option value="id">최신등록(id)</option>
          </select>

          <select
            className="home-search-select"
            value={sortDir}
            onChange={(e) => setSortDir(e.target.value)}
            aria-label="정렬 방향"
          >
            <option value="desc">내림차순</option>
            <option value="asc">오름차순</option>
          </select>

          <button className="primary-btn" disabled={searchBusy}>검색</button>
      </form>}
            {/* Onboarding Modal */}
      {showOnboarding && (
        <dialog ref={dialog} className="genre-dialog" aria-label="선호 장르 선택" onCancel={e=>e.preventDefault()}>
          <div className="onboarding-modal">
            <h2 style={{ marginTop: 0 }}>선호 장르 선택</h2>
            <p style={{ opacity: 0.9, marginTop: 6 }}>
              최소 3개를 선택하면, 바로 개인화 추천이 시작됩니다.
            </p>

            <div className="onb-chips">
              {genreOptions.map((g) => {
                const active = selectedGenres.includes(g.key);
                return (
                  <button
                    key={g.key}
                    type="button"
                    className={`onb-chip ${active ? "active" : ""}`}
                    aria-pressed={active} onClick={() => toggleGenre(g.key)}
                    disabled={onboardingBusy}
                    title={g.key}
                  >
                    {g.label}
                  </button>
                );
              })}
            </div>

            <div className="onb-footer">
              <div className="onb-hint">
                선택됨: <b>{selectedGenres.length}</b> / 3
              </div>

              <button
                className="primary-btn"
                type="button"
                onClick={saveOnboarding}
                disabled={onboardingBusy || selectedGenres.length < 3}
              >
                {onboardingBusy ? "저장 중..." : "저장하고 시작"}
              </button>
            </div>

            {onboardingMsg && (
              <p className="ui-msg ui-msg--error" style={{ marginTop: 10 }}>
                {onboardingMsg}
              </p>
            )}
          </div>
        </dialog>
      )}

      {loading && !searchMode && <div role="status" className="skeleton">작품을 불러오는 중…</div>}
      {loadError && !searchMode && <p role="alert" className="notice">콘텐츠를 불러오지 못했습니다. <button onClick={()=>{setLoadError(false);setLoading(true);loadContents()}}>다시 시도</button></p>}
      {hero && !searchMode && <section className="feature" data-recommend-log-id={hero.recommendLogId || undefined}
        onMouseEnter={()=>hovering(true)} onMouseLeave={()=>hovering(false)}
        onFocus={e=>{if(!e.target.closest(".dots"))pause(true)}} onTouchStart={()=>pause(true)}>
        <div className="feature-image" key={hero.id}><Art item={hero} eager/></div>
        <div className="feature-text">
          <small>TODAY’S PICK</small>
          <h1>{hero.title}</h1>
          {[info.year,hero.genres, duration(info)].filter(Boolean).join("　·　")}
          <p>{hero.overview}</p>
          <button className="primary-btn" onClick={()=>onCardClick(hero)}>상세 정보　›</button>
          {!modalItem && <button className="save" aria-pressed={!!saved[hero.id]} disabled={saving} onClick={bookmarkHero}>{saved[hero.id]?"✓":"＋"} 찜</button>}
        </div>
        {slides.length>1 && <div className="dots">
          {slides.map((item,i)=><button key={item.id} aria-label={i+1+"번째 작품"} aria-current={slide===i} onClick={()=>{pause(true);setSlide(i)}}/>)}
          <button aria-label={paused?"재생":"일시 정지"} onClick={()=>pause(!paused)}>{paused?"▷":"Ⅱ"}</button>
        </div>}
      </section>}
      <main className="shelves">
        {searchMode && (<section>
          <h2>{term && "‘"+term+"’ "}검색 결과 <em>{!searchBusy && searchPage?.totalElements}</em></h2>
          {searchBusy ? <div className="skeleton" role="status">검색 중…</div> : searchError ? <p role="alert">{searchError}</p> :
          !searchPage?.content?.length ? <div className="notice">검색 결과가 없습니다. <button className="primary-btn" onClick={()=>navigate("/chat")}>AI에게 추천받기</button></div> :
          <div className="results">{searchPage.content.map(item=>
            <button key={item.id} onClick={()=>onCardClick(item)}>
              <Art item={item} poster/><strong>{item.title}</strong>
              {item.year} {item.rating!=="-" && "　★ "+item.rating}
            </button>)}</div>}
                        {/* pagination */}
            {searchPage && !searchBusy && <div className="pages">
              <button
                className="btn-ghost"
                onClick={() => runSearch(Math.max(0, searchPageIndex - 1))}
                disabled={searchBusy || searchPageIndex <= 0}
              >
                이전
              </button>
              <div className="page-count">
                {searchPageIndex + 1} / {Math.max(1, searchPage?.totalPages ?? 1)}
              </div>
              <button
                className="btn-ghost"
                onClick={() => runSearch(searchPageIndex + 1)}
                disabled={searchBusy || !!searchPage?.last}
              >
                다음
              </button>
            </div>}
          </section>
        )}

        <div hidden={searchMode}>
          {rows.map(row=>row.items.length>0 && <Shelf key={row.key} row={row} nickname={nickname} open={onCardClick}/>)}
        </div>
      </main>

      <CatalogCredits />

      {modalItem && <ContentDetailModal artwork={<div className="detail-art"><Art item={modalItem} eager/></div>} item={modalItem} onClose={closeModal}
        interactionState={interactionState} onLike={toggleLike}
        onDislike={toggleDislike} onBookmark={toggleBookmark} />}
    </div>
  );
}

export default HomePage;

function duration(item){
  return item.runtimeMinutes ? item.runtimeMinutes+"분" : item.episodeRuntimeMinutes ? "회당 "+item.episodeRuntimeMinutes+"분" : "";
}
function Shelf({row,nickname,open}){
  const track=useRef();
  const ranked=row.key==="trending";
  const title=row.showReason?(nickname?nickname+"님을 위한 추천":"맞춤 추천"):row.title;
  return <section className="shelf">
    <h2>{title}</h2>
    <div className="arrows">{[-1,1].map(dir=><button key={dir} aria-label={title+(dir<0?" 이전":" 다음")}
      onClick={()=>track.current.scrollBy({left:dir*track.current.clientWidth,behavior:"smooth"})}>{dir<0?"‹":"›"}</button>)}</div>
    <div ref={track} className={"track "+(ranked?"ranked":"")}>
      {row.items.map((item,i)=><button key={item.id} title={item.reason || item.title}
        data-recommend-log-id={item.recommendLogId || undefined} onClick={()=>open(item)}>
        {ranked && <b>{i+1}</b>}<Art item={item} poster={ranked}/>
        {!ranked && <strong>{item.title}</strong>}
      </button>)}
    </div>
  </section>
}
