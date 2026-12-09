import { GIFEncoder, applyPalette, quantize, type Palette } from "gifenc";

/** GIF 녹화 길이(초) */
const RECORD_SECONDS = 5;
/** GIF 장 사이 간격(ms). GIF 는 시간을 1/100초 단위로 적어서 딱 나누어지는 50ms(초당 20장)를 쓴다. */
const FRAME_DELAY_MS = 50;
const FRAME_COUNT = (RECORD_SECONDS * 1000) / FRAME_DELAY_MS;
/** GIF 한 변의 길이(px) */
const GIF_SIZE = 400;
/** 정지 이미지 한 변의 길이(px). SNS 정사각형 게시물 크기에 맞춘다. */
const PHOTO_SIZE = 1080;
/** 이만큼 압축할 때마다 브라우저에 차례를 넘겨, 압축하는 동안에도 펜던트가 멈추지 않게 한다. */
const FRAMES_PER_CHUNK = 10;

type GifState = "idle" | "armed" | "recording" | "encoding";

type CaptureOptions = {
  /** 지금 펜던트를 size px 정사각형 캔버스에 그린다. */
  drawFrame: (context: CanvasRenderingContext2D, size: number) => void;
  /** GIF 녹화 안내와 진행 상황을 보여 줄 문구 */
  hint: HTMLElement;
  gifButton: HTMLButtonElement;
  photoButton: HTMLButtonElement;
  dialog: HTMLDialogElement;
  /** GIF 녹화를 기다리거나 녹화·압축하는 동안 true 로 부른다. */
  onActiveChange: (active: boolean) => void;
};

export type Capture = {
  /** 펜던트를 잡을 때 부른다. GIF 녹화를 기다리던 중이면 이때부터 녹화한다. */
  onGrab(now: number): void;
  /** 화면을 그린 뒤 부른다. 녹화 중이면 지금 펜던트를 담는다. */
  onFrame(now: number): void;
};

/**
 * 사진 버튼을 누르면 지금 펜던트를 PNG 로 만든다.
 * GIF 버튼을 누른 뒤 펜던트를 잡으면 그때부터 5초 동안 펜던트를 담아 GIF 로 만든다.
 * 다 만들면 미리보기와 저장·공유 버튼이 있는 창을 띄운다.
 */
