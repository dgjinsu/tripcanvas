# 0087. 해외 여행의 지도는 MapLibre와 OpenFreeMap, 장소 검색은 API 서버가 부르는 Photon(OpenStreetMap)이다

- 상태: 결정. 한국어 검색은 [0096](0096-korean-overseas-search-nominatim.md)이 Nominatim으로 더했다
- 날짜: 2026-12-21

## 배경

2026-12-21에 해외 여행도 지원하기로 했다. 카카오맵은 국내 전용이다. 해외 여행에는 다른 지도와 장소 검색이 필요하다. [결정 0004](0004-kakao-map-behind-adapter.md)가 지도(`MapView`)와 검색(`PlaceSearch`)을 어댑터로 감싸 둔 자리다.

고르는 기준은 다섯 가지였다.

- 장소의 이름과 위치를 Yjs 문서에 둘 수 있나. 카카오는 장소 id만 된다([결정 0007](0007-kakao-place-store-id-only.md)). 그래서 핀마다 볼 때마다 다시 찾는다.
- 검색 결과를 우리 지도 위에 그려도 되나.
- 키, 새 계정, 결제 수단이 필요한가.
- 호출 한도가 혼자 운영하는 서비스에 맞나.
- 브라우저에 비밀 키를 두지 않을 수 있나.

## 확인한 것

아래 문서는 모두 2026-12-21에 읽었다.

| 후보 | 문서 | 본 것 |
| --- | --- | --- |
| OpenFreeMap | https://openfreemap.org, https://openfreemap.org/tos/ | 키, 가입, 쿠키, 호출 한도가 없다. 출처 표시가 있어야 하고 MapLibre는 스타일에서 읽어 저절로 붙인다. 보증 없이 그대로 준다 |
| MapLibre GL JS | https://github.com/maplibre/maplibre-gl-js | BSD-3 라이선스. 벡터 타일을 WebGL로 그린다 |
| Photon (komoot) | https://github.com/komoot/photon, https://photon.komoot.io, `docs/api-v1.md` | 공개 서버는 "아주 가끔 찾는 정도"까지 쓰라고 한다. 그보다 많으면 직접 띄우라고 한다. 지나치게 쓰면 느리게 하거나 막는다. 가용성 보증이 없다. Apache-2.0. `lat`·`lon`·`zoom`으로 가까운 곳을 먼저 준다. 결과에 `osm_type`·`osm_id`가 있다. `lang`은 하나만 받는다 |
| OpenStreetMap 데이터 | https://www.openstreetmap.org/copyright | ODbL. 출처("© OpenStreetMap 기여자")를 적으면 이름과 좌표를 저장하고 다시 내줘도 된다 |
| Google Places | https://developers.google.com/maps/documentation/places/web-service/policies, Maps Service Terms | 장소 id만 영구 저장된다. 좌표는 30일까지 잠깐 둘 수 있다. 이름과 주소를 복사해 저장하면 안 된다. 결과를 지도에 그리려면 구글 지도여야 한다. 결제 계정이 있어야 한다. Text Search Pro는 한 달 5,000건까지 무료이고 그 뒤 1,000건에 32달러다 |
| Foursquare Places | https://foursquare.com/legal/terms/apilicenseagreement, https://docs.foursquare.com/fsq-developers-places/reference/usage-guidelines | 종량제는 `fsq_place_id`만 저장된다. 이름, 좌표, 주소는 캐시도 안 된다. "Powered by Foursquare"를 보여야 한다. 계정이 필요하다 |
| Nominatim (OSMF 공개 서버) | https://operations.osmfoundation.org/policies/nominatim/ | 초당 1건까지다. 글자를 칠 때마다 찾는 자동 완성은 허락하지 않는다 |
| Geoapify | https://www.geoapify.com/terms-and-conditions | 키와 계정이 필요하다. OSM 출처와 무료 요금제의 Geoapify 표시가 있어야 한다. 결과 저장은 약관에 없다 |

## 결정

