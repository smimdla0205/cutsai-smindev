import { languages, type WorkspaceModel } from "./episode";

export const countries = { "": "공통", US: "미국", CA: "캐나다", GB: "영국", AU: "호주" };
const defaults = {
  base: [
    "컷의 읽는 순서와 제공된 그림·앞뒤 대사로 화자, 청자, 감정을 파악한다. 같은 화자의 말이 여러 말풍선에 걸치면 한 발화로 번역한 뒤 목표 언어의 어순에 맞춰 나눈다. 원래 말풍선마다 이어 읽을 문구를 하나씩 배치하고 내용은 반복하지 않는다.",
    "작품 용어집의 인명·호칭을 따른다. 직책·제도·지명·금액은 원래 대상을 유지한다. 부정·수치·조건을 보존하면서 말풍선에 맞게 간결하게 쓴다.",
    "채팅은 메시지별로 옮기고 날짜와 요일도 짧게 표기한다. 거리·역 표지의 지명은 독자 언어에서 통용되는 표기나 음역을 쓰고, 그림 기호와 출구 번호는 보존한다.",
    "가려 쓴 욕설은 원문의 가림표와 표현 강도를 살리고 가린 단어를 풀어 쓰지 않는다. 효과음과 의태어는 소리·움직임·강도·반복에 맞춰 옮긴다. 판독이나 관계가 불확실하면 검수 사유에 근거를 짧게 쓰고, 번역문에는 식자할 문구만 넣는다.",
  ].join("\n"),
  en: "대사는 인물의 나이와 관계에 어울리는 구어체 영어로 쓴다. 존댓말과 반말의 차이는 호칭·어휘·문장 리듬으로 살린다. 한국어에서 생략된 주어나 친족 호칭만으로 성별·혈연을 단정하지 않는다. 지역이 지정되지 않으면 여러 영어권에서 통하는 표현을 고른다.",
  ja: "자연스러운 일본어 대사로 쓴다. 인물 관계에 맞춰 정중체·보통체와 호칭을 고르고, 장면에서 말투가 달라지는 순간도 살린다. 문맥상 분명한 주어는 생략한다. 한국 인명의 한자 표기가 확인되지 않으면 한글 독음에 맞춰 가타카나로 쓴다. 소리와 동작은 일본어 의성어·의태어로 구분한다.",
  "zh-TW": "대만 독자가 쓰는 번체자와 대만 화어의 일상 어휘·어기로 옮긴다. 높임과 친밀함은 호칭과 문장 끝의 어기로 살린다. 대만식 전각 문장부호를 쓰고 대사 안의 직접 인용에는 「」를 쓴다. 한국 인명의 한자가 불명확하면 임의로 정하지 말고 검수에 남긴다.",
  "zh-CN": "중국 본토의 규범 간체자와 보통화 구어 어휘를 쓴다. 인물 관계에 맞춰 존칭과 말끝을 고른다. 가로쓰기의 직접 인용에는 “ ”를 쓰고 중국어 전각 문장부호를 따른다. 한국 인명의 한자가 불명확하면 임의로 정하지 말고 검수에 남긴다.",
  "en-US": "미국식 철자와 일상 어휘를 일관되게 쓴다. 한국의 학교·관공서·직책에는 같은 대상을 설명하는 영어 명칭을 쓴다.",
  "en-CA": "캐나다 영어 사전에서 선호하는 철자와 캐나다에서 통용되는 어휘를 쓴다. 작품 속 인명·상표·기관의 공식 영문 철자는 유지한다.",
  "en-GB": "영국식 철자와 현대 영국에서 자연스러운 구어를 쓴다. 지역 방언·계층 억양은 인물 설정에 근거가 있을 때만 드러낸다.",
  "en-AU": "호주 영어 사전에서 선호하는 철자와 현대 호주에서 통하는 구어를 쓴다. 인물의 말투가 뒷받침할 때만 호주 속어나 축약어를 쓴다.",
};

const legacyDefaults: Record<string, string> = {
  base: "원문의 의미와 인물 관계를 유지한다. 대사는 말풍선에 들어갈 길이로 쓴다.",
  en: "영어 독자가 자연스럽게 읽을 수 있는 짧은 구어체를 쓴다.",
  ja: "화자의 관계에 맞는 경어와 호칭을 쓰고, 세로쓰기에서도 읽기 쉽게 문장을 나눈다.",
  "zh-TW": "대만에서 쓰는 번체자와 구어체로 옮기고 현지 호칭을 따른다.",
  "zh-CN": "중국 본토에서 쓰는 간체자와 구어체로 옮기고 현지 호칭을 따른다.",
  ...Object.fromEntries(Object.entries(countries).filter(([region]) => region).map(([region, country]) =>
    ["en-" + region, country + " 영어의 철자와 일상 표현을 사용한다."])),
};

export function readPromptOverrides(stored: Record<string, unknown>, version: unknown): WorkspaceModel["prompts"] {
  // 이전 편집기는 한 칸만 수정해도 화면에 보이는 기본 지시를 모두 저장했다.
  return Object.fromEntries(Object.entries(stored).filter((entry): entry is [string, string] => {
    const [key, value] = entry;
    return typeof value === "string" && value.trim().length > 0 && (version === 2 || value !== legacyDefaults[key]);
  }));
}

export function promptLayers({ locale, region, prompts }: Pick<WorkspaceModel, "locale" | "region" | "prompts">) {
  function layer(key: keyof typeof defaults, label: string) {
    return { key, label, defaultText: defaults[key], text: prompts[key] ?? defaults[key] };
  }
  const layers = [
    layer("base", "기본 지시"),
    layer(locale, languages[locale] + " 공통 지시"),
  ];
  if (locale === "en" && region) {
    layers.push(layer(`en-${region}`, countries[region] + " 지시"));
  }
  return layers;
}
