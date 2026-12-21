// 위치가 든 작은 HEIC 조각을 만든다. 사진 자료 대신 아무 바이트를 채우고, 상자와 Exif만 제대로 둔다(결정 0084).
// ftyp, meta(hdlr, pitm, iinf, iloc, 그리고 idat), mdat로 이룬다. 항목은 사진(1)과 Exif(2) 둘이다.
// Exif 항목 본문은 큰 끝 4바이트(6) + `Exif\0\0` + TIFF다. 아이폰이 이렇게 쓴다.
import { seoulJpeg } from "./exifJpeg";

export interface HeifOptions {
  /** iloc 판. 0은 기본 자리 없음, 1은 만드는 방법과 기본 자리, 2는 4바이트 번호·8바이트 자리·조각 번호 */
  ilocVersion?: 0 | 1 | 2;
  /**
   * 맨 위 상자 순서. meta-first는 아이폰처럼 meta 뒤 mdat 맨 앞에 Exif를,
   * mdat-first는 삼성처럼 큰 mdat 끝에 Exif를 두고 meta를 파일 끝에 둔다
   */
  layout?: "meta-first" | "mdat-first";
  /** Exif를 mdat 대신 meta 안의 idat에 둔다(만드는 방법 1). iloc 판 1·2에서만 쓴다 */
  inIdat?: boolean;
  /** Exif를 나눠 놓을 조각 수 */
  extents?: number;
  /** 사진 자료 자리를 채울 바이트 수 */
  imageBytes?: number;
  /** ftyp의 큰 상표 */
  brand?: string;
}

const IMAGE_ID = 1;
const EXIF_ID = 2;

/** TIFF를 Exif 항목으로 넣은 HEIC를 만든다. tiff가 null이면 Exif 항목이 없다 */
export function heifWithExif(
  tiff: readonly number[] | null,
  options: HeifOptions = {},
): Uint8Array<ArrayBuffer> {
  const {
    ilocVersion = 0,
    layout = "meta-first",
    inIdat = false,
    extents = 1,
    imageBytes = 64,
    brand = "heic",
  } = options;
  if (inIdat && ilocVersion === 0) {
    throw new Error("iloc 판 0에는 만드는 방법이 없다");
  }
  const payload =
    tiff === null ? null : [...u32(6), ...text("Exif"), 0, 0, ...tiff];
  const image = new Array<number>(imageBytes).fill(0xaa);
  const ftyp = box("ftyp", [
    ...text(brand),
    ...u32(0),
    ...text("mif1"),
    ...text(brand),
  ]);

  // meta 크기는 자리 값과 상관없다. 한 번 만들어 크기를 알고 자리를 셈해 다시 만든다.
  const metaOf = (imageAt: number, exifAt: number) =>
    meta({ payload, imageAt, image, exifAt, ilocVersion, inIdat, extents });
  const metaSize = metaOf(0, 0).length;
  const mdatBody = inIdat || payload === null ? image : [];
  let imageAt: number;
  let exifAt: number;
  if (layout === "meta-first") {
    const body = ftyp.length + metaSize + 8;
    exifAt = inIdat ? 0 : body;
    imageAt = inIdat || payload === null ? body : body + payload.length;
  } else {
    const body = ftyp.length + 8;
    imageAt = body;
    exifAt = inIdat ? 0 : body + image.length;
  }
  const metaBox = metaOf(imageAt, exifAt);
  const mdat = box(
    "mdat",
    mdatBody.length > 0
      ? mdatBody
      : layout === "meta-first"
        ? [...(payload ?? []), ...image]
        : [...image, ...(payload ?? [])],
  );
  const parts =
    layout === "meta-first" ? [ftyp, metaBox, mdat] : [ftyp, mdat, metaBox];
  return new Uint8Array(parts.flat());
}

