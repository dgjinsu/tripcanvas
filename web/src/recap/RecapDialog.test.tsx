// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type {
  Participant,
  RecapContent,
  RecapState,
  Trip,
} from "../api/endpoints";
import { readLodging } from "../collab/lodging";
import { createDroppedPin } from "../collab/pins";
import { confirmPin, readRoute } from "../collab/route";
import { readDayStarts } from "../collab/schedule";
import { readTripPins } from "../collab/slots";
import { dayCount } from "../trip/days";
import type { RecapLinkApi, RecapPhotoSource } from "../tripMap/tripServices";
import { RecapDialog } from "./RecapDialog";

// 여행 기록 만들기(결정 0082). 미리 보기, 사진 고르기, 링크 켜고 끄기.

const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "부산",
};
const participants: Participant[] = [
  { id: "p-me", nickname: "진수", color: "#2563EB", owner: true },
  { id: "p-2", nickname: "민지", color: "#16A34A", owner: false },
];
const TOKEN = "T".repeat(43);
const OFF: RecapState = { token: null, updatedAt: null, photoIds: [] };

function input() {
  const doc = new Y.Doc();
  const ctx = (id: string) => ({
    participantId: "p-me",
    origin: "test",
    now: () => 1,
    newId: () => id,
  });
  createDroppedPin(
    doc,
    { position: { lat: 35.1, lng: 129.1 }, name: "해운대 바다" },
    ctx("a"),
  );
  confirmPin(doc, "a", 1, ctx("a"));
  createDroppedPin(
    doc,
    { position: { lat: 35.2, lng: 129.2 }, name: "광안리" },
    ctx("b"),
  );
  confirmPin(doc, "b", 2, ctx("b"));
  const total = dayCount(trip.startDate, trip.endDate);
  return {
    trip,
    pins: readTripPins(doc),
    route: readRoute(doc, total),
    lodging: readLodging(doc, total),
    dayStarts: readDayStarts(doc, total),
  };
}

function photosSource(
  failed: string[] = [],
): RecapPhotoSource & { asked: string[][]; signals: AbortSignal[] } {
  const asked: string[][] = [];
  const signals: AbortSignal[] = [];
  return {
    asked,
    signals,
    find: (pinIds, signal) => {
      asked.push([...pinIds]);
      signals.push(signal);
      const all = new Map([
        ["a", ["p1", "p2"]],
        ["b", ["p3"]],
      ]);
      return Promise.resolve({
        found: new Map([...all].filter(([id]) => pinIds.includes(id))),
        failed: asked.length === 1 ? failed : [],
      });
    },
    load: () => Promise.resolve(new Blob(["x"], { type: "image/jpeg" })),
  };
}

function linkApi(start: RecapState = OFF) {
  const sent: RecapContent[] = [];
  let closed = 0;
  const api: RecapLinkApi = {
    state: () => Promise.resolve(start),
    publish: (content) => {
      sent.push(content);
      return Promise.resolve({
        token: TOKEN,
        updatedAt: "2027-03-20T01:00:00Z",
        photoIds: [],
      });
    },
    close: () => {
      closed += 1;
      return Promise.resolve();
    },
  };
  return { api, sent, closed: () => closed };
}

const noMap = () => Promise.resolve(() => undefined);

