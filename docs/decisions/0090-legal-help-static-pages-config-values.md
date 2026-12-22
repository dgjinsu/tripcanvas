# 0090. 약관, 개인정보 처리방침, 도움말은 화면 코드 안의 정적 페이지로 두고 운영자 값은 빌드 설정으로 받는다

- 상태: 결정
- 날짜: 2026-12-21

## 배경

시안에는 도움말(W08)과 약관·정책(W09)이 있었지만 화면이 없었다. 카카오 로그인을 쓰는 서비스는 개인정보 처리방침을 보여 줘야 한다. 초대받은 사람도 닉네임을 넣으니 무엇을 모으는지 알 수 있어야 한다.

정할 것은 넷이었다.

- 글을 어디에 둘까. 화면 코드, 마크다운 파일, 서버 API가 있다.
- 운영자 이름과 문의 메일처럼 코드가 모르는 값을 어떻게 넣을까.
- 처리방침이 실제 코드와 어긋나지 않게 하려면 무엇을 근거로 쓸까.
- 오프라인 서비스 워커의 받아 둘 파일에 무엇을 더할까.

## 결정

### 페이지

| 주소 | 코드 |
| --- | --- |
| `/terms` | `web/src/legal/TermsPage.tsx` |
| `/privacy` | `web/src/legal/PrivacyPage.tsx` |
| `/help` | `web/src/help/HelpPage.tsx`. 질문과 답은 `helpTopics.ts`, 거르기는 `helpSearch.ts` |

- 세 페이지는 React 컴포넌트다. API 서버와 실시간 서버를 부르지 않는다. 로그인 없이 연다.
- 글은 코드에 쓴다. 약관과 처리방침을 바꾸면 `legal/siteInfo.ts`의 시행일도 고친다.
- 지난 판 보기는 두지 않는다. git 기록이 지난 판이다.
- 약관과 처리방침은 위의 탭(링크)으로 오간다. 데스크톱은 왼쪽에 목차를 두고, 휴대폰은 목차를 감춘다.
- 도움말 검색은 이 페이지의 질문, 답, 주제 이름만 거른다. 띄어쓰기와 단추 표시는 견주지 않는다. 띄어 쓴 말이 모두 든 질문만 남긴다.
- 도움말 답의 단추 이름은 `` `추가` ``처럼 써 두고 굵게 그린다. 화면 글이 바뀌면 같이 고친다.

### 설정 값

| 변수 | 뜻 | 없으면 |
| --- | --- | --- |
| `VITE_OPERATOR_NAME` | 운영자이자 개인정보 보호책임자의 이름 | 약관의 운영자 줄과 처리방침의 이름 줄을 숨긴다 |
| `VITE_CONTACT_EMAIL` | 문의 메일 | 약관과 처리방침의 메일 줄, 도움말의 `메일 보내기`, 아래 글줄의 `문의`를 숨긴다 |
| `VITE_HOSTING_PROVIDER` | 서버 호스팅 업체. 위치를 함께 적어도 된다 | 처리방침의 '바깥 서비스에 맡기는 일' 표에서 그 줄을 숨긴다 |

- 이름과 메일이 모두 없으면 처리방침의 '개인정보 보호책임자' 조를 통째로 숨긴다. 그래서 이 조를 맨 끝에 둔다.
- 값은 앞뒤 공백을 지우고 100자까지 받는다. 메일은 모양이 틀리면 없는 것으로 본다. `mailto:`에 물음표나 꺾쇠가 들어가 주소가 바뀌지 않게 한다.
- 값은 루트 `.env`, 화면 이미지의 빌드 인자(`web/Dockerfile`), 배포 워크플로의 저장소 변수(`.github/workflows/deploy.yml`), 로컬 운영 구성(`infra/compose.local.yml`)으로 넘긴다. `VITE_KAKAO_JS_KEY`와 같은 길이다.

### 처리방침의 근거

처리방침의 줄마다 아래 코드를 읽고 썼다. 이 값이 바뀌면 처리방침도 같은 PR에서 고친다.

