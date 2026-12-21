import { describe, expect, it } from "vitest";
import {
  countHelpItems,
  normalizeHelpText,
  searchHelp,
  splitButtonNames,
} from "./helpSearch";
import { HELP_TOPICS, POPULAR_QUERIES, type HelpTopic } from "./helpTopics";

const TOPICS: HelpTopic[] = [
  {
    id: "start",
    title: "시작하기와 초대",
    summary: "",
    items: [
      { id: "a", question: "초대 링크를 끌 수 있나요?", answer: ["네."] },
      {
        id: "b",
        question: "로그인해야 하나요?",
        answer: ["`견본 여행 둘러보기`를 눌러요."],
      },
    ],
  },
  {
    id: "route",
    title: "동선",
    summary: "",
    items: [
      {
        id: "c",
        question: "동선 순서는 어떻게 바꾸나요?",
        answer: ["손잡이를 끌어요."],
      },
    ],
  },
];

describe("searchHelp", () => {
  it("검색어가 비었으면 모두 돌려준다", () => {
    expect(searchHelp(TOPICS, "  ")).toEqual(TOPICS);
  });

  it("띄어 쓴 말이 모두 든 질문만 남기고 빈 주제는 뺀다", () => {
    const found = searchHelp(TOPICS, "동선 순서");
    expect(found.map((topic) => topic.id)).toEqual(["route"]);
    expect(found[0]?.items.map((item) => item.id)).toEqual(["c"]);
  });

  it("띄어쓰기와 대소문자, 단추 표시를 견주지 않는다", () => {
    expect(countHelpItems(searchHelp(TOPICS, "동선순서"))).toBe(1);
    expect(countHelpItems(searchHelp(TOPICS, "견본여행"))).toBe(1);
  });

  it("주제 이름과 답 글로도 찾는다", () => {
    expect(
      searchHelp(TOPICS, "초대 견본").flatMap((t) => t.items.map((i) => i.id)),
    ).toEqual(["b"]);
    expect(countHelpItems(searchHelp(TOPICS, "손잡이"))).toBe(1);
  });

  it("해외 여행의 검색 질문을 영어 이름 예로 찾는다", () => {
    const found = searchHelp(HELP_TOPICS, "osaka");
    expect(found.map((topic) => topic.id)).toEqual(["overseas"]);
    expect(found[0]?.items.map((item) => item.id)).toEqual(["overseas-search"]);
  });

  it("해외 여행의 검색 질문을 한국어 이름 예로도 찾는다(결정 0096)", () => {
    const found = searchHelp(HELP_TOPICS, "에펠탑");
    expect(found[0]?.items.map((item) => item.id)).toEqual(["overseas-search"]);
  });

  it("맞는 질문이 없으면 빈 목록이다", () => {
    expect(searchHelp(TOPICS, "가계부")).toEqual([]);
  });

  it("많이 찾는 말은 모두 질문을 하나 이상 찾는다", () => {
    for (const query of POPULAR_QUERIES) {
      expect(countHelpItems(searchHelp(HELP_TOPICS, query))).toBeGreaterThan(0);
    }
  });

  it("질문 id는 겹치지 않는다", () => {
    const ids = HELP_TOPICS.flatMap((topic) =>
      topic.items.map((item) => item.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("normalizeHelpText", () => {
  it("띄어쓰기와 문장 부호를 뺀다", () => {
    expect(normalizeHelpText(" `투표함`을 다시, 눌러요? ")).toBe(
      "투표함을다시눌러요",
    );
  });
});

describe("splitButtonNames", () => {
  it("`로 감싼 말을 단추 이름으로 나눈다", () => {
    expect(splitButtonNames("`추가`를 누르면 후보가 돼요.")).toEqual([
      { text: "추가", button: true },
      { text: "를 누르면 후보가 돼요.", button: false },
    ]);
  });
});
