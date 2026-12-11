'use client';

import Link from 'next/link';
import { TermsView } from '@/components/reference-views';
import { buttonVariants } from '@/components/ui/button';
import { useWorkspace } from '@/components/workspace-provider';
import { SampleLoading, WorkspaceHeading } from '@/components/workspace-shell';
import { cn } from '@/lib/utils';

export default function TermsPage() {
  const { model, update, notify, sample, upload, search } = useWorkspace();
  const hasWork = sample || !!upload.image;

  return <>
    <WorkspaceHeading title="용어·인물 검수" showSample showLanguages={hasWork} />
    {!hasWork ? (
      <section className="rounded-lg border bg-card p-8">
        <p className="mb-4 text-muted-foreground">웹툰을 열면 작품의 용어와 인물을 정리할 수 있어요.</p>
        <Link href={search ? '/?' + search : '/'} className={cn(buttonVariants({ variant: 'outline' }))}>작업실 열기</Link>
      </section>
    ) : sample && !upload.image ? <SampleLoading /> : upload.opening ? (
      <p role="status">저장한 용어를 불러오는 중이에요.</p>
    ) : (
      <TermsView key={upload.image?.url + model.locale} model={model} update={update} notify={notify} />
    )}
  </>;
}
