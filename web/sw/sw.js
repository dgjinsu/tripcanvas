// 트립캔버스 서비스 워커(결정 0077). 인터넷이 없어도 앱 껍데기를 열게 한다.
// 공유받기(결정 0083)와 댓글 푸시 알림(결정 0092)도 받는다.
// 이 파일은 그대로 내보내지 않는다. 빌드 때 vite.serviceWorker.ts가 아래 네 값을 채워 dist/sw.js로 만든다.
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

/**
 * 공유받기(결정 0039, 0083). 매니페스트의 share_target이 글, 링크, 사진을 `POST /share`로 보낸다.
 * 아래 세 값은 src/share/sharedPhotos.ts와 같아야 한다.
 */
const SHARE_INBOX_CACHE = "tripcanvas-share";
const SHARE_INBOX_PATH = "/share-inbox/";
const SHARE_INBOX_MAX = 50;
/**
 * 사진에서 위치를 읽는 데 드는 자리를 고른다. 빌드 때 src/share/shareKeep.ts를 묶어 넣는다.
 * 화면과 같은 읽기를 돌려서, 삼성 HEIC처럼 Exif가 파일 끝에 있으면 그 자리도 고른다(결정 0083, 0084)
 */
const shareKeep =
  /** @type {{ keptRanges(file: Blob): Promise<[number, number][]> }} */ (
    /** @type {unknown} */ ("__SHARE_KEEP__")
  );
/** 자리를 고르지 못했을 때 받아 두는 앞부분(photos/photoExif.ts의 PHOTO_HEAD_BYTES) */
const SHARE_HEAD_BYTES = 256 * 1024;
/** 공유 글은 칸마다 이만큼만 주소로 넘긴다. 화면도 이만큼만 읽는다(share/sharedText.ts) */
const SHARE_TEXT_MAX = 10000;

/**
 * 받은 푸시로 띄울 알림을 정한다(결정 0092). 빌드 때 src/push/pushNotice.ts를 묶어 넣는다.
 * 받은 값의 모양 보기, 같은 장소의 알림 합치기, 여는 주소 짓기, 창 고르기다.
 */
const pushNotice = /** @type {typeof import("../src/push/pushNotice")} */ (
  /** @type {unknown} */ ("__PUSH_NOTICE__")
);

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
  const url = new URL(request.url);
  if (
    request.method === "POST" &&
    url.origin === self.location.origin &&
    url.pathname === "/share"
  ) {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== "GET") {
    return;
  }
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

/**
 * 공유받은 것을 받아 화면으로 다시 보낸다. 서버로는 보내지 않는다.
 * - 사진이 있으면 사진마다 앞부분만 받아 두고 `/share?photos={id}`로 연다. 화면이 꺼내고 지운다.
 *   지난번에 받아 두고 꺼내지 않은 사진은 지운다. 한 번에 한 공유만 둔다.
 * - 없으면 글과 링크를 `/share?title=...&text=...&url=...`로 연다. 링크 공유 화면은 그대로다.
 * 303으로 보내야 브라우저가 GET으로 다시 연다. 새로 고쳐도 다시 보내지 않는다.
 */
async function receiveShare(request) {
  const back = (search) =>
    Response.redirect(new URL("/share" + search, self.location.origin), 303);
  let form;
  try {
    form = await request.formData();
  } catch {
    return back("?failed=1");
  }
  const photos = form
    .getAll("photos")
    .filter((value) => typeof value !== "string" && value.size > 0);
  if (photos.length === 0) {
    const params = new URLSearchParams();
    for (const key of ["title", "text", "url"]) {
      const value = form.get(key);
      if (typeof value === "string" && value !== "") {
        params.set(key, value.slice(0, SHARE_TEXT_MAX));
      }
    }
    const query = params.toString();
    return back(query === "" ? "" : "?" + query);
  }
  try {
    const id = self.crypto.randomUUID();
    const taken = photos.slice(0, SHARE_INBOX_MAX);
    await caches.delete(SHARE_INBOX_CACHE);
    const cache = await caches.open(SHARE_INBOX_CACHE);
    const base = SHARE_INBOX_PATH + id + "/";
    // 사진마다 위치를 읽는 데 드는 조각만 이어 붙여 둔다. 조각의 원래 자리는 meta에 적는다.
    const kept = await Promise.all(
      taken.map(async (photo, index) => {
        const ranges = await keptRanges(photo);
        await cache.put(
          base + index,
          new Response(
            new Blob(ranges.map(([start, end]) => photo.slice(start, end))),
            { headers: { "Content-Type": "application/octet-stream" } },
          ),
        );
        return { size: photo.size, ranges };
      }),
    );
    // 사진을 다 넣은 뒤에 쓴다. 화면은 이것이 있어야 꺼낸다.
    await cache.put(
      base + "meta",
      new Response(
        JSON.stringify({
          count: taken.length,
          total: photos.length,
          photos: kept,
        }),
        { headers: { "Content-Type": "application/json" } },
      ),
    );
    return back("?photos=" + id);
  } catch {
    return back("?failed=1");
  }
}

