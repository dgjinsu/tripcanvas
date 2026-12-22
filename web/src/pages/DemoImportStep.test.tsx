// @vitest-environment jsdom
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { readPins } from "../collab/pins";
import { readVotes } from "../collab/votes";
import {
  DEMO_IMPORT_KEY,
  DEMO_IMPORT_TTL_MS,
  saveDemoImport,
} from "../demo/demoImport";
import { demoSearchPlaces } from "../demo/demoServices";
import { DEMO_PARTICIPANTS, demoTrip, ME, seedDemo } from "../demo/demoTrip";
import { CURRENT_VERSIONS } from "../legal/consent";
import { fakeConnection } from "../test/fakeConnection";
import { fakeFetch, makeToken, problem, type FakeReply } from "../test/helpers";
import { renderApp } from "../test/renderApp";

// 견본 여행을 내 여행으로 만들기(결정 0102). 견본을 담아 두고 로그인한 뒤 첫 화면의 흐름이다.

vi.mock("../realtime/tripConnection", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connectTrip: (await import("../test/fakeConnection")).fakeConnection
    .connectTrip,
}));
vi.mock("../map/kakaoMapView", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadKakaoMap: (await import("../test/fakeMapView")).fakeMapLoader(),
}));

const me = { id: "p-me", nickname: "진수", color: "#2563EB", owner: true };
const AGREED = {
  nickname: "진수",
  consent: { ...CURRENT_VERSIONS, agreedAt: "2026-12-21T12:00:00Z" },
  consentRequired: false,
};

/** 견본을 열어 이 기기에 담는다. 담은 여행 정보를 돌려준다 */
function keepDemo(now = Date.now()) {
  const doc = new Y.Doc();
  seedDemo(doc, now);
  const trip = demoTrip(now);
  saveDemoImport(localStorage, {
    trip,
    doc,
    me: ME,
    names: Object.fromEntries(
      DEMO_PARTICIPANTS.map((person) => [person.id, person.nickname]),
    ),
    places: demoSearchPlaces(),
    now,
  });
  return trip;
}

/** 로그인한 사람. `firstTime`이면 아직 약관에 동의하지 않았다 */
function loggedIn(
  { firstTime }: { firstTime: boolean },
  extra: Record<string, FakeReply> = {},
) {
  let state: "pending" | "agreed" | "out" = firstTime ? "pending" : "agreed";
  const created: { trip?: Record<string, unknown> } = {};
  const api = fakeFetch({
    "GET /api/me": () =>
      state === "out"
        ? problem(401, "UNAUTHORIZED")
        : state === "agreed"
          ? { status: 200, body: AGREED }
          : {
              status: 200,
              body: { nickname: "진수", consent: null, consentRequired: true },
            },
    "POST /api/me/consent": () => {
      state = "agreed";
      return { status: 200, body: AGREED };
    },
    "POST /api/logout": () => {
      state = "out";
      return { status: 204 };
    },
    "GET /api/trips": { status: 200, body: [] },
    "POST /api/trips": (request) => {
      created.trip = { id: "t-new", ...(request.body as object) };
      return {
        status: 201,
        body: {
          trip: created.trip,
          participantToken: makeToken({ trip: "t-new", sub: "p-me" }),
        },
      };
    },
    "GET /api/trips/t-new": () => ({ status: 200, body: created.trip }),
    "GET /api/trips/t-new/participants": { status: 200, body: [me] },
    "GET /api/trips/t-new/invites": problem(401, "UNAUTHORIZED"),
    ...extra,
  });
  vi.stubGlobal("fetch", api.fetch);
  return api;
}

const location = () => screen.getByTestId("location").textContent;

