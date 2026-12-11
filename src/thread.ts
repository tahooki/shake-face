import { MIN_END_GAP, type Profile, type ThreadEnd, type ThreadShape, type Vec2 } from "./config";

/** 펜던트의 움직임. 길이 단위는 펜던트 반지름이다. */
export type FrameMotion = {
  /** 펜던트 중심의 가속도 */
  accel: Vec2;
  /** 중력 가속도. 펜던트를 눕혀 흔든다고 보므로 중력 전체가 실을 바닥판에 누른다. */
  gravity: number;
};

/**
 * 실과 바닥판 사이의 정지 마찰 계수. 폴리에틸렌과 강철 사이의 값(약 0.2)이다.
 * 실은 무게에 이 계수를 곱한 힘보다 센 관성력을 받아야 움직이기 시작한다.
 */
export const STATIC_FRICTION = 0.2;
/** 미끄러지는 실의 운동 마찰 계수. 마른 마찰에서 운동 마찰 계수는 보통 정지 마찰 계수보다 작아서 그보다 조금 낮게 둔다. */
const KINETIC_FRICTION = 0.15;
/**
 * 계산 한 번에 제약을 맞추는 반복 횟수. 계산을 잘게 나눠도 나눈 계산마다 이만큼 반복한다.
 * 나눈 횟수만큼 줄이면 세게 흔들어 실이 테두리에 눌릴 때 겹침이 덜 풀려 실이 제 몸을 가로지른 채 남는다.
 */
const CONSTRAINT_ITERATIONS = 12;
/** 케이스 안쪽 벽과 실 사이에 남기는 거리 */
const RIM_INSET = 0.01;
/** 이보다 느린 점은 멈춘 것으로 보고 정지 마찰을 적용한다 (반지름/s) */
const REST_SPEED = 0.03;
/** 계산 한 번에 점이 갈 수 있는 거리 (실 굵기의 절반 배수). 실이 자기 자신을 뚫고 지나가지 않게 막는다. */
const MAX_TRAVEL_PER_STEP = 0.8;
/** 빠르게 흔들 때 계산 한 번을 나눌 수 있는 최대 횟수 */
const MAX_SUBSTEPS = 4;
/** 길이나 굵기를 바꾼 뒤 간격을 맞추는 반복 횟수 */
const SETTLE_ITERATIONS = 80;
/** 마디 길이 방정식의 대각선에 더하는 작은 값. 실이 거의 팽팽해져 방정식이 풀리지 않는 경우를 막는다. */
const SPACING_REGULARIZATION = 1e-6;
/** 실 길이는 두 고정점 직선거리의 이 배수보다 짧아지지 않는다. 팽팽하게 당겨진 실은 계산이 불안정하다. */
const MIN_SLACK = 1.05;
/**
 * 실 길이의 상한 (반지름 단위). 안쪽으로 말려 드는 옆선은 원 반대편까지 뻗을 수 있어 고정점에 따라 3.9까지 길어진다.
 * 고정점 사이가 0.7일 때 세게 흔드는 시험 40번에서 길이 3은 1~2번 실이 제 몸을 가로질렀고 2.5까지는 그런 일이 없었다.
 * 지금 기본 고정점(사이 0.49)에서는 펜던트 크기 셋에서 40번씩 흔들어 길이 2.0에서 120번 중 1번 가로질렀고 1.5와 2.5에서는 없었다.
 */
export const MAX_LENGTH = 2.5;
/**
 * 한 펜던트에 든 실들의 점 수 합의 상한. 계산 시간은 점 수에 비례하므로 실 하나를 가장 가늘고(0.01) 길게(2.5) 한 실의 점 수로 잡았다.
 * Mac의 Node 에서 그 실 하나를 세게 흔들면 60Hz 프레임마다 약 7ms 걸렸고, 길이 1인 가장 가는 실 넷은 약 15ms 걸렸다.
 */
export const MAX_TOTAL_POINTS = 251;
/** 편집할 때 지금 실 모양에서 조절점을 고르는 허용 오차. 고정점과 조절점을 차례로 이은 꺾인 선이 실에서 이만큼까지 벗어날 수 있다. */
const CONTROL_TOLERANCE = 0.02;
/** 조절점끼리, 조절점과 끝 고정점 사이의 최소 거리. 손가락으로 하나씩 잡을 수 있게 떨어뜨린다. */
const CONTROL_MIN_GAP = 0.08;
/** 길이 슬라이더로 실을 늘일 때 실을 두 고정점을 잇는 선에서 떨어뜨리는 최대 배수 */
const MAX_STRETCH = 64;
/** 길이 슬라이더로 실을 늘이거나 줄일 배수를 찾는 이분법 반복 횟수 */
const STRETCH_ITERATIONS = 20;
/** 한쪽 끝을 푼 실의 최소 길이. 길이 슬라이더의 왼쪽 끝이 된다. */
const MIN_LOOSE_LENGTH = 0.1;
/** 새로 더하는 실의 두 고정점 사이 거리와, 두 고정점을 잇는 선에서 실이 가장 멀리 휘어 나가는 거리 */
const NEW_THREAD_SPAN = 0.3;
const NEW_THREAD_BOW = 0.08;
/** 새 실을 놓아 볼 자리의 간격과, 그 자리가 원 중심에서 떨어질 수 있는 최대 거리 */
const NEW_THREAD_SPOT_STEP = 0.1;
const NEW_THREAD_SPOT_REACH = 0.6;

/** 편집할 때 끌고 있는 손잡이. 잡은 순간의 실 모양과 손잡이 자리를 같이 둔다. */
type Grab = {
  handle: number;
  points: Vec2[];
  /** 손잡이의 점 번호 */
  handles: number[];
  /** 잡은 순간 실이 제 몸이나 다른 실을 가로지른 곳의 수. 끌어서 이보다 늘어나는 자리로는 옮기지 않는다. */
  crossings: number;
  /** 같은 펜던트의 다른 실들 */
  others: Thread[];
};

/**
 * 기본 그림에서 처음 놓을 얼굴 옆선 모양. u, v 는 Profile 을 따른다. 템플릿이 옆선 모양을 따로 주지 않으면 이 모양을 쓴다.
 * 기본 그림에서 비워 둔 왼쪽 인물의 코, 윗입술, 벌린 입으로 이어지는 S자 선을 기본 고정점 기준으로 옮겼다. 코는 바깥쪽으로 나오고 입은 C자로 안쪽에 말려 들어간다.
 * 실제 크기는 실 길이에 맞춰 v 를 늘리거나 줄여 정한다. v 는 원 밖으로 나가지 않는 데까지만 늘린다.
 */
const PROFILE_TEMPLATE: Profile = [
  [0, 0],
  [0.026, 0.043],
  [0.065, 0.109],
  [0.133, 0.193],
  [0.173, 0.229],
  [0.237, 0.27],
  [0.345, 0.29],
  [0.392, 0.278],
  [0.466, 0.224],
  [0.524, 0.106],
  [0.546, -0.006],
  [0.557, -0.097],
  [0.572, -0.204],
  [0.591, -0.275],
  [0.624, -0.344],
  [0.678, -0.404],
  [0.736, -0.437],
  [0.817, -0.45],
  [0.95, -0.406],
  [1.019, -0.325],
  [1.044, -0.245],
  [1.038, -0.136],
  [1.016, -0.058],
  [1, 0],
];

