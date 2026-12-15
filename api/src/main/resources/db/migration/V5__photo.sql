-- 사진 (#21, 결정 0034)
-- 파일은 S3 호환 저장소의 object_key에 있다. 핀 페이지에는 사진 주소(/api/trips/{여행 id}/photos/{사진 id})만 들어간다.
-- 여행의 용량 상한은 size_bytes의 합으로 센다. 핀 페이지에서 사진 블록을 지워도 행과 파일은 남는다(되돌리기).
create table photo (
    id           uuid         primary key,
    trip_id      uuid         not null references trip (id) on delete cascade,
    -- 올린 참여자. 같은 여행의 참여자여야 한다.
    uploaded_by  uuid         not null,
    -- 저장소 안의 이름. trips/{여행 id}/{무작위 id}.{확장자}
    object_key   varchar(200) not null unique,
    -- image/jpeg, image/png, image/webp. 올릴 때 파일 앞 바이트로 정한다
    content_type varchar(20)  not null,
    size_bytes   bigint       not null,
    created_at   timestamptz  not null default now(),
    constraint photo_size_check check (size_bytes > 0),
    constraint photo_uploaded_by_fk
        foreign key (uploaded_by, trip_id) references participant (id, trip_id) on delete cascade
);

create index photo_trip_id_idx on photo (trip_id);

comment on table photo is '핀 페이지에 올린 사진. 파일은 S3 호환 저장소에 있다';
