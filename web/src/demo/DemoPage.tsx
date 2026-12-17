import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Loading } from "../components/ui";
import type { MapLoader } from "../map/mapView";
import { TripMapScreen } from "../tripMap/TripMapScreen";
import "./demo.css";
import { DEMO_PARTICIPANTS, ME } from "./demoTrip";
import { DEMO_STATE, openDemo, type Demo } from "./openDemo";

function prefersStill(): boolean {
  // jsdom처럼 matchMedia가 없으면 움직인다고 본다.
  return (
    !!window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * `/demo`. 로그인 없이 견본 여행을 만져 본다(결정 0068).
 * 진짜 여행과 같은 화면을 쓰고 연결과 바깥에 맡기는 일만 바꿔 끼운다. 새로 고치면 처음으로 돌아간다.
 */
export function DemoPage({ loadMap }: { loadMap?: MapLoader }) {
  const [demo, setDemo] = useState<Demo | null>(null);

  useEffect(() => {
    const opened = openDemo({ now: Date.now(), still: prefersStill() });
    let active = true;
    // effect 안에서 바로 setState하지 않고 다음 차례에 넘긴다(useTripConnection과 같다).
    queueMicrotask(() => {
      if (active) {
        setDemo(opened);
      }
    });
    return () => {
      active = false;
      opened.connection.destroy();
      setDemo(null);
    };
  }, []);

  return (
    <div className="demo-page">
      <header className="demo-bar">
        <p>
          <strong>견본 여행이에요. 바꿔도 저장되지 않아요.</strong>{" "}
          <span>‘숙소’를 눌러 비교하고 투표해 보세요.</span>
        </p>
        <Link className="btn" to="/">
          내 여행 만들기
        </Link>
      </header>
      <div className="demo-stage">
        {demo === null ? (
          <Loading />
        ) : (
          <TripMapScreen
            trip={demo.trip}
            participants={DEMO_PARTICIPANTS}
            meId={ME}
            token=""
            readOnly={false}
            connection={demo.connection}
            state={DEMO_STATE}
            owner={null}
            services={demo.services}
            {...(loadMap ? { loadMap } : {})}
          />
        )}
      </div>
    </div>
  );
}