/**
 * 양 끝이나 한쪽 끝이 고정된 실. 실을 굵기만큼 간격을 둔 점들로 나눠 위치 기반 Verlet 적분으로 계산한다.
 * 점 간격을 굵기와 같게 두면 실의 다른 부분이 점 사이로 빠져나가지 못한다.
 * 좌표는 펜던트 좌표계이므로 펜던트가 움직여도 고정점은 그림의 같은 자리에 있다.
 * 편집할 때는 양 끝과 실 위의 조절점을 손잡이로 끈다. 손잡이를 끌면 양옆 손잡이까지의 실이 따라 휜다.
 * 한 펜던트에 실이 여럿이면 Thread.stepAll 로 함께 계산해 서로 뚫고 지나가지 않게 한다.
 */
export class Thread {
  xs = new Float64Array(0);
  ys = new Float64Array(0);
  private prevXs = new Float64Array(0);
  private prevYs = new Float64Array(0);
  // 마디 길이를 한꺼번에 맞출 때 쓰는 마디별 작업 공간
  private linkNx = new Float64Array(0);
  private linkNy = new Float64Array(0);
  private linkDiagonal = new Float64Array(0);
  private linkCoupling = new Float64Array(0);
  private linkUpper = new Float64Array(0);
  private linkRhs = new Float64Array(0);
  // 실끼리 겹침 검사용 격자. 칸마다 그 칸에 든 점을 연결 리스트로 둔다. 빈 칸은 -1 이다.
  private gridHead = new Int32Array(0);
  private gridNext = new Int32Array(0);
  /** 점마다 이번 검사에서 들어간 칸. 검사가 끝나면 이 칸들만 비운다. */
  private gridCell = new Int32Array(0);
  private gridSize = 0;
  private segment = 0;
  /** 지난 계산에서 가장 빨랐던 점의 속력. 다음 계산을 몇 번으로 나눌지 정한다. */
  private fastestSpeed = 0;
  /** 지난 계산의 시간 간격. prevXs 와의 차이를 속도로 바꿀 때 쓴다. 처음에는 두 위치가 같아 어떤 양수여도 된다. */
  private lastDt = 1;
  private readonly start: Vec2;
  private readonly end: Vec2;
  private length: number;
  /** 풀어 둔 끝. 이 끝의 점은 고정하지 않고 다른 점처럼 계산하며, start·end 중 이 끝의 값은 쓰지 않는다. null 이면 양 끝을 고정한다. */
  private looseEnd: ThreadEnd | null;
  /** 편집할 때 실 위에 보여 주는 조절점의 점 번호. 아직 고르지 않았거나 흔들어서 실 모양이 바뀌었으면 null 이다. */
  private controls: number[] | null = null;
  /** 끌고 있는 손잡이. 끄는 내내 잡은 순간의 모양에서 계산하므로 손을 제자리로 되돌리면 실 모양도 돌아온다. */
  private grabbed: Grab | null = null;
  /**
   * 링크로 받은 실 모양. 실이 움직이거나 바뀌기 전까지 points() 가 이 점들을 그대로 돌려준다.
   * 받은 점을 같은 간격으로 다시 놓으면 좌표가 조금씩 달라져, 그 값을 주소에 다시 적으면 열 때마다 주소가 바뀐다.
   */
  private received: Vec2[] | null = null;
  /** 실 굵기. 점 간격, 실끼리 떨어질 거리, 꺾일 수 있는 정도가 모두 굵기에서 나온다. */
  thickness: number;

  /**
   * points 를 주면 그 모양으로 놓는다. 링크에 담긴 실 모양이 그렇다. 풀린 끝은 그 모양의 끝 점에 놓인다.
   * 주지 않으면 두 끝 사이에 profile 옆선 모양을 길이에 맞춰 놓는다. 템플릿마다 그 그림의 옆선 모양을 넘긴다.
   */
  constructor(settings: ThreadShape, points?: Vec2[], profile: Profile = PROFILE_TEMPLATE) {
    const { start, end, length, thickness, loose } = settings;
    this.start = { ...start };
    this.end = { ...end };
    this.thickness = thickness;
    this.looseEnd = loose;
    if (points && points.length >= 3) {
      // 받은 모양은 받은 길이 그대로 놓는다. 처음 옆선 모양이 원 안에 들어가는 길이와는 상관이 없다.
      this.length = Math.min(Math.max(length, this.minLength()), MAX_LENGTH);
      this.layOut(points);
      this.received = points;
      return;
    }
    // 원 밖으로 나가는 옆선을 테두리로 밀어 넣으면 실이 제 몸을 가로지른 채 시작해 다시 풀리지 않으므로,
    // 옆선이 원 안에 들어가는 길이까지만 쓴다.
    const outward = outwardNormal(start, end);
    const longest = Math.min(MAX_LENGTH, longestProfile(profile, start, end, outward, this.rimLimit()));
    // 풀린 끝이 있어도 처음 옆선 모양은 두 끝 사이에 놓으므로 두 끝을 고정한 실의 최소 길이를 쓴다.
    const shortest = Math.hypot(end.x - start.x, end.y - start.y) * MIN_SLACK;
    this.length = Math.min(Math.max(length, shortest), longest);
    this.layOut(profilePoints(profile, start, end, outward, this.length, this.rimLimit()));
  }

  get count(): number {
    return this.xs.length;
  }

  get targetLength(): number {
    return this.length;
  }

  /** 풀어 둔 끝. null 이면 양 끝이 고정돼 있다. */
  get loose(): ThreadEnd | null {
    return this.looseEnd;
  }

  /** 끝 점의 지금 자리. 고정된 끝은 고정점이고, 풀린 끝은 실이 움직여 놓인 자리다. */
  endPoint(which: ThreadEnd): Vec2 {
    const index = which === "start" ? 0 : this.count - 1;
    return { x: this.xs[index], y: this.ys[index] };
  }

  /** which 끝을 풀어 다른 점처럼 움직이게 한다. 한쪽 끝은 늘 고정돼 있어야 해서, 다른 끝이 이미 풀려 있으면 풀지 않고 false 를 돌려준다. */
  loosen(which: ThreadEnd): boolean {
    if (this.looseEnd !== null && this.looseEnd !== which) return false;
    this.looseEnd = which;
    return true;
  }

  /**
   * 풀어 둔 끝을 지금 자리에 고정한다. 두 끝이 MIN_END_GAP 보다 가깝거나 실이 팽팽하면(MIN_SLACK) 고정하지 않고 false 를 돌려준다.
   * 두 끝을 고정한 실에서 막는 자리와 같다.
   */
  pin(): boolean {
    const start = this.endPoint("start");
    const end = this.endPoint("end");
    const span = Math.hypot(end.x - start.x, end.y - start.y);
    if (span < MIN_END_GAP || this.length < span * MIN_SLACK) return false;
    Object.assign(this.start, start);
    Object.assign(this.end, end);
    this.looseEnd = null;
    return true;
  }

