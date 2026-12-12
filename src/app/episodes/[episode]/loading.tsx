import { ImageSkeleton } from '@/components/review-image';

export default function LoadingEpisode() {
  return <div className="mx-auto w-full max-w-[1440px] pt-5 sm:pt-7">
    <div aria-hidden="true" className="mb-5 space-y-4 motion-safe:animate-pulse">
      <div className="h-9 w-24 rounded bg-muted" />
      <div className="h-10 w-64 rounded bg-border/60" />
      <div className="h-40 rounded-lg border bg-card" />
    </div>
    <ImageSkeleton width={960} height={1200} label="회차를 불러오는 중…" className="mx-auto max-w-[960px] rounded-lg border" />
  </div>;
}
