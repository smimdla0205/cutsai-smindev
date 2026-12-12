'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useUploadedWork } from '@/components/use-uploaded-work';
import { languages, sampleEpisode, type WorkspaceModel } from '@/lib/episode';
import { findUploadedTranslation, loadEpisodeTranslations, type EpisodeTranslation } from '@/lib/episode-translations';
import { openImageFile, type OpenImage } from '@/lib/open-image';
import { countries, readPromptOverrides } from '@/lib/prompt-layers';

const storageKey = 'cutsai-design-preview-v1';
type Bundles = Record<number, EpisodeTranslation>;

function useSampleBundles(open: boolean) {
  const [bundles, setBundles] = useState<Bundles | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setBundles(null);
    setFailed(false);
    if (!open) return;
    const controller = new AbortController();
    loadEpisodeTranslations(sampleEpisode.number, controller.signal).then(loaded => {
      if (!controller.signal.aborted) setBundles(loaded);
    }, () => {
      if (controller.signal.aborted) return;
      // 검수본 없이도 원본은 연다.
      setFailed(true);
      setBundles({});
    });
    return () => controller.abort();
  }, [open, attempt]);

  return { bundles, failed, retry: () => setAttempt(previous => previous + 1) };
}

function useSamplePart(part: typeof sampleEpisode.parts[number], bundles: Bundles | null) {
  const work = useUploadedWork();
  const { selectImage } = work;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    void selectImage(null);
    setFailed(false);
    if (!bundles) return;
    const controller = new AbortController();
    async function load(translations: Bundles) {
      try {
        const response = await fetch(part.url, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const content = await response.blob();
        if (controller.signal.aborted) return;
        const image = await openImageFile(new File([content], part.file, { type: content.type }));
        if (controller.signal.aborted) URL.revokeObjectURL(image.url);
        else await selectImage(image, translations[part.number]);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load(bundles);
    return () => controller.abort();
  }, [part, bundles, attempt, selectImage]);

  return { ...work, part, unavailable: failed, retry: () => setAttempt(previous => previous + 1) };
}

function useWorkspaceState() {
  const params = useSearchParams();
  const sample = params.get('sample') === String(sampleEpisode.number);
  const upload = useUploadedWork();
  const sampleBundles = useSampleBundles(sample);
  // 메뉴를 오가도 구간별 번역 요청과 결과가 남도록 샘플 회차의 구간마다 작업을 둔다. 훅은 구간 수만큼 같은 순서로 부른다.
  const [first, second, third, fourth] = sampleEpisode.parts;
  const sampleParts = [
    useSamplePart(first, sampleBundles.bundles),
    useSamplePart(second, sampleBundles.bundles),
    useSamplePart(third, sampleBundles.bundles),
    useSamplePart(fourth, sampleBundles.bundles),
  ];
  const [preferences, setPreferences] = useState<Omit<WorkspaceModel, 'terms'>>({
    locale: 'en', region: '', prompts: {},
  });
  const [ready, setReady] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const [message, setMessage] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const model: WorkspaceModel = { ...preferences, terms: upload.image ? upload.work.terms : [] };

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (stored && Object.hasOwn(languages, stored.locale) && stored.prompts && typeof stored.prompts === 'object') {
        setPreferences({
          locale: stored.locale, region: Object.hasOwn(countries, stored.region) ? stored.region : '',
          prompts: readPromptOverrides(stored.prompts, stored.promptVersion),
        });
      }
    } catch { /* 저장소 접근이 제한된 브라우저는 현재 탭에서 작업한다. */ }
    setReady(true);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...preferences, promptVersion: 2 }));
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
  }, [preferences, ready]);

  function notify(text: string) {
    setMessage(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(''), 3200);
  }

  function cancelTranslations() {
    upload.cancel();
    for (const part of sampleParts) part.cancel();
  }

  function openSample(open: boolean) {
    if (open === sample) return;
    for (const part of sampleParts) part.cancel();
    const url = new URL(window.location.href);
    if (open) url.searchParams.set('sample', String(sampleEpisode.number));
    else url.searchParams.delete('sample');
    window.history.replaceState(null, '', url);
  }

  function selectImage(image: OpenImage | null) {
    openSample(false);
    void upload.selectImage(image, findUploadedTranslation);
  }

  function update(change: (previous: WorkspaceModel) => WorkspaceModel) {
    const next = change(model);
    if (next.terms !== model.terms && upload.image) {
      upload.edit(previous => ({ ...previous, terms: change({ ...model, terms: previous.terms }).terms }));
    }
    if (next.locale !== model.locale || next.region !== model.region || next.prompts !== model.prompts) {
      setPreferences({ locale: next.locale, region: next.region, prompts: next.prompts });
    }
  }

  return { model, sample, sampleParts, openSample, cancelTranslations,
    sampleBundleFailed: sampleBundles.failed, retrySampleBundles: sampleBundles.retry,
    selectImage, upload, update, notify, message, search: params.toString(),
    storageFailed: storageFailed || upload.storageFailed || (sample && sampleParts.some(part => part.storageFailed)) };
}

const WorkspaceContext = createContext<ReturnType<typeof useWorkspaceState> | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const workspace = useWorkspaceState();
  const router = useRouter();

  useEffect(() => {
    // 기존에 공유한 해시 주소는 같은 작업을 가리키는 새 경로로 연다.
    function followOldLink() {
      const { pathname, search, hash } = window.location;
      if (pathname !== '/' && pathname !== '/studio') return;
      if (hash === '#studio') router.replace('/studio' + search);
      if (hash === '#terms' || hash === '#prompts') router.replace('/' + hash.slice(1) + search);
    }
    followOldLink();
    window.addEventListener('hashchange', followOldLink);
    return () => window.removeEventListener('hashchange', followOldLink);
  }, [router]);

  return <WorkspaceContext.Provider value={workspace}>
    {children}
    <div role="status" aria-live="polite" className={workspace.message
      ? 'fixed inset-x-0 bottom-4 mx-auto w-fit max-w-[95vw] rounded-md bg-foreground px-4 py-2 text-sm text-background shadow-md'
      : 'sr-only'}>{workspace.message}</div>
  </WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error('작업실 상태를 불러올 수 없어요.');
  return workspace;
}
