-- 링크 미리보기 캐시 (F-11, 결정 0022)
-- 같은 링크를 하루 동안 다시 읽지 않으려고 읽은 결과를 둔다.
-- 읽기에 성공한 링크만 넣는다. 실패한 링크는 다음에 다시 읽는다.
-- 하루가 지난 행은 쓰지 않고, API 서버가 한 시간마다 지운다.
-- 카카오맵 링크는 읽지 않으므로 여기 들어오지 않는다(결정 0007).
create table link_preview (
    url         varchar(2000) primary key,  -- 조각(#)을 뗀 링크. 스킴과 호스트는 소문자다
    title       varchar(200),
    description varchar(300),
    image_url   varchar(2000),              -- 원본 사진 주소. 사진을 복사하지 않는다
    fetched_at  timestamptz   not null
);

create index link_preview_fetched_at_idx on link_preview (fetched_at);

comment on table link_preview is '링크 미리보기 캐시. 하루 보관한다';
