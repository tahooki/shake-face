export type Vec2 = { x: number; y: number };

/** 두 고정점 사이에 남기는 최소 거리. 두 점이 겹치면 얼굴 바깥쪽 방향을 정할 수 없다. */
export const MIN_END_GAP = 0.1;

/** 펜던트 하나에 넣을 수 있는 실의 수 */
export const MAX_THREADS = 4;

/** 실의 위쪽 고정점(start)과 아래쪽 고정점(end) */
export type ThreadEnd = "start" | "end";

/** 실 모양. 좌표와 길이는 케이스 안쪽 원의 중심을 (0, 0), 반지름을 1로 둔 값이다. */
export type ThreadShape = {
  start: Vec2;
  end: Vec2;
  length: number;
  /** 실 굵기. 기본값은 그림의 선 굵기에 맞췄다. */
  thickness: number;
  /** 고정하지 않고 풀어 둔 끝. 이 끝은 실의 다른 점처럼 움직이고, 이 끝의 좌표는 마지막으로 놓인 자리다. null 이면 양 끝을 모두 고정한다. */
  loose: ThreadEnd | null;
};

/** 원 안에 그린 그림의 자리와 크기. x, y 는 그림 가운데의 좌표다. */
export type ImageFrame = {
  x: number;
  y: number;
  /** 1이면 그림의 짧은 변이 원 지름과 같아 원을 꽉 채운다. */
  scale: number;
};

export type Settings = { threads: ThreadShape[]; image: ImageFrame };

/** 그림 크기를 바꿀 수 있는 범위. 0.5 이면 그림의 짧은 변이 원 반지름만 해진다. */
export const MIN_IMAGE_SCALE = 0.5;
export const MAX_IMAGE_SCALE = 4;

// 고정점은 public/base-face.png 에서 왼쪽 인물의 이마선이 눈 옆에서 끊긴 곳과 입선이 끊긴 곳이다. 흔들면 그 사이 S자 코와 입만 움직인다.
// 길이는 그 사이에 비워 둔 선의 길이이고, 실 굵기는 그림의 선 굵기에 맞췄다.
export const DEFAULT_SETTINGS: Settings = {
  threads: [
    {
      start: { x: 0.192, y: -0.259 },
      end: { x: -0.034, y: 0.17 },
      length: 0.97,
      thickness: 0.027,
      loose: null,
    },
  ],
  image: { x: 0, y: 0, scale: 1 },
};

/**
 * 마지막으로 열었던 펜던트. 주소가 상태의 원본이라 주소를 지우고 새로 열었을 때의 처음 상태로만 쓴다.
 * 설정 형식이 바뀌면 번호를 올린다.
 */
const STORAGE_KEY = "shake-face.last.v3";
/** 실이 하나뿐이던 형식. 그때 저장한 펜던트도 열리게 읽기만 한다. */
const STORAGE_KEY_V2 = "shake-face.last.v2";

/** 저장해 둔 마지막 펜던트를 읽는다. 없거나 형식이 다르면 null 이다. */
export function loadSettings(): Settings | null {
  const saved = readStorage(STORAGE_KEY) ?? readStorage(STORAGE_KEY_V2);
  if (!isRecord(saved)) return null;
  // 실이 하나뿐이던 형식은 그 실 하나를 담은 목록으로 읽는다.
  const stored: unknown[] = Array.isArray(saved.threads) ? saved.threads : [saved.thread];
  if (stored.length === 0 || stored.length > MAX_THREADS) return null;
  const threads = stored.map(readThread);
  // 저장소에는 실 모양이 없어 실을 두 고정점 사이의 처음 옆선 모양으로 놓으므로, 풀어 둔 끝도 고정점처럼 검사한다.
  if (threads.some((thread) => !endsFit(thread, false))) return null;
  const image = { ...DEFAULT_SETTINGS.image };
  copyNumbers(saved.image, image, ["x", "y", "scale"]);
  return { threads, image };
}

/**
 * 실의 두 끝을 놓을 수 있는지. 두 끝은 케이스 안에 있어야 한다.
 * 실 모양 없이 두 고정점 사이에 놓을 실은 두 끝이 MIN_END_GAP 보다 떨어져 있어야 한다. 겹치면 얼굴 바깥쪽 방향을 정할 수 없다.
 * 한쪽이 풀린 실을 받은 모양대로 놓을 때(looseWithShape)는 풀린 끝이 어디 있어도 된다.
 */
export function endsFit(thread: ThreadShape, looseWithShape: boolean): boolean {
  const { start, end } = thread;
  if (Math.hypot(start.x, start.y) >= 1 || Math.hypot(end.x, end.y) >= 1) return false;
  return looseWithShape || Math.hypot(end.x - start.x, end.y - start.y) >= MIN_END_GAP;
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 사생활 보호 모드처럼 저장소를 쓸 수 없으면 이번 방문에만 값을 유지한다.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readStorage(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** 저장해 둔 실 하나를 읽는다. 빠졌거나 숫자가 아닌 값은 기본 실의 값으로 둔다. */
function readThread(stored: unknown): ThreadShape {
  const thread = structuredClone(DEFAULT_SETTINGS.threads[0]);
  if (!isRecord(stored)) return thread;
  copyNumbers(stored, thread, ["length", "thickness"]);
  copyNumbers(stored.start, thread.start, ["x", "y"]);
  copyNumbers(stored.end, thread.end, ["x", "y"]);
  if (stored.loose === "start" || stored.loose === "end") thread.loose = stored.loose;
  return thread;
}

function copyNumbers<T extends object>(source: unknown, target: T, keys: Array<keyof T>): void {
  if (!isRecord(source)) return;
  for (const key of keys) {
    const value = source[key as string];
    if (typeof value === "number" && Number.isFinite(value)) {
      (target[key] as number) = value;
    }
  }
}
