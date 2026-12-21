-- 여행의 시간대 (결정 0095)
-- 시간대가 여럿인 나라(미국, 호주 등)에서 여행 설정으로 고른 IANA 시간대 이름이다. 예: America/New_York
-- 고르지 않았으면 null이다. 화면이 나라와 지역 글로 정한다. 국내 여행은 늘 Asia/Seoul로 센다.
-- 나라를 바꾸면서 시간대를 보내지 않으면 서버가 지운다.
alter table trip add column time_zone varchar(64);

comment on column trip.time_zone is '여행 설정에서 고른 IANA 시간대. 고르지 않았으면 null이고 화면이 나라와 지역으로 정한다';
