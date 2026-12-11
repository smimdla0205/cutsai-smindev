'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useWorkspace } from '@/components/workspace-provider';
import { languages, sampleEpisode, type Locale, type Region } from '@/lib/episode';
import { countries } from '@/lib/prompt-layers';
import { cn } from '@/lib/utils';

const menu = [
  { href: '/', label: '번역 작업실' },
  { href: '/terms', label: '용어·인물 검수' },
  { href: '/prompts', label: '프롬프트 검수' },
  { href: '/episodes', label: '회차별 검수' },
];
const container = 'mx-auto w-full max-w-[1580px] px-[clamp(16px,3.5vw,60px)]';

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { search, sample, upload } = useWorkspace();
  const reading = path === '/' && (sample || !!upload.image);
  const separateReview = !path.startsWith('/episodes') && (sample || !!upload.image);
  const suffix = search ? '?' + search : '';

  return <>
    <a href="#main" className="sr-only focus:not-sr-only" onClick={event => {
      event.preventDefault();
      document.getElementById('main')?.focus();
    }}>본문으로 이동</a>
    <header className="border-b bg-card">
      <div className={container + ' flex min-h-[68px] items-stretch gap-[clamp(26px,5vw,80px)] workspace-narrow:block'}>
        <Link href={'/' + suffix} aria-label="컷사이 번역 작업실"
          className="inline-flex items-center gap-2.5 text-2xl leading-normal font-black tracking-[-.075em] whitespace-nowrap workspace-narrow:min-h-[45px] workspace-narrow:text-[21px]">
          <i aria-hidden="true" className="relative h-7 w-[26px] -skew-x-9 rounded-[3px] bg-webtoon before:absolute before:top-[9px] before:left-0 before:h-[3px] before:w-[18px] before:-rotate-18 before:bg-foreground after:absolute after:top-[17px] after:right-0 after:h-[3px] after:w-[13px] after:-rotate-18 after:bg-foreground workspace-narrow:h-6 workspace-narrow:w-[22px]" />
          컷사이
        </Link>
        <nav aria-label="주 메뉴" className={cn('flex flex-wrap items-stretch gap-x-[clamp(16px,2.4vw,36px)] workspace-narrow:min-h-[38px]', reading && 'workspace-small:gap-x-2')}>
          {menu.map(({ href, label }) => <Link key={href} href={href === '/episodes' ? href : href + suffix}
            target={href === '/episodes' && separateReview ? '_blank' : undefined}
            rel={href === '/episodes' && separateReview ? 'noopener' : undefined}
            title={href === '/episodes' && separateReview ? '새 탭에서 회차별 검수 열기' : undefined}
            aria-current={path === href || (href === '/episodes' && path.startsWith('/episodes/')) ? 'page' : undefined}
            className="relative inline-flex items-center text-[15px] font-[620] whitespace-nowrap text-muted-foreground aria-[current=page]:font-[750] aria-[current=page]:text-foreground aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-0 aria-[current=page]:after:-bottom-px aria-[current=page]:after:h-1 aria-[current=page]:after:bg-webtoon workspace-narrow:min-h-[38px] workspace-narrow:text-sm">
            {label}
          </Link>)}
        </nav>
      </div>
    </header>
    <main className={cn(reading ? 'mx-auto w-full max-w-[1800px] px-[clamp(12px,1.5vw,28px)] workspace-narrow:px-0' : container, 'pb-8')} id="main" tabIndex={-1}>{children}</main>
  </>;
}

