// 서비스 워커 등록(결정 0077). 빌드한 화면에서만 켠다.
// 개발 서버에서는 켜지 않는다. 받아 둔 파일이 HMR로 바뀐 파일을 가린다.

const SCRIPT = "/sw.js";

export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator)) {
    return;
  }
  const workers = navigator.serviceWorker;
  if (!import.meta.env.PROD) {
    // 같은 주소에서 빌드 결과를 띄운 적이 있으면 그때 등록한 것이 남아 있다. 개발 중에는 치운다.
    void workers.getRegistrations().then((registrations) => {
      for (const registration of registrations) {
        const worker =
          registration.active ??
          registration.waiting ??
          registration.installing;
        if (worker && new URL(worker.scriptURL).pathname === SCRIPT) {
          void registration.unregister();
        }
      }
    });
    return;
  }
  // 첫 화면을 그리는 데 쓸 망을 뺏지 않게 다 뜬 뒤에 등록한다.
  window.addEventListener("load", () => {
    workers.register(SCRIPT).catch((error: unknown) => {
      // 등록하지 못해도 화면은 그대로 쓴다. 끊겼을 때 열 수 없을 뿐이다.
      console.warn("서비스 워커를 등록하지 못했다", error);
    });
  });
}
