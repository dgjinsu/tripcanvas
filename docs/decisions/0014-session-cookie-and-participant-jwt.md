# 0014. 만든 사람은 세션 쿠키로, 참여자는 JWT로 알아보고, 세 서버를 한 주소 아래 둔다

- 상태: 결정
- 날짜: 2026-12-14

## 배경

M2에서 API 서버, 실시간 서버, 화면을 동시에 만든다. 세 쪽이 같은 약속을 써야 따로 만들어도 맞물린다. 아래를 정해야 했다.

- 카카오로 로그인한 만든 사람을 무엇으로 알아볼까.
- 초대 링크로 들어온 참여자에게 무엇을 줄까. 실시간 서버는 그것을 어떻게 확인할까.
- 화면, API, 실시간 서버의 주소를 어떻게 나눌까.

API 경로와 응답 모양은 [architecture.md](../architecture.md)의 'API'에 적는다.

## 결정

### 주소

- 화면, API, 실시간 서버를 한 출처(origin) 아래 둔다. 화면이 `/`, API가 `/api`, 실시간 서버가 `/realtime`이다.
- 개발할 때는 Vite 개발 서버(5173)가 나머지를 넘긴다. `/api`, `/oauth2`, `/login/oauth2`는 API 서버(8080)로, `/realtime`은 실시간 서버(1234)로 보낸다.
- Vite 프록시는 `Host` 헤더를 바꾸지 않는다(`changeOrigin: false`). 그래야 API 서버가 리다이렉트 주소를 `http://localhost:5173`으로 만든다.
- 배포할 때는 Nginx가 같은 일을 한다(M6).
- 그래서 CORS 설정을 하지 않는다.

### 만든 사람: 세션 쿠키

- Spring Security OAuth2 로그인을 쓴다. 화면은 `/oauth2/authorization/kakao`로 이동해 로그인을 시작한다.
- 카카오 Redirect URI는 `{주소}/login/oauth2/code/kakao`다. 개발에서는 `http://localhost:5173/login/oauth2/code/kakao`다.
- 카카오에는 닉네임(`profile_nickname`)만 동의받는다. 카카오 회원번호로 사람을 알아본다.
- 로그인에 성공하면 `/`로, 실패하면 `/?login=failed`로 보낸다.
- 로그인 상태는 서버 세션에 둔다. 쿠키 `JSESSIONID`는 `HttpOnly`, `SameSite=Lax`다.
- 세션으로 무엇을 바꾸는 요청(`POST`)은 CSRF 토큰을 붙인다. API 서버가 `XSRF-TOKEN` 쿠키를 심는다. 화면은 그 값을 `X-XSRF-TOKEN` 헤더에 담는다.
- 따로 사용자 테이블을 두지 않는다. 만든 사람의 참여자 행에 카카오 회원번호(`participant.kakao_account_id`)를 적는다. "내가 만든 여행"은 `trip.created_by` 참여자의 회원번호가 나인 여행이다.

### 참여자: JWT

- 참여자 토큰은 JWT다. API 서버가 발급하고, 실시간 서버와 API 서버가 확인한다.
- 서명은 HS256이고, 키는 루트 `.env`의 `JWT_SECRET`이다.
- 두 서버 모두 `JWT_SECRET` 문자열의 UTF-8 바이트를 그대로 키로 쓴다. base64로 풀지 않는다.
- 키가 32바이트보다 짧으면 두 서버 모두 시작하지 않는다.
- 내용은 아래와 같다.

  | 이름 | 값 |
  | --- | --- |
  | `iss` | `tripcanvas` |
  | `sub` | 참여자 id |
  | `trip` | 여행 id |
  | `role` | `EDIT` 또는 `VIEW` |
  | `iat` | 발급 시각 |
  | `exp` | 발급 30일 뒤 |

- 만든 사람도 참여자다. 여행을 만들 때 만든 사람의 참여자 행과 편집 권한 토큰이 함께 생긴다. 토큰이 없거나 만료되면 세션으로 다시 받는다.
- 화면은 토큰을 여행마다 `localStorage`의 `tripcanvas.token.{여행 id}`에 둔다. 서명은 확인하지 않고, 내용만 읽어 참여자 id와 권한을 쓴다.
- 초대 링크로 들어온 사람은 그때 쓴 초대 코드를 `tripcanvas.invite.{여행 id}`에 함께 둔다. 토큰이 만료되면 그 입장 화면으로 보내 이름을 고르게 한다([결정 0009](0009-guest-rejoin-by-picking-name.md)).
- API는 참여자 토큰을 `Authorization: Bearer {토큰}`으로 받는다.

