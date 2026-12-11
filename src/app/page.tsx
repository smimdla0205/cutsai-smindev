'use client';

import { X } from 'lucide-react';
import { DownloadTranslation } from '@/components/download-translation';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { LocaleSettings, SampleLoading, WorkspaceHeading } from '@/components/workspace-shell';
import { useWorkspace } from '@/components/workspace-provider';
import { UploadedStudio } from '@/components/uploaded-studio';
import { ImageUpload } from '@/components/image-upload';
import { localeKey, sampleEpisode } from '@/lib/episode';
import { reviewVersion } from '@/lib/webtoon';

export default function StudioPage() {
  const { model, part, openSample, selectImage, upload, notify, sampleBundleFailed, retrySample } = useWorkspace();
  const { image } = upload;
  const languageKey = localeKey(model);
  const result = image ? upload.work.results[languageKey] : undefined;
  const reading = !!image || !!part;

  return <div className={reading && !result ? 'mx-auto w-full max-w-[960px]' : undefined}>
    <WorkspaceHeading title={part ? sampleEpisode.title : image?.name ?? '번역 작업실'} reader={reading}>
      {(part || result) && <>
        {part && <>
          <Select items={sampleEpisode.parts} value={part.value} onValueChange={value => { if (value) openSample(value); }}>
            <SelectTrigger aria-label="샘플 구간" className="bg-card"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>{sampleEpisode.parts.map(item =>
                <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectGroup>
            </SelectContent>
          </Select>
          <Button variant="ghost" aria-label="샘플 닫기" title="샘플 닫기" onClick={() => openSample(null)}>
            <X data-icon="inline-start" /><span className="workspace-narrow:sr-only">샘플 닫기</span>
          </Button>
        </>}
        {image && result && <DownloadTranslation image={image} result={result} locale={model.locale} notify={notify} />}
      </>}
    </WorkspaceHeading>
    {part && image && languageKey === 'en' && sampleBundleFailed &&
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm text-warning">공통 영어 검수본을 불러올 수 없어요.</p>
        <Button variant="outline" onClick={retrySample}>검수본 다시 확인</Button>
      </div>}
    {part && !image ? <SampleLoading /> : (
      <ImageUpload key={part?.file ?? 'upload'} image={image} onImage={selectImage} onSample={() => openSample('1')} showClose={!part}
        languageControls={<LocaleSettings />}
        opening={upload.opening} translating={upload.translating} errorMessage={upload.error}
        hasResult={!!result} previousVersion={!!result && (result.reviewVersion ?? 0) < reviewVersion}
        uncheckedTiles={result?.uncheckedTiles} onTranslate={() => void upload.translate(model)} onCancel={upload.cancel}>
        {image && result ? <UploadedStudio key={image.url + languageKey + '/' + upload.generation}
          image={image} result={result} locale={model.locale}
          onSave={(region, asTerm) => upload.saveRegion(model, region, asTerm, notify)} notify={notify} /> : null}
      </ImageUpload>
    )}
  </div>;
}
