# 0016. 핀 필드와 접속 상태 모양을 정하고, 장소 검색은 참여자 토큰으로 부른다

- 상태: 결정. 일부가 [0017](0017-read-every-pin-map-and-undo-one-step.md), [0018](0018-presence-pointer-fields-sent-together.md), [0019](0019-viewport-not-sent-until-follow.md), [0020](0020-same-kakao-place-tries-every-query.md), [0021](0021-confirm-picks-day-stops-keyed-by-pin.md), [0024](0024-paste-candidates-query-links-and-duplicates.md), [0033](0033-trip-period-edit-keeps-day-numbers.md), [0040](0040-nearby-search-region-in-pin-query.md), [0048](0048-follow-sends-why-map-moved.md)로 바뀜
- 날짜: 2026-12-14

## 배경

M3에서 장소 검색 API, 핀 데이터, 지도와 커서를 따로 만든다. 세 쪽이 같은 이름과 모양을 써야 합쳤을 때 맞물린다. 아래를 정해야 했다.

- `pins` 맵에 넣는 핀 필드의 이름과 모양.
- 되돌리기가 내 변경만 되돌리게 하는 방법.
- 접속 상태(awareness)에 싣는 값의 이름과 모양.
- 지도 어댑터와 검색 어댑터가 화면에 내놓는 것.
- 장소 검색과 좌표로 주소 찾기 API.

개념은 [realtime.md](../realtime.md)에, 카카오 장소 정보를 저장하는 범위는 [결정 0007](0007-kakao-place-store-id-only.md)에 있다. 이 기록은 그것을 코드 이름으로 옮긴다.

## 결정

### 핀 (`pins` 맵)

- 키는 핀 id다. 만드는 브라우저가 `crypto.randomUUID()`로 짓는다.
- 값은 핀마다 `Y.Map` 하나다. 핀을 만드는 사람이 새 id로 한 트랜잭션에서 만든다. 이미 있는 핀에 중첩 맵을 새로 넣지 않는다.
- 필드는 아래와 같다. 필드 하나가 한 키다.

  | 필드 | 모양 | 뜻 | 쓰기 시작 |
  | --- | --- | --- | --- |
  | `kakao` | `{ placeId: string, query: string }` | 카카오 연결. 카카오 핀에만 있다 | M3 |
  | `position` | `{ lat: number, lng: number }` | 사람이 찍은 위치. 직접 핀에만 있다 | M3 |
  | `name` | `string` | 사람이 쓴 이름. 비면 키를 지운다 | M3 |
  | `category` | `"lodging"`, `"food"`, `"cafe"`, `"sight"`, `"transport"`, `"other"` | 사람이 고른 카테고리 | M3 |
  | `createdBy` | `string` | 만든 참여자 id | M3 |
  | `createdAt` | `number` | 만든 시각(밀리초). 목록 정렬에 쓴다 | M3 |
  | `memo` | `string` | 한 줄 메모. 비면 키를 지운다 | M3 |
  | `confirmed` | `{ by: string, at: number }` | 확정한 사람과 시각. 없으면 후보다 | M4 |
  | `sourceUrl` | `string` | 붙여 넣은 원본 링크 | M4 |
  | `imageUrl` | `string` | 링크 미리보기 사진 주소 | M4 |
  | `pricePerNight` | `number` | 1박 가격(원). 0부터 1억까지의 정수다([결정 0026](0026-lodging-nights-value-and-read-rules.md)) | M4 |

- `kakao`, `position`, `confirmed`는 객체 하나로 통째로 쓴다. 안의 값을 따로 고치지 않는다.
- 카카오 핀과 직접 핀은 필드로 가른다. `kakao`가 있으면 카카오 핀이다. 없고 `position`이 있으면 직접 핀이다. 둘 다 없으면 읽는 쪽이 건너뛴다.
- `kakao.query`는 사람이 친 검색어 그대로다. 앞뒤 공백만 지운다.
- 만들 때 `category`를 꼭 쓴다. 사람이 고르지 않았으면 `"other"`다. 읽는 쪽은 모르는 값을 `"other"`로 본다.
- `name`, `memo`, `kakao.query`는 앞뒤 공백을 지우고 100자까지 받는다.
- 위치가 범위(위도 -90~90, 경도 -180~180)를 벗어나거나 숫자가 아니면 쓰지 않는다. 읽는 쪽도 건너뛴다.
- 없는 핀을 고치는 함수는 아무것도 하지 않는다. 다른 사람이 막 지운 핀일 수 있다.

### 다른 맵의 핀 id

- `stops`와 `lodging`의 값에는 핀 id를 `pinId`로 둔다. 나머지 필드 이름은 M4와 M6에서 정한다. `lodging`의 값은 `{ pinId, by, at }`다([결정 0026](0026-lodging-nights-value-and-read-rules.md)).
- `votes`의 키는 `{핀 id}:{참여자 id}`다. 값은 투표 시각(밀리초)이다.
- `lodging`의 키는 밤 번호를 문자열로 쓴 것이다(`"1"`, `"2"`).
- 핀을 지우는 함수는 한 트랜잭션에서 `pins`의 그 핀, `pinId`가 같은 `stops`와 `lodging` 항목, 키가 `{핀 id}:`로 시작하는 `votes`를 지운다.