| 처리방침의 줄 | 근거 |
| --- | --- |
| 카카오에서 회원번호와 닉네임만 받는다 | `api/.../application.yml`의 `scope: profile_nickname`, `KakaoAccount` |
| 만든 사람의 회원번호와 닉네임을 저장한다 | `participant.kakao_account_id`, `TripService`가 카카오 닉네임으로 만든 참여자 행 |
| 초대받은 사람의 닉네임과 색 | `participant.nickname`, `color` |
| 들어온 링크의 권한(편집·보기) | `participant.role`(`V16__participant_role.sql`, [결정 0103](0103-participant-role-stored-raise-only.md)). 참여자 응답과 초대 화면에 나간다 |
| 나가거나 내보내져도 닉네임이 남는다 | `participant.removed_at`([결정 0036](0036-invite-settings-remove-and-delete.md), [0085](0085-leave-trip-same-as-remove.md)) |
| 여행 내용 | `yjs_document`(여행 문서와 핀 페이지) |
| 여행의 나라 | `trip.country`(`V10__trip_country.sql`, [결정 0088](0088-trip-country-and-osm-pins.md)) |
| 여행을 보관한 시각. 초대 링크로 들어오기 전에도 보인다 | `trip.archived_at`(`V17__trip_archive.sql`, [결정 0108](0108-trip-archive-folds-list-stays-editable.md)). `TripResponse`의 `archivedAt` |
| 해외 장소는 OpenStreetMap 장소 번호, 이름, 위치로 남는다 | 직접 핀의 `osm`, `name`, `position`(결정 0088). OSM 자료는 출처를 적으면 저장해도 된다(ODbL, [결정 0087](0087-overseas-maplibre-openfreemap-photon.md)) |
| 사진, 올린 사람과 시각 | `photo`, RustFS. 올릴 때 다시 만들어 EXIF가 빠진다(`photos/resizePhoto`) |
| 사진으로 넣기는 서버로 보내지 않는다 | [결정 0076](0076-photo-location-candidates-in-browser.md), [0083](0083-share-photos-post-share-target.md) |
| 커서, 보는 곳, 끌기, 커서 채팅은 저장하지 않는다 | 접속 상태(awareness)로만 보낸다(`docs/realtime.md`) |
| 접속 기록 14일 | `infra/loki/loki.yml`의 `retention_period: 336h`, Nginx `masked` 형식, Docker 로그 10MB × 5 |
| 백업 14일 | `BACKUP_KEEP_DAYS`의 기본값 |
| 지운 여행의 사진 파일은 한 시간쯤 뒤에 지운다 | `tripcanvas.photos.cleanup-delay`([결정 0042](0042-trip-photo-cleanup-and-backup.md)) |
| 입장 정보 30일 | `ParticipantTokens.LIFETIME` |
| 이 기기에 두는 것 | localStorage `tripcanvas.token.*`, `invite.*`, `saved.*`, `copy.*`, `commentsSeen.*`, `newsSeen.*`, `visited.*`, `push.*`, `shortcuts`, `demoImport`([결정 0102](0102-demo-trip-import-after-login.md)). IndexedDB `tripcanvas.trip:*`와 핀 페이지. Cache Storage `tripcanvas-shell-*`, `tripcanvas-fonts`, `tripcanvas-share`. 쿠키 `JSESSIONID`, `XSRF-TOKEN` |
| 로그아웃과 나가기 때 지우는 것 | `forgetTripOnDevice`, `TripView`의 `forgetJoinedTrip` |
| 초대 링크로 들어오기 전에 보이는 것 | `GET /api/invites/{code}`. 여행 모양(`TripResponse`)에 나라가 든다 |
| 여행 기록에 들어가는 것 | `trip_recap.summary`([결정 0082](0082-trip-recap-saved-summary-link.md)) |
| 맡기는 바깥 서비스 | 카카오(로그인, 로컬 API, 길찾기, 지도 SDK), OpenFreeMap, Photon, Nominatim, Frankfurter, 호스팅 업체, Google Fonts, 푸시 서비스 |
| 알림을 켠 사람의 푸시 주소와 암호 키, 켠 종류 | `push_subscription`(`V13__push_subscription.sql`, [결정 0092](0092-comment-push-asked-by-web-sent-by-api.md)) |
| 알림 구독을 지우는 때 | 끄기(`PUT /api/trips/{id}/push-subscription`의 두 `false`), 내보내기·나가기(`TripService`), 여행 지우기·탈퇴(`on delete cascade`), 푸시 서비스의 404·410 |
| 알림 글과 장소 이름은 저장하지 않는다 | `POST /api/trips/{id}/comment-notifications`는 받아서 암호화해 보내기만 한다. 로그에는 푸시 서비스의 호스트와 응답 코드만 남긴다 |
| 푸시 서비스는 Google, Apple, Mozilla, Microsoft다 | `tripcanvas.push.endpoint-hosts`. 그 밖의 주소는 구독으로 받지 않는다 |
| 로그아웃하면 이 기기에서 켠 내 여행의 알림을 끈다 | `forgetOwnTripsOnLogout`의 `turnOffPushOnLogout` |
| 카카오 지도와 검색은 국내 여행에서만 쓴다 | 해외 여행은 `loadWorldMap`, `createWorldPlaceSearch`, `NO_KAKAO_SEARCH`이고 `travelTime`이 `null`이다. 가까운 역은 `worldNearestStation`(Photon)이다(`tripServices.ts`, 결정 0088, [0106](0106-overseas-nearest-station-photon-railway.md)) |
| 해외 지도는 브라우저가 OpenFreeMap에서 바로 받는다. 공개한 여행 기록도 같다 | `map/worldMapView.ts`의 `WORLD_MAP_STYLE`, `map/worldRecapMap.ts`, `infra/nginx/nginx-start.sh`의 `connect-src tiles.openfreemap.org` |
| 해외 검색은 API 서버가 Photon에 검색어와 위치만 보낸다. 누가 찾는지는 보내지 않는다 | `PhotonClient`, `WorldStationClient`([결정 0106](0106-overseas-nearest-station-photon-railway.md)). 보내는 값은 검색어, 여행 지역의 중심 좌표(`worldArea.ts`), 주소를 찾을 좌표, 가까운 역을 찾을 숙소 좌표(소수 넷째 자리로 반올림)다. 찾은 역의 이름과 좌표만 일주일 동안 메모리에 둔다. `User-Agent`는 서비스 이름뿐이다. 검색어와 응답을 저장하거나 로그에 남기지 않는다. 주소는 `PHOTON_URL`, 기본값은 komoot의 공개 서버 `https://photon.komoot.io`다 |
| 한국어 해외 검색은 API 서버가 Nominatim에 검색어와 위치만 보낸다. 누가 찾는지는 보내지 않는다 | `NominatimClient`([결정 0096](0096-korean-overseas-search-nominatim.md)). 보내는 값은 한글이 든 검색어와 여행 지역의 중심으로 만든 범위(`viewbox`)다. `User-Agent`는 서비스 이름뿐이고, `email`은 운영자 연락 메일을 정했을 때만 보낸다. 옮긴 결과만 하루 동안 메모리에 둔다. 검색어와 응답을 로그에 남기지 않는다. 주소는 `NOMINATIM_URL`, 기본값은 OpenStreetMap 재단의 공개 서버 `https://nominatim.openstreetmap.org`다 |
| 해외 장소의 영업시간·전화·웹사이트는 API 서버가 Nominatim에 OSM id만 보낸다. 누가, 어느 여행에서 보는지는 보내지 않는다 | `NominatimClient.extraTags`, `OsmPlaceDetails`([결정 0105](0105-osm-place-details-nominatim-lookup.md)). 보내는 값은 핀의 OSM id(`N123` 꼴)뿐이다. 받은 태그는 OSM id마다 하루 동안 메모리에 둔다. 화면은 여행 문서에 쓰지 않는다. OSM id와 응답을 로그에 남기지 않는다 |
| 가계부 환율은 API 서버가 Frankfurter에 통화 코드만 보낸다 | `ExchangeRateClient`([결정 0094](0094-ledger-currency-row-rate-krw-settlement.md)). `GET /v2/rate/{통화}/KRW`이고 `User-Agent`는 서비스 이름뿐이다. 받은 환율은 서버 메모리에 한 시간 두고, 화면이 그 줄에 쓴다. 주소는 `EXCHANGE_RATE_URL`, 기본값은 `https://api.frankfurter.dev`다 |
| 장소 링크는 누를 때만 그 사이트를 연다 | `pinPage/pageFacts.ts`의 `pinMapLink`·`kakaoMapLink`, `trip/mapLinks.ts`(구글 지도는 좌표만), `places/worldPlaceSearch.ts`의 `osmPlaceUrl`(OSM 장소 번호), 오늘 모드의 `naverSearchLink`(이름) |
| 만든 사람이 동의한 판과 시각을 둔다. 새 판에 동의하면 바꾸고, 탈퇴하면 지운다 | `terms_consent`(`V14__terms_consent.sql`), `TermsConsents`, `AccountService.withdraw`([결정 0093](0093-kakao-login-terms-consent-and-welcome.md)) |
| 탈퇴하면 만든 여행을 모두 지우고 카카오 연결을 끊는다. 끊을 때까지 회원번호만 둔다. 초대받은 여행의 참여자 행은 남는다 | [결정 0089](0089-account-delete-owned-trips-then-unlink.md)의 `DELETE /api/me`, `kakao_unlink` |
| 바깥에서 닿지 않는 저장소 | `infra/compose.prod.yml`에서 바깥에 여는 포트는 Nginx뿐이다 |

