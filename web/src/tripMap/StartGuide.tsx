import {
  AddPersonIcon,
  CloseIcon,
  MouseIcon,
  PasteIcon,
  SearchIcon,
} from "./StateIcons";
import "./stateScreens.css";

/** 빈 여행의 시작 안내(W11). 언제 띄울지는 `emptyTrip.ts`의 `shouldShowStartGuide`가 정한다 */
export function StartGuide({
  mobile = false,
  onSearch,
  onPaste,
  onInvite,
  onClose,
}: {
  /** 휴대폰이면 검색창과 우클릭이 없다. 안내 글을 바꾼다 */
  mobile?: boolean;
  onSearch: () => void;
  onPaste: () => void;
  /** 초대 링크를 볼 수 있는 사람(만든 사람)에게만 준다. */
  onInvite?: () => void;
  onClose: () => void;
}) {
  return (
    <section className="start-guide card" aria-label="시작 안내">
      <div className="start-guide-head">
        <div className="start-guide-title">
          <strong>첫 장소를 넣어 볼까요?</strong>
          <span className="sub">세 가지 방법 중 편한 것을 골라요.</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="시작 안내 닫기"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </div>
      <ol className="start-ways">
        <li>
          <span className="way-icon">
            <SearchIcon />
          </span>
          <div className="way-text">
            <strong>검색으로 찾기</strong>
            <span className="faint">
              {mobile
                ? "장소 이름으로 찾아서 바로 넣어요."
                : "왼쪽 위 검색창에 장소 이름을 넣어요."}
            </span>
          </div>
          <button type="button" className="btn" onClick={onSearch}>
            검색하기
          </button>
        </li>
        <li>
          <span className="way-icon">
            <PasteIcon />
          </span>
          <div className="way-text">
            <strong>링크·이름 붙여넣기</strong>
            <span className="faint">
              블로그 링크나 장소 이름 목록을 한 번에 넣어요.
            </span>
          </div>
          <button type="button" className="btn" onClick={onPaste}>
            붙여넣기
          </button>
        </li>
        <li>
          <span className="way-icon">
            <MouseIcon />
          </span>
          <div className="way-text">
            <strong>
              {mobile ? "지도를 길게 눌러 찍기" : "지도 우클릭으로 찍기"}
            </strong>
            <span className="faint">
              {mobile
                ? "지도에서 원하는 곳을 길게 눌러요."
                : "지도에서 원하는 곳을 오른쪽 클릭하거나 길게 눌러요."}
            </span>
          </div>
          {!mobile && <span className="chip">우클릭</span>}
        </li>
      </ol>
      {onInvite && (
        <div className="start-guide-invite">
          <span className="sub">친구를 부르면 같이 모을 수 있어요.</span>
          <button type="button" className="btn primary" onClick={onInvite}>
            <AddPersonIcon />
            친구 초대하기
          </button>
        </div>
      )}
    </section>
  );
}
