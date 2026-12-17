import React, {useEffect, useRef, useState} from "react";
import {Link, NavLink, useNavigate} from "react-router-dom";
import {clearSession} from "../api/authApi";
import api from "../api/axiosInstance";
import "./Cinema.css";

const paths = {
  search:"M17 17l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
  person:"M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 0 1 16 0Z",
  eye:"M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  spark:"M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z",
  check:"M3 12l6 6L21 5", bookmark:"M5 21V3h14v18l-7-5Z",
  lock:"M5 10h14v11H5Z M8 10V7a4 4 0 0 1 8 0v3",
  phone:"M6 2h12v20H6Z M11 18h2", card:"M2 5h20v14H2Z M6 10h2m-2 4h2m4-4h6m-6 4h4",
  bin:"M3 6h18M9 3h6M6 6l1 15h10l1-15M10 10v7m4-7v7",
  liked:"M7 10l5-8q4 0 2 7h6q2 0 1 4l-2 8H7Zm0 0H3v11h4"
};
export function Icon({name}) {
  return <svg aria-hidden="true" width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" strokeLinecap="round">
    <path transform={name==="disliked"?"rotate(180 12 12)":undefined} d={paths[name] || paths.liked}/>
  </svg>;
}
export function Art({item, poster=false, eager=false}) {
  const urls = poster ? [item.posterUrl,item.backdropUrl] : [item.backdropUrl,item.posterUrl];
  const [failed,fail] = useState([]);
  const src=urls.find(url=>url && !failed.includes(url));
  return src ? <img src={src} alt={eager?"":item.title} loading={eager?"eager":"lazy"} referrerPolicy="no-referrer" onError={()=>fail(old=>[...old,src])}/> :
    <span className="art-empty" role={eager?undefined:"img"} aria-label={eager?undefined:item.title}/>;
}

export function Header({logout,search}) {
  const [menu,setMenu]=useState(false);
  const [dark,setDark]=useState(window.scrollY>20);
  const ref=useRef();
  const navigate=useNavigate();
  useEffect(()=>{
    const scroll=()=>setDark(window.scrollY>20);
    const outside=e=>{if(!ref.current.contains(e.target))setMenu(false)};
    const escape=e=>{if(e.key==="Escape")setMenu(false)};
    window.addEventListener("scroll",scroll);
    document.addEventListener("pointerdown",outside);
    document.addEventListener("keydown",escape);
    return ()=>{
      window.removeEventListener("scroll",scroll);
      document.removeEventListener("pointerdown",outside);
      document.removeEventListener("keydown",escape);
    };
  },[]);
  return <header className={"cin-head "+(dark?"solid":"")}>
    <Link className="word" to="/">Recommend</Link>
    <nav><NavLink to="/home">콘텐츠 홈</NavLink><NavLink to="/chat"><Icon name="spark"/> AI 채팅</NavLink><NavLink to="/mypage">마이페이지</NavLink></nav>
    <button aria-label="검색 열기" onClick={()=>{setMenu(false); search?search():navigate("/home?search")}}><Icon name="search"/></button>
    <div ref={ref}>
      <button className="avatar" aria-expanded={menu} aria-label="프로필 메뉴" onClick={()=>setMenu(!menu)}><Icon name="person"/></button>
      {menu && <div className="account-menu">
        <Link to="/mypage" onClick={()=>setMenu(false)}>마이페이지</Link>
        {["ROLE_ADMIN","ADMIN"].includes(localStorage.getItem("role")) && <Link to="/admin">관리자</Link>}
        <button onClick={()=>{clearSession();localStorage.removeItem("role");navigate("/login",{replace:true})}}>이 기기 로그아웃</button>
        <button onClick={logout}>모든 기기 로그아웃</button>
      </div>}
    </div>
  </header>;
}

const storageKey="recommend.artwork.v1";
let pending;
function loadArtwork(){
  if(!pending) pending=api.get("/public/artwork").then(({data})=>{
    if(!Array.isArray(data)||!data.length)return null;
    const item=data[Math.floor(Math.random()*data.length)];
    sessionStorage.setItem(storageKey,JSON.stringify(item));
    return item;
  }).catch(()=>null).finally(()=>{pending=null});
  return pending;
}
export function Entrance({children,step,landing=false}){
  const [art,setArt]=useState(()=>{
    try{return JSON.parse(sessionStorage.getItem(storageKey))}catch{return null}
  });
  useEffect(()=>{if(!art)loadArtwork().then(setArt)},[art]);
  return <main className={"cinema entrance "+(landing?"landing":"")}>
    <div className="cover" aria-hidden="true">{art && <Art item={art} eager/>}</div>
    <header className="cin-head"><Link to="/" className="word">Recommend</Link>{!landing && <Link to="/">메인으로 ↗</Link>}</header>
    <div className="entry-body">
      {step && <><h1>회원가입</h1><div className="progress"><span aria-current={step===1?"step":undefined}>01　약관 동의</span><span aria-current={step===2?"step":undefined}>02　정보 입력</span></div></>}
      {children}
    </div>
  </main>
}
