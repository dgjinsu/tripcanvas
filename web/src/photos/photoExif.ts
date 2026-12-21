// 사진 파일에서 찍은 위치와 찍은 시각만 읽는다(결정 0076, 0084).
// 사진은 서버로 보내지 않는다. 브라우저 안에서 앞 256KB와, HEIC면 메타 상자와 Exif 자리만 더 읽고 버린다.
// React, DOM, Yjs를 가져오지 않는 순수 함수다. 읽을 수 없는 값은 던지지 않고 없는 것으로 본다.
import { isLatLng, type LatLng } from "../geo/latLng";

/** 읽는 앞부분 크기. JPEG의 EXIF(APP1)는 64KB를 넘지 않고 파일 앞쪽에 있다 */
export const PHOTO_HEAD_BYTES = 256 * 1024;
/** HEIF의 메타 상자를 이보다 크면 읽지 않는다. 아이폰 48MP 사진도 수십 KB다 */
export const HEIF_META_MAX_BYTES = 1024 * 1024;
/** HEIF의 Exif 항목은 앞에서 이만큼만 읽는다. 뒤에 붙은 작은 사진은 필요 없다 */
export const HEIF_EXIF_MAX_BYTES = 256 * 1024;
/** 메타 상자를 찾을 때 따라가는 맨 위 상자 수 */
const HEIF_TOP_BOX_MAX = 32;
/** Exif 항목의 조각(extent) 수 */
const HEIF_EXTENT_MAX = 16;

export type PhotoMeta =
  /** 위치를 읽은 사진이다. heif는 HEIC·HEIF·AVIF다. 위치나 시각이 없으면 null이다 */
  | {
      type: "jpeg" | "heif";
      position: LatLng | null;
      takenAt: string | null;
    }
  /** HEIC·HEIF·AVIF인데 상자가 깨졌거나 Exif 자리를 따라가지 못했다 */
  | { type: "heif-unread" }
  /** 그 밖의 형식이거나 깨진 파일이다 */
  | { type: "unknown" };

/** 파일 안의 바이트 범위. 끝은 빼고 센다 */
export interface ByteRange {
  start: number;
  end: number;
}

/**
 * 읽을 범위를 내놓고 그 바이트를 받아 가며 결과를 낸다. 범위를 다 채우지 못한 바이트가 오면 파일 끝이다.
 * 바이트를 어디서 가져올지(앞부분 배열, 파일 조각)는 부르는 쪽이 정한다.
 */
type ReadSteps = Generator<ByteRange, PhotoMeta, Uint8Array>;

const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_DATE_TIME = 0x0132;
const TAG_DATE_TIME_ORIGINAL = 0x9003;
const TAG_GPS_LAT_REF = 0x0001;
const TAG_GPS_LAT = 0x0002;
const TAG_GPS_LNG_REF = 0x0003;
const TAG_GPS_LNG = 0x0004;

const TYPE_ASCII = 2;
const TYPE_SHORT = 3;
const TYPE_LONG = 4;
const TYPE_RATIONAL = 5;
/** 형식 번호 → 값 하나의 바이트 수. 모르는 형식은 읽지 않는다 */
const TYPE_SIZES: Record<number, number> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  7: 1,
  9: 4,
  10: 8,
};

/** ISO 기본 미디어 파일의 상표 가운데 HEIC·HEIF·AVIF 사진 */
const HEIF_BRANDS = new Set([
  "heic",
  "heix",
  "hevc",
  "hevx",
  "heim",
  "heis",
  "mif1",
  "msf1",
  "avif",
]);

/**
 * 주어진 바이트만으로 형식을 보고 위치와 찍은 시각을 읽는다.
 * HEIF는 메타 상자와 Exif 자리가 이 바이트 안에 있어야 읽는다. 밖이면 `heif-unread`다
 */
