import type { ReactNode } from "react";
import { LegalArticle, LegalLayout, type LegalSection } from "./LegalLayout";
import { PRIVACY_EFFECTIVE_DATE, SITE_INFO, type SiteInfo } from "./siteInfo";

const S = {
  collect: { id: "privacy-collect", title: "1. 모으는 정보" },
  purpose: { id: "privacy-purpose", title: "2. 쓰는 곳" },
  keep: { id: "privacy-keep", title: "3. 보관 기간" },
  device: { id: "privacy-device", title: "4. 이 기기에 두는 것" },
  share: { id: "privacy-share", title: "5. 다른 사람에게 보이는 것" },
  vendors: { id: "privacy-vendors", title: "6. 바깥 서비스에 맡기는 일" },
  delete: { id: "privacy-delete", title: "7. 지우는 방법" },
  safety: { id: "privacy-safety", title: "8. 안전하게 지키는 방법" },
  update: { id: "privacy-update", title: "9. 이 방침이 바뀔 때" },
  contact: { id: "privacy-contact", title: "10. 개인정보 보호책임자" },
} satisfies Record<string, LegalSection>;

/**
 * 칸 둘이나 셋의 표. 머리 칸은 th scope="col", 줄 이름 칸은 th scope="row"다.
 * 휴대폰에서는 줄마다 카드로 쌓는다. 그때 `display: block`이라 낭독기가 표로 읽도록 표의 role을 직접 적는다.
 */
