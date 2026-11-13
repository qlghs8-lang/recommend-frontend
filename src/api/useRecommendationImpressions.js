import { useCallback, useEffect, useRef } from "react";
import { recommendApi } from "./recommendApi";

// Per mounted page: share in-flight requests between the hero, cards and clicks.
export function useRecommendationImpressions(dependencies, enabled = true) {
  const requests = useRef(new Map());
  const report = useCallback((id) => {
    const key = String(id);
    if (!requests.current.has(key)) {
      const request = recommendApi.impression(id).catch((error) => {
        requests.current.delete(key);
        throw error;
      });
      requests.current.set(key, request);
    }
    return requests.current.get(key);
  }, []);

  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === "undefined") return;
    let active = true;
    let observer;
    const observe = () => {
      observer?.disconnect();
      if (document.visibilityState === "hidden") return;
      observer = new IntersectionObserver((entries) => {
        if (!active) return;
        const currentObserver = observer;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.5 &&
              document.visibilityState !== "hidden") {
            report(entry.target.dataset.recommendLogId)
              .then(() => currentObserver.unobserve(entry.target))
              .catch(() => {}); // A later visibility event or click may retry.
          }
        }
      }, { threshold: 0.5 });
      document.querySelectorAll("[data-recommend-log-id]").forEach(node => observer.observe(node));
    };
    observe();
    document.addEventListener("visibilitychange", observe);
    return () => {
      active = false;
      observer?.disconnect();
      document.removeEventListener("visibilitychange", observe);
    };
    // Re-observe when rendered recommendations or covering dialogs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencies, enabled, report]);
  return report;
}
