import type { KeyValueStorage } from "../auth/tokenStorage";
import {
  documentDatabaseName,
  localDatabaseName,
} from "../realtime/tripConnection";
import { pageDocumentPrefix } from "../trip/links";
import { forgetSavedTrip } from "./savedTrips";

// 이 기기의 여행 저장본을 지운다(결정 0077). 로그아웃과 여행 지우기 때 부른다.
// 같은 기기를 다른 사람이 쓸 때 여행 내용이 남지 않게 한다.

export interface DeviceStores {
  storage: KeyValueStorage;
  /** 없는 브라우저(jsdom)면 null이다 */
  databases: Pick<IDBFactory, "deleteDatabase" | "databases"> | null;
}

export function browserStores(): DeviceStores {
  return {
    storage: localStorage,
    databases: typeof indexedDB === "undefined" ? null : indexedDB,
  };
}

/**
 * 여행 정보 저장본과 여행 문서·핀 페이지의 기기 저장본을 지운다.
 * 연결이 열려 있으면 IndexedDB는 닫힐 때까지 기다렸다가 지운다.
 */
export async function forgetTripOnDevice(
  tripId: string,
  { storage, databases }: DeviceStores = browserStores(),
): Promise<void> {
  forgetSavedTrip(storage, tripId);
  if (databases === null) {
    return;
  }
  const names = [localDatabaseName(tripId)];
  // 핀 페이지는 핀마다 하나씩이다. 이름 목록을 주지 않는 브라우저에서는 여행 문서만 지운다.
  try {
    const prefix = documentDatabaseName(pageDocumentPrefix(tripId));
    for (const { name } of await databases.databases()) {
      if (name?.startsWith(prefix)) {
        names.push(name);
      }
    }
  } catch {
    // 목록을 받지 못했다. 여행 문서만 지운다.
  }
  for (const name of names) {
    databases.deleteDatabase(name);
  }
}
