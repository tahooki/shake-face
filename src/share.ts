import { MAX_IMAGE_SCALE, MIN_IMAGE_SCALE, type Settings } from "./config";
import type { EncodeRequest, EncodeResult } from "./shareEncoder";
import { MIN_END_GAP } from "./thread";

/** 공유 링크 # 뒤의 시작. 데이터 형식을 바꾸면 번호를 올린다. */
const LINK_PREFIX = "#v1.";
/**
 * 링크에 담는 그림의 한 변(px). 휴대폰과 데스크톱 화면 모두 펜던트 원이 약 1000 기기 픽셀로 그려져서,
 * 받는 쪽에서 원본처럼 또렷하게 보이는 크기로 잡았다.
 */
const SHARE_IMAGE_SIZE = 1024;
/**
 * 링크에 담는 그림 파일의 최대 크기(바이트). 이 크기면 tahooki.com 링크가 약 93만 자다.
 * Chrome·Safari는 약 210만 자, Firefox는 1,048,576자까지 링크를 열어서, 세 브라우저 모두 열 수 있게 잡았다.
 * 가장 낮은 품질로 줄여도 넘으면 링크를 만들지 않는다.
 */
export const MAX_SHARE_IMAGE_BYTES = 700_000;
/** 받은 그림이 이보다 크면 이 화면에서 만든 링크가 아니므로 열지 않는다. */
const MAX_SHARED_IMAGE_SIDE = 1024;

/**
 * 설정값을 적는 순서와 범위. 값마다 범위 안에서 2바이트 정수 하나로 줄여 적는다.
 * 위 고정점 x·y, 아래 고정점 x·y, 실 길이, 실 굵기, 그림 가운데 x·y, 그림 크기 순서다.
 */
const RANGES: Array<[min: number, max: number]> = [
  [-1, 1],
  [-1, 1],
  [-1, 1],
  [-1, 1],
  [0, 4],
  [0.01, 0.04],
  [-MAX_IMAGE_SCALE, MAX_IMAGE_SCALE],
  [-MAX_IMAGE_SCALE, MAX_IMAGE_SCALE],
  [MIN_IMAGE_SCALE, MAX_IMAGE_SCALE],
];
/** 설정값 뒤에 그림 종류 1바이트가 온다. 0이면 기본 그림이고, 1이면 그 뒤가 모두 그림 파일이다. */
const HEADER_SIZE = RANGES.length * 2 + 1;

