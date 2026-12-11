export const studioToolbar =
  "sticky top-0 z-2 flex min-h-12 items-center justify-between gap-1.5 rounded-t-lg border bg-card px-[clamp(6px,1.1vw,16px)] py-1";

export const studioLayout =
  "grid grid-cols-1 items-start gap-3 data-[docked=true]:grid-cols-[minmax(0,1fr)_clamp(250px,22vw,320px)]";

// 마지막 컷 아래까지 스크롤해도 검수 제목과 하단 여백을 유지한다.
export const reviewDock =
  "sticky top-[54px] my-1.5 max-h-[calc(100dvh_-_60px_-_2rem)]";

export const stripFrame = "relative min-w-0 self-start overflow-hidden bg-card outline-1 -outline-offset-1 outline-border";

export const stripRegion = [
  "absolute m-0 min-h-0 min-w-0 cursor-pointer rounded-[2px] border-2 border-transparent bg-transparent p-0",
  "transition-[border-color,box-shadow] duration-100 ease-[ease] motion-reduce:transition-none",
  "hover:border-(--webtoon) not-aria-pressed:hover:border-dashed not-aria-pressed:hover:shadow-[0_0_0_1px_#153524]",
  "aria-pressed:border-(--webtoon) aria-pressed:shadow-[inset_0_0_0_1px_#153524,0_0_0_1px_#153524]",
  "aria-pressed:after:absolute aria-pressed:after:-right-1 aria-pressed:after:-bottom-1 aria-pressed:after:size-[5px]",
  "aria-pressed:after:border aria-pressed:after:border-[#153524] aria-pressed:after:bg-(--webtoon)",
  "focus-visible:border-(--webtoon) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white focus-visible:shadow-[0_0_0_5px_#141414]!",
].join(" ");
