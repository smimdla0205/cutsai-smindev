"use client";

import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import Link from "next/link";
import { ImagePlus, Upload } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { openImageFile, type OpenImage } from "@/lib/open-image";
import type { WebtoonResult } from "@/lib/webtoon";
export type { OpenImage } from "@/lib/open-image";

type ViewerProps = {
  image: OpenImage;
  alt?: string;
  controls: ReactNode;
  actions?: ReactNode;
  opening: boolean;
  busy?: boolean;
  translating: boolean;
  errorMessage: string;
  hasResult: boolean;
  previousVersion?: boolean;
  uncheckedTiles?: WebtoonResult["uncheckedTiles"];
  onTranslate: () => void;
  onCancel: () => void;
  children?: ReactNode;
};

// 이미지 한 장의 번역 단추와 안내, 원본(번역 결과가 있으면 children 의 검수 화면)을 보여 준다.
export function ImageViewer({ image, alt = "선택한 웹툰 원본", controls, actions, opening, busy, translating, errorMessage, hasResult, previousVersion, uncheckedTiles, onTranslate, onCancel, children }: ViewerProps) {
  return <>
    <div className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-y bg-card px-3 py-1 workspace-small:px-2", !hasResult && "sticky top-0 z-10")}>
      {controls}
      <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1.5">
        {actions}
        {translating && <Button variant="outline" onClick={onCancel}>취소</Button>}
        <Button disabled={translating || opening || busy} onClick={onTranslate}>
          {translating ? "번역 중…" : previousVersion ? "최신 기준으로 다시 번역" : hasResult || errorMessage ? "다시 번역" : "번역 시작"}
        </Button>
      </div>
    </div>
    {errorMessage && <p role="alert" className="mb-3 wrap-anywhere text-sm text-destructive">{errorMessage}</p>}
    {previousVersion && <p role="status" className="my-2 text-sm text-muted-foreground">이전 검수 기준으로 저장한 번역이에요. 갱신하면 수정한 문구도 함께 대조해요.</p>}
    {!!uncheckedTiles?.length && <p role="status" className="my-2 wrap-anywhere text-sm text-muted-foreground">
      글씨를 다시 확인하지 못한 구간이 있어요. 원본 기준 {uncheckedTiles.map(tile => tile.top + "–" + tile.bottom + "px").join(", ")}
    </p>}
    {uncheckedTiles?.filter(tile => tile.unlocated?.length).map(tile => <details key={tile.top} className="my-2 text-sm">
      <summary className="cursor-pointer">위치를 확인할 문구 · {tile.top}–{tile.bottom}px</summary>
      <ul className="ml-4 list-disc wrap-anywhere">
        {tile.unlocated?.map((line, i) => <li key={i}>{line.source}{line.target && ' → ' + line.target}</li>)}
      </ul>
    </details>)}
    {translating && hasResult && <p role="status" className="mb-3 text-sm text-muted-foreground">새 번역을 기다리는 중이에요.</p>}
    {children ?? <section aria-label="원본" className="min-w-0 bg-card">
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b bg-muted px-3 py-2 text-xs text-muted-foreground">
        <div className="flex items-baseline gap-2">
          <h2 className="font-semibold text-foreground">원본</h2>
          <span className="tabular-nums">{image.width} × {image.height} px</span>
        </div>
        <div role="status" className="flex flex-wrap items-center gap-x-2">
          <span>{opening ? "저장한 작업 확인 중…" : translating ? "번역 중…" : "번역 대기"}</span>
          {!opening && !translating && <span className="border-l pl-2">번역할 때 OpenAI로 전송</span>}
        </div>
      </header>
      <img src={image.url} width={image.width} height={image.height} alt={alt} className="block h-auto w-full" />
    </section>}
  </>;
}

type Props = {
  image: OpenImage | null;
  onImage: (image: OpenImage | null) => void;
  onSample: () => void;
  opening: boolean;
  translating: boolean;
  errorMessage: string;
  hasResult: boolean;
  previousVersion?: boolean;
  uncheckedTiles?: WebtoonResult["uncheckedTiles"];
  onTranslate: () => void;
  onCancel: () => void;
  languageControls: ReactNode;
  children?: ReactNode;
};

