import React from "react";

// Link only server-rendered source lines on assistant messages; never execute Markdown/HTML.
export default function ChatSourceText({ text, assistant }) {
  if (!assistant) return text;
  return String(text).split(/(\r?\n)/).map((line, index) => {
    const match = /^(출처: |TMDB 출처: )(https:\/\/\S+)$/.exec(line);
    if (!match) return <React.Fragment key={index}>{line}</React.Fragment>;
    try {
      const url = new URL(match[2]);
      if (url.protocol !== "https:" || url.username || url.password || url.port
          || !["www.netflix.com", "netflix.com", "tv.apple.com", "namu.wiki", "www.themoviedb.org", "www.kobis.or.kr", "kobis.or.kr", "www.kofic.or.kr", "kofic.or.kr", "pedia.watcha.com"].includes(url.hostname)
          || (url.search && !(["www.kobis.or.kr", "kobis.or.kr"].includes(url.hostname)
            && url.pathname === "/kobis/business/mast/mvie/searchMovieDtl.do" && /^\?movieCd=[0-9]{8}$/.test(url.search)))
          || url.hash || /[\\<>"']/.test(match[2])) return <React.Fragment key={index}>{line}</React.Fragment>;
      return <React.Fragment key={index}>{match[1]}<a className="chat-source-link" href={url.href} target="_blank" rel="noopener noreferrer">{match[2]}</a></React.Fragment>;
    } catch {
      return <React.Fragment key={index}>{line}</React.Fragment>;
    }
  });
}