export type SharedPendant = {
  settings: Settings;
  /** 링크에 담긴 그림 파일. null 이면 기본 그림이다. */
  image: Blob | null;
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

/** 링크용 그림을 줄이는 워커. 처음 줄일 때 만들어 AVIF 압축 프로그램(약 3.5MB)을 그때 받는다. */
let encoder: Worker | null = null;
/** 줄이는 중인 요청을 그만두게 한다. 줄이는 중이 아니면 null 이다. */
let cancelEncoding: (() => void) | null = null;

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
  encoder ??= new Worker(new URL("./shareEncoder.ts", import.meta.url), { type: "module" });
  const worker = encoder;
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

/** 지금 펜던트를 링크로 만든다. image 가 null 이면 기본 그림이라 설정만 담는다. */
export function createShareLink(pageUrl: string, settings: Settings, image: Uint8Array | null): string {
  const linkStart = pageUrl + LINK_PREFIX;
  if (!image) return linkStart + toBase64Url(encodeHeader(settings, 0));

  // 그림 자리와 크기는 그린 그림에 이미 들어 있으므로 받는 쪽은 처음 자리에 그대로 놓는다.
  const header = encodeHeader({ thread: settings.thread, image: { x: 0, y: 0, scale: 1 } }, 1);
  const bytes = new Uint8Array(HEADER_SIZE + image.length);
  bytes.set(header);
  bytes.set(image, HEADER_SIZE);
  return linkStart + toBase64Url(bytes);
}

/**
 * 주소의 # 뒤를 읽는다. 공유 링크가 아니면 null 을 돌려준다.
 * 모르는 사람이 만든 링크도 열리므로, 잘렸거나 값이 맞지 않으면 오류를 던진다.
 */
export function readShareLink(hash: string): SharedPendant | null {
  if (!hash.startsWith(LINK_PREFIX)) return null;
  const bytes = fromBase64Url(hash.slice(LINK_PREFIX.length));
  if (bytes.length < HEADER_SIZE) throw new Error("The link is cut off.");

  const view = new DataView(bytes.buffer);
  const values = RANGES.map(([min, max], i) => min + (view.getUint16(i * 2) / 0xffff) * (max - min));
  const settings: Settings = {
    thread: {
      start: { x: values[0], y: values[1] },
      end: { x: values[2], y: values[3] },
      length: values[4],
      thickness: values[5],
    },
    image: { x: values[6], y: values[7], scale: values[8] },
  };
  const { start, end } = settings.thread;
  const insideCase = Math.hypot(start.x, start.y) < 1 && Math.hypot(end.x, end.y) < 1;
  // 고정점이 케이스 밖에 있거나 서로 겹치면 실을 놓을 수 없다.
  if (!insideCase || Math.hypot(end.x - start.x, end.y - start.y) < MIN_END_GAP) {
    throw new Error("The thread ends are out of place.");
  }

  const imageKind = view.getUint8(HEADER_SIZE - 1);
  if (imageKind === 0 && bytes.length === HEADER_SIZE) return { settings, image: null };
  if (imageKind === 1 && bytes.length > HEADER_SIZE) return { settings, image: new Blob([bytes.subarray(HEADER_SIZE)]) };
  throw new Error("Unknown image data.");
}

/** 링크로 받은 그림을 연다. 이 화면에서 만든 링크의 그림보다 훨씬 크면 열지 않는다. */
export async function openSharedImage(image: Blob): Promise<ImageBitmap> {
  const bitmap = await createImageBitmap(image);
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
  const linkText = dialog.querySelector<HTMLInputElement>("#link-text")!;
  const status = dialog.querySelector<HTMLElement>("#link-status")!;
  const copyButton = dialog.querySelector<HTMLButtonElement>("#link-copy")!;
  const shareButton = dialog.querySelector<HTMLButtonElement>("#link-share")!;
  // 창을 닫았다 다시 열면 늦게 끝난 이전 링크가 새 링크를 덮지 않게 요청마다 번호를 매긴다.
  let request = 0;

  options.button.addEventListener("click", async () => {
    const current = ++request;
    linkText.value = "";
    linkText.hidden = true;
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
    linkText.hidden = false;
    status.textContent = link.length.toLocaleString("en-US") + " characters";
    copyButton.disabled = false;
    shareButton.hidden = !navigator.canShare?.({ url: link });
  });

  copyButton.addEventListener("click", () => {
    navigator.clipboard.writeText(linkText.value).then(
      () => {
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
    navigator.share({ url: linkText.value }).catch(() => undefined);
  });

  dialog.querySelector("#link-close")!.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    request++;
  });
}

/** 설정값과 그림 종류를 링크 앞부분 바이트로 적는다. */
function encodeHeader(settings: Settings, imageKind: number): Uint8Array {
  const { start, end, length, thickness } = settings.thread;
  const { x, y, scale } = settings.image;
  const values = [start.x, start.y, end.x, end.y, length, thickness, x, y, scale];
  const bytes = new Uint8Array(HEADER_SIZE);
  const view = new DataView(bytes.buffer);
  values.forEach((value, i) => {
    const [min, max] = RANGES[i];
    const ratio = (Math.min(max, Math.max(min, value)) - min) / (max - min);
    view.setUint16(i * 2, Math.round(ratio * 0xffff));
  });
  view.setUint8(HEADER_SIZE - 1, imageKind);
  return bytes;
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
