import { Route, Routes } from "react-router";
import { TopBar } from "./components/ui";
import { HomePage } from "./pages/HomePage";
import { JoinPage } from "./pages/JoinPage";
import { TripPage } from "./pages/TripPage";

/** 화면 경로는 docs/architecture.md의 '주소'를 따른다. */
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/trips/:tripId" element={<TripPage />} />
      <Route path="/join/:code" element={<JoinPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function NotFound() {
  return (
    <div className="page">
      <TopBar />
      <main className="content narrow">
        <section className="card">
          <h1 className="section-title">없는 화면이에요</h1>
          <p className="sub">주소를 다시 확인해 주세요.</p>
        </section>
      </main>
    </div>
  );
}