export function mountCapture(options: CaptureOptions): Capture {
  const { hint, gifButton, dialog } = options;
  const preview = dialog.querySelector<HTMLImageElement>("#capture-preview")!;
  const saveLink = dialog.querySelector<HTMLAnchorElement>("#capture-save")!;
  const shareButton = dialog.querySelector<HTMLButtonElement>("#capture-share")!;
  const closeButton = dialog.querySelector<HTMLButtonElement>("#capture-close")!;

  const frameCanvas = document.createElement("canvas");
  frameCanvas.width = GIF_SIZE;
  frameCanvas.height = GIF_SIZE;
  const frameContext = frameCanvas.getContext("2d", { willReadFrequently: true })!;

  const idleHint = hint.textContent ?? "";
  let state: GifState = "idle";
  let startTime = 0;
  let palette: Palette = [];
  let frames: Uint8Array[] = [];
  let resultFile: File | null = null;

  /** 펜던트만 그리므로 페이지 배경과 같은 그러데이션을 먼저 깔고 펜던트를 그린다. */
  function drawPicture(context: CanvasRenderingContext2D, size: number): void {
    const background = context.createRadialGradient(size * 0.5, size * 0.4, 0, size * 0.5, size * 0.4, size * 0.75);
    background.addColorStop(0, "#faf9f6");
    background.addColorStop(1, "#e6e2da");
    context.fillStyle = background;
    context.fillRect(0, 0, size, size);
    options.drawFrame(context, size);
  }

  function setState(next: GifState): void {
    state = next;
    const cancelable = next === "armed" || next === "recording";
    const label = cancelable ? "Cancel" : "Record GIF";
    gifButton.classList.toggle("cancel", cancelable);
    gifButton.setAttribute("aria-label", label);
    gifButton.title = label;
    gifButton.disabled = next === "encoding";
    if (next === "idle") {
      hint.textContent = idleHint;
      hint.classList.add("hidden");
    }
    options.onActiveChange(next !== "idle");
  }

  function showMessage(message: string): void {
    if (hint.textContent !== message) hint.textContent = message;
    hint.classList.remove("hidden");
  }

  /** 지금 펜던트를 GIF 크기로 그려 팔레트 번호 배열로 바꾼다. */
  function captureFrame(): Uint8Array {
    drawPicture(frameContext, GIF_SIZE);
    const { data } = frameContext.getImageData(0, 0, GIF_SIZE, GIF_SIZE);
    // 첫 장에 펜던트, 그림, 실, 그림자의 색이 모두 들어 있으므로 첫 장으로 만든 팔레트를 모든 장에 쓴다.
    // 장마다 팔레트를 새로 만들면 같은 자리의 색이 장마다 달라져 깜빡인다.
    if (palette.length === 0) palette = quantize(data, 256);
    return applyPalette(data, palette);
  }

  async function encode(): Promise<void> {
    setState("encoding");
    const encoder = GIFEncoder();
    for (let i = 0; i < frames.length; i++) {
      // 첫 장의 팔레트가 GIF 전체의 팔레트가 된다.
      encoder.writeFrame(frames[i], GIF_SIZE, GIF_SIZE, {
        palette: i === 0 ? palette : undefined,
        delay: FRAME_DELAY_MS,
      });
      if ((i + 1) % FRAMES_PER_CHUNK === 0) {
        showMessage("Making GIF " + Math.round(((i + 1) / frames.length) * 100) + "%");
        await new Promise((resolve) => setTimeout(resolve));
      }
    }
    encoder.finish();
    frames = [];
    showResult(new File([encoder.bytes()], "wobble-face.gif", { type: "image/gif" }));
    setState("idle");
  }

  /** 지금 펜던트를 PNG 로 만든다. */
  function savePhoto(): void {
    const photoCanvas = document.createElement("canvas");
    photoCanvas.width = PHOTO_SIZE;
    photoCanvas.height = PHOTO_SIZE;
    drawPicture(photoCanvas.getContext("2d")!, PHOTO_SIZE);
    photoCanvas.toBlob((blob) => {
      if (blob) showResult(new File([blob], "wobble-face.png", { type: "image/png" }));
    }, "image/png");
  }

  function showResult(file: File): void {
    const url = URL.createObjectURL(file);
    resultFile = file;
    preview.src = url;
    saveLink.href = url;
    saveLink.download = file.name;
    // 휴대폰에서는 공유 창의 "이미지 저장"으로 사진 앱에 그대로 저장할 수 있다.
    shareButton.hidden = !navigator.canShare?.({ files: [file] });
    dialog.showModal();
  }

  options.photoButton.addEventListener("click", savePhoto);

  gifButton.addEventListener("click", () => {
    if (state === "idle") {
      setState("armed");
      showMessage("Grab to record " + RECORD_SECONDS + "s");
    } else {
      frames = [];
      setState("idle");
    }
  });

  shareButton.addEventListener("click", () => {
    // 공유 창을 그냥 닫아도 거부된 것으로 끝나므로 따로 알리지 않는다.
    if (resultFile) navigator.share({ files: [resultFile] }).catch(() => undefined);
  });

  closeButton.addEventListener("click", () => dialog.close());

  dialog.addEventListener("close", () => {
    URL.revokeObjectURL(preview.src);
    preview.removeAttribute("src");
    saveLink.removeAttribute("href");
    resultFile = null;
  });

  return {
    onGrab(now) {
      if (state !== "armed") return;
      startTime = now;
      palette = [];
      frames = [];
      setState("recording");
      showMessage("REC " + RECORD_SECONDS + "s");
    },

    onFrame(now) {
      if (state !== "recording") return;
      const elapsed = now - startTime;
      // 화면이 늦게 그려져 담을 때를 놓친 장은 같은 화면으로 채워, GIF 가 실제 시간과 같은 빠르기로 돌게 한다.
      const due = Math.min(FRAME_COUNT, Math.floor(elapsed / FRAME_DELAY_MS) + 1);
      if (frames.length < due) {
        const frame = captureFrame();
        while (frames.length < due) frames.push(frame);
      }
      if (frames.length === FRAME_COUNT) {
        void encode();
        return;
      }
      showMessage("REC " + Math.ceil(RECORD_SECONDS - elapsed / 1000) + "s");
    },
  };
}