- `participant.last_seen_at`은 열만 있고 쓰는 코드가 없다. 그래서 적지 않는다.
- 운영자가 `BACKUP_KEEP_DAYS`를 바꾸면 처리방침의 14일도 고친다.
- 운영 서버에 `KAKAO_ADMIN_KEY`가 없으면 탈퇴할 때 카카오 연결 끊기를 건너뛴다(결정 0089). 처리방침의 "카카오 연결을 끊어요"가 맞으려면 운영에 이 키를 넣는다.
- 운영자가 `PHOTON_URL`을 다른 Photon 서버로 바꾸면 처리방침의 Photon 줄도 고친다. 비워서 해외 검색을 끄면 그 줄을 뺀다.
- 운영자가 `EXCHANGE_RATE_URL`을 바꾸거나 비우면 처리방침의 Frankfurter 줄도 고치거나 뺀다(결정 0094).
- 운영자가 `NOMINATIM_URL`을 다른 Nominatim 서버로 바꾸면 처리방침의 Nominatim 줄도 고친다. 비워서 한국어 검색과 해외 장소의 영업시간을 끄면 그 줄을 뺀다.
- 해외 지도 스타일 주소(`WORLD_MAP_STYLE`)를 다른 타일로 바꾸면 처리방침의 OpenFreeMap 줄도 고친다.