  /**
   * 편집 손잡이의 자리. 0번은 위쪽 끝, 마지막은 아래쪽 끝이고 그 사이는 실을 따라 놓인 조절점이다.
   * 조절점은 처음 부를 때 지금 실 모양에서 고른다(pickControls 참고). 흔든 뒤에 부르면 바뀐 모양에서 다시 고른다.
   */
  handles(): Vec2[] {
    return this.handleIndices().map((index) => ({ x: this.xs[index], y: this.ys[index] }));
  }

  /** 손잡이 하나를 잡는다. 놓을 때까지 dragTo 로 옮긴다. others 는 같은 펜던트의 다른 실이고, 끌어서 그 실들을 새로 가로지르지 않게 한다. */
  grab(handle: number, others: Thread[]): void {
    const points = this.currentPoints();
    const crossings = countCrossings(points) + crossingsWith(points, others);
    this.grabbed = { handle, points, handles: this.handleIndices(), crossings, others };
  }

  /**
   * 잡은 손잡이를 target 쪽으로 옮긴다. 실은 양옆 손잡이까지 따라 휘고(bendWeights 참고) 실 길이는 휜 실의 길이가 된다.
   * 손잡이는 케이스 안에 두고, 양 끝을 고정한 실은 두 고정점이 MIN_END_GAP 보다 가까워지거나 실이 너무 팽팽해지는 자리로 옮기지 않는다.
   * maxLength 보다 길어지거나 제 몸이나 다른 실을 새로 가로지르는 자리로도 옮기지 않는다.
   * 가로지른 채 놓은 실은 흔들어도 다시 풀리지 않는다.
   */
  dragTo(target: Vec2): void {
    if (!this.grabbed) return;
    const { handle, points, handles, crossings, others } = this.grabbed;
    const rim = this.rimLimit();
    const from = points[handles[handle]];
    const moved = insideCircle(target, rim);
    const shift = { x: moved.x - from.x, y: moved.y - from.y };
    const weights = bendWeights(points, handles, handle);
    // 따라 움직이지 않는 점은 그대로 둔다. 잡지 않은 고정점은 테두리 가까이 있어도 그 자리에 있어야 한다.
    const bent = points.map((point, i) =>
      weights[i] === 0 ? point : insideCircle({ x: point.x + shift.x * weights[i], y: point.y + shift.y * weights[i] }, rim),
    );
    const start = bent[0];
    const end = bent[bent.length - 1];
    const span = Math.hypot(end.x - start.x, end.y - start.y);
    const length = polylineLength(bent);
    const tooTight = this.looseEnd === null && (span < MIN_END_GAP || length < span * MIN_SLACK);
    if (tooTight || length > this.maxLength(others)) return;
    if (countCrossings(bent) + crossingsWith(bent, others) > crossings) return;
    Object.assign(this.start, start);
    Object.assign(this.end, end);
    this.length = length;
    this.place(bent, handles);
  }

  /** 잡은 손잡이를 놓는다. */
  release(): void {
    this.grabbed = null;
  }

  /**
   * 실에서 at 에 가장 가까운 점에 조절점을 더하고 그 손잡이 번호를 돌려준다. 그 점이 이미 손잡이면 그 번호를 돌려준다.
   * 실 위의 점에 더하므로 실 모양은 그대로다.
   */
  addHandle(at: Vec2): number {
    const controls = this.pickedControls();
    // 양 끝 점은 고정점이라 조절점으로 쓰지 않는다.
    const index = Math.min(this.count - 2, Math.max(1, nearestIndex(this.currentPoints(), at)));
    const handles = this.handleIndices();
    const handle = handles.findIndex((handleIndex) => handleIndex >= index);
    if (handles[handle] !== index) controls.splice(handle - 1, 0, index);
    return handle;
  }

  /**
   * 조절점 하나를 지운다. 실 모양은 그대로고, 그 뒤로는 양옆 손잡이를 끌 때 실이 더 길게 따라 휜다.
   * 양 끝 고정점은 지우지 않고 false 를 돌려준다.
   */
  removeHandle(handle: number): boolean {
    const controls = this.pickedControls();
    if (handle < 1 || handle > controls.length) return false;
    controls.splice(handle - 1, 1);
    return true;
  }

  /**
   * 길이가 바뀌면 양 끝을 고정한 실은 지금 모양을 두 고정점을 잇는 선에서 수직으로 늘이거나 줄여 그 길이에 맞추고(stretchTo 참고),
   * 한쪽이 풀린 실은 풀린 끝에서 자르거나 이어 붙인다(resizeLoose 참고). 굵기만 바뀌면 지금 모양을 따라 점을 다시 놓는다.
   * others 는 같은 펜던트의 다른 실이고, 그 실들을 새로 가로지르는 길이로는 바꾸지 않는다.
   * 굵기를 줄여 점 수 합이 MAX_TOTAL_POINTS 를 넘게 되면 넘지 않는 길이로 줄인다(maxLength 참고).
   * 가장 짧게 줄여도 넘는 굵기로는 가늘게 하지 않고 지금 굵기를 둔다.
   */
  update(length: number, thickness: number, others: Thread[]): void {
    const spare = MAX_TOTAL_POINTS - others.reduce((sum, other) => sum + other.count, 0);
    // 점 수는 길이를 굵기로 나눈 값에 1을 더한 것이라(layOut 참고) 가늘수록 같은 길이에 점이 많다.
    const tooThin = thickness < this.thickness && this.minLength() > (spare - 1) * thickness;
    const nextThickness = tooThin ? this.thickness : thickness;
    const thicknessChanged = nextThickness !== this.thickness;
    // 굵을수록 실 중심선이 갈 수 있는 원이 작아지므로 굵기를 먼저 바꾼다.
    this.thickness = nextThickness;
    const nextLength = Math.min(Math.max(length, this.minLength()), this.maxLength(others));
    if (nextLength !== this.length && this.looseEnd === null) this.stretchTo(nextLength, others);
    else if (nextLength !== this.length) this.resizeLoose(nextLength, others);
    else if (thicknessChanged) this.place(this.currentPoints(), this.handleIndices());
  }

  minLength(): number {
    if (this.looseEnd !== null) return MIN_LOOSE_LENGTH;
    return Math.hypot(this.end.x - this.start.x, this.end.y - this.start.y) * MIN_SLACK;
  }

  /**
   * 실 길이의 상한. MAX_LENGTH 를 넘지 않고, 다른 실들 others 와 점 수 합이 MAX_TOTAL_POINTS 를 넘지 않는 길이다. minLength 보다 짧지는 않다.
   * 지금 모양을 원 안에서 늘일 수 있는 길이는 이보다 짧을 수 있고, 그때는 늘일 수 있는 데까지만 늘인다.
   */
  maxLength(others: Thread[]): number {
    const spare = MAX_TOTAL_POINTS - others.reduce((sum, other) => sum + other.count, 0);
    // 점 수는 길이를 굵기로 나눈 값에 1을 더한 것이다(layOut 참고).
    return Math.max(this.minLength(), Math.min(MAX_LENGTH, (spare - 1) * this.thickness));
  }

