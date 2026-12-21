import { Link } from "react-router";
import { LegalArticle, LegalLayout, type LegalSection } from "./LegalLayout";
import { SITE_INFO, TERMS_EFFECTIVE_DATE, type SiteInfo } from "./siteInfo";

const S = {
  about: { id: "terms-about", title: "1. 이 약관은 무엇인가요" },
  free: { id: "terms-free", title: "2. 무료 서비스예요" },
  account: { id: "terms-account", title: "3. 로그인과 입장" },
  trip: { id: "terms-trip", title: "4. 여행과 초대 링크" },
  content: { id: "terms-content", title: "5. 내가 쓴 내용" },
  forbidden: { id: "terms-forbidden", title: "6. 하면 안 되는 일" },
  change: { id: "terms-change", title: "7. 서비스가 바뀌거나 멈출 때" },
  limit: { id: "terms-limit", title: "8. 책임의 범위" },
  update: { id: "terms-update", title: "9. 약관이 바뀔 때" },
} satisfies Record<string, LegalSection>;

/**
 * 이용약관(`/terms`, 결정 0090). 포트폴리오로 운영하는 무료 서비스에 맞게 짧게 쓴다.
 * 글을 바꾸면 `TERMS_EFFECTIVE_DATE`도 고친다.
 */
export function TermsPage({ info = SITE_INFO }: { info?: SiteInfo }) {
  return (
    <LegalLayout
      current="terms"
      title="이용약관"
      effectiveDate={TERMS_EFFECTIVE_DATE}
      sections={Object.values(S)}
      info={info}
    >
      <LegalArticle section={S.about}>
        <p>트립캔버스를 쓸 때 서로 지킬 약속을 적었어요.</p>
        <p>트립캔버스는 개인이 포트폴리오로 만들어 운영하는 서비스예요.</p>
        {info.operator !== null && <p>운영자: {info.operator}</p>}
        <p>
          여행을 만드는 사람은 카카오로 처음 로그인할 때 이 약관에 동의해요.
        </p>
        <p>
          초대받은 사람은 초대 링크로 들어오면 이 약관에 동의한 것으로 봐요.
        </p>
      </LegalArticle>

      <LegalArticle section={S.free}>
        <p>돈을 받지 않아요. 광고도 없어요.</p>
        <p>숙소나 교통을 예약하거나 결제하는 일은 하지 않아요.</p>
      </LegalArticle>

      <LegalArticle section={S.account}>
        <p>여행을 만드는 사람은 카카오로 로그인해요.</p>
        <p>초대받은 사람은 로그인 없이 닉네임과 색만 고르고 여행에 들어와요.</p>
        <p>여행을 만든 사람은 계정 설정에서 탈퇴할 수 있어요.</p>
        <p>
          탈퇴하면 내가 만든 여행이 모두 지워져요. 함께 쓰던 사람에게서도
          사라져요.
        </p>
      </LegalArticle>

      <LegalArticle section={S.trip}>
        <p>여행을 만든 사람이 초대 링크를 새로 만들거나 꺼요.</p>
        <p>만든 사람은 참여자를 내보내고 여행을 지울 수 있어요.</p>
        <p>
          링크를 가진 사람은 누구나 들어올 수 있어요. 같이 갈 사람에게만 보내
          주세요.
        </p>
        <p>
          편집 권한이 있으면 누구나 장소를 넣고, 확정하고, 지울 수 있어요. 잘못
          바꾼 것은 되돌리기로 돌려놓아요.
        </p>
      </LegalArticle>

      <LegalArticle section={S.content}>
        <p>넣은 장소, 메모, 댓글, 사진의 권리는 쓴 사람에게 있어요.</p>
        <p>트립캔버스는 그 내용을 여행을 보여 주는 데만 써요.</p>
        <p>같은 여행의 참여자는 그 내용을 같이 보고 고칠 수 있어요.</p>
      </LegalArticle>

      <LegalArticle section={S.forbidden}>
        <ul>
          <li>남의 정보나 사진을 허락 없이 올리면 안 돼요.</li>
          <li>법에 어긋나거나 남을 해치는 내용을 올리면 안 돼요.</li>
          <li>프로그램으로 서비스를 지나치게 부르거나 멈추게 하면 안 돼요.</li>
          <li>남의 초대 링크나 입장 정보를 몰래 쓰면 안 돼요.</li>
        </ul>
        <p>어기면 그 내용을 지우거나 서비스를 쓰지 못하게 할 수 있어요.</p>
      </LegalArticle>

      <LegalArticle section={S.change}>
        <p>혼자 운영하는 무료 서비스라 기능을 바꾸거나 멈출 수 있어요.</p>
        <p>오래 멈출 때는 되도록 미리 이 사이트에 알려요.</p>
        <p>중요한 일정은 여행 화면의 내보내기로 따로 남겨 두세요.</p>
      </LegalArticle>

      <LegalArticle section={S.limit}>
        <p>
          장소 정보와 이동 시간은 카카오와 OpenStreetMap에서 받은 참고 값이에요.
        </p>
        <p>거리는 직선으로 잰 값이라 실제로 가는 길과 달라요.</p>
        <p>떠나기 전에 영업시간과 가격을 한 번 더 확인해 주세요.</p>
        <p>
          서버 문제로 쓴 내용이 사라질 수 있어요. 매일 백업하지만 모두 되돌리지
          못할 수도 있어요.
        </p>
        <p>
          운영자가 일부러 하거나 크게 잘못한 경우가 아니면, 이 서비스를 쓰다
          생긴 손해를 책임지지 않아요.
        </p>
      </LegalArticle>

      <LegalArticle section={S.update}>
        <p>약관을 바꾸면 위의 시행일을 고치고 이 페이지에 올려요.</p>
        <p>
          여행을 만든 사람에게는 다음에 첫 화면을 열 때 바뀐 약관에 다시 동의를
          받아요. 동의하지 않으면 로그아웃해요.
        </p>
        <p>
          초대받은 사람은 바뀐 뒤에도 서비스를 쓰면 바뀐 약관에 동의한 것으로
          봐요.
        </p>
        {info.email !== null && (
          <p>
            궁금한 점은 메일(<a href={`mailto:${info.email}`}>{info.email}</a>
            )로 보내 주세요.
          </p>
        )}
        <p>
          쓰는 방법은 <Link to="/help">도움말</Link>에 있어요.
        </p>
      </LegalArticle>
    </LegalLayout>
  );
}