beforeEach(() => {
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: () => "blob:thumb",
      revokeObjectURL: () => undefined,
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("RecapDialog", () => {
  it("만든 사람은 고른 사진과 일정으로 링크를 켜고, 다시 올리고, 끈다", async () => {
    const user = userEvent.setup();
    const photos = photosSource();
    const link = linkApi();
    render(
      <RecapDialog
        {...input()}
        ready
        onClose={() => undefined}
        participants={participants}
        owner
        photosSource={photos}
        linkApi={link.api}
        drawMap={noMap}
        origin="https://tripcanvas.example"
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "여행 기록" });
    expect(await within(dialog).findByText("링크가 꺼져 있어요")).toBeTruthy();
    expect(photos.asked).toEqual([["a", "b"]]);
    // 처음에는 곳마다 첫 장을 고른다
    const first = await screen.findByRole("button", {
      name: "해운대 바다 사진 1",
    });
    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "해운대 바다 사진 2" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    expect(
      screen
        .getByRole("button", { name: "광안리 사진 1" })
        .getAttribute("aria-pressed"),
    ).toBe("true");

    await user.click(screen.getByRole("button", { name: "광안리 사진 1" }));
    await user.click(
      screen.getByRole("checkbox", { name: "참여자 이름 넣기" }),
    );
    expect(screen.getByText("함께 간 사람: 진수, 민지")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "링크 만들기" }));

    expect(link.sent).toEqual([
      {
        people: ["진수", "민지"],
        days: [
          {
            number: 1,
            stops: [
              {
                name: "해운대 바다",
                kakaoPlaceId: null,
                lat: 35.1,
                lng: 129.1,
                visit: null,
                memo: null,
                photoIds: ["p1"],
              },
            ],
            night: null,
          },
          {
            number: 2,
            stops: [
              {
                name: "광안리",
                kakaoPlaceId: null,
                lat: 35.2,
                lng: 129.2,
                visit: null,
                memo: null,
                photoIds: [],
              },
            ],
            night: null,
          },
        ],
      },
    ]);
    const box = await screen.findByRole<HTMLInputElement>("textbox", {
      name: "기록 링크",
    });
    expect(box.value).toBe(`https://tripcanvas.example/recap/${TOKEN}`);
    expect(
      screen.getByRole("link", { name: "열어 보기" }).getAttribute("rel"),
    ).toBe("noopener noreferrer");

    await user.click(
      screen.getByRole("button", { name: "지금 내용으로 다시 올리기" }),
    );
    expect(link.sent).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "링크 끄기" }));
    const confirm = screen.getByRole("group", { name: "링크 끄기 확인" });
    await user.click(
      within(confirm).getByRole("button", { name: "그대로 두기" }),
    );
    expect(link.closed()).toBe(0);
    await user.click(screen.getByRole("button", { name: "링크 끄기" }));
    await user.click(screen.getByRole("button", { name: "끄기" }));
    expect(link.closed()).toBe(1);
    expect(await screen.findByText("링크가 꺼져 있어요")).toBeTruthy();
  });

  it("올린 기록이 있으면 그때 고른 사진을 다시 고른다", async () => {
    const link = linkApi({
      token: TOKEN,
      updatedAt: "2027-03-20T01:00:00Z",
      photoIds: ["p2"],
    });
    render(
      <RecapDialog
        {...input()}
        ready
        onClose={() => undefined}
        participants={participants}
        owner
        photosSource={photosSource()}
        linkApi={link.api}
        drawMap={noMap}
      />,
    );

    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "해운대 바다 사진 2" })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    expect(
      screen
        .getByRole("button", { name: "해운대 바다 사진 1" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("문서를 다 읽기 전에 열면 다 읽은 뒤의 일정으로 사진을 찾는다. 닫으면 찾기를 멈춘다", async () => {
    const photos = photosSource();
    const props = {
      onClose: () => undefined,
      participants,
      owner: false,
      photosSource: photos,
      linkApi: null,
      drawMap: noMap,
    };
    // 문서를 읽기 전에는 일정이 비어 있다
    const blank = new Y.Doc();
    const total = dayCount(trip.startDate, trip.endDate);
    const empty = {
      trip,
      pins: readTripPins(blank),
      route: readRoute(blank, total),
      lodging: readLodging(blank, total),
      dayStarts: readDayStarts(blank, total),
    };
    const view = render(<RecapDialog {...empty} ready={false} {...props} />);
    expect(photos.asked).toEqual([]);

    view.rerender(<RecapDialog {...input()} ready {...props} />);
    expect(
      await screen.findByRole("button", { name: "광안리 사진 1" }),
    ).toBeTruthy();
    expect(photos.asked).toEqual([["a", "b"]]);

    view.unmount();
    expect(photos.signals[0]!.aborted).toBe(true);
  });

  it("열지 못한 핀 페이지가 있으면 알리고 다시 찾는다", async () => {
    const user = userEvent.setup();
    const photos = photosSource(["b"]);
    render(
      <RecapDialog
        {...input()}
        ready
        onClose={() => undefined}
        participants={participants}
        owner={false}
        photosSource={photos}
        linkApi={null}
        drawMap={noMap}
      />,
    );

    expect(await screen.findByText(/핀 페이지 1곳을 열지 못해/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "다시 찾기" }));

    expect(photos.asked).toHaveLength(2);
    await waitFor(() =>
      expect(screen.queryByText(/핀 페이지 1곳을 열지 못해/)).toBeNull(),
    );
  });

  it("만든 사람이 아니면 미리 보기만 한다. 링크 상태도 묻지 않는다", async () => {
    const link = linkApi();
    const state = vi.spyOn(link.api, "state");
    render(
      <RecapDialog
        {...input()}
        ready
        onClose={() => undefined}
        participants={participants}
        owner={false}
        photosSource={photosSource()}
        linkApi={link.api}
        drawMap={noMap}
      />,
    );

    expect(
      screen.getByText(/링크는 여행을 만든 사람만 만들 수 있어요/),
    ).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: "광안리 사진 1" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "링크 만들기" })).toBeNull();
    expect(state).not.toHaveBeenCalled();
  });

  it("견본 여행은 사진과 링크 없이 미리 본다", () => {
    render(
      <RecapDialog
        {...input()}
        ready
        onClose={() => undefined}
        participants={participants}
        owner
        photosSource={null}
        linkApi={null}
        drawMap={noMap}
      />,
    );

    expect(screen.getByText(/견본 여행은 링크를 만들지 않아요/)).toBeTruthy();
    expect(screen.getByText("견본 여행에는 사진이 없어요.")).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 3, name: "부산 2박 3일" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "링크 만들기" })).toBeNull();
  });
});
