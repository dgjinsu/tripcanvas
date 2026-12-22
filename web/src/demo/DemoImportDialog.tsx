import { useState } from "react";
import { Link } from "react-router";
import { Dialog } from "../components/Dialog";
import { KakaoLoginButton, Notice } from "../components/ui";

/**
 * 견본의 `내 여행으로 만들기`(결정 0102). 무엇을 옮기는지 알리고 카카오 로그인으로 보낸다.
 * `onSave`가 견본을 이 기기에 담는다. 담지 못하면 false이고 떠나지 않는다.
 */
export function DemoImportDialog({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: () => boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <Dialog
      title="내 여행으로 만들기"
      onClose={onClose}
      className="demo-import-dialog"
    >
      <p>
        카카오로 로그인하고 약관에 동의하면 지금까지 해 본 것으로 새 여행을
        만들어요.
      </p>
      <ul className="demo-import-list">
        <li>장소, 동선, 숙소, 시각, 준비물, 가계부를 옮겨요.</li>
        <li>
          내 표와 내 댓글도 옮겨요. 견본 친구의 표와 댓글은 옮기지 않아요.
        </li>
      </ul>
      <p className="faint">
        로그인하는 동안 이 기기에 잠깐 담아 둬요. 하루가 지나면 버려요.
      </p>
      {failed && (
        <Notice tone="warn">
          이 기기에 담지 못했어요. 브라우저의 저장 공간을 확인해 주세요.
        </Notice>
      )}
      <div className="row">
        <KakaoLoginButton
          onClick={(event) => {
            if (!onSave()) {
              event.preventDefault();
              setFailed(true);
            }
          }}
        />
        <Link className="btn" to="/">
          빈 여행으로 시작하기
        </Link>
      </div>
    </Dialog>
  );
}
