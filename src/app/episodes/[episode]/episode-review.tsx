'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DownloadTranslation } from '@/components/download-translation';
import { PartNav, partAnchor, type PartStatus } from '@/components/part-nav';
import { ImageSkeleton, LoadingImage } from '@/components/review-image';
import { UploadedStudio } from '@/components/uploaded-studio';
import { useEpisodeTerms } from '@/components/use-term-list';
import { useUploadedWork } from '@/components/use-uploaded-work';
import { useWorkspace } from '@/components/workspace-provider';
import { languages, localeKey, type Locale, type Region, type WorkspaceModel } from '@/lib/episode';
import { applyEpisodeTranslation, loadEpisodeTranslations, type EpisodeTranslation } from '@/lib/episode-translations';
import { openImageFile } from '@/lib/open-image';
import { countries } from '@/lib/prompt-layers';
import type { getReviewEpisode } from '@/lib/review-episodes';
import { translateImage } from '@/lib/translate-image';
import { accessWork, identifyWork } from '@/lib/work-library';
import { reviewVersion } from '@/lib/webtoon';

type Episode = NonNullable<Awaited<ReturnType<typeof getReviewEpisode>>>;
type Part = Episode['parts'][number];
type Language = Pick<WorkspaceModel, 'locale' | 'region'>;
type Glossary = ReturnType<typeof useEpisodeTerms>['glossary'];
const preferenceKey = 'cutsai-episode-review-language';
const storageScope = 'episode-review';
const selectStyle = 'min-h-10 rounded-md border border-input bg-card px-2 text-sm font-medium';
const partSection = 'mt-6 scroll-mt-2';

function workId(part: Part) {
  return storageScope + ':' + part.hash;
}

async function openPart(part: Part, signal: AbortSignal) {
  const response = await fetch(part.url, { signal, cache: 'force-cache' });
  if (!response.ok) throw new Error('구간 이미지를 불러올 수 없어요.');
  const blob = await response.blob();
  const file = new File([blob], part.file, { type: blob.type });
  if (await identifyWork(file) !== part.hash) throw new Error('원본이 변경됐어요. 페이지를 새로고침해 주세요.');
  signal.throwIfAborted();
  return openImageFile(file);
}

function PartOriginal({ part, status, first }: { part: Part; status: string; first: boolean }) {
  return <section id={partAnchor(part.number)} aria-label={part.number + '구간 검수'} className={partSection}>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <h2 className="mr-auto text-xl font-bold">{part.number}구간</h2>
      <span className="text-sm text-muted-foreground">{status}</span>
    </div>
    <LoadingImage src={part.url} width={part.width} height={part.height} alt={part.number + '구간 원본'}
      loading={first ? 'eager' : 'lazy'} fetchPriority={first ? 'high' : 'auto'}
      className="mx-auto max-w-[960px] border" />
  </section>;
}

function PartPlaceholder({ part, review, label }: { part: Part; review: boolean; label: string }) {
  return <section id={partAnchor(part.number)} aria-label={part.number + '구간 검수'} className={partSection}>
    <h2 className="mb-3 text-xl font-bold">{part.number}구간</h2>
    <div className={review ? 'grid grid-cols-2 gap-2 workspace-narrow:grid-cols-1' : 'mx-auto max-w-[960px]'}>
      <ImageSkeleton width={part.width} height={part.height} label={label} className="border" />
      {review && <ImageSkeleton width={part.width} height={part.height} label={label} className="border workspace-narrow:hidden" />}
    </div>
  </section>;
}