  /** 지금 실 모양의 점들. 주소와 공유 링크에 실 모양을 담을 때 쓴다. */
  points(): Vec2[] {
    return this.received ?? this.currentPoints();
  }

  /** point 에서 실까지의 거리. 실 점 사이가 굵기만큼이라 가장 가까운 실 점까지 잰다. */
  distanceTo(point: Vec2): number {
    let nearest = Infinity;
    for (let i = 0; i < this.count; i++) {
      nearest = Math.min(nearest, Math.hypot(this.xs[i] - point.x, this.ys[i] - point.y));
    }
    return nearest;
  }

  /** 선 points 가 이 실을 가로지르는 곳의 수 */
  crossingsWith(points: Vec2[]): number {
    const line = this.currentPoints();
    let crossings = 0;
    for (let i = 0; i < points.length - 1; i++) {
      for (let j = 0; j < line.length - 1; j++) {
        if (segmentsCross(points[i], points[i + 1], line[j], line[j + 1])) crossings++;
      }
    }
    return crossings;
  }

  /** 지금 모양이 other 실의 지금 모양과 한 곳이라도 엇갈려 있으면 true */
  crosses(other: Thread): boolean {
    return this.crossingsWith(other.currentPoints()) > 0;
  }

  /**
   * 펜던트 안의 실들을 dt 만큼 움직인다. 실이 여럿이면 계산을 나누는 횟수를 맞추고 제약을 함께 맞춰,
   * 한 실이 다른 실을 뚫고 지나가지 않게 한다.
   */
  static stepAll(threads: Thread[], dt: number, motion: FrameMotion): void {
    // 점이 한 번에 갈 수 있는 거리보다 빠르게 움직이면 계산을 잘게 나눈다. 세게 흔들어도 실이 굼뜨지 않게 하려는 것이다.
    let substeps = 1;
    for (const thread of threads) {
      const maxTravel = (MAX_TRAVEL_PER_STEP * thread.thickness) / 2;
      substeps = Math.max(substeps, Math.ceil((thread.fastestSpeed * dt) / maxTravel));
      thread.fastestSpeed = 0;
    }
    substeps = Math.min(MAX_SUBSTEPS, substeps);
    for (let i = 0; i < substeps; i++) {
      for (const thread of threads) thread.integrate(dt / substeps, motion);
      Thread.solveConstraints(threads, CONSTRAINT_ITERATIONS);
    }
    for (const thread of threads) {
      // 실이 움직였으면 모양이 바뀌었으므로 다음에 편집할 때 조절점을 다시 고르고, 주소에도 바뀐 모양을 적는다.
      if (thread.fastestSpeed > 0) {
        thread.controls = null;
        thread.received = null;
      }
    }
  }

  /** 조절점의 점 번호. 처음 부를 때 지금 실 모양에서 고른다. */
  private pickedControls(): number[] {
    this.controls ??= pickControls(this.currentPoints());
    return this.controls;
  }

  /** 손잡이의 점 번호. 양 끝과 그 사이 조절점이다. */
  private handleIndices(): number[] {
    return [0, ...this.pickedControls(), this.count - 1];
  }

  /**
   * points 를 따라 실을 놓는다. points 의 handles 번째 점에 있던 조절점은 실을 따라 같은 비율 자리의 새 점으로 옮긴다.
   * 실이 줄어 두 조절점이 한 점에 모이면 하나만 남긴다.
   */
  private place(points: Vec2[], handles: number[]): void {
    const along = cumulativeLengths(points);
    const total = along[along.length - 1];
    this.layOut(points);
    const last = this.count - 1;
    const controls: number[] = [];
    for (const index of handles.slice(1, -1)) {
      const placed = Math.round((along[index] / total) * last);
      if (placed > (controls[controls.length - 1] ?? 0) && placed < last) controls.push(placed);
    }
    this.controls = controls;
  }

  /**
   * 실 점마다 두 고정점을 잇는 선에서 떨어진 거리를 k 배 해 실 길이를 target 에 맞춘다. k = 1 이 지금 모양이다.
   * k 가 클수록 실이 길어지므로 이분법으로 찾는다. 늘일 때는 target 을 넘지 않는 가장 큰 k 를,
   * 줄일 때는 target 보다 짧아지지 않는 가장 작은 k 를 쓴다. 실이 제 몸이나 다른 실을 새로 가로지르면 그 앞에서 멈춘다.
   */
  private stretchTo(target: number, others: Thread[]): void {
    const { start, end } = this;
    const points = this.currentPoints();
    const crossings = countCrossings(points) + crossingsWith(points, others);
    const rim = this.rimLimit();
    const span = Math.hypot(end.x - start.x, end.y - start.y);
    const along = { x: (end.x - start.x) / span, y: (end.y - start.y) / span };
    const scaled = (k: number): Vec2[] =>
      points.map((point, i) => {
        // 고정점은 테두리 가까이 있어도 그 자리에 둔다.
        if (i === 0 || i === points.length - 1) return point;
        const u = (point.x - start.x) * along.x + (point.y - start.y) * along.y;
        const v = (point.y - start.y) * along.x - (point.x - start.x) * along.y;
        return insideCircle({ x: start.x + along.x * u - along.y * v * k, y: start.y + along.y * u + along.x * v * k }, rim);
      });
    const growing = target > this.length;
    const keeps = (k: number): boolean => {
      const line = scaled(k);
      const length = polylineLength(line);
      return (growing ? length <= target : length >= target) && countCrossings(line) + crossingsWith(line, others) <= crossings;
    };
    let kept = 1;
    let passed = growing ? 2 : 0;
    while (growing && passed < MAX_STRETCH && keeps(passed)) {
      kept = passed;
      passed *= 2;
    }
    for (let i = 0; i < STRETCH_ITERATIONS; i++) {
      const middle = (kept + passed) / 2;
      if (keeps(middle)) kept = middle;
      else passed = middle;
    }
    const stretched = scaled(kept);
    this.length = polylineLength(stretched);
    this.place(stretched, this.handleIndices());
  }

  /**
   * 한쪽이 풀린 실의 길이를 target 에 맞춘다. 줄일 때는 풀린 끝 쪽을 잘라 내고, 늘일 때는 풀린 끝에 실을 이어 붙인다(extendLine 참고).
   * 조절점은 실 길이 비율로 옮기면 자른 쪽 조절점이 엉뚱한 자리로 가므로 바뀐 모양에서 다시 고른다.
   */
  private resizeLoose(target: number, others: Thread[]): void {
    // 풀린 끝이 마지막 점이 되게 놓고 계산한 뒤 되돌린다.
    const reversed = this.looseEnd === "start";
    const points = this.currentPoints();
    if (reversed) points.reverse();
    const resized = target < this.length ? trimLine(points, target) : this.extendLine(points, target, others);
    if (reversed) resized.reverse();
    this.length = polylineLength(resized);
    this.layOut(resized);
    this.controls = null;
  }

