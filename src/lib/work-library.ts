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

export async function identifyWork(file: File) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

export { accessWork };
