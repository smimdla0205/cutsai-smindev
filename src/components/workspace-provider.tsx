'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useUploadedWork } from '@/components/use-uploaded-work';
import { languages, sampleEpisode, type WorkspaceModel } from '@/lib/episode';
import { findUploadedTranslation, loadEpisodeTranslations, type EpisodeTranslation } from '@/lib/episode-translations';
import { openImageFile, type OpenImage } from '@/lib/open-image';
import { countries, readPromptOverrides } from '@/lib/prompt-layers';

const storageKey = 'cutsai-design-preview-v1';

function useSampleWork(part: typeof sampleEpisode.parts[number] | undefined) {
  const work = useUploadedWork();
  const { selectImage } = work;
  const [failedFile, setFailedFile] = useState('');
  const [bundleFailed, setBundleFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    void selectImage(null);
    setFailedFile('');
    setBundleFailed(false);
    if (!part) return;
    const controller = new AbortController();
    async function load({ file, url, number }: typeof sampleEpisode.parts[number]) {
      try {
        const [response, bundles] = await Promise.all([
          fetch(url, { signal: controller.signal }),
          loadEpisodeTranslations(1, controller.signal).catch((): Record<number, EpisodeTranslation> => {
            if (!controller.signal.aborted) setBundleFailed(true);
            return {};
          }),
        ]);
        if (!response.ok) throw new Error();
        const content = await response.blob();
        if (controller.signal.aborted) return;
        const image = await openImageFile(new File([content], file, { type: content.type }));
        if (controller.signal.aborted) URL.revokeObjectURL(image.url);
        else await selectImage(image, bundles[number]);
      } catch {
        if (!controller.signal.aborted) setFailedFile(file);
      }
    }
    void load(part);
    return () => controller.abort();
  }, [part, attempt, selectImage]);

  return {
    ...work,
    image: part && work.image?.name === part.file ? work.image : null,
    unavailable: !!part && failedFile === part.file,
    bundleFailed,
    retry: () => setAttempt(previous => previous + 1),
  };
}

function useWorkspaceState() {
  const params = useSearchParams();
  const part = sampleEpisode.parts.find(item => item.value === params.get('sample'));
  const personal = useUploadedWork();
  const sampleWork = useSampleWork(part);
  const upload = part ? sampleWork : personal;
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

  function openSample(value: string | null) {
    if (value === (part?.value ?? null)) return;
    sampleWork.cancel();
    const url = new URL(window.location.href);
    if (value) url.searchParams.set('sample', value);
    else url.searchParams.delete('sample');
    window.history.replaceState(null, '', url);
  }

  function selectImage(image: OpenImage | null) {
    openSample(null);
    void personal.selectImage(image, findUploadedTranslation);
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

  return { model, sample: !!part, part, openSample, sampleUnavailable: sampleWork.unavailable,
    retrySample: sampleWork.retry, sampleBundleFailed: sampleWork.bundleFailed,
    selectImage, upload, update, notify, message, search: params.toString(),
    storageFailed: storageFailed || upload.storageFailed };
}

const WorkspaceContext = createContext<ReturnType<typeof useWorkspaceState> | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const workspace = useWorkspaceState();
  const router = useRouter();

  useEffect(() => {
    // 기존에 공유한 해시 주소는 같은 작업을 가리키는 새 경로로 연다.
    function followOldLink() {
      const { pathname, search, hash } = window.location;
      if (pathname !== '/') return;
      if (hash === '#studio') router.replace('/' + search);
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