  /**
   * points 의 마지막 점에서 마지막 마디 방향으로 굵기 간격의 점을 이어 붙여 선 길이를 target 까지 늘인다.
   * 테두리 밖으로 나가는 방향이면 지금 방향에 가까운 쪽으로 테두리를 따라 돌고, 제 몸이나 다른 실에 닿으면 거기서 멈춘다.
   */
  private extendLine(points: Vec2[], target: number, others: Thread[]): Vec2[] {
    const rim = this.rimLimit();
    const line = [...points];
    let length = polylineLength(line);
    // 남은 길이가 아주 작으면 한 번에 더하는 길이도 작아져 끝나지 않을 수 있어 작은 차이는 남긴다.
    while (length < target - 1e-6) {
      const last = line[line.length - 1];
      const before = line[line.length - 2];
      const step = Math.min(this.thickness, target - length);
      const piece = Math.hypot(last.x - before.x, last.y - before.y);
      let direction = { x: (last.x - before.x) / piece, y: (last.y - before.y) / piece };
      if (Math.hypot(last.x + direction.x * step, last.y + direction.y * step) > rim) {
        const radius = Math.hypot(last.x, last.y);
        const tangent = { x: -last.y / radius, y: last.x / radius };
        const turn = tangent.x * direction.x + tangent.y * direction.y >= 0 ? 1 : -1;
        direction = { x: tangent.x * turn, y: tangent.y * turn };
      }
      const next = insideCircle({ x: last.x + direction.x * step, y: last.y + direction.y * step }, rim);
      const moved = Math.hypot(next.x - last.x, next.y - last.y);
      if (moved < step / 2 || this.crowds(next, line, others)) break;
      line.push(next);
      length += moved;
    }
    return line;
  }

  /**
   * line 끝에 이어 붙일 point 가 line 의 앞쪽 점(끝의 두 점은 빼고)에 굵기보다 가깝거나 다른 실에 닿는지.
   * 점 간격이 굵기 이하이고 모든 점이 서로 굵기만큼 떨어져 있으면 선이 서로 가로지를 수 없다.
   */
  private crowds(point: Vec2, line: Vec2[], others: Thread[]): boolean {
    for (let i = 0; i < line.length - 2; i++) {
      if (Math.hypot(line[i].x - point.x, line[i].y - point.y) < this.thickness) return true;
    }
    return others.some((other) => other.distanceTo(point) < (this.thickness + other.thickness) / 2);
  }

  /** 점마다 관성력과 바닥 마찰로 속도를 바꾸고 dt 만큼 옮긴다. 제약은 stepAll 에서 실들을 함께 맞춘다. */
  private integrate(dt: number, motion: FrameMotion): void {
    const { xs, ys, prevXs, prevYs } = this;
    const maxSpeed = (MAX_TRAVEL_PER_STEP * this.thickness) / 2 / dt;
    // 펜던트와 함께 움직이는 좌표계에서 본 관성력. 펜던트가 a 로 가속하면 실에는 -a 가 걸린다.
    const ax = -motion.accel.x;
    const ay = -motion.accel.y;
    // 마찰력은 실을 판에 누르는 무게(질량 × 중력)에 마찰 계수를 곱한 값이다. 질량은 양쪽에서 약분된다.
    const pushedOffRest = Math.hypot(ax, ay) >= STATIC_FRICTION * motion.gravity;
    const frictionDrop = KINETIC_FRICTION * motion.gravity * dt;

    for (let i = 0; i < this.count; i++) {
      // 고정된 끝은 움직이지 않는다.
      if (this.inverseMass(i) === 0) continue;
      const x = xs[i];
      const y = ys[i];
      let vx = (x - prevXs[i]) / this.lastDt;
      let vy = (y - prevYs[i]) / this.lastDt;

      const resting = Math.hypot(vx, vy) < REST_SPEED;
      if (resting && !pushedOffRest) {
        vx = 0;
        vy = 0;
      } else {
        vx += ax * dt;
        vy += ay * dt;
        const speed = Math.hypot(vx, vy);
        this.fastestSpeed = Math.max(this.fastestSpeed, speed);
        const scale = speed <= frictionDrop ? 0 : Math.min(1 - frictionDrop / speed, maxSpeed / speed);
        vx *= scale;
        vy *= scale;
      }

      prevXs[i] = x;
      prevYs[i] = y;
      xs[i] = x + vx * dt;
      ys[i] = y + vy * dt;
    }

    this.lastDt = dt;
  }

  /**
   * 실들의 제약을 iterations 번 맞춘다. 반복마다 실마다 마디 길이, 꺾임, 제 몸과의 겹침을 맞추고,
   * 실끼리 겹친 곳을 푼 뒤 테두리 안으로 넣는다. 실이 하나면 그 실의 제약만 맞춘다.
   */
  private static solveConstraints(threads: Thread[], iterations: number): void {
    for (let iteration = 0; iteration < iterations; iteration++) {
      for (const thread of threads) {
        thread.solveSpacing();
        thread.solveBend();
        thread.solveSelfCollision();
      }
      for (let a = 0; a < threads.length; a++) {
        for (let b = a + 1; b < threads.length; b++) Thread.separate(threads[a], threads[b]);
      }
      for (const thread of threads) thread.solveRim();
    }
    // 마지막에 길이를 한 번 더 맞춰 실이 늘어난 채로 그려지지 않게 한다.
    for (const thread of threads) {
      thread.solveSpacing();
      thread.pinEnds();
    }
  }

  /**
   * 모든 마디 길이를 한꺼번에 구간 길이로 맞춘다.
   * 마디를 하나씩 맞추면 세게 흔들 때 실이 늘어나므로, 마디 길이 제약을 선형화한 삼중대각 방정식을
   * Thomas 알고리즘으로 풀어 한 번에 고친다 (O(n)).
   * 마디 k 는 점 k 와 k+1 을 잇고, 점 j 는 λ(j-1)·n(j-1) - λ(j)·n(j) 만큼 움직인다.
   */
  private solveSpacing(): void {
    const { xs, ys, linkNx, linkNy, linkDiagonal, linkCoupling, linkUpper, linkRhs } = this;
    const links = this.count - 1;

    for (let k = 0; k < links; k++) {
      const dx = xs[k + 1] - xs[k];
      const dy = ys[k + 1] - ys[k];
      const length = Math.hypot(dx, dy) || 1e-9;
      linkNx[k] = dx / length;
      linkNy[k] = dy / length;
      linkRhs[k] = this.segment - length;
      linkDiagonal[k] = this.inverseMass(k) + this.inverseMass(k + 1) + SPACING_REGULARIZATION;
    }
    for (let k = 0; k < links - 1; k++) {
      linkCoupling[k] = -this.inverseMass(k + 1) * (linkNx[k] * linkNx[k + 1] + linkNy[k] * linkNy[k + 1]);
    }

    // 앞에서부터 소거한 뒤 뒤에서부터 λ 를 구한다. linkRhs 에 λ 가 남는다.
    for (let k = 0; k < links; k++) {
      const lower = k > 0 ? linkCoupling[k - 1] : 0;
      const pivot = linkDiagonal[k] - (k > 0 ? lower * linkUpper[k - 1] : 0);
      linkUpper[k] = k < links - 1 ? linkCoupling[k] / pivot : 0;
      linkRhs[k] = (linkRhs[k] - (k > 0 ? lower * linkRhs[k - 1] : 0)) / pivot;
    }
    for (let k = links - 2; k >= 0; k--) {
      linkRhs[k] -= linkUpper[k] * linkRhs[k + 1];
    }

    for (let j = 0; j < this.count; j++) {
      const weight = this.inverseMass(j);
      if (weight === 0) continue;
      // 점 j 는 마디 j-1 의 뒤 끝이고 마디 j 의 앞 끝이다. 풀린 끝 점에는 마디가 하나만 붙는다.
      if (j > 0) {
        xs[j] += weight * linkRhs[j - 1] * linkNx[j - 1];
        ys[j] += weight * linkRhs[j - 1] * linkNy[j - 1];
      }
      if (j < links) {
        xs[j] -= weight * linkRhs[j] * linkNx[j];
        ys[j] -= weight * linkRhs[j] * linkNy[j];
      }
    }
  }

