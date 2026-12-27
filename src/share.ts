import {
  DEFAULT_SETTINGS,
  MAX_IMAGE_SCALE,
  MAX_THREADS,
  MIN_IMAGE_SCALE,
  TEMPLATES,
  endsFit,
  type Settings,
  type ThreadEnd,
  type ThreadShape,
  type Vec2,
} from "./config";
import { track } from "./analytics";
import { moreGamesLink } from "./more-games";
import type { EncodeRequest, EncodeResult } from "./shareEncoder";

/** 지금 주소와 공유 링크 # 뒤의 시작. 데이터 형식을 바꾸면 번호를 올린다. */
const LINK_PREFIX = "#v4.";
/** 템플릿 번호가 없던 형식. 템플릿이 생기기 전에 보낸 링크를 계속 열 수 있게 읽기만 한다. */
const LINK_PREFIX_V3 = "#v3.";
/** 실이 하나뿐이던 형식. 예전에 보낸 링크를 계속 열 수 있게 읽기만 한다. */
const LINK_PREFIX_V2 = "#v2.";
/** 실 모양을 담기 전 형식. 읽기만 한다. */
const LINK_PREFIX_V1 = "#v1.";
/** 형식 2 링크에서 실 모양 점의 x·y 를 담던 1바이트 범위와 정밀도. 0~254 가 케이스 반지름의 -1~1 이다. */
const SHAPE_CENTER = 127;
const SHAPE_STEP = 2 / 254;
/**
 * #v2 링크 안에서 실 모양을 담은 형식의 번호. 이 자리에 있던 예전 그림 종류(0, 1)와 겹치지 않는다.
 * 형식 2는 점을 0.03 간격으로 줄이고 좌표를 1바이트로 담아서, 매끈하게 다듬은 실이 링크로 열면 구불구불해졌다.
 * 형식 3은 실의 점을 모두 담고 좌표를 2바이트로 담는다. #v3·#v4 링크도 점을 이렇게 담는다.
 */
const SHAPE_VERSION = 3;
const SHAPE_VERSION_COARSE = 2;
/**
 * 점 수의 상한. 점 수를 1바이트에 적고 255 는 모양이 없다는 뜻이라 254개까지 담는다.
 * 가장 가는 실(0.01)을 가장 길게(2.5) 해도 점이 251개라 실의 점이 모두 들어간다. 점마다 4바이트다.
 */
const SHAPE_MAX = 254;
/** 점 수가 이 값이면 실 모양을 담지 않은 링크다. */
const SHAPE_NONE = 255;
/**
 * 링크에 담는 그림의 한 변(px). 휴대폰과 데스크톱 화면 모두 펜던트 원이 약 1000 기기 픽셀로 그려져서,
 * 받는 쪽에서 원본처럼 또렷하게 보이는 크기로 잡았다.
 */
export const SHARE_IMAGE_SIZE = 1024;
/**
 * 링크에 담는 그림 파일의 최대 크기(바이트). 이 크기면 tahooki.com 링크가 약 93만 자다.
 * Chrome·Safari는 약 210만 자, Firefox는 1,048,576자까지 링크를 열어서, 세 브라우저 모두 열 수 있게 잡았다.
 * 가장 낮은 품질로 줄여도 넘으면 링크를 만들지 않는다.
 */
export const MAX_SHARE_IMAGE_BYTES = 700_000;
/** 받은 그림이 이보다 크면 이 화면에서 만든 링크가 아니므로 열지 않는다. */
const MAX_SHARED_IMAGE_SIDE = 1024;

type Range = [min: number, max: number];
/** 케이스 안 좌표의 범위. 고정점과 실 모양 점이 모두 이 안에 있다. */
const POINT_RANGE: Range = [-1, 1];
const LENGTH_RANGE: Range = [0, 4];
const THICKNESS_RANGE: Range = [0.01, 0.04];
const IMAGE_OFFSET_RANGE: Range = [-MAX_IMAGE_SCALE, MAX_IMAGE_SCALE];
const IMAGE_SCALE_RANGE: Range = [MIN_IMAGE_SCALE, MAX_IMAGE_SCALE];
/** 풀린 끝을 적는 1바이트 값의 뜻. 0은 양 끝 고정, 1은 위쪽 끝, 2는 아래쪽 끝이 풀렸다. */
const LOOSE_ENDS: Array<ThreadEnd | null> = [null, "start", "end"];