function PartReview({ part, model, glossary, batchIsTranslatingPart }: {
  part: Part; model: WorkspaceModel; glossary: Glossary; batchIsTranslatingPart: boolean;
}) {
  const { notify } = useWorkspace();
  const { image, work, selectImage, opening, storageFailed, saveRegion, translate, translating, cancel,
    error: translationError, generation } = useUploadedWork(storageScope);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void openPart(part, controller.signal).then(async next => {
      if (controller.signal.aborted) URL.revokeObjectURL(next.url);
      else await selectImage(next);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '구간을 열 수 없어요.');
    });
    return () => controller.abort();
  }, [part, selectImage, attempt]);

  const result = image && work.results[localeKey(model)];
  const problem = error || (image && !opening && !result ? '저장된 번역 결과를 불러올 수 없어요.' : '');
  const stale = result && (result.reviewVersion ?? 0) < reviewVersion;
  return <section id={partAnchor(part.number)} aria-label={part.number + '구간 검수'} className={partSection}>
    <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
      <h2 className="mr-auto text-xl font-bold">{part.number}구간</h2>
      {image && result && <DownloadTranslation image={image} result={result} locale={model.locale} notify={notify} />}
    </div>
    {problem ? <div className="grid grid-cols-2 gap-2 workspace-narrow:grid-cols-1">
      <div className="border bg-muted" style={{ aspectRatio: `${part.width} / ${part.height}` }}>
        <div className="sticky top-12 flex flex-wrap items-center gap-3 p-4">
          <p role="alert" className="text-sm text-destructive">{problem}</p>
          <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>다시 열기</Button>
        </div>
      </div>
      <div aria-hidden="true" className="border bg-muted workspace-narrow:hidden"
        style={{ aspectRatio: `${part.width} / ${part.height}` }} />
    </div> : image && result ? <>
      {(stale || !!result.uncheckedTiles?.length) && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-warning-surface p-3">
        <p className="mr-auto text-sm text-warning">{stale ? '이전 검수 기준으로 저장한 번역이에요.' :
          '자동 검수가 끝나지 않은 영역이 ' + result.uncheckedTiles!.length + '곳 있어요.'}</p>
        {translating ? <>
          <span role="status" className="text-sm">다시 번역 중…</span>
          <Button variant="outline" onClick={() => { cancel(); notify('구간 재번역을 취소했어요.'); }}>재번역 취소</Button>
        </> : <Button variant="outline" disabled={batchIsTranslatingPart}
          onClick={() => void translate(model)}>{stale ? '최신 기준으로 다시 번역' : '미확인 구간 다시 번역'}</Button>}
      </div>}
      {translationError && <p role="alert" className="mb-3 text-sm text-destructive">{translationError}</p>}
      {storageFailed && <p role="alert" className="mb-3 text-sm text-destructive">수정 내용을 브라우저에 저장할 수 없어 현재 탭에만 보관해요.</p>}
      <UploadedStudio key={generation} image={image} result={result} locale={model.locale} notify={notify}
        onSave={(region, asTerm) => saveRegion(model, region, asTerm, notify, glossary)} />
    </> : <div className="grid grid-cols-2 gap-2 workspace-narrow:grid-cols-1">
      <ImageSkeleton width={part.width} height={part.height} label="검수 이미지를 불러오는 중…" className="border" />
      <ImageSkeleton width={part.width} height={part.height} label="번역본을 준비하는 중…" className="border workspace-narrow:hidden" />
    </div>}
  </section>;
}

