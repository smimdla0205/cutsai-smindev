import { readTranslationInput, TranslationError } from '@/lib/server/translation-input';
import { translateWebtoon } from '@/lib/server/translate-webtoon';
import { reviewVersion } from '@/lib/webtoon';
import { createHash } from 'node:crypto';

export const runtime = 'nodejs';
export const maxDuration = 300;
const headers = { 'Cache-Control': 'no-store' };
let activeRequests = 0;

export async function POST(request: Request) {
  if (activeRequests >= 3) {
    return Response.json({ error: '번역 작업이 진행 중이에요. 잠시 후 다시 시도해 주세요.' }, { status: 429, headers });
  }
  activeRequests++;
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(maxDuration * 1000)]);
    const input = await readTranslationInput(request, signal);
    const translation = await translateWebtoon(input, signal);
    const profile = createHash('sha256').update(JSON.stringify([input.locale, input.region, input.instructions,
      input.terms, process.env.OPENAI_MODEL || 'gpt-4.1-mini', process.env.OPENAI_EFFECT_MODEL || '',
      process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1'])).digest('hex');
    return Response.json({ ...translation, reviewVersion }, { headers: { ...headers, 'X-Translation-Profile': profile } });
  } catch (error) {
    if (error instanceof TranslationError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    return Response.json({ error: '이미지를 번역할 수 없어요. 잠시 후 다시 시도해 주세요.' }, { status: 500, headers });
  } finally {
    activeRequests--;
  }
}
