// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Place } from "../api/endpoints";
import { createKakaoPin } from "../collab/pins";
import { confirmPin } from "../collab/route";
import type { TripConnection } from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { TripMapScreen } from "../tripMap/TripMapScreen";

// 여행 화면에서 내보내기를 연다(결정 0065).

const KAKAO_NAME = "카카오가 준 이름";
const place: Place = {
  placeId: "900",
  name: KAKAO_NAME,
  category: null,
  address: "카카오가 준 주소",
  roadAddress: null,
  phone: null,
  lat: 35.12345,
  lng: 129.54321,
  placeUrl: "https://place.map.kakao.com/900",
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openExport({
  readOnly = false,
  synced = true,
}: { readOnly?: boolean; synced?: boolean } = {}) {
  const api = fakeFetch({
    [`GET /api/places/search?${new URLSearchParams({ query: "부산 파도카페", page: "1" })}`]:
      { status: 200, body: { places: [place], isEnd: true, totalCount: 1 } },
  });
  vi.stubGlobal("fetch", api.fetch);
  const doc = new Y.Doc();
  const ctx = { participantId: "p-me", origin: "remote" };
  const id = createKakaoPin(
    doc,
    { placeId: "900", query: "부산 파도카페" },
    ctx,
  );
  confirmPin(doc, id, 1, ctx);
  const state = {
    status: synced ? ("synced" as const) : ("connecting" as const),
    readOnly,
    localLoaded: false,
  };
  const connection: TripConnection = {
    doc,
    awareness: null,
    getState: () => state,
    reconnect: () => undefined,
    subscribe: () => () => undefined,
    destroy: () => undefined,
  };
  const loader = fakeMapLoader();
  render(
    <MemoryRouter>
      <TripMapScreen
        trip={{
          id: "t-1",
          title: "부산 2박 3일",
          startDate: "2027-03-14",
          endDate: "2027-03-16",
          region: "부산",
        }}
        participants={[
          { id: "p-me", nickname: "나", color: "#2563EB", owner: true },
        ]}
        meId="p-me"
        token="token-a"
        readOnly={readOnly}
        connection={connection}
        state={state}
        owner={null}
        loadMap={loader}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  const before = Y.encodeStateAsUpdate(doc);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "일정 내보내기" }));
  const dialog = screen.getByRole("dialog", { name: "일정 내보내기" });
  return { doc, before, user, dialog };
}

const preview = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: "복사할 글 미리 보기",
  });

describe("일정 내보내기", () => {
  it("화면이 카카오 이름을 찾았어도 글, 인쇄, 파일에는 넣지 않는다", async () => {
    let saved: Blob | null = null;
    vi.stubGlobal(
      "URL",
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => {
          saved = blob;
          return "blob:test";
        },
        revokeObjectURL: () => undefined,
      }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockReturnValue(undefined);
    const { doc, before, user, dialog } = await openExport({ readOnly: true });
    expect((await screen.findAllByText(KAKAO_NAME)).length).toBeGreaterThan(0);

    await user.click(within(dialog).getByRole("button", { name: "파일 받기" }));
    const file = await (saved as Blob | null)?.text();
    const paper = document.querySelector(".print-sheet")?.textContent;
    for (const text of [preview().value, paper, file]) {
      expect(text).toContain("파도카페");
      expect(text).toContain("place.map.kakao.com/900");
      expect(text).not.toMatch(/카카오가 준|35\.12|129\.54/);
    }
    // 문서에는 아무것도 쓰지 않는다.
    expect(Y.encodeStateAsUpdate(doc)).toEqual(before);
  });

  it("복사하면 미리 본 글이 그대로 들어간다", async () => {
    const { user } = await openExport();
    await user.click(screen.getByRole("button", { name: "글 복사" }));
    expect(await navigator.clipboard.readText()).toBe(preview().value);
    expect(screen.getByRole("button", { name: "복사했어요" })).toBeTruthy();
  });

  it("복사가 막히면 글을 골라 두고 알린다", async () => {
    const { user } = await openExport();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(
      new Error("막힘"),
    );
    await user.click(screen.getByRole("button", { name: "글 복사" }));
    expect(await screen.findByText(/복사를 막았어요/)).toBeTruthy();
    const box = preview();
    expect(document.activeElement).toBe(box);
    expect([box.selectionStart, box.selectionEnd]).toEqual([
      0,
      box.value.length,
    ]);
  });

  it("인쇄하기는 브라우저 인쇄를 부르고, 닫으면 종이 모양도 사라진다", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const { user } = await openExport();
    await user.click(screen.getByRole("button", { name: "인쇄하기" }));
    expect(print).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "닫기" }));
    expect(document.querySelector(".print-sheet")).toBeNull();
  });

  it("문서를 받기 전에는 빈 일정을 내보내지 않는다", async () => {
    const { dialog } = await openExport({ synced: false });
    expect(within(dialog).getByText("일정을 불러오는 중이에요.")).toBeTruthy();
    expect(
      within(dialog).queryByRole("button", { name: /복사|인쇄|파일/ }),
    ).toBeNull();
  });
});
