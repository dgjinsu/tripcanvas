-- 여행의 나라 (결정 0088)
-- ISO 3166-1 alpha-2 대문자 두 글자다. KR이면 국내 여행이라 카카오 지도와 검색을 쓰고, 다른 나라면 해외 지도와 검색을 쓴다(결정 0087).
-- 지금 있는 여행은 모두 국내다.
alter table trip add column country varchar(2) not null default 'KR';

alter table trip add constraint trip_country_shape check (country ~ '^[A-Z]{2}$');

comment on column trip.country is '여행하는 나라. ISO 3166-1 alpha-2. KR이면 국내 여행이다';
