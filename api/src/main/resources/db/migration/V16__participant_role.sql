-- 결정 0103: 참여자 행에 권한을 적는다.

-- 이 사람이 편집 링크로 들어온 적이 있으면 EDIT, 보기 링크로만 들어왔으면 VIEW다. 초대의 role과 같은 값이다.
-- 지금 기기의 토큰 권한이 아니다. 토큰은 그대로 이번에 연 링크를 따른다(결정 0009).
-- 편집 링크로 다시 들어오면 EDIT으로 올리고, 보기 링크로 들어와도 내리지 않는다.
-- 화면은 VIEW인 사람을 준비물과 가계부의 인원에서 뺀다.

-- 누가 보기 링크로 들어왔는지는 기록이 없다. 이미 있는 행은 지금처럼 모두 세도록 EDIT으로 채운다.
-- 기본값은 남긴다. 이 열을 모르는 코드(시드, 다른 서버의 시험)가 넣은 행도 EDIT이다. API 서버는 늘 값을 적는다.
alter table participant add column role varchar(8) not null default 'EDIT';

alter table participant
    add constraint participant_role_check check (role in ('EDIT', 'VIEW'));

comment on column participant.role is '편집 링크로 들어온 적이 있으면 EDIT, 보기 링크로만 들어왔으면 VIEW. 올리기만 한다(결정 0103)';
