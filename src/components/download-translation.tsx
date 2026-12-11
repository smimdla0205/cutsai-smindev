'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from './ui/button';
import type { Locale } from '@/lib/episode';
import type { OpenImage } from '@/lib/open-image';
import { downloadTranslated } from '@/lib/uploaded-lettering';
import type { WebtoonResult } from '@/lib/webtoon';

export function DownloadTranslation({ image, result, locale, notify }: {
  image: OpenImage; result: WebtoonResult; locale: Locale; notify: (text: string) => void;
}) {
  const [exporting, setExporting] = useState(false);
  async function download() {
    setExporting(true);
    try {
      await downloadTranslated(image, result, locale);
      notify('번역본 PNG를 저장했어요.');
    } catch (error) {
      notify(error instanceof Error ? error.message : '이미지를 저장하지 못했어요. 다시 시도해 주세요.');
    } finally {
      setExporting(false);
    }
  }
  return <Button variant="outline" onClick={download} disabled={exporting} aria-label="PNG 저장" title="PNG 저장">
    <Download data-icon="inline-start" /><span className="workspace-small:sr-only">PNG 저장</span>
  </Button>;
}
