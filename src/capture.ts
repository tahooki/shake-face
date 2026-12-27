import { GIFEncoder, applyPalette, quantize, type Palette } from "gifenc";
import type { BufferTarget, CanvasSource, Output } from "mediabunny";
import { track } from "./analytics";
import { moreGamesLink } from "./more-games";

/** 녹화 길이(초). 영상과 GIF 가 같다. */
const RECORD_SECONDS = 5;
/** GIF 장 사이 간격(ms). GIF 는 시간을 1/100초 단위로 적어서 딱 나누어지는 50ms(초당 20장)를 쓴다. */
const FRAME_DELAY_MS = 50;
const FRAME_COUNT = (RECORD_SECONDS * 1000) / FRAME_DELAY_MS;
/** GIF 한 변의 길이(px) */
const GIF_SIZE = 400;
/** 정지 이미지 한 변의 길이(px). SNS 정사각형 게시물 크기에 맞춘다. */
const PHOTO_SIZE = 1080;
/** 영상 한 변의 길이(px). 정지 이미지처럼 SNS 정사각형 게시물 크기에 맞춘다. */
const VIDEO_SIZE = 1080;
/** 영상의 초당 장 수 */
const VIDEO_FPS = 30;
const VIDEO_FRAME_COUNT = RECORD_SECONDS * VIDEO_FPS;
/** 이만큼 압축할 때마다 브라우저에 차례를 넘겨, 압축하는 동안에도 펜던트가 멈추지 않게 한다. */
const FRAMES_PER_CHUNK = 10;
/** 편집 패널에서 고른 녹화 형식을 저장하는 자리 */
const FORMAT_STORAGE_KEY = "shake-face.record-format";

/** preparing 은 영상 라이브러리를 불러오고 인코더를 고르는 동안이다. */
type RecordState = "idle" | "preparing" | "armed" | "recording" | "encoding";
type RecordFormat = "mp4" | "gif";

/** 녹화 버튼 설명 */
const RECORD_LABELS: Record<RecordFormat, string> = { mp4: "Record video", gif: "Record GIF" };

/** 만드는 중인 MP4 영상 */
type VideoRecording = {
  output: Output;
  source: CanvasSource;
  target: BufferTarget;
  /** 지금까지 넣은 장 수. 놓친 장을 채운 것까지 센다. */
  frames: number;
  /** 장을 넣다가 난 오류. 다 담은 뒤에 알린다. */
  error: unknown;
};

type CaptureOptions = {
  /** 지금 펜던트를 size px 정사각형 캔버스에 그린다. */
  drawFrame: (context: CanvasRenderingContext2D, size: number) => void;
  /** 녹화 안내와 진행 상황을 보여 줄 문구 */
  hint: HTMLElement;
  /** 녹화 버튼. 형식은 편집 패널에서 고른다. */
  recordButton: HTMLButtonElement;
  /** 편집 패널의 녹화 형식 선택(MP4, GIF) */
  formatInputs: HTMLInputElement[];
  photoButton: HTMLButtonElement;
  dialog: HTMLDialogElement;
  /** 녹화를 준비하거나 기다리거나 녹화·압축하는 동안 true 로 부른다. */
  onActiveChange: (active: boolean) => void;
};

export type Capture = {
  /** 펜던트를 잡을 때 부른다. 녹화를 기다리던 중이면 이때부터 녹화한다. */
  onGrab(now: number): void;
  /** 화면을 그린 뒤 부른다. 녹화 중이면 지금 펜던트를 담는다. */
  onFrame(now: number): void;
  /** 영상 라이브러리를 미리 받아 둔다. 영상을 만들 수 없는 브라우저에서는 받지 않는다. */
  preloadVideo(): void;
};

/**
 * 사진 버튼을 누르면 지금 펜던트를 PNG 로 만든다.
 * 녹화 버튼을 누른 뒤 펜던트를 잡으면 그때부터 5초 동안 펜던트를 담아, 편집 패널에서 고른 형식(처음에는 MP4)으로 만든다.
 * 다 만들면 미리보기와 저장·공유 버튼이 있는 창을 띄운다.
 */
