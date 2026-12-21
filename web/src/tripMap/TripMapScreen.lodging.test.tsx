// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Participant, Trip } from "../api/endpoints";
import { createDroppedPin } from "../collab/pins";
import { confirmPin } from "../collab/route";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { TripMapScreen } from "./TripMapScreen";

// 숙소 반경 원(결정 0080). 숙소 비교를 연 동안만 지도에 그리고, 문서와 접속 상태에는 쓰지 않는다.

const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "busan",
};
const participants: Participant[] = [
  { id: "p-owner", nickname: "진수", color: "#2563EB", owner: true },
];
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};
const REMOTE = Symbol("remote");

Element.prototype.scrollIntoView = vi.fn();

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function lodgingDoc() {
  const doc = new Y.Doc();
  // 핀은 만든 시각 순이고, 시각이 같으면 무작위 id 순이다. 같은 밀리초에 만들어도 순서가 같게 1ms씩 띄운다.
  let at = Date.now();
  const ctx = { participantId: "p-owner", origin: REMOTE, now: () => at++ };
  const add = (name: string, lat: number, category = "lodging" as const) =>
    createDroppedPin(
      doc,
      { position: { lat, lng: 129.1 }, name, category },
      ctx,
    );
  const sea = add("바다 호텔", 35.15);
  const station = add("역 앞 호텔", 35.2);
  const market = createDroppedPin(
    doc,
    { position: { lat: 35.155, lng: 129.1 }, name: "시장" },
    ctx,
  );
  confirmPin(doc, market, 1, ctx);
  return { doc, sea, station };
}

async function show(doc: Y.Doc) {
  vi.stubGlobal("fetch", fakeFetch({}).fetch);
  const connection: TripConnection = {
    doc,
    awareness: null,
    getState: () => synced,
    subscribe: () => () => undefined,
    reconnect: () => undefined,
    destroy: () => undefined,
  };
  const loader = fakeMapLoader();
  render(
    <MemoryRouter>
      <TripMapScreen
        trip={trip}
        participants={participants}
        meId="p-owner"
        token="token-a"
        readOnly={false}
        connection={connection}
        state={synced}
        owner={null}
        loadMap={loader}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  return loader.created()!;
}

describe("숙소 반경 원", () => {
  it("숙소 비교를 연 동안 숙소마다 걸어서 15분(1.2km) 원을 옅게 그리고, 닫으면 내린다", async () => {
    const { doc } = lodgingDoc();
    const map = await show(doc);
    expect(map.circles()).toEqual([]);
    const before = Y.encodeStateAsUpdate(doc);

    await userEvent.click(screen.getByRole("button", { name: "숙소" }));
    expect(map.circles().map((c) => [c.center.lat, c.radius])).toEqual([
      [35.15, 1200],
      [35.2, 1200],
    ]);
    // 시장(약 560m)은 바다 호텔의 원 안에만 든다.
    expect(
      screen.getByRole("columnheader", { name: "걸어서 15분 안" }),
    ).toBeTruthy();
    expect(
      screen.getAllByText(/^확정 [01]곳$/).map((e) => e.textContent),
    ).toEqual(expect.arrayContaining(["확정 1곳", "확정 0곳"]));

    await userEvent.click(screen.getByRole("button", { name: "걸어서 10분" }));
    expect(map.circles().map((c) => c.radius)).toEqual([800, 800]);

    await userEvent.click(
      screen.getByRole("button", { name: "지도에 반경 원" }),
    );
    expect(map.circles()).toEqual([]);
    await userEvent.click(
      screen.getByRole("button", { name: "지도에 반경 원" }),
    );
    expect(map.circles()).toHaveLength(2);

    // 화면 상태라 문서는 그대로다.
    expect(Y.encodeStateAsUpdate(doc)).toEqual(before);

    await userEvent.click(screen.getByRole("button", { name: "숙소" }));
    expect(map.circles()).toEqual([]);
  });

  it("고른 숙소만이면 마우스를 올린 숙소의 원만 진하게 그린다", async () => {
    const { doc } = lodgingDoc();
    const map = await show(doc);
    await userEvent.click(screen.getByRole("button", { name: "숙소" }));
    await userEvent.click(screen.getByRole("button", { name: "고른 숙소만" }));
    expect(map.circles()).toEqual([]);

    const row = screen.getByRole("rowheader", { name: /역 앞 호텔/ })
      .parentElement as HTMLElement;
    fireEvent.pointerEnter(row, { pointerType: "mouse" });
    expect(
      map.circles().map((c) => [c.center.lat, c.style.strokeWidth]),
    ).toEqual([[35.2, 2]]);
    fireEvent.pointerLeave(row, { pointerType: "mouse" });
    expect(map.circles()).toEqual([]);
  });
});
