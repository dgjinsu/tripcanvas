-- 지난 여행 보관 (결정 0108)
-- 만든 사람이 여행을 보관한 시각이다. 보관하지 않았으면 null이다. 되돌리면 다시 null이다.
-- 보관해도 여행은 그대로 열리고 고칠 수 있다. 목록에서 '보관한 여행'으로 접을 뿐이다.
-- 여행 수 상한(결정 0053)은 보관한 여행도 센다.
alter table trip add column archived_at timestamptz;

comment on column trip.archived_at is '만든 사람이 보관한 시각. 보관하지 않았으면 null이다. 목록에서 접을 뿐 여행은 그대로다';
