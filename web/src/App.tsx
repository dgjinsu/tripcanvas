import { Route, Routes } from "react-router";
import { HomePage } from "./pages/HomePage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { PushOpenListener } from "./push/PushOpenListener";
// 첫 화면 밖의 경로는 처음 열 때 코드를 받는다(결정 0110)
import {
  AccountPage,
  DemoPage,
  HelpPage,
  JoinPage,
  PrivacyPage,
  RecapPage,
  SharePage,
  TermsPage,
  TripPage,
} from "./lazyPages";

/** 화면 경로는 docs/architecture.md의 '주소'를 따른다. */
export default function App() {
  return (
    <>
      {/* 알림을 누르면 서비스 워커가 그 장소를 열라고 알린다(결정 0092) */}
      <PushOpenListener />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/trips/:tripId" element={<TripPage />} />
        <Route path="/join/:code" element={<JoinPage />} />
        <Route path="/share" element={<SharePage />} />
        <Route path="/demo" element={<DemoPage />} />
        <Route path="/recap/:token" element={<RecapPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/help" element={<HelpPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}
