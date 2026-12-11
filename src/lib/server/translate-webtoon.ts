import type { UnlocatedReading, WebtoonRegion, WebtoonResult } from '../webtoon';
import { translateTile, type DetectedRegion } from './openai-webtoon';
import { decodeWebtoon } from './webtoon-image';
import type { TranslationInput } from './translation-input';
import { verifySceneLettering } from './lettering-bounds';
import { confirmInk, overlapFraction, sameInkFootprint, spelling } from './ink-proof';
import { outlinedEffectCandidates, sceneTextCandidates } from './scene-text-candidates';
import { hasDetailReading, locateKeyboardReadings, recoverSceneDetails, sameDraft } from './scene-details';
import { translateChat } from './chat-translation';
import { hasPrintableMasks } from './translation-repair';
import { checkMaskedSpeech } from './masked-speech';
import { oneVowelDifference } from './prose-spelling';
import { checkProseMeaning, type ProseEvidence } from './prose-meaning';
import { recoverOutlinedEffects, type EffectCrop, type EffectReading } from './effect-details';
import { unresolvedCrops } from './review-coverage';
import type { ReadCrop } from './ink-proof';
import { discoverOutlinedEffects, effectLettering, printableEffect, type EffectSite } from './independent-effects';

type LocatedRegion = DetectedRegion & { verified: boolean; supplemental: boolean; edgeDistance: number; tileTop: number; tileBottom: number;
  corroborated?: WebtoonRegion['box']; punctuated?: WebtoonRegion['box']; sharedCrop?: WebtoonRegion['box']; possible?: WebtoonRegion['box']; effectReadings?: EffectReading[] };

function toPixels(rect: WebtoonRegion['box'], width: number, height: number) {
  const x = Math.min(width - 1, Math.round(rect.x * width / 1000));
  const y = Math.min(height - 1, Math.round(rect.y * height / 1000));
  const right = Math.round((rect.x + rect.width) * width / 1000);
  const bottom = Math.round((rect.y + rect.height) * height / 1000);
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
}

function inkProposal(region: DetectedRegion, tile: { width: number; height: number; pixels: Buffer }) {
  const { width, height } = tile;
  const coarse = toPixels(region.box, width, height);
  const area = region.searchArea && toPixels(region.searchArea, width, height);
  const ink = verifySceneLettering(tile, { ...region, box: coarse }, area);
  return { source: region.source, kind: region.kind, coarse, area, ink };
}

function sameLettering(a: LocatedRegion, b: LocatedRegion) {
  const firstText = a.source.replace(/\s/g, '');
  const secondText = b.source.replace(/\s/g, '');
  // 두 타일 모두 실제 잉크를 확인했다면 전체·부분 판독의 선택은 양쪽 범위를 모은 뒤 한다.
  if (a.verified && b.verified && firstText !== secondText) return false;
  return overlapFraction(a.box, b.box) >= .55 &&
    (firstText.includes(secondText) || secondText.includes(firstText));
}

// 경계에 잘린 효과음이 한 글자 다르게 읽힌 경우, 같은 자리에 확인된 전체 표기를 사용한다.
function clippedEffect(fragment: LocatedRegion, whole: LocatedRegion) {
  if (fragment.verified || !whole.verified || fragment.kind !== 'sfx' || whole.kind !== 'sfx' ||
      fragment.tileTop === whole.tileTop) return false;
  const y = whole.box.y, end = y + whole.box.height;
  if (![fragment.tileTop, fragment.tileBottom].some(edge => y < edge && edge < end)) return false;
  if (overlapFraction(fragment.box, whole.box) < .5) {
    // 잘린 글자의 자모를 따로 읽고 좌표가 조금 빗나간 경우에는 온전한 두 글자 이상과 같은 행을 요구한다.
    const label = fragment.source.trim();
    const ending = label.match(/^[ㄱ-ㅎㅏ-ㅣᄀ-ᇿ]+([가-힣]{2,})$/u)?.[1];
    const beginning = label.match(/^([가-힣]{2,})[ㄱ-ㅎㅏ-ㅣᄀ-ᇿ]+$/u)?.[1];
    const gap = Math.max(whole.box.x - fragment.box.x - fragment.box.width, fragment.box.x - whole.box.x - whole.box.width, 0);
    const cy = fragment.box.y + fragment.box.height / 2;
    return gap <= whole.box.width * .4 && cy >= y && cy < end &&
      Boolean((ending && whole.source.endsWith(ending)) || (beginning && whole.source.startsWith(beginning)));
  }
  const compact = (word: string) => word.replace(/\s/gu, '').normalize('NFD');
  const small = compact(fragment.source), full = compact(whole.source);
  if (small.length > full.length || small.length < 4) return false;
  return full.startsWith(small.slice(0, 4)) || full.endsWith(small.slice(-4));
}

