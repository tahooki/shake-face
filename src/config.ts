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

export type Settings = {
  /** 펜던트를 시작한 템플릿 번호(TEMPLATES 참고). 올린 그림을 띄워도 그대로 두고, 실을 처음 모양으로 놓을 때와 처음부터 시작할 때 쓴다. */
  template: number;
  threads: ThreadShape[];
  image: ImageFrame;
};

/**
 * 실 모양 없이 실을 놓을 때의 얼굴 옆선 모양. u 는 두 고정점을 잇는 선 위의 위치로 위 고정점이 0, 아래 고정점이 1이다.
 * v 는 두 고정점을 잇는 선에서 얼굴 바깥쪽으로 나온 정도를 두 고정점 사이 거리로 나눈 값이고 음수면 안쪽이다.
 * 실제 크기는 실 길이에 맞춰 v 를 늘리거나 줄여 정한다(thread.ts 참고).
 */
export type Profile = Array<[u: number, v: number]>;

/** 그림 크기를 바꿀 수 있는 범위. 0.5 이면 그림의 짧은 변이 원 반지름만 해진다. */
export const MIN_IMAGE_SCALE = 0.5;
export const MAX_IMAGE_SCALE = 4;

// 고정점은 public/base-face.png 에서 왼쪽 인물의 이마선이 눈 옆에서 끊긴 곳과 입선이 끊긴 곳이다. 흔들면 그 사이 S자 코와 입만 움직인다.
// 길이는 그 사이에 비워 둔 선의 길이이고, 실 굵기는 그림의 선 굵기에 맞췄다.
export const DEFAULT_SETTINGS: Settings = {
  template: 0,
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
 * 왼쪽을 바라보는 여성 옆얼굴 그림(public/lady-face.png)의 이마 머리선에서 코, 입술, 턱을 지나 목 앞선이 옷깃에 닿는 곳까지의 선.
 * 이 선을 빨간색으로 그린 그림(lady-face-red-line.png)을 빨간 선 기능으로 읽은 실 모양을 두 고정점 기준으로 옮기고,
 * 반지름의 0.003 안에서 같은 모양이 되게 점을 줄였다.
 */
const LADY_PROFILE: Profile = [
  [0, 0], [0.065, 0.067], [0.123, 0.107], [0.188, 0.135], [0.28, 0.153], [0.303, 0.161],
  [0.322, 0.173], [0.352, 0.21], [0.388, 0.271], [0.406, 0.285], [0.429, 0.287], [0.45, 0.276],
  [0.485, 0.245], [0.508, 0.247], [0.525, 0.262], [0.547, 0.269], [0.567, 0.257], [0.588, 0.259],
  [0.61, 0.268], [0.648, 0.243], [0.671, 0.246], [0.715, 0.261], [0.739, 0.259], [0.759, 0.247],
  [0.774, 0.229], [0.783, 0.207], [0.79, 0.161], [0.786, 0.067], [0.789, 0.044], [0.8, 0.023],
  [0.817, 0.007], [0.838, -0.004], [0.884, -0.013], [0.931, -0.012], [1, 0],
];

/**
 * 정면 얼굴 그림(public/mood-face.png)의 입과 두 눈썹. 순서는 입, 오른쪽 눈썹, 왼쪽 눈썹이고 TEMPLATES 의 Mood 실과 같다.
 * 이 선들을 빨간색으로 그린 그림(mood-face-red-line.png)을 빨간 선 기능으로 읽은 실 모양을 Lady 옆선처럼 옮기고 점을 줄였다.
 */
const MOOD_PROFILES: Profile[] = [
  [
    [0, 0], [0.026, 0.049], [0.099, 0.135], [0.233, 0.237], [0.335, 0.284], [0.501, 0.313],
    [0.612, 0.302], [0.719, 0.266], [0.769, 0.241], [0.901, 0.136], [1, 0],
  ],
  [
    [0, 0], [0.232, 0.13], [0.497, 0.166], [0.761, 0.121], [1, 0],
  ],
  [
    [0, 0], [0.234, 0.125], [0.498, 0.161], [0.761, 0.117], [1, 0],
  ],
];

/**
 * 마주 보는 두 옆얼굴 그림(public/kiss-face.png)에서 이마 머리선부터 코, 입술, 턱을 지나 목선에 닿는 곳까지의 선.
 * 왼쪽 사람, 오른쪽 사람 순서다. 만드는 법은 MOOD_PROFILES 와 같다.
 */
const KISS_PROFILES: Profile[] = [
  [
    [0, 0], [0.02, -0.032], [0.043, -0.062], [0.068, -0.089], [0.096, -0.113], [0.127, -0.135],
    [0.159, -0.153], [0.194, -0.168], [0.23, -0.179], [0.266, -0.188], [0.301, -0.202], [0.33, -0.225],
    [0.352, -0.255], [0.372, -0.287], [0.389, -0.32], [0.407, -0.353], [0.434, -0.379], [0.47, -0.385],
    [0.504, -0.37], [0.531, -0.344], [0.557, -0.318], [0.591, -0.332], [0.624, -0.348], [0.66, -0.34],
    [0.696, -0.345], [0.733, -0.346], [0.764, -0.326], [0.796, -0.307], [0.833, -0.308], [0.871, -0.308],
    [0.907, -0.301], [0.94, -0.283], [0.965, -0.255], [0.982, -0.222], [0.992, -0.186], [0.999, -0.15],
    [1.002, -0.112], [1.003, -0.075], [1.003, -0.037], [1, 0],
  ],
  [
    [0, 0], [0.019, -0.032], [0.065, -0.089], [0.123, -0.136], [0.188, -0.17], [0.223, -0.183],
    [0.295, -0.2], [0.329, -0.214], [0.357, -0.239], [0.379, -0.268], [0.416, -0.333], [0.438, -0.362],
    [0.472, -0.375], [0.508, -0.367], [0.537, -0.345], [0.561, -0.316], [0.594, -0.323], [0.627, -0.341],
    [0.699, -0.337], [0.735, -0.342], [0.767, -0.324], [0.797, -0.303], [0.87, -0.301], [0.907, -0.295],
    [0.939, -0.278], [0.966, -0.252], [0.984, -0.219], [0.995, -0.184], [1.004, -0.111], [1.004, -0.037],
    [1, 0],
  ],
];

/**
 * 대머리 그림(public/hair-face.png)의 정수리에서 위로 뻗은 머리카락 세 가닥. 가운데, 오른쪽, 왼쪽 순서다. 만드는 법은 MOOD_PROFILES 와 같다.
 * 머리카락 끝이 위쪽 끝(start)이고 뿌리가 아래쪽 끝(end)이다.
 */
const HAIR_PROFILES: Profile[] = [
  [
    [0, 0], [0.087, -0.048], [0.137, -0.057], [0.187, -0.052], [0.421, 0.035], [0.521, 0.023],
    [0.659, -0.037], [0.758, -0.054], [0.95, 0], [1, 0],
  ],
  [
    [0, 0], [0.127, -0.059], [0.197, -0.064], [0.332, -0.025], [0.523, 0.066], [0.593, 0.072],
    [0.861, -0.015], [1, 0],
  ],
  [
    [0, 0], [0.2, 0.059], [0.53, -0.054], [0.796, 0.036], [1, 0],
  ],
];

/** 화면 왼쪽에서 고르는 펜던트. 그림과 그 그림의 빈 옆선에 맞춘 실을 함께 담는다. */
export type PendantTemplate = {
  /** 버튼 이름 */
  name: string;
  /** 화면에 띄우는 그림. 원본 PNG를 WebP 품질 90으로 줄였다. */
  picture: string;
  /**
   * 편집 패널에서 내려받는 그림. 그림을 고쳐 다시 올릴 수 있게 PNG를 주고, 버튼을 누를 때만 받는다.
   * 실 자리에 빨간 선을 그려 그대로 올리면 빨간 선이 템플릿 실과 거의 같은 자리의 실이 된다.
   */
  redLinePicture: string;
  /** 템플릿 버튼에 보이는 작은 그림. 실 자리를 검은 선으로 그렸다. */
  thumbnail: string;
  settings: Settings;
  /**
   * 실 모양 없이 실을 놓을 때 실마다 쓰는 처음 모양. settings.threads 와 순서가 같다.
   * 없거나 그 실의 모양이 없으면 기본 그림의 옆선을 쓴다(thread.ts 의 PROFILE_TEMPLATE).
   */
  profiles?: Profile[];
};

const PICTURE_ROOT = import.meta.env.BASE_URL;

/** 고를 수 있는 템플릿. 번호가 링크와 저장소에 들어가므로 순서를 바꾸지 않고 뒤에만 더한다. */
export const TEMPLATES: PendantTemplate[] = [
  {
    name: "Hug",
    picture: `${PICTURE_ROOT}base-face.webp`,
    redLinePicture: `${PICTURE_ROOT}base-face-red-line.png`,
    thumbnail: `${PICTURE_ROOT}base-face-thumb.webp`,
    settings: DEFAULT_SETTINGS,
  },
  {
    name: "Lady",
    picture: `${PICTURE_ROOT}lady-face.webp`,
    redLinePicture: `${PICTURE_ROOT}lady-face-red-line.png`,
    thumbnail: `${PICTURE_ROOT}lady-face-thumb.webp`,
    // 고정점은 이마 머리선 끝과 목 앞선이 옷깃에 닿는 곳이고, 길이는 그 사이 선의 길이다.
    settings: {
      template: 1,
      threads: [
        {
          start: { x: -0.334, y: -0.653 },
          end: { x: -0.176, y: 0.505 },
          length: 1.586,
          thickness: 0.027,
          loose: null,
        },
      ],
      image: { x: 0, y: 0, scale: 1 },
    },
    profiles: [LADY_PROFILE],
  },
  {
    name: "Mood",
    picture: `${PICTURE_ROOT}mood-face.webp`,
    redLinePicture: `${PICTURE_ROOT}mood-face-red-line.png`,
    thumbnail: `${PICTURE_ROOT}mood-face-thumb.webp`,
    // 입은 양 입꼬리를 고정하고, 눈썹은 미간 쪽 끝만 고정해 바깥 끝이 흔드는 대로 움직인다.
    settings: {
      template: 2,
      threads: [
        {
          start: { x: -0.363, y: 0.251 },
          end: { x: 0.35, y: 0.251 },
          length: 0.882,
          thickness: 0.04,
          loose: null,
        },
        {
          start: { x: 0.154, y: -0.28 },
          end: { x: 0.435, y: -0.245 },
          length: 0.303,
          thickness: 0.039,
          loose: "end",
        },
        {
          start: { x: -0.16, y: -0.283 },
          end: { x: -0.441, y: -0.245 },
          length: 0.303,
          thickness: 0.039,
          loose: "end",
        },
      ],
      image: { x: 0, y: 0, scale: 1 },
    },
    profiles: MOOD_PROFILES,
  },
  {
    name: "Kiss",
    picture: `${PICTURE_ROOT}kiss-face.webp`,
    redLinePicture: `${PICTURE_ROOT}kiss-face-red-line.png`,
    thumbnail: `${PICTURE_ROOT}kiss-face-thumb.webp`,
    // 두 사람 모두 이마 머리선 끝과 턱선이 목에 닿는 곳을 고정한다. 흔들면 두 옆선이 서로 밀어낸다.
    settings: {
      template: 3,
      threads: [
        {
          start: { x: -0.221, y: -0.396 },
          end: { x: -0.35, y: 0.242 },
          length: 0.945,
          thickness: 0.024,
          loose: null,
        },
        {
          start: { x: 0.222, y: -0.385 },
          end: { x: 0.317, y: 0.253 },
          length: 0.926,
          thickness: 0.024,
          loose: null,
        },
      ],
      image: { x: 0, y: 0, scale: 1 },
    },
    profiles: KISS_PROFILES,
  },
  {
    name: "Hair",
    picture: `${PICTURE_ROOT}hair-face.webp`,
    redLinePicture: `${PICTURE_ROOT}hair-face-red-line.png`,
    thumbnail: `${PICTURE_ROOT}hair-face-thumb.webp`,
    // 머리카락은 정수리 뿌리만 고정하고 끝은 풀어 둔다.
    settings: {
      template: 4,
      threads: [
        {
          start: { x: 0.01, y: -0.624 },
          end: { x: 0.006, y: -0.218 },
          length: 0.429,
          thickness: 0.021,
          loose: "start",
        },
        {
          start: { x: 0.234, y: -0.481 },
          end: { x: 0.154, y: -0.194 },
          length: 0.315,
          thickness: 0.021,
          loose: "start",
        },
        {
          start: { x: -0.215, y: -0.479 },
          end: { x: -0.165, y: -0.186 },
          length: 0.315,
          thickness: 0.021,
          loose: "start",
        },
      ],
      image: { x: 0, y: 0, scale: 1 },
    },
    profiles: HAIR_PROFILES,
  },
];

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
  // 템플릿 번호가 없던 형식이나 모르는 번호는 기본 템플릿으로 읽는다.
  const template = typeof saved.template === "number" && TEMPLATES[saved.template] ? saved.template : 0;
  return { template, threads, image };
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
