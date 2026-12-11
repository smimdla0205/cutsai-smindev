export type OpenImage = {
  file: File;
  url: string;
  name: string;
  width: number;
  height: number;
};

function imageType(bytes: Uint8Array) {
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => bytes[i] === byte)) {
    return 'image/png';
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  return null;
}

export async function openImageFile(file: File): Promise<OpenImage> {
  if (file.size > 12 * 1024 * 1024) throw new Error('12MiB 이하의 이미지를 선택해 주세요.');
  const type = imageType(new Uint8Array(await file.slice(0, 8).arrayBuffer()));
  if (!type) throw new Error('PNG 또는 JPEG 이미지를 선택해 주세요.');
  const original = new File([file], file.name, { type, lastModified: file.lastModified });
  const url = URL.createObjectURL(original);
  const picture = new Image();
  picture.src = url;
  try {
    await picture.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('이미지를 열 수 없어요. 다른 파일을 선택해 주세요.');
  }
  const width = picture.naturalWidth;
  const height = picture.naturalHeight;
  if (width > 4096 || height > 32768 || width * height > 48_000_000) {
    URL.revokeObjectURL(url);
    throw new Error('이미지를 가로 4,096px, 세로 32,768px, 총 4,800만 픽셀 이내로 나누어 주세요.');
  }
  return { file: original, url, name: file.name, width, height };
}
