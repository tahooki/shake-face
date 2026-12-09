import { MAX_IMAGE_SCALE, MIN_IMAGE_SCALE, type Settings } from "./config";
import { MIN_END_GAP } from "./thread";

/** 공유 링크 # 뒤의 시작. 데이터 형식을 바꾸면 번호를 올린다. */
const LINK_PREFIX = "#v1.";
/** 링크 전체 길이 상한. 메신저가 긴 링크를 자르지 않을 만한 길이로 잡은 잠정 값이다. */
const MAX_LINK_LENGTH = 8000;
/**
 * 링크에 넣는 그림의 한 변(px)과 압축 품질. 링크가 길면 품질부터 낮추고, 그래도 길면 크기를 줄인다.
 * 선 그림은 384px 에 들어가고, 색과 무늬가 많은 그림은 192px 안팎까지 줄어든다.
 */
const IMAGE_SIZES = [384, 320, 256, 224, 192, 160, 128];
const IMAGE_QUALITIES = [0.6, 0.45, 0.3];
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

type LinkShareOptions = {
  button: HTMLButtonElement;
  dialog: HTMLDialogElement;
  /** 지금 펜던트의 공유 링크를 만든다. 그림이 너무 복잡해 링크에 담지 못하면 null 이다. */
  createLink: () => Promise<string | null>;
};

/**
 * 지금 펜던트를 링크로 만든다. drawImage 가 null 이면 기본 그림이라 설정만 담는다.
 * 그림은 drawImage 로 원 안에 보이는 부분을 받아, 링크가 MAX_LINK_LENGTH 안에 들어올 때까지 줄인다.
 * 가장 작게 줄여도 넘으면 null 을 돌려준다.
 */
export async function createShareLink(
  pageUrl: string,
  settings: Settings,
  drawImage: ((context: CanvasRenderingContext2D, size: number) => void) | null,
): Promise<string | null> {
  const linkStart = pageUrl + LINK_PREFIX;
  if (!drawImage) return linkStart + toBase64Url(encodeHeader(settings, 0));

  // 그림 자리와 크기는 그린 그림에 이미 들어 있으므로 받는 쪽은 처음 자리에 그대로 놓는다.
  const header = encodeHeader({ thread: settings.thread, image: { x: 0, y: 0, scale: 1 } }, 1);
  let type = "image/webp";
  for (const size of IMAGE_SIZES) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    drawImage(canvas.getContext("2d")!, size);
    for (const quality of IMAGE_QUALITIES) {
      let blob = await toBlob(canvas, type, quality);
      // Safari 는 WebP 를 만들지 못하고 PNG 를 돌려주므로 JPEG 로 바꾼다.
      if (blob.type !== type) {
        type = "image/jpeg";
        blob = await toBlob(canvas, type, quality);
      }
      const bytes = new Uint8Array(HEADER_SIZE + blob.size);
      bytes.set(header);
      bytes.set(new Uint8Array(await blob.arrayBuffer()), HEADER_SIZE);
      const link = linkStart + toBase64Url(bytes);
      if (link.length <= MAX_LINK_LENGTH) return link;
    }
  }
  return null;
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
    const link = await options.createLink().catch(() => null);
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

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the image."))), type, quality);
  });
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