  /**
   * 한 칸 건너 점 사이가 너무 가까우면 벌려서 한 마디에서 지나치게 꺾이지 않게 한다.
   * 실은 제 굵기보다 작은 반지름으로는 굽지 않는다고 본다. 반지름 r 인 원 위에 길이 s 인 마디 두 개를 이어 놓으면
   * 한 칸 건너 점 사이 거리가 s·√(4 − (s/r)²) 이므로, 이보다 가까워지지 않게 하면 그보다 급하게 꺾이지 않는다.
   * 마디 길이가 굵기와 같으면 한 마디에서 60°까지 꺾인다.
   */
  private solveBend(): void {
    const bendRatio = this.segment / this.thickness;
    const minChord = this.segment * Math.sqrt(4 - bendRatio * bendRatio);
    for (let i = 1; i < this.count - 1; i++) {
      Thread.pushApart(this, i - 1, this, i + 1, minChord);
    }
  }

  /**
   * 실이 자기 자신을 뚫고 지나가지 않게 멀리 떨어진 점끼리 겹침을 푼다.
   * 모든 쌍을 보면 점 수의 제곱만큼 걸리므로, 굵기 크기의 격자 칸에 점을 나눠 담고 이웃 칸끼리만 비교한다.
   */
  private solveSelfCollision(): void {
    const { gridHead, gridNext, gridSize } = this;
    const minDistance = this.thickness;
    this.fillGrid();
    for (let i = 0; i < this.count; i++) {
      const cellX = this.cellCoord(this.xs[i]);
      const cellY = this.cellCoord(this.ys[i]);
      for (let y = Math.max(0, cellY - 1); y <= Math.min(gridSize - 1, cellY + 1); y++) {
        for (let x = Math.max(0, cellX - 1); x <= Math.min(gridSize - 1, cellX + 1); x++) {
          for (let j = gridHead[y * gridSize + x]; j !== -1; j = gridNext[j]) {
            if (j > i + 2) Thread.pushApart(this, i, this, j, minDistance);
          }
        }
      }
    }
    this.clearGrid();
  }

  /**
   * 두 실의 점이 두 굵기의 평균보다 가까우면 벌린다. 굵은 실의 점을 그 실의 격자에 담고, 가는 실의 점마다 이웃 칸만 본다.
   * 격자 한 칸이 굵은 실의 굵기보다 커서 이웃 칸만 봐도 빠짐이 없다.
   */
  private static separate(first: Thread, second: Thread): void {
    const [gridded, other] = first.thickness >= second.thickness ? [first, second] : [second, first];
    const { gridHead, gridNext, gridSize } = gridded;
    const minDistance = (first.thickness + second.thickness) / 2;
    gridded.fillGrid();
    for (let j = 0; j < other.count; j++) {
      const cellX = gridded.cellCoord(other.xs[j]);
      const cellY = gridded.cellCoord(other.ys[j]);
      for (let y = Math.max(0, cellY - 1); y <= Math.min(gridSize - 1, cellY + 1); y++) {
        for (let x = Math.max(0, cellX - 1); x <= Math.min(gridSize - 1, cellX + 1); x++) {
          for (let i = gridHead[y * gridSize + x]; i !== -1; i = gridNext[i]) {
            Thread.pushApart(gridded, i, other, j, minDistance);
          }
        }
      }
    }
    gridded.clearGrid();
  }

  /** 점을 격자 칸에 나눠 담는다. 칸마다 그 칸에 든 점을 연결 리스트로 둔다. 다 쓰면 clearGrid 로 비운다. */
  private fillGrid(): void {
    const { gridHead, gridNext, gridCell, gridSize } = this;
    for (let i = 0; i < this.count; i++) {
      const cell = this.cellCoord(this.ys[i]) * gridSize + this.cellCoord(this.xs[i]);
      gridCell[i] = cell;
      gridNext[i] = gridHead[cell];
      gridHead[cell] = i;
    }
  }

  /** 실이 가늘수록 칸이 많아지므로 격자 전체 대신 이번에 쓴 칸만 비운다. */
  private clearGrid(): void {
    for (let i = 0; i < this.count; i++) {
      this.gridHead[this.gridCell[i]] = -1;
    }
  }

  private cellCoord(value: number): number {
    const cell = Math.floor(((value + 1) / 2) * this.gridSize);
    return Math.min(this.gridSize - 1, Math.max(0, cell));
  }

  /** 실을 케이스 안쪽 원 안에 둔다. 고정된 끝은 테두리 가까이 있어도 그 자리에 둔다. */
  private solveRim(): void {
    const limit = this.rimLimit();
    for (let i = 0; i < this.count; i++) {
      if (this.inverseMass(i) === 0) continue;
      const distance = Math.hypot(this.xs[i], this.ys[i]);
      if (distance > limit) {
        this.xs[i] *= limit / distance;
        this.ys[i] *= limit / distance;
      }
    }
  }

  /** 실 중심선이 갈 수 있는 원의 반지름 */
  private rimLimit(): number {
    return 1 - RIM_INSET - this.thickness / 2;
  }

  /** first 실의 a 번 점과 second 실의 b 번 점이 minDistance 보다 가까우면 벌린다. 두 실은 같은 실이어도 된다. 고정된 끝은 움직이지 않는다. */
  private static pushApart(first: Thread, a: number, second: Thread, b: number, minDistance: number): void {
    const dx = second.xs[b] - first.xs[a];
    const dy = second.ys[b] - first.ys[a];
    if (Math.abs(dx) >= minDistance || Math.abs(dy) >= minDistance) return;
    const distance = Math.hypot(dx, dy);
    if (distance >= minDistance || distance < 1e-9) return;
    const weightA = first.inverseMass(a);
    const weightB = second.inverseMass(b);
    if (weightA + weightB === 0) return;
    const correction = (distance - minDistance) / (distance * (weightA + weightB));
    first.xs[a] += weightA * correction * dx;
    first.ys[a] += weightA * correction * dy;
    second.xs[b] -= weightB * correction * dx;
    second.ys[b] -= weightB * correction * dy;
  }