function partialReading(part: LocatedRegion, whole: LocatedRegion, width: number) {
  if (part === whole) return false;
  const fragment = spelling(part.source), sentence = spelling(whole.source);
  const prose = (kind: LocatedRegion['kind']) => kind === 'speech' || kind === 'narration' || kind === 'label';
  const related = part.kind === whole.kind || (prose(part.kind) && prose(whole.kind));
  // 서로 독립적으로 판독한 전체 문구 상자에 포함된 한 행은 별도 식자하지 않는다.
  if (related && whole.verified && fragment.length >= 2 && sentence.length >= fragment.length+2 &&
      part.box.width*part.box.height < whole.box.width*whole.box.height*.82 && overlapFraction(part.box, whole.box) >= .8) {
    if (sentence.includes(fragment)) return true;
    // 겹치는 타일의 크롭이 왼쪽 또는 오른쪽에서 잘리면 각 줄의 단어가 따로 빠진다.
    // 같은 세로 범위에 포함되고 타일 경계에 닿은 경우에만 남은 낱말을 인쇄 순서대로 대조한다.
    if (prose(part.kind) && prose(whole.kind) && whole.tileTop !== part.tileTop && !whole.supplemental &&
        overlapFraction(part.box,whole.box) >= .96 && part.box.height >= whole.box.height*.88 &&
        fragment.length >= sentence.length*.5 &&
        [part.tileTop,part.tileBottom].some(y => y >= whole.box.y-4 && y <= whole.box.y+whole.box.height+4)) {
      const words = whole.source.normalize('NFKC').trim().split(/\s+/u);
      const subset = part.source.normalize('NFKC').trim().split(/\s+/u);
      let next = 0;
      for (const word of words) if (word === subset[next]) next++;
      if (subset.length >= 2 && next === subset.length) return true;
    }
  }
  if (part.kind !== whole.kind || !part.supplemental || whole.supplemental || part.tileTop !== whole.tileTop) return false;
  const compact = (s: string) => s.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '');
  const a = compact(part.source), b = compact(whole.source);
  if (!a || a === b || !b.includes(a)) return false;
  if (overlapFraction(part.box, whole.box) > .3) return true;
  if (whole.verified || !whole.searchArea) return false;
  const area = toPixels(whole.searchArea, width, whole.tileBottom - whole.tileTop);
  return overlapFraction(part.box, { ...area, y: area.y + whole.tileTop }) > .7;
}

