// 사진 파일의 앞부분에서 찍은 위치와 찍은 시각만 읽는다(결정 0076).
// 사진은 서버로 보내지 않는다. 브라우저 안에서 앞 256KB만 읽고 버린다.
// React, DOM, Yjs를 가져오지 않는 순수 함수다. 읽을 수 없는 값은 던지지 않고 없는 것으로 본다.
import { isLatLng, type LatLng } from "../geo/latLng";

/** 읽는 앞부분 크기. JPEG의 EXIF(APP1)는 64KB를 넘지 않고 파일 앞쪽에 있다 */
export const PHOTO_HEAD_BYTES = 256 * 1024;

export type PhotoMeta =
  /** JPEG다. 위치나 시각이 없으면 null이다 */
  | { type: "jpeg"; position: LatLng | null; takenAt: string | null }
  /** HEIC·HEIF·AVIF다. 아직 읽지 않는다 */
  | { type: "heic" }
  /** 그 밖의 형식이거나 깨진 파일이다 */
  | { type: "unknown" };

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

/** 파일 앞부분으로 형식을 보고, JPEG면 EXIF의 위치와 찍은 시각을 읽는다 */
export function readPhotoMeta(bytes: Uint8Array): PhotoMeta {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    const tiff = findExif(bytes);
    if (tiff === null) {
      return { type: "jpeg", position: null, takenAt: null };
    }
    return { type: "jpeg", ...readTiff(bytes, tiff.start, tiff.end) };
  }
  if (isHeif(bytes)) {
    return { type: "heic" };
  }
  return { type: "unknown" };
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

function readU32(bytes: Uint8Array, at: number, little: boolean): number {
  const a = bytes[at] ?? 0;
  const b = bytes[at + 1] ?? 0;
  const c = bytes[at + 2] ?? 0;
  const d = bytes[at + 3] ?? 0;
  return little
    ? (a | (b << 8) | (c << 16) | (d << 24)) >>> 0
    : ((a << 24) | (b << 16) | (c << 8) | d) >>> 0;
}

/** 파일의 앞부분만 읽어 형식과 위치를 본다. 읽기에 실패하면 알 수 없는 형식이다 */
export async function readPhotoFile(file: Blob): Promise<PhotoMeta> {
  try {
    const buffer = await file.slice(0, PHOTO_HEAD_BYTES).arrayBuffer();
    return readPhotoMeta(new Uint8Array(buffer));
  } catch {
    return { type: "unknown" };
  }
}
