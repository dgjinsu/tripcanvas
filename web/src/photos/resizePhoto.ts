import { fitLongSide, PHOTO_JPEG_QUALITY } from "./photoUrls";

// 올리기 전에 사진을 긴 변 2000px JPEG로 다시 만든다(결정 0034). 브라우저 DOM을 쓴다.

/** 브라우저가 사진을 읽지 못했다(HEIC를 못 여는 브라우저, 깨진 파일 등) */
export class PhotoReadError extends Error {
  constructor() {
    super("사진을 읽지 못했다");
    this.name = "PhotoReadError";
  }
}

/**
 * 사진을 긴 변 2000px JPEG로 다시 만든다. 작은 사진도 다시 만든다.
 * 다시 만들면 EXIF(찍은 위치, 기기)가 빠진다. 방향은 EXIF대로 돌린 뒤 그린다.
 * 투명한 부분은 흰색으로 채운다. JPEG에는 투명이 없다.
 */
export async function resizePhoto(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new PhotoReadError();
  }
  try {
    const size = fitLongSide({ width: bitmap.width, height: bitmap.height });
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new PhotoReadError();
    }
    context.fillStyle = "#FFFFFF";
    context.fillRect(0, 0, size.width, size.height);
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", PHOTO_JPEG_QUALITY);
    });
    if (!blob) {
      throw new PhotoReadError();
    }
    return blob;
  } finally {
    bitmap.close();
  }
}
