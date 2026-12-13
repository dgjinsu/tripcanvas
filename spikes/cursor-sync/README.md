# M1 커서 동기화 데모

카카오맵 위에서 두 브라우저의 커서가 위도·경도로 동기화되는지 확인하는 실험이다. 버릴 수도 있는 코드라 테스트와 PR 검토를 두지 않는다([docs/workflow.md](../../docs/workflow.md)의 '기술 검증').

## 확인할 것

완료 기준은 "위치·확대가 다른 두 창에서 커서가 같은 장소를 가리킨다"이다.

- 화면 좌표와 위도·경도를 서로 바꾸는 값이 확대·이동 중에도 맞는가.
- 지도를 움직일 때 상대 커서가 같은 장소에 붙어 있는가.
- 초당 20번으로 줄여 보내도 커서가 부드럽게 보이는가.
- 화면 밖 커서를 가장자리에 띄우고, 누르면 그쪽으로 이동하는가.

## 실행

1. 저장소 루트의 `.env`에 `VITE_KAKAO_JS_KEY`를 넣는다.
2. 카카오 개발자 콘솔의 Web 플랫폼 사이트 도메인에 `http://localhost:5173`을 등록한다.
3. 이 폴더에서 실행한다.

```powershell
npm install
npm run dev
```

4. 두 창을 다른 위치·확대로 연다.

- http://localhost:5173/?level=3&name=지수
- http://localhost:5173/?lat=37.5600&lng=126.9800&level=6&name=민준

두 창의 점선 "서울역" 표시 위에 마우스를 올려, 다른 창의 커서도 같은 표시를 가리키는지 본다.

## 주소 뒤에 붙이는 값

| 값 | 뜻 | 기본 |
| --- | --- | --- |
| `lat`, `lng`, `level` | 처음 지도 위치와 확대 레벨 | 서울역, 4 |
| `name`, `color` | 내 이름과 색 | 무작위 |
| `room` | 같은 값끼리 연결된다 | `spike-cursor-sync` |
| `render` | `layer`: 화면 좌표로 바꿔 직접 그린다. `custom`: 카카오 CustomOverlay가 그린다 | `layer` |
| `smooth` | `0`이면 받은 위치 사이를 잇지 않는다 | 켬 |
| `hz` | 초당 최대 전송 횟수 | 20 |

## 지도 없이 실시간 경로만 재기

```powershell
npm run dev:server
npm run check:relay
```

두 연결 사이에서 보낸 횟수, 받은 횟수, 지연, 마지막 위치 전달 여부를 출력한다.

## 구성

| 파일 | 하는 일 |
| --- | --- |
| `server/index.ts` | Hocuspocus 서버. 저장·인증 없이 접속 상태만 퍼뜨린다 |
| `src/map/mapView.ts` | 지도 어댑터. 화면 코드는 카카오 SDK를 직접 부르지 않는다 |
| `src/localCursor.ts` | 내 커서를 위도·경도로 바꿔 초당 20번까지 보낸다 |
| `src/remoteCursors.ts` | 받은 위도·경도를 매 프레임 내 지도의 화면 좌표로 바꿔 그린다 |
| `src/session.ts` | 위를 묶고, 자동 확인용 `window.__spike`를 연다 |
