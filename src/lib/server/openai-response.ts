import { TranslationError } from './translation-input';

export const invalidResponse = () => new TranslationError(502, '번역 결과를 읽을 수 없어요. 다시 시도해 주세요.');

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readStructuredPayload(body: unknown): unknown {
  if (!record(body) || body.status !== 'completed' || !Array.isArray(body.output)) throw invalidResponse();
  const pieces: string[] = [];
  for (const message of body.output) {
    if (!record(message) || message.type !== 'message' || !Array.isArray(message.content)) continue;
    for (const part of message.content) {
      if (record(part) && part.type === 'refusal') {
        throw new TranslationError(422, '모델이 이 이미지의 번역을 제공하지 않았어요.');
      }
      if (record(part) && part.type === 'output_text' && typeof part.text === 'string') pieces.push(part.text);
    }
  }
  let payload: unknown;
  try { payload = JSON.parse(pieces.join('')); }
  catch { throw invalidResponse(); }
  return payload;
}

type Content = { type: 'input_text'; text: string } | { type: 'input_image'; image_url: string; detail: 'high' };

export async function requestStructured(formatName: string, schema: unknown, instructions: string, content: Content[], signal: AbortSignal, model?: string): Promise<unknown> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new TranslationError(503, '서버에 OpenAI API 키가 설정되지 않았어요.');
  const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
  let result: unknown;
  try {
    const response = await fetch(base + '/responses', {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: requestSignal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: model || process.env.OPENAI_MODEL || 'gpt-4.1-mini', store: false, max_output_tokens: 12000,
        instructions,
        input: [{ role: 'user', content }],
        text: { format: { type: 'json_schema', name: formatName, strict: true, schema } },
      }),
    });
    if (!response.ok) {
      if (response.status === 408 || response.status === 504) {
        throw new TranslationError(504, '번역 응답 시간이 초과됐어요. 다시 시도해 주세요.');
      }
      if (response.status === 429) {
        const failure = await response.json().catch(() => null);
        const message = failure?.error?.code === 'insufficient_quota' ? 'OpenAI 사용 한도를 확인해 주세요.' :
          '번역 요청이 많아요. 잠시 후 다시 시도해 주세요.';
        throw new TranslationError(429, message);
      }
      if ([401, 403, 404].includes(response.status)) throw new TranslationError(503, '서버의 OpenAI 키와 모델 설정을 확인해 주세요.');
      throw new TranslationError(502, '번역 서버가 요청을 처리하지 못했어요. 다시 시도해 주세요.');
    }
    result = await response.json();
  } catch (error) {
    if (error instanceof TranslationError) throw error;
    if (requestSignal.aborted) throw new TranslationError(504, '번역이 중단되었거나 응답 시간이 초과됐어요. 다시 시도해 주세요.');
    throw new TranslationError(502, '번역 서버에 연결할 수 없어요. 다시 시도해 주세요.');
  }
  return result;
}
