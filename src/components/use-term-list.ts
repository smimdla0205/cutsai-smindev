"use client";

import { useEffect, useRef, useState } from "react";
import type { Term } from "@/lib/episode";
import { accessWork, mergeTerms, termListId, type TermScope } from "@/lib/work-library";

// 저장소의 용어 목록 하나를 읽고 고친다. 다른 탭에서 고친 목록은 이 탭으로 돌아오면 다시 읽는다.
export function useTermList(scope: TermScope) {
  const [loaded, setLoaded] = useState<{ scope: TermScope; terms: Term[] } | null>(null);
  const [failed, setFailed] = useState(false);
  // 읽기와 쓰기를 차례로 처리해 늦게 끝난 읽기가 방금 저장한 목록을 덮지 않게 한다.
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    let ignore = false;
    function load() {
      queue.current = queue.current.then(() => accessWork(termListId(scope))).then(work => {
        if (!ignore) setLoaded({ scope, terms: work.terms });
      }, () => {
        if (ignore) return;
        setFailed(true);
        setLoaded(previous => previous?.scope === scope ? previous : { scope, terms: [] });
      });
    }
    load();
    window.addEventListener("focus", load);
    return () => {
      ignore = true;
      window.removeEventListener("focus", load);
    };
  }, [scope]);

  function edit(change: (terms: Term[]) => Term[]) {
    setLoaded(previous => previous?.scope === scope ? { scope, terms: change(previous.terms) } : previous);
    queue.current = queue.current.then(() => accessWork(termListId(scope), work => ({ ...work, terms: change(work.terms) })))
      .then(work => {
        setFailed(false);
        setLoaded(previous => previous?.scope === scope ? { scope, terms: work.terms } : previous);
      }, () => setFailed(true));
  }

  const terms = loaded?.scope === scope ? loaded.terms : null;
  return { terms: terms ?? [], ready: terms !== null, failed, edit };
}

// 회차를 번역할 때는 작품 전체 공통 용어와 그 회차 용어를 함께 쓰고, 검수 화면에서 저장한 용어는 그 회차에 더한다.
export function useEpisodeTerms(episode: number) {
  const common = useTermList("common");
  const own = useTermList(episode);
  return {
    terms: mergeTerms(common.terms, own.terms),
    ready: common.ready && own.ready,
    failed: common.failed || own.failed,
    glossary: {
      name: episode + "화 용어",
      add: (term: Term) => own.edit(terms =>
        terms.some(item => item.locale === term.locale && item.source === term.source) ? terms : [...terms, term]),
    },
  };
}
