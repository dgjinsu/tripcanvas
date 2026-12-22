import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { connect } from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { startFakeKakao } from "./fakes/kakaoServer";
import type { FakePlace } from "./fakes/places";
import {
  JWT_SECRET,
  KAKAO_CLIENT_SECRET,
  KAKAO_JS_KEY,
  KAKAO_REST_API_KEY,
  LOOPBACK,
  PORTS,
  POSTGRES,
  type Postgres,
  type StackPorts,
} from "./settings";

// PostgreSQL, 가짜 카카오, API 서버, 실시간 서버, 화면을 띄우고 끝나면 치운다.
// Playwright의 globalSetup이다. 성능 재기(perf/)도 포트와 컨테이너 이름만 바꿔 같이 쓴다.
// Playwright의 webServer는 쓰지 않는다. Windows에서는 프로세스를 강제로 끝내서 `docker run` 컨테이너가 남는다.

const E2E_DIR = fileURLToPath(new URL(".", import.meta.url));
const WEB_DIR = path.join(E2E_DIR, "..");
const ROOT_DIR = path.join(WEB_DIR, "..");
const API_DIR = path.join(ROOT_DIR, "api");
const REALTIME_DIR = path.join(ROOT_DIR, "realtime");
/** 명령마다 로그 파일 하나. .gitignore의 `logs/`에 걸린다. 성능 재기와 함께 돌지 않으므로 같이 쓴다 */
const LOG_DIR = path.join(E2E_DIR, "logs");

const START_TIMEOUT_MS = 120_000;
const POLL_MS = 200;

type Env = Record<string, string>;
type Cleanup = () => Promise<void>;

export interface StackSettings {
  ports: StackPorts;
  postgres: Postgres;
  /** Vite 설정 파일. 포트와 프록시를 정한다 */
  viteConfig: string;
  /** `preview`는 운영처럼 빌드해서 내준다. `dev`는 개발 서버다 */
  web: "preview" | "dev";
  /** 화면을 빌드하고 띄울 때 더할 환경 변수 */
  webEnv: Env;
  /** 가짜 카카오가 아는 장소와 답을 늦출 시간 */
  kakaoPlaces?: { places: readonly FakePlace[]; delayMs: number };
}

/** Playwright가 설정 객체를 넘기므로 인자를 받지 않는다 */
export default function startE2eStack(): Promise<Cleanup> {
  return startStack({
    ports: PORTS,
    postgres: POSTGRES,
    viteConfig: path.join(E2E_DIR, "vite.config.ts"),
    web: "preview",
    webEnv: { VITE_KAKAO_JS_KEY: KAKAO_JS_KEY },
  });
}

function postgresEnv({ ports, postgres }: StackSettings): Env {
  return {
    POSTGRES_HOST: LOOPBACK,
    POSTGRES_PORT: String(ports.postgres),
    POSTGRES_DB: postgres.database,
    POSTGRES_USER: postgres.user,
    POSTGRES_PASSWORD: postgres.password,
  };
}

/** API 서버가 부르는 카카오 로그인 주소 셋. 이름은 application.yml의 provider.kakao를 따른다 */
function kakaoLoginEnv(origin: string): Env {
  const provider = "SPRING_SECURITY_OAUTH2_CLIENT_PROVIDER_KAKAO";
  return {
    [`${provider}_AUTHORIZATIONURI`]: `${origin}/oauth/authorize`,
    [`${provider}_TOKENURI`]: `${origin}/oauth/token`,
    [`${provider}_USERINFOURI`]: `${origin}/v2/user/me`,
  };
}

export async function startStack(settings: StackSettings): Promise<Cleanup> {
  const { ports, postgres, web, webEnv } = settings;
  mkdirSync(LOG_DIR, { recursive: true });
  const cleanups: Cleanup[] = [];
  const stop: Cleanup = async () => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      await cleanup();
    }
  };
  try {
    // 지난번에 강제로 끝낸 컨테이너가 남아 있을 수 있다.
    await removePostgres(postgres);
    await Promise.all(Object.entries(ports).map(assertPortFree));

    cleanups.push(
      await startFakeKakao(
        LOOPBACK,
        ports.kakao,
        {
          clientId: KAKAO_REST_API_KEY,
          clientSecret: KAKAO_CLIENT_SECRET,
          redirectUri: `http://localhost:${ports.web}/login/oauth2/code/kakao`,
        },
        settings.kakaoPlaces,
      ),
    );
    await allDone([
      startServers(cleanups, settings),
      ...(web === "preview"
        ? [
            run("web-build", process.execPath, viteArgs(settings, "build"), {
              cwd: WEB_DIR,
              env: webEnv,
            }),
          ]
        : []),
    ]);
    await startServer(cleanups, {
      name: "web",
      command: process.execPath,
      args: viteArgs(settings, web === "preview" ? "preview" : "serve"),
      cwd: WEB_DIR,
      env: webEnv,
      url: `http://localhost:${ports.web}`,
    });
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}

