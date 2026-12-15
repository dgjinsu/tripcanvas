// 핀 페이지 머리에 보여 주는 장소 정보. 모두 그 화면의 메모리에 있는 값으로 그때그때 만든다.
// 카카오에서 찾은 값이라 페이지 문서에 쓰지 않는다(결정 0007, 0028).
import type { Place } from "../api/endpoints";
import { isWebUrl, type Pin } from "../collab/pins";

/**
 * 카카오맵 링크. 카카오 핀은 장소 페이지, 직접 핀은 찍은 자리를 카카오맵에 띄운다.
 * 위치가 없는 직접 핀은 null이다.
 */
export function kakaoMapLink(
  pin: Pin,
  place: Place | null,
  label: string,
): string | null {
  if (pin.kind === "kakao") {
    return isWebUrl(place?.placeUrl)
      ? place.placeUrl
      : `https://place.map.kakao.com/${encodeURIComponent(pin.kakao.placeId)}`;
  }
  if (!pin.position) {
    return null;
  }
  // 카카오맵 링크 주소는 이름과 좌표를 쉼표로 나눈다. 이름의 쉼표는 띄어쓰기로 바꾼다.
  const name = encodeURIComponent(label.replaceAll(",", " "));
  return `https://map.kakao.com/link/map/${name},${String(pin.position.lat)},${String(pin.position.lng)}`;
}

/** 전화 걸기 링크. 숫자가 없으면 null이다. 숫자, +, - 말고는 뺀다 */
export function phoneHref(phone: string | null): string | null {
  if (phone === null || !/\d/.test(phone)) {
    return null;
  }
  return `tel:${phone.replace(/[^\d+-]/g, "")}`;
}
