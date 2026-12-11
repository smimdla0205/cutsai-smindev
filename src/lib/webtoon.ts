export type WebtoonRegion = {
  id: string;
  kind: "speech" | "sfx" | "narration" | "sign" | "label";
  source: string;
  target: string;
  box: { x: number; y: number; width: number; height: number };
  reason: string;
  reviewed?: boolean;
  userEdited?: boolean;
  userPlaced?: boolean;
  manualPlacement?: boolean;
  reviewedStrokes?: [number, number][];
  reviewedSurfaces?: { axis: "row" | "column"; sample: number; outline: [number, number][]; feather?: number }[];
  reviewedPaper?: {
    outline: [number, number][];
    text: { x: number; y: number; width: number; height: number };
    lightInk?: boolean;
    mixedInk?: boolean;
    surfaceSample?: [number, number];
    angle?: number;
  };
  needsPlacement?: boolean;
  candidateOnly?: boolean;
  translationHeld?: boolean;
  ignored?: boolean;
  vertical?: boolean;
};

export type UnlocatedReading = Pick<WebtoonRegion, 'source' | 'target'>;

export type WebtoonResult = {
  width: number;
  height: number;
  regions: WebtoonRegion[];
  reviewVersion?: number;
  profile?: string;
  printedIds?: string[];
  disputedEffectBoxes?: WebtoonRegion['box'][];
  uncheckedTiles?: { top: number; bottom: number; unlocated?: UnlocatedReading[] }[];
};

export const reviewVersion = 4;

function intersection(p: WebtoonRegion['box'], q: WebtoonRegion['box']) {
  return Math.max(0, Math.min(p.x+p.width,q.x+q.width)-Math.max(p.x,q.x)) *
    Math.max(0, Math.min(p.y+p.height,q.y+q.height)-Math.max(p.y,q.y));
}
const area = (r: WebtoonRegion) => r.box.width * r.box.height;
const spelling = (s: string) => s.normalize('NFC').replace(/\s+/gu, '');
function matches(a: WebtoonRegion, b: WebtoonRegion) {
  return spelling(a.source) === spelling(b.source) && intersection(a.box,b.box) >= Math.max(area(a),area(b)) * .55;
}

function retainPrinted(previous: WebtoonResult, fresh: WebtoonResult): WebtoonResult {
  if (!fresh.printedIds) return fresh;
  const printed = new Set(fresh.printedIds);
  const oldPrinted = new Set(previous.printedIds);
  const regions = fresh.regions.slice();
  const ids = new Set(regions.map(r => r.id));
  let recovered = false;
  for (const old of previous.regions) {
    const excluded = old.candidateOnly && old.ignored;
    if (!excluded && ((!oldPrinted.has(old.id) && !old.reviewed) || old.ignored || old.candidateOnly || !old.target.trim() ||
        (old.needsPlacement && !old.manualPlacement))) continue;
    if (old.kind === 'sfx' && fresh.disputedEffectBoxes?.some(b =>
      intersection(b,old.box) >= Math.min(b.width*b.height,area(old))*.55)) continue;
    // OCR 순번은 매번 바뀐다. 다른 문구와 겹치거나 위치가 모호하면 과거 식자를 가져오지 않는다.
    const neighbors = regions.filter(r => intersection(r.box,old.box) > Math.min(area(old),area(r)) * .15);
    const [hit] = neighbors;
    if (hit) {
      if (neighbors.length !== 1 || !matches(old,hit) || hit.ignored || hit.reviewed || hit.translationHeld ||
          previous.regions.filter(r => matches(r,hit)).length !== 1 ||
          (printed.has(hit.id) && !old.reviewed) || (excluded && !hit.candidateOnly)) continue;
      regions[regions.indexOf(hit)] = excluded ? {...hit,reviewed:true,ignored:true} : { ...old, id:hit.id };
      if (oldPrinted.has(old.id)) printed.add(hit.id);
      else printed.delete(hit.id);
    } else {
      let id = old.id;
      while (ids.has(id)) id = 'saved-' + id;
      ids.add(id);
      regions.push({ ...old, id });
      if (oldPrinted.has(old.id)) printed.add(id);
    }
    recovered = true;
  }
  return recovered ? { ...fresh, regions, printedIds:[...printed] } : fresh;
}

export function refreshReviewed(previous: WebtoonResult | undefined, fresh: WebtoonResult, published = false): WebtoonResult {
  if (!previous || previous === fresh ||
      previous.width !== fresh.width || previous.height !== fresh.height) return fresh;
  const compatible = !published && !!fresh.profile && previous.profile === fresh.profile && previous.reviewVersion === fresh.reviewVersion;
  const merged = compatible ? retainPrinted(previous, fresh) : fresh;
  // 호출부에서 같은 원본과 언어·지역 키의 저장본만 전달한다. 설정 변경 후에도 사람의 수정은 대조한다.
  const edits = previous.regions.filter(r => (r.userEdited || r.reviewed) &&
    ((published && r.candidateOnly && r.ignored) || (!r.ignored && !r.candidateOnly && r.target.trim())));
  if (!edits.length && merged === fresh) return fresh;
  const printed = new Set(merged.printedIds);
  const remaining = new Set(edits);
  const regions = merged.regions.map(item => {
    const candidates = edits.filter(edit => matches(edit, item));
    if (candidates.length !== 1 || merged.regions.filter(other => matches(candidates[0], other)).length !== 1) return item;
    const [edit] = candidates;
    remaining.delete(edit);
    if (published && edit.ignored) return item.candidateOnly ? { ...item, ignored:true, reviewed:true } : item;
    if (published && edit.manualPlacement && edit.userPlaced !== false) {
      printed.delete(item.id);
      return { ...item, source:edit.source, target:edit.target, box:edit.box, reviewedPaper:edit.reviewedPaper,
        reviewedStrokes:edit.reviewedStrokes, reviewedSurfaces:edit.reviewedSurfaces, vertical:edit.vertical,
        candidateOnly:false, ignored:false, translationHeld:false, userEdited:true, userPlaced:true, manualPlacement:true, reviewed:true };
    }
    if (!published && item.reviewed && item.target === edit.target) return item;
    printed.delete(item.id);
    return { ...item, source: edit.source, target: edit.target, vertical: edit.vertical, userEdited:true, userPlaced:false,
      manualPlacement: published ? item.manualPlacement : false, reviewed: !item.needsPlacement && !item.reason };
  });
  // 같은 문구가 다른 위치에 있거나 좌표가 바뀐 수동 편집은 원래 위치에서 다시 확인한다.
  const ids = new Set(regions.map(region => region.id));
  for (const edit of remaining) {
    if (edit.ignored) continue;
    let id = edit.id;
    while (ids.has(id)) id = 'saved-' + id;
    ids.add(id);
    regions.push({ ...edit, id, userEdited:true, reviewed: false, manualPlacement: false, needsPlacement: true,
      reason: '이전에 수정한 번역이에요. 새 판독과 위치를 대조해 주세요.' });
  }
  return { ...merged, ...(merged.printedIds && { printedIds:[...printed] }),
    regions: regions.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x) };
}
