-- 결정 0036: 참여자 내보내기와 여행 지우기.

-- 내보낸 참여자. 행은 지우지 않는다. 표와 핀의 참여자 id가 이름을 찾아야 한다(결정 0008).
-- 내보낸 사람의 색은 그대로 둔다. 남은 표의 색이 다른 사람과 겹치지 않게 한다.
alter table participant add column removed_at timestamptz;

-- Yjs 저장본이 어느 여행의 것인지 문서 이름에서 꺼낸다.
-- 'trip:{여행 id}'와 'page:{여행 id}:{핀 id}' 모두 두 번째 조각이 여행 id다(결정 0028).
-- 여행을 지우면 DB가 저장본도 함께 지운다. API 서버는 이 테이블을 읽거나 쓰지 않는다.
-- 지운 여행의 문서를 실시간 서버가 늦게 저장하려 하면 외래 키가 막는다.

-- 이름이 약속과 다른 행과 이미 지운 여행의 행은 열 수 없는 문서라 지운다.
delete from yjs_document
where name !~ '^(trip|page):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(:|$)';

delete from yjs_document d
where not exists (select 1 from trip t where t.id = split_part(d.name, ':', 2)::uuid);

alter table yjs_document
    add column trip_id uuid generated always as (split_part(name, ':', 2)::uuid) stored;

alter table yjs_document
    add constraint yjs_document_trip_id_fk
        foreign key (trip_id) references trip (id) on delete cascade;

create index yjs_document_trip_id_idx on yjs_document (trip_id);
