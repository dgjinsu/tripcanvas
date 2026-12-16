-- 지운 여행의 사진 정리 (결정 0042)
-- 여행을 지우면 photo 행은 cascade로 사라지고 저장소의 파일(trips/{여행 id}/)만 남는다.
-- 여행을 지우는 트랜잭션에서 여기에 한 줄을 적는다. API 서버가 주기마다 때가 된 줄의 파일을 지우고 줄을 없앤다.
-- 저장소가 꺼져 있거나 서버가 중간에 꺼져도 줄이 남아 다시 한다.
create table trip_photo_cleanup (
    -- 지운 여행. trip 행이 이미 없으므로 외래 키를 걸지 않는다.
    trip_id    uuid        primary key,
    deleted_at timestamptz not null default now(),
    -- 이 시각이 지나야 파일을 지운다. 실패하면 뒤로 미룬다.
    run_after  timestamptz not null
);

comment on table trip_photo_cleanup is '지운 여행 중 저장소에서 사진 파일을 아직 지우지 않은 것';