  /** 고정된 끝 점은 움직이지 않는다 (0). 나머지는 풀린 끝 점까지 모두 같은 질량이다 (1). */
  private inverseMass(index: number): number {
    if (index === 0) return this.looseEnd === "start" ? 1 : 0;
    if (index === this.count - 1) return this.looseEnd === "end" ? 1 : 0;
    return 1;
  }

  /** 고정된 끝 점을 고정점에 둔다. 풀린 끝 점은 그대로 둔다. */
  private pinEnds(): void {
    const last = this.count - 1;
    if (this.looseEnd !== "start") {
      this.xs[0] = this.prevXs[0] = this.start.x;
      this.ys[0] = this.prevYs[0] = this.start.y;
    }
    if (this.looseEnd !== "end") {
      this.xs[last] = this.prevXs[last] = this.end.x;
      this.ys[last] = this.prevYs[last] = this.end.y;
    }
  }

  private currentPoints(): Vec2[] {
    return Array.from(this.xs, (x, i) => ({ x, y: this.ys[i] }));
  }

  /** 주어진 선을 따라 점을 같은 간격으로 놓고, 간격과 충돌을 맞춘 뒤 멈춘 상태로 둔다. */
  private layOut(points: Vec2[]): void {
    this.received = null;
    const count = Math.max(3, Math.round(this.length / this.thickness) + 1);
    this.segment = this.length / (count - 1);
    const placed = resample(points, count);
    this.xs = Float64Array.from(placed, (point) => point.x);
    this.ys = Float64Array.from(placed, (point) => point.y);
    this.prevXs = new Float64Array(count);
    this.prevYs = new Float64Array(count);
    this.linkNx = new Float64Array(count - 1);
    this.linkNy = new Float64Array(count - 1);
    this.linkDiagonal = new Float64Array(count - 1);
    this.linkCoupling = new Float64Array(count - 1);
    this.linkUpper = new Float64Array(count - 1);
    this.linkRhs = new Float64Array(count - 1);
    // 격자 한 칸은 겹침 거리(굵기)보다 커야 이웃 칸만 봐도 빠짐이 없다.
    this.gridSize = Math.max(1, Math.floor(2 / this.thickness));
    this.gridHead = new Int32Array(this.gridSize * this.gridSize).fill(-1);
    this.gridNext = new Int32Array(count);
    this.gridCell = new Int32Array(count);
    this.pinEnds();
    Thread.solveConstraints([this], SETTLE_ITERATIONS);
    this.prevXs.set(this.xs);
    this.prevYs.set(this.ys);
  }
}

/**
 * 새 실을 다른 실에서 가장 멀리 떨어진 자리에 놓는다. 세로로 선 두 고정점 사이에 오른쪽으로 살짝 휜 실이다.
 * 원 안쪽을 고르게 돌며 놓아 보고, 어느 자리에서도 다른 실과 굵기만큼 떨어지지 않거나 점 수 합이 MAX_TOTAL_POINTS 를 넘으면 null 이다.
 */
export function placeNewThread(others: Thread[], thickness: number): { settings: ThreadShape; points: Vec2[] } | null {
  let best: Vec2[] | null = null;
  let bestGap = thickness;
  const reach = Math.round(NEW_THREAD_SPOT_REACH / NEW_THREAD_SPOT_STEP);
  for (let row = -reach; row <= reach; row++) {
    for (let column = -reach; column <= reach; column++) {
      const center = { x: column * NEW_THREAD_SPOT_STEP, y: row * NEW_THREAD_SPOT_STEP };
      if (Math.hypot(center.x, center.y) > NEW_THREAD_SPOT_REACH) continue;
      const line = bowedLine(center);
      // 새 실 가장자리에서 다른 실 가장자리까지 가장 가까운 거리
      const gap = Math.min(
        ...others.flatMap((other) => line.map((point) => other.distanceTo(point) - (other.thickness + thickness) / 2)),
      );
      if (gap > bestGap) {
        bestGap = gap;
        best = line;
      }
    }
  }
  if (!best) return null;
  const length = polylineLength(best);
  const points = others.reduce((sum, other) => sum + other.count, 0) + Math.round(length / thickness) + 1;
  if (points > MAX_TOTAL_POINTS) return null;
  const settings = { start: best[0], end: best[best.length - 1], length, thickness, loose: null };
  return { settings, points: best };
}

/** center 를 가운데로 세로로 선 두 고정점 사이에 사인 곡선 반 주기만큼 오른쪽으로 휜 선 */
function bowedLine(center: Vec2): Vec2[] {
  // 실이 굵기 간격으로 다시 나눠 놓으므로 점은 모양을 그릴 만큼이면 된다.
  const count = 17;
  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    return { x: center.x + NEW_THREAD_BOW * Math.sin(Math.PI * t), y: center.y + NEW_THREAD_SPAN * (t - 0.5) };
  });
}

/** 선이 다른 실들을 가로지르는 곳의 수 */
function crossingsWith(points: Vec2[], others: Thread[]): number {
  return others.reduce((sum, other) => sum + other.crossingsWith(points), 0);
}

/** 선을 첫 점에서 선을 따라 length 만큼만 남기고 자른다. */
function trimLine(points: Vec2[], length: number): Vec2[] {
  const along = cumulativeLengths(points);
  const kept = [points[0]];
  for (let i = 1; i < points.length; i++) {
    if (along[i] < length) {
      kept.push(points[i]);
      continue;
    }
    const t = (length - along[i - 1]) / (along[i] - along[i - 1]);
    kept.push({ x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t });
    break;
  }
  return kept;
}

/** 두 고정점을 잇는 선의 두 수직 방향 중 원 중심에서 먼 쪽. 얼굴 바깥쪽이다. */
function outwardNormal(start: Vec2, end: Vec2): Vec2 {
  const span = Math.hypot(end.x - start.x, end.y - start.y);
  const normal = { x: -(end.y - start.y) / span, y: (end.x - start.x) / span };
  const pointsAway = normal.x * (start.x + end.x) + normal.y * (start.y + end.y) >= 0;
  return pointsAway ? normal : { x: -normal.x, y: -normal.y };
}

/** 두 고정점 사이의 옆선 모양. profile 의 v 에 bulge 를 곱한 만큼 얼굴 바깥쪽으로 내민다. */
function profileLine(profile: Profile, start: Vec2, end: Vec2, outward: Vec2, bulge: number): Vec2[] {
  const span = Math.hypot(end.x - start.x, end.y - start.y);
  return smooth(
    profile.map(([u, v]) => ({
      x: start.x + (end.x - start.x) * u + outward.x * v * bulge * span,
      y: start.y + (end.y - start.y) * u + outward.y * v * bulge * span,
    })),
  );
}

/**
 * 옆선 모양이 반지름 rim 인 원 안에 들어가는 가장 큰 bulge.
 * 모서리를 깎은 선은 profile 점들 사이에 놓이므로 profile 점이 모두 원 안에 있으면 선 전체가 원 안에 있다.
 */
