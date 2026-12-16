-- 카카오 길찾기 호출 수 (결정 0050)
-- 무료는 종류마다 하루 1,000건이고, 넘으면 돈이 들 수 있다. 우리가 먼저 멈추려고 센다.
-- 메모리에 세면 서버를 다시 띄울 때마다 처음부터 센다. 그래서 여기 둔다.
-- 횟수만 있다. 좌표, 걸리는 시간, 누가 불렀는지는 넣지 않는다(결정 0007).
create table route_call_count (
    day   date        not null,  -- Asia/Seoul의 날짜
    mode  varchar(20) not null,  -- walk, transit
    calls integer     not null,
    primary key (day, mode)
);

comment on table route_call_count is '카카오 길찾기를 부른 횟수. 날짜와 종류마다 한 줄이다';
