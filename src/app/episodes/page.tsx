import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { LoadingImage } from '@/components/review-image';
import { WorkspaceHeading } from '@/components/workspace-shell';
import { reviewEpisodes, sampleEpisode } from '@/lib/episode';

export const metadata: Metadata = { title: '회차별 검수 · 컷사이' };

export default function ReviewEpisodesPage() {
  return <>
    <WorkspaceHeading title="회차별 검수" />
    <section aria-labelledby="work-title" className="rounded-xl border bg-card px-[clamp(14px,2.5vw,36px)] pt-[clamp(16px,2.5vw,32px)] pb-[clamp(18px,3vw,40px)]">
      <header className="mb-5 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b pb-4">
        <h2 id="work-title" className="text-[clamp(20px,1.8vw,28px)] leading-tight font-bold tracking-[-.055em]">{sampleEpisode.title}</h2>
        <span className="text-sm text-muted-foreground">{reviewEpisodes.length}개 회차</span>
      </header>
      <ul className="grid grid-cols-2 gap-x-[clamp(12px,2vw,26px)] gap-y-6 min-[960px]:grid-cols-4">
        {reviewEpisodes.map((episode, index) => <li key={episode.number}>
          <Link href={`/episodes/${episode.number}`}
            className="group flex h-full flex-col rounded-md hover:text-primary focus-visible:text-primary">
            <LoadingImage src={`/episode-previews/${episode.number}.webp`} alt="" width={600} height={410}
              loading={index < 4 ? 'eager' : 'lazy'} fetchPriority={index === 0 ? 'high' : 'auto'} retry={false}
              className="block h-auto w-full rounded-md border bg-muted group-hover:border-primary group-focus-visible:border-primary" />
            <div className="flex flex-1 items-center justify-between gap-1 pt-2.5">
              <div>
                <h3 className="text-lg leading-snug font-bold tracking-[-.04em]">{episode.number}화</h3>
                <p className="mt-0.5 text-sm text-muted-foreground">원고 {episode.parts.length}구간</p>
              </div>
              <ChevronRight aria-hidden="true" className="size-[18px] shrink-0 text-muted-foreground group-hover:text-primary" />
            </div>
          </Link>
        </li>)}
      </ul>
    </section>
  </>;
}
