"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Check, Flag, PanelRightClose, PanelRightOpen, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ImageSkeleton } from "@/components/review-image";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { languages, type Locale } from "@/lib/episode";
import { reviewDock, stripFrame, stripRegion, studioLayout, studioToolbar } from "@/lib/studio-styles";
import { paintPart, prepareLettering, type LetteredBook, type PaintedPart } from "@/lib/uploaded-lettering";
import type { WebtoonRegion, WebtoonResult } from "@/lib/webtoon";
import type { OpenImage } from "./image-upload";

const media = "(max-width: 760px)";
const mobile = () => window.matchMedia(media).matches;
function subscribeScreen(change: () => void) {
  const query = window.matchMedia(media);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

type Side = "source" | "target";
type ReaderView = "compare" | Side;
const readerViews = [
  { value: "compare", label: "나란히" },
  { value: "source", label: "원본" },
  { value: "target", label: "번역본" },
] as const;
type Props = {
  image: OpenImage;
  result: WebtoonResult;
  locale: Locale;
  onSave: (region: WebtoonRegion, asTerm: boolean) => boolean;
  notify: (message: string) => void;
};
type Box = WebtoonRegion["box"];
type Draft = Partial<Pick<WebtoonRegion, "source" | "target" | "vertical">> & {
  coordinates?: Partial<Record<keyof Box, string>>;
  placementConfirmed?: boolean;
};
const kindName = { speech: "대사", narration: "내레이션", sfx: "효과음", sign: "표지판", label: "화면 글자" };
const coordinateLabels: Record<keyof Box, string> = { x: "왼쪽 (px)", y: "위 (px)", width: "너비 (px)", height: "높이 (px)" };

function readBox(region: WebtoonRegion, coordinates: Draft["coordinates"]): Box {
  const box = { ...region.box };
  for (const key of Object.keys(box) as (keyof Box)[]) {
    const value = coordinates?.[key];
    if (value !== undefined) box[key] = value.trim() === "" ? NaN : Number(value);
  }
  return box;
}

function CanvasPart({ book, part, side, index }: { book: LetteredBook; part: PaintedPart; side: Side; index: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let nearby = typeof IntersectionObserver === "undefined";
    let drawnWidth = 0;
    function release() {
      if (!drawnWidth || !canvas) return;
      canvas.width = 1;
      canvas.height = 1;
      drawnWidth = 0;
    }
    function render() {
      if (!canvas) return;
      const cssWidth = canvas.getBoundingClientRect().width;
      if (!nearby || !cssWidth) {
        release();
        return;
      }
      const width = Math.min(book.width, Math.ceil(cssWidth * window.devicePixelRatio));
      if (width !== drawnWidth) {
        paintPart(canvas, book, part, side === "source", width);
        drawnWidth = width;
      }
    }
    const visibility = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
      nearby = entry.isIntersecting;
      render();
    }, { rootMargin: "850px 0px" });
    const resize = new ResizeObserver(render);
    visibility?.observe(canvas);
    resize.observe(canvas);
    render();
    return () => {
      visibility?.disconnect();
      resize.disconnect();
      release();
    };
  }, [book, part, side]);
  return <canvas ref={ref} width={1} height={1} role="img" className="absolute inset-0 block size-full"
    aria-label={(side === "source" ? "원본" : "번역본") + " " + (index + 1) + "구간"} />;
}

