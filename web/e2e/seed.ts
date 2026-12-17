import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { POSTGRES, type Postgres } from "./settings";

// 여행과 편집용 초대를 테스트 DB에 바로 넣는다. 여행 만들기는 owner.e2e.ts가 화면으로 본다. 숙소 장면은 바로 숙소부터 시작한다.
// 컨테이너 안의 psql을 쓴다. 테스트 때문에 화면에 DB 드라이버를 들이지 않는다.

export interface SeededTrip {
  title: string;
  inviteCode: string;
}

/** 2박 3일 여행. 부를 때마다 새로 만들어 앞의 실행과 섞이지 않는다 */
export function seedTrip(): SeededTrip {
  const trip: SeededTrip = {
    title: "부산 봄 여행",
    inviteCode: randomUUID(),
  };
  psql(
    POSTGRES,
    `
    insert into trip (id, title, start_date, end_date, region)
      values (:'trip', :'title', '2030-05-03', '2030-05-05', '부산');
    insert into participant (id, trip_id, nickname, color, kakao_account_id)
      values (:'owner', :'trip', '만든이', '#2563EB', 1);
    update trip set created_by = :'owner' where id = :'trip';
    insert into invite (id, trip_id, token, role)
      values (:'invite', :'trip', :'code', 'EDIT');
    `,
    {
      trip: randomUUID(),
      owner: randomUUID(),
      invite: randomUUID(),
      title: trip.title,
      code: trip.inviteCode,
    },
  );
  return trip;
}

/** 이 컨테이너의 DB에 SQL을 한 트랜잭션으로 돌린다. `:'이름'`에 값이 들어간다 */
export function psql(
  postgres: Postgres,
  sql: string,
  variables: Record<string, string>,
): void {
  const result = spawnSync(
    "docker",
    [
      "exec",
      "--interactive",
      postgres.container,
      "psql",
      "--no-psqlrc",
      "--quiet",
      "--single-transaction",
      "--set=ON_ERROR_STOP=1",
      `--username=${postgres.user}`,
      `--dbname=${postgres.database}`,
      ...Object.entries(variables).map(([name, v]) => `--set=${name}=${v}`),
    ],
    { input: sql, encoding: "utf8", windowsHide: true },
  );
  if (result.status !== 0) {
    throw new Error(`여행을 넣지 못했다: ${result.stderr}`, {
      cause: result.error,
    });
  }
}
