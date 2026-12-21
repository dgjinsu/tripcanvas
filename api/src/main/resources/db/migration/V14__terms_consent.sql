-- 약관 동의 (결정 0093)
-- 카카오로 로그인한 사람이 이용약관과 개인정보 처리방침에 동의하면 한 줄을 적는다.
-- 사람마다 마지막에 동의한 판과 시각만 둔다. 새 판에 동의하면 같은 줄을 고친다.
-- 동의하지 않으면 줄이 없고, 탈퇴하면 지운다.
create table terms_consent (
    kakao_account_id bigint      primary key,
    -- 동의한 이용약관의 판. 시행일(2026-12-21)이다
    terms_version    text        not null,
    -- 동의한 개인정보 처리방침의 판. 시행일이다
    privacy_version  text        not null,
    -- 마지막으로 동의한 시각
    agreed_at        timestamptz not null default now()
);

comment on table terms_consent is '카카오로 로그인한 사람의 약관 동의. 마지막에 동의한 판만 둔다. 탈퇴하면 지운다';
