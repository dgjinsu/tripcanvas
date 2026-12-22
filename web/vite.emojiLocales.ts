import type { Plugin } from "vite";

// 핀 페이지의 이모지 고르기(BlockNote)는 편집기 언어의 이모지 이름만 받는다. 우리는 한국어(ko)다.
// BlockNote는 24개 언어의 이름을 따로 받을 수 있게 모두 빌드 결과에 낸다. 압축해서 약 1MB다.
// 서비스 워커는 빌드 결과를 모두 받아 두므로 쓰지 않는 언어까지 기기마다 받는다(결정 0077).
// 그래서 한국어와, 언어를 못 찾을 때 BlockNote가 쓰는 영어만 남긴다(결정 0110).

/** 남길 이모지 이름 언어. BlockNote는 표에 없는 언어를 영어로 받는다 */
const KEEP = new Set(["ko", "en"]);

const EMOJI_DATA = /[\\/]@blocknote[\\/]core[\\/]dist[\\/]emoji-data\.js$/;
/** `\tko: () => import("./ko-It6g03Cy.js"),`처럼 언어 하나를 받는 줄 */
const LOCALE_LINE =
  /^\s*"?([a-z-]+)"?: \(\) => import\("\.\/[\w-]+\.js"\),?\n/gm;

/** 이모지 이름 표에서 남길 언어 밖의 줄을 뺀다. 고친 코드와 남긴 언어를 돌려준다 */
export function trimEmojiLocales(code: string): {
  code: string;
  kept: string[];
} {
  const kept: string[] = [];
  const trimmed = code.replace(LOCALE_LINE, (line, locale: string) => {
    if (KEEP.has(locale)) {
      kept.push(locale);
      return line;
    }
    return "";
  });
  return { code: trimmed, kept };
}

export function emojiLocales(): Plugin {
  return {
    name: "tripcanvas:emoji-locales",
    apply: "build",
    transform(code, id) {
      if (!EMOJI_DATA.test(id)) {
        return null;
      }
      const { code: trimmed, kept } = trimEmojiLocales(code);
      // BlockNote를 올려 표 모양이 바뀌었으면 빌드를 멈춘다. 모르고 넘어가면 이모지 이름을 못 받는다.
      if ([...KEEP].some((locale) => !kept.includes(locale))) {
        this.error(
          `BlockNote 이모지 이름 표에서 ${[...KEEP].join(", ")}를 찾지 못했다. vite.emojiLocales.ts를 고친다`,
        );
      }
      return { code: trimmed, map: null };
    },
  };
}
