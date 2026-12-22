// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Participant } from "../api/endpoints";
import { pageFragment, seedPage } from "../collab/pinPage";
import type { Category, DroppedPin } from "../collab/pins";
import {
  readSavedTemplates,
  saveTemplate,
  TRIP_TEMPLATES_MAX,
} from "../collab/savedTemplates";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import type { PageConnectionHandle } from "../realtime/usePageConnection";
import { PinPage } from "./PinPage";

// 핀 페이지를 틀로 저장하고, 저장한 틀을 고르고 지우는 화면(결정 0101).

const handle: { current: PageConnectionHandle } = {
  current: { state: state(), connection: null },
};

vi.mock("../realtime/usePageConnection", () => ({
  usePageConnection: () => handle.current,
}));

function state(over: Partial<ConnectionState> = {}): ConnectionState {
  return { status: "connecting", readOnly: false, localLoaded: false, ...over };
}

function fakeConnection(doc: Y.Doc): TripConnection {
  return {
    doc,
    awareness: null,
    getState: () => handle.current.state,
    subscribe: () => () => undefined,
    reconnect: () => undefined,
    destroy: () => undefined,
  };
}

const pin: DroppedPin = {
  id: "0b8f6a52-3f4e-4c1a-9d2e-1f2a3b4c5d6e",
  kind: "dropped",
  position: null,
  category: "food",
  createdBy: null,
  createdAt: null,
};

const ME: Participant = {
  id: "p-me",
  nickname: "나",
  color: "#2563EB",
  owner: false,
};
const MINJI: Participant = {
  id: "p-minji",
  nickname: "민지",
  color: "#DB2777",
  owner: false,
};
const OWNER: Participant = { ...ME, id: "p-owner", owner: true };

function renderPage(
  tripDoc: Y.Doc,
  {
    me = ME,
    category = "food",
  }: { me?: Participant | null; category?: Category } = {},
) {
  return render(
    <PinPage
      tripId="t-1"
      documentName={`page:t-1:${pin.id}`}
      token="jwt"
      pin={{ ...pin, category }}
      label="국밥집"
      place={null}
      located="missing"
      canEdit
      me={me}
      tripDoc={tripDoc}
      participants={[ME, MINJI, OWNER]}
      findAddress={() => Promise.reject(new Error("쓰지 않는다"))}
      onBack={() => undefined}
      onClose={() => undefined}
    />,
  );
}

/** 서버와 맞춘 빈 페이지 */
function blankPage() {
  const doc = new Y.Doc();
  seedPage(doc);
  handle.current = {
    state: state({ status: "synced", localLoaded: true }),
    connection: fakeConnection(doc),
  };
  return doc;
}

/** 첫 줄에 글이 있는 페이지 */
function writtenPage(text: string) {
  const doc = blankPage();
  const group = pageFragment(doc).get(0) as Y.XmlElement;
  const container = group.get(0) as Y.XmlElement;
  (container.get(0) as Y.XmlElement).insert(0, [new Y.XmlText(text)]);
  return doc;
}

let ids = 0;
function saveAs(tripDoc: Y.Doc, by: string, name: string, at: number) {
  saveTemplate(
    tripDoc,
    {
      name,
      category: "food",
      blocks: [{ type: "paragraph", content: `${name} 칸: ` }],
    },
    { participantId: by, now: () => at, newId: () => `t-${String(++ids)}` },
  );
}

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 0)));

function picker() {
  return screen.queryByRole("group", { name: "틀을 골라 시작할 수 있어요." });
}

function editable() {
  return document.querySelector("[contenteditable]");
}

afterEach(() => {
  cleanup();
  handle.current = { state: state(), connection: null };
});

