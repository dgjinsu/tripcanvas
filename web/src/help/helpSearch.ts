import type { HelpItem, HelpTopic } from "./helpTopics";

/** 견줄 모양. 띄어쓰기, 단추 표시(`), 따옴표를 빼고 소문자로 바꾼다 */
export function normalizeHelpText(text: string): string {
  return text.toLowerCase().replace(/[\s`"'.,?!·()]/g, "");
}

function itemText(topic: HelpTopic, item: HelpItem): string {
  return normalizeHelpText(
    [topic.title, item.question, ...item.answer].join(" "),
  );
}

/**
 * 검색어로 질문을 거른다. 띄어 쓴 말이 모두 든 질문만 남긴다.
 * 띄어쓰기는 견주지 않는다. "동선순서"와 "동선 순서"가 같다.
 * 질문이 남지 않은 주제는 뺀다. 검색어가 비었으면 모두 돌려준다.
 */
export function searchHelp(
  topics: readonly HelpTopic[],
  query: string,
): HelpTopic[] {
  const terms = query
    .split(/\s+/)
    .map(normalizeHelpText)
    .filter((term) => term !== "");
  if (terms.length === 0) {
    return [...topics];
  }
  return topics.flatMap((topic) => {
    const items = topic.items.filter((item) => {
      const text = itemText(topic, item);
      return terms.every((term) => text.includes(term));
    });
    return items.length === 0 ? [] : [{ ...topic, items }];
  });
}

/** 걸러 낸 질문 수 */
export function countHelpItems(topics: readonly HelpTopic[]): number {
  return topics.reduce((sum, topic) => sum + topic.items.length, 0);
}

/** 답 한 줄을 글과 단추 이름(`로 감싼 말)으로 나눈다 */
export function splitButtonNames(
  line: string,
): { text: string; button: boolean }[] {
  return line
    .split("`")
    .map((text, index) => ({ text, button: index % 2 === 1 }))
    .filter((part) => part.text !== "");
}