export function mergeTileEvidence(regions: LocatedRegion[], width: number) {
  const proven = regions.map(r => {
    const box = r.corroborated ?? r.punctuated ?? r.sharedCrop;
    if (!box || r.verified) return r;
    const note = r.corroborated ? '초성 표기를 확인해 주세요.' : r.punctuated ? '원문의 부호 표기를 확인해 주세요.' : '';
    return { ...r, verified: true, box, edgeDistance: Math.min(box.y-r.tileTop, r.tileBottom-box.y-box.height),
      reason: [r.reason, note].filter(Boolean).join(' ') };
  });
  const unique: LocatedRegion[] = [];
  for (const r of proven) {
    const alternate = unique.find(p=>r.kind==='speech' && p.kind==='speech' && r.verified && p.verified &&
      r.tileTop !== p.tileTop && sameInkFootprint(p.box,r.box) && r.target.trim() && spelling(r.target)===spelling(p.target) &&
      oneVowelDifference(p.source,r.source));
    if (alternate) {
      const note = '같은 글자 위치에서 철자가 다르게 읽혔어요 ('+alternate.source+' / '+r.source+').';
      if (r.edgeDistance > alternate.edgeDistance) Object.assign(alternate,r);
      alternate.reason = [alternate.reason,note].filter(Boolean).join(' ');
      continue;
    }
    const previous = unique.find(p => ((r.corroborated || p.corroborated || r.punctuated || p.punctuated) && r.tileTop !== p.tileTop || r.sharedCrop || p.sharedCrop) &&
      r.verified && p.verified && r.kind === p.kind &&
      spelling(r.source) === spelling(p.source) && overlapFraction(p.box, r.box) >= .75);
    if (!previous) unique.push(r);
    else if (r.edgeDistance > previous.edgeDistance) Object.assign(previous, r);
  }
  const ghostsRemoved = unique.filter(r => {
    if (r.verified || !r.searchArea) return true;
    const word = spelling(r.source);
    const matches = unique.filter(p => p.verified && p.kind === r.kind && p.tileTop !== r.tileTop && spelling(p.source) === word &&
      p.box.y < r.tileBottom && p.box.y + p.box.height > r.tileTop);
    if (matches.length !== 1) return true;
    const winner = matches[0];
    // 다음 조각에 걸쳐 있는 문구를 좌우 겹침 칸에서 중복 읽었으나, 작은 모델 좌표가
    // 각 칸의 상대 위치로 흔들린 경우다. 실제 글자 중심이 두 칸의 같은 가로 범위에 있어야 한다.
    const containsInk = (p: LocatedRegion) => {
      if (!p.searchArea) return false;
      const area = toPixels(p.searchArea, width, p.tileBottom-p.tileTop);
      const cx = winner.box.x + winner.box.width/2, cy = winner.box.y + winner.box.height/2 - p.tileTop;
      return cx >= area.x && cx <= area.x + area.width && cy >= area.y-area.height*.7 && cy <= area.y+area.height*1.7;
    };
    if (!containsInk(r)) return true;
    if (r.possible && overlapFraction(r.possible, winner.box) >= .75) return false;
    if (![r.tileTop, r.tileBottom].some(y => winner.box.y < y && winner.box.y + winner.box.height > y)) return true;
    return !unique.some(p => p !== r && !p.verified && p.kind === r.kind && p.tileTop === r.tileTop && spelling(p.source) === word &&
      p.searchArea?.x !== r.searchArea?.x && Math.abs(p.box.y - r.box.y) <= Math.max(4, r.box.height*.4) && containsInk(p));
  });
  return ghostsRemoved.filter(part => !ghostsRemoved.some(whole => partialReading(part, whole, width)));
}