/**
 * #v1·#v2 링크의 설정값 순서와 범위. 값마다 범위 안에서 2바이트 정수 하나로 줄여 적었다.
 * 위 고정점 x·y, 아래 고정점 x·y, 실 길이, 실 굵기, 그림 가운데 x·y, 그림 크기 순서다.
 */
const RANGES_V2: Range[] = [
  POINT_RANGE,
  POINT_RANGE,
  POINT_RANGE,
  POINT_RANGE,
  LENGTH_RANGE,
  THICKNESS_RANGE,
  IMAGE_OFFSET_RANGE,
  IMAGE_OFFSET_RANGE,
  IMAGE_SCALE_RANGE,
];
/**
 * #v2 링크는 설정값 뒤에 형식 번호 1바이트, 실 모양 점 수 1바이트(255 는 모양 없음), 그림 종류 1바이트가 온다.
 * 그림 종류가 0이면 기본 그림이고, 1이면 그 뒤가 모두 그림 파일이다.
 */
const VERSION_OFFSET = RANGES_V2.length * 2;
const SHAPE_COUNT_OFFSET = VERSION_OFFSET + 1;
const IMAGE_KIND_OFFSET = SHAPE_COUNT_OFFSET + 1;
const HEADER_SIZE = IMAGE_KIND_OFFSET + 1;
/** 실 모양을 담기 전 형식의 머리 크기. 설정값 뒤에 그림 종류 1바이트만 온다. */
const HEADER_SIZE_V1 = VERSION_OFFSET + 1;

export type SharedPendant = {
  settings: Settings;
  /** 링크에 담긴 그림 파일. null 이면 템플릿 그림이다. 이미 링크용으로 줄인 파일이라 다시 보낼 때도 그대로 싣는다. */
  image: Uint8Array<ArrayBuffer> | null;
  /** 실마다 링크에 담긴 실 모양. settings.threads 와 순서가 같다. 모양이 없는 실은 처음 옆선 모양에서 시작한다. */
  shapes: Array<Vec2[] | null>;
};

/** 링크의 그림 파일 앞부분을 읽은 값. 그림 파일은 imageStart 바이트부터다. */
type LinkHeader = {
  settings: Settings;
  shapes: Array<Vec2[] | null>;
  imageKind: number;
  imageStart: number;
};

export type ShareImage = {
  /** 링크에 담을 AVIF 파일. 가장 낮은 품질로도 MAX_SHARE_IMAGE_BYTES 를 넘으면 null 이다. */
  bytes: Uint8Array | null;
  /** bytes 의 크기(바이트). bytes 가 null 이면 가장 낮은 품질로 줄인 크기다. */
  size: number;
};

type LinkShareOptions = {
  button: HTMLButtonElement;
  dialog: HTMLDialogElement;
  /** 지금 펜던트의 공유 링크를 만든다. 그림이 너무 커서 링크에 담지 못하면 null 이다. */
  createLink: () => Promise<string | null>;
};

/** 링크용 그림을 줄이는 워커. 뜨자마자 AVIF 압축 프로그램(약 3.5MB)을 받는다. */
let encoder: Worker | null = null;
/** 줄이는 중인 요청을 그만두게 한다. 줄이는 중이 아니면 null 이다. */
let cancelEncoding: (() => void) | null = null;

/** 압축 워커를 띄운다. 이미 떠 있으면 그 워커를 쓴다. 압축 프로그램을 미리 받아 두려고 첫 화면 뒤에도 부른다. */
export function startShareEncoder(): Worker {
  encoder ??= new Worker(new URL("./shareEncoder.ts", import.meta.url), { type: "module" });
  return encoder;
}

