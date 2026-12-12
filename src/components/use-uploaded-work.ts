"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { localeKey, type Term, type WorkspaceModel } from "@/lib/episode";
import { applyEpisodeTranslation, type EpisodeTranslation } from "@/lib/episode-translations";
import { translateImage } from "@/lib/translate-image";
import { accessWork, emptyWork, identifyWork, type SavedWork } from "@/lib/work-library";
import { refreshReviewed, type WebtoonRegion } from "@/lib/webtoon";
import type { OpenImage } from "./image-upload";

export function useUploadedWork(scope?: string) {
  const [image, setImage] = useState<OpenImage | null>(null);
  const [work, setWork] = useState(emptyWork);
  const [opening, setOpening] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState("");
  const [storageFailed, setStorageFailed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const sequence = useRef(0);
  const id = useRef<string | null>(null);
  const active = useRef<AbortController | null>(null);
  const lookup = useRef<AbortController | null>(null);
  const writes = useRef(Promise.resolve());

  useEffect(() => () => {
    sequence.current++;
    active.current?.abort();
    lookup.current?.abort();
  }, []);
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);

  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setTranslating(false);
    setError("");
  }, []);

  const selectImage = useCallback(async (next: OpenImage | null, translation?: EpisodeTranslation |
    ((hash: string, signal: AbortSignal) => Promise<EpisodeTranslation | undefined>)) => {
    const current = ++sequence.current;
    cancel();
    lookup.current?.abort();
    id.current = null;
    setStorageFailed(false);
    setImage(next);
    setWork(emptyWork());
    setOpening(!!next);
    if (!next) return;
    try {
      const hash = await identifyWork(next.file);
      const key = scope ? scope + ":" + hash : hash;
      if (current !== sequence.current) return;
      let bundle: EpisodeTranslation | undefined;
      if (typeof translation === 'function') {
        const controller = new AbortController();
        lookup.current = controller;
        try { bundle = await translation(hash, controller.signal); }
        catch {
          if (current === sequence.current) setError('저장된 영어 검수본을 불러오지 못했어요. 원고를 다시 열어 주세요.');
        }
        if (current !== sequence.current) return;
      } else {
        bundle = translation;
      }
      await writes.current;
      const useBundle = bundle && bundle.result.width === next.width && bundle.result.height === next.height;
      const saved = await accessWork(key, useBundle ? previous => applyEpisodeTranslation(previous, hash, bundle) : undefined);
      if (current !== sequence.current) return;
      id.current = key;
      setWork(saved);
    } catch {
      if (current === sequence.current) setStorageFailed(true);
    } finally {
      if (current === sequence.current) setOpening(false);
    }
  }, [cancel, scope]);

  function edit(change: (previous: SavedWork) => SavedWork) {
    setWork(change);
    const key = id.current;
    if (!key) return;
    // 파일을 바로 다시 열어도 쓰기 순서와 마지막 저장 내용을 유지한다.
    writes.current = writes.current.then(async () => {
      try {
        await accessWork(key, change);
        if (key === id.current) setStorageFailed(false);
      } catch {
        if (key === id.current) setStorageFailed(true);
      }
    });
  }

  async function translate(model: WorkspaceModel) {
    if (!image || opening || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const key = localeKey(model);
    setTranslating(true);
    setError("");
    try {
      const result = await translateImage(image, model, controller.signal);
      if (controller.signal.aborted) return;
      edit(previous => ({ ...previous, results: { ...previous.results, [key]: refreshReviewed(previous.results[key], result) } }));
      setGeneration(previous => previous + 1);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof TypeError ? "서버에 연결할 수 없어요. 연결을 확인하고 다시 번역해 주세요."
          : failure instanceof Error ? failure.message : "번역을 완료하지 못했어요.");
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setTranslating(false);
      }
    }
  }

  // glossary 가 있으면 용어를 이 이미지 대신 그 용어 목록에 저장한다. 같은 원문은 번역에 쓰는 model.terms 에서 찾는다.
  function saveRegion(model: WorkspaceModel, region: WebtoonRegion, asTerm: boolean, notify: (message: string) => void,
    glossary?: { name: string; add: (term: Term) => void }) {
    const key = localeKey(model);
    if (!work.results[key]?.regions.some(item => item.id === region.id)) return false;
    const source = region.source.trim();
    const target = region.target.trim();
    const candidateDecision = !asTerm && region.candidateOnly && !target;
    if (!source || (!target && !candidateDecision)) { notify("원문과 번역문을 입력해 주세요."); return false; }
    const term = { locale: model.locale, source, target, note: "" };
    const sameTerm = (item: typeof term) => item.locale === term.locale && item.source === source;
    const existing = model.terms.find(sameTerm);
    if (asTerm && existing && existing.target !== target) {
      notify("같은 원문의 표기가 있어요. 용어·인물 검수에서 수정해 주세요.");
      return false;
    }
    cancel();
    if (asTerm && glossary && !existing) glossary.add(term);
    edit(previous => {
      const result = previous.results[key];
      if (!result) return previous;
      return {
        ...previous,
        terms: asTerm && !glossary && !previous.terms.some(sameTerm) ? [...previous.terms, term] : previous.terms,
        results: { ...previous.results, [key]: { ...result, printedIds: result.printedIds?.filter(id => id !== region.id),
          regions: result.regions.map(item =>
          item.id === region.id ? { ...region, source, target, userEdited:!candidateDecision,
            reviewed: candidateDecision ? !!region.ignored : true } : item) } },
      };
    });
    notify(candidateDecision ? (region.ignored ? "검수 목록에서 제외했어요." : "검수 목록에 다시 넣었어요.")
      : asTerm ? "수정본과 " + (glossary?.name ?? "작품 용어") + "를 저장했어요." : "수정본을 저장했어요.");
    return true;
  }
  return { image, work, opening, translating, error, storageFailed, generation, selectImage, cancel, translate, edit, saveRegion };
}
