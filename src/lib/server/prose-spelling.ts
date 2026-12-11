import { spelling } from './ink-proof';

// 글꼴에서 짧은 획 하나로 갈리는 단모음과 반모음 쌍만 비교한다. 초성·받침은 같아야 한다.
export function nearbyVowel(a: string, b: string) {
  if (!/^[가-힣]$/u.test(a) || !/^[가-힣]$/u.test(b) || a === b) return false;
  const left = a.normalize('NFD'), right = b.normalize('NFD');
  return left[0] === right[0] && left.slice(2) === right.slice(2) &&
    ['ᅡᅣ','ᅢᅤ','ᅥᅧ','ᅦᅨ','ᅩᅭ','ᅮᅲ'].some(pair => pair.includes(left[1]) && pair.includes(right[1]));
}

export function oneVowelDifference(a: string, b: string) {
  const left=spelling(a), right=spelling(b);
  if (left.length !== right.length || (left.match(/[가-힣]/gu)?.length ?? 0)<5) return false;
  const disputed=Array.from(left).flatMap((ch,i)=>ch===right[i] ? [] : [[ch,right[i]]]);
  return disputed.length === 1 && nearbyVowel(disputed[0][0],disputed[0][1]);
}
