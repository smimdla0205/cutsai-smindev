import type { WebtoonRegion } from '../webtoon';
import { readStructuredPayload, record, requestStructured } from './openai-response';
import { anchorSheet, speechAnchors } from './speech-anchors';

type Box = WebtoonRegion['box'];
type Tile = { width: number; height: number; pixels: Buffer };
export type InkProposal = { source: string; kind?: WebtoonRegion['kind']; coarse: Box; area?: Box; ink: Box | null };
export type ReadCrop = { box: Box; source: string; detailSource?: string; detailTarget?: string };

export function overlapFraction(a: Box, b: Box) {
  const w = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return w * h / Math.min(a.width * a.height, b.width * b.height);
}

export function sameInkFootprint(a: Box, b: Box) {
  const left = a.width * a.height, right = b.width * b.height;
  return overlapFraction(a, b) >= .92 && Math.min(left, right) >= Math.max(left, right) * .82;
}

function nearby(box: Box, area: Box) {
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  return x >= area.x - area.width * .8 && x <= area.x + area.width * 1.8 &&
    y >= area.y - area.height * .8 && y <= area.y + area.height * 1.8;
}

export function spelling(text: string) {
  return text.normalize('NFKC').replace(/\s/gu, '');
}

// 단독 초성을 음절로 풀어 읽은 경우만 허용한다. 숫자·부호·나머지 글자는 그대로 일치해야 한다.
export function matchesPrintedInitials(printed: string, crop: string) {
  const letters = (s: string) => Array.from(s.replace(/\s/gu, '').normalize('NFC'));
  const original = letters(printed), read = letters(crop);
  if (original.length !== read.length || original.length > 80) return false;
  let substitutions = 0, anchors = 0;
  for (let i = 0; i < original.length; i++) {
    const a = original[i], b = read[i];
    if (a === b) { if (/[가-힣]/u.test(a)) anchors++; continue; }
    const initial = a.normalize('NFKD');
    if (!/^[ᄀ-ᄒ]$/u.test(initial) || !/^[가-힣]$/u.test(b) || b.normalize('NFD')[0] !== initial) return false;
    substitutions++;
  }
  return substitutions >= 1 && substitutions <= 3 && anchors >= 2;
}

// 종이나 상자의 바깥 테두리에서 배경 명암을 구한다. 글자 안쪽에 반대 명암이 충분한 후보만 확대한다.
function proseContrast(tile: Tile, box: Box) {
  if (box.width < 12 || box.height < 8 || box.width < box.height * 1.2) return false;
  const step = Math.max(1, Math.floor(box.height / 40));
  let edges = 0, lightEdges = 0, darkEdges = 0, inside = 0, light = 0, dark = 0;
  for (let row = 0; row < box.height; row += step) for (let col = 0; col < box.width; col += step) {
    const p = ((row+box.y)*tile.width + col + box.x)*3;
    const value = (tile.pixels[p] + 2*tile.pixels[p+1] + tile.pixels[p+2]) / 4;
    if (row === 0 || col === 0 || row+step >= box.height || col+step >= box.width) {
      edges++;
      if (value >= 170) lightEdges++;
      if (value <= 110) darkEdges++;
    }
    inside++;
    if (value < 86) dark++;
    if (value > 178) light++;
  }
  return (lightEdges >= edges*.8 && dark >= inside*.095 && dark <= inside*.55) ||
    (darkEdges >= edges*.8 && light >= inside*.095 && light <= inside*.55);
}

