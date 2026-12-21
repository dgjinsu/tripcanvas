import { describe, expect, it } from "vitest";
import {
  daySummary,
  dragSheetHeight,
  isPinClear,
  mobileEdgeInsets,
  mobilePinPadding,
  mobileLayer,
  sheetFitPadding,
  sheetHeights,
  snapSheet,
  toolbarHint,
} from "./mobileSheet";

const heights = { collapsed: 212, expanded: 560 };

describe("시트 높이", () => {
  it("펼친 높이는 560이고, 낮은 화면에서는 시트 위 단추가 머리줄을 덮지 않을 만큼만 편다", () => {
    expect(sheetHeights(844)).toEqual({ collapsed: 212, expanded: 560 });
    // 머리줄 72와 시트 위의 툴바·`+` 72를 뺀다
    expect(sheetHeights(640)).toEqual({ collapsed: 212, expanded: 496 });
    // 아주 낮아도 접은 높이보다 작아지지 않는다
    expect(sheetHeights(240)).toEqual({ collapsed: 212, expanded: 212 });
  });

  it("상태 띠가 있으면 낮은 화면에서는 띠 아래까지 덜 편다", () => {
    expect(sheetHeights(640, 130).expanded).toBe(640 - 138 - 72);
    expect(sheetHeights(844, 130).expanded).toBe(560);
  });

  it("끄는 동안 높이는 끈 만큼 바뀌고 접은·펼친 높이 사이에 머문다", () => {
    expect(dragSheetHeight(212, -100, heights)).toBe(312);
    expect(dragSheetHeight(212, 50, heights)).toBe(212);
    expect(dragSheetHeight(560, -50, heights)).toBe(560);
    expect(dragSheetHeight(560, 200, heights)).toBe(360);
  });
});

describe("손을 뗀 뒤의 시트", () => {
  it("거의 움직이지 않았으면 누르기로 보고 바꾼다", () => {
    expect(snapSheet("collapsed", 3, 0, heights)).toBe("expanded");
    expect(snapSheet("expanded", -5, 0, heights)).toBe("collapsed");
  });

  it("빠르게 튕기면 그 방향으로 간다", () => {
    expect(snapSheet("collapsed", -40, -0.9, heights)).toBe("expanded");
    expect(snapSheet("expanded", 40, 0.9, heights)).toBe("collapsed");
  });

  it("천천히 놓으면 놓은 높이가 가까운 쪽으로 간다", () => {
    expect(snapSheet("collapsed", -200, -0.1, heights)).toBe("expanded");
    expect(snapSheet("collapsed", -150, -0.1, heights)).toBe("collapsed");
    expect(snapSheet("expanded", 120, 0.1, heights)).toBe("expanded");
    expect(snapSheet("expanded", 250, 0.1, heights)).toBe("collapsed");
  });
});

describe("휴대폰에서 지도 위에 뜨는 것", () => {
  it("아무것도 열지 않았으면 시트다", () => {
    expect(
      mobileLayer({ panel: null, searchOpen: false, pastePlacing: false }),
    ).toBe("sheet");
  });

  it("핀 카드와 참여자는 아래 카드, 나머지는 화면 가득이다", () => {
    expect(
      mobileLayer({ panel: "pin", searchOpen: false, pastePlacing: false }),
    ).toBe("card");
    expect(
      mobileLayer({ panel: "people", searchOpen: false, pastePlacing: false }),
    ).toBe("card");
    for (const panel of ["page", "paste", "lodging"] as const) {
      expect(
        mobileLayer({ panel, searchOpen: false, pastePlacing: false }),
      ).toBe("screen");
    }
    expect(
      mobileLayer({ panel: null, searchOpen: true, pastePlacing: false }),
    ).toBe("screen");
  });

  it("붙여 넣은 장소의 자리를 찍는 동안은 지도만 보인다", () => {
    expect(
      mobileLayer({ panel: "paste", searchOpen: false, pastePlacing: true }),
    ).toBe("placing");
  });

  it("붙여넣기의 지도로 자리를 보는 동안은 패널을 가리고 지도만 보인다", () => {
    expect(
      mobileLayer({
        panel: "paste",
        searchOpen: false,
        pastePlacing: false,
        pastePeek: true,
      }),
    ).toBe("peek");
    // 찍기가 먼저다. 다른 패널로 바뀌면 보는 중이 아니다.
    expect(
      mobileLayer({
        panel: "paste",
        searchOpen: false,
        pastePlacing: true,
        pastePeek: true,
      }),
    ).toBe("placing");
    expect(
      mobileLayer({
        panel: "pin",
        searchOpen: false,
        pastePlacing: false,
        pastePeek: true,
      }),
    ).toBe("card");
  });

  it("검색을 연 채 핀을 고르면 카드가 위다", () => {
    expect(
      mobileLayer({ panel: "pin", searchOpen: true, pastePlacing: false }),
    ).toBe("card");
  });
});

describe("그날 요약", () => {
  it("장소 수와 직선 거리 합을 쓴다", () => {
    expect(
      daySummary({ day: 2, date: "5월 4일(토)", places: 3, meters: 16_300 }),
    ).toBe("Day 2 · 5월 4일(토) · 3곳 · 직선 16.3km");
  });

  it("잴 구간이 없으면 거리를 빼고, 장소가 없으면 날짜만 쓴다", () => {
    expect(
      daySummary({ day: 1, date: "5월 3일(금)", places: 1, meters: null }),
    ).toBe("Day 1 · 5월 3일(금) · 1곳");
    expect(
      daySummary({ day: 3, date: "5월 5일(일)", places: 0, meters: null }),
    ).toBe("Day 3 · 5월 5일(일)");
  });
});