/** DB → API 서버 → 실시간 서버. 테이블은 API 서버의 Flyway가 만들고, 실시간 서버는 테이블이 없으면 뜨지 않는다 */
async function startServers(
  cleanups: Cleanup[],
  settings: StackSettings,
): Promise<void> {
  const { ports } = settings;
  const fakeKakao = `http://${LOOPBACK}:${ports.kakao}`;
  await allDone([startPostgres(cleanups, settings), buildApi()]);
  await startServer(cleanups, {
    name: "api",
    command: process.env.JAVA_HOME
      ? path.join(process.env.JAVA_HOME, "bin", "java")
      : "java",
    args: ["-jar", await findApiJar()],
    // application.yml이 ../.env를 읽는다. 여기서 띄우면 루트 .env에 닿지 않는다.
    cwd: E2E_DIR,
    env: {
      ...postgresEnv(settings),
      SERVER_ADDRESS: LOOPBACK,
      SERVER_PORT: String(ports.api),
      JWT_SECRET,
      KAKAO_REST_API_KEY,
      KAKAO_CLIENT_SECRET,
      TRIPCANVAS_KAKAO_LOCAL_BASEURL: fakeKakao,
      // 탈퇴해도 진짜 카카오 연결 끊기를 부르지 않는다(결정 0089).
      KAKAO_ADMIN_KEY: "",
      // 가짜 로그인 주소는 SERVER_ADDRESS가 loopback일 때만 받아 준다(결정 0052).
      ...kakaoLoginEnv(fakeKakao),
      // 사진 저장소는 쓰지 않는다. 비어 있으면 사진 API만 502다.
      S3_ENDPOINT: "",
      S3_ACCESS_KEY_ID: "",
      S3_SECRET_ACCESS_KEY: "",
      // 해외 장소 검색(Photon, Nominatim)과 가계부 환율(Frankfurter)도 가짜 카카오가 답한다(결정 0087, 0094, 0096).
      PHOTON_URL: fakeKakao,
      NOMINATIM_URL: fakeKakao,
      EXCHANGE_RATE_URL: fakeKakao,
    },
    url: `http://${LOOPBACK}:${ports.api}/actuator/health`,
  });
  await startServer(cleanups, {
    name: "realtime",
    command: process.execPath,
    // `npm run dev`와 달리 루트 .env를 읽지 않고, 파일이 바뀌어도 다시 뜨지 않는다.
    args: ["--import", "tsx", "src/index.ts"],
    cwd: REALTIME_DIR,
    env: {
      ...postgresEnv(settings),
      JWT_SECRET,
      REALTIME_PORT: String(ports.realtime),
    },
    url: `http://${LOOPBACK}:${ports.realtime}`,
  });
}

// --- PostgreSQL ---

async function startPostgres(
  cleanups: Cleanup[],
  { ports, postgres }: StackSettings,
): Promise<void> {
  cleanups.push(() => removePostgres(postgres));
  await run("postgres", "docker", [
    "run",
    "--detach",
    `--name=${postgres.container}`,
    `--publish=${LOOPBACK}:${ports.postgres}:5432`,
    `--env=POSTGRES_DB=${postgres.database}`,
    `--env=POSTGRES_USER=${postgres.user}`,
    `--env=POSTGRES_PASSWORD=${postgres.password}`,
    // 자료를 메모리에만 둔다. 볼륨이 남지 않는다.
    "--tmpfs=/var/lib/postgresql",
    postgres.image,
  ]);
  // 이미지는 초기화하는 동안 소켓으로만 받는 서버를 잠깐 띄운다. TCP로 물어야 진짜 서버인지 안다.
  await waitUntil("postgres", () =>
    succeeds("docker", [
      "exec",
      postgres.container,
      "pg_isready",
      "--host=127.0.0.1",
      `--username=${postgres.user}`,
      `--dbname=${postgres.database}`,
    ]),
  );
}

/** 이 설정의 컨테이너만 지운다. 없으면 아무 일도 없다 */
async function removePostgres(postgres: Postgres): Promise<void> {
  await run("postgres-remove", "docker", [
    "rm",
    "--force",
    "--volumes",
    postgres.container,
  ]);
}

// --- API 서버 ---

function buildApi(): Promise<void> {
  const args = ["bootJar", "--console=plain"];
  return process.platform === "win32"
    ? run("api-build", "cmd.exe", ["/d", "/c", ".\\gradlew.bat", ...args], {
        cwd: API_DIR,
      })
    : run("api-build", "./gradlew", args, { cwd: API_DIR });
}