export async function confirmInk(tile: Tile, proposals: InkProposal[], signal: AbortSignal, candidates: Box[] = [],
  hasRelatedReading?: (source: string, reading: string, kind: WebtoonRegion['kind']) => boolean) {
  const confirmed = proposals.map((): Box | null => null);
  const fullLine = proposals.map((): Box | null => null);
  const unmatched: ReadCrop[] = [];
  const result = { confirmed, unmatched, fullLine, incomplete: false };
  const areas = proposals.flatMap(p => p.area ? [p.area] : []);
  const boxes: Box[] = [];
  const local = proposals.flatMap(p => p.ink ? [p.ink] : []);
  let frames = areas.length ? speechAnchors(tile, 0, tile.height) : undefined;
  const closed = frames?.filter(b => areas.some(area => nearby(b, area))) ?? [];
  for (const candidate of [...local, ...candidates, ...closed]) {
    const size = candidate.width * candidate.height;
    if (!boxes.some(b => {
      const otherSize = b.width * b.height;
      return overlapFraction(b, candidate) >= .8 && Math.min(size, otherSize) >= .65 * Math.max(size, otherSize);
    })) {
      boxes.push(candidate);
    }
  }
  // 칸 번호와 잉크 후보가 어긋날 수 있어 원문을 보여 주지 않고 잘라낸 글씨를 다시 읽힌다.
  if (!boxes.length) return result;
  const readings = new Map<Box, string>();
  const guide = 'Independently transcribe all visible Korean lettering in each numbered crop. Read every line, including punctuation and censorship. Return only its literal transcription under the corresponding number. For artwork without legible lettering, use an empty string. Never complete missing words, describe the image or translate.';
  async function readBatch(batch: Box[], retryWords?: Set<string>) {
    const sheet = await anchorSheet(tile, 0, batch, retryWords ? {cellWidth:568,cellHeight:212,unnumberedSingle:false} : undefined);
    if (!sheet) { result.incomplete = true; return; }
    const ids = batch.map((_, i) => String(i + 1));
    const schema = { type: 'object', additionalProperties: false, required: ids,
      properties: Object.fromEntries(ids.map(id => [id, { type: 'string' }])) };
    try {
      const response = await requestStructured('webtoon_ink_check', schema, guide, [
        { type: 'input_image', image_url: 'data:image/png;base64,' + sheet.toString('base64'), detail: 'high' },
      ], signal);
      const words = readStructuredPayload(response);
      if (!record(words) || ids.some(id => typeof words[id] !== 'string')) result.incomplete = true;
      if (record(words)) batch.forEach((box, i) => {
        const word = words[ids[i]];
        if (typeof word === 'string' && word.trim() && word.length <= 2000 &&
            (!retryWords || retryWords.has(spelling(word)) || matchesPrintedInitials(word,readings.get(box) ?? ''))) {
          readings.set(box, word.trim());
        }
      });
    } catch (error) {
      if (signal.aborted) throw error;
      result.incomplete = true;
    }
  }
  for (let start = 0; start < boxes.length; start += 20) await readBatch(boxes.slice(start, start + 20));
  const drafts = new Set(proposals.map(p => spelling(p.source)));
  const firstRead = Array.from(readings.values());
  const missing = new Set<string>();
  // 이미 비슷하게 읽힌 글자는 뒤의 확대 판독에서 철자·가림표를 확인한다.
  for (const {source,kind} of proposals) {
    if ((kind !== 'speech' && kind !== 'narration') || !/[가-힣]/u.test(source)) continue;
    const word = spelling(source);
    if (!firstRead.some(read => spelling(read) === word || hasRelatedReading?.(source,read,kind))) missing.add(word);
  }
  if (missing.size && !result.incomplete) {
    const eligible = boxes.filter(b => !drafts.has(spelling(readings.get(b) ?? '')) && proseContrast(tile,b));
    // 같은 말풍선 한 행의 부분 조각을 다시 읽히면 한두 글자만 원문으로 오인할 수 있다.
    const whole = eligible.filter(b => !boxes.some(outer => outer !== b &&
      outer.width*outer.height > b.width*b.height*1.4 && overlapFraction(outer,b) > .9 &&
      (eligible.includes(outer) || drafts.has(spelling(readings.get(outer) ?? '')))));
    // 비용을 조각당 추가 한 번으로 제한한다. 실제 장면과 정확히 일치한 독립 전사만 사용한다.
    if (whole.length) {
      const batch = whole.sort((a,b) => b.width*b.height-a.width*a.height).slice(0,12);
      await readBatch(batch.sort((a,b) => a.y-b.y || a.x-b.x),missing);
    }
  }
  const claims = proposals.map(p => {
    const exact = boxes.filter(b => spelling(readings.get(b) ?? '') === spelling(p.source));
    // 장면 전체에서 유일하게 읽힌 글씨는 모델이 칸 번호를 잘못 지목했어도 연결한다.
    if (exact.length === 1) return exact;
    const inRange = exact.filter(b => p.area ? nearby(b, p.area) : p.ink && overlapFraction(b, p.ink) >= .8);
    if (inRange.length > 1) {
      const boundaries = frames ??= speechAnchors(tile, 0, tile.height);
      const strokes = inRange.filter(b => boundaries.some(frame => sameInkFootprint(b, frame)));
      // 같은 글씨가 좁은 획과 바깥 말풍선에서 모두 읽혔다. 독립 폐곡선 안의 획을 우선한다.
      if (strokes.length === 1 && inRange.every(b => overlapFraction(b, strokes[0]) >= .92 &&
          b.width >= strokes[0].width * .95 && b.height >= strokes[0].height * .95)) return strokes;
    }
    const direct = inRange.filter(b => overlapFraction(p.coarse, b) >= .5);
    return direct.length === 1 ? direct : inRange;
  });
  // 같은 닫힌 말풍선의 한 줄을 작은 글자 묶음과 전체 묶음에서 각각 읽은 경우를 식별한다.
  // 별개 말풍선 두 개를 가로지르는 큰 크롭은 전체 원문의 근거로 쓰지 않는다.
  const enclosedBy = new Map<Box, Box[]>();
  for (const [small, partial] of readings) {
    const fragment = spelling(partial);
    if (!/\p{Script=Hangul}/u.test(fragment)) continue;
    const larger = boxes.filter(box => {
      const whole = spelling(readings.get(box) ?? '');
      if (whole.length < fragment.length + 2 || !whole.includes(fragment) ||
          box.width < small.width * 1.3 || box.height < small.height * .72 || box.height > small.height * 1.4 ||
          overlapFraction(box, small) < .86) return false;
      frames ??= speechAnchors(tile, 0, tile.height);
      return frames.some(frame => sameInkFootprint(frame, box));
    });
    if (larger.length) enclosedBy.set(small, larger);
  }
  claims.forEach((matches, i) => {
    if (matches.length !== 1 || claims.some((other, j) => j !== i && other.includes(matches[0]))) return;
    const larger = enclosedBy.get(matches[0]);
    if (!larger) confirmed[i] = matches[0];
    else if (larger.length === 1) fullLine[i] = larger[0];
  });
  for (const [box, source] of readings) {
    if (!/[가-힣]/u.test(source) || enclosedBy.has(box) || confirmed.some(b => b && overlapFraction(b, box) > .45)) continue;
    if (fullLine.includes(box) || candidates.some(b => overlapFraction(b, box) > .8)) unmatched.push({ box, source });
  }
  return result;
}
