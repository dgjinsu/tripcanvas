-- 결정 0091: 지금 여행에 있는 참여자만 색을 차지한다.

-- 나간 사람과 내보낸 사람의 색을 새 참여자가 고를 수 있다.
-- 색이 6개이고 지금 있는 사람끼리 겹치지 않으므로 한 여행에 지금 있는 사람은 6명까지다.
-- 나간 사람의 행은 남는다. 남은 표와 핀의 이름을 찾아야 한다(결정 0008). 화면은 그 사람을 회색으로 그린다.
drop index participant_trip_id_color_key;

create unique index participant_trip_id_color_key on participant (trip_id, color)
    where removed_at is null;
