import { useEffect } from "react";
import { useNavigate } from "react-router";
import { isWhereMessage, openPinUrl, readOpenPinMessage } from "./pushNotice";

/**
 * 서비스 워커의 메시지를 받는다(결정 0092). 모양이 틀린 메시지는 버린다.
 * - "이 장소 열기"면 그 여행의 그 장소로 옮긴다. 알림을 눌렀는데 열린 창이 있으면 서비스 워커가 새 창 대신 이 창에 보낸다.
 *   주소는 메시지의 id로 짓는다.
 * - "지금 어디"면 받은 포트로 지금 주소를 돌려준다. 그 여행을 보고 있으면 알림을 띄우지 않으려고 묻는다.
 */
export function PushOpenListener() {
  const navigate = useNavigate();
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }
    const workers = navigator.serviceWorker;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== "" && event.origin !== window.location.origin) {
        return;
      }
      if (isWhereMessage(event.data)) {
        event.ports[0]?.postMessage(window.location.href);
        return;
      }
      const message = readOpenPinMessage(event.data);
      if (message !== null) {
        void navigate(openPinUrl(message));
      }
    };
    workers.addEventListener("message", onMessage);
    // 문서를 다 읽기 전에 온 메시지도 받는다.
    workers.startMessages();
    return () => workers.removeEventListener("message", onMessage);
  }, [navigate]);
  return null;
}
