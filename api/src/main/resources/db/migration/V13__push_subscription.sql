-- 웹 푸시 구독 (결정 0092)
-- 여행마다, 기기마다 한 줄이다. 기기는 브라우저가 준 푸시 주소(endpoint)로 알아본다.
-- 같은 기기가 같은 여행에 다른 참여자로 다시 켜면 줄의 참여자가 바뀐다.
-- 여행을 지우면(탈퇴 포함) DB가 지운다. 참여자를 내보내거나 스스로 나가면 API 서버가 같은 트랜잭션에서 지운다.
-- 푸시 서비스가 404나 410으로 답하면 API 서버가 그 주소의 줄을 모든 여행에서 지운다.
create table push_subscription (
    trip_id        uuid          not null references trip (id) on delete cascade,
    -- 푸시 서비스가 준 주소. 알려진 푸시 서비스의 https 주소만 받는다(tripcanvas.push.endpoint-hosts). ASCII만 든다
    endpoint       varchar(1000) not null,
    -- 이 기기에서 켠 참여자. 같은 여행의 참여자여야 한다(아래 push_subscription_participant_fk)
    participant_id uuid          not null,
    -- 기기의 공개 키(P-256 65바이트)와 인증 값(16바이트). base64url이다. 알림을 이 기기만 풀 수 있게 암호화하는 데 쓴다
    p256dh         varchar(100)  not null,
    auth           varchar(50)   not null,
    -- 나를 불렀어요(mention)를 받는지
    mentions       boolean       not null,
    -- 새 댓글(comment)을 받는지. 둘 다 끄면 줄을 지운다
    comments       boolean       not null,
    created_at     timestamptz   not null default now(),
    -- 마지막으로 다시 적은 시각. 한 참여자의 기기가 상한을 넘으면 이것이 가장 오랜 줄부터 지운다
    updated_at     timestamptz   not null default now(),
    primary key (trip_id, endpoint),
    constraint push_subscription_participant_fk
        foreign key (participant_id, trip_id) references participant (id, trip_id) on delete cascade,
    constraint push_subscription_kind_check check (mentions or comments)
);

create index push_subscription_participant_id_idx on push_subscription (participant_id);

-- 푸시 서비스가 404나 410을 주면 이 주소의 줄을 여행과 상관없이 지운다.
create index push_subscription_endpoint_idx on push_subscription (endpoint);

comment on table push_subscription is '웹 푸시 구독. 여행마다 기기마다 한 줄이다';