### 되돌리기

- 화면은 여행 문서마다 `Y.UndoManager` 하나를 만든다. 범위는 `pins`, `stops`, `votes`, `lodging` 네 맵이다.
- 문서를 쓰는 함수는 모두 `origin`을 받아 `doc.transact(fn, origin)`으로 쓴다.
- 화면은 기기마다 출처 값 하나를 만들어 모든 쓰기에 넘기고, 그 값만 `trackedOrigins`에 넣는다. 실시간 서버와 IndexedDB에서 온 변경은 다른 출처라서 되돌리기에 들어가지 않는다.
- 사용자 동작 하나가 되돌리기 한 단계다. 연달아 한 동작을 묶지 않는다(`captureTimeout: 0`).
- 단축키는 `Ctrl+Z`(맥은 `Cmd+Z`)와 `Ctrl+Shift+Z`(맥은 `Cmd+Shift+Z`)다. 입력칸에 글을 쓰는 중에는 입력칸의 되돌리기를 쓴다.

### 접속 상태

필드마다 Hocuspocus 공급자의 `setAwarenessField(이름, 값)`으로 보낸다.

| 필드 | 모양 | 보내는 때 |
| --- | --- | --- |
| `participant` | `{ id: string, nickname: string, color: string }` | 연결할 때 한 번 |
| `cursor` | `{ lat: number, lng: number, t: number }` 또는 `null` | 포인터가 움직이거나 지도가 움직일 때. 초당 최대 20번. 지도 밖이면 `null`([결정 0011](0011-cursor-layer-redrawn-every-frame.md)) |
| `viewport` | `[LatLng, LatLng, LatLng, LatLng]` | 지도가 멈출 때. 왼쪽 위부터 시계 방향이다 |
| `selection` | 핀 id 또는 `null` | 핀을 고르거나 놓을 때 |
| `drag` | `{ pinId: string, lat: number, lng: number }` 또는 `null` | 직접 핀을 끄는 동안. 초당 최대 20번. 손을 떼면 `null` |
| `tripRevision` | `number`(밀리초) | 여행 제목, 기간, 지역을 고쳐 저장한 뒤 한 번([결정 0033](0033-trip-period-edit-keeps-day-numbers.md)) |

- `LatLng`은 `{ lat: number, lng: number }`다.
- `t`는 보낸 시각(밀리초)이다.
- 받는 쪽은 모양이 틀린 필드를 없는 것으로 본다.
- 아바타는 `participant.id`로 묶어 한 사람을 한 번만 보여 준다([결정 0009](0009-guest-rejoin-by-picking-name.md)). 커서는 기기마다 따로 그린다.
- `drag`가 있는 핀은 문서의 `position` 대신 `drag`의 위치에 흐리게 그린다. `drag`가 `null`이 되거나 그 기기가 나가면 문서의 위치로 돌아간다.
- `viewport`는 따라가기(2단계)에 쓴다. M3에서는 보내기만 하고 그리지 않는다.
- 동선 항목을 끄는 동안의 값은 M6에서 정한다.

### 지도 어댑터

화면은 카카오 SDK를 직접 부르지 않는다([결정 0004](0004-kakao-map-behind-adapter.md)). 어댑터는 M1 데모의 인터페이스에서 시작해 아래를 내놓는다.

| 이름 | 하는 일 |
| --- | --- |
| `toLatLng(point)`, `toPoint(latlng)` | 지도 상자 안 화면 좌표와 위도·경도를 바꾼다 |
| `getView()`, `getCorners()` | 중심과 확대 레벨, 네 꼭짓점을 돌려준다 |
| `panTo(latlng)`, `setView(center, level)`, `fitBounds(latlngs)` | 지도를 옮긴다 |
| `onViewChange(cb)`, `onIdle(cb)` | 지도가 움직일 때, 멈췄을 때 부른다. 끄는 함수를 돌려준다 |
| `onContextMenu(cb)` | 우클릭하거나 길게 누르면(500ms) 그 자리의 위도·경도를 넘긴다 |
| `addMarker(element, latlng)` | 지도가 위치를 맞춰 주는 요소를 얹는다. `setPosition`, `remove`를 돌려준다 |
| `setDraggable(enabled)` | 핀을 끄는 동안 지도 끌기를 막는다 |

- 핀은 `addMarker`로 그린다. 커서는 지도 위 별도 층에 그린다([결정 0011](0011-cursor-layer-redrawn-every-frame.md)).
- 처음 지도 중심은 서울시청, 레벨 7이다. 그리기 가능한 핀이 있으면 그 핀들이 다 보이게 맞춘다.

### 검색 어댑터

