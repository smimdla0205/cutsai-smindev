import type { Term } from "./episode";
import type { WebtoonResult } from "./webtoon";

export type SavedWork = { terms: Term[]; results: Record<string, WebtoonResult>; englishBundleRevision?: string };
export const emptyWork = (): SavedWork => ({ terms: [], results: {} });

// 원본 이미지와 파일명은 저장하지 않고, 같은 이미지의 편집 기록만 다시 연다.
async function accessWork(id: string, edit?: (work: SavedWork) => SavedWork): Promise<SavedWork> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("cutsai-works", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("works");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<SavedWork>((resolve, reject) => {
      const transaction = db.transaction("works", edit ? "readwrite" : "readonly");
      const store = transaction.objectStore("works");
      const request = store.get(id);
      let work: SavedWork;
      request.onsuccess = () => {
        work = request.result ?? emptyWork();
        if (edit) {
          work = edit(work);
          store.put(work, id);
        }
      };
      transaction.oncomplete = () => resolve(work);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

// 회차별 검수 작품의 용어는 작품 전체 공통 목록과 회차별 목록으로 나눠 같은 저장소에 둔다.
export type TermScope = "common" | number;
export const termListId = (scope: TermScope) => "terms:" + scope;

// 같은 언어·원문은 회차 용어가 작품 전체 공통 용어보다 앞선다.
export function mergeTerms(common: Term[], episode: Term[]) {
  return [...common.filter(term => !episode.some(item => item.locale === term.locale && item.source === term.source)), ...episode];
}

export async function identifyWork(file: File) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export { accessWork };
