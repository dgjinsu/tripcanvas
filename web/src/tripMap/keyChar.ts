// 누른 키가 자판의 어느 글자인지 찾는다(결정 0057). 한글 자판에서도 영문 단축키를 듣게 한다.

/** `key`가 영문 자판의 글자가 아닐 때 자리(`code`)로 찾는 기호. 앞은 그냥, 뒤는 Shift와 함께 눌렀을 때다 */
const SYMBOLS: Readonly<Record<string, readonly [string, string]>> = {
  BracketLeft: ["[", "{"],
  BracketRight: ["]", "}"],
  Slash: ["/", "?"],
};

/**
 * 누른 키의 글자. 영문자는 소문자로 돌려준다. 글자 키가 아니면 null이다.
 * `key`가 영문 글자면 그대로 믿는다. 글자 자리가 다른 영문 자판에서도 적힌 글자를 따른다.
 * 한글을 켜 두면 `key`가 `ㅍ`이나 `Process`로 온다. 그때만 자판의 자리를 본다.
 */
export function keyChar(event: {
  key: string;
  code?: string;
  shiftKey: boolean;
}): string | null {
  const { key, code = "", shiftKey } = event;
  if (/^[!-~]$/.test(key)) {
    return key.toLowerCase();
  }
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  if (letter !== undefined) {
    return letter.toLowerCase();
  }
  const digit = /^Digit([0-9])$/.exec(code)?.[1];
  if (digit !== undefined) {
    return shiftKey ? null : digit;
  }
  return SYMBOLS[code]?.[shiftKey ? 1 : 0] ?? null;
}