export function readPhotoMeta(bytes: Uint8Array): PhotoMeta {
  if (isJpeg(bytes)) {
    return readJpeg(bytes);
  }
  if (isHeif(bytes)) {
    return runSteps(heifSteps(bytes.length), bytes);
  }
  return { type: "unknown" };
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

function readJpeg(bytes: Uint8Array): PhotoMeta {
  const tiff = findExif(bytes);
  if (tiff === null) {
    return { type: "jpeg", position: null, takenAt: null };
  }
  return { type: "jpeg", ...readTiff(bytes, tiff.start, tiff.end) };
}

/** 가진 바이트에서 범위를 잘라 주며 단계를 끝까지 돌린다 */
function runSteps(steps: ReadSteps, bytes: Uint8Array): PhotoMeta {
  let step = steps.next();
  while (!step.done) {
    step = steps.next(bytes.subarray(step.value.start, step.value.end));
  }
  return step.value;
}

function isHeif(bytes: Uint8Array): boolean {
  if (bytes.length < 12 || ascii(bytes, 4, 4) !== "ftyp") {
    return false;
  }
  const boxSize = readU32(bytes, 0, false);
  const end = Math.min(bytes.length, boxSize < 16 ? 16 : boxSize);
  // 큰 상표(8~11)와 맞는 상표들(16~)을 모두 본다. 아이폰은 큰 상표가 heic다.
  for (let at = 8; at + 4 <= end; at += 4) {
    if (at === 12) {
      continue; // 작은 판 번호
    }
    if (HEIF_BRANDS.has(ascii(bytes, at, 4))) {
      return true;
    }
  }
  return false;
}

const HEIF_UNREAD: PhotoMeta = { type: "heif-unread" };

/**
 * HEIF(ISO 기본 미디어 파일)에서 Exif 항목을 찾아 읽는다.
 * 맨 위 상자 머리를 따라 `meta`를 찾고, `iinf`에서 종류가 `Exif`인 항목을, `iloc`에서 그 자리를 찾는다.
 * 아이폰은 `meta`와 Exif가 파일 앞 몇 KB 안에 있고, 삼성은 큰 `mdat` 뒤 파일 끝에 있다(결정 0084).
 * 그래서 앞부분을 더 읽지 않고 필요한 상자 자리만 읽는다.
 */
export function* heifSteps(fileSize: number): ReadSteps {
  let meta: Uint8Array | null = null;
  let at = 0;
  for (let i = 0; i < HEIF_TOP_BOX_MAX && at + 8 <= fileSize; i++) {
    const head = yield { start: at, end: Math.min(fileSize, at + 16) };
    const box = readBoxHeader(head, 0, fileSize - at);
    if (box === null) {
      return HEIF_UNREAD;
    }
    if (box.type === "meta") {
      if (box.end > HEIF_META_MAX_BYTES) {
        return HEIF_UNREAD;
      }
      const end = at + box.end;
      meta = yield { start: at, end };
      if (meta.length !== end - at) {
        return HEIF_UNREAD;
      }
      break;
    }
    at += box.end;
  }
  if (meta === null) {
    return HEIF_UNREAD;
  }

  const place = findExifItem(meta);
  if (place === "none") {
    return { type: "heif", position: null, takenAt: null };
  }
  if (place === null) {
    return HEIF_UNREAD;
  }
  let payload: Uint8Array;
  if (place.kind === "inside") {
    payload = place.bytes;
  } else {
    const parts: Uint8Array[] = [];
    let total = 0;
    for (const extent of place.extents) {
      const start = extent.start;
      if (start >= fileSize) {
        return HEIF_UNREAD;
      }
      // 길이 0은 "파일 끝까지"다.
      const wanted = extent.length === 0 ? fileSize - start : extent.length;
      const end = Math.min(
        start + wanted,
        fileSize,
        start + HEIF_EXIF_MAX_BYTES - total,
      );
      const part = yield { start, end };
      if (part.length !== end - start) {
        return HEIF_UNREAD;
      }
      parts.push(part);
      total += part.length;
      if (total >= HEIF_EXIF_MAX_BYTES) {
        break;
      }
    }
    payload = concat(parts, total);
  }
  return readExifItem(payload);
}

/**
 * Exif 항목의 본문. 앞 4바이트(큰 끝)는 TIFF 머리까지 건너뛸 길이다.
 * 아이폰은 그 자리에 `Exif\0\0`을 두고 6을 적는다.
 */
function readExifItem(payload: Uint8Array): PhotoMeta {
  if (payload.length < 4) {
    return HEIF_UNREAD;
  }
  const start = 4 + readU32(payload, 0, false);
  if (start + 8 > payload.length) {
    return HEIF_UNREAD;
  }
  return { type: "heif", ...readTiff(payload, start, payload.length) };
}

interface BoxHeader {
  type: string;
  /** 본문이 시작하는 자리 */
  body: number;
  /** 상자 끝(뒤 상자의 자리) */
  end: number;
}

/**
 * `at`의 상자 머리를 읽는다. 크기 1은 뒤 8바이트의 큰 크기, 0은 `limit`까지다.
 * 머리가 잘렸거나 크기가 머리보다 작거나 `limit`를 넘으면 null이다
 */
function readBoxHeader(
  bytes: Uint8Array,
  at: number,
  limit: number,
): BoxHeader | null {
  if (at + 8 > bytes.length) {
    return null;
  }
  const small = readU32(bytes, at, false);
  const type = ascii(bytes, at + 4, 4);
  let body = at + 8;
  let size: number | null = small;
  if (small === 1) {
    size = at + 16 <= bytes.length ? readU64(bytes, at + 8) : null;
    body = at + 16;
  } else if (small === 0) {
    size = limit - at;
  }
  if (type === "uuid") {
    body += 16;
  }
  if (size === null || size < body - at || at + size > limit) {
    return null;
  }
  return { type, body, end: at + size };
}

/** `start`부터 `end`까지 놓인 상자들. 깨진 상자에서 멈춘다 */
function childBoxes(
  bytes: Uint8Array,
  start: number,
  end: number,
): BoxHeader[] {
  const boxes: BoxHeader[] = [];
  let at = start;
  while (at + 8 <= end) {
    const box = readBoxHeader(bytes, at, end);
    if (box === null) {
      break;
    }
    boxes.push(box);
    at = box.end;
  }
  return boxes;
}

type ExifPlace =
  /** 파일 안의 자리들. 이어 붙이면 Exif 항목이다 */
  | { kind: "file"; extents: { start: number; length: number }[] }
  /** 메타 상자의 `idat` 안에 있다 */
  | { kind: "inside"; bytes: Uint8Array };

/**
 * 메타 상자 바이트에서 Exif 항목의 자리를 찾는다. Exif 항목이 없으면 "none",
 * 상자가 깨졌거나 따라갈 수 없는 자리면 null이다
 */
function findExifItem(meta: Uint8Array): ExifPlace | "none" | null {
  const top = readBoxHeader(meta, 0, meta.length);
  if (top === null || top.type !== "meta" || top.body + 4 > top.end) {
    return null;
  }
  // meta는 판 번호와 깃발 4바이트 뒤에 자식 상자가 온다.
  const children = childBoxes(meta, top.body + 4, top.end);
  const iinf = children.find((box) => box.type === "iinf");
  if (!iinf) {
    return null;
  }
  const id = findExifId(meta, iinf);
  if (id === null) {
    return "none";
  }
  const iloc = children.find((box) => box.type === "iloc");
  const location = iloc ? findLocation(meta, iloc, id) : null;
  if (location === null || location.extents.length === 0) {
    return null;
  }
  if (location.method === 0) {
    return {
      kind: "file",
      extents: location.extents.map((extent) => ({
        start: location.base + extent.offset,
        length: extent.length,
      })),
    };
  }
  // 방법 1: 자리는 idat 본문 안에서 센다.
  const idat = children.find((box) => box.type === "idat");
  if (!idat) {
    return null;
  }
  const parts: Uint8Array[] = [];
  let total = 0;
  for (const extent of location.extents) {
    const start = idat.body + location.base + extent.offset;
    const end = extent.length === 0 ? idat.end : start + extent.length;
    if (start > idat.end || end > idat.end) {
      return null;
    }
    parts.push(meta.subarray(start, end));
    total += end - start;
  }
  return { kind: "inside", bytes: concat(parts, total) };
}

/** iinf의 infe들에서 종류가 Exif인 첫 항목의 번호. 보호한 항목은 읽지 않는다 */
function findExifId(meta: Uint8Array, iinf: BoxHeader): number | null {
  if (iinf.body + 4 > iinf.end) {
    return null;
  }
  const version = meta[iinf.body] as number;
  // 항목 수는 판 0이면 2바이트, 아니면 4바이트다. 수 대신 상자를 끝까지 따라간다.
  const first = iinf.body + 4 + (version === 0 ? 2 : 4);
  for (const infe of childBoxes(meta, first, iinf.end)) {
    if (infe.type !== "infe" || infe.body + 4 > infe.end) {
      continue;
    }
    const v = meta[infe.body] as number;
    // 판 0·1에는 항목 종류가 없다.
    if (v < 2) {
      continue;
    }
    const idSize = v === 2 ? 2 : 4;
    const at = infe.body + 4;
    if (at + idSize + 6 > infe.end) {
      continue;
    }
    const id =
      idSize === 2 ? readU16(meta, at, false) : readU32(meta, at, false);
    const protection = readU16(meta, at + idSize, false);
    const itemType = ascii(meta, at + idSize + 2, 4);
    if (itemType === "Exif" && protection === 0) {
      return id;
    }
  }
  return null;
}

interface Location {
  /** 0은 파일 자리, 1은 idat 자리다. 2(다른 항목 안)는 읽지 않는다 */
  method: 0 | 1;
  base: number;
  extents: { offset: number; length: number }[];
}

/** iloc에서 항목 하나의 자리를 읽는다. 판 0·1·2를 읽는다 */
function findLocation(
  meta: Uint8Array,
  iloc: BoxHeader,
  wanted: number,
): Location | null {
  let at = iloc.body;
  const end = iloc.end;
  const need = (size: number) => at + size <= end;
  if (!need(6)) {
    return null;
  }
  const version = meta[at] as number;
  if (version > 2) {
    return null;
  }
  at += 4;
  const sizes = meta[at] as number;
  const more = meta[at + 1] as number;
  at += 2;
  const offsetSize = sizes >> 4;
  const lengthSize = sizes & 0x0f;
  const baseSize = more >> 4;
  const indexSize = version === 0 ? 0 : more & 0x0f;
  if (![offsetSize, lengthSize, baseSize, indexSize].every(isFieldSize)) {
    return null;
  }
  const read = (size: number): number | null => {
    if (!need(size)) {
      return null;
    }
    const value =
      size === 0
        ? 0
        : size === 2
          ? readU16(meta, at, false)
          : size === 4
            ? readU32(meta, at, false)
            : readU64(meta, at);
    at += size;
    return value;
  };

  const count = read(version < 2 ? 2 : 4);
  if (count === null) {
    return null;
  }
  for (let i = 0; i < count; i++) {
    const id = read(version < 2 ? 2 : 4);
    const method = version === 0 ? 0 : read(2);
    const reference = read(2);
    const base = read(baseSize);
    const extentCount = read(2);
    if (
      id === null ||
      method === null ||
      reference === null ||
      base === null ||
      extentCount === null
    ) {
      return null;
    }
    const extents: { offset: number; length: number }[] = [];
    for (let e = 0; e < extentCount; e++) {
      const index = read(indexSize);
      const offset = read(offsetSize);
      const length = read(lengthSize);
      if (index === null || offset === null || length === null) {
        return null;
      }
      extents.push({ offset, length });
    }
    if (id !== wanted) {
      continue;
    }
    // 다른 파일을 가리키거나(reference) 다른 항목 안이면 따라가지 않는다.
    const kind = method & 0x0f;
    if (
      reference !== 0 ||
      (kind !== 0 && kind !== 1) ||
      extents.length > HEIF_EXTENT_MAX
    ) {
      return null;
    }
    return { method: kind, base, extents };
  }
  return null;
}

/** iloc의 크기 칸은 0, 4, 8바이트다 */
function isFieldSize(size: number): boolean {
  return size === 0 || size === 4 || size === 8;
}

function concat(parts: Uint8Array[], total: number): Uint8Array {
  if (parts.length === 1) {
    return parts[0] as Uint8Array;
  }
  const joined = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  return joined;
}

/**
 * JPEG 표시들을 따라가며 `Exif\0\0`로 시작하는 APP1을 찾는다. TIFF 머리의 자리와 조각 끝을 돌려준다.
 * 사진 자료(SOS)나 끝(EOI)에 닿으면 멈춘다.
 */
function findExif(bytes: Uint8Array): { start: number; end: number } | null {
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) {
      return null;
    }
    const marker = bytes[at + 1] as number;
    if (marker === 0xff) {
      at += 1; // 채우는 바이트
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) {
      return null;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2; // 길이가 없는 표시
      continue;
    }
    const length = readU16(bytes, at + 2, false);
    if (length < 2) {
      return null;
    }
    const body = at + 4;
    const end = Math.min(bytes.length, at + 2 + length);
    if (
      marker === 0xe1 &&
      end - body >= 14 &&
      ascii(bytes, body, 6) === "Exif\0\0"
    ) {
      return { start: body + 6, end };
    }
    at += 2 + length;
  }
  return null;
}

