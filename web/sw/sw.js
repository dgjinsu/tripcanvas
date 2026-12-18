// 트립캔버스 서비스 워커(결정 0077). 인터넷이 없어도 앱 껍데기를 열게 한다.
// 이 파일은 그대로 내보내지 않는다. 빌드 때 vite.serviceWorker.ts가 아래 두 값을 채워 dist/sw.js로 만든다.
// 개발 서버(npm run dev)에는 /sw.js가 없고 등록하지도 않는다.

/** 이번 빌드의 지문. 빌드 결과가 바뀌면 이 값과 파일이 바뀌어 브라우저가 새 서비스 워커를 받는다 */
const VERSION = "__SHELL_VERSION__";
/** 미리 받아 둘 껍데기 파일(index.html, JS, CSS, 매니페스트, 아이콘) */
const SHELL_FILES = /** @type {string[]} */ ("__SHELL_FILES__");

const SHELL_PREFIX = "tripcanvas-shell-";
const SHELL_CACHE = SHELL_PREFIX + VERSION;
/** 글꼴은 빌드와 상관없이 둔다. Google Fonts가 주는 CSS와 글꼴 파일이다 */
const FONT_CACHE = "tripcanvas-fonts";
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
/** 서비스 워커가 손대지 않는 우리 주소. API, 로그인, 실시간 서버다 */
const PASS_PATHS = ["/api/", "/oauth2/", "/login/oauth2/", "/realtime"];
/** 화면을 열 때 서버를 이만큼 기다리고, 넘으면 받아 둔 껍데기로 연다 */
const PAGE_TIMEOUT_MS = 4000;
/**
 * 받아 둔 응답을 찾을 때 Vary를 보지 않는다. 서버가 `Vary: Origin`을 붙이면
 * 미리 받을 때(Origin 없음)와 화면이 모듈 스크립트를 부를 때(Origin 있음)가 달라 찾지 못한다.
 * 같은 기기의 같은 주소라 응답이 같다.
 */
const MATCH = { ignoreVary: true };

self.addEventListener("install", (event) => {
  // 하나라도 받지 못하면 설치가 실패하고, 다음에 열 때 다시 받는다.
  // skipWaiting을 부르지 않는다. 열려 있는 옛 화면은 옛 파일로 끝까지 돈다.
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_FILES)),
  );
});

self.addEventListener("activate", (event) => {
  // 옛 화면이 모두 닫힌 뒤에 여기에 온다. 이제 옛 껍데기는 아무도 쓰지 않는다.
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => key.startsWith(SHELL_PREFIX) && key !== SHELL_CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      ),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (PASS_PATHS.some((path) => url.pathname.startsWith(path))) {
      return;
    }
    event.respondWith(
      request.mode === "navigate" ? openPage(request) : shellFile(request),
    );
    return;
  }
  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(font(event));
  }
  // 나머지(카카오 지도 SDK와 지도 타일, 링크의 대표 사진)는 손대지 않는다.
  // 카카오에서 받은 것은 저장하지 않는다(결정 0007).
});

/**
 * 화면 주소(/, /trips/..., /join/...)는 서버에 먼저 묻는다. 새 버전은 다음에 열 때 바로 뜬다.
 * 서버에 닿지 못하거나 늦으면 받아 둔 index.html을 준다. 한 페이지 앱이라 주소마다 같은 파일이다.
 */
async function openPage(request) {
  try {
    return await withTimeout(fetch(request), PAGE_TIMEOUT_MS);
  } catch {
    const cached = await caches.match("/index.html", {
      ...MATCH,
      cacheName: SHELL_CACHE,
    });
    return cached ?? Response.error();
  }
}

/** 껍데기 파일은 받아 둔 것을 먼저 쓴다. 이름에 내용의 지문이 붙어 있어 바뀌지 않는다 */
async function shellFile(request) {
  const cached = await caches.match(request, MATCH);
  return cached ?? fetch(request);
}

/** 글꼴은 받아 둔 것을 먼저 주고 뒤에서 새로 받아 둔다 */
async function font(event) {
  const cache = await caches.open(FONT_CACHE);
  const cached = await cache.match(event.request, MATCH);
  const fresh = fetch(event.request).then((response) => {
    // 글꼴 CSS는 crossorigin 없이 불러서 내용을 볼 수 없는 응답(opaque)으로 온다.
    if (response.ok || response.type === "opaque") {
      void cache.put(event.request, response.clone());
    }
    return response;
  });
  if (cached) {
    event.waitUntil(fresh.catch(() => undefined));
    return cached;
  }
  return fresh;
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
