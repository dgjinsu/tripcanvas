import { Link } from "react-router";
import { SITE_INFO, type SiteInfo } from "../legal/siteInfo";
import "./siteFooter.css";

/**
 * 지도가 없는 화면의 아래 글줄(결정 0090). 도움말, 이용약관, 개인정보 처리방침으로 간다.
 * 문의 메일이 있으면 `문의`도 둔다. 시안은 W08의 아래 글줄과 M12의 휴대폰 아래 글줄이다.
 */
export function SiteFooter({ info = SITE_INFO }: { info?: SiteInfo }) {
  return (
    <footer className="site-footer">
      <span className="site-footer-name">트립캔버스</span>
      <nav aria-label="안내" className="site-footer-links">
        <Link to="/help">도움말</Link>
        <Link to="/terms">이용약관</Link>
        <Link to="/privacy" className="strong">
          개인정보 처리방침
        </Link>
        {info.email !== null && <a href={`mailto:${info.email}`}>문의</a>}
      </nav>
    </footer>
  );
}

/**
 * 카카오 로그인 단추 아래의 한 줄. 로그인한 뒤 동의 화면에서 두 문서에 동의를 받는다(결정 0093).
 */
export function LoginConsentNote() {
  return (
    <p className="faint consent-note">
      로그인한 뒤 <Link to="/terms">이용약관</Link>과{" "}
      <Link to="/privacy">개인정보 처리방침</Link>에 동의를 받아요.
    </p>
  );
}

/**
 * 입장 단추 아래의 한 줄. 무엇을 하면 동의하는지 `action`에 쓴다.
 * 초대받은 사람은 계정이 없어 따로 동의를 받지 않고 이 안내로 갈음한다(결정 0093).
 */
export function ConsentNote({
  action,
  center = false,
}: {
  action: string;
  center?: boolean;
}) {
  return (
    <p className={center ? "faint consent-note center" : "faint consent-note"}>
      {action} <Link to="/terms">이용약관</Link>과{" "}
      <Link to="/privacy">개인정보 처리방침</Link>에 동의하는 거예요.
    </p>
  );
}