- **지도는 MapLibre GL JS(6.23.0)로 OpenFreeMap의 `liberty` 스타일을 그린다.** 키가 없다. 출처 표시는 MapLibre가 지도 오른쪽 아래에 접어서 붙인다.
- 지도 구현은 `web/src/map/worldMapView.ts` 하나다. 화면은 지금처럼 `MapView`만 쓴다. 레벨은 `20 - 확대`로 바꾼다. 카카오 레벨 3이 확대 17쯤이라 화면 코드의 레벨 상수를 그대로 쓴다.
- MapLibre는 해외 여행을 열 때만 불러온다(`loadWorldMap.ts`). 국내 여행의 첫 화면에는 실리지 않는다.
- 지도 글자는 한국어 이름(`name:ko`)이 있으면 그것을, 없으면 현지 이름을 쓴다.
- 지도는 돌리거나 눕히지 않는다. 네 꼭짓점과 커서 자리가 카카오처럼 남북으로 곧다. 지도는 키를 듣지 않는다. 한 글자 단축키([결정 0057](0057-single-key-shortcuts.md))와 겹친다.
- **장소 검색은 Photon이다. API 서버가 대신 부른다.** 새 요청은 `GET /api/places/world/search`와 `GET /api/places/world/address`다. 참여자 토큰으로 부른다.
- Photon 주소는 환경 변수 `PHOTON_URL`이다. 기본값은 공개 서버 `https://photon.komoot.io`다. 비우면 해외 검색을 끈다. 그때 두 요청은 502 `WORLD_SEARCH_UNAVAILABLE`이고 서버는 뜬다.
- 검색은 15개를 `lang=en`으로 받는다. 여행 나라의 결과를 앞에 둔다. 한 쪽뿐이다.
- 응답에서 OSM id(`node/123`, `way/123`, `relation/123`), 이름, 카테고리(한국어로 옮긴 OSM 태그), 주소, 좌표, 나라 코드만 옮긴다. 이름이 없으면 거리 이름을 쓴다. OSM id나 좌표가 없는 결과는 버린다.
- API 서버는 Photon 응답을 저장하지 않는다. 로그에는 상태 코드나 예외 종류만 남긴다. 검색어를 남기지 않는다.
- 호출 제한 묶음 `world-places`를 새로 둔다. 사람마다 300번, 1분에 2번씩, 주소마다 600번, 1분에 5번씩이다. 공개 서버에 부담을 덜 주려고 카카오(`places`)보다 훨씬 작게 잡았다.
- 출처는 검색 결과 아래에 "장소 검색: Photon · © OpenStreetMap 기여자"로 적는다.

## 이유

- OpenStreetMap만 이름과 좌표를 Yjs 문서에 둘 수 있다. 그래서 해외 핀은 카카오 핀처럼 볼 때마다 다시 찾지 않는다. 직접 핀처럼 위치와 이름을 바로 쓴다([결정 0088](0088-trip-country-and-osm-pins.md)). 여행을 열 때 검색을 핀 수만큼 부르지 않아 공개 서버의 공정 사용에도 맞는다.
- Google Places는 구글 지도에만 그려야 하고, 이름과 주소를 저장할 수 없다. 결제 계정이 필요하다. 지도까지 구글로 바꾸면 비용이 지도 열기마다 든다.
- Foursquare는 이름과 좌표를 저장할 수 없다. 카카오처럼 핀마다 다시 찾아야 한다. 계정도 필요하다.
- Nominatim 공개 서버는 자동 완성을 허락하지 않는다. 우리 검색 입력칸은 칠 때마다 찾는다.
- Geoapify는 키가 필요하고 결과 저장에 대한 말이 없다.
- OpenFreeMap은 키와 한도가 없어 브라우저에 둘 비밀이 없다. CSP의 `connect-src`에 주소 하나만 더하면 된다.
- Photon은 Apache-2.0이고 데이터 덤프로 직접 띄울 수 있다. 공개 서버가 모자라면 `PHOTON_URL`만 바꾼다.

## 감수하는 것

- 공개 Photon 서버에는 한국어 이름이 없다. "오사카"는 못 찾고 "Osaka"는 찾는다. 한글이 든 검색어는 [결정 0096](0096-korean-overseas-search-nominatim.md)이 Nominatim으로 찾는다.
- 공개 Photon 서버는 보증이 없다. 실제로 쓰는 사람이 늘면 직접 띄워야 한다. 데이터 덤프는 GraphHopper가 매주 낸다. 수십 GB 디스크가 필요하다.
- OSM에는 가게의 전화와 영업 정보가 적거나 오래됐다. 카카오만큼 정확하지 않다.
- OpenFreeMap도 보증이 없다. 멈추면 해외 지도가 뜨지 않는다. 스타일 주소(`WORLD_MAP_STYLE`)와 CSP를 바꿔 다른 타일로 옮긴다.
- MapLibre는 WebGL이 있어야 한다. WebGL이 없는 기기에서는 해외 지도가 "지도를 띄우지 못했어요"가 된다.
- 해외 지도에는 대중교통 노선과 실내 지도가 없다.