/** TIFF 머리부터 IFD0, Exif IFD, GPS IFD를 읽는다 */
function readTiff(
  bytes: Uint8Array,
  start: number,
  end: number,
): { position: LatLng | null; takenAt: string | null } {
  const none = { position: null, takenAt: null };
  const order = ascii(bytes, start, 2);
  if (order !== "II" && order !== "MM") {
    return none;
  }
  const reader = createReader(bytes, start, end, order === "II");
  if (reader.u16(2) !== 42) {
    return none;
  }
  const ifd0 = readIfd(reader, reader.u32(4));
  const exifIfd = pointer(reader, ifd0.get(TAG_EXIF_IFD));
  const gpsIfd = pointer(reader, ifd0.get(TAG_GPS_IFD));

  const original = exifIfd
    ? readDate(reader, exifIfd.get(TAG_DATE_TIME_ORIGINAL))
    : null;
  const takenAt = original ?? readDate(reader, ifd0.get(TAG_DATE_TIME));
  return { position: gpsIfd ? readGps(reader, gpsIfd) : null, takenAt };
}

/** TIFF 안을 읽는다. 자리는 모두 TIFF 머리에서 센다. 조각 밖이면 null이다 */
interface Reader {
  u16: (offset: number) => number | null;
  u32: (offset: number) => number | null;
  text: (offset: number, length: number) => string | null;
}

