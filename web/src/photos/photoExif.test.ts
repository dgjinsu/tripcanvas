import { describe, expect, it } from "vitest";
import {
  box,
  fullBox,
  heifWithExif,
  seoulHeic,
  seoulTiff,
} from "../test/exifHeif";
import { SEOUL_POSITION, seoulJpeg } from "../test/exifJpeg";
import { PHOTO_HEAD_BYTES, readPhotoFile, readPhotoMeta } from "./photoExif";

// 손으로 만든 JPEG 머리. 사진 자료는 없고 표시와 EXIF(APP1)만 있다.

type Endian = "II" | "MM";

function u16(value: number, endian: Endian): number[] {
  return endian === "II"
    ? [value & 0xff, value >> 8]
    : [value >> 8, value & 0xff];
}

function u32(value: number, endian: Endian): number[] {
  const be = [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
  return endian === "II" ? be.reverse() : be;
}

function text(value: string): number[] {
  return [...value].map((c) => c.charCodeAt(0));
}

interface Field {
  tag: number;
  type: number;
  count: number;
  /** 4바이트 안이면 항목 안에 넣는다. 넘으면 뒤에 붙이고 자리를 적는다 */
  value: number[];
}

/** IFD 하나를 `at` 자리에 놓는다고 보고 바이트를 만든다. 큰 값은 IFD 바로 뒤에 붙인다 */
function ifd(fields: Field[], at: number, endian: Endian): number[] {
  const head = 2 + fields.length * 12 + 4;
  const extra: number[] = [];
  const entries: number[] = [];
  for (const field of fields) {
    entries.push(
      ...u16(field.tag, endian),
      ...u16(field.type, endian),
      ...u32(field.count, endian),
    );
    if (field.value.length <= 4) {
      entries.push(
        ...field.value,
        ...new Array<number>(4 - field.value.length).fill(0),
      );
    } else {
      entries.push(...u32(at + head + extra.length, endian));
      extra.push(...field.value);
    }
  }
  return [
    ...u16(fields.length, endian),
    ...entries,
    ...u32(0, endian),
    ...extra,
  ];
}

function rational(parts: [number, number][], endian: Endian): number[] {
  return parts.flatMap(([top, bottom]) => [
    ...u32(top, endian),
    ...u32(bottom, endian),
  ]);
}

interface ExifInput {
  endian?: Endian;
  /** [위도 도분초, N/S, 경도 도분초, E/W] */
  gps?: {
    lat: [number, number][];
    latRef: string;
    lng: [number, number][];
    lngRef: string;
  };
  original?: string;
  dateTime?: string;
}

/** TIFF(EXIF 본문)를 만든다. IFD0 → Exif IFD, GPS IFD */
function tiff({ endian = "II", gps, original, dateTime }: ExifInput): number[] {
  const ifd0Fields: Field[] = [];
  // IFD0의 자리는 8. 크기를 먼저 셈해 뒤의 IFD 자리를 정한다.
  const ifd0Count = (dateTime ? 1 : 0) + (original ? 1 : 0) + (gps ? 1 : 0);
  const ifd0Size = 2 + ifd0Count * 12 + 4 + (dateTime ? 20 : 0);
  let next = 8 + ifd0Size;
  const tail: number[] = [];

  if (dateTime) {
    ifd0Fields.push({
      tag: 0x0132,
      type: 2,
      count: 20,
      value: [...text(dateTime), 0],
    });
  }
  if (original) {
    const exifAt = next;
    const exif = ifd(
      [{ tag: 0x9003, type: 2, count: 20, value: [...text(original), 0] }],
      exifAt,
      endian,
    );
    ifd0Fields.push({
      tag: 0x8769,
      type: 4,
      count: 1,
      value: u32(exifAt, endian),
    });
    tail.push(...exif);
    next += exif.length;
  }
  if (gps) {
    const gpsAt = next;
    const gpsBytes = ifd(
      [
        { tag: 1, type: 2, count: 2, value: [...text(gps.latRef), 0] },
        { tag: 2, type: 5, count: 3, value: rational(gps.lat, endian) },
        { tag: 3, type: 2, count: 2, value: [...text(gps.lngRef), 0] },
        { tag: 4, type: 5, count: 3, value: rational(gps.lng, endian) },
      ],
      gpsAt,
      endian,
    );
    ifd0Fields.push({
      tag: 0x8825,
      type: 4,
      count: 1,
      value: u32(gpsAt, endian),
    });
    tail.push(...gpsBytes);
  }
  // 태그 순서로 놓는다(TIFF 규칙).
  ifd0Fields.sort((a, b) => a.tag - b.tag);
  const head = [...text(endian), ...u16(42, endian), ...u32(8, endian)];
  return [...head, ...ifd(ifd0Fields, 8, endian), ...tail];
}

/** SOI, APP0(JFIF), APP1(EXIF), SOS, EOI */
function jpeg(exif: number[] | null, before: number[][] = []): Uint8Array {
  const app0 = [
    0xff,
    0xe0,
    0x00,
    0x10,
    ...text("JFIF"),
    0,
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
  ];
  const segments = [...before, app0];
  if (exif) {
    const body = [...text("Exif"), 0, 0, ...exif];
    segments.push([0xff, 0xe1, ...u16(body.length + 2, "MM"), ...body]);
  }
  return new Uint8Array([
    0xff,
    0xd8,
    ...segments.flat(),
    0xff,
    0xda,
    0x00,
    0x02,
    0x12,
    0x34,
    0xff,
    0xd9,
  ]);
}

// 부산 해운대: 35° 9' 31.2" N, 129° 9' 36" E
const HAEUNDAE = {
  lat: [
    [35, 1],
    [9, 1],
    [312, 10],
  ] as [number, number][],
  latRef: "N",
  lng: [
    [129, 1],
    [9, 1],
    [36, 1],
  ] as [number, number][],
  lngRef: "E",
};

describe("사진 EXIF 읽기", () => {
  it("작은 끝(II) JPEG에서 위치와 찍은 시각을 읽는다", () => {
    const meta = readPhotoMeta(
      jpeg(tiff({ gps: HAEUNDAE, original: "2026:12:18 10:30:05" })),
    );
    expect(meta.type).toBe("jpeg");
    if (meta.type !== "jpeg") return;
    expect(meta.takenAt).toBe("2026-12-18T10:30:05");
    expect(meta.position?.lat).toBeCloseTo(35 + 9 / 60 + 31.2 / 3600, 9);
    expect(meta.position?.lng).toBeCloseTo(129.16, 9);
  });

  it("큰 끝(MM)도 읽고, 남·서는 음수로 바꾼다", () => {
    const meta = readPhotoMeta(
      jpeg(
        tiff({
          endian: "MM",
          gps: { ...HAEUNDAE, latRef: "S", lngRef: "W" },
          dateTime: "2025:01:02 03:04:05",
        }),
      ),
    );
    expect(meta).toMatchObject({
      type: "jpeg",
      takenAt: "2025-01-02T03:04:05",
    });
    if (meta.type !== "jpeg") return;
    expect(meta.position?.lat).toBeLessThan(-35);
    expect(meta.position?.lng).toBeLessThan(-129);
  });

  it("찍은 시각(DateTimeOriginal)을 고친 시각(DateTime)보다 먼저 쓴다", () => {
    const meta = readPhotoMeta(
      jpeg(
        tiff({
          original: "2026:12:18 10:30:05",
          dateTime: "2026:12:20 09:00:00",
        }),
      ),
    );
    expect(meta).toEqual({
      type: "jpeg",
      position: null,
      takenAt: "2026-12-18T10:30:05",
    });
  });

  it("EXIF가 없거나 GPS가 없으면 위치가 null이다", () => {
    expect(readPhotoMeta(jpeg(null))).toEqual({
      type: "jpeg",
      position: null,
      takenAt: null,
    });
    expect(
      readPhotoMeta(jpeg(tiff({ original: "2026:12:18 10:30:05" }))),
    ).toMatchObject({ position: null });
  });

  it("다른 APP 조각과 XMP APP1을 건너뛰고 EXIF를 찾는다", () => {
    const xmpBody = text("http://ns.adobe.com/xap/1.0/\0<x/>");
    const xmp = [0xff, 0xe1, ...u16(xmpBody.length + 2, "MM"), ...xmpBody];
    const app2 = [0xff, 0xe2, 0x00, 0x04, 0x01, 0x02];
    const meta = readPhotoMeta(jpeg(tiff({ gps: HAEUNDAE }), [xmp, app2]));
    expect(meta.type === "jpeg" && meta.position !== null).toBe(true);
  });

  it("0, 0과 비워 둔 날짜, 분모 0, 방향 글자 없음은 없는 것으로 본다", () => {
    const zero = {
      lat: [
        [0, 1],
        [0, 1],
        [0, 1],
      ] as [number, number][],
      latRef: "N",
      lng: [
        [0, 1],
        [0, 1],
        [0, 1],
      ] as [number, number][],
      lngRef: "E",
    };
    expect(
      readPhotoMeta(jpeg(tiff({ gps: zero, original: "0000:00:00 00:00:00" }))),
    ).toEqual({ type: "jpeg", position: null, takenAt: null });

    const divideByZero = {
      ...HAEUNDAE,
      lat: [
        [35, 0],
        [9, 1],
        [0, 1],
      ] as [number, number][],
    };
    expect(readPhotoMeta(jpeg(tiff({ gps: divideByZero })))).toMatchObject({
      position: null,
    });
    expect(
      readPhotoMeta(jpeg(tiff({ gps: { ...HAEUNDAE, latRef: "X" } }))),
    ).toMatchObject({ position: null });
  });

  it("잘린 파일과 엉뚱한 자리를 가리키는 값에 던지지 않는다", () => {
    const whole = jpeg(
      tiff({ gps: HAEUNDAE, original: "2026:12:18 10:30:05" }),
    );
    for (let cut = 0; cut < whole.length; cut += 7) {
      expect(() => readPhotoMeta(whole.slice(0, cut))).not.toThrow();
    }
    // IFD0 자리를 조각 밖으로 보낸다.
    const broken = jpeg([...text("II"), 42, 0, 0xff, 0xff, 0xff, 0x7f]);
    expect(readPhotoMeta(broken)).toEqual({
      type: "jpeg",
      position: null,
      takenAt: null,
    });
  });

  it("16진수로 그대로 적은 큰 끝 EXIF 조각을 읽는다", () => {
    const meta = readPhotoMeta(seoulJpeg());
    expect(meta.type).toBe("jpeg");
    if (meta.type !== "jpeg") return;
    expect(meta.position?.lat).toBeCloseTo(37.566656, 5);
    expect(meta.position?.lng).toBeCloseTo(126.978083, 5);
    expect(meta.position?.lat).toBeCloseTo(SEOUL_POSITION.lat, 9);
    expect(meta.takenAt).toBeNull();
  });

  it("ISO 미디어지만 HEIF 상표가 없거나 다른 형식이면 모른다고 한다", () => {
    const mp4 = new Uint8Array([
      0x00,
      0x00,
      0x00,
      0x14,
      ...text("ftypisom"),
      0,
      0,
      2,
      0,
      ...text("isom"),
    ]);
    expect(readPhotoMeta(mp4)).toEqual({ type: "unknown" });
    const png = new Uint8Array([0x89, ...text("PNG\r\n"), 0x1a, 0x0a]);
    expect(readPhotoMeta(png)).toEqual({ type: "unknown" });
    expect(readPhotoMeta(new Uint8Array())).toEqual({ type: "unknown" });
  });

  it("파일은 앞부분만 읽는다", async () => {
    const head = jpeg(tiff({ gps: HAEUNDAE }));
    const file = new Blob([
      head as Uint8Array<ArrayBuffer>,
      new Uint8Array(1024 * 1024),
    ]);
    let sliced: [number | undefined, number | undefined] | null = null;
    const spy = {
      slice: (start?: number, end?: number) => {
        sliced = [start, end];
        return file.slice(start, end);
      },
    } as unknown as Blob;
    const meta = await readPhotoFile(spy);
    expect(sliced).toEqual([0, 256 * 1024]);
    expect(meta.type === "jpeg" && meta.position !== null).toBe(true);
  });
});

/** Blob인 척하며 잘라 읽은 자리를 적는다 */
function spyFile(bytes: Uint8Array<ArrayBuffer>): {
  file: Blob;
  reads: [number, number][];
} {
  const blob = new Blob([bytes]);
  const reads: [number, number][] = [];
  const file = {
    size: blob.size,
    slice: (start = 0, end = blob.size) => {
      reads.push([start, end]);
      return blob.slice(start, end);
    },
  } as unknown as Blob;
  return { file, reads };
}

function expectHaeundae(meta: ReturnType<typeof readPhotoMeta>): void {
  expect(meta.type).toBe("heif");
  if (meta.type !== "heif") return;
  expect(meta.position?.lat).toBeCloseTo(35 + 9 / 60 + 31.2 / 3600, 9);
  expect(meta.position?.lng).toBeCloseTo(129.16, 9);
}

describe("HEIC EXIF 읽기", () => {
  it("아이폰처럼 meta 뒤 mdat 맨 앞의 Exif를 읽는다(큰 끝)", () => {
    const meta = readPhotoMeta(seoulHeic());
    expect(meta.type).toBe("heif");
    if (meta.type !== "heif") return;
    expect(meta.position?.lat).toBeCloseTo(SEOUL_POSITION.lat, 9);
    expect(meta.position?.lng).toBeCloseTo(SEOUL_POSITION.lng, 9);
    expect(meta.takenAt).toBeNull();
    // JPEG와 같은 TIFF라서 두 형식이 같은 위치를 낸다.
    const fromJpeg = readPhotoMeta(seoulJpeg());
    expect(
      readPhotoMeta(heifWithExif(seoulTiff(), { ilocVersion: 1 })),
    ).toEqual({ ...fromJpeg, type: "heif" });
  });

  it("작은 끝 TIFF와 찍은 시각도 읽는다", () => {
    const meta = readPhotoMeta(
      heifWithExif(tiff({ gps: HAEUNDAE, original: "2026:12:18 10:30:05" })),
    );
    expectHaeundae(meta);
    expect(meta).toMatchObject({ takenAt: "2026-12-18T10:30:05" });
    expect(
      readPhotoMeta(heifWithExif(tiff({ endian: "MM", gps: HAEUNDAE }))),
    ).toMatchObject({ type: "heif" });
  });

  it("iloc 판 0, 1, 2와 기본 자리, 조각 번호, 8바이트 자리를 읽는다", () => {
    for (const ilocVersion of [0, 1, 2] as const) {
      expectHaeundae(
        readPhotoMeta(heifWithExif(tiff({ gps: HAEUNDAE }), { ilocVersion })),
      );
    }
  });

  it("여러 조각으로 나뉜 Exif와 idat 안의 Exif를 읽는다", () => {
    expectHaeundae(
      readPhotoMeta(heifWithExif(tiff({ gps: HAEUNDAE }), { extents: 3 })),
    );
    for (const ilocVersion of [1, 2] as const) {
      expectHaeundae(
        readPhotoMeta(
          heifWithExif(tiff({ gps: HAEUNDAE }), {
            ilocVersion,
            inIdat: true,
            extents: 2,
          }),
        ),
      );
    }
  });

  it("AVIF와 mif1 상표도 같은 상자라서 읽는다", () => {
    for (const brand of ["avif", "mif1"]) {
      expectHaeundae(
        readPhotoMeta(heifWithExif(tiff({ gps: HAEUNDAE }), { brand })),
      );
    }
  });

  it("Exif 항목이 없으면 위치가 없는 사진이다", () => {
    expect(readPhotoMeta(heifWithExif(null))).toEqual({
      type: "heif",
      position: null,
      takenAt: null,
    });
    expect(
      readPhotoMeta(heifWithExif(tiff({ original: "2026:12:18 10:30:05" }))),
    ).toEqual({ type: "heif", position: null, takenAt: "2026-12-18T10:30:05" });
  });

  it("삼성처럼 큰 mdat 뒤에 meta가 있으면 앞부분만으로는 읽지 못한다", () => {
    const samsung = heifWithExif(tiff({ gps: HAEUNDAE }), {
      layout: "mdat-first",
      imageBytes: PHOTO_HEAD_BYTES * 2,
    });
    expect(readPhotoMeta(samsung.subarray(0, PHOTO_HEAD_BYTES))).toEqual({
      type: "heif-unread",
    });
    // 파일 전체가 있으면 읽는다.
    expectHaeundae(readPhotoMeta(samsung));
  });

  it("파일에서는 앞부분과 meta, Exif 자리만 더 읽는다", async () => {
    const samsung = heifWithExif(tiff({ gps: HAEUNDAE }), {
      layout: "mdat-first",
      imageBytes: PHOTO_HEAD_BYTES * 3,
    });
    const { file, reads } = spyFile(samsung);
    expectHaeundae(await readPhotoFile(file));
    expect(reads[0]).toEqual([0, PHOTO_HEAD_BYTES]);
    // 앞부분 뒤로는 meta 머리, meta, Exif 셋만 작게 읽는다.
    expect(reads.length).toBe(4);
    for (const [start, end] of reads.slice(1)) {
      expect(start).toBeGreaterThan(PHOTO_HEAD_BYTES);
      expect(end - start).toBeLessThan(4096);
    }
    const total = reads.reduce((sum, [start, end]) => sum + end - start, 0);
    expect(total).toBeLessThan(PHOTO_HEAD_BYTES + 8192);
  });

  it("아이폰처럼 앞쪽에 다 있으면 앞부분 한 번만 읽는다", async () => {
    const iphone = heifWithExif(tiff({ gps: HAEUNDAE }), {
      imageBytes: PHOTO_HEAD_BYTES * 2,
    });
    const { file, reads } = spyFile(iphone);
    expectHaeundae(await readPhotoFile(file));
    expect(reads).toEqual([[0, PHOTO_HEAD_BYTES]]);
  });

  it("깨진 상자와 엉뚱한 자리에 던지지 않고 읽지 못함으로 둔다", () => {
    const whole = heifWithExif(tiff({ gps: HAEUNDAE }), { ilocVersion: 1 });
    for (let cut = 0; cut < whole.length; cut += 3) {
      const meta = readPhotoMeta(whole.slice(0, cut));
      expect(["heif-unread", "heif", "unknown"]).toContain(meta.type);
    }
    // 바이트를 하나씩 망가뜨려도 던지지 않는다.
    for (let at = 0; at < whole.length; at++) {
      const broken = whole.slice();
      broken[at] = (broken[at] as number) ^ 0xff;
      expect(() => readPhotoMeta(broken)).not.toThrow();
    }

    const ftyp = box("ftyp", [...text("heic"), 0, 0, 0, 0, ...text("heic")]);
    const ofBoxes = (...boxes: number[][]) => new Uint8Array(boxes.flat());
    // meta가 없다.
    expect(readPhotoMeta(ofBoxes(ftyp, box("mdat", [1, 2, 3])))).toEqual({
      type: "heif-unread",
    });
    // 상자 크기가 머리보다 작다.
    expect(readPhotoMeta(ofBoxes(ftyp, [0, 0, 0, 4, ...text("meta")]))).toEqual(
      { type: "heif-unread" },
    );
    // meta 크기가 파일보다 크다.
    expect(
      readPhotoMeta(
        ofBoxes(ftyp, [0, 0, 0x10, 0, ...text("meta"), 0, 0, 0, 0]),
      ),
    ).toEqual({ type: "heif-unread" });
    // iinf가 없다.
    expect(readPhotoMeta(ofBoxes(ftyp, fullBox("meta", 0, [])))).toEqual({
      type: "heif-unread",
    });
    // 모르는 iloc 판.
    const bad = heifWithExif(tiff({ gps: HAEUNDAE }));
    const iloc = findBox(bad, "iloc");
    bad[iloc + 8] = 3;
    expect(readPhotoMeta(bad)).toEqual({ type: "heif-unread" });
  });

  it("Exif 자리가 파일 밖이거나 TIFF 머리 길이가 넘치면 읽지 못함이다", () => {
    const outside = heifWithExif(tiff({ gps: HAEUNDAE }), {
      layout: "mdat-first",
    });
    // mdat 끝의 Exif를 잘라 낸다. meta는 끝에 있으니 meta만 남기고 mdat을 줄인 꼴이다.
    const meta = findBox(outside, "meta");
    const shrunk = new Uint8Array([
      ...outside.subarray(0, 28),
      0,
      0,
      0,
      8,
      ...text("mdat"),
      ...outside.subarray(meta),
    ]);
    expect(readPhotoMeta(shrunk)).toEqual({ type: "heif-unread" });

    const longPrefix = heifWithExif(tiff({ gps: HAEUNDAE }));
    const mdat = findBox(longPrefix, "mdat");
    longPrefix.set([0x7f, 0xff, 0xff, 0xff], mdat + 8);
    expect(readPhotoMeta(longPrefix)).toEqual({ type: "heif-unread" });
  });
});

/** 처음 나온 상자 이름의 자리(크기 칸). 시험용이라 바이트를 그냥 찾는다 */
function findBox(bytes: Uint8Array, type: string): number {
  const name = text(type);
  for (let at = 4; at + 4 <= bytes.length; at++) {
    if (name.every((c, i) => bytes[at + i] === c)) {
      return at - 4;
    }
  }
  throw new Error(`${type} 상자가 없다`);
}
