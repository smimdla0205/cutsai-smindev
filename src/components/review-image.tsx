'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type ImageSize = { width?: number; height?: number; className?: string };

export function ImageSkeleton({ width, height, label = '이미지를 불러오는 중…', className }: ImageSize & { label?: string }) {
  return <div role="status" aria-label={label}
    className={cn('relative w-full overflow-hidden bg-muted', className)}
    style={{ aspectRatio: width && height ? `${width} / ${height}` : '4 / 3' }}>
    <div aria-hidden="true" className="absolute inset-0 motion-safe:animate-pulse">
      <div className="mx-auto mt-8 h-3 w-1/3 rounded bg-border/70" />
      <div className="mx-auto mt-3 h-3 w-1/2 rounded bg-border/50" />
      <div className="mx-6 mt-6 h-40 rounded bg-border/40" />
    </div>
    <p className="sticky top-12 px-4 py-4 text-center text-sm text-muted-foreground">{label}</p>
  </div>;
}

type LoadingImageProps = ImageSize & {
  src: string;
  alt: string;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
  retry?: boolean;
};

export function LoadingImage({ src, alt, width, height, className, loading = 'lazy', fetchPriority, retry = true }: LoadingImageProps) {
  const image = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState('');
  const [failed, setFailed] = useState('');
  const [attempt, setAttempt] = useState(0);
  const ready = loaded === src;
  const error = failed === src;

  useEffect(() => {
    if (image.current?.complete && image.current.naturalWidth > 0) setLoaded(src);
  }, [src, attempt]);

  return <div className={cn('relative w-full overflow-hidden bg-muted', className)}
    aria-busy={!ready && !error} style={{ aspectRatio: width && height ? `${width} / ${height}` : undefined }}>
    <img key={src + ':' + attempt} ref={image} src={src} alt={alt} width={width} height={height}
      loading={loading} fetchPriority={fetchPriority} decoding="async"
      onLoad={() => { setLoaded(src); setFailed(''); }} onError={() => setFailed(src)}
      className={cn('block h-auto w-full', !ready && 'opacity-0')} />
    {!ready && !error && <ImageSkeleton width={width} height={height} className="absolute inset-0 h-full" />}
    {error && <div className="absolute inset-0 bg-muted">
      <div className="sticky top-12 space-y-3 px-4 py-6 text-center">
        <p role="alert" className="text-sm text-muted-foreground">이미지를 불러올 수 없어요.</p>
        {retry && <Button variant="outline" onClick={() => {
          setLoaded('');
          setFailed('');
          setAttempt(previous => previous + 1);
        }}>이미지 다시 불러오기</Button>}
      </div>
    </div>}
  </div>;
}
