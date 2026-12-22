import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import type * as Y from "yjs";
import { createTrip, type Me } from "../api/endpoints";
import { openTripSnapshot } from "../collab/demoImport";
import { SiteFooter } from "../components/SiteFooter";
import { TripForm } from "../components/TripForm";
import { Avatar, Notice, TopBar } from "../components/ui";
import {
  clearDemoImport,
  demoImportFormValues,
  demoImportNotes,
  hasDemoImport,
  importDemo,
  readDemoImport,
  type DemoSnapshot,
} from "../demo/demoImport";
import { OWNER_COLOR } from "../trip/colors";
import "./signup.css";

type Source =
  { status: "ready"; snapshot: DemoSnapshot; doc: Y.Doc } | { status: "gone" };

/** 담아 둔 견본을 연다. 하루가 지났거나 깨졌으면 `gone`이다 */
function openSource(): Source {
  const snapshot = readDemoImport(localStorage, Date.now());
  if (snapshot === null) {
    return { status: "gone" };
  }
  try {
    return { status: "ready", snapshot, doc: openTripSnapshot(snapshot.doc) };
  } catch {
    clearDemoImport(localStorage);
    return { status: "gone" };
  }
}

/**
 * 견본 여행을 내 여행으로 만들기(결정 0102). 로그인하고 약관에 동의한 뒤 첫 화면이 보여 준다.
 * 제목, 기간, 지역을 고르면 새 여행을 만들고 그리로 간다. 옮길 것은 여행 화면이 문서를 열 때 넣는다.
 */
export function DemoImportStep({
  me,
  onSkip,
}: {
  me: Me;
  /** 만들지 않기로 했거나 담아 둔 것이 없다. 내 여행 목록으로 간다 */
  onSkip: () => void;
}) {
  const navigate = useNavigate();
  // 읽기만 하는 문서라 연결도 저장도 없다. 화면을 떠나면 함께 버려진다.
  const [source] = useState(openSource);
  const title = useRef<HTMLHeadingElement>(null);
  const skip = useRef(onSkip);
  useEffect(() => {
    skip.current = onSkip;
  });

  useEffect(() => {
    if (source.status === "gone") {
      skip.current();
      return;
    }
    // 동의 단추가 사라졌다. 화면 읽기 프로그램이 새 제목부터 읽게 한다.
    title.current?.focus();
  }, [source]);

  if (source.status === "gone") {
    return null;
  }
  const { snapshot, doc } = source;
  return (
    <div className="page">
      <TopBar
        end={
          <Link
            to="/account"
            className="account-link"
            aria-label={`${me.nickname}님 계정`}
          >
            <Avatar nickname={me.nickname} color={OWNER_COLOR} />
            <span>{me.nickname}님</span>
          </Link>
        }
      />
      <main className="content demo-import">
        <div className="welcome-head">
          <h1 className="page-title" ref={title} tabIndex={-1}>
            견본 여행을 내 여행으로 만들어요
          </h1>
          <p className="lead">
            견본에서 해 본 것을 새 여행에 옮겨요. 제목과 기간을 고르고 만들어요.
          </p>
        </div>
        <TripForm
          heading="새 여행"
          initial={demoImportFormValues(snapshot)}
          submitLabel="여행 만들기"
          sendingLabel="만드는 중이에요"
          errorContext="createTrip"
          canCancel={false}
          onCancel={onSkip}
          submit={async (values) => {
            // 다른 탭이 먼저 만들었으면 담은 견본이 없다. 같은 여행을 또 만들지 않는다.
            if (!hasDemoImport(localStorage, Date.now())) {
              onSkip();
              return;
            }
            const created = await importDemo(doc, snapshot, values, {
              createTrip,
              storage: localStorage,
            });
            void navigate(`/trips/${created.trip.id}`);
          }}
          note={(values) => {
            const { lines, warnings } = demoImportNotes(doc, snapshot, values);
            return (
              <>
                {lines.map((line) => (
                  <p key={line} className="faint">
                    {line}
                  </p>
                ))}
                {warnings.length > 0 && (
                  <Notice tone="warn">
                    {warnings.map((line) => (
                      <span key={line}>{line}</span>
                    ))}
                  </Notice>
                )}
              </>
            );
          }}
        />
        <p className="demo-import-skip">
          <button
            type="button"
            className="btn"
            onClick={() => {
              clearDemoImport(localStorage);
              onSkip();
            }}
          >
            만들지 않기
          </button>
          <span className="faint">
            담아 둔 견본을 버리고 내 여행 목록으로 가요.
          </span>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