function createReader(
  bytes: Uint8Array,
  start: number,
  end: number,
  little: boolean,
): Reader {
  const inside = (offset: number, size: number) =>
    offset >= 0 && start + offset + size <= end;
  return {
    u16: (offset) =>
      inside(offset, 2) ? readU16(bytes, start + offset, little) : null,
    u32: (offset) =>
      inside(offset, 4) ? readU32(bytes, start + offset, little) : null,
    text: (offset, length) =>
      inside(offset, length) ? ascii(bytes, start + offset, length) : null,
  };
}

/** IFD 항목 하나 */
interface Entry {
  type: number;
  count: number;
  /** 값이 놓인 곳. 4바이트 안이면 항목 안, 넘으면 항목이 가리키는 곳이다 */
  at: number;
}

/** 한 IFD의 항목들. 같은 태그가 두 번 나오면 앞의 것을 쓴다 */
function readIfd(reader: Reader, offset: number | null): Map<number, Entry> {
  const entries = new Map<number, Entry>();
  const count = offset === null ? null : reader.u16(offset);
  if (offset === null || count === null) {
    return entries;
  }
  for (let i = 0; i < count; i++) {
    const entry = offset + 2 + i * 12;
    const tag = reader.u16(entry);
    const type = reader.u16(entry + 2);
    const n = reader.u32(entry + 4);
    if (tag === null || type === null || n === null) {
      break;
    }
    const size = TYPE_SIZES[type];
    if (size === undefined || entries.has(tag)) {
      continue;
    }
    const at = size * n <= 4 ? entry + 8 : reader.u32(entry + 8);
    if (at !== null) {
      entries.set(tag, { type, count: n, at });
    }
  }
  return entries;
}

