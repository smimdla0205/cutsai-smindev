'use client';

import { X } from 'lucide-react';
import { DownloadTranslation } from '@/components/download-translation';
import { ImageUpload, ImageViewer } from '@/components/image-upload';
import { PartNav, partAnchor, type PartStatus } from '@/components/part-nav';
import { Button } from '@/components/ui/button';
import { UploadedStudio } from '@/components/uploaded-studio';
import { useEpisodeTerms } from '@/components/use-term-list';
import { LocaleSettings, SampleLoading, WorkspaceHeading } from '@/components/workspace-shell';
import { useWorkspace } from '@/components/workspace-provider';
import { localeKey, sampleEpisode, type WorkspaceModel } from '@/lib/episode';
import { cn } from '@/lib/utils';
import { reviewVersion } from '@/lib/webtoon';

type SampleWork = ReturnType<typeof useWorkspace>['sampleParts'][number];
type Glossary = ReturnType<typeof useEpisodeTerms>;

function SamplePart({ work, model, terms }: { work: SampleWork; model: WorkspaceModel; terms: Glossary }) {
  const { notify } = useWorkspace();
  const { part, image } = work;
  const languageKey = localeKey(model);
  const result = image ? work.work.results[languageKey] : undefined;
  // 번역 전 원본은 업로드 화면처럼 960px 안에서 읽고, 번역 결과는 대조 화면이라 넓게 쓴다.
  return <section id={partAnchor(part.number)} aria-label={part.label}
    className={cn('mt-3 scroll-mt-2', !result && 'mx-auto max-w-[960px]')}>
    {!image ? <SampleLoading unavailable={work.unavailable} retry={work.retry} /> : (
      <ImageViewer image={image} alt={part.label + ' 원본'}
        controls={<h2 className="text-lg font-bold">{part.label}</h2>}
        actions={result && <DownloadTranslation image={image} result={result} locale={model.locale} notify={notify} />}
        opening={work.opening} busy={!terms.ready} translating={work.translating} errorMessage={work.error}
        hasResult={!!result} previousVersion={!!result && (result.reviewVersion ?? 0) < reviewVersion}
        uncheckedTiles={result?.uncheckedTiles} onTranslate={() => void work.translate(model)} onCancel={work.cancel}>
        {result ? <UploadedStudio key={image.url + languageKey + '/' + work.generation}
          image={image} result={result} locale={model.locale}
          onSave={(region, asTerm) => work.saveRegion(model, region, asTerm, notify, terms.glossary)} notify={notify} /> : null}
      </ImageViewer>
    )}
  </section>;
}

function SampleEpisode() {
  const { model, openSample, sampleParts, sampleBundleFailed, retrySampleBundles } = useWorkspace();
  const terms = useEpisodeTerms(sampleEpisode.number);
  const sampleModel = { ...model, terms: terms.terms };
  const statuses = sampleParts.map(({ part, image, work, translating, unavailable }): PartStatus => {
    const done = !!image && !!work.results[localeKey(model)];
    return { number: part.number,
      tone: translating ? 'working' : done ? 'done' : unavailable ? 'failed' : 'waiting',
      text: translating ? '번역 중' : done ? '번역 완료' : unavailable ? '열 수 없음' : image ? '대기' : '여는 중' };
  });

  return <div>
    <WorkspaceHeading title={sampleEpisode.title} reader>
      <Button variant="ghost" aria-label="샘플 닫기" title="샘플 닫기" onClick={() => openSample(false)}>
        <X data-icon="inline-start" /><span className="workspace-narrow:sr-only">샘플 닫기</span>
      </Button>
    </WorkspaceHeading>
    {localeKey(model) === 'en' && sampleBundleFailed &&
      <div className="mb-3 flex flex-wrap items-center gap-3 workspace-narrow:px-3">
        <p role="alert" className="text-sm text-warning">공통 영어 검수본을 불러올 수 없어요.</p>
        <Button variant="outline" onClick={retrySampleBundles}>검수본 다시 확인</Button>
      </div>}
    {terms.failed && <p role="alert" className="mb-3 text-sm text-destructive workspace-narrow:px-3">용어를 브라우저에 저장하거나 읽을 수 없어요.</p>}
    {/* 구간 버튼을 언어 줄에 함께 두어 첫 화면에서 원본이 밀려 내려가지 않게 한다. 좁은 화면에서는 다음 줄로 내린다. */}
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-y bg-card px-3 py-1 workspace-small:px-2">
      <LocaleSettings />
      <PartNav parts={statuses} className="ml-auto workspace-narrow:ml-0 workspace-narrow:basis-full" />
    </div>
    {sampleParts.map(work => <SamplePart key={work.part.number} work={work} model={sampleModel} terms={terms} />)}
  </div>;
}

function UploadWork() {
  const { model, openSample, selectImage, upload, notify } = useWorkspace();
  const { image } = upload;
  const languageKey = localeKey(model);
  const result = image ? upload.work.results[languageKey] : undefined;

  return <div className={image && !result ? 'mx-auto w-full max-w-[960px]' : undefined}>
    <WorkspaceHeading title={image?.name ?? '번역 작업실'} reader={!!image}>
      {image && result && <DownloadTranslation image={image} result={result} locale={model.locale} notify={notify} />}
    </WorkspaceHeading>
    <ImageUpload image={image} onImage={selectImage} onSample={() => openSample(true)}
      languageControls={<LocaleSettings />}
      opening={upload.opening} translating={upload.translating} errorMessage={upload.error}
      hasResult={!!result} previousVersion={!!result && (result.reviewVersion ?? 0) < reviewVersion}
      uncheckedTiles={result?.uncheckedTiles} onTranslate={() => void upload.translate(model)} onCancel={upload.cancel}>
      {image && result ? <UploadedStudio key={image.url + languageKey + '/' + upload.generation}
        image={image} result={result} locale={model.locale}
        onSave={(region, asTerm) => upload.saveRegion(model, region, asTerm, notify)} notify={notify} /> : null}
    </ImageUpload>
  </div>;
}

export default function StudioPage() {
  const { sample } = useWorkspace();
  return sample ? <SampleEpisode /> : <UploadWork />;
}