export function ImageUpload({ image, onImage, onSample, opening, translating, errorMessage, hasResult, previousVersion, uncheckedTiles, onTranslate, onCancel, languageControls, children }: Props) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const dragDepth = useRef(0);
  const [over, setOver] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");

  function cancelPending() {
    request.current += 1;
  }

  useEffect(() => () => cancelPending(), []);

  async function openFiles(files: FileList) {
    if (files.length === 0) return;
    cancelPending();
    const sequence = request.current;
    setError("");
    if (files.length !== 1) {
      setReading(false);
      setError("이미지 한 장만 선택해 주세요.");
      return;
    }

    setReading(true);
    try {
      const image = await openImageFile(files[0]);
      if (sequence === request.current) onImage(image);
      else URL.revokeObjectURL(image.url);
    } catch (failure) {
      if (sequence === request.current && failure instanceof Error) setError(failure.message);
    } finally {
      if (sequence === request.current) setReading(false);
    }
  }

  function dragEnter(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepth.current += 1;
    setOver(true);
  }

  function drop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setOver(false);
    void openFiles(event.dataTransfer.files);
  }

  function leaveViewer(next: () => void) {
    cancelPending();
    setReading(false);
    setError("");
    next();
  }

  return (
    <section
      aria-label="웹툰 업로드"
      className={image
        ? "data-[over=true]:outline-2 data-[over=true]:outline-offset-4 data-[over=true]:outline-dashed data-[over=true]:outline-ring"
        : "rounded-lg border bg-card p-[clamp(14px,2.6vw,38px)]"}
      data-over={over}
      onDragEnter={dragEnter}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setOver(false);
      }}
      onDrop={drop}
    >
      <label htmlFor={inputId} className="sr-only">웹툰 이미지 파일</label>
      <input
        id={inputId} ref={input} type="file" hidden
        accept="image/png,image/jpeg,.png,.jpg,.jpeg"
        onChange={(event) => {
          if (event.currentTarget.files) void openFiles(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />
      {image ? (
        <ImageViewer image={image} controls={languageControls} opening={opening} busy={reading} translating={translating}
          errorMessage={errorMessage} hasResult={hasResult} previousVersion={previousVersion} uncheckedTiles={uncheckedTiles}
          onTranslate={onTranslate} onCancel={onCancel} actions={<>
            <Button variant="ghost" onClick={() => leaveViewer(() => onImage(null))}>닫기</Button>
            <Button variant="outline" onClick={() => input.current?.click()}>이미지 바꾸기</Button>
          </>}>{children}</ImageViewer>
      ) : (
        <div data-over={over} className="grid min-h-[clamp(280px,46vh,450px)] place-content-center justify-items-center rounded-lg border-2 border-dashed border-drop-border bg-drop-surface p-6 text-center transition-[border-color,background] duration-[120ms] ease-[ease] data-[over=true]:border-ring data-[over=true]:bg-accent motion-reduce:transition-none">
          <span className="mb-4 grid size-16 place-items-center rounded-2xl bg-accent text-accent-foreground"><ImagePlus aria-hidden="true" size={30} /></span>
          <h2 className="text-[clamp(19px,2vw,27px)] font-[720] tracking-[-.05em]">웹툰 이미지를 끌어놓으세요</h2>
          <p className="mt-2 text-sm text-muted-foreground">PNG · JPEG 한 장</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button onClick={() => input.current?.click()}><Upload data-icon="inline-start" />파일 선택</Button>
            <Link href="/episodes" className={buttonVariants({ variant: "outline" })}>회차 열기</Link>
            <Button variant="outline" onClick={() => leaveViewer(onSample)}>샘플</Button>
          </div>
        </div>
      )}
      {reading && <p role="status" className="mt-3 text-sm text-muted-foreground">이미지를 여는 중…</p>}
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    </section>
  );
}