### 같은 때 들어온 기능

- 해외 여행(결정 0087, 0088)과 탈퇴(결정 0089)는 다른 PR로 먼저 병합됐다. 처리방침, 약관, 도움말은 병합된 코드와 두 결정 기록을 읽고 맞췄다.
- 처리방침의 표 이름은 '다른 회사에 맡기는 일'에서 '바깥 서비스에 맡기는 일'로 바꿨다. OpenFreeMap과 Photon처럼 계정이나 계약 없이 쓰는 공개 서비스도 들어가서다.
- 해외 여행에서 카카오에만 있는 기능(이동 시간, 가까운 역)은 도움말의 '해외 여행' 주제에 적었다.

### 서비스 워커

- 세 페이지는 앱 묶음(`index-*.js`)에 든다. 서비스 워커가 이미 받아 두는 파일이라 목록에 더할 것이 없다.
- 화면 주소는 서버에 닿지 못하면 받아 둔 `index.html`을 주므로, 연 적 있는 기기에서는 인터넷 없이도 열린다.

### 찾아가는 길

- 첫 화면, 내 여행 목록, 입장 화면, 세 페이지의 아래에 `SiteFooter`(도움말, 이용약관, 개인정보 처리방침, 문의)를 둔다. 휴대폰에서는 두 줄 격자에 44px로 둔다(시안 M12).
- 카카오 로그인 단추 아래와 입장 단추 아래에 `ConsentNote`로 두 문서를 알린다.
- 데스크톱 여행 화면의 단축키 창에 도움말 링크를 둔다. 여행 화면을 잃지 않게 새 탭으로 연다. 휴대폰 여행 화면에는 단축키 창이 없어 두지 않는다.

## 이유

- 정적 페이지: 글이 자주 바뀌지 않는다. 서버가 멈춰도 약관과 도움말은 열려야 한다. 혼자 운영하는 서비스에 글 관리 API는 과하다.
- 코드에 쓴 글: 설정 값에 따라 줄을 숨기고, 표를 진짜 `<table>`로 그리기가 쉽다. 마크다운을 읽어 그리면 조건부 줄과 표를 위해 꾸밈 규칙을 따로 만들어야 한다.
- 빌드 설정 값: 이름과 메일은 코드가 알 수 없고 지어내면 안 된다. 저장소에 개인 연락처를 박지 않는다. 포크한 사람은 자기 값을 넣는다.
- 숨기기: 값이 없을 때 "운영자: " 같은 빈 줄을 보이지 않는다.
- 근거 표: 처리방침은 테스트가 지켜 주지 않는다. 무엇을 읽고 썼는지 남겨야 저장하는 값을 바꿀 때 같이 고칠 수 있다.
- 버린 것: API 서버가 값을 내려 주기. 정적 페이지가 서버를 부르게 되고, 서버가 꺼지면 연락처가 사라진다.

## 감수하는 것

- 값을 바꾸면 화면 이미지를 다시 빌드해야 한다.
- 저장하는 값이나 보관 기간이 바뀔 때 처리방침을 사람이 고쳐야 한다. 빠뜨려도 테스트가 막지 않는다.
- 법률 검토를 받은 글이 아니다. 포트폴리오로 운영하는 무료 서비스에 맞춰 쉽게 썼다.
