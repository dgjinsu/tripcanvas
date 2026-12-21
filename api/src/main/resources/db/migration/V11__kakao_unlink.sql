-- 카카오 연결 끊기 할 일 (결정 0089)
-- 탈퇴하는 트랜잭션이 한 줄을 적고, 카카오 앱 연결을 끊으면 지운다. 실패하면 남아 API 서버가 다시 한다.
-- 끊는 데 필요한 카카오 회원번호만 둔다. 닉네임과 여행은 탈퇴할 때 이미 지웠다.
create table kakao_unlink (
    kakao_account_id bigint      primary key,
    -- 탈퇴한 시각
    requested_at     timestamptz not null default now(),
    -- 이 시각이 지나면 다시 해 본다. 실패하면 뒤로 미룬다
    run_after        timestamptz not null default now(),
    -- 해 본 횟수. 실패가 이어지는지 볼 때 쓴다
    attempts         integer     not null default 0
);

comment on table kakao_unlink is '탈퇴한 사람의 카카오 앱 연결을 끊을 일. 끊으면 행을 지운다';
