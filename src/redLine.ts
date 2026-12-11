import { MAX_THREADS, MIN_END_GAP, type ThreadShape, type Vec2 } from "./config";
import type { PreparedImage } from "./imageStore";
import { MAX_LENGTH, MAX_TOTAL_POINTS, Thread, polylineLength, resample } from "./thread";

/** 빨강이 초록·파랑 중 큰 값보다 이만큼 크면 빨간 선의 몸통으로 본다. */
const RED_CORE = 80;
/** 이만큼만 붉어도 빨간 선 가장자리에 번진 색으로 보고 선과 함께 지운다. */
const RED_EDGE = 25;
/** 밝기가 이보다 어두우면 그림의 검은 선으로 본다. */
const DARK_LUMA = 140;
/**
 * 빨간 덩어리가 반지름의 이 배수보다 굵으면 선이 아니라 사진 속 빨간 물건으로 보고 그림을 그대로 쓴다.
 * 실 굵기 상한의 두 배다.
 */
const MAX_LINE_WIDTH = 0.08;
/** 빨간 선이 반지름의 이 배수보다 짧으면 점이나 얼룩으로 보고 그림을 그대로 쓴다. */
const MIN_LINE_LENGTH = 0.2;
/** 실 굵기 범위. 굵기 슬라이더, 링크 형식과 같다. */
const MIN_THICKNESS = 0.01;
const MAX_THICKNESS = 0.04;
/**
 * 빨간 선 몸통에서 이 거리(px) 안은 색과 상관없이 선의 번진 가장자리로 보고 지운다.
 * 이미지 생성으로 그린 그림 다섯 장에서 선 둘레의 옅은 분홍 기운은 모두 몸통에서 4px 안에 있었다.
 */
const EDGE_REACH = 5;
/** 픽셀 계단 모양인 선 중심을 펼 때 평균 내는 앞뒤 점 수와 반복 횟수 */
const SMOOTH_REACH = 5;
const SMOOTH_PASSES = 2;

/** 빨간 선 하나 자리에 놓을 실 */
type TracedLine = {
  /** 그림이 원을 꽉 채우는 처음 자리(가운데, 크기 1)에 있을 때의 원 기준 좌표다. */
  thread: ThreadShape;
  /** 실 모양 점. 실 굵기 간격으로 놓았다. */
  shape: Vec2[];
};

/** 그림에서 찾은 빨간 선들 */
export type RedLines = {
  /** 빨간 선을 지운 그림 */
  image: PreparedImage;
  /** 선마다 놓을 실. 큰 선부터 놓는다. */
  threads: TracedLine[];
};

/** 그림 안의 사각형 영역. 선 둘레만 계산하려고 잘라 낸다. */
type Crop = { left: number; top: number; width: number; height: number };

/**
 * 원 안의 빨간 선을 찾아 선마다 실로 바꾼다(eraseRedLine 참고).
 * 빨간 선이 없거나 모두 선이라 보기에 너무 굵거나 짧으면 null 이다. 선은 찾았지만 실로 놓을 수 없거나
 * 선이 MAX_THREADS 개보다 많거나 실로 놓은 두 선이 엇갈리면 까닭을 담아 오류를 던진다.
 */
export async function traceRedLines(source: ImageBitmap): Promise<RedLines | null> {
  const { width, height } = source;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Couldn't read the image.");
  // 투명한 곳은 펜던트 바탕처럼 흰색으로 본다.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(source, 0, 0);
  const pixels = context.getImageData(0, 0, width, height);

  // 그림은 짧은 변이 원 지름에 맞게 가운데에 놓인다.
  const radius = Math.min(width, height) / 2;
  const patches = redPatches(pixels, radius);
  // 지운 자리를 다른 빨간 묶음의 색으로 메우지 않게 빨간 묶음의 픽셀을 모두 표시해 둔다.
  const red = new Uint8Array(width * height);
  for (const patch of patches) {
    for (const index of patch) red[index] = 1;
  }
  const threads: TracedLine[] = [];
  for (const patch of patches) {
    const line = eraseRedLine(pixels, patch, red, radius);
    if (line) threads.push(line);
  }
  if (threads.length === 0) return null;
  if (threads.length > MAX_THREADS) throw new Error(`Draw up to ${MAX_THREADS} red lines.`);
  // 실 점 수는 모양 점 수와 같다.
  if (threads.reduce((sum, line) => sum + line.shape.length, 0) > MAX_TOTAL_POINTS) {
    throw new Error("The red lines are too long together. Draw shorter or thicker ones.");
  }
  // 실은 두 끝 사이 거리보다 조금 길게 놓으므로(Thread.minLength) 곧게 그은 선은 실이 될 때 옆으로 조금 휜다.
  // 거의 붙여 그은 두 선이 서로 쪽으로 휘면 엇갈린 채 시작하고 흔들어도 풀리지 않으므로 받지 않는다.
  const laid = threads.map((line) => new Thread(line.thread, line.shape));
  if (laid.some((thread, index) => laid.slice(index + 1).some((other) => other.crosses(thread)))) {
    throw new Error("Some red lines are too close together. Draw them farther apart.");
  }
  context.putImageData(pixels, 0, 0);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Couldn't save the image.");
  return { image: { bitmap: await createImageBitmap(canvas), blob }, threads };
}

