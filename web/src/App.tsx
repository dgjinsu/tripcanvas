import { Route, Routes } from "react-router";
import { DemoPage } from "./demo/DemoPage";
import { HelpPage } from "./help/HelpPage";
import { PrivacyPage } from "./legal/PrivacyPage";
import { TermsPage } from "./legal/TermsPage";
import { AccountPage } from "./pages/AccountPage";
import { HomePage } from "./pages/HomePage";
import { JoinPage } from "./pages/JoinPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { RecapPage } from "./pages/RecapPage";
import { SharePage } from "./pages/SharePage";
import { TripPage } from "./pages/TripPage";
import { PushOpenListener } from "./push/PushOpenListener";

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
