export const languages = { en: '영어', ja: '일본어', 'zh-TW': '번체(대만)', 'zh-CN': '간체(중국)' };
export type Locale = keyof typeof languages;
export type Region = '' | 'US' | 'CA' | 'GB' | 'AU';
export type Term = { source: string; target: string; note: string; locale: Locale };
export type WorkspaceModel = {
  locale: Locale;
  region: Region;
  prompts: Record<string, string>;
  terms: Term[];
};

export function episodeParts(episode: number) {
  return [1, 2, 3, 4].map(number => {
    const file = `webtoon-${String(episode).padStart(2, '0')}-${String(number).padStart(2, '0')}.jpg`;
    return { number, file, url: '/art/' + file };
  });
}

export const reviewEpisodes = [1, 2, 3, 4, 5].map(number => ({
  number,
  parts: episodeParts(number),
}));

// 작업실 샘플은 회차별 검수와 같은 작품의 1화다.
export const sampleEpisode = {
  number: 1,
  title: '나를 바꿔줘',
  episode: '최보윤 1',
  parts: episodeParts(1).map(part => ({ ...part, label: part.number + '구간' })),
};

export function localeKey(model: WorkspaceModel) {
  return model.locale === 'en' && model.region ? 'en-' + model.region : model.locale;
}