/**
 * 빨간 묶음 patch 가 선이면 실로 바꾼다. 선 중심을 따라 실 모양을, 선 굵기로 실 굵기를 정하고
 * pixels 에서는 빨간 선을 지워 주변 색으로 메운다. 빨간 선이 검은 선을 덮고 지나간 자리는 검은 선을 다시 잇는다.
 * red 는 모든 빨간 묶음의 픽셀이고, 지운 자리를 이 픽셀의 색으로 메우지 않는다.
 * 선이라 보기에 너무 굵거나 짧으면 그림을 그대로 두고 null 이다. 선이지만 실로 놓을 수 없으면 까닭을 담아 오류를 던진다.
 */
function eraseRedLine(pixels: ImageData, patch: number[], red: Uint8Array, radius: number): TracedLine | null {
  const { width, height, data } = pixels;
  const crop = cropAround(patch, width, height, Math.ceil(radius * MAX_LINE_WIDTH) + EDGE_REACH * 4);
  const cropSize = crop.width * crop.height;
  /** 잘라 낸 영역의 픽셀 번호를 그림 전체의 픽셀 번호로 바꾼다. */
  const toImage = (index: number): number =>
    (crop.top + Math.floor(index / crop.width)) * width + crop.left + (index % crop.width);
  const onLine = new Uint8Array(cropSize);
  for (const index of patch) {
    const x = index % width;
    const y = (index - x) / width;
    onLine[(y - crop.top) * crop.width + (x - crop.left)] = 1;
  }

  const skeleton = thin(onLine, crop.width, crop.height);
  // 선 중심에서 선 밖까지의 거리가 선 굵기의 절반이다.
  const toOutside = distanceTo(
    onLine.map((value) => 1 - value),
    crop.width,
    crop.height,
  ).distance;
  const lineWidth = 2 * median(skeleton.map((index) => toOutside[index])) - 1;
  const path = longestPath(skeleton, crop.width);
  const center = smooth(
    path.map((index) => ({
      x: (crop.left + (index % crop.width) + 0.5 - width / 2) / radius,
      y: (crop.top + Math.floor(index / crop.width) + 0.5 - height / 2) / radius,
    })),
  );
  const lineLength = polylineLength(center);
  if (lineWidth / radius > MAX_LINE_WIDTH || lineLength < MIN_LINE_LENGTH) return null;

  // 고리나 갈래가 있으면 가장 긴 줄에서 떨어진 선 조각이 남는다. 그 조각은 실이 되지 못하고 지워지기만 하므로 받지 않는다.
  const onPath = new Uint8Array(cropSize);
  for (const index of path) onPath[index] = 1;
  const fromPath = distanceTo(onPath, crop.width, crop.height).distance;
  if (skeleton.filter((index) => fromPath[index] > lineWidth).length > lineWidth * 2) {
    throw new Error("Draw each red line as one stroke with two separate ends.");
  }
  // 위쪽 끝을 위 고정점으로 둔다.
  if (center[0].y > center[center.length - 1].y) center.reverse();
  const start = center[0];
  const end = center[center.length - 1];
  if (Math.hypot(end.x - start.x, end.y - start.y) < MIN_END_GAP) {
    throw new Error("The two ends of the red line are too close. Leave a gap between them.");
  }
  if (lineLength > MAX_LENGTH) throw new Error("The red line is too long for the thread. Draw a shorter one.");
  const thickness = Math.min(MAX_THICKNESS, Math.max(MIN_THICKNESS, lineWidth / radius));
  // 실은 굵기 간격으로 점을 놓으므로 모양도 그 간격으로 고른다. 링크에 이 점들이 그대로 담긴다.
  const shape = resample(center, Math.max(3, Math.round(lineLength / thickness) + 1));

  const redness = (index: number): number => {
    const i = toImage(index) * 4;
    return data[i] - Math.max(data[i + 1], data[i + 2]);
  };
  const luma = (index: number): number => {
    const i = toImage(index) * 4;
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  };
  const fromLine = distanceTo(onLine, crop.width, crop.height).distance;
  // 선 바로 둘레와, 선 굵기 안에서 붉게 번진 픽셀을 지운다.
  const erased = Uint8Array.from(fromLine, (distance, index) =>
    distance <= EDGE_REACH || (distance <= lineWidth && redness(index) > RED_EDGE) ? 1 : 0,
  );
  const dark = erased.map((_, index) => (luma(index) < DARK_LUMA && redness(index) <= RED_EDGE ? 1 : 0));
  const background = erased.map((value, index) => (value || dark[index] || red[toImage(index)] ? 0 : 1));
  const nearestBackground = distanceTo(background, crop.width, crop.height).nearest;
  // 검은 선을 불렸다가 다시 깎으면(closing) 빨간 선이 끊어 놓은 검은 선이 이어진다.
  // 지운 띠의 폭(선 굵기와 양쪽 가장자리)을 양쪽에서 반씩 메울 만큼 불린다.
  const reach = lineWidth / 2 + EDGE_REACH + 1;
  const fromDark = distanceTo(dark, crop.width, crop.height);
  const beyondDark = Uint8Array.from(fromDark.distance, (distance) => (distance > reach ? 1 : 0));
  const fromBeyondDark = distanceTo(beyondDark, crop.width, crop.height).distance;
  for (let index = 0; index < cropSize; index++) {
    if (!erased[index] || dark[index]) continue;
    const bridged = fromBeyondDark[index] > reach;
    const from = bridged ? fromDark.nearest[index] : nearestBackground[index];
    const target = toImage(index) * 4;
    for (let channel = 0; channel < 3; channel++) {
      data[target + channel] = from < 0 ? 255 : data[toImage(from) * 4 + channel];
    }
    data[target + 3] = 255;
  }
  return { thread: { start, end, length: polylineLength(shape), thickness, loose: null }, shape };
}

