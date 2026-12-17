import React, { useId, useState } from "react";

const tmdbSource = /^https:\/\/www\.themoviedb\.org\/(movie|tv)\/[1-9][0-9]{0,9}$/;
const tmdbPoster = /^https:\/\/image\.tmdb\.org\/t\/p\/w185\/[A-Za-z0-9_-]{1,190}\.(jpg|png|webp)$/;
const nonempty = value => typeof value === "string" && value.trim().length > 0;

export function recommendationFor(message, contents) {
  const recommendation = message.recommendation;
  const ordered = recommendation?.releaseOrdered === true;
  const upcoming = recommendation?.upcoming ?? [];
  if (message.role !== "assistant" || !nonempty(recommendation?.summary)
      || !Array.isArray(recommendation.works) || !Array.isArray(upcoming)
      || recommendation.works.length > (ordered ? 12 : 3)
      || recommendation.works.length + upcoming.length > 100
      || (!recommendation.works.length && !upcoming.length)
      || (!ordered && upcoming.length)) return null;
  const works = recommendation.works.map(work => {
    if (!nonempty(work?.title)) return null;
    if (Number.isSafeInteger(work.contentId)) {
      if (ordered) return null;
      const content = contents.find(item => item.id === work.contentId);
      return content ? { ...work, content, posterUrl: posterForCatalog(content.posterUrl) } : null;
    }
    if (work.contentId != null || typeof work.sourceUrl !== "string" || !tmdbSource.test(work.sourceUrl)) return null;
    return { ...work, posterUrl: tmdbPoster.test(work.posterUrl ?? "") ? work.posterUrl : null };
  });
  const scheduled = upcoming.map(work => {
    if (!nonempty(work?.title) || typeof work.releaseDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(work.releaseDate)
        || typeof work.sourceUrl !== "string" || !tmdbSource.test(work.sourceUrl)
        || !work.sourceUrl.startsWith("https://www.themoviedb.org/movie/")) return null;
    return { title: work.title, releaseDate: work.releaseDate, sourceUrl: work.sourceUrl };
  });
  const all = [...works, ...scheduled];
  const keys = all.map(work => work?.content?.id ?? work?.sourceUrl);
  return all.includes(null) || new Set(keys).size !== all.length ? null : { ...recommendation, works, upcoming: scheduled };
}

export function posterForCatalog(value) {
  if (!nonempty(value) || /[\\\s]/.test(value)) return null;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port ? url.href : null;
  } catch (_) {
    return null;
  }
}

function WorkPoster({ src }) {
  const [failed, setFailed] = useState(false);
  return failed ? null : <img className="chat-work-poster" src={src} alt="" loading="lazy"
    onError={() => setFailed(true)} />;
}

function WorkCard({ work, position, selectedId, onSelectContent, upcoming = false }) {
  const [expanded, setExpanded] = useState(false);
  const overviewId = useId();
  const hasPlot = nonempty(work.overview);
  const Title = upcoming ? "h4" : "h3";
  return <li className={`chat-work-card${work.content && selectedId === work.content.id ? " is-selected" : ""}`}>
    {!upcoming && <div className="chat-art">
    {work.posterUrl && <WorkPoster key={work.posterUrl} src={work.posterUrl} />}
    </div>}
    <div className="chat-work-body">
      <Title>{position && <span className="chat-work-year">{position}. </span>}
        {work.title}{Number.isInteger(work.year) && <span className="chat-work-year" data-year={work.year}> ({work.year})</span>}</Title>
      {upcoming && <p className="chat-work-reason"><time dateTime={work.releaseDate}>{work.releaseDate}</time></p>}
      {nonempty(work.reason) && <p className="chat-work-reason">{work.reason}</p>}
      {hasPlot && !expanded && <p className="chat-work-preview">{work.overview}</p>}
      <div className="chat-work-actions">
        {hasPlot && <button type="button" aria-expanded={expanded} aria-controls={overviewId}
          onClick={() => setExpanded(value => !value)}>
          {expanded ? "줄거리 접기" : "줄거리 펼치기"}
          <span className="chat-work-chevron" aria-hidden="true" />
        </button>}
        {work.content ? <button type="button" aria-haspopup="dialog" aria-label={`${work.title} 상세 보기`}
          onClick={event => onSelectContent({ ...work.content, reason: work.reason || work.content.reason },
            event.currentTarget.closest("li"))}>상세 보기</button>
          : <a href={work.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={`${work.title} TMDB에서 보기`}>TMDB에서 보기</a>}
      </div>
      {hasPlot && <p id={overviewId} className="chat-work-plot" hidden={!expanded}>{expanded ? work.overview : null}</p>}
    </div>
  </li>;
}

export default function ChatRecommendation({ recommendation, selectedId, onSelectContent }) {
  const ordered = recommendation.releaseOrdered === true;
  const List = ordered ? "ol" : "ul";
  const upcomingId = useId();
  return <>
    <p className="chat-recommendation-summary">{recommendation.summary}</p>
    {recommendation.works.length > 0 &&
      <List className="chat-recommendation-list" aria-label={ordered ? "개봉순 작품" : "추천 작품"}>
        {recommendation.works.map((work, index) => <WorkCard key={work.content?.id ?? work.sourceUrl}
          work={work} selectedId={selectedId} position={ordered ? index + 1 : null} onSelectContent={onSelectContent} />)}
      </List>}
    {recommendation.upcoming.length > 0 &&
      <section className="chat-recommendation-upcoming" aria-labelledby={upcomingId}>
        <h3 id={upcomingId}>개봉 예정</h3>
        <p className="chat-upcoming-date-source">TMDB 컬렉션 날짜 · 국가 미지정</p>
        <ul className="chat-recommendation-list" aria-labelledby={upcomingId}>
          {recommendation.upcoming.map(work => <WorkCard key={work.sourceUrl} work={work} upcoming />)}
        </ul>
      </section>}
    {nonempty(recommendation.note) && <p className="chat-recommendation-note">{recommendation.note}</p>}
  </>;
}