describe("저장한 틀 고르기", () => {
  it("정해진 틀과 같은 줄에 두고, 누르면 그 틀이 들어간다", async () => {
    const tripDoc = new Y.Doc();
    saveAs(tripDoc, MINJI.id, "국밥 메뉴", 1);
    blankPage();
    renderPage(tripDoc);
    await settle();
    const group = picker();
    if (!group) throw new Error("빈 페이지에는 틀 고르기가 있다");
    expect(
      within(group)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual([
      "맛집·카페",
      "국밥 메뉴",
      "숙소",
      "관광·기타",
      "교통",
      "틀 정리",
    ]);

    fireEvent.click(within(group).getByRole("button", { name: "국밥 메뉴" }));
    await settle();
    expect(picker()).toBeNull();
    expect(editable()?.textContent).toContain("국밥 메뉴 칸: ");
  });

  it("남이 저장한 틀은 열어 둔 빈 페이지에도 바로 나온다", async () => {
    const tripDoc = new Y.Doc();
    blankPage();
    renderPage(tripDoc);
    await settle();
    expect(screen.queryByRole("button", { name: "틀 정리" })).toBeNull();
    act(() => saveAs(tripDoc, MINJI.id, "카페 메뉴", 1));
    expect(screen.getByRole("button", { name: "카페 메뉴" })).not.toBeNull();
  });
});

describe("틀로 저장", () => {
  it("글이 있는 페이지를 이름을 붙여 저장하고 알린다", async () => {
    const tripDoc = new Y.Doc();
    writtenPage("대표 메뉴: ");
    renderPage(tripDoc);
    await settle();
    expect(picker()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "틀로 저장" }));
    const dialog = screen.getByRole("dialog", { name: "틀로 저장" });
    const save = within(dialog).getByRole("button", { name: "저장" });
    expect((save as HTMLButtonElement).disabled).toBe(true);

    const name = within(dialog).getByRole("textbox", { name: "틀 이름" });
    await settle();
    expect(document.activeElement).toBe(name);
    fireEvent.change(name, { target: { value: "  국밥집 " } });
    fireEvent.click(save);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen
        .getByText("‘국밥집’ 틀을 저장했어요. 빈 페이지의 틀 단추에 나와요.")
        .getAttribute("role"),
    ).toBe("status");
    expect(readSavedTemplates(tripDoc)).toEqual([
      {
        id: expect.any(String) as string,
        name: "국밥집",
        category: "food",
        blocks: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "대표 메뉴: ", styles: {} }],
          },
        ],
        by: ME.id,
        at: expect.any(Number) as number,
      },
    ]);
  });

  it("여행에 틀이 가득하면 저장하지 않고 알린다", async () => {
    const tripDoc = new Y.Doc();
    for (let i = 0; i < TRIP_TEMPLATES_MAX; i++) {
      saveAs(tripDoc, MINJI.id, `틀 ${String(i)}`, i);
    }
    writtenPage("메모");
    renderPage(tripDoc);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "틀로 저장" }));
    const dialog = screen.getByRole("dialog", { name: "틀로 저장" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "틀 이름" }), {
      target: { value: "하나 더" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(within(dialog).getByRole("alert").textContent).toContain(
      `${String(TRIP_TEMPLATES_MAX)}개까지`,
    );
    expect(readSavedTemplates(tripDoc)).toHaveLength(TRIP_TEMPLATES_MAX);
  });

  it("참여자 목록에 내가 없으면 저장 단추를 두지 않는다", async () => {
    writtenPage("메모");
    renderPage(new Y.Doc(), { me: null });
    await settle();
    expect(screen.queryByRole("button", { name: "틀로 저장" })).toBeNull();
  });
});

describe("저장한 틀 지우기", () => {
  it("내 틀은 한 번 더 묻고 지운다. 남의 틀은 지우지 못한다", async () => {
    const tripDoc = new Y.Doc();
    saveAs(tripDoc, ME.id, "내 틀", 2);
    saveAs(tripDoc, MINJI.id, "민지 틀", 1);
    blankPage();
    renderPage(tripDoc);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "틀 정리" }));
    const dialog = screen.getByRole("dialog", { name: "저장한 틀" });
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    const items = within(dialog).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "내 틀내가 저장지우기",
      "민지 틀민지 저장",
    ]);

    fireEvent.click(
      within(dialog).getByRole("button", { name: "내 틀 틀 지우기" }),
    );
    const confirm = within(dialog).getByRole("group", { name: "내 틀 지우기" });
    fireEvent.click(within(confirm).getByRole("button", { name: "지우기" }));
    expect(readSavedTemplates(tripDoc).map((t) => t.name)).toEqual(["민지 틀"]);
    expect(within(dialog).getAllByRole("listitem")).toHaveLength(1);
  });

  it("여행을 만든 사람은 남의 틀도 지운다", async () => {
    const tripDoc = new Y.Doc();
    saveAs(tripDoc, MINJI.id, "민지 틀", 1);
    writtenPage("메모");
    renderPage(tripDoc, { me: OWNER });
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "틀로 저장" }));
    const dialog = screen.getByRole("dialog", { name: "틀로 저장" });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "민지 틀 틀 지우기" }),
    );
    fireEvent.click(
      within(
        within(dialog).getByRole("group", { name: "민지 틀 지우기" }),
      ).getByRole("button", { name: "그대로 두기" }),
    );
    expect(readSavedTemplates(tripDoc)).toHaveLength(1);
    expect(
      within(dialog).getByRole("button", { name: "민지 틀 틀 지우기" }),
    ).not.toBeNull();
  });
});
