-- 결정 0014의 'DB' 절을 그대로 옮긴다.

-- 여행 요약 (결정 0010)
-- 실시간 서버가 여행 문서를 저장할 때 같은 트랜잭션에서 핀 수를 덮어쓴다.
-- API 서버는 읽기만 한다. 행이 없으면 핀 수는 0이다.
create table trip_summary (
    trip_id    uuid        primary key references trip (id) on delete cascade,
    pin_count  integer     not null check (pin_count >= 0),
    updated_at timestamptz not null
);

comment on table trip_summary is '여행 요약. 실시간 서버만 쓰고 API 서버는 읽기만 한다';

-- 한 여행에서 참여자 색이 겹치지 않게 한다.
-- 색이 6개라서 한 여행에 참여자는 6명까지다.
create unique index participant_trip_id_color_key on participant (trip_id, color);
