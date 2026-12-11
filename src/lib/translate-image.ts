import type { WorkspaceModel } from "./episode";
import type { OpenImage } from "./open-image";
import { promptLayers } from "./prompt-layers";
import { prepareLettering } from "./uploaded-lettering";
import type { WebtoonResult } from "./webtoon";

export async function translateImage(image: OpenImage, model: WorkspaceModel, signal: AbortSignal): Promise<WebtoonResult> {
  const body = new FormData();
  body.set("image", image.file);
  body.set("locale", model.locale);
  body.set("region", model.locale === "en" ? model.region : "");
  body.set("instructions", promptLayers(model).map(layer => layer.text.trim()).join("\n\n"));
  body.set("terms", JSON.stringify(model.terms.filter(term => term.locale === model.locale)));
  const response = await fetch("/api/translate", { method: "POST", body, signal });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "번역 요청을 처리하지 못했어요.");
  if (data?.width !== image.width || data?.height !== image.height || !Array.isArray(data.regions)) {
    throw new Error("번역 결과의 이미지 정보를 확인할 수 없어요.");
  }
  signal.throwIfAborted();
  const result: WebtoonResult = data;
  const profile = response.headers.get("X-Translation-Profile");
  if (profile) {
    result.profile = profile;
    const book = await prepareLettering(image, result, model.locale);
    result.printedIds = result.regions.filter(r => !book.unplaced.has(r.id) && !r.ignored).map(r => r.id);
  }
  return result;
}
