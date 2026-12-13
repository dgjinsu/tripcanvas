-- docs/architecture.md '데이터 모델'의 PostgreSQL 테이블 중 M2에 필요한 넷을 만든다.
-- 문서에 있는 필드만 넣는다. id와 trip_id 같은 연결 열은 예외다.
-- 이미 적용된 마이그레이션은 고치지 않는다. 바꿀 때는 V2__… 파일을 새로 만든다.

-- 여행
create table trip (
    id         uuid         primary key,
    title      varchar(100) not null,
    start_date date         not null,
    end_date   date         not null,
    region     varchar(50)  not null,
    -- 만든 사람. 그 여행의 참여자 행을 가리킨다(아래 trip_created_by_fk).
    -- 여행을 먼저 만들고 참여자를 만든 뒤 채우므로 비어 있을 수 있다.
    created_by uuid         unique,
    constraint trip_period_check check (end_date >= start_date)
);

-- 참여자
-- 같은 사람을 어떻게 알아볼지(#9)가 정해지면 나중 마이그레이션으로 고친다.
create table participant (
    id               uuid        primary key,
    trip_id          uuid        not null references trip (id) on delete cascade,
    nickname         varchar(30) not null,
    -- '#RRGGBB'. 고를 수 있는 색은 docs/mockups/design-rules.md의 참여자 색이다.
    color            varchar(7)  not null,
    last_seen_at     timestamptz,
    -- 카카오 회원번호. 로그인한 사람(여행을 만든 사람)만 있다.
    kakao_account_id bigint,
    -- 아래 trip_created_by_fk가 (참여자 id, 여행 id) 짝으로 가리키게 한다.
    constraint participant_id_trip_id_key unique (id, trip_id)
);

create index participant_trip_id_idx on participant (trip_id);

-- 만든 사람은 같은 여행의 참여자여야 한다. 다른 여행의 참여자는 받지 않는다.
-- created_by가 비어 있으면 검사하지 않는다(MATCH SIMPLE).
alter table trip
    add constraint trip_created_by_fk
        foreign key (created_by, id) references participant (id, trip_id)
            on delete set null (created_by);

-- 초대
create table invite (
    id         uuid        primary key,
    trip_id    uuid        not null references trip (id) on delete cascade,
    -- 초대 링크에 들어가는 값이다.
    token      varchar(64) not null unique,
    -- 편집(EDIT) 또는 보기(VIEW)
    role       varchar(8)  not null,
    -- 비어 있으면 만료되지 않는다. 링크를 닫을 때 지금 시각을 넣는다.
    expires_at timestamptz,
    constraint invite_role_check check (role in ('EDIT', 'VIEW'))
);

create index invite_trip_id_idx on invite (trip_id);

-- Yjs 저장본
-- 실시간 서버(Hocuspocus)가 읽고 쓴다. API 서버는 이 테이블을 읽거나 고치지 않는다.
-- 스키마만 API 서버의 Flyway가 맡는다.
create table yjs_document (
    -- 'trip:{여행 id}' 또는 'page:{핀 id}' (docs/realtime.md)
    name     varchar(200) primary key,
    -- Y.encodeStateAsUpdate 결과
    state    bytea        not null,
    saved_at timestamptz  not null default now()
);

comment on table trip is '여행';
comment on table participant is '여행에 들어온 사람';
comment on table invite is '초대 링크';
comment on table yjs_document is 'Yjs 저장본. 실시간 서버만 읽고 쓴다';