export function UploadedStudio({ image, result, locale, onSave, notify }: Props) {
  const [book, setBook] = useState<LetteredBook | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const [preferredView, setPreferredView] = useState<ReaderView>("compare");
  const [selectedId, setSelectedId] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { original: WebtoonRegion; values: Draft }>>({});
  const [invalidBox, setInvalidBox] = useState("");
  const narrow = useSyncExternalStore(subscribeScreen, mobile, () => false);
  const view = narrow && preferredView === "compare" ? "target" : preferredView;
  const toggle = useRef<HTMLButtonElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const targetInput = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  useEffect(() => {
    let active = true;
    setError("");
    prepareLettering(image, result, locale).then(next => {
      if (active) setBook(next);
    }).catch(() => { if (active) setError("식자 이미지를 열 수 없어요. 원본을 다시 확인하세요."); });
    return () => { active = false; };
  }, [image, result, locale, attempt]);

  const regions = result.regions;
  const indexes = new Map(regions.map((region, i) => [region.id, i + 1]));
  const selected = regions.find(region => region.id === selectedId) ?? regions[0];
  const entry = selected ? drafts[selected.id] : undefined;
  const edits = entry?.original === selected ? entry?.values : undefined;
  const draft = selected ? { ...selected, ...edits } : undefined;
  const pending = regions.filter(region => !region.ignored && (book?.unplaced.has(region.id)
    || (!region.reviewed && (region.reason || book?.hints.has(region.id)))));
  const selectedUnplaced = selected && book?.unplaced.has(selected.id);
  const reviewHint = selected && [
    !selected.reviewed && selected.reason,
    (selectedUnplaced || !selected.reviewed) && book?.hints.get(selected.id),
  ].filter(Boolean).join(" ");

  function keepReadingPosition(change: () => void) {
    const line = (toolbar.current?.getBoundingClientRect().bottom ?? 0) + 2;
    const rows = strip.current?.querySelectorAll<HTMLElement>("[data-image-row]");
    const anchor = rows && Array.from(rows).find(row => row.getBoundingClientRect().bottom > line);
    const before = anchor?.getBoundingClientRect();
    const fraction = before && before.top <= line ? (line - before.top) / before.height : null;
    flushSync(change);
    if (anchor && fraction !== null) {
      const after = anchor.getBoundingClientRect();
      window.scrollBy(0, after.top + fraction * after.height - line);
    }
  }

  function showReview(next: boolean, regionId?: string) {
    if (next && !open && document.activeElement instanceof HTMLElement) origin.current = document.activeElement;
    keepReadingPosition(() => {
      setOpen(next);
      if (regionId) setSelectedId(regionId);
    });
    if (next && !narrow && regionId) targetInput.current?.focus({ preventScroll: true });
    if (!next && !narrow) toggle.current?.focus({ preventScroll: true });
  }

  function jump(regionId: string) {
    showReview(true, regionId);
    const shownSide = view === "source" ? "source" : "target";
    strip.current?.querySelector<HTMLElement>('[data-side="' + shownSide + '"] [data-region="' + CSS.escape(regionId) + '"]')
      ?.scrollIntoView({ block: "center" });
  }
  function patch(change: Draft) {
    if (!selected) return;
    setInvalidBox("");
    setDrafts(previous => {
      const entry = previous[selected.id];
      const values = entry?.original === selected ? entry.values : {};
      return { ...previous, [selected.id]: { original: selected, values: { ...values, ...change } } };
    });
  }
  function save(asTerm: boolean) {
    if (!draft || !selected) return;
    const source = draft.source.trim(), target = draft.target.trim();
    if (!source || !target) {
      notify(!source ? "원문을 입력하세요." : "번역문을 입력하세요.");
      document.getElementById(id + (!source ? "-source" : "-target"))?.focus();
      return;
    }
    const box = readBox(selected, draft.coordinates);
    const limits = { x: result.width - 1, y: result.height - 1, width: result.width - box.x, height: result.height - box.y };
    const invalid = (Object.keys(box) as (keyof Box)[]).find(key => !Number.isInteger(box[key])
      || box[key] < (key === "x" || key === "y" ? 0 : 1) || box[key] > limits[key]);
    if (invalid) {
      setInvalidBox(selected.id);
      const field = document.getElementById(id + "-box-" + invalid) as HTMLInputElement | null;
      const details = field?.closest("details");
      if (details) details.open = true;
      field?.focus();
      return;
    }
    const positioned = (Object.keys(box) as (keyof Box)[]).some(key => box[key] !== selected.box[key]);
    const chosePosition = positioned || draft.placementConfirmed === true;
    const manualPlacement = Boolean(chosePosition || (selected.manualPlacement ?? selected.reviewed));
    if (!onSave({ ...selected, source, target, box, vertical: draft.vertical, reviewed: true, ignored: false, candidateOnly: false,
      userPlaced: chosePosition || (selected.userPlaced ?? Boolean(selected.userEdited && selected.manualPlacement)),
      reviewedPaper: positioned ? undefined : selected.reviewedPaper,
      reviewedSurfaces: positioned ? undefined : selected.reviewedSurfaces,
      reviewedStrokes: positioned ? undefined : selected.reviewedStrokes, manualPlacement }, asTerm)) return;
    setDrafts(previous => {
      const next = { ...previous };
      delete next[draft.id];
      return next;
    });
    if (narrow) setOpen(false);
  }

  const editor = selected && draft && <div className="flex flex-col gap-4">
    {pending.length > 0 && <ul aria-label="확인할 영역" className="divide-y divide-border">
      {pending.map(region => <li key={region.id}>
        <Button variant="ghost" className="grid h-auto min-h-10 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-2 px-0 py-2 text-left whitespace-normal"
          onClick={() => jump(region.id)} aria-current={selected.id === region.id || undefined}>
          <span className="text-xs text-muted-foreground">{indexes.get(region.id)}번</span>
          <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">{region.source}</span>
          <span className="text-xs text-muted-foreground">{kindName[region.kind]}</span>
        </Button>
      </li>)}
    </ul>}
    <section aria-labelledby={id + "-region-heading"} className="flex flex-col gap-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={id + "-region-heading"} className="font-semibold">{indexes.get(selected.id)}번 · {kindName[selected.kind]}</h3>
        {selected.reviewed && !selectedUnplaced && <Badge variant="secondary"><Check data-icon="inline-start" />검수 완료</Badge>}
      </div>
      {selected.ignored ? <p className="text-sm text-muted-foreground">검수 목록에서 제외한 후보예요.</p>
        : reviewHint && <p className="text-sm leading-relaxed wrap-anywhere text-muted-foreground">{reviewHint}</p>}
      {selected.candidateOnly && <Button variant="outline" onClick={() => onSave({ ...selected, ignored: !selected.ignored }, false)}>
        {selected.ignored ? "검수에 다시 넣기" : "번역 대상에서 제외"}</Button>}
      <FieldGroup>
        <Field><FieldLabel htmlFor={id + "-source"}>원문</FieldLabel>
          <Textarea id={id + "-source"} value={draft.source} onChange={e => patch({ source: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor={id + "-target"}>번역문</FieldLabel>
          <Textarea ref={targetInput} id={id + "-target"} lang={locale} value={draft.target} onChange={e => patch({ target: e.target.value })} /></Field>
        {locale === "ja" && selected.kind === "speech" && <Field orientation="horizontal">
          <FieldLabel htmlFor={id + "-vertical"}>세로쓰기</FieldLabel>
          <Switch id={id + "-vertical"} checked={draft.vertical ?? draft.box.height > draft.box.width * 1.15}
            onCheckedChange={value => patch({ vertical: value })} />
        </Field>}
      </FieldGroup>
      <details key={selected.id} className="border-y py-2">
        <summary className="cursor-pointer text-sm font-semibold">글자 영역 조정</summary>
        <p className="mt-2 text-xs text-muted-foreground">원본 {result.width} × {result.height}px의 왼쪽 위가 기준입니다.</p>
        {selected.needsPlacement && <Button className="mt-2" variant="outline" size="sm" onClick={() => {
          patch({ placementConfirmed: true });
          notify("수정 저장을 누르면 이 위치를 사용해요.");
        }}>이 위치로 확정</Button>}
        <div className="mt-2 grid grid-cols-2 gap-2">
          {(Object.keys(coordinateLabels) as (keyof Box)[]).map(key => <Field key={key}>
            <FieldLabel htmlFor={id + "-box-" + key}>{coordinateLabels[key]}</FieldLabel>
            <Input id={id + "-box-" + key} type="number" step={1} min={key === "x" || key === "y" ? 0 : 1}
              value={draft.coordinates?.[key] ?? selected.box[key]}
              onChange={event => patch({ coordinates: { ...draft.coordinates, [key]: event.currentTarget.value } })} />
          </Field>)}
        </div>
        {invalidBox === selected.id && <p role="alert" className="mt-2 text-sm text-destructive">영역이 원본 안에 들어가도록 정수 좌표와 크기를 입력하세요.</p>}
      </details>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => save(false)}>수정 저장</Button>
        <Button variant="outline" onClick={() => save(true)}>용어로 저장</Button>
      </div>
    </section>
  </div>;

  return <div className="min-w-0">
    <div ref={toolbar} className={studioToolbar}>
      <div className="flex items-center gap-3">
        <div className="flex gap-1" role="group" aria-label="표시할 이미지">
          {readerViews.filter(item => !narrow || item.value !== "compare").map(({ value, label }) =>
            <Button key={value} size="sm" variant={view === value ? "secondary" : "ghost"} aria-pressed={view === value}
              onClick={() => keepReadingPosition(() => setPreferredView(value))}>{label}</Button>)}
        </div>
        <span className="hidden text-xs text-muted-foreground lg:inline">{image.width} × {image.height} px</span>
      </div>
      <div className="flex items-center gap-1.5">
        <Button variant="ghost" size="sm" disabled={!pending.length} onClick={() => {
          const index = open ? pending.findIndex(item => item.id === selected?.id) : -1;
          jump(pending[(index + 1) % pending.length].id);
        }}><Flag data-icon="inline-start" />{!book ? "식자 확인 중" : !pending.length && result.uncheckedTiles?.length ? "미확인 구간 있음" : "확인 필요 " + pending.length + "건"}</Button>
        <Button ref={toggle} variant="outline" size="sm" aria-label={open ? "검수 접기" : "검수 열기"} aria-expanded={open}
          aria-controls={open ? id + "-review" : undefined} disabled={!regions.length} onClick={() => showReview(!open)}>
          {open ? <PanelRightClose data-icon="inline-start" /> : <PanelRightOpen data-icon="inline-start" />}
          <span className="max-[375px]:sr-only">{open ? "검수 접기" : "검수 열기"}</span>
        </Button>
      </div>
    </div>
    <div className={studioLayout} data-docked={open && !narrow}>
      <section aria-label="원본과 번역본 비교" className="min-w-0 border border-t-0 bg-card">
        {view === "compare" && <div className="grid grid-cols-2 divide-x divide-border border-b bg-muted/40" aria-hidden>
          <div className="flex items-center justify-between px-4 py-2 font-medium">원본 <small className="text-muted-foreground">한국어</small></div>
          <div className="flex items-center justify-between px-4 py-2 font-medium">번역본 <small className="text-muted-foreground">{languages[locale]}</small></div>
        </div>}
        {!regions.length && !result.uncheckedTiles?.length && <p role="status" className="p-3 text-sm text-muted-foreground">번역할 문구를 찾지 못했어요.</p>}
        {error || !book ?
          <div className={view === "compare" ? "grid grid-cols-2 gap-2" : "mx-auto max-w-[960px]"}>
            {error ? <div className="bg-muted" style={{ aspectRatio: `${image.width} / ${image.height}` }}>
              <div className="sticky top-12 space-y-3 p-4">
                <p role="alert" className="text-sm">{error}</p>
                <Button variant="outline" onClick={() => setAttempt(previous => previous + 1)}>식자 다시 준비</Button>
              </div>
            </div> : <ImageSkeleton width={image.width} height={image.height} label="식자 이미지를 준비하는 중…" />}
            {view === "compare" && (error
              ? <div aria-hidden="true" className="bg-muted" style={{ aspectRatio: `${image.width} / ${image.height}` }} />
              : <ImageSkeleton width={image.width} height={image.height} label="번역본을 준비하는 중…" />)}
          </div> :
          <div ref={strip} className="bg-muted">
            {book.rows.map(({ art: part }, index) => <div key={part.top} data-image-row
              className={view === "compare" ? "grid scroll-mt-2 grid-cols-2 gap-2" : "mx-auto grid w-full max-w-[960px] scroll-mt-2 grid-cols-1"}>
              {(["source", "target"] as const).map(which => <div className={stripFrame} data-side={which} key={which}
                hidden={view !== "compare" && view !== which}>
                <div className="relative scroll-mt-12"
                  style={{ aspectRatio: book.width + "/" + part.height }}>
                  <CanvasPart book={book} part={part} index={index} side={which} />
                  {part.marks.map(({ region, box: layout, ink }) => {
                    const box = which === "source" ? ink : layout;
                    const top = Math.max(0, box.y - part.top);
                    return <button className={stripRegion} type="button" key={region.id} data-region={region.id}
                      aria-label={indexes.get(region.id) + "번 " + (which === "source" ? "원본 · " + region.source : "번역본 · " + region.target)}
                      aria-pressed={open && selected?.id === region.id} onClick={() => showReview(true, region.id)}
                      style={{
                        left: box.x / book.width * 100 + "%", top: top / part.height * 100 + "%", width: box.width / book.width * 100 + "%",
                        height: (Math.min(part.height, box.y + box.height - part.top) - top) / part.height * 100 + "%"
                      }} />;
                  })}
                </div>
              </div>)}
            </div>)}
          </div>}
      </section>
      {narrow ? <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent id={id + "-review"} data-review-panel side="bottom" showCloseButton={false} className="max-h-[85dvh]"
          finalFocus={() => origin.current?.isConnected ? origin.current : toggle.current}>
          <SheetHeader className="shrink-0 flex-row items-center justify-between border-b">
            <SheetTitle>번역 검수</SheetTitle><SheetDescription className="sr-only">선택한 문구를 수정합니다.</SheetDescription>
            <SheetClose render={<Button variant="ghost" size="icon-sm" aria-label="검수 닫기" />}><X /></SheetClose>
          </SheetHeader>
          <div className="min-h-0 overflow-y-auto px-4 pb-6">{editor}</div>
        </SheetContent>
      </Sheet> : open && <Card id={id + "-review"} role="complementary" aria-label="번역 검수" data-review-panel className={reviewDock}
        onKeyDown={e => { if (e.key === "Escape") showReview(false); }}>
        <CardHeader className="flex shrink-0 flex-row items-center justify-between border-b">
          <CardTitle><h2>번역 검수</h2></CardTitle>
          <Button variant="ghost" size="icon-sm" aria-label="검수 닫기" onClick={() => showReview(false)}><X /></Button>
        </CardHeader>
        <CardContent className="min-h-0 overflow-y-auto">{editor}</CardContent>
      </Card>}
    </div>
  </div>;
}
