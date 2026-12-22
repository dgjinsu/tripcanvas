import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import App from "./App";
import { matchBuildStyleOrder } from "./devStyleOrder";
import "./index.css";
import { registerServiceWorker } from "./offline/serviceWorker";

const root = document.getElementById("root");
if (!root) {
  throw new Error("#root를 찾지 못했다");
}

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);

// 한 번 연 여행은 인터넷이 없어도 열게 앱 껍데기를 받아 둔다(결정 0077). 빌드한 화면에서만 켠다.
registerServiceWorker();

// 개발 서버에서도 화면 CSS를 빌드와 같은 차례로 둔다(결정 0110).
if (import.meta.env.DEV) void matchBuildStyleOrder();
