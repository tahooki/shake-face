export type Vec2 = { x: number; y: number };

/** 실 모양. 좌표와 길이는 케이스 안쪽 원의 중심을 (0, 0), 반지름을 1로 둔 값이다. */
export type ThreadShape = {
  start: Vec2;
  end: Vec2;
  length: number;
  /** 실 굵기. 기본값은 그림의 선 굵기에 맞췄다. */
  thickness: number;
};

/** 원 안에 그린 그림의 자리와 크기. x, y 는 그림 가운데의 좌표다. */
export type ImageFrame = {
  x: number;
  y: number;
  /** 1이면 그림의 짧은 변이 원 지름과 같아 원을 꽉 채운다. */
  scale: number;
};

export type Settings = { thread: ThreadShape; image: ImageFrame };

/** 그림 크기를 바꿀 수 있는 범위. 0.5 이면 그림의 짧은 변이 원 반지름만 해진다. */
export const MIN_IMAGE_SCALE = 0.5;
export const MAX_IMAGE_SCALE = 4;

// 고정점은 public/base-face.png 에서 왼쪽 인물의 이마선이 눈 옆에서 끊긴 곳과 입선이 끊긴 곳이다. 흔들면 그 사이 S자 코와 입만 움직인다.
// 길이는 그 사이에 비워 둔 선의 길이이고, 실 굵기는 그림의 선 굵기에 맞췄다.
export const DEFAULT_SETTINGS: Settings = {
  thread: {
    start: { x: 0.192, y: -0.259 },
    end: { x: -0.034, y: 0.17 },
    length: 0.97,
    thickness: 0.027,
  },
  image: { x: 0, y: 0, scale: 1 },
};

// 기본 고정점은 기본 그림에 맞춘 값이라, 기본 그림을 바꾸면 번호를 올려 이전 그림에 맞춘 저장값을 읽지 않는다.
const STORAGE_KEY = "shake-face.settings.v1";

export function loadSettings(): Settings {
  const settings = structuredClone(DEFAULT_SETTINGS);
  let saved: unknown = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    return settings;
  }
  if (!isRecord(saved)) return settings;
  const thread: Record<string, unknown> = isRecord(saved.thread) ? saved.thread : {};
  copyNumbers(thread, settings.thread, ["length", "thickness"]);
  copyNumbers(thread.start, settings.thread.start, ["x", "y"]);
  copyNumbers(thread.end, settings.thread.end, ["x", "y"]);
  copyNumbers(saved.image, settings.image, ["x", "y", "scale"]);
  return settings;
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

function copyNumbers<T extends object>(source: unknown, target: T, keys: Array<keyof T>): void {
  if (!isRecord(source)) return;
  for (const key of keys) {
    const value = source[key as string];
    if (typeof value === "number" && Number.isFinite(value)) {
      (target[key] as number) = value;
    }
  }
}
