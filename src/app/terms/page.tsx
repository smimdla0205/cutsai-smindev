'use client';

import { useState, type ReactNode } from 'react';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { TermsView } from '@/components/reference-views';
import { useTermList } from '@/components/use-term-list';
import { useWorkspace } from '@/components/workspace-provider';
import { WorkspaceHeading } from '@/components/workspace-shell';
import { reviewEpisodes, sampleEpisode } from '@/lib/episode';
import type { TermScope } from '@/lib/work-library';

function ScopedTerms({ scope, title, children }: { scope: TermScope; title: string; children: ReactNode }) {
  const { model, notify } = useWorkspace();
  const list = useTermList(scope);
  if (!list.ready) return <p role="status">저장한 용어를 불러오는 중이에요.</p>;
  return <>
    {list.failed && <p role="alert" className="mb-3 text-sm text-destructive">용어를 브라우저에 저장하거나 읽을 수 없어 현재 탭에만 보관해요.</p>}
    <TermsView title={title} model={{ ...model, terms: list.terms }} notify={notify}
      update={change => list.edit(terms => change({ ...model, terms }).terms)}>{children}</TermsView>
  </>;
}

const hint = 'mb-4 text-sm leading-relaxed wrap-anywhere text-muted-foreground';

export default function TermsPage() {
  const { model, update, notify, sample, upload } = useWorkspace();
  // 업로드한 원고는 그 원고의 용어를, 샘플(1화)은 1화 용어를 먼저 연다.
  const [chosen, setChosen] = useState(() => upload.image ? 'upload' : sample ? String(sampleEpisode.number) : 'common');
  const scope = chosen === 'upload' && !upload.image ? 'common' : chosen;
  const scopes = [
    { value: 'common', label: '작품 전체 공통' },
    ...reviewEpisodes.map(({ number }) => ({ value: String(number), label: number + '화' })),
    ...upload.image ? [{ value: 'upload', label: '업로드 원고' }] : [],
  ];
  const label = scopes.find(item => item.value === scope)!.label;

  return <>
    <WorkspaceHeading title="용어·인물 검수" showSample showLanguages />
    <RadioGroup aria-label="용어 범위" value={scope} onValueChange={(value: string) => setChosen(value)}
      className="mb-4 flex flex-wrap gap-1.5">
      {scopes.map(({ value, label }) => <Radio.Root key={value} value={value} nativeButton render={<button type="button" />}
        className="min-h-10 rounded-md border bg-card px-3 text-sm font-semibold whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-checked:border-primary aria-checked:bg-accent aria-checked:text-accent-foreground">
        {label}
      </Radio.Root>)}
    </RadioGroup>
    {scope === 'upload' ? upload.opening ? <p role="status">저장한 용어를 불러오는 중이에요.</p> : (
      <TermsView key={upload.image?.url + model.locale} title="업로드 원고 용어" model={model} update={update} notify={notify}>
        <p className={hint}>{upload.image?.name} 번역에만 써요.</p>
      </TermsView>
    ) : (
      <ScopedTerms key={scope + model.locale} scope={scope === 'common' ? 'common' : Number(scope)} title={label + ' 용어'}>
        <p className={hint}>{scope === 'common'
          ? sampleEpisode.title + '의 모든 회차를 번역할 때 써요.'
          : label + '를 번역할 때 작품 전체 공통 용어와 함께 써요. 원문이 같으면 ' + label + ' 표기를 따라요.'}</p>
      </ScopedTerms>
    )}
  </>;
}