export function mountCapture(options: CaptureOptions): Capture {
  const { hint, recordButton, formatInputs, dialog } = options;
  dialog.append(moreGamesLink(track, "capture"));
  const preview = dialog.querySelector<HTMLImageElement>("#capture-preview")!;
  const previewVideo = dialog.querySelector<HTMLVideoElement>("#capture-video")!;
  const saveLink = dialog.querySelector<HTMLAnchorElement>("#capture-save")!;
  const shareButton = dialog.querySelector<HTMLButtonElement>("#capture-share")!;
  const closeButton = dialog.querySelector<HTMLButtonElement>("#capture-close")!;

  const frameCanvas = document.createElement("canvas");
  frameCanvas.width = GIF_SIZE;
  frameCanvas.height = GIF_SIZE;
  const frameContext = frameCanvas.getContext("2d", { willReadFrequently: true })!;
  const videoCanvas = document.createElement("canvas");
  videoCanvas.width = VIDEO_SIZE;
  videoCanvas.height = VIDEO_SIZE;
  const videoContext = videoCanvas.getContext("2d")!;

  const idleHint = hint.textContent ?? "";
  let state: RecordState = "idle";
  let format: RecordFormat = "mp4";
  let video: VideoRecording | null = null;
  let startTime = 0;
  let palette: Palette = [];
  let frames: Uint8Array[] = [];
  let resultFile: File | null = null;
  let resultUrl = "";

  /** 펜던트만 그리므로 페이지 배경과 같은 그러데이션을 먼저 깔고 펜던트를 그린다. */
  function drawPicture(context: CanvasRenderingContext2D, size: number): void {
    const background = context.createRadialGradient(size * 0.5, size * 0.4, 0, size * 0.5, size * 0.4, size * 0.75);
    background.addColorStop(0, "#faf9f6");
    background.addColorStop(1, "#e6e2da");
    context.fillStyle = background;
    context.fillRect(0, 0, size, size);
    options.drawFrame(context, size);
  }

  /** 녹화 형식을 바꾸고 녹화 버튼 설명과 편집 패널의 선택을 맞춘다. */
  function setFormat(next: RecordFormat): void {
    format = next;
    recordButton.setAttribute("aria-label", RECORD_LABELS[next]);
    recordButton.title = RECORD_LABELS[next];
    for (const input of formatInputs) input.checked = input.value === next;
  }

  /** 이 브라우저에서 영상을 만들 수 없으면 MP4 를 고르지 못하게 하고 GIF 로 녹화한다. */
  function disableVideo(): void {
    for (const input of formatInputs) input.disabled = input.value === "mp4";
    setFormat("gif");
  }

  function setState(next: RecordState): void {
    state = next;
    const cancelable = next === "armed" || next === "recording";
    const label = cancelable ? "Cancel" : RECORD_LABELS[format];
    recordButton.classList.toggle("cancel", cancelable);
    recordButton.setAttribute("aria-label", label);
    recordButton.title = label;
    recordButton.disabled = next === "preparing" || next === "encoding";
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
    showResult(new File([encoder.bytes()], "shake-face.gif", { type: "image/gif" }));
    setState("idle");
  }

  /**
   * 영상 라이브러리(mediabunny)에서 쓰는 것만 불러온다. 이름을 골라 불러와야 빌드가 쓰지 않는 부분을 뺀다.
   * 통째로 불러오면 라이브러리가 약 205KB 에서 약 770KB 로 커진다.
   */
  async function loadVideoLibrary() {
    const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, getFirstEncodableVideoCodec } =
      await import("mediabunny");
    return { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, getFirstEncodableVideoCodec };
  }

  /**
   * 이 브라우저가 1080px 영상을 만들 수 있는 코덱을 고른다. 셋 다 못 만들면 null 이다.
   * 다른 기기에서도 잘 열리는 H.264 를 먼저 고르고, 만들 수 없으면 VP9, AV1 순으로 고른다.
   * 처음 고를 때 약 0.1초 걸리고, 라이브러리가 결과를 기억해 두 번째부터는 바로 끝난다.
   */
  async function chooseVideoCodec() {
    const { QUALITY_HIGH, getFirstEncodableVideoCodec } = await loadVideoLibrary();
    return getFirstEncodableVideoCodec(["avc", "vp9", "av1"], {
      width: VIDEO_SIZE,
      height: VIDEO_SIZE,
      quality: QUALITY_HIGH,
      frameRate: VIDEO_FPS,
    });
  }

  /** MP4 를 만들 준비를 한다. 라이브러리와 코덱은 대개 preloadVideo 로 미리 받고 골라 두었다. 코덱이 없으면 null 이다. */
  async function prepareVideo(): Promise<VideoRecording | null> {
    const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH } = await loadVideoLibrary();
    const codec = await chooseVideoCodec();
    if (!codec) return null;
    const target = new BufferTarget();
    // 영상 정보를 파일 앞에 두어 내려받는 중에도 바로 재생된다.
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
    const source = new CanvasSource(videoCanvas, { codec, quality: QUALITY_HIGH });
    output.addVideoTrack(source, { frameRate: VIDEO_FPS });
    await output.start();
    return { output, source, target, frames: 0, error: null };
  }

  /** 펜던트를 잡으면 녹화를 시작하도록 기다린다. */
  function waitForGrab(): void {
    setState("armed");
    showMessage("Grab to record " + RECORD_SECONDS + "s");
  }

  async function armVideo(): Promise<void> {
    setState("preparing");
    showMessage("Getting video ready");
    const prepared = await prepareVideo().catch(() => null);
    if (!prepared) {
      // 인코더는 있어도 이 크기의 영상을 만들지 못하는 브라우저다. 다음 녹화부터 GIF 로 만든다.
      disableVideo();
      setState("idle");
      showMessage("This browser can't make videos");
      return;
    }
    video = prepared;
    waitForGrab();
  }

  /** 지금 펜던트를 영상 크기로 그려 영상에 넣는다. 화면이 늦게 그려져 놓친 장은 같은 화면으로 채워 영상이 실제 시간과 같은 빠르기로 돈다. */
  function addVideoFrames(recording: VideoRecording, elapsed: number): void {
    const due = Math.min(VIDEO_FRAME_COUNT, Math.floor((elapsed * VIDEO_FPS) / 1000) + 1);
    if (recording.frames >= due) return;
    drawPicture(videoContext, VIDEO_SIZE);
    for (; recording.frames < due; recording.frames++) {
      // 넣는 순간 캔버스를 담고, 압축은 라이브러리가 차례대로 한다. 기다리지 않아야 펜던트가 멈추지 않는다.
      recording.source.add(recording.frames / VIDEO_FPS, 1 / VIDEO_FPS).catch((error: unknown) => {
        recording.error ??= error;
      });
    }
  }

  async function finishVideo(recording: VideoRecording): Promise<void> {
    setState("encoding");
    showMessage("Making video");
    video = null;
    try {
      await recording.output.finalize();
      if (recording.error || !recording.target.buffer) throw recording.error;
      showResult(new File([recording.target.buffer], "shake-face.mp4", { type: "video/mp4" }));
      setState("idle");
    } catch {
      setState("idle");
      showMessage("Couldn't make the video");
    }
  }

  function cancelRecording(): void {
    frames = [];
    void video?.output.cancel();
    video = null;
    setState("idle");
  }

  /** 지금 펜던트를 PNG 로 만든다. */
  function savePhoto(): void {
    const photoCanvas = document.createElement("canvas");
    photoCanvas.width = PHOTO_SIZE;
    photoCanvas.height = PHOTO_SIZE;
    drawPicture(photoCanvas.getContext("2d")!, PHOTO_SIZE);
    photoCanvas.toBlob((blob) => {
      if (blob) showResult(new File([blob], "shake-face.png", { type: "image/png" }));
    }, "image/png");
  }

  function showResult(file: File): void {
    const url = URL.createObjectURL(file);
    const isVideo = file.type.startsWith("video/");
    track("capture", { format: captureFormat(file) });
    resultFile = file;
    resultUrl = url;
    preview.hidden = isVideo;
    previewVideo.hidden = !isVideo;
    if (isVideo) previewVideo.src = url;
    else preview.src = url;
    saveLink.href = url;
    saveLink.download = file.name;
    // 휴대폰에서는 공유 창의 "이미지 저장"이나 "동영상 저장"으로 사진 앱에 그대로 저장할 수 있다.
    shareButton.hidden = !navigator.canShare?.({ files: [file] });
    dialog.showModal();
  }

  options.photoButton.addEventListener("click", savePhoto);

  recordButton.addEventListener("click", () => {
    if (state !== "idle") cancelRecording();
    else if (format === "mp4") void armVideo();
    else waitForGrab();
  });

  // 영상은 브라우저의 동영상 인코더(WebCodecs)로 만든다. 인코더가 없는 브라우저에서는 GIF 만 고를 수 있다.
  if (!("VideoEncoder" in window)) disableVideo();
  else setFormat(readSavedFormat() === "gif" ? "gif" : "mp4");
  for (const input of formatInputs) {
    input.addEventListener("change", () => {
      setFormat(input.value === "gif" ? "gif" : "mp4");
      try {
        localStorage.setItem(FORMAT_STORAGE_KEY, format);
      } catch {
        // 사생활 보호 모드처럼 저장소를 쓸 수 없으면 이번 방문에만 고른 형식을 쓴다.
      }
    });
  }

  shareButton.addEventListener("click", () => {
    // 공유 창을 그냥 닫아도 거부된 것으로 끝나므로 따로 알리지 않는다.
    if (!resultFile) return;
    const shared = { method: "web_share", content_type: captureFormat(resultFile) };
    track("share", shared);
    navigator.share({ files: [resultFile] }).then(() => track("share_complete", shared), () => undefined);
  });

  saveLink.addEventListener("click", () => {
    if (resultFile) track("capture_save", { format: captureFormat(resultFile) });
  });

  closeButton.addEventListener("click", () => dialog.close());

  dialog.addEventListener("close", () => {
    URL.revokeObjectURL(resultUrl);
    preview.removeAttribute("src");
    previewVideo.removeAttribute("src");
    // src 를 지운 뒤 load 를 불러야 재생하던 영상을 놓는다.
    previewVideo.load();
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
      if (video) {
        addVideoFrames(video, elapsed);
        if (video.frames === VIDEO_FRAME_COUNT) {
          void finishVideo(video);
          return;
        }
        showMessage("REC " + Math.ceil(RECORD_SECONDS - elapsed / 1000) + "s");
        return;
      }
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

    preloadVideo() {
      // 받지 못해도 녹화 버튼을 누를 때 다시 불러오고, 그때 실패를 알린다.
      if ("VideoEncoder" in window) chooseVideoCodec().catch(() => {});
    },
  };
}

/** 편집 패널에서 마지막으로 고른 녹화 형식. 저장소를 쓸 수 없으면 null 이다. */
function readSavedFormat(): string | null {
  try {
    return localStorage.getItem(FORMAT_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** 결과 파일의 형식 이름(png, gif, mp4) */
function captureFormat(file: File): string {
  return file.type.split("/")[1] ?? file.type;
}