/**
 * drawImage 로 원 안에 보이는 그림을 SHARE_IMAGE_SIZE 크기로 받아 링크에 담을 AVIF 로 줄인다.
 * 브라우저는 캔버스에서 AVIF 를 만들지 못해 WebAssembly 로 만든 압축 프로그램을 워커에서 돌린다.
 * 한 번 줄이는 데 몇 초 걸리므로, 줄이는 중에 다시 부르면 앞 요청은 오류로 끝내고 워커를 멈춘 뒤 새로 만든다.
 * 그림이 다시 바뀌면 앞 결과는 쓰이지 않기 때문이다.
 */
export function compressShareImage(
  drawImage: (context: CanvasRenderingContext2D, size: number) => void,
): Promise<ShareImage> {
  const canvas = document.createElement("canvas");
  canvas.width = SHARE_IMAGE_SIZE;
  canvas.height = SHARE_IMAGE_SIZE;
  const context = canvas.getContext("2d")!;
  drawImage(context, SHARE_IMAGE_SIZE);
  const image = context.getImageData(0, 0, SHARE_IMAGE_SIZE, SHARE_IMAGE_SIZE);

  cancelEncoding?.();
  const worker = startShareEncoder();
  return new Promise((resolve, reject) => {
    const finish = (): void => {
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
      cancelEncoding = null;
    };
    const stopWorker = (): void => {
      worker.terminate();
      if (encoder === worker) encoder = null;
    };
    const onMessage = (event: MessageEvent<EncodeResult>): void => {
      finish();
      if (event.data.failed) {
        reject(new Error("Could not compress the image."));
        return;
      }
      const { bytes, size } = event.data;
      resolve({ bytes: bytes && new Uint8Array(bytes), size });
    };
    // 압축 프로그램을 받지 못하면 워커가 멈추므로, 다음에 다시 만든다.
    const onError = (): void => {
      finish();
      stopWorker();
      reject(new Error("Could not load the image compressor."));
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    cancelEncoding = () => {
      finish();
      stopWorker();
      reject(new Error("A newer image replaced this one."));
    };
    worker.postMessage({ image, maxBytes: MAX_SHARE_IMAGE_BYTES } satisfies EncodeRequest);
  });
}

/**
 * 지금 펜던트를 링크로 만든다. image 가 null 이면 기본 그림이라 설정만 담는다.
 * shapes 는 실마다 지금 모양이고, 넘기면 링크를 연 사람도 같은 모양에서 시작한다. 비어 있으면 실 모양을 담지 않는다.
 */
export function createShareLink(pageUrl: string, settings: Settings, image: Uint8Array | null, shapes: Vec2[][]): string {
  const linkStart = pageUrl + LINK_PREFIX;
  const header = encodeHeader(settings, shapes, image ? 1 : 0);
  if (!image) return linkStart + toBase64Url(header);

  // 그림 자리와 크기는 그린 그림에 이미 들어 있으므로 받는 쪽은 처음 자리에 그대로 놓는다.
  // 머리 크기는 실 수와 실 모양 점 수에 따라 달라서 header.length 를 쓴다.
  const bytes = new Uint8Array(header.length + image.length);
  bytes.set(header);
  bytes.set(image, header.length);
  return linkStart + toBase64Url(bytes);
}

/**
 * 주소의 # 뒤를 읽는다. 공유 링크가 아니면 null 을 돌려준다.
 * 모르는 사람이 만든 링크도 열리므로, 잘렸거나 값이 맞지 않으면 오류를 던진다.
 */
export function readShareLink(hash: string): SharedPendant | null {
  const prefix = [LINK_PREFIX, LINK_PREFIX_V3, LINK_PREFIX_V2, LINK_PREFIX_V1].find((start) => hash.startsWith(start));
  if (!prefix) return null;
  const bytes = fromBase64Url(hash.slice(prefix.length));
  const { settings, shapes, imageKind, imageStart } =
    prefix === LINK_PREFIX || prefix === LINK_PREFIX_V3
      ? readHeader(bytes, prefix === LINK_PREFIX)
      : readSingleThreadHeader(bytes, prefix === LINK_PREFIX_V1);
  const image = bytes.subarray(imageStart);
  if (imageKind === 0 && image.length === 0) return { settings, image: null, shapes };
  if (imageKind === 1 && image.length > 0) {
    // 링크의 그림은 보낸 사람이 옮기고 키운 자리대로 원 안을 그린 것이다. 그 자리를 다시 적용하면 두 번 키워지므로 처음 자리에 놓는다.
    settings.image = { ...DEFAULT_SETTINGS.image };
    return { settings, image, shapes };
  }
  throw new Error("Unknown image data.");
}

/**
 * #v4·#v3 링크의 그림 파일 앞부분을 읽는다. 바이트 순서는 encodeHeader 를 따른다.
 * withTemplate 이 false 면 템플릿 번호가 없던 #v3 링크다.
 */
function readHeader(bytes: Uint8Array<ArrayBuffer>, withTemplate: boolean): LinkHeader {
  const view = new DataView(bytes.buffer);
  let offset = 0;
  /** 다음 size 바이트의 자리. 모자라면 링크가 잘린 것이다. */
  const take = (size: number): number => {
    if (offset + size > bytes.length) throw new Error("The link is cut off.");
    offset += size;
    return offset - size;
  };
  const readValue = ([min, max]: Range): number => min + (view.getUint16(take(2)) / 0xffff) * (max - min);
  const readPoint = (): Vec2 => ({ x: readValue(POINT_RANGE), y: readValue(POINT_RANGE) });

  const image = { x: readValue(IMAGE_OFFSET_RANGE), y: readValue(IMAGE_OFFSET_RANGE), scale: readValue(IMAGE_SCALE_RANGE) };
  const count = view.getUint8(take(1));
  if (count < 1 || count > MAX_THREADS) throw new Error("Unknown thread count.");
  const threads: ThreadShape[] = [];
  const shapes: Array<Vec2[] | null> = [];
  for (let i = 0; i < count; i++) {
    const start = readPoint();
    const end = readPoint();
    const length = readValue(LENGTH_RANGE);
    const thickness = readValue(THICKNESS_RANGE);
    const loose = LOOSE_ENDS[view.getUint8(take(1))];
    const pointCount = view.getUint8(take(1));
    if (loose === undefined) throw new Error("Unknown thread end.");
    // 실은 점이 3개보다 적은 모양을 쓰지 않는다.
    if (pointCount !== SHAPE_NONE && pointCount < 3) throw new Error("The thread shape is broken.");
    const shape = pointCount === SHAPE_NONE ? null : Array.from({ length: pointCount }, () => readPoint());
    const thread = { start, end, length, thickness, loose };
    // 고정점이 케이스 밖에 있거나 서로 겹치면 실을 놓을 수 없다. 풀린 끝은 받은 모양의 끝에 놓이므로 어디 있어도 된다.
    if (!endsFit(thread, loose !== null && shape !== null)) throw new Error("The thread ends are out of place.");
    threads.push(thread);
    shapes.push(shape);
  }
  // #v3 링크는 템플릿이 생기기 전 형식이라 기본 템플릿이다.
  const template = withTemplate ? view.getUint8(take(1)) : 0;
  if (!TEMPLATES[template]) throw new Error("Unknown template.");
  const imageKind = view.getUint8(take(1));
  return { settings: { template, threads, image }, shapes, imageKind, imageStart: offset };
}

/** 실이 하나뿐이던 #v1·#v2 링크의 그림 파일 앞부분을 읽는다. legacy 면 #v1 이다. */
function readSingleThreadHeader(bytes: Uint8Array<ArrayBuffer>, legacy: boolean): LinkHeader {
  if (bytes.length < HEADER_SIZE_V1) throw new Error("The link is cut off.");
  const view = new DataView(bytes.buffer);
  const values = RANGES_V2.map(([min, max], i) => min + (view.getUint16(i * 2) / 0xffff) * (max - min));
  const thread: ThreadShape = {
    start: { x: values[0], y: values[1] },
    end: { x: values[2], y: values[3] },
    length: values[4],
    thickness: values[5],
    loose: null,
  };
  // 고정점이 케이스 밖에 있거나 서로 겹치면 실을 놓을 수 없다.
  if (!endsFit(thread, false)) throw new Error("The thread ends are out of place.");

  // 예전 링크(#v1)에는 실 모양이 없고 그림 종류가 바로 온다. #v2 링크는 그 뒤에 점 수와 그림 종류가 따로 온다.
  const shapeCount = legacy ? SHAPE_NONE : view.getUint8(SHAPE_COUNT_OFFSET);
  const imageKind = legacy ? view.getUint8(VERSION_OFFSET) : view.getUint8(IMAGE_KIND_OFFSET);
  const version = view.getUint8(VERSION_OFFSET);
  if (!legacy && version !== SHAPE_VERSION && version !== SHAPE_VERSION_COARSE) throw new Error("Unknown link version.");
  const pointSize = version === SHAPE_VERSION ? 4 : 2;
  const shapeSize = shapeCount === SHAPE_NONE ? 0 : shapeCount * pointSize;
  // 예전 링크는 머리 크기가 다르므로 그 뒤에 점이 올 수 없다.
  const headerSize = legacy ? HEADER_SIZE_V1 : HEADER_SIZE;
  if (bytes.length < headerSize + shapeSize) throw new Error("The link is cut off.");
  const shape = shapeSize === 0 ? null : decodeShape(view, headerSize, shapeCount, version);
  return {
    // 템플릿이 생기기 전 링크라 기본 템플릿이다.
    settings: { template: 0, threads: [thread], image: { x: values[6], y: values[7], scale: values[8] } },
    shapes: [shape],
    imageKind,
    imageStart: headerSize + shapeSize,
  };
}

/** 링크로 받은 그림을 연다. 이 화면에서 만든 링크의 그림보다 훨씬 크면 열지 않는다. */
export async function openSharedImage(image: Uint8Array<ArrayBuffer>): Promise<ImageBitmap> {
  const bitmap = await createImageBitmap(new Blob([image]));
  if (Math.max(bitmap.width, bitmap.height) > MAX_SHARED_IMAGE_SIDE) {
    bitmap.close();
    throw new Error("The shared image is too large.");
  }
  return bitmap;
}

/**
 * 링크 버튼을 누르면 창을 띄우고 링크를 만든다. 링크는 복사하거나 휴대폰 공유 창으로 보낸다.
 * 링크를 만드는 데 시간이 걸려 버튼을 누른 순간이 지나므로, 복사와 공유는 창의 버튼을 다시 눌러서 한다.
 */
export function mountLinkShare(options: LinkShareOptions): void {
  const { dialog } = options;
  dialog.append(moreGamesLink(track, "share"));
  const linkText = dialog.querySelector<HTMLInputElement>("#link-text")!;
  const status = dialog.querySelector<HTMLElement>("#link-status")!;
  const copyButton = dialog.querySelector<HTMLButtonElement>("#link-copy")!;
  const shareButton = dialog.querySelector<HTMLButtonElement>("#link-share")!;
  // 창을 닫았다 다시 열면 늦게 끝난 이전 링크가 새 링크를 덮지 않게 요청마다 번호를 매긴다.
  let request = 0;

  options.button.addEventListener("click", async () => {
    track("share", { method: "link", content_type: "link" });
    const current = ++request;
    linkText.value = "";
    status.textContent = "Making link...";
    copyButton.disabled = true;
    shareButton.hidden = true;
    dialog.showModal();
    let link: string | null;
    try {
      link = await options.createLink();
    } catch {
      if (current === request) status.textContent = "Couldn't make the link. Try again.";
      return;
    }
    if (current !== request) return;
    if (!link) {
      status.textContent = "This image is too detailed to share as a link.";
      return;
    }
    linkText.value = link;
    status.textContent = link.length.toLocaleString("en-US") + " characters";
    copyButton.disabled = false;
    shareButton.hidden = !navigator.canShare?.({ url: link });
  });

  linkText.addEventListener("focus", () => linkText.select());
  linkText.addEventListener("click", () => linkText.select());

  copyButton.addEventListener("click", () => {
    navigator.clipboard.writeText(linkText.value).then(
      () => {
        track("share_complete", { method: "clipboard", content_type: "link" });
        status.textContent = "Copied";
      },
      () => {
        // 복사를 막은 브라우저에서는 링크를 골라 두어 직접 복사하게 한다.
        linkText.select();
        status.textContent = "Copy the selected link";
      },
    );
  });

  shareButton.addEventListener("click", () => {
    // 공유 창을 그냥 닫아도 거부된 것으로 끝나므로 따로 알리지 않는다.
    navigator.share({ url: linkText.value }).then(
      () => track("share_complete", { method: "web_share", content_type: "link" }),
      () => undefined,
    );
  });

  dialog.querySelector("#link-close")!.addEventListener("click", () => dialog.close());

  dialog.addEventListener("close", () => {
    request++;
  });
}

/**
 * 그림 자리와 실들, 템플릿 번호, 그림 종류를 #v4 링크 앞부분 바이트로 적는다. 값마다 정해 둔 범위 안에서 2바이트 정수 하나로 줄여 적는다.
 * 그림 가운데 x·y와 그림 크기, 실 수 1바이트, 실마다 [위·아래 끝 x·y, 길이, 굵기, 풀린 끝 1바이트, 모양 점 수 1바이트(255 는 모양 없음), 점마다 x·y],
 * 템플릿 번호 1바이트, 그림 종류 1바이트 순서다.
 */
function encodeHeader(settings: Settings, shapes: Vec2[][], imageKind: number): Uint8Array {
  const bytes: number[] = [];
  const writeValue = (value: number, [min, max]: Range): void => {
    const ratio = (Math.min(max, Math.max(min, value)) - min) / (max - min);
    const scaled = Math.round(ratio * 0xffff);
    bytes.push(scaled >> 8, scaled & 0xff);
  };
  const writePoint = (point: Vec2): void => {
    writeValue(point.x, POINT_RANGE);
    writeValue(point.y, POINT_RANGE);
  };

  const { x, y, scale } = settings.image;
  writeValue(x, IMAGE_OFFSET_RANGE);
  writeValue(y, IMAGE_OFFSET_RANGE);
  writeValue(scale, IMAGE_SCALE_RANGE);
  bytes.push(settings.threads.length);
  settings.threads.forEach((thread, i) => {
    const points = shapePoints(shapes[i] ?? []);
    writePoint(thread.start);
    writePoint(thread.end);
    writeValue(thread.length, LENGTH_RANGE);
    writeValue(thread.thickness, THICKNESS_RANGE);
    bytes.push(LOOSE_ENDS.indexOf(thread.loose), points.length === 0 ? SHAPE_NONE : points.length);
    points.forEach(writePoint);
  });
  bytes.push(settings.template, imageKind);
  return Uint8Array.from(bytes);
}

/**
 * 링크에 적을 실 모양 점. 보통은 실의 점을 모두 적는다.
 * 저장해 둔 값이 이상해 점이 상한보다 많으면 양 끝 고정점을 넣어 고른 간격으로 상한만큼 고른다.
 */
function shapePoints(shape: Vec2[]): Vec2[] {
  if (shape.length <= SHAPE_MAX) return shape;
  return Array.from({ length: SHAPE_MAX }, (_, i) => shape[Math.round((i * (shape.length - 1)) / (SHAPE_MAX - 1))]);
}

/** 링크에 담은 실 모양 점을 읽는다. 형식 3은 좌표가 2바이트, 형식 2는 1바이트다. */
function decodeShape(view: DataView, offset: number, count: number, version: number): Vec2[] {
  if (count < 2 || count > SHAPE_MAX) throw new Error("The thread shape is broken.");
  const points: Vec2[] = [];
  for (let i = 0; i < count; i++) {
    points.push(
      version === SHAPE_VERSION
        ? {
            x: (view.getUint16(offset + i * 4) / 0xffff) * 2 - 1,
            y: (view.getUint16(offset + i * 4 + 2) / 0xffff) * 2 - 1,
          }
        : {
            x: (view.getUint8(offset + i * 2) - SHAPE_CENTER) * SHAPE_STEP,
            y: (view.getUint8(offset + i * 2 + 1) - SHAPE_CENTER) * SHAPE_STEP,
          },
    );
  }
  return points;
}

/** 링크에 그대로 쓸 수 있는 base64url 로 바꾼다. 끝의 = 는 뺀다. */
function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** base64url 을 바이트로 되돌린다. 올바르지 않은 글자가 있으면 atob 가 오류를 던진다. */
function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