### 실시간 서버

- 화면은 `/realtime`에 WebSocket으로 연결하고, 토큰을 Hocuspocus 공급자의 `token`으로 보낸다.
- 실시간 서버는 서명, `iss`, `exp`를 확인한다. 문서 이름이 `trip:{토큰의 trip}`이 아니면 연결을 거절한다.
  - 핀 페이지 `page:{토큰의 trip}:{핀 id}`도 받는다. [결정 0028](0028-pin-page-document-name-and-seed.md)이 정했다.
- `role`이 `VIEW`면 읽기 전용 연결로 받는다.
- 문서는 `yjs_document`에 `name`으로 덮어써 저장한다. 변경이 멈추고 2초 뒤에 저장하고, 계속 고쳐도 10초마다는 저장한다.
- 여행 문서를 저장할 때 같은 트랜잭션에서 `trip_summary`에 핀 수를 덮어쓴다([결정 0010](0010-trip-summary-written-on-save.md)).

### DB (V2 마이그레이션, API 서버가 만든다)

- `trip_summary(trip_id uuid primary key references trip(id) on delete cascade, pin_count integer not null check (pin_count >= 0), updated_at timestamptz not null)`
- 같은 여행에서 색이 겹치지 않게 `participant (trip_id, color)`에 유니크 인덱스를 건다.
- 초대 코드는 무작위 32바이트를 base64url(패딩 없음)로 쓴 43자다. `invite.token`에 둔다.

## 이유

- 세션 쿠키는 `HttpOnly`라 화면의 스크립트가 읽지 못한다. 로그인 토큰을 `localStorage`에 두는 것보다 안전하다.
- Spring Security OAuth2 로그인의 기본 동작이 세션이다. 직접 만들 것이 적다.
- 실시간 서버는 DB를 보지 않고 서명만으로 참여자를 알아본다. 그래서 참여자에게는 JWT를 준다. 참여자 토큰은 여행 하나, 권한 하나에 묶여서 새어도 피해가 그 여행에 그친다.
- 한 주소 아래 두면 쿠키가 그대로 가고 CORS가 없다. 개발과 배포의 구조가 같다.
- 버린 선택지: 만든 사람도 JWT로만 알아본다. 로그인 토큰을 화면이 들고 있어야 하고, 로그아웃과 만료 처리를 직접 만들어야 한다.
- 버린 선택지: 화면, API, 실시간 서버를 각자 다른 포트로 부른다. CORS와 쿠키 설정이 늘고 배포와 구조가 달라진다.
- 버린 선택지: 실시간 서버가 연결마다 API 서버에 토큰을 물어본다. API 서버가 멈추면 문서도 못 연다.

## 감수하는 것

- 참여자 토큰은 만료 전에 되돌릴 수 없다. 링크를 닫아도 이미 받은 토큰은 30일까지 문서에 연결된다. 내보내기 기능이 필요해지면 토큰에 버전을 넣는다.
  - [결정 0036](0036-invite-settings-remove-and-delete.md)이 내보내기를 만들었다. 토큰에 버전을 넣지 않고 두 서버가 DB의 참여자 행을 본다. 실시간 서버도 서명만 확인하지 않는다.
- `JWT_SECRET`이 새면 누구나 토큰을 만든다. 두 서버만 이 값을 갖고, 바꾸면 모든 참여자가 다시 들어와야 한다.
- 참여자 색이 6개라서 한 여행에 6명까지 들어온다([design-rules.md](../mockups/design-rules.md)의 참여자 색). 7번째 사람은 이름 고르기만 할 수 있다.
- 기간은 최대 30일이다. Day 탭이 너무 많아지지 않게 한다.
- 핀 페이지 문서 `page:{핀 id}`에는 여행 id가 없어 위 확인을 그대로 쓸 수 없다. M5에서 문서 이름을 정할 때 함께 정한다.
  - [결정 0028](0028-pin-page-document-name-and-seed.md)이 이름을 `page:{여행 id}:{핀 id}`로 정했다.
- 개발할 때는 화면을 반드시 `http://localhost:5173`으로 연다. API 서버 주소로 직접 열면 로그인 리다이렉트가 맞지 않는다.