describe("툴바 안내", () => {
  it("되돌리기 안내가 먼저다", () => {
    expect(
      toolbarHint({
        undoNote: "그대로 뒀어요.",
        pastePlacing: true,
        mobile: true,
      }),
    ).toBe("그대로 뒀어요.");
  });

  it("휴대폰은 길게 누르기만 말하고, 평소 안내는 쓰지 않는다", () => {
    expect(
      toolbarHint({ undoNote: null, pastePlacing: true, mobile: true }),
    ).toBe("붙여 넣은 장소의 자리를 지도에서 길게 눌러 찍어 주세요.");
    expect(
      toolbarHint({ undoNote: null, pastePlacing: false, mobile: true }),
    ).toBeNull();
    expect(
      toolbarHint({ undoNote: null, pastePlacing: false, mobile: false }),
    ).toBe("지도를 우클릭하거나 길게 누르면 그 자리에 장소를 넣어요.");
  });

  it("보드 보기에서는 카드 끄는 방법을 알린다. 되돌리기 안내가 먼저다", () => {
    const board = { pastePlacing: false, mobile: false, board: true };
    expect(toolbarHint({ undoNote: null, ...board })).toBe(
      "카드를 끌어 Day와 순서를 정해요.",
    );
    expect(toolbarHint({ undoNote: "그대로 뒀어요.", ...board })).toBe(
      "그대로 뒀어요.",
    );
  });

  it("지도를 띄우지 못했으면 지도에 찍는 방법을 알리지 않는다", () => {
    const noMap = { pastePlacing: false, mobile: false, noMap: true };
    expect(toolbarHint({ undoNote: null, ...noMap })).toBeNull();
    expect(toolbarHint({ undoNote: "그대로 뒀어요.", ...noMap })).toBe(
      "그대로 뒀어요.",
    );
  });
});

describe("화면 밖 커서를 붙일 가장자리", () => {
  it("머리줄 아래와 시트·툴바 위 사이에 둔다", () => {
    expect(mobileEdgeInsets("sheet", "collapsed", 844)).toEqual({
      top: 90,
      right: 18,
      bottom: 302,
      left: 18,
    });
    expect(mobileEdgeInsets("sheet", "expanded", 844)?.bottom).toBe(650);
  });

  it("핀 카드가 떠 있으면 가장 큰 카드 위에, 자리를 찍는 동안에는 취소 위에 둔다", () => {
    expect(mobileEdgeInsets("card", "collapsed", 800)?.bottom).toBe(498);
    expect(mobileEdgeInsets("placing", "expanded", 800)?.bottom).toBe(86);
    expect(mobileEdgeInsets("peek", "expanded", 800)?.bottom).toBe(86);
  });

  it("상태 띠가 있으면 그 아래에 둔다", () => {
    expect(mobileEdgeInsets("sheet", "collapsed", 640, 128)?.top).toBe(154);
    // 머리줄보다 위에서 끝나면 머리줄 아래 그대로다.
    expect(mobileEdgeInsets("sheet", "collapsed", 640, 50)?.top).toBe(90);
  });

  it("이름표를 둘 높이가 남지 않으면 감춘다", () => {
    expect(mobileEdgeInsets("sheet", "expanded", 640)).toBeNull();
    expect(mobileEdgeInsets("sheet", "expanded", 740)).toBeNull();
    expect(mobileEdgeInsets("card", "collapsed", 640, 210)).toBeNull();
    expect(mobileEdgeInsets("sheet", "collapsed", 640)).not.toBeNull();
  });
});

describe("핀으로 옮길 때 비울 자리", () => {
  it("핀 카드나 시트와 툴바가 덮는 만큼 비운다", () => {
    expect(mobilePinPadding("card", "collapsed", 640)).toEqual({
      top: 72,
      right: 0,
      bottom: 384,
      left: 0,
    });
    expect(mobilePinPadding("sheet", "collapsed", 844).bottom).toBe(284);
    expect(mobilePinPadding("sheet", "expanded", 844, 128)).toMatchObject({
      top: 136,
      bottom: 632,
    });
  });

  it("붙여넣기의 자리를 보는 동안은 돌아가기 단추만 비운다", () => {
    expect(mobilePinPadding("peek", "expanded", 640, 128)).toEqual({
      top: 136,
      right: 0,
      bottom: 68,
      left: 0,
    });
  });

  it("툴바까지 비우면 자리가 없을 때는 시트만 비운다", () => {
    expect(mobilePinPadding("sheet", "expanded", 640).bottom).toBe(496);
    expect(mobilePinPadding("card", "collapsed", 640, 300).bottom).toBe(332);
  });

  it("카드 뒤나 머리줄 아래, 화면 밖의 핀만 가려졌다고 본다", () => {
    const size = { width: 360, height: 640 };
    const padding = mobilePinPadding("card", "collapsed", 640);
    const clear = (x: number, y: number) => isPinClear({ x, y }, size, padding);
    expect(clear(180, 164)).toBe(true);
    expect(clear(180, 240)).toBe(false);
    expect(clear(180, 60)).toBe(false);
    expect(clear(-20, 164)).toBe(false);
    expect(clear(350, 164)).toBe(false);
  });
});

describe("처음 지도를 맞출 때 비울 자리", () => {
  it("시트가 덮는 만큼 아래를 비운다", () => {
    expect(sheetFitPadding("collapsed", 844)).toEqual({
      top: 112,
      right: 48,
      bottom: 236,
      left: 48,
    });
    expect(sheetFitPadding("expanded", 844).bottom).toBe(584);
  });

  it("낮은 화면이면 핀을 놓을 높이를 남긴다", () => {
    expect(sheetFitPadding("expanded", 640).bottom).toBe(464);
    expect(sheetFitPadding("expanded", 120).bottom).toBe(0);
  });
});