/**
 * 원 안에서 8방향으로 이어진 빨간 픽셀 묶음들의 픽셀 번호. 큰 묶음부터 놓는다. 원 밖은 케이스에 가려 보이지 않으므로 보지 않는다.
 * 픽셀 수가 MIN_LINE_LENGTH 길이의 한 픽셀 굵기 선보다 적은 묶음은 선이 될 수 없어 뺀다.
 */
function redPatches(pixels: ImageData, radius: number): number[][] {
  const { width, height, data } = pixels;
  const red = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      const redness = data[index * 4] - Math.max(data[index * 4 + 1], data[index * 4 + 2]);
      const inCircle = Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2) < radius;
      red[index] = inCircle && redness > RED_CORE ? 1 : 0;
    }
  }
  const patches: number[][] = [];
  for (let first = 0; first < red.length; first++) {
    if (!red[first]) continue;
    // 찾은 픽셀은 지워 가며 넓혀서 같은 묶음을 두 번 세지 않는다.
    red[first] = 0;
    const patch = [first];
    for (let k = 0; k < patch.length; k++) {
      const x = patch[k] % width;
      const y = (patch[k] - x) / width;
      for (const [dx, dy] of NEIGHBORS) {
        const nx = x + dx;
        const ny = y + dy;
        const next = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || !red[next]) continue;
        red[next] = 0;
        patch.push(next);
      }
    }
    if (patch.length >= MIN_LINE_LENGTH * radius) patches.push(patch);
  }
  return patches.sort((a, b) => b.length - a.length);
}

