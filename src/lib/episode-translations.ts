import { refreshReviewed, type WebtoonResult } from './webtoon';
import type { SavedWork } from './work-library';

export type EpisodeTranslation = { sourceHash: string; revision: string; result: WebtoonResult };

export async function loadEpisodeTranslations(episode: number, signal: AbortSignal): Promise<Record<number, EpisodeTranslation>> {
  const response = await fetch('/api/episodes/' + episode + '/translations', { cache: 'no-store', signal });
  if (!response.ok) throw new Error('회차 검수본을 불러올 수 없어요.');
  return response.json();
}

export async function findUploadedTranslation(hash: string, signal: AbortSignal) {
  // 파일 이름이 바뀌어도 같은 원고를 찾는다. 사용자가 올린 파일과 해시는 브라우저에 둔다.
  const response = await fetch('/api/episodes/originals', { signal }).catch(() => null);
  if (!response?.ok) return;
  const originals: Record<string, { episode: number; part: number }> = await response.json();
  const match = originals[hash];
  if (!match) return;
  const translations = await loadEpisodeTranslations(match.episode, signal);
  const bundle = translations[match.part];
  if (bundle?.sourceHash === hash) return bundle;
}

export function applyEpisodeTranslation(work: SavedWork, hash: string, bundle?: EpisodeTranslation): SavedWork {
  if (!bundle || bundle.sourceHash !== hash || work.englishBundleRevision === bundle.revision) return work;
  const existing = work.results.en;
  if ((existing?.reviewVersion ?? 0) > (bundle.result.reviewVersion ?? 0)) return work;
  // 배포한 검수본의 자동 식자를 기준으로 삼고, 같은 원고에서 사람이 남긴 수정만 이어받는다.
  const edits = existing && { ...existing, regions: existing.regions.filter(region => region.userEdited ||
    (region.reviewed && (!work.englishBundleRevision || region.ignored))) };
  const result = refreshReviewed(edits, bundle.result, true);
  return { ...work, englishBundleRevision: bundle.revision, results: { ...work.results, en: result } };
}