function ReviewPart({ part, first, loading, completed, status, model, glossary, batchIsTranslatingPart }: {
  part: Part; first: boolean; loading: boolean; completed: boolean; status: string;
  model: WorkspaceModel; glossary: Glossary; batchIsTranslatingPart: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState(first);

  useEffect(() => {
    if (nearby || !container.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNearby(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setNearby(true);
      observer.disconnect();
    }, { rootMargin: '1200px 0px' });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [nearby]);

  return <div ref={container}>
    {loading || !nearby
      ? <PartPlaceholder part={part} review={completed} label={loading ? '저장된 번역을 확인하는 중…' : '이미지를 준비하는 중…'} />
      : completed ? <PartReview part={part} model={model} glossary={glossary} batchIsTranslatingPart={batchIsTranslatingPart} />
        : <PartOriginal part={part} status={status} first={first} />}
  </div>;
}

type SessionProps = {
  episode: Episode;
  language: Language;
  changeLanguage: (next: Language) => void;
};

function ReviewSession({ episode, language, changeLanguage }: SessionProps) {
  const { model: workspace } = useWorkspace();
  const terms = useEpisodeTerms(episode.number);
  const model: WorkspaceModel = { ...language, prompts: workspace.prompts, terms: terms.terms };
  const key = localeKey(model);
  const [completed, setCompleted] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [bundleError, setBundleError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const [problem, setProblem] = useState<{ part: number; message: string } | null>(null);
  const [stopped, setStopped] = useState(false);
  const batch = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    setBundleError(false);
    async function openSaved() {
      const bundles: Record<number, EpisodeTranslation> = key === 'en' ? await loadEpisodeTranslations(episode.number, controller.signal).catch(() => {
        if (!controller.signal.aborted) setBundleError(true);
        return {};
      }) : {};
      controller.signal.throwIfAborted();
      const numbers = await Promise.all(episode.parts.map(async part => {
        const bundle = bundles[part.number];
        const saved = await accessWork(workId(part),
          bundle ? previous => applyEpisodeTranslation(previous, part.hash, bundle) : undefined);
        return saved.results[key] ? part.number : null;
      }));
      if (!controller.signal.aborted) setCompleted(numbers.filter((value): value is number => value !== null));
    }
    void openSaved().catch(() => {
      if (!controller.signal.aborted) setLoadError(true);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [episode.number, episode.parts, key, attempt]);

  useEffect(() => () => {
    batch.current?.abort();
    batch.current = null;
  }, []);

  async function run() {
    if (batch.current || loading || loadError || bundleError || !terms.ready) return;
    const controller = new AbortController();
    batch.current = controller;
    const { signal } = controller;
    setProblem(null);
    setStopped(false);
    let current = 0;
    try {
      for (const part of episode.parts) {
        signal.throwIfAborted();
        if (completed.includes(part.number)) continue;
        current = part.number;
        setActive(current);
        const id = workId(part);
        async function translateMissing() {
          const saved = await accessWork(id);
          signal.throwIfAborted();
          if (saved.results[key]) return;
          const image = await openPart(part, signal);
          try {
            signal.throwIfAborted();
            const result = await translateImage(image, model, signal);
            signal.throwIfAborted();
            await accessWork(id, previous => previous.results[key] ? previous : {
              ...previous, results: { ...previous.results, [key]: result },
            });
          } finally {
            URL.revokeObjectURL(image.url);
          }
        }
        // 같은 브라우저의 다른 탭도 같은 언어·구간을 동시에 요청하지 않게 한다.
        if (navigator.locks) await navigator.locks.request(id + ':' + key, { signal }, translateMissing);
        else await translateMissing();
        if (batch.current === controller) setCompleted(previous => [...previous, part.number]);
      }
    } catch (failure) {
      if (batch.current === controller) {
        if (signal.aborted) setStopped(true);
        else setProblem({ part: current, message: failure instanceof Error ? failure.message : '번역을 완료하지 못했어요.' });
      }
    } finally {
      if (batch.current === controller) {
        batch.current = null;
        setActive(null);
      }
    }
  }

  const remaining = episode.parts.length - completed.length;
  const termCount = model.terms.filter(term => term.locale === model.locale).length;
  const statuses = episode.parts.map(({ number }): PartStatus => {
    const done = completed.includes(number), working = active === number, failed = problem?.part === number;
    return { number, tone: done ? 'done' : working ? 'working' : failed ? 'failed' : 'waiting',
      text: done ? '번역 완료' : working ? '번역 중' : failed ? '번역 실패' : loading ? '확인 중' : '대기' };
  });
  return <>
    <div className="flex flex-wrap items-end justify-between gap-4 rounded-t-lg border bg-card p-4 sm:px-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-semibold text-muted-foreground">번역 언어
          <select className={selectStyle} value={language.locale} disabled={active !== null}
            onChange={event => changeLanguage({ ...language, locale: event.target.value as Locale })}>
            {(Object.keys(languages) as Locale[]).map(locale => <option key={locale} value={locale}>{languages[locale]}</option>)}
          </select>
        </label>
        {language.locale === 'en' && <label className="grid gap-1 text-xs font-semibold text-muted-foreground">영어 지역
          <select className={selectStyle} value={language.region} disabled={active !== null}
            onChange={event => changeLanguage({ ...language, region: event.target.value as Region })}>
            {(Object.keys(countries) as Region[]).map(region => <option key={region} value={region}>{countries[region]}</option>)}
          </select>
        </label>}
      </div>
      {active !== null ? <Button variant="outline" onClick={() => batch.current?.abort()}>번역 취소</Button> :
        remaining > 0 && <Button disabled={loading || loadError || bundleError || !terms.ready} onClick={() => void run()}>
          {completed.length || problem || stopped ? '남은 구간 번역' : '회차 전체 번역'}
        </Button>}
    </div>
    <div className="rounded-b-lg border border-t-0 bg-card px-4 py-4 sm:px-6">
      <p role="status" className="mb-3 text-sm font-semibold">
        {loading ? '저장된 번역 확인 중…' : loadError ? '저장된 번역을 확인할 수 없어요.' :
          (stopped ? '번역을 중단했어요. ' : '') + '번역 완료 ' + completed.length + ' / ' + episode.parts.length + '구간'}
      </p>
      {terms.ready && <p className="mb-3 text-sm text-muted-foreground">
        작품 전체 공통과 {episode.number}화의 {languages[language.locale]} 용어 {termCount}개를 번역에 반영해요.
      </p>}
      {terms.failed && <p role="alert" className="mb-3 text-sm text-destructive">용어를 브라우저에 저장하거나 읽을 수 없어요.</p>}
      {bundleError && <div className="mb-3 flex flex-wrap items-center gap-2">
        <p role="alert" className="text-sm text-warning">공통 영어 검수본을 불러올 수 없어요.</p>
        <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>검수본 다시 확인</Button>
      </div>}
      {loadError ? <Button variant="outline" onClick={() => setAttempt(n => n + 1)}>다시 확인</Button> : <PartNav parts={statuses} />}
      {problem && <p role="alert" className="mt-3 text-sm text-destructive">{problem.part}구간 · {problem.message}</p>}
    </div>
    {!loadError && episode.parts.map((part, index) => <ReviewPart key={part.number} part={part} first={index === 0}
      loading={loading || !terms.ready} completed={completed.includes(part.number)} status={statuses[index].text}
      model={model} glossary={terms.glossary} batchIsTranslatingPart={active === part.number} />)}
  </>;
}

export function EpisodeReview({ episode, numbers }: { episode: Episode; numbers: number[] }) {
  const [language, setLanguage] = useState<Language | null>(null);
  useEffect(() => {
    let initial: Language = { locale: 'en', region: '' };
    try {
      const saved = JSON.parse(localStorage.getItem(preferenceKey) || 'null');
      if (saved && Object.hasOwn(languages, saved.locale) && Object.hasOwn(countries, saved.region)) initial = saved;
    } catch { /* 언어 설정을 저장할 수 없는 브라우저는 기본값으로 연다. */ }
    setLanguage(initial);
  }, []);
  function changeLanguage(next: Language) {
    setLanguage(next);
    try { localStorage.setItem(preferenceKey, JSON.stringify(next)); }
    catch { /* 현재 화면에는 선택한 언어를 적용한다. */ }
  }

  return <div className="mx-auto w-full max-w-[1440px] pt-5 sm:pt-7">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Link href="/episodes" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden="true" className="size-4" />회차 목록
      </Link>
      <nav aria-label="회차 이동" className="flex items-center gap-1">
        {numbers.map(number => <Link key={number} href={'/episodes/' + number} prefetch={false}
          aria-current={number === episode.number ? 'page' : undefined}
          className="inline-flex min-h-9 items-center rounded-md px-2 text-sm text-muted-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:font-bold aria-[current=page]:text-accent-foreground">
          {number}화
        </Link>)}
      </nav>
    </div>
    <h1 className="mb-5 mt-2 text-[clamp(26px,2.5vw,38px)] leading-tight font-[750] tracking-[-.055em]">{episode.number}화 번역 검수</h1>
    {language ? <ReviewSession key={localeKey({ ...language, prompts: {}, terms: [] })} episode={episode}
      language={language} changeLanguage={changeLanguage} /> : <>
      <p role="status">검수 설정을 여는 중…</p>
      {episode.parts.map(part => <PartPlaceholder key={part.number} part={part} review={false} label="검수 설정을 여는 중…" />)}
    </>}
  </div>;
}
