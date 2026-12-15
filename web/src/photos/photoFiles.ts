import { fetchPhoto, uploadPhoto, type UploadedPhoto } from "../api/endpoints";
import { errorMessage } from "../api/errorMessages";
import { isExternalImageUrl, isTripPhotoUrl } from "./photoUrls";
import { PhotoReadError, resizePhoto } from "./resizePhoto";

// 핀 페이지 편집기(BlockNote)의 uploadFile과 resolveFileUrl(#21, 결정 0034).
// 페이지에는 서버가 돌려준 사진 주소만 들어간다. 볼 때는 토큰을 실어 받아 blob 주소로 바꾼다.

export interface PhotoFiles {
  /** BlockNote `uploadFile`. 줄여서 올리고 사진 주소를 돌려준다. 실패하면 onError를 부르고 던진다 */
  uploadFile: (file: File) => Promise<string>;
  /** BlockNote `resolveFileUrl`. 이 여행의 사진은 blob 주소로, 바깥 http(s) 사진과 빈 주소는 그대로 돌려준다 */
  resolveFileUrl: (url: string) => Promise<string>;
  /** 만든 blob 주소를 모두 놓는다. 페이지를 닫을 때 부른다. 그 뒤에도 쓸 수 있다 */
  dispose: () => void;
}

export interface PhotoFilesDeps {
  resize: (file: Blob) => Promise<Blob>;
  upload: (
    token: string,
    tripId: string,
    photo: Blob,
  ) => Promise<UploadedPhoto>;
  fetch: (token: string, url: string) => Promise<Blob>;
  createObjectUrl: (blob: Blob) => string;
  revokeObjectUrl: (url: string) => void;
}

const browserDeps: PhotoFilesDeps = {
  resize: resizePhoto,
  upload: uploadPhoto,
  fetch: fetchPhoto,
  createObjectUrl: (blob) => URL.createObjectURL(blob),
  revokeObjectUrl: (url) => URL.revokeObjectURL(url),
};

/** 사진을 읽지 못했을 때의 화면 글 */
export const PHOTO_READ_ERROR =
  "이 사진을 읽지 못했어요. 다른 사진을 골라 주세요.";

export function createPhotoFiles(
  tripId: string,
  token: string,
  onError: (message: string) => void,
  deps: PhotoFilesDeps = browserDeps,
): PhotoFiles {
  // 같은 사진을 여러 블록이나 다시 그리기에서 물어도 한 번만 받는다. 실패한 것은 빼서 다음에 다시 받는다.
  const resolved = new Map<string, Promise<string>>();
  const objectUrls = new Set<string>();

  return {
    async uploadFile(file) {
      try {
        const photo = await deps.resize(file);
        const uploaded = await deps.upload(token, tripId, photo);
        return uploaded.url;
      } catch (error) {
        onError(
          error instanceof PhotoReadError
            ? PHOTO_READ_ERROR
            : errorMessage(error, "photo"),
        );
        throw error;
      }
    },

    resolveFileUrl(url) {
      if (url === "") {
        // 아직 사진을 고르지 않은 블록이다. BlockNote가 빈 주소로도 묻는다.
        return Promise.resolve("");
      }
      if (!isTripPhotoUrl(url, tripId)) {
        // 다른 여행의 사진은 이 토큰으로 볼 수 없다. 서버에 묻지 않는다.
        return isExternalImageUrl(url)
          ? Promise.resolve(url)
          : Promise.reject(new RangeError("보여 줄 수 없는 사진 주소다"));
      }
      let pending = resolved.get(url);
      if (pending === undefined) {
        pending = deps.fetch(token, url).then((blob) => {
          const objectUrl = deps.createObjectUrl(blob);
          objectUrls.add(objectUrl);
          return objectUrl;
        });
        pending.catch(() => resolved.delete(url));
        resolved.set(url, pending);
      }
      return pending;
    },

    dispose() {
      for (const objectUrl of objectUrls) {
        deps.revokeObjectUrl(objectUrl);
      }
      objectUrls.clear();
      resolved.clear();
    },
  };
}
