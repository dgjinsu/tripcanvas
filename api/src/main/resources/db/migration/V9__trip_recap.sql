-- 여행 기록 공유 (결정 0082)
-- 만든 사람이 켠 기록 하나를 로그인 없이 여는 링크로 나눈다. 여행마다 하나다. 끄면 행을 지운다.
-- summary는 브라우저가 여행 문서로 만든 요약이다. 사람이 쓴 이름, 메모, 방문 시각, 찍은 좌표, 카카오 장소 id만 든다(결정 0007).
-- 여행 제목과 기간은 여기에 두지 않고 trip에서 읽는다.
create table trip_recap (
    trip_id    uuid        primary key references trip (id) on delete cascade,
    -- 링크의 토큰. 무작위 32바이트를 base64url로 쓴 43자다. 다시 켜면 새로 만든다
    token      varchar(43) not null unique,
    summary    jsonb       not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- 기록에 고른 사진. 여기 있는 사진만 기록의 토큰으로 받을 수 있다.
-- 같은 여행의 사진인지는 API 서버가 넣을 때 본다.
create table trip_recap_photo (
    trip_id  uuid     not null references trip_recap (trip_id) on delete cascade,
    photo_id uuid     not null references photo (id) on delete cascade,
    position smallint not null,
    primary key (trip_id, photo_id)
);

comment on table trip_recap is '로그인 없이 보는 여행 기록. 끄면 행을 지운다';
comment on table trip_recap_photo is '여행 기록에 고른 사진. 이 사진만 기록의 토큰으로 내준다';