function Table({
  label,
  head,
  rows,
}: {
  label: string;
  head: readonly string[];
  rows: readonly (readonly [string, ...ReactNode[]])[];
}) {
  return (
    <div className="legal-table-wrap">
      <table role="table" className="legal-table" aria-label={label}>
        <thead role="rowgroup">
          <tr role="row">
            {head.map((cell) => (
              <th key={cell} role="columnheader" scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map(([name, ...cells], row) => (
            <tr key={row} role="row">
              <th role="rowheader" scope="row">
                {name}
              </th>
              {cells.map((cell, index) => (
                <td key={index} role="cell" data-label={head[index + 1]}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 개인정보 처리방침(`/privacy`, 결정 0090). 코드가 실제로 하는 일만 적는다.
 * 무엇을 어디서 읽었는지는 결정 0090의 표에 있다. 저장하는 값이 바뀌면 여기도 고치고 시행일을 바꾼다.
 */
export function PrivacyPage({ info = SITE_INFO }: { info?: SiteInfo }) {
  const sections = Object.values(S).filter(
    (section) =>
      section !== S.contact || info.operator !== null || info.email !== null,
  );
  return (
    <LegalLayout
      current="privacy"
      title="개인정보 처리방침"
      effectiveDate={PRIVACY_EFFECTIVE_DATE}
      sections={sections}
      info={info}
    >
      <p className="legal-lead">
        트립캔버스가 어떤 정보를 왜 모으고, 언제 지우는지 적었어요. 광고와
        마케팅에는 쓰지 않아요.
      </p>

      <LegalArticle section={S.collect}>
        <Table
          label="모으는 정보"
          head={["누구", "모으는 것", "언제"]}
          rows={[
            [
              "여행을 만든 사람",
              "카카오 회원번호, 카카오 닉네임",
              "카카오로 로그인할 때",
            ],
            [
              "여행을 만든 사람",
              "동의한 이용약관과 개인정보 처리방침의 판(시행일), 동의한 시각",
              "약관에 동의할 때",
            ],
            ["초대받은 사람", "고른 닉네임과 색", "초대 링크로 들어올 때"],
            [
              "여행에 든 사람 모두",
              "여행 제목·기간·나라·지역, 넣은 장소, 메모, 투표, 확정, 동선, 숙소 가격, 댓글, 준비물, 가계부, 핀 페이지의 글",
              "여행을 고칠 때",
            ],
            [
              "사진을 올린 사람",
              "핀 페이지에 올린 사진, 올린 사람과 시각",
              "사진을 올릴 때",
            ],
            [
              "알림을 켠 사람",
              "기기의 푸시 주소와 암호 키, 켠 알림 종류, 켠 여행",
              "새 소식의 ‘이 기기 알림’을 켤 때",
            ],
            [
              "접속한 사람 모두",
              "접속 주소(IP), 시각, 연 주소, 브라우저 정보",
              "서버에 접속할 때",
            ],
          ]}
        />
        <p>카카오에서는 회원번호와 닉네임만 받아요.</p>
        <p>이메일, 전화번호, 프로필 사진은 받지 않아요.</p>
        <p>장소는 검색어와 카카오 장소 번호, 또는 지도에 찍은 위치로 남아요.</p>
        <p>
          카카오에서 찾은 장소 이름, 주소, 전화는 저장하지 않아요. 볼 때마다
          다시 찾아요.
        </p>
        <p>
          해외 여행에서 찾은 장소는 OpenStreetMap 장소 번호, 이름, 위치로
          남아요. OpenStreetMap 자료는 저장해도 되는 공개 자료예요.
        </p>
        <p>
          핀 페이지에 올리는 사진은 긴 변 2000px로 다시 만들어요. 이때 사진에 든
          찍은 위치(EXIF)가 빠져요.
        </p>
        <p>
          사진으로 장소를 넣을 때는 사진을 서버로 보내지 않아요. 이 기기의
          브라우저에서 찍은 위치와 시각만 읽고 버려요.
        </p>
        <p>
          그렇게 넣은 장소에는 위치와 찍은 날이 든 이름만 남아요. 이름은 고칠 수
          있어요.
        </p>
        <p>
          지도 위 커서, 보고 있는 곳, 끄는 중인 핀, 커서 채팅 글은 접속한
          동안에만 주고받아요. 저장하지 않아요.
        </p>
      </LegalArticle>

      <LegalArticle section={S.purpose}>
        <ul>
          <li>카카오 회원번호는 여행을 만든 사람을 알아보는 데 써요.</li>
          <li>카카오 닉네임은 내 여행 목록과 참여자 목록에 보여요.</li>
          <li>
            약관 동의 기록은 어느 판에 동의했는지 알고, 판이 바뀌면 다시 묻는 데
            써요.
          </li>
          <li>
            닉네임과 색은 같은 여행 사람에게 누가 무엇을 했는지 보여 주는 데
            써요.
          </li>
          <li>여행 내용과 사진은 함께 여행을 짜고 다시 보는 데 써요.</li>
          <li>푸시 주소와 암호 키는 댓글 알림을 그 기기로 보내는 데만 써요.</li>
          <li>
            접속 기록은 장애를 찾고 서비스를 지나치게 부르는 것을 막는 데 써요.
          </li>
        </ul>
      </LegalArticle>

      <LegalArticle section={S.keep}>
        <Table
          label="보관 기간"
          head={["정보", "보관 기간"]}
          rows={[
            ["여행 내용, 사진, 참여자의 닉네임과 색", "여행을 지울 때까지"],
            [
              "카카오 회원번호와 닉네임",
              "내가 만든 여행이 남아 있는 동안, 또는 탈퇴할 때까지",
            ],
            [
              "약관 동의 기록(카카오 회원번호, 판, 시각)",
              "탈퇴할 때까지. 바뀐 판에 다시 동의하면 지난 기록을 새것으로 바꿔요",
            ],
            [
              "탈퇴 뒤 카카오 연결 끊기",
              "카카오 연결을 끊을 때까지 회원번호만 둬요. 실패하면 10분마다 다시 해요",
            ],
            [
              "접속 기록",
              "14일. 서버의 원본 로그 파일은 정해진 크기가 차면 오래된 것부터 지워요",
            ],
            [
              "알림 구독",
              "이 기기에서 끄거나, 여행에서 나가거나 내보내지거나, 여행이 지워질 때까지. 푸시 서비스가 없는 구독이라고 알리면 바로 지워요",
            ],
            ["백업", "매일 하루치를 떠서 14일 동안 둬요"],
          ]}
        />
        <p>
          알림으로 보내는 댓글 글과 장소 이름은 서버에 따로 저장하지 않아요.
        </p>
        <p>
          여행에서 나가거나 내보내져도 닉네임과 색은 여행이 지워질 때까지
          남아요. 남긴 표와 댓글에 누가 했는지 보여 주려고요.
        </p>
        <p>
          핀 페이지에서 사진을 지워도 되돌릴 수 있게 파일은 남아요. 여행을
          지우면 한 시간쯤 뒤에 파일을 지워요.
        </p>
        <p>지운 여행도 백업에는 14일까지 남아 있다가 사라져요.</p>
      </LegalArticle>

      <LegalArticle section={S.device}>
        <p>이 브라우저에 아래 것을 둬요. 서버로 보내지 않는 것도 있어요.</p>
        <Table
          label="이 기기에 두는 것"
          head={["두는 것", "쓰는 곳"]}
          rows={[
            [
              "여행 입장 정보와 초대 코드",
              "다시 들어올 때 써요. 입장 정보는 30일 동안 쓸 수 있어요",
            ],
            [
              "여행 문서와 핀 페이지 사본",
              "편집 권한일 때만 둬요. 인터넷이 끊겨도 쓰던 내용이 남아요",
            ],
            ["여행 정보 사본", "인터넷이 없을 때 연 적 있는 여행을 보여 줘요"],
            [
              "읽은 댓글, 본 소식, 다녀왔어요 표시, 단축키 설정",
              "이 기기에서만 써요. 남에게 보이지 않아요",
            ],
            [
              "여행마다 켠 알림 종류",
              "여행을 열 때 이 기기의 구독을 서버에 다시 알려요",
            ],
            ["화면 파일과 글꼴", "빨리 열고 인터넷 없이도 열게 해요"],
            [
              "공유하기로 받은 사진의 일부",
              "찍은 위치를 읽는 데만 써요. 꺼내자마자 지워요",
            ],
            [
              "쿠키",
              "로그인 상태와 요청 위조를 막는 값이에요. 광고나 분석 쿠키는 없어요",
            ],
          ]}
        />
        <p>
          로그아웃하면 내가 만든 여행의 입장 정보와 사본을 지우고, 이 기기에서
          켠 그 여행들의 알림을 꺼요.
        </p>
        <p>받은 알림은 기기의 알림 목록에 남아요.</p>
        <p>여행에서 나가거나 여행을 지우면 그 여행의 것을 모두 지워요.</p>
        <p>브라우저 설정에서 이 사이트의 데이터를 지워도 돼요.</p>
      </LegalArticle>

      <LegalArticle section={S.share}>
        <p>
          같은 여행의 참여자는 서로의 닉네임, 색, 넣은 내용, 투표, 댓글을 봐요.
          접속해 있으면 커서와 보고 있는 곳도 봐요.
        </p>
        <p>
          초대 링크를 가진 사람은 들어오기 전에도 여행 제목·기간·나라·지역,
          참여자의 닉네임과 색, 장소 수를 봐요.
        </p>
        <p>
          만든 사람이 여행 기록 링크를 켜면 링크를 가진 누구나 로그인 없이
          기록을 봐요. 기록에는 장소 이름, 메모, 방문 시각, 고른 사진이
          들어가요. 링크를 끄면 바로 지워요.
        </p>
        <p>그 밖에는 모은 정보를 다른 사람이나 회사에 넘기지 않아요.</p>
        <p>법에 따라 요구받을 때만 예외예요.</p>
      </LegalArticle>

      <LegalArticle section={S.vendors}>
        <Table
          label="바깥 서비스에 맡기는 일"
          head={["서비스", "맡기는 일", "건네는 정보"]}
          rows={[
            [
              "카카오",
              "카카오 로그인, 탈퇴할 때 연결 끊기",
              "카카오가 회원번호와 닉네임을 보내 줘요. 탈퇴하면 회원번호를 보내 연결을 끊어요",
            ],
            [
              "카카오",
              "국내 여행의 지도, 장소 검색, 위치로 주소 찾기, 가까운 역 찾기, 이동 시간",
              "검색어와 장소의 위치. 지도는 브라우저가 카카오에서 바로 받아서 접속 주소가 전해져요",
            ],
            [
              "카카오",
              "초대 링크를 카카오톡으로 보내기",
              "만든 사람이 카카오톡으로 보내기를 누를 때 여행 제목, 고른 초대 링크, 권한 안내 글이 카카오로 가요. 받은 사람의 대화방에 남아요. 초대 창을 열면 브라우저가 카카오에서 공유 기능을 받아서 접속 주소가 전해져요",
            ],
            [
              "OpenFreeMap",
              "해외 여행의 지도",
              "브라우저가 지도를 바로 받아서 접속 주소가 전해져요. 공개한 여행 기록의 해외 지도도 같아요",
            ],
            [
              "Photon (komoot의 공개 검색 서버)",
              "해외 여행의 장소 검색, 위치로 주소 찾기",
              "서버가 대신 찾아서 검색어와 위치만 보내요. 여행 지역의 위치를 함께 보내 가까운 곳을 먼저 받아요. 누가 찾는지는 보내지 않아요",
            ],
            [
              "Frankfurter (공개 환율 서버)",
              "가계부의 오늘 기준 환율",
              "서버가 대신 받아서 통화 코드만 보내요. 누가 쓰는지, 금액, 여행은 보내지 않아요",
            ],
            [
              "Nominatim (OpenStreetMap 재단의 공개 검색 서버)",
              "해외 여행에서 한국어로 장소 찾기",
              "서버가 대신 찾아서 검색어와 여행 지역 둘레만 보내요. 누가 찾는지는 보내지 않아요. 같은 검색은 서버 메모리에 하루까지 두고 다시 써요",
            ],
            ...(info.hosting === null
              ? []
              : ([
                  [
                    info.hosting,
                    "서버 운영",
                    "모든 정보가 이 회사의 서버에 저장돼요",
                  ],
                ] as const)),
            [
              "Google",
              "글꼴(Google Fonts)",
              "브라우저가 글꼴을 받을 때 접속 주소가 전해져요",
            ],
            [
              "Google, Apple, Mozilla, Microsoft의 푸시 서비스",
              "알림을 켠 기기로 댓글 알림 전하기",
              "보낸 사람 이름, 장소 이름, 댓글 글, 여행 제목을 그 기기만 풀 수 있게 암호화해 보내요. 푸시 서비스는 언제 어느 기기로 알림이 가는지 알 수 있어요",
            ],
          ]}
        />
        <p>
          어느 푸시 서비스를 거칠지는 브라우저가 정해요. 크롬과 안드로이드는
          Google, 사파리와 아이폰·아이패드는 Apple, 파이어폭스는 Mozilla, 엣지는
          Microsoft예요.
        </p>
        <p>
          휴대폰의 공유하기로 초대 링크를 보내면, 고른 앱으로 여행 제목과 초대
          링크, 권한 안내 글이 가요. 어느 앱으로 보낼지는 보내는 사람이 골라요.
        </p>
        <p>
          초대 링크의 QR 코드는 브라우저가 만들어서 아무 데도 보내지 않아요.
        </p>
        <p>
          링크를 붙여 넣으면 서버가 그 페이지를 열어 제목과 대표 사진 주소를
          읽어요.
        </p>
        <p>
          미리보기 사진은 브라우저가 그 사이트에서 바로 받아요. 그 사이트가 접속
          주소를 알 수 있어요.
        </p>
        <p>
          장소 링크(카카오맵, 네이버 지도, 구글 지도, OpenStreetMap)는 누를 때만
          그 사이트를 열어요. 그때 장소 번호나 이름, 위치가 링크에 담겨 가요.
        </p>
        <p>해외 여행의 장소 링크는 구글 지도와 OpenStreetMap으로 열려요.</p>
      </LegalArticle>

      <LegalArticle section={S.delete}>
        <ul>
          <li>
            <strong>여행 지우기.</strong> 만든 사람이 여행 설정에서 지워요. 여행
            내용, 참여자, 초대 링크, 여행 기록, 사진이 함께 지워져요. 되돌릴 수
            없어요.
          </li>
          <li>
            <strong>여행에서 나가기.</strong> 초대받은 사람은 참여자 창에서
            나가요. 이 기기의 입장 정보와 사본이 지워져요. 닉네임과 남긴 내용은
            여행에 남아요.
          </li>
          <li>
            <strong>탈퇴.</strong> 여행을 만든 사람은 계정 설정에서 탈퇴해요.
            내가 만든 여행과 약관 동의 기록이 모두 지워지고, 로그인이 끝나고,
            카카오 연결을 끊어요. 함께 쓰던 사람에게서도 그 여행이 사라져요.
          </li>
        </ul>
        <p>
          초대받아 들어간 여행의 참여자 기록은 탈퇴로 지워지지 않아요. 로그인
          없이 들어가서 누구인지 알 수 없어요. 탈퇴하기 전에 그 여행에서 나가
          주세요.
        </p>
        <p>카카오 연결은 카카오 계정 설정에서 직접 끊을 수도 있어요.</p>
        <p>남긴 내용을 지우고 싶으면 나가기 전에 직접 지워 주세요.</p>
        <p>여행 전체를 지우려면 만든 사람에게 부탁해 주세요.</p>
      </LegalArticle>

      <LegalArticle section={S.safety}>
        <ul>
          <li>모든 연결은 HTTPS로 주고받아요.</li>
          <li>사진은 같은 여행 사람만 받을 수 있어요.</li>
          <li>여행 기록에 고른 사진은 기록 링크를 가진 사람도 받아요.</li>
          <li>사진 저장소와 데이터베이스는 바깥에서 바로 닿지 않아요.</li>
          <li>
            접속 기록에 남는 초대 코드와 기록 링크의 열쇠는 가려서 적어요.
          </li>
        </ul>
      </LegalArticle>

      <LegalArticle section={S.update}>
        <p>이 방침을 바꾸면 위의 시행일을 고치고 이 페이지에 올려요.</p>
        <p>여행을 만든 사람에게는 바뀐 방침에 다시 동의를 받아요.</p>
      </LegalArticle>

      {(info.operator !== null || info.email !== null) && (
        <LegalArticle section={S.contact}>
          <p>개인정보에 대해 궁금하거나 바라는 것이 있으면 연락해 주세요.</p>
          <ul>
            {info.operator !== null && <li>이름: {info.operator}</li>}
            {info.email !== null && (
              <li>
                메일: <a href={`mailto:${info.email}`}>{info.email}</a>
              </li>
            )}
          </ul>
        </LegalArticle>
      )}
    </LegalLayout>
  );
}