/** @param {Blob} photo */
async function keptRanges(photo) {
  try {
    const ranges = await shareKeep.keptRanges(photo);
    if (ranges.length > 0) {
      return ranges;
    }
  } catch {
    // 아래 앞부분으로 둔다.
  }
  return [[0, Math.min(photo.size, SHARE_HEAD_BYTES)]];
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

// --- 댓글 푸시 알림(결정 0092) ---

self.addEventListener("push", (event) => {
  event.waitUntil(showPush(event.data));
});

/** @param {PushMessageData | null} data */
async function showPush(data) {
  let value = null;
  try {
    value = data ? data.json() : null;
  } catch {
    // 모양이 틀린 푸시는 띄우지 않는다.
  }
  const payload = pushNotice.parsePushPayload(value);
  if (payload === null) {
    return;
  }
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  // 그 여행을 보고 있으면 띄우지 않는다. 애플 푸시는 띄우지 않으면 구독을 끊어 늘 띄운다.
  const looking = await Promise.all(
    windows.map(async (client) => ({
      url: await currentUrl(client),
      focused: client.focused,
      visibilityState: client.visibilityState,
    })),
  );
  if (pushNotice.watchingTrip(looking, payload.tripId)) {
    const subscription = await self.registration.pushManager
      .getSubscription()
      .catch(() => null);
    if (!pushNotice.isApplePush(subscription?.endpoint)) {
      return;
    }
  }
  const tag = pushNotice.noticeTag(payload.tripId, payload.pinId);
  const shown = await self.registration
    .getNotifications({ tag })
    .catch(() => []);
  let previous = null;
  for (const notification of shown) {
    previous = pushNotice.readNoticeData(notification.data) ?? previous;
  }
  const notice = pushNotice.buildNotice(payload, previous);
  await self.registration.showNotification(notice.title, notice.options);
}

/**
 * 창이 지금 보고 있는 주소. 화면 안에서 옮긴 주소는 `client.url`에 들지 않아서, 보이고 초점이 있는 창에 묻는다.
 * 0.5초 안에 답이 없으면 `client.url`이다.
 * @param {WindowClient} client
 */
async function currentUrl(client) {
  if (!client.focused || client.visibilityState !== "visible") {
    return client.url;
  }
  const channel = new MessageChannel();
  const answer = new Promise((resolve) => {
    channel.port1.onmessage = (event) => resolve(event.data);
  });
  try {
    client.postMessage({ type: pushNotice.WHERE_MESSAGE }, [channel.port2]);
    const url = pushNotice.readWhereAnswer(
      await withTimeout(answer, 500),
      self.location.origin,
    );
    return url ?? client.url;
  } catch {
    return client.url;
  } finally {
    channel.port1.close();
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = pushNotice.readNoticeData(event.notification.data);
  if (data === null) {
    return;
  }
  event.waitUntil(openNotice(data));
});

/**
 * 열린 창이 있으면 앞으로 가져와 장소를 열라고 알린다. 그 여행 화면이면 카드만 연다.
 * 없으면 새 창을 연다. 주소는 알림에 든 값이 아니라 id로 짓는다.
 * @param {import("../src/push/pushNotice").NoticeData} data
 */
async function openNotice(data) {
  const windows = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const index = pushNotice.pickWindow(windows, data.tripId);
  const target = index === -1 ? undefined : windows[index];
  if (target) {
    try {
      const focused = await target.focus();
      focused.postMessage(pushNotice.openPinMessage(data));
      return;
    } catch {
      // 앞으로 가져오지 못하면 새 창을 연다.
    }
  }
  await self.clients.openWindow(pushNotice.noticeUrl(data));
}