const NEIGHBORS: Array<[number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

/** 픽셀들을 둘러싼 사각형에 margin 만큼 여유를 두고 그림 안으로 자른다. */
function cropAround(indices: number[], width: number, height: number, margin: number): Crop {
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (const index of indices) {
    const x = index % width;
    const y = (index - x) / width;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const left = Math.max(0, minX - margin);
  const top = Math.max(0, minY - margin);
  return {
    left,
    top,
    width: Math.min(width, maxX + margin + 1) - left,
    height: Math.min(height, maxY + margin + 1) - top,
  };
}

/**
 * 선을 가운데 한 픽셀 줄만 남을 때까지 바깥부터 깎는다(Zhang–Suen 세선화). 남은 픽셀 번호들을 돌려준다.
 * mask 는 그대로 두고 복사본을 깎는다.
 */
function thin(mask: Uint8Array, width: number, height: number): number[] {
  const line = mask.slice();
  const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= width || y >= height ? 0 : line[y * width + x]);
  let pixels: number[] = [];
  line.forEach((value, index) => {
    if (value) pixels.push(index);
  });
  let changed = true;
  while (changed) {
    changed = false;
    for (const step of [0, 1]) {
      const removed: number[] = [];
      for (const index of pixels) {
        const x = index % width;
        const y = (index - x) / width;
        // 위에서 시계 방향으로 돈 이웃 P2~P9
        const ring = [at(x, y - 1), at(x + 1, y - 1), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1), at(x - 1, y + 1), at(x - 1, y), at(x - 1, y - 1)];
        const [p2, , p4, , p6, , p8] = ring;
        const filled = ring.reduce((sum, value) => sum + value, 0);
        const turns = ring.filter((value, k) => value === 0 && ring[(k + 1) % 8] === 1).length;
        const firstSide = step === 0 ? p2 * p4 * p6 : p2 * p4 * p8;
        const secondSide = step === 0 ? p4 * p6 * p8 : p2 * p6 * p8;
        if (filled >= 2 && filled <= 6 && turns === 1 && firstSide === 0 && secondSide === 0) removed.push(index);
      }
      for (const index of removed) line[index] = 0;
      if (removed.length > 0) {
        changed = true;
        pixels = pixels.filter((index) => line[index]);
      }
    }
  }
  return pixels;
}

/**
 * 한 픽셀 굵기 선에서 가장 멀리 떨어진 두 끝을 잇는 픽셀 줄.
 * 아무 점에서 가장 먼 끝을 찾고, 그 끝에서 다시 가장 먼 끝까지 되짚어 온다. 갈래가 있으면 가장 긴 줄만 남는다.
 */
function longestPath(skeleton: number[], width: number): number[] {
  const onSkeleton = new Set(skeleton);
  const walk = (from: number): { farthest: number; parent: Map<number, number> } => {
    const parent = new Map([[from, from]]);
    const order = [from];
    for (let k = 0; k < order.length; k++) {
      const x = order[k] % width;
      for (const [dx, dy] of NEIGHBORS) {
        // 줄 끝을 넘어간 번호는 다음 줄의 픽셀이 되므로 가로로 넘친 경우를 뺀다.
        if (x + dx < 0 || x + dx >= width) continue;
        const next = order[k] + dy * width + dx;
        if (!onSkeleton.has(next) || parent.has(next)) continue;
        parent.set(next, order[k]);
        order.push(next);
      }
    }
    return { farthest: order[order.length - 1], parent };
  };
  const end = walk(skeleton[0]).farthest;
  const { farthest, parent } = walk(end);
  const path = [farthest];
  while (path[path.length - 1] !== end) path.push(parent.get(path[path.length - 1])!);
  return path;
}

/** 픽셀 계단 모양을 앞뒤 점의 평균으로 편다. 양 끝 점은 그대로 둔다. */
function smooth(points: Vec2[]): Vec2[] {
  let current = points;
  for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
    const source = current;
    current = source.map((_, i) => {
      const reach = Math.min(SMOOTH_REACH, i, source.length - 1 - i);
      let x = 0;
      let y = 0;
      for (let k = i - reach; k <= i + reach; k++) {
        x += source[k].x;
        y += source[k].y;
      }
      return { x: x / (2 * reach + 1), y: y / (2 * reach + 1) };
    });
  }
  return current;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * 픽셀마다 가장 가까운 sources 픽셀까지의 거리(px)와 그 픽셀 번호. 없으면 거리는 Infinity, 번호는 -1 이다.
 * 앞뒤로 한 번씩 훑으며 이웃의 값을 넘겨받는 방식(chamfer)이라 거리는 근삿값이다.
 */
function distanceTo(sources: Uint8Array, width: number, height: number): { distance: Float32Array; nearest: Int32Array } {
  const distance = new Float32Array(sources.length).fill(Infinity);
  const nearest = new Int32Array(sources.length).fill(-1);
  sources.forEach((value, index) => {
    if (!value) return;
    distance[index] = 0;
    nearest[index] = index;
  });
  const takeFrom = (x: number, y: number, dx: number, dy: number): void => {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) return;
    const from = ny * width + nx;
    const index = y * width + x;
    const reached = distance[from] + (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1);
    if (reached >= distance[index]) return;
    distance[index] = reached;
    nearest[index] = nearest[from];
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      takeFrom(x, y, -1, 0);
      takeFrom(x, y, -1, -1);
      takeFrom(x, y, 0, -1);
      takeFrom(x, y, 1, -1);
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      takeFrom(x, y, 1, 0);
      takeFrom(x, y, 1, 1);
      takeFrom(x, y, 0, 1);
      takeFrom(x, y, -1, 1);
    }
  }
  return { distance, nearest };
}