function largestBulge(profile: Profile, start: Vec2, end: Vec2, outward: Vec2, rim: number): number {
  const span = Math.hypot(end.x - start.x, end.y - start.y);
  let largest = Infinity;
  for (const [u, v] of profile) {
    if (v === 0) continue;
    // 고정점을 잇는 선 위의 점 c 에서 v 쪽(바깥이나 안)으로 reach 만큼 가면 원에 닿는다. |c + reach·방향| = rim 을 푼 값이다.
    const side = Math.sign(v);
    const cx = start.x + (end.x - start.x) * u;
    const cy = start.y + (end.y - start.y) * u;
    const along = side * (cx * outward.x + cy * outward.y);
    const reach = -along + Math.sqrt(Math.max(0, along * along + rim * rim - cx * cx - cy * cy));
    largest = Math.min(largest, Math.max(0, reach) / (Math.abs(v) * span));
  }
  return largest;
}

/** 두 고정점 사이에 원 안으로 놓을 수 있는 가장 긴 옆선의 길이 */
function longestProfile(profile: Profile, start: Vec2, end: Vec2, outward: Vec2, rim: number): number {
  return polylineLength(profileLine(profile, start, end, outward, largestBulge(profile, start, end, outward, rim)));
}

/** 길이가 length 인 옆선 모양. 길이를 longestProfile 이하로 맞춘 뒤 부른다. 내미는 정도가 클수록 선이 길어지므로 이분법으로 찾는다. */
function profilePoints(profile: Profile, start: Vec2, end: Vec2, outward: Vec2, length: number, rim: number): Vec2[] {
  let low = 0;
  let high = largestBulge(profile, start, end, outward, rim);
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (polylineLength(profileLine(profile, start, end, outward, middle)) < length) low = middle;
    else high = middle;
  }
  return profileLine(profile, start, end, outward, (low + high) / 2);
}

/** 모서리를 두 번 깎아 옆선 모양의 꺾인 선을 부드럽게 만든다 (Chaikin). 양 끝점은 그대로 둔다. */
function smooth(points: Vec2[]): Vec2[] {
  let current = points;
  for (let pass = 0; pass < 2; pass++) {
    const next: Vec2[] = [current[0]];
    for (let i = 0; i < current.length - 1; i++) {
      const a = current[i];
      const b = current[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(current[current.length - 1]);
    current = next;
  }
  return current;
}

export function polylineLength(points: Vec2[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}

/** 선의 첫 점에서 각 점까지 선을 따라 잰 길이 */
function cumulativeLengths(points: Vec2[]): number[] {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  return lengths;
}

/** point 가 반지름 rim 인 원 밖에 있으면 원 위로 당긴다. */
function insideCircle(point: Vec2, rim: number): Vec2 {
  const scale = Math.min(1, rim / Math.hypot(point.x, point.y));
  return { x: point.x * scale, y: point.y * scale };
}

/**
 * handle 번째 손잡이를 옮길 때 점마다 따라 움직이는 비율. 손잡이에서 1이고, 실을 따라 양옆 손잡이로 갈수록 줄어 거기서 0이 된다.
 * smoothstep 으로 줄여서 손잡이 자리와 양옆 손잡이 자리에서 실이 꺾이지 않는다. 고정점 손잡이는 실 쪽으로만 줄어든다.
 */
function bendWeights(points: Vec2[], handles: number[], handle: number): number[] {
  const along = cumulativeLengths(points);
  const center = along[handles[handle]];
  const before = along[handles[Math.max(0, handle - 1)]];
  const after = along[handles[Math.min(handles.length - 1, handle + 1)]];
  return along.map((distance) => {
    // 옆 손잡이가 같은 자리에 있어도 0으로 나누지 않게 아주 작은 값을 둔다.
    const reach = Math.max(distance < center ? center - before : after - center, 1e-9);
    const t = Math.max(0, 1 - Math.abs(distance - center) / reach);
    return t * t * (3 - 2 * t);
  });
}

/** 선의 이웃하지 않은 두 마디가 서로 가로지르는 곳의 수 */
function countCrossings(points: Vec2[]): number {
  let crossings = 0;
  for (let i = 0; i < points.length - 1; i++) {
    for (let j = i + 2; j < points.length - 1; j++) {
      if (segmentsCross(points[i], points[i + 1], points[j], points[j + 1])) crossings++;
    }
  }
  return crossings;
}

/** 선분 ab 와 cd 가 서로 가로지르는지. 끝이 닿기만 하는 것은 가로지른 것으로 보지 않는다. */
function segmentsCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const side = (p: Vec2, q: Vec2, r: Vec2): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(c, d, a) * side(c, d, b) < 0 && side(a, b, c) * side(a, b, d) < 0;
}

/**
 * 실 모양에서 조절점을 고르고 그 점 번호를 돌려준다. 선을 줄이는 Douglas–Peucker 방식으로 휜 곳의 점을 남기고,
 * 손가락으로 하나씩 잡을 수 있게 앞 조절점이나 고정점에 CONTROL_MIN_GAP 보다 가까운 점은 뺀다.
 */
function pickControls(points: Vec2[]): number[] {
  const last = points.length - 1;
  const picked: number[] = [];
  const simplify = (from: number, to: number): void => {
    let farthest = -1;
    let distance = CONTROL_TOLERANCE;
    for (let i = from + 1; i < to; i++) {
      const gap = distanceToSegment(points[i], points[from], points[to]);
      if (gap > distance) {
        distance = gap;
        farthest = i;
      }
    }
    if (farthest < 0) return;
    picked.push(farthest);
    simplify(from, farthest);
    simplify(farthest, to);
  };
  simplify(0, last);

  const controls: number[] = [];
  let previous = points[0];
  for (const index of picked.sort((a, b) => a - b)) {
    const point = points[index];
    const nearPrevious = Math.hypot(point.x - previous.x, point.y - previous.y) < CONTROL_MIN_GAP;
    const nearEnd = Math.hypot(point.x - points[last].x, point.y - points[last].y) < CONTROL_MIN_GAP;
    if (nearPrevious || nearEnd) continue;
    controls.push(index);
    previous = point;
  }
  return controls;
}

function distanceToSegment(point: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
}

/** points 에서 at 에 가장 가까운 점의 번호 */
function nearestIndex(points: Vec2[], at: Vec2): number {
  let nearest = 0;
  for (let i = 1; i < points.length; i++) {
    const distance = Math.hypot(points[i].x - at.x, points[i].y - at.y);
    if (distance < Math.hypot(points[nearest].x - at.x, points[nearest].y - at.y)) nearest = i;
  }
  return nearest;
}

/** 선을 따라 길이 비율이 같은 count 개의 점을 고른다. */
export function resample(points: Vec2[], count: number): Vec2[] {
  const cumulative = cumulativeLengths(points);
  const total = cumulative[cumulative.length - 1];
  const result: Vec2[] = [];
  let segment = 1;
  for (let k = 0; k < count; k++) {
    const distance = (total * k) / (count - 1);
    while (segment < points.length - 1 && cumulative[segment] < distance) segment++;
    const from = points[segment - 1];
    const to = points[segment];
    const piece = cumulative[segment] - cumulative[segment - 1];
    const t = piece > 0 ? (distance - cumulative[segment - 1]) / piece : 0;
    result.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
  }
  return result;
}

