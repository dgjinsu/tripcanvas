// 한국어 조사를 앞 글자의 받침에 맞춘다.

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;

/** 마지막 글자에 받침이 있는지. 한글이 아니면 false다. */
export function hasFinalConsonant(word: string): boolean {
  const last = word.trim().codePointAt(word.trim().length - 1);
  if (last === undefined || last < HANGUL_START || last > HANGUL_END) {
    return false;
  }
  return (last - HANGUL_START) % 28 !== 0;
}

/** `파랑은`, `보라는` */
export function withTopic(word: string): string {
  return word + (hasFinalConsonant(word) ? "은" : "는");
}

/** `민지가`, `준호가`, `서연이` */
export function withSubject(word: string): string {
  return word + (hasFinalConsonant(word) ? "이" : "가");
}

/** `시장을`, `카페를` */
export function withObject(word: string): string {
  return word + (hasFinalConsonant(word) ? "을" : "를");
}
