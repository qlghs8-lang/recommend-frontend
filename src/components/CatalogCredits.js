import React from "react";
import "./CatalogCredits.css";

export default function CatalogCredits() {
  return (
    <footer className="catalog-credits" aria-label="콘텐츠 데이터 출처">
      <div>
        <p>콘텐츠 데이터 출처 · TMDB</p>
        <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">
          <img src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg"
            width="100" alt="The Movie Database (TMDB)" loading="lazy" />
        </a>
        <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
        <p>작품 소개·평점·이미지는 TMDB에서 제공할 수 있으며, 시청 가능 여부와는 다를 수 있습니다.</p>
      </div>
    </footer>
  );
}
