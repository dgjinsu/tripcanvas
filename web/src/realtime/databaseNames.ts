import { tripDocumentName } from "../trip/links";

// 기기 저장본(IndexedDB)의 이름. 저장본을 지우는 코드(offline/forgetTrip.ts)가 연결 코드와 Yjs를 가져오지 않게 따로 둔다(결정 0110).

/** IndexedDB 이름. 같은 기기의 다른 사이트 자료와 섞이지 않게 앞에 서비스 이름을 붙인다. */
export function localDatabaseName(tripId: string): string {
  return documentDatabaseName(tripDocumentName(tripId));
}

/** 문서 이름으로 짓는 IndexedDB 이름. 핀 페이지는 `tripcanvas.page:{여행 id}:{핀 id}`다. */
export function documentDatabaseName(name: string): string {
  return `tripcanvas.${name}`;
}