/** 다른 IFD를 가리키는 항목을 따라간다 */
function pointer(
  reader: Reader,
  entry: Entry | undefined,
): Map<number, Entry> | null {
  if (!entry || entry.count !== 1) {
    return null;
  }
  const offset =
    entry.type === TYPE_LONG
      ? reader.u32(entry.at)
      : entry.type === TYPE_SHORT
        ? reader.u16(entry.at)
        : null;
  // 0은 TIFF 머리 자리라 IFD가 될 수 없다. 비워 둔 값으로 본다.
  return offset === null || offset === 0 ? null : readIfd(reader, offset);
}

/** EXIF 날짜 `YYYY:MM:DD HH:MM:SS` → `YYYY-MM-DDTHH:MM:SS`. 사진기의 시각이라 시간대가 없다 */
function readDate(reader: Reader, entry: Entry | undefined): string | null {
  if (!entry || entry.type !== TYPE_ASCII || entry.count < 19) {
    return null;
  }
  const text = reader.text(entry.at, 19);
  const match = text?.match(
    /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/,
  );
  if (!match) {
    return null;
  }
  const [, y, mo, d, h, mi, s] = match.map(Number);
  if (
    y === undefined ||
    y < 1900 ||
    mo === undefined ||
    mo < 1 ||
    mo > 12 ||
    d === undefined ||
    d < 1 ||
    d > 31 ||
    (h ?? 99) > 23 ||
    (mi ?? 99) > 59 ||
    (s ?? 99) > 60
  ) {
    return null; // 0000:00:00 처럼 비워 둔 값
  }
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}`;
}

function readGps(reader: Reader, gps: Map<number, Entry>): LatLng | null {
  const latRef = refLetter(reader, gps.get(TAG_GPS_LAT_REF));
  const lngRef = refLetter(reader, gps.get(TAG_GPS_LNG_REF));
  const lat = degrees(reader, gps.get(TAG_GPS_LAT));
  const lng = degrees(reader, gps.get(TAG_GPS_LNG));
  if (
    lat === null ||
    lng === null ||
    (latRef !== "N" && latRef !== "S") ||
    (lngRef !== "E" && lngRef !== "W")
  ) {
    return null;
  }
  const position = {
    lat: latRef === "S" ? -lat : lat,
    lng: lngRef === "W" ? -lng : lng,
  };
  // 위치를 못 잡은 사진기가 0, 0을 쓰기도 한다.
  if (!isLatLng(position) || (position.lat === 0 && position.lng === 0)) {
    return null;
  }
  return position;
}

function refLetter(reader: Reader, entry: Entry | undefined): string | null {
  if (!entry || entry.type !== TYPE_ASCII || entry.count < 1) {
    return null;
  }
  return reader.text(entry.at, 1);
}

/** 도·분·초 유리수 셋 → 도 */
function degrees(reader: Reader, entry: Entry | undefined): number | null {
  if (!entry || entry.type !== TYPE_RATIONAL || entry.count < 3) {
    return null;
  }
  const parts: number[] = [];
  for (let i = 0; i < 3; i++) {
    const top = reader.u32(entry.at + i * 8);
    const bottom = reader.u32(entry.at + i * 8 + 4);
    if (top === null || bottom === null || bottom === 0) {
      return null;
    }
    parts.push(top / bottom);
  }
  const [d, m, s] = parts as [number, number, number];
  if (m >= 60 || s >= 60) {
    return null;
  }
  return d + m / 60 + s / 3600;
}

function ascii(bytes: Uint8Array, at: number, length: number): string {
  let text = "";
  for (let i = 0; i < length && at + i < bytes.length; i++) {
    text += String.fromCharCode(bytes[at + i] as number);
  }
  return text;
}

function readU16(bytes: Uint8Array, at: number, little: boolean): number {
  const a = bytes[at] ?? 0;
  const b = bytes[at + 1] ?? 0;
  return little ? a | (b << 8) : (a << 8) | b;
}

/** 큰 끝 8바이트. 안전한 정수를 넘으면 null이다 */
function readU64(bytes: Uint8Array, at: number): number | null {
  const high = readU32(bytes, at, false);
  const low = readU32(bytes, at + 4, false);
  const value = high * 0x1_0000_0000 + low;
  return Number.isSafeInteger(value) ? value : null;
}

function readU32(bytes: Uint8Array, at: number, little: boolean): number {
  const a = bytes[at] ?? 0;
  const b = bytes[at + 1] ?? 0;
  const c = bytes[at + 2] ?? 0;
  const d = bytes[at + 3] ?? 0;
  return little
    ? (a | (b << 8) | (c << 16) | (d << 24)) >>> 0
    : ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

/** 원래 파일의 `[start, end)` 바이트를 준다. 그만큼 없으면 짧게 준다 */
export type ReadBytes = (start: number, end: number) => Promise<Uint8Array>;

/**
 * 파일의 앞부분으로 형식과 위치를 본다. HEIF면 메타 상자와 Exif 자리만 더 읽는다.
 * 파일을 통째로 읽지 않는다. 읽기에 실패하면 알 수 없는 형식이다.
 * `size`는 원래 파일의 크기다. 공유받은 사진은 조각만 있어도 원래 크기로 읽는다(결정 0083)
 */
export async function readPhotoBytes(
  size: number,
  read: ReadBytes,
): Promise<PhotoMeta> {
  try {
    // 파일이 더 짧으면 짧게 온다.
    const head = await read(0, PHOTO_HEAD_BYTES);
    if (isJpeg(head)) {
      return readJpeg(head);
    }
    if (!isHeif(head)) {
      return { type: "unknown" };
    }
    const steps = heifSteps(size);
    let step = steps.next();
    while (!step.done) {
      const { start, end } = step.value;
      const part =
        end <= head.length ? head.subarray(start, end) : await read(start, end);
      step = steps.next(part);
    }
    return step.value;
  } catch {
    return { type: "unknown" };
  }
}

/** 고른 파일에서 위치를 읽는다. `readPhotoBytes`를 본다 */
export function readPhotoFile(file: Blob): Promise<PhotoMeta> {
  return readPhotoBytes(
    file.size,
    async (start, end) =>
      new Uint8Array(await file.slice(start, end).arrayBuffer()),
  );
}
