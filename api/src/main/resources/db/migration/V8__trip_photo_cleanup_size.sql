-- 지운 여행의 사진 크기 (결정 0053)
-- 저장소 전체의 사진 상한은 photo.size_bytes의 합으로 센다. 여행을 지우면 photo 행은 바로 사라지지만 파일은 한 시간쯤 남는다.
-- 그동안의 크기를 여기에 적어 함께 센다. 여행을 만들고 지우기를 되풀이해 디스크를 채우지 못하게 한다.
-- 이미 적혀 있던 줄은 크기를 알 수 없어 0이다. 한 시간 안에 사라진다.
alter table trip_photo_cleanup
    add column size_bytes bigint not null default 0;