/** 방금 만든 실행 jar. `-plain`은 의존성이 빠진 jar다 */
async function findApiJar(): Promise<string> {
  const dir = path.join(API_DIR, "build", "libs");
  const names = (await readdir(dir)).filter(
    (name) => name.endsWith(".jar") && !name.endsWith("-plain.jar"),
  );
  const jars = await Promise.all(
    names.map(async (name) => {
      const file = path.join(dir, name);
      return { file, at: (await stat(file)).mtimeMs };
    }),
  );
  const newest = jars.sort((a, b) => b.at - a.at)[0];
  if (!newest) {
    throw new Error(`${dir}에 실행할 jar가 없다`);
  }
  return newest.file;
}

// --- 화면 ---

function viteArgs(
  { viteConfig }: StackSettings,
  command: "build" | "preview" | "serve",
): string[] {
  return [
    path.join(WEB_DIR, "node_modules", "vite", "bin", "vite.js"),
    command,
    "--config",
    viteConfig,
  ];
}

// --- 프로세스 ---

interface Server {
  name: string;
  command: string;
  args: string[];
  cwd: string;
  env: Env;
  /** 이 주소가 200으로 답하면 다 뜬 것이다 */
  url: string;
}

/** 오래 도는 서버를 띄우고 답할 때까지 기다린다. 셸을 거치지 않아 이 프로세스만 끝내면 된다 */
async function startServer(
  cleanups: Cleanup[],
  { name, command, args, cwd, env, url }: Server,
): Promise<void> {
  const child = launch(name, command, args, { cwd, env });
  let running = true;
  const ended = waitForExit(child)
    // 실행하지 못한 것도 끝난 것으로 본다. 아래 waitUntil이 알린다.
    .catch(() => null)
    .then(() => {
      running = false;
    });
  cleanups.push(async () => {
    child.kill();
    await ended;
  });
  await waitUntil(name, async () => {
    if (!running) {
      throw new Error("답하기 전에 끝났다");
    }
    return answers(url);
  });
}

/** 명령 하나를 끝까지 돌린다. 실패하면 로그 끝을 담아 던진다 */
async function run(
  name: string,
  command: string,
  args: string[],
  options: { cwd?: string; env?: Env } = {},
): Promise<void> {
  let code: number | null;
  try {
    code = await waitForExit(launch(name, command, args, options));
  } catch (error) {
    throw new Error(`${command}를 실행하지 못했다`, { cause: error });
  }
  if (code !== 0) {
    throw new Error(`${name} 실패(코드 ${code})\n${logTail(name)}`);
  }
}

function launch(
  name: string,
  command: string,
  args: string[],
  { cwd = ROOT_DIR, env = {} }: { cwd?: string; env?: Env },
): ChildProcess {
  // 파이프 대신 파일에 바로 쓴다. Gradle 데몬이 파이프를 물고 있으면 명령이 끝나도 닫히지 않는다.
  const log = openSync(logFile(name), "w");
  try {
    return spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["ignore", log, log],
      windowsHide: true,
    });
  } finally {
    closeSync(log);
  }
}

function waitForExit(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", resolve);
  });
}

async function succeeds(command: string, args: string[]): Promise<boolean> {
  const child = spawn(command, args, { stdio: "ignore", windowsHide: true });
  return (await waitForExit(child)) === 0;
}

async function waitUntil(
  name: string,
  ready: () => Promise<boolean>,
): Promise<void> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  try {
    while (!(await ready())) {
      if (Date.now() > deadline) {
        throw new Error(`${START_TIMEOUT_MS / 1000}초 안에 답하지 않았다`);
      }
      await sleep(POLL_MS);
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${name} 띄우기 실패: ${reason}\n${logTail(name)}`, {
      cause: error,
    });
  }
}

async function answers(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
    await response.arrayBuffer();
    return response.ok;
  } catch {
    return false;
  }
}

/** 이미 쓰는 포트면 멈춘다. 남의 서버를 우리 서버로 알고 테스트하지 않게 한다 */
async function assertPortFree([name, port]: [string, number]): Promise<void> {
  const used = await new Promise<boolean>((resolve) => {
    const socket = connect({ host: "localhost", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
  if (used) {
    throw new Error(
      `포트 ${port}(${name})를 이미 쓰고 있다. 쓰는 프로그램을 끝내고 다시 돌린다`,
    );
  }
}

/** 하나가 실패해도 나머지가 끝나기를 기다린 뒤 던진다. 치운 뒤에 늦게 뜨는 프로세스가 없게 한다 */
async function allDone(tasks: Promise<void>[]): Promise<void> {
  for (const result of await Promise.allSettled(tasks)) {
    if (result.status === "rejected") {
      throw result.reason;
    }
  }
}

function logFile(name: string): string {
  return path.join(LOG_DIR, `${name}.log`);
}

function logTail(name: string): string {
  const lines = readFileSync(logFile(name), "utf8").trimEnd().split("\n");
  return [`--- ${logFile(name)} 끝부분`, ...lines.slice(-40)].join("\n");
}
