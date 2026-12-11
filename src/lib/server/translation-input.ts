import type { Locale, Region, Term } from '../episode';

export class TranslationError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type TranslationInput = {
  image: Buffer;
  locale: Locale;
  region: Region;
  instructions: string;
  terms: Term[];
};

const maxImageBytes = 12 * 1024 * 1024;
const maxFormBytes = maxImageBytes + 512 * 1024;
const locales: readonly string[] = ['en', 'ja', 'zh-TW', 'zh-CN'];
const regions: readonly string[] = ['', 'US', 'CA', 'GB', 'AU'];

async function boundedForm(request: Request, signal: AbortSignal): Promise<FormData> {
  const type = request.headers.get('content-type') ?? '';
  if (!type.toLowerCase().startsWith('multipart/form-data;')) {
    throw new TranslationError(415, '이미지 파일을 첨부해 주세요.');
  }
  const tooLarge = () => new TranslationError(413, '이미지는 12MB 이하로 올려 주세요.');
  if (Number(request.headers.get('content-length')) > maxFormBytes) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) throw new TranslationError(400, '이미지를 첨부해 주세요.');
  const stopReading = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', stopReading, { once: true });
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      if (signal.aborted) throw new TranslationError(408, '이미지 업로드 시간이 초과됐어요.');
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxFormBytes) {
        await reader.cancel();
        throw tooLarge();
      }
      parts.push(value);
    }
    if (signal.aborted) throw new TranslationError(408, '이미지 업로드 시간이 초과됐어요.');
    return await new Response(Buffer.concat(parts), { headers: { 'content-type': type } }).formData();
  } catch (error) {
    if (error instanceof TranslationError) throw error;
    throw new TranslationError(400, '업로드 내용을 읽을 수 없어요.');
  } finally {
    signal.removeEventListener('abort', stopReading);
    reader.releaseLock();
  }
}

function parseTerms(raw: string, locale: Locale): Term[] {
  if (raw.length > 120_000) throw new TranslationError(413, '작품 용어의 길이를 줄여 주세요.');
  let values: unknown;
  try { values = JSON.parse(raw); }
  catch { throw new TranslationError(400, '작품 용어 형식을 확인해 주세요.'); }
  if (!Array.isArray(values) || values.length > 300) {
    throw new TranslationError(400, '작품 용어는 최대 300개까지 보낼 수 있어요.');
  }
  const output: Term[] = [];
  for (const value of values) {
    if (!value || typeof value !== 'object' || !locales.includes(value.locale) ||
        typeof value.source !== 'string' || !value.source.trim() ||
        typeof value.target !== 'string' || !value.target.trim() ||
        typeof value.note !== 'string') {
      throw new TranslationError(400, '작품 용어의 원문과 표기를 확인해 주세요.');
    }
    if (value.locale === locale) {
      output.push({ source: value.source, target: value.target, note: value.note, locale });
    }
  }
  return output;
}

export async function readTranslationInput(request: Request, signal: AbortSignal): Promise<TranslationInput> {
  const origin = request.headers.get('origin');
  const url = new URL(request.url);
  if (origin && origin !== url.origin && origin !== url.protocol + '//' + request.headers.get('host')) {
    throw new TranslationError(403, '이 사이트에서 번역을 시작해 주세요.');
  }
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new TranslationError(403, '이 사이트에서 번역을 시작해 주세요.');
  }
  const form = await boundedForm(request, signal);
  const file = form.get('image');
  if (form.getAll('image').length !== 1 || !file || typeof file === 'string' || !file.size) {
    throw new TranslationError(400, '이미지 한 장을 첨부해 주세요.');
  }
  if (file.size > maxImageBytes) throw new TranslationError(413, '이미지는 12MB 이하로 올려 주세요.');
  const locale = form.get('locale');
  const region = form.get('region') ?? '';
  if (typeof locale !== 'string' || !locales.includes(locale) || typeof region !== 'string' ||
      !regions.includes(region) || (locale !== 'en' && region !== '')) {
    throw new TranslationError(400, '번역 언어와 지역을 확인해 주세요.');
  }
  const instructions = form.get('instructions');
  if (typeof instructions !== 'string' || !instructions.trim()) {
    throw new TranslationError(400, '번역 지시를 입력해 주세요.');
  }
  if (instructions.length > 32_000) throw new TranslationError(413, '번역 지시는 32,000자 이하로 입력해 주세요.');
  const rawTerms = form.get('terms') ?? '[]';
  if (typeof rawTerms !== 'string') throw new TranslationError(400, '작품 용어 형식을 확인해 주세요.');
  return {
    image: Buffer.from(await file.arrayBuffer()), locale: locale as Locale, region: region as Region,
    // 브라우저의 multipart 줄바꿈과 편집기에서 저장한 지시를 같은 입력으로 보낸다.
    instructions: instructions.replace(/\r\n?/gu, '\n'), terms: parseTerms(rawTerms, locale as Locale),
  };
}