beforeEach(() => {
  document.cookie = "XSRF-TOKEN=csrf-1";
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("견본 여행을 내 여행으로 만들기 (결정 0102)", () => {
  it("처음 로그인하면 동의한 뒤 환영 화면 대신 가져오기를 보이고, 만들면 새 여행에 견본이 들어간다", async () => {
    const trip = keepDemo();
    const api = loggedIn({ firstTime: true });
    renderApp("/");

    await userEvent.click(await screen.findByLabelText("모두 동의해요"));
    await userEvent.click(
      screen.getByRole("button", { name: "동의하고 시작하기" }),
    );

    const title = await screen.findByRole("heading", {
      name: "견본 여행을 내 여행으로 만들어요",
    });
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(screen.queryByRole("heading", { name: "진수님, 환영해요" })).toBe(
      null,
    );
    expect(screen.getByLabelText<HTMLInputElement>("제목").value).toBe(
      "부산 2박 3일",
    );
    expect(screen.getByLabelText<HTMLInputElement>("시작 날짜").value).toBe(
      trip.startDate,
    );
    expect(screen.getByLabelText<HTMLInputElement>("지역").value).toBe("부산");
    expect(
      screen.getByText(/^장소 \d+곳, 준비물 3개, 가계부 0줄을/),
    ).toBeTruthy();
    expect(screen.getByText(/^내 표 1개와 내 댓글 0개도 옮겨요/)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "여행 만들기" }));

    await waitFor(() => expect(location()).toBe("/trips/t-new"));
    const sent = api.calls.find(
      (c) => c.method === "POST" && c.url === "/api/trips",
    );
    expect(sent?.body).toMatchObject({
      title: "부산 2박 3일",
      startDate: trip.startDate,
      endDate: trip.endDate,
      region: "부산",
    });
    expect(localStorage.getItem(DEMO_IMPORT_KEY)).toBeNull();

    // 여행 화면이 문서를 열 때 넣는다(결정 0079와 같은 길).
    await screen.findByRole("heading", { name: "부산 2박 3일" });
    const doc = fakeConnection.lastDoc();
    const gamcheon = readPins(doc).find((pin) => pin.name === "감천문화마을");
    expect(gamcheon).toBeTruthy();
    expect(
      readVotes(doc)
        .get(gamcheon?.id ?? "")
        ?.map((voter) => voter.participantId),
    ).toEqual(["p-me"]);
  });

  it("이미 동의한 사람은 바로 가져오기를 본다. 만들지 않기를 누르면 담은 견본을 버리고 내 여행 목록으로 간다", async () => {
    keepDemo();
    const api = loggedIn({ firstTime: false });
    renderApp("/");

    await screen.findByRole("heading", {
      name: "견본 여행을 내 여행으로 만들어요",
    });
    await userEvent.click(screen.getByRole("button", { name: "만들지 않기" }));

    expect(await screen.findByText(/^아직 만든 여행이 없어요/)).toBeTruthy();
    expect(localStorage.getItem(DEMO_IMPORT_KEY)).toBeNull();
    expect(
      api.calls.some((c) => c.url === "/api/trips" && c.method === "POST"),
    ).toBe(false);
  });

  it("다른 탭이 먼저 만들어 담은 견본이 없어졌으면 또 만들지 않고 내 여행 목록으로 간다", async () => {
    keepDemo();
    const api = loggedIn({ firstTime: false });
    renderApp("/");

    await screen.findByRole("heading", {
      name: "견본 여행을 내 여행으로 만들어요",
    });
    localStorage.removeItem(DEMO_IMPORT_KEY);
    await userEvent.click(screen.getByRole("button", { name: "여행 만들기" }));

    expect(await screen.findByText(/^아직 만든 여행이 없어요/)).toBeTruthy();
    expect(location()).toBe("/");
    expect(
      api.calls.some((c) => c.url === "/api/trips" && c.method === "POST"),
    ).toBe(false);
  });

  it("약관에 동의하지 않으면 담은 견본을 버린다", async () => {
    keepDemo();
    loggedIn({ firstTime: true });
    renderApp("/");

    await userEvent.click(
      await screen.findByRole("button", { name: "동의하지 않아요" }),
    );

    expect(
      await screen.findByText(
        "약관에 동의하지 않아 가입하지 않았어요. 로그아웃했어요.",
      ),
    ).toBeTruthy();
    expect(localStorage.getItem(DEMO_IMPORT_KEY)).toBeNull();
  });

  it("담은 지 하루가 지났으면 내 여행 목록을 보이고 담은 것을 지운다", async () => {
    keepDemo(Date.now() - DEMO_IMPORT_TTL_MS - 1000);
    loggedIn({ firstTime: false });
    renderApp("/");

    expect(await screen.findByText(/^아직 만든 여행이 없어요/)).toBeTruthy();
    expect(localStorage.getItem(DEMO_IMPORT_KEY)).toBeNull();
  });

  it("로그인하지 못했으면 첫 화면이 담아 둔 것을 알린다", async () => {
    keepDemo();
    vi.stubGlobal(
      "fetch",
      fakeFetch({ "GET /api/me": problem(401, "UNAUTHORIZED") }).fetch,
    );
    renderApp("/?login=failed");

    expect(
      await screen.findByText(
        "견본에서 해 본 것을 담아 뒀어요. 카카오로 시작하면 내 여행으로 만들어요.",
      ),
    ).toBeTruthy();
    expect(localStorage.getItem(DEMO_IMPORT_KEY)).not.toBeNull();
  });
});
