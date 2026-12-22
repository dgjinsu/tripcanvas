# 결정 기록

기술을 고르거나 구조를 정한 결정을 한 장씩 남긴다. 나중에 "왜 이렇게 했지?"에 답하기 위해서다.

| 번호 | 결정 | 날짜 |
| --- | --- | --- |
| [0001](0001-self-hosted-hocuspocus.md) | 실시간 서버는 Hocuspocus를 직접 운영한다 | 2026-12-11 |
| [0002](0002-spring-boot-api-and-vite-spa.md) | API는 Spring Boot, 화면은 React + Vite로 나눈다 | 2026-12-11 |
| [0003](0003-guest-invite-link-and-owner-login.md) | 초대받은 사람은 링크로, 만드는 사람만 카카오 로그인 | 2026-12-11 |
| [0004](0004-kakao-map-behind-adapter.md) | 카카오맵을 쓰고 지도·검색을 어댑터로 감싼다 | 2026-12-11 |
| [0005](0005-one-fact-one-key.md) | 한 사실은 한 키에만 쓴다 (투표 키, 숙소 확정) | 2026-12-11 |
| [0006](0006-pin-fill-color-means-day.md) | 지도에서 채운 색은 Day를 뜻하고, 카테고리는 아이콘으로 구분한다 | 2026-12-11 |
| [0007](0007-kakao-place-store-id-only.md) | 카카오 장소 정보는 장소 id만 저장하고, 나머지는 볼 때마다 다시 찾는다 | 2026-12-14 |
| [0008](0008-participant-list-from-api.md) | 화면은 참여자 목록을 API 서버에서 받는다 | 2026-12-14 |
| [0009](0009-guest-rejoin-by-picking-name.md) | 다른 기기로 다시 들어오면 참여자 목록에서 자기 이름을 고른다 | 2026-12-14 |
| [0010](0010-trip-summary-written-on-save.md) | 초대 화면의 장소 수는 실시간 서버가 저장할 때 함께 적는다 | 2026-12-14 |
| [0011](0011-cursor-layer-redrawn-every-frame.md) | 남의 커서는 지도 위 별도 층에 그리고, 매 프레임 위치를 다시 계산한다 | 2026-12-14 |
| [0012](0012-single-root-env-file.md) | 환경 변수는 루트 `.env` 하나에 두고, 세 서버가 각자 읽는다 | 2026-12-14 |
| [0013](0013-flyway-owns-schema-uuid-v7.md) | DB 테이블은 API 서버의 Flyway가 모두 만들고, id는 UUID v7로 짓는다 | 2026-12-14 |
| [0014](0014-session-cookie-and-participant-jwt.md) | 만든 사람은 세션 쿠키로, 참여자는 JWT로 알아보고, 세 서버를 한 주소 아래 둔다 | 2026-12-14 |
| [0015](0015-connection-reject-reasons-and-local-save.md) | 연결 거절은 이유 두 가지로 나누고, 브라우저 저장은 편집 권한일 때만 한다 | 2026-12-14 |
| [0016](0016-pin-fields-presence-and-places-api.md) | 핀 필드와 접속 상태 모양을 정하고, 장소 검색은 참여자 토큰으로 부른다 | 2026-12-14 |
| [0017](0017-read-every-pin-map-and-undo-one-step.md) | `pins`의 Y.Map은 모두 핀으로 읽고, 되돌리기는 한 번에 한 단계만 한다 | 2026-12-14 |
| [0018](0018-presence-pointer-fields-sent-together.md) | 커서와 드래그는 한 번에 함께 보내고, 겹치면 clientId가 작은 기기를 따른다 | 2026-12-14 |
| [0019](0019-viewport-not-sent-until-follow.md) | 보는 영역은 따라가기를 만들 때까지 보내지 않는다 | 2026-12-14 |
| [0020](0020-same-kakao-place-tries-every-query.md) | 같은 장소의 카카오 핀은 검색어를 모두 써 본 뒤에 "위치를 찾지 못함"으로 본다 | 2026-12-14 |
| [0021](0021-confirm-picks-day-stops-keyed-by-pin.md) | 확정할 때 Day를 고르고, 동선 항목은 핀 id를 키로 쓴다 | 2026-12-15 |
| [0022](0022-link-preview-db-cache-and-separate-place-search.md) | 링크 미리보기는 DB에 하루 두고, 위치 찾기는 화면이 장소 검색 API로 따로 부른다 | 2026-12-15 |
| [0023](0023-nearest-station-radius-and-walk-time.md) | 가까운 역은 반경 5km에서 찾고, 걷는 시간은 직선 거리로 어림한다 | 2026-12-15 |
| [0024](0024-paste-candidates-query-links-and-duplicates.md) | 붙여넣기 후보의 카카오 핀은 장소를 찾은 검색어를 남기고, 같은 장소는 넣을 때만 거른다 | 2026-12-15 |
| [0025](0025-move-stop-neighbors-and-local-list-drag.md) | 동선 순서는 두 이웃 사이에 짓고, 목록 끌기는 접속 상태로 보내지 않는다 | 2026-12-15 |
| [0026](0026-lodging-nights-value-and-read-rules.md) | 숙소 확정은 고른 밤을 모두 다시 쓰고, 읽을 때 틀린 값은 걸러 내기만 한다 | 2026-12-15 |
| [0027](0027-lodging-compare-center-station-and-map.md) | 숙소 비교표의 동선 중심은 확정 장소의 평균이고, 가까운 역은 패널을 열 때 찾는다 | 2026-12-15 |
| [0028](0028-pin-page-document-name-and-seed.md) | 핀 페이지 문서는 `page:{여행 id}:{핀 id}`이고, 모든 기기가 같은 씨앗을 넣는다 | 2026-12-15 |
| [0029](0029-pin-delete-keeps-page-document.md) | 핀을 지워도 핀 페이지 문서는 남긴다 | 2026-12-15 |
| [0030](0030-monitoring-inside-server-only.md) | 모니터링은 같은 서버의 Prometheus·Loki·Grafana로 하고, 바깥에 열지 않는다 | 2026-12-15 |
| [0031](0031-nginx-certbot-ghcr-ssh-deploy.md) | 화면 이미지의 Nginx가 맨 앞에 서고, 인증서는 certbot webroot로, 배포는 GHCR과 SSH로 한다 | 2026-12-15 |
| [0032](0032-daily-pg-dump-on-server.md) | PostgreSQL은 매일 한 번 pg_dump로 떠서 서버에 14일 둔다 | 2026-12-15 |
| [0033](0033-trip-period-edit-keeps-day-numbers.md) | 여행 기간은 편집 권한이면 고치고, Day 번호는 그대로 둔다 | 2026-12-15 |
| [0034](0034-photo-upload-through-api-rustfs.md) | 사진은 API 서버를 거쳐 S3 호환 저장소(RustFS)에 올리고, 토큰으로 받아 본다 | 2026-12-15 |
| [0035](0035-mobile-sheet-layout-and-view-only-route.md) | 휴대폰은 768px 미만에서 아래 시트로 바꾸고, 동선은 보기만 한다 | 2026-12-15 |
| [0036](0036-invite-settings-remove-and-delete.md) | 초대 링크는 새로 만들고 닫을 수 있고, 내보낸 참여자와 지운 여행은 두 서버가 DB로 막는다 | 2026-12-15 |
| [0037](0037-state-screens-reconnect-and-link-errors.md) | 상태 화면은 연결 끊김을 지도 위 띠로 알리고, 링크 문제를 다섯 가지로 나눈다 | 2026-12-15 |
| [0038](0038-board-view-drop-meaning.md) | 보드 보기는 지도를 덮는 화면이고, 후보 칸에 놓으면 Day만 뺀다 | 2026-12-16 |
| [0039](0039-web-share-target-without-service-worker.md) | 공유받기는 서비스 워커 없이 GET share_target으로 받고, 서버가 받은 뒤에만 넣었다고 알린다 | 2026-12-16 |
| [0040](0040-nearby-search-region-in-pin-query.md) | 장소 검색은 여행 지역에서 가까운 결과를 먼저 받고, 핀의 검색어에 지역을 붙여 남긴다 | 2026-12-16 |
| [0041](0041-lodging-e2e-real-servers-fake-outside.md) | 숙소 고르기 E2E는 진짜 서버를 모두 띄우고 바깥 서비스만 가짜로 바꾼다 | 2026-12-16 |
| [0042](0042-trip-photo-cleanup-and-backup.md) | 지운 여행의 사진은 할 일을 적어 두고 한 시간 뒤에 지우고, 사진 백업은 덤프의 목록대로 새 파일만 받는다 | 2026-12-16 |
| [0043](0043-readable-backups-and-whole-schema-restore.md) | 백업 폴더는 배포 사용자의 그룹이 읽게 하고, 되살릴 때는 스키마를 통째로 비운다 | 2026-12-16 |
| [0044](0044-grafana-alerts-to-discord-webhook.md) | 경보는 Grafana가 파일로 둔 규칙 여덟 개로 보고, Discord 웹훅 하나로 알린다 | 2026-12-16 |
| [0045](0045-api-rate-limit-in-memory.md) | API 호출은 사람과 주소마다 메모리에 세고, 넘으면 429를 준다 | 2026-12-16 |
| [0046](0046-fit-known-pins-first-when-many-places.md) | 찾을 장소가 많은 여행은 아는 핀부터 보여 주고, 다 찾으면 지도를 다시 맞춘다 | 2026-12-16 |
| [0048](0048-follow-sends-why-map-moved.md) | 따라가기는 지도 영역이 아니라 지도가 움직인 이유를 보낸다 | 2026-12-16 |
| [0049](0049-today-mode-on-this-device.md) | 오늘 모드는 휴대폰 시트에 두고, 다녀온 표시는 이 기기에만 적는다 | 2026-12-16 |
| [0050](0050-travel-time-kakao-route-daily-cap.md) | 이동 시간은 카카오 길찾기로 구하고, 종류마다 하루 900번까지만 DB에 세어 부른다 | 2026-12-16 |
| [0051](0051-realtime-limits-origin-and-log-masking.md) | 실시간 서버에 상한을 두고 Origin을 확인하고, 로그에서 초대 코드를 가린다 | 2026-12-16 |
| [0052](0052-owner-e2e-fake-kakao-login.md) | 만든 사람의 여행 관리도 E2E로 보고, 로그인은 가짜 카카오 서버로 지난다 | 2026-12-17 |
| [0053](0053-photo-streaming-and-total-limits.md) | 사진은 임시 파일로 흘려 보내고, 저장소 전체와 한 사람의 여행 수에 상한을 둔다 | 2026-12-17 |
| [0054](0054-csp-config-redeploy-and-heartbeat.md) | 스크립트 CSP는 먼저 적기만 하고, 설정이 바뀐 모니터링만 새로 만들고, 바깥 감시에 살아 있다고 알린다 | 2026-12-17 |
| [0055](0055-page-template-inserted-above-blank-line.md) | 페이지 틀은 빈 페이지의 빈 줄 위에 끼워 넣고, 되돌려도 남이 쓴 블록은 남긴다 | 2026-12-17 |
| [0056](0056-cursor-chat-awareness-only.md) | 커서 채팅은 접속 상태로만 보내고, 커서의 마지막 자리에 붙인다 | 2026-12-17 |
| [0057](0057-single-key-shortcuts.md) | 데스크톱 단축키는 한 글자 키로 두고, 기기마다 끌 수 있게 한다 | 2026-12-17 |
| [0058](0058-day-schedule-stay-on-pin-and-day-starts.md) | 머무는 시간은 핀에, 시작 시각은 `dayStarts`에 쓰고, 모르는 시간은 빼고 "빨라도"로 적는다 | 2026-12-17 |
| [0059](0059-pin-comments-flat-keys-no-edit.md) | 핀 댓글은 댓글마다 한 키로 쓰고 고치기를 두지 않는다. 읽은 표시는 이 기기에만 둔다 | 2026-12-17 |
| [0060](0060-packing-list-three-flat-maps.md) | 준비물 목록은 여행 문서의 맵 세 개에 나눠 쓰고, "각자"와 맡은 사람은 한 키에 둔다 | 2026-12-17 |
| [0061](0061-visit-time-on-pin-resets-clock.md) | 방문 시각은 핀의 `arriveAt`에 쓰고, 거기서부터 시각을 다시 센다 | 2026-12-17 |
| [0062](0062-vote-slot-is-a-pin-with-choice.md) | 투표로 정할 자리는 핀의 한 종류이고, 정한 장소는 자리의 `choice`에 쓴다 | 2026-12-17 |
| [0063](0063-time-first-day-route.md) | 동선은 시각을 이름보다 먼저 보여 주고, 장소를 Day에 바로 넣을 수 있다 | 2026-12-17 |
| [0064](0064-shared-ledger-explicit-sharers.md) | 공동 가계부는 칸마다 맵을 두고, 나눌 사람은 "모두"가 아니라 적을 때의 사람으로 쓴다 | 2026-12-17 |
| [0065](0065-export-in-browser-without-kakao-values.md) | 일정 내보내기는 브라우저에서 만들고, 카카오에서 받은 값 대신 사람이 적은 이름과 찾은 말을 쓴다 | 2026-12-17 |
| [0066](0066-route-tidy-suggestion.md) | 동선 정리는 직선 거리로 제안만 하고, 본 뒤로 달라진 동선은 덮지 않는다 | 2026-12-17 |
| [0067](0067-trip-news-computed-seen-keys.md) | 새 소식은 문서에 쓰지 않고 계산한다. 본 것은 시각이 아니라 소식마다 이 기기에 적는다 | 2026-12-17 |
| [0068](0068-demo-trip-in-browser-memory.md) | 견본 여행은 브라우저 메모리에만 열고, 서버가 하는 일은 한 묶음으로 바꿔 끼운다 | 2026-12-17 |
| [0069](0069-undo-never-blanks-concurrent-values.md) | 동시에 고친 값을 되돌리면 빈칸이 아니라 앞의 값으로 간다 | 2026-12-17 |
| [0070](0070-whole-trip-in-docked-panel.md) | 데스크톱 왼쪽은 전체 일정을 이어 보여 주는 붙박이 패널이다 | 2026-12-17 |
| [0071](0071-map-shows-only-picked-day.md) | 지도에 이름을 늘 적지 않고, 고른 Day만 그린다 | 2026-12-17 |
| [0072](0072-pin-card-shows-values-first.md) | 핀 카드는 지금 값을 먼저 보여 주고, 고르는 단추는 누를 때 연다 | 2026-12-17 |
| [0073](0073-list-row-links-map-pin.md) | 목록 줄과 지도 핀을 마우스와 누르기로 잇는다 | 2026-12-18 |
| [0074](0074-cluster-overlapping-candidates.md) | `전체`와 `후보`에서 겹치는 후보 핀을 숫자 하나로 묶는다 | 2026-12-18 |
| [0075](0075-comment-mentions-inside-text.md) | 댓글에서 부른 사람은 글 안에 참여자 id로 담고, 이름은 그릴 때 찾는다 | 2026-12-18 |
| [0076](0076-photo-location-candidates-in-browser.md) | 사진 위치로 후보 넣기는 브라우저에서 EXIF만 읽고, 사진은 어디에도 보내지 않는다 | 2026-12-18 |
| [0077](0077-offline-view-service-worker-and-saved-trip.md) | 오프라인 보기는 직접 쓴 서비스 워커로 앱 껍데기만 받아 두고, 여행 정보는 열 때마다 이 기기에 둔다 | 2026-12-18 |
| [0078](0078-deleted-pins-record-and-restore.md) | 지운 핀은 `deletedPins`에 한 값으로 남기고, 누구든 같은 핀 id로 되살린다 | 2026-12-18 |
| [0079](0079-trip-copy-in-browser-one-update.md) | 여행 복사는 브라우저가 복사본을 한 번 지어 두고, 새 여행 문서를 열 때 그 바이트를 넣는다 | 2026-12-18 |
| [0080](0080-lodging-walk-radius-circles.md) | 숙소 비교를 연 동안 숙소 둘레에 "걸어서 15분" 직선 반경 원을 그린다 | 2026-12-18 |
| [0081](0081-ai-place-extract-names-only.md) | 대화·블로그 글에서 AI로 장소 이름만 뽑고, 글에 있는 말만 받는다 (철회. 기능을 뺐다) | 2026-12-18 |
| [0082](0082-trip-recap-saved-summary-link.md) | 여행 기록은 브라우저가 만든 요약을 API에 올리고, 링크는 그 요약만 내준다 | 2026-12-18 |
| [0083](0083-share-photos-post-share-target.md) | 공유받은 사진은 POST share_target으로 서비스 워커가 받고, 위치를 읽는 조각만 잠깐 두었다가 화면이 꺼내 지운다 | 2026-12-21 |
| [0084](0084-heic-location-follow-boxes.md) | HEIC 사진의 위치는 상자를 따라가 메타 상자와 Exif 자리만 읽는다 | 2026-12-21 |
| [0085](0085-leave-trip-same-as-remove.md) | 참여자가 스스로 여행에서 나가면 내보낸 것과 같은 상태가 된다 | 2026-12-21 |
| [0086](0086-mobile-paste-map-peek.md) | 휴대폰에서 붙여넣기의 `지도`는 패널을 숨기고 그 자리를 보여 주며, 돌아가면 같은 줄이 보인다 | 2026-12-21 |
| [0087](0087-overseas-maplibre-openfreemap-photon.md) | 해외 여행의 지도는 MapLibre와 OpenFreeMap, 장소 검색은 API 서버가 부르는 Photon(OpenStreetMap)이다 | 2026-12-21 |
| [0088](0088-trip-country-and-osm-pins.md) | 여행마다 나라를 두고, 해외 장소는 OpenStreetMap id를 단 직접 핀으로 넣으며, 카카오에만 있는 기능은 해외 여행에서 바꾸거나 감춘다 | 2026-12-21 |
| [0089](0089-account-delete-owned-trips-then-unlink.md) | 탈퇴하면 내가 만든 여행을 모두 지우고, 카카오 연결은 지운 뒤에 끊는다 | 2026-12-21 |
| [0090](0090-legal-help-static-pages-config-values.md) | 약관, 개인정보 처리방침, 도움말은 화면 코드 안의 정적 페이지로 두고 운영자 값은 빌드 설정으로 받는다 | 2026-12-21 |
| [0091](0091-color-only-while-in-trip-and-participants-notice.md) | 지금 있는 참여자만 색을 차지하고, 참여자 목록은 실시간 서버가 알릴 때 다시 받는다 | 2026-12-21 |
| [0092](0092-comment-push-asked-by-web-sent-by-api.md) | 댓글 알림은 화면이 댓글을 쓴 뒤 API 서버에 부탁하고, API 서버가 웹 푸시로 보낸다. 구독은 여행마다 기기마다 둔다 | 2026-12-21 |
| [0093](0093-kakao-login-terms-consent-and-welcome.md) | 카카오로 로그인한 사람만 약관 동의를 받아 판과 시각을 남기고, 처음 동의한 뒤 환영 화면을 한 번 보여 준다 | 2026-12-21 |
| [0094](0094-ledger-currency-row-rate-krw-settlement.md) | 가계부의 줄마다 통화와 적을 때의 환율을 두고, 정산은 원화로만 한다 | 2026-12-21 |
| [0095](0095-trip-time-zone-from-country.md) | 해외 여행의 날짜와 시각은 여행지 시간대로 센다. 시간대가 여럿인 나라는 지역 글로 짐작하거나 고른다 | 2026-12-21 |
| [0096](0096-korean-overseas-search-nominatim.md) | 해외 장소를 한국어로 찾으면 API 서버가 Nominatim에 묻고, 사람이 검색을 누를 때만 서버 전체에서 1초에 한 번까지 부른다 | 2026-12-21 |
| [0097](0097-vote-deadline-per-slot-and-candidates.md) | 투표 마감은 자리마다 하나, 후보 목록에 하나 둔다. 마감 뒤에는 화면이 표를 막고, 정하기는 사람이 한다 | 2026-12-22 |
| [0098](0098-packing-groups-positions-counts-bulk-add.md) | 준비물의 묶음과 순서는 자리 맵 한 값에, 개수는 개수 맵에 두고, 여러 줄은 한 트랜잭션으로 넣는다 | 2026-12-22 |
| [0099](0099-ledger-budget-categories-stats.md) | 가계부 예산은 원화 한 값으로 여행에 하나 두고, 분류는 칸 하나를 더하고, 통계는 계산만 한다 | 2026-12-22 |
| [0100](0100-ledger-payments-recorded-apart.md) | 정산대로 보낸 돈은 쓴 돈과 따로 적고, 정산 계산에만 넣는다 | 2026-12-22 |
| [0101](0101-saved-page-templates-in-trip-document.md) | 핀 페이지를 틀로 저장하면 여행 문서에 두고, 그 여행 사람 모두가 쓴다 | 2026-12-22 |
| [0102](0102-demo-trip-import-after-login.md) | 견본 여행은 로그인하는 동안 이 기기에 담고, 동의한 뒤 여행 복사의 길로 새 여행에 넣는다 | 2026-12-22 |
| [0103](0103-participant-role-stored-raise-only.md) | 참여자 행에 권한을 적고 편집 링크로 들어오면 올리기만 한다. 보기 권한인 사람은 준비물과 가계부의 인원에서 뺀다 | 2026-12-22 |
| [0104](0104-manual-leg-travel-time.md) | 구간 이동 시간은 사람이 적을 수 있고, 적은 값은 `legTimes`에 두어 모두에게 같은 시각을 보인다 | 2026-12-22 |
| [0105](0105-osm-place-details-nominatim-lookup.md) | 해외 장소의 영업시간·전화·웹사이트는 API 서버가 Nominatim `/lookup`으로 받아 하루 기억하고, 화면이 opening_hours.js로 읽어 방문 시각과 견준다 | 2026-12-22 |
| [0106](0106-overseas-nearest-station-photon-railway.md) | 해외 숙소의 가까운 역은 API 서버가 Photon에서 OpenStreetMap 철도역을 찾고, 같은 자리는 일주일 동안 서버 메모리로 답한다 | 2026-12-22 |
| [0107](0107-invite-qr-kakao-share-web-share.md) | 초대 링크는 브라우저가 만든 QR 코드, 카카오 JavaScript SDK의 카카오톡 공유, 휴대폰의 공유하기로 보낸다 | 2026-12-22 |
| [0108](0108-trip-archive-folds-list-stays-editable.md) | 만든 사람은 다녀온 여행을 보관한다. 보관하면 모두의 목록에서 접히지만 여행은 그대로 고친다 | 2026-12-22 |
| [0109](0109-e2e-overseas-scene-parallel-workers.md) | 해외 여행 E2E 장면을 하나 더하고, 세 장면을 서버 한 벌 위에서 나란히 돌린다 | 2026-12-22 |
| [0110](0110-route-chunks-and-light-first-screen.md) | 첫 화면 밖의 경로는 처음 열 때 코드를 받고, 첫 화면 묶음에는 Yjs·실시간 연결·지도·편집기를 넣지 않는다 | 2026-12-22 |
| [0111](0111-accessibility-axe-checks.md) | 주요 화면은 axe로 점검하고 화면 시험과 브라우저 E2E에서 위반 0을 지킨다 | 2026-12-22 |

## 쓰는 방법

- 파일 이름은 `번호-영문-요약.md`다. 번호는 이어서 붙인다.
- 한 번 쓴 기록은 고치지 않는다. 결정이 바뀌면 새 기록을 쓰고, 옛 기록의 상태를 "0007로 바뀜"으로 바꾼다.
- 아래 틀을 쓴다. 짧게 쓴다.

```markdown
# 번호. 결정을 한 문장으로

- 상태: 결정
- 날짜: YYYY-MM-DD

## 배경

무엇을 정해야 했나.

## 결정

무엇으로 정했나.

## 이유

왜 이것인가. 버린 선택지와 버린 이유.

## 감수하는 것

이 결정으로 생기는 부담.
```
