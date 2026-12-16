// tahooki.com 의 GA4 속성(G-4GC1P627QJ)으로 이 게임의 방문과 플레이를 보낸다.
// tahooki.com 에서 열었을 때만 보낸다. 로컬, vercel.app, 파일로 연 화면은 아무것도 보내지 않는다.
const MEASUREMENT_ID = "G-4GC1P627QJ";
const GAME_ID = "shake-face";

type Params = Record<string, string | number | boolean | undefined>;
type Run = { started: number; params: Params; progress: () => Params };

declare global {
  interface Window { dataLayer?: unknown[] }
}

const enabled = typeof location !== "undefined" && ["tahooki.com", "www.tahooki.com"].includes(location.hostname);
let run: Run | null = null;

function gtag(..._args: unknown[]): void {
  // gtag.js 는 배열이 아닌 arguments 객체를 넣어야 명령으로 읽는다.
  // eslint-disable-next-line prefer-rest-params
  window.dataLayer!.push(arguments);
}

if (enabled) {
  window.dataLayer = window.dataLayer ?? [];
  gtag("js", new Date());
  // 주소의 # 뒤(공유 링크에 담긴 그림과 실 모양)는 보내지 않는다.
  gtag("config", MEASUREMENT_ID, { page_location: location.origin + location.pathname + location.search, game_id: GAME_ID });
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtag/js?id=" + MEASUREMENT_ID;
  document.head.appendChild(script);
  // 탭을 닫거나 다른 페이지로 가면 진행 중인 판을 left 로 마감한다.
  window.addEventListener("pagehide", () => endRun("left"));
}

/** 이벤트 하나를 보낸다. 모든 이벤트에 game_id 를 붙인다. */
export function track(name: string, params: Params = {}): void {
  if (enabled) gtag("event", name, { game_id: GAME_ID, ...params });
}

/**
 * 한 판을 시작하고 game_start 를 보낸다. 끝나지 않은 이전 판은 restarted 로 마감한다.
 * progress 는 판이 끝날 때 game_end 에 붙일 진행 값을 돌려준다.
 */
export function startRun(params: Params = {}, progress: () => Params = () => ({})): void {
  endRun("restarted");
  run = { started: performance.now(), params, progress };
  track("game_start", params);
}

/** 진행 중인 판을 마감하고 game_end 를 보낸다. duration_sec 은 시작부터 흐른 초이고 일시정지한 시간도 들어간다. */
export function endRun(result: string, params: Params = {}): void {
  if (!run) return;
  const { started, params: startParams, progress } = run;
  run = null;
  track("game_end", { ...startParams, ...progress(), ...params, result, duration_sec: Math.round((performance.now() - started) / 1000) });
}