| 이름 | 하는 일 |
| --- | --- |
| `searchPlaces(query, page)` | `GET /api/places/search`를 부른다 |
| `addressAt(latlng)` | `GET /api/places/address`를 부른다 |
| `resolveKakaoPin({ placeId, query })` | 검색어로 1~3쪽을 차례로 찾아 같은 장소 id를 돌려준다. 못 찾으면 `null`이다 |

- 검색은 검색어로만 한다. 지도 위치로 좁히지 않는다. 다시 찾을 때 같은 조건으로 찾아야 해서다.
- 입력하는 대로 찾되, 입력이 멈추고 300ms 뒤에 부른다.
- 찾은 장소는 화면 메모리의 `Map`에 장소 id로 둔다. 같은 검색어는 한 화면에서 한 번만 부른다. 화면을 닫으면 버린다.
- 다시 찾기는 동시에 4개까지만 부른다. 지금은 6개다([결정 0046](0046-fit-known-pins-first-when-many-places.md)).
- 검색 결과 목록 아래에 "장소 검색: 카카오맵 오픈 API"를 적는다.

### 장소 API

둘 다 참여자 토큰(`Authorization: Bearer`)으로 부른다. 편집과 보기 권한 모두 부를 수 있다. 보기 권한도 카카오 핀을 그리려면 다시 찾아야 한다.

| 요청 | 응답 |
| --- | --- |
| `GET /api/places/search?query={검색어}&page={1~3}` | `{ "places": [ 장소 ], "isEnd": boolean }` |
| `GET /api/places/address?lat={위도}&lng={경도}` | `{ "address": string 또는 null, "roadAddress": string 또는 null }` |

- 장소는 `{ "placeId", "name", "category", "address", "roadAddress", "phone", "lat", "lng", "placeUrl" }`다. 빈 문자열은 `null`로 바꾼다. `lat`과 `lng`은 숫자다.
- 검색은 카카오 키워드 검색을 `size=15`, `sort=accuracy`로 부른다. 주소 찾기는 카카오 좌표→주소 변환을 부른다.
- `query`는 앞뒤 공백을 지우고 1~100자다. `page`는 1~3이고 없으면 1이다. 위도와 경도는 범위 안의 숫자다. 어기면 400 `VALIDATION`이다.
- 바다처럼 주소가 없는 좌표는 200에 두 값 모두 `null`이다.
- 카카오가 실패하거나 3초 안에 답하지 않으면 502 `KAKAO_UNAVAILABLE`이다. 한도를 넘은 경우도 같다.
- 응답을 캐시하지 않는다. 카카오 응답과 키를 로그에 남기지 않는다.

## 이유

- 필드를 한 키씩 두면 한 사람이 이름을 고치는 동안 다른 사람이 핀을 옮겨도 둘 다 남는다.
- 핀 종류를 필드로 따로 적으면 종류와 필드가 어긋날 수 있다. 한 사실은 한 키에만 쓴다.
- `UndoManager`의 `trackedOrigins`는 Yjs가 "내 변경만 되돌리기"를 위해 둔 기능이다. 기기마다 출처가 달라서 같은 참여자라도 기기마다 따로 되돌린다.
- 남의 변경이 더 나중이면 Yjs 되돌리기는 그 값을 덮지 않는다. 그래서 핀 이동을 되돌려도 남이 옮긴 위치를 지우지 않는다. 2026-12-14에 yjs 13으로 문서 두 개를 만들어 확인했다.
- 보기 권한도 지도를 봐야 하므로 장소 API를 세션이 아니라 참여자 토큰으로 연다.
- 버린 선택지: 지도 영역 안으로 좁혀 검색한다. 다시 찾을 때 그 영역을 알 수 없어 같은 장소가 안 나올 수 있다.
- 버린 선택지: 핀도 커서처럼 별도 층에 그린다. 핀은 수백 개일 수 있고 매 프레임 다시 계산할 이유가 적다. 확대하는 동안 잠깐 숨는 것은 받아들인다.
- 버린 선택지: 접속 상태 전체를 한 객체로 보낸다. 커서가 움직일 때마다 참여자 정보까지 다시 보내게 된다.

## 감수하는 것

- 검색을 지도 위치로 좁히지 않아서, 사람이 지역 이름을 함께 쳐야 원하는 곳이 잘 나온다.
- 두 사람이 같은 장소를 동시에 넣으면 같은 장소 id의 핀이 둘 생긴다. 한쪽을 지운다.
- 장소 API는 토큰만 있으면 여행과 상관없이 부를 수 있다. 호출 수 제한은 두지 않고 Grafana로 본다(M6).
- 다시 찾기 한 번에 카카오 호출이 최대 3건이다. 4쪽 이후로 밀려난 장소는 "위치를 찾지 못함"이 된다.
- 핀 만들기를 되돌리면 핀이 통째로 지워진다. 그사이 다른 사람이 고친 이름과 메모도 함께 사라진다.