export function LocaleSettings() {
  const { model, update, upload } = useWorkspace();
  return <div className="flex min-w-0 items-center gap-[18px] workspace-narrow:gap-1.5 workspace-small:gap-1">
    <RadioGroup aria-label="번역 언어" value={model.locale} onValueChange={(locale: Locale) => {
      upload.cancel();
      update(previous => ({ ...previous, locale }));
    }} className="flex min-w-0 flex-wrap gap-x-1 workspace-narrow:gap-x-0.5 workspace-small:gap-x-px">
      {(Object.keys(languages) as Locale[]).map(code => (
        <Radio.Root key={code} value={code} nativeButton render={<button type="button" />}
          className="min-h-11 flex-none border-b-[3px] border-transparent px-3 text-[.9375rem] font-semibold whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:-outline-offset-3 aria-checked:border-primary aria-checked:text-accent-foreground workspace-narrow:px-1 workspace-narrow:text-sm workspace-small:px-0.5 workspace-small:text-[.8125rem]">
          {languages[code]}
        </Radio.Root>
      ))}
    </RadioGroup>
    {model.locale === 'en' && (
      <Select<Region> value={model.region} items={countries} onValueChange={region => {
        upload.cancel();
        update(previous => ({ ...previous, region: region ?? '' }));
      }}>
        <SelectTrigger aria-label="영어 지역"
          className="flex-none bg-card data-[size=default]:min-h-[34px] workspace-narrow:gap-1 workspace-narrow:px-1.5 workspace-small:grid workspace-small:grid-cols-[1fr_auto] workspace-small:gap-x-1 workspace-small:gap-y-0 workspace-small:py-[3px] workspace-small:leading-[1.15] workspace-small:[&_svg]:col-start-2 workspace-small:[&_svg]:row-span-2 workspace-small:[&_svg]:row-start-1">
          <span className="text-[.8125rem] text-muted-foreground workspace-small:col-start-1 workspace-small:row-start-1 workspace-small:text-start workspace-small:text-[.6875rem]" aria-hidden="true">지역</span>
          <SelectValue className="workspace-small:col-start-1 workspace-small:row-start-2" />
        </SelectTrigger>
        <SelectContent align="end" alignItemWithTrigger={false}>
          <SelectGroup>
            {(Object.keys(countries) as Region[]).map(code =>
              <SelectItem key={code} value={code}>{countries[code]}</SelectItem>)}
          </SelectGroup>
        </SelectContent>
      </Select>
    )}
  </div>;
}

export function SampleLoading() {
  const { sampleUnavailable, retrySample } = useWorkspace();
  return <section className="rounded-lg border bg-card p-8 text-muted-foreground">
    {sampleUnavailable ? <>
      <p role="alert" className="mb-3">샘플 이미지를 열 수 없어요.</p>
      <Button variant="outline" onClick={retrySample}>다시 열기</Button>
    </> : <p role="status">샘플 이미지를 여는 중…</p>}
  </section>;
}

type HeadingProps = {
  title: string;
  showSample?: boolean;
  showLanguages?: boolean;
  reader?: boolean;
  children?: ReactNode;
};

export function WorkspaceHeading({ title, showSample, showLanguages, reader, children }: HeadingProps) {
  const { sample, storageFailed } = useWorkspace();
  return <>
    <div className={cn('flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5',
      reader ? 'py-3 workspace-narrow:px-3 workspace-narrow:py-2' : 'pt-[30px] pb-5 workspace-narrow:pt-5 workspace-narrow:pb-3.5',
      reader && children && 'grid grid-cols-[minmax(0,1fr)_auto] workspace-small:gap-x-1')}>
      <div className={cn('min-w-0', reader && 'flex flex-wrap items-baseline gap-x-3 gap-y-0.5 workspace-narrow:gap-x-1.5')}>
        {showSample && sample && !reader && <div className="mb-2 flex items-center gap-2 text-sm text-muted-foreground"><Badge variant="secondary">샘플 회차</Badge>{sampleEpisode.episode}</div>}
        <h1 className={cn('leading-tight font-[750] tracking-[-.055em] break-keep wrap-anywhere',
          reader ? 'text-2xl workspace-narrow:text-xl' : 'text-[clamp(26px,2.5vw,38px)] tracking-[-.065em]')}>{title}</h1>
        {sample && reader && <span className="text-sm text-muted-foreground">{sampleEpisode.episode}</span>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 workspace-narrow:gap-1">{children}</div>}
    </div>
    {storageFailed && <p role="alert" className="mb-3 wrap-anywhere text-sm text-destructive">브라우저에 저장할 수 없어 편집 내용은 현재 탭에만 보관됩니다.</p>}
    {showLanguages && <div className="mb-[18px] border-b workspace-narrow:mb-3.5"><LocaleSettings /></div>}
  </>;
}