function meta({
  payload,
  imageAt,
  image,
  exifAt,
  ilocVersion,
  inIdat,
  extents,
}: {
  payload: number[] | null;
  imageAt: number;
  image: number[];
  exifAt: number;
  ilocVersion: 0 | 1 | 2;
  inIdat: boolean;
  extents: number;
}): number[] {
  const infeVersion = ilocVersion === 2 ? 3 : 2;
  const infe = (id: number, type: string) =>
    fullBox("infe", infeVersion, [
      ...(infeVersion === 3 ? u32(id) : u16(id)),
      ...u16(0),
      ...text(type),
      0,
    ]);
  const items = [infe(IMAGE_ID, "hvc1")];
  if (payload) {
    items.push(infe(EXIF_ID, "Exif"));
  }
  const iinf = fullBox("iinf", 0, [...u16(items.length), ...items.flat()]);

  const locations: Location[] = [
    {
      id: IMAGE_ID,
      method: 0,
      base: 0,
      extents: [{ offset: imageAt, length: image.length }],
    },
  ];
  if (payload) {
    // 기본 자리가 있는 판이면 Exif 시작을 기본 자리로 두고 조각 자리는 거기서 센다.
    const base = ilocVersion === 0 ? 0 : exifAt;
    const from = ilocVersion === 0 ? exifAt : 0;
    const size = Math.ceil(payload.length / extents);
    const pieces = [];
    for (let at = 0; at < payload.length; at += size) {
      pieces.push({
        offset: from + at,
        length: Math.min(size, payload.length - at),
      });
    }
    locations.push({
      id: EXIF_ID,
      method: inIdat ? 1 : 0,
      base,
      extents: pieces,
    });
  }
  const children = [
    fullBox("hdlr", 0, [
      ...u32(0),
      ...text("pict"),
      ...new Array<number>(12).fill(0),
      0,
    ]),
    fullBox("pitm", 0, u16(IMAGE_ID)),
    iinf,
    iloc(locations, ilocVersion),
  ];
  if (inIdat && payload) {
    children.push(box("idat", payload));
  }
  return fullBox("meta", 0, children.flat());
}

interface Location {
  id: number;
  method: 0 | 1;
  base: number;
  extents: { offset: number; length: number }[];
}

function iloc(locations: Location[], version: 0 | 1 | 2): number[] {
  const body: number[] = [];
  if (version === 0) {
    body.push(0x44, 0x00, ...u16(locations.length));
    for (const item of locations) {
      body.push(...u16(item.id), ...u16(0), ...u16(item.extents.length));
      for (const e of item.extents) {
        body.push(...u32(e.offset), ...u32(e.length));
      }
    }
  } else if (version === 1) {
    body.push(0x44, 0x40, ...u16(locations.length));
    for (const item of locations) {
      body.push(
        ...u16(item.id),
        ...u16(item.method),
        ...u16(0),
        ...u32(item.base),
        ...u16(item.extents.length),
      );
      for (const e of item.extents) {
        body.push(...u32(e.offset), ...u32(e.length));
      }
    }
  } else {
    // 자리 8바이트, 길이 4바이트, 기본 자리 4바이트, 조각 번호 4바이트.
    body.push(0x84, 0x44, ...u32(locations.length));
    for (const item of locations) {
      body.push(
        ...u32(item.id),
        ...u16(item.method),
        ...u16(0),
        ...u32(item.base),
        ...u16(item.extents.length),
      );
      item.extents.forEach((e, i) => {
        body.push(...u32(i), ...u32(0), ...u32(e.offset), ...u32(e.length));
      });
    }
  }
  return fullBox("iloc", version, body);
}

/** 서울 시청 근처 위치가 든 큰 끝 TIFF. `seoulJpeg`의 APP1 본문과 같다 */
export function seoulTiff(): number[] {
  const jpeg = seoulJpeg();
  // SOI(2) + APP1 표시와 길이(4) + "Exif\0\0"(6) 뒤부터 EOI(2) 앞까지다.
  return [...jpeg.subarray(12, jpeg.length - 2)];
}

/** 아이폰처럼 meta 뒤 mdat 맨 앞에 Exif가 있는 서울 시청 근처 HEIC */
export function seoulHeic(): Uint8Array<ArrayBuffer> {
  return heifWithExif(seoulTiff());
}

export function box(type: string, body: readonly number[]): number[] {
  return [...u32(8 + body.length), ...text(type), ...body];
}

export function fullBox(
  type: string,
  version: number,
  body: readonly number[],
): number[] {
  return box(type, [version, 0, 0, 0, ...body]);
}

function u16(value: number): number[] {
  return [(value >> 8) & 0xff, value & 0xff];
}

function u32(value: number): number[] {
  return [
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
}

function text(value: string): number[] {
  return [...value].map((c) => c.charCodeAt(0));
}
