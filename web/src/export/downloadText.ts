/** 글을 파일로 내려받게 한다. 서버를 거치지 않는다 */
export function downloadText(text: string, name: string, type: string): void {
  const url = URL.createObjectURL(
    new Blob([text], { type: `${type};charset=utf-8` }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // 바로 지우면 받기 전에 주소가 사라지는 브라우저가 있다.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
