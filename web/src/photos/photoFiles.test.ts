import { describe, expect, it, vi } from "vitest";
import type { UploadedPhoto } from "../api/endpoints";
import { ApiError } from "../api/client";
import {
  createPhotoFiles,
  PHOTO_READ_ERROR,
  type PhotoFilesDeps,
} from "./photoFiles";
import { PhotoReadError } from "./resizePhoto";

const TRIP = "01900000-0000-7000-8000-00000000f006";
const PHOTO_URL = `/api/trips/${TRIP}/photos/01900000-0000-7000-8000-0000000000aa`;

function deps(over: Partial<PhotoFilesDeps> = {}): PhotoFilesDeps {
  let next = 0;
  return {
    resize: (file) => Promise.resolve(new Blob([file], { type: "image/jpeg" })),
    upload: (_token, _tripId, photo): Promise<UploadedPhoto> =>
      Promise.resolve({
        id: "p",
        url: PHOTO_URL,
        size: photo.size,
        tripUsage: photo.size,
        tripQuota: 1000,
      }),
    fetch: () => Promise.resolve(new Blob(["jpeg"])),
    createObjectUrl: () => `blob:photo-${String(++next)}`,
    revokeObjectUrl: () => undefined,
    ...over,
  };
}

function file(): File {
  return new File(["raw"], "IMG_0001.jpg", { type: "image/jpeg" });
}

describe("createPhotoFiles.uploadFile", () => {
  it("줄인 사진을 이 여행에 올리고 서버가 준 주소를 돌려준다", async () => {
    const upload = vi.fn(deps().upload);
    const resize = vi.fn(deps().resize);
    const files = createPhotoFiles(
      TRIP,
      "jwt",
      () => undefined,
      deps({ upload, resize }),
    );

    await expect(files.uploadFile(file())).resolves.toBe(PHOTO_URL);
    expect(resize).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledWith("jwt", TRIP, expect.any(Blob));
    expect(upload.mock.calls[0]?.[2]).toBe(await resize.mock.results[0]?.value);
  });

  it("서버 오류는 화면 글로 알리고 다시 던진다", async () => {
    const onError = vi.fn();
    const files = createPhotoFiles(
      TRIP,
      "jwt",
      onError,
      deps({
        upload: () =>
          Promise.reject(new ApiError(409, "PHOTO_QUOTA_EXCEEDED", null)),
      }),
    );

    await expect(files.uploadFile(file())).rejects.toBeInstanceOf(ApiError);
    expect(onError).toHaveBeenCalledWith(
      "이 여행의 사진 용량을 다 썼어요. 더 올릴 수 없어요.",
    );
  });

  it("사진을 읽지 못하면 올리지 않고 알린다", async () => {
    const onError = vi.fn();
    const upload = vi.fn(deps().upload);
    const files = createPhotoFiles(
      TRIP,
      "jwt",
      onError,
      deps({ upload, resize: () => Promise.reject(new PhotoReadError()) }),
    );

    await expect(files.uploadFile(file())).rejects.toBeInstanceOf(
      PhotoReadError,
    );
    expect(onError).toHaveBeenCalledWith(PHOTO_READ_ERROR);
    expect(upload).not.toHaveBeenCalled();
  });
});

describe("createPhotoFiles.resolveFileUrl", () => {
  it("이 여행의 사진은 토큰으로 받아 blob 주소로 바꾸고, 같은 주소는 한 번만 받는다", async () => {
    const fetch = vi.fn(deps().fetch);
    const files = createPhotoFiles(
      TRIP,
      "jwt",
      () => undefined,
      deps({ fetch }),
    );

    const [first, second] = await Promise.all([
      files.resolveFileUrl(PHOTO_URL),
      files.resolveFileUrl(PHOTO_URL),
    ]);

    expect(first).toBe("blob:photo-1");
    expect(second).toBe("blob:photo-1");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("jwt", PHOTO_URL);
  });

  it("받기에 실패하면 다음에 다시 받는다", async () => {
    const fetch = vi
      .fn<PhotoFilesDeps["fetch"]>()
      .mockRejectedValueOnce(new ApiError(0, null, null))
      .mockResolvedValueOnce(new Blob(["jpeg"]));
    const files = createPhotoFiles(
      TRIP,
      "jwt",
      () => undefined,
      deps({ fetch }),
    );

    await expect(files.resolveFileUrl(PHOTO_URL)).rejects.toBeInstanceOf(
      ApiError,
    );
    await expect(files.resolveFileUrl(PHOTO_URL)).resolves.toBe("blob:photo-1");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("사진을 고르기 전의 빈 주소는 빈 주소로 돌려준다", async () => {
    const fetch = vi.fn(deps().fetch);
    const files = createPhotoFiles(
      TRIP,
      "jwt",
      () => undefined,
      deps({ fetch }),
    );

    await expect(files.resolveFileUrl("")).resolves.toBe("");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("바깥 http(s) 사진은 그대로, 다른 여행 사진과 그 밖의 주소는 거절한다", async () => {
    const fetch = vi.fn(deps().fetch);
    const files = createPhotoFiles(
      TRIP,
      "jwt",
      () => undefined,
      deps({ fetch }),
    );

    await expect(
      files.resolveFileUrl("https://example.com/a.jpg"),
    ).resolves.toBe("https://example.com/a.jpg");
    await expect(
      files.resolveFileUrl(
        "/api/trips/01900000-0000-7000-8000-000000000001/photos/01900000-0000-7000-8000-0000000000aa",
      ),
    ).rejects.toBeInstanceOf(RangeError);
    await expect(
      files.resolveFileUrl("javascript:alert(1)"),
    ).rejects.toBeInstanceOf(RangeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("dispose는 만든 blob 주소를 놓고, 그 뒤에 물으면 다시 받는다", async () => {
    const revokeObjectUrl = vi.fn();
    const fetch = vi.fn(deps().fetch);
    const files = createPhotoFiles(
      TRIP,
      "jwt",
      () => undefined,
      deps({ revokeObjectUrl, fetch }),
    );
    await files.resolveFileUrl(PHOTO_URL);

    files.dispose();

    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:photo-1");
    await expect(files.resolveFileUrl(PHOTO_URL)).resolves.toBe("blob:photo-2");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