export async function translateWebtoon(input: TranslationInput, signal: AbortSignal, provider = translateTile): Promise<WebtoonResult> {
  const image = await decodeWebtoon(input.image);
  const regions: LocatedRegion[] = [];
  const cropReadings: ReadCrop[] = [];
  const proseEvidence: ProseEvidence[] = [];
  const effectSites: EffectSite[] = [];
  const sceneEffects: Pick<DetectedRegion, 'box' | 'source' | 'target'>[] = [];
  const effectEvidence: EffectCrop[] = [];
  const uncheckedTiles: NonNullable<WebtoonResult['uncheckedTiles']> = [];
  for await (const tile of image.tiles()) {
    const context = regions.slice(-12).map(({ source, target }) => ({
      source: source.slice(0, 320), target: target.slice(0, 320),
    }));
    const unlocated: UnlocatedReading[] = [];
    const detected = await provider(input, tile.image, context, signal, reading => unlocated.push(reading));
    const rowBytes = image.width * 3;
    const tilePixels = { width: image.width, height: tile.height,
      pixels: image.pixels.subarray(tile.top * rowBytes, (tile.top + tile.height) * rowBytes) };
    const proposals = detected.map(r => inkProposal(r, tilePixels));
    const candidates = sceneTextCandidates(tilePixels);
    const { confirmed, unmatched, fullLine, incomplete } = await confirmInk(tilePixels, proposals, signal, candidates, hasDetailReading);
    const globalBox = (box: WebtoonRegion['box']) => ({ ...box, y:box.y + tile.top });
    detected.forEach((r, index) => {
      if (r.kind === 'sfx') sceneEffects.push({ source:r.source, target:r.target, box:globalBox(proposals[index].coarse) });
    });
    for (const box of outlinedEffectCandidates(tilePixels)) {
      effectSites.push({ box:globalBox(box), tileTop:tile.top, tileBottom:tile.top+tile.height });
    }
    confirmed.forEach((box, i) => {
      if (box) effectEvidence.push({ box:globalBox(box), source:proposals[i].source });
    });
    let tileUnchecked = incomplete;
    const placed = detected.map((region, i) => ({ region, ink: confirmed[i], coarse: proposals[i].coarse, supplemental: false }));
    const initials = new Map<string, WebtoonRegion['box']>();
    const punctuation = new Map<string, WebtoonRegion['box']>();
    const effectDetails = new Map<WebtoonRegion['box'], string>();
    const details = await recoverSceneDetails(input, tile.image, tilePixels, unmatched, context, detected, signal,
      (source, box) => initials.set(spelling(source), box), (source, box) => effectDetails.set(box, source),
      (source, box) => punctuation.set(spelling(source), box), () => { tileUnchecked = true; });
    unmatched.forEach(c => effectEvidence.push({ ...c, box:globalBox(c.box) }));
    if (tileUnchecked || unlocated.length) uncheckedTiles.push({ top: tile.top, bottom: tile.top + tile.height,
      ...(unlocated.length ? { unlocated } : {}) });
    const shared = new Map<string, WebtoonRegion['box']>();
    for (const detail of details) {
      if (placed.some(p => p.ink && overlapFraction(p.ink, detail.ink) > .45)) continue;
      const matches = placed.filter((p, index) => !p.ink && (fullLine[index] === detail.ink ||
        sameDraft(p.region.source, detail.region.source, detail.region.kind)));
      if (matches.length === 1) {
        const prior = matches[0];
        const preserve = !detail.region.target && spelling(prior.region.source) === spelling(detail.region.source) &&
          hasPrintableMasks(prior.region.source, prior.region.target);
        prior.ink = detail.ink;
        prior.region = { ...detail.region, target: preserve ? prior.region.target : detail.region.target,
          reason: detail.region.reason || '확대 판독한 원문과 번역을 확인해 주세요.' };
      } else if (matches.length > 1) {
        const word = spelling(detail.region.source);
        // 같은 행의 겹친 아틀라스 두 칸에서 동일한 문구를 두 번 제안하더라도
        // 두 번 판독한 실제 글자 묶음이 한 곳이고 두 칸 모두 그곳을 포함할 때만 합친다.
        const cx = detail.ink.x + detail.ink.width/2, cy = detail.ink.y + detail.ink.height/2;
        const first = matches[0];
        if (unmatched.filter(c => spelling(c.source) === word).length === 1 &&
            details.filter(d => spelling(d.region.source) === word).length === 1 &&
            matches.some(p => p.region.searchArea?.x !== first.region.searchArea?.x) &&
            matches.every(p => {
              if (p.region.kind !== first.region.kind || spelling(p.region.source) !== word || !p.region.searchArea) return false;
              const area = toPixels(p.region.searchArea, tilePixels.width, tilePixels.height);
              return cx >= area.x && cx <= area.x+area.width && cy >= area.y && cy <= area.y+area.height &&
                Math.abs(p.coarse.y-first.coarse.y) <= Math.max(4, first.coarse.height*.4);
            })) shared.set(word, detail.ink);
      } else {
        // 동일 위치의 본문 중 한 행만 확대한 후보는 제외한다.
        const part = detail.region.source.replace(/\s/gu, '');
        const partial = placed.some(p => p.region.source.replace(/\s/gu, '').includes(part) &&
          overlapFraction(p.ink ?? p.coarse, detail.ink) > .3);
        if (!partial) placed.push({ ...detail, coarse: detail.ink, supplemental: true });
      }
    }
    locateKeyboardReadings(placed, unmatched);
    for (const crop of unmatched) if (crop.detailSource) {
      cropReadings.push({ ...crop, box: { ...crop.box, y: crop.box.y + tile.top } });
    }
    await translateChat(input, placed, tilePixels.width, signal);
    // 이전 조각에서 이미 읽은 영역만 대조해 같은 컷 안의 반복 대사는 보존한다.
    const overlap = regions.filter(region => region.box.y + region.box.height > tile.top);
    for (const { region, ink, coarse, supplemental } of placed) {
      const box = ink ?? coarse;
      const word = spelling(region.source);
      const reads = unmatched.filter(c => spelling(c.source) === word);
      const global = (b?: WebtoonRegion['box']) => b && { ...b, y: b.y + tile.top };
      const located = { ...region, verified: !!ink, supplemental, tileTop: tile.top, tileBottom: tile.top + tile.height,
        corroborated: global(initials.get(word)), punctuated: global(punctuation.get(word)), sharedCrop: global(shared.get(word)),
        possible: global(reads.length === 1 ? reads[0].box : undefined),
        effectReadings: region.kind === 'sfx' && !ink ? unmatched.map(c => ({
          source: c.source, detail: effectDetails.get(c.box), box: { ...c.box, y: c.box.y + tile.top },
        })) : undefined,
        edgeDistance: Math.min(box.y, tile.height - box.y - box.height),
        box: { ...box, y: tile.top + box.y } };
      if (ink && region.kind === 'speech' && region.target) proseEvidence.push({
        source:region.source, target:region.target, box:located.box, tileTop:tile.top,
      });
      const match = overlap.findIndex(candidate => sameLettering(candidate, located));
      if (match === -1) {
        regions.push(located);
      } else {
        const [previous] = overlap.splice(match, 1);
        const sameSource = previous.kind === located.kind && spelling(previous.source) === spelling(located.source);
        const maskedTarget = sameSource && [previous.target, located.target].find(t => hasPrintableMasks(located.source, t));
        if ((!previous.verified && located.verified) ||
            (previous.verified === located.verified && located.edgeDistance > previous.edgeDistance)) {
          Object.assign(previous, located);
        }
        if (!previous.target && maskedTarget) previous.target = maskedTarget;
      }
    }
  }
  // 후속 장면의 문맥은 최초 판독을 따라간다. 전체 조각을 모은 뒤 겹침 구간의 추가 증거를 대조한다.
  const linked = await recoverOutlinedEffects(image, mergeTileEvidence(regions, image.width), input, signal,
    (box,source,outlinedTarget) => effectEvidence.push({box,source,outlinedTarget}));
  const disputedEffectBoxes: WebtoonRegion['box'][] = [];
  const complete = await discoverOutlinedEffects(image, linked, effectSites, effectEvidence, input, signal, site => {
    if (!uncheckedTiles.some(tile => tile.top === site.tileTop)) {
      uncheckedTiles.push({ top:site.tileTop, bottom:site.tileBottom });
    }
  }, sceneEffects, box => disputedEffectBoxes.push(box));
  const heldTranslations = await checkMaskedSpeech(image,complete,cropReadings,input,signal);
  const verified = complete.filter(r => r.verified);
  for (const [i, first] of verified.entries()) for (const second of verified.slice(i + 1)) {
    if (overlapFraction(first.box, second.box) >= .55) first.verified = second.verified = false;
  }
  const distinct = complete.filter(r => verified.filter(whole => clippedEffect(r, whole)).length !== 1);
  const meaningHolds = await checkProseMeaning(distinct,proseEvidence,input,signal);
  const output = distinct.map((region): WebtoonRegion => {
    if (region.kind === 'sfx' && !printableEffect(region.target)) {
      region.verified = false;
      region.reason = [region.reason, '제자리에 인쇄할 효과음 번역을 확인하세요.'].filter(Boolean).join(' ');
    }
    const reason = region.verified ? region.reason : [region.reason, '원문을 덮는 식자 위치를 확인하세요.'].filter(Boolean).join(' ');
    return { id: '', kind: region.kind, source: region.source,
      target: region.kind === 'sfx' ? effectLettering(region.source,region.target) : region.target,
      box: region.box, reason, ...((heldTranslations.has(region) || meaningHolds.has(region)) && { translationHeld:true }),
      ...(!region.verified && { needsPlacement: true }) };
  });
  for (const crop of unresolvedCrops(cropReadings, distinct)) {
    output.push({ id: '', kind: 'label', box: crop.box, source: crop.source, target: '', needsPlacement: true, candidateOnly: true,
      reason: '글씨를 확정하지 못했어요. 확대 원문과 번역을 확인해 주세요.' });
  }
  output.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  output.forEach((r, i) => { r.id = 'r' + (i + 1); });
  return { width: image.width, height: image.height, regions: output, ...(uncheckedTiles.length ? { uncheckedTiles } : {}),
    ...(disputedEffectBoxes.length ? { disputedEffectBoxes } : {}) };
}
