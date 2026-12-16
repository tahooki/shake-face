import "./styles.css";
import { startRun, track } from "./analytics";
import {
  DEFAULT_SETTINGS,
  MAX_IMAGE_SCALE,
  MIN_IMAGE_SCALE,
  TEMPLATES,
  loadSettings,
  saveSettings,
  type PendantTemplate,
  type ThreadEnd,
  type Vec2,
} from "./config";
import { mountEditor } from "./editor";
import { mountCapture } from "./capture";
import { mountHelp } from "./help";
import { clearCustomImage, loadBaseImage, loadCustomImage, prepareImage, saveCustomImage } from "./imageStore";
import { Pendant } from "./pendant";
import { traceRedLines, type RedLines } from "./redLine";
import { Renderer, type HandlePick } from "./render";
import {
  MAX_SHARE_IMAGE_BYTES,
  compressShareImage,
  createShareLink,
  mountLinkShare,
  openSharedImage,
  readShareLink,
  SHARE_IMAGE_SIZE,
  startShareEncoder,
  type ShareImage,
  type SharedPendant,
} from "./share";
import { mountTemplateBar } from "./templateBar";
import { STATIC_FRICTION, Thread, placeNewThread } from "./thread";

/** 물리 계산 간격. 실이 자기 자신을 뚫고 지나가지 않도록 화면 주사율보다 촘촘하게 계산한다. */
const STEP = 1 / 480;
/** 탭이 잠시 멈췄다 돌아와도 한꺼번에 계산할 최대 시간 */
const MAX_FRAME_TIME = 0.05;
/** 중력 가속도 (m/s²) */
const GRAVITY = 9.81;
/** CSS 기준 픽셀 하나의 길이. CSS 규격의 1/96 인치를 m 로 바꾼 값이다. */
const METERS_PER_CSS_PIXEL = 0.0254 / 96;
/** 마우스 휠로 그림 크기를 바꾸는 빠르기. 휠 한 칸(deltaY 100)에 약 0.86배나 1.16배가 된다. */
const WHEEL_ZOOM_RATE = 0.0015;
/** 그림을 옮기거나 키우는 동안 매번 줄이지 않도록, 손을 멈추고 이만큼 지나면 링크용 그림을 줄인다. */
const SHARE_IMAGE_DELAY_MS = 600;
/** 휴대폰 움직임 값이 이보다 오래 오지 않으면 휴대폰이 멈춘 것으로 본다. 기기는 보통 1/60초마다 값을 보낸다. */
const MOTION_TIMEOUT_MS = 100;
/** 같은 손잡이를 이 시간 안에 이 거리 안에서 두 번 누르면 조절점은 지우고 끝은 풀거나 고정한다. */
const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_SLOP_PX = 24;

const canvas = document.querySelector<HTMLCanvasElement>("#stage")!;
const dock = document.querySelector<HTMLElement>("#dock")!;
const hint = document.querySelector<HTMLElement>("#hint")!;
const editButton = document.querySelector<HTMLButtonElement>("#edit-open")!;
const editorPanel = document.querySelector<HTMLElement>("#editor")!;
const photoButton = document.querySelector<HTMLButtonElement>("#photo-save")!;
const recordButton = document.querySelector<HTMLButtonElement>("#record-open")!;
const motionButton = document.querySelector<HTMLButtonElement>("#motion-toggle")!;
/** 편집 패널 안의 시작 버튼. 지금 템플릿의 그림과 실로 처음부터 시작한다. */
const startOverButton = document.querySelector<HTMLButtonElement>("#edit-start-over")!;
const linkButton = document.querySelector<HTMLButtonElement>("#link-open")!;
const helpButton = document.querySelector<HTMLButtonElement>("#help-open")!;
/** 화면 왼쪽의 템플릿 버튼 묶음 */
const templateNav = document.querySelector<HTMLElement>("#templates")!;
const captureDialog = document.querySelector<HTMLDialogElement>("#capture-dialog")!;
const linkDialog = document.querySelector<HTMLDialogElement>("#link-dialog")!;
const helpDialog = document.querySelector<HTMLDialogElement>("#help-dialog")!;

// 주소의 # 뒤가 상태의 원본이다. 있으면 그 펜던트를 띄우고, 없으면 마지막으로 열었던 펜던트나 기본값으로 연다.
let shared: SharedPendant | null = null;
let brokenLink = false;
try {
  shared = readShareLink(location.hash);
  if (shared) track("shared_link_open");
} catch {
  brokenLink = true;
}
/**
 * # 뒤에 실 모양까지 적는지. 실 모양을 담은 링크로 열었거나 실을 고친 뒤에만 적는다.
 * 모양 없이 연 주소에 모양을 덧붙이면 같은 펜던트인데 새로고침할 때마다 주소만 길어진다.
 */
let keepsShape = shared?.shapes.some((shape) => shape !== null) ?? false;
const openingHash = shared === null && !brokenLink ? location.hash : null;
const settings = shared?.settings ?? (openingHash === null ? loadSettings() : null) ?? structuredClone(DEFAULT_SETTINGS);
const renderer = new Renderer(canvas);
renderer.setImageFrame(settings.image);
const pendant = new Pendant();
/** Length·Thickness 슬라이더가 바꾸는 실 번호. 편집 모드에서 마지막으로 잡은 실이다. */
let selected = 0;
/** 펜던트 안의 실들. settings.threads 와 순서가 같다. */
let threads = createThreads();

/** 지금 펜던트를 시작한 템플릿 */
function currentTemplate(): PendantTemplate {
  return TEMPLATES[settings.template];
}

/** settings.threads 로 실들을 새로 놓고 첫 실을 고른다. 모양을 모르는 실은 템플릿 그림의 옆선 모양으로 놓는다. */
function createThreads(): Thread[] {
  selected = 0;
  return settings.threads.map((threadSettings, index) => {
    // 링크로 받은 실 모양이 있으면 그 모양에서 시작한다.
    const created = new Thread(threadSettings, shared?.shapes[index] ?? undefined, currentTemplate().profiles?.[index]);
    // 실 길이는 고정점 사이에 놓을 수 있는 범위로 맞춰지므로 실제로 쓰인 길이를 설정에 되돌려 적는다.
    threadSettings.length = created.targetLength;
    return created;
  });
}

/** thread 와 같은 펜던트에 든 다른 실들 */
function otherThreads(thread: Thread): Thread[] {
  return threads.filter((other) => other !== thread);
}

/**
 * 고른 실의 길이와 굵기를 실에 반영하고 주소에 적는다.
 * 실 길이는 놓을 수 있는 범위로 맞춰지고 굵기는 점 수 상한 때문에 그대로 남을 수 있으므로, 실제로 쓰인 값을 설정에 되돌려 적는다.
 */
function applyThreadSettings(): void {
  const thread = threads[selected];
  const threadSettings = settings.threads[selected];
  thread.update(threadSettings.length, threadSettings.thickness, otherThreads(thread));
  threadSettings.length = thread.targetLength;
  threadSettings.thickness = thread.thickness;
  // 굵기가 바뀌면 실 모양을 다시 적어야 한다.
  keepsShape = true;
  syncUrl();
}

/** 실을 템플릿의 실로 되돌린다. 처음 옆선 모양이 되므로 주소에 실 모양을 적지 않는다. */
function resetThreads(): void {
  settings.threads = structuredClone(currentTemplate().settings.threads);
  threads = createThreads();
  keepsShape = false;
  syncUrl();
  editor.refresh();
}

/** 다른 실에서 가장 먼 빈자리에 고른 실과 같은 굵기의 실을 더하고 그 실을 고른다. */
function addThread(): void {
  const placed = placeNewThread(threads, settings.threads[selected].thickness);
  if (!placed) {
    editor.setStatus("No room for another thread.");
    return;
  }
  const thread = new Thread(placed.settings, placed.points);
  placed.settings.length = thread.targetLength;
  settings.threads.push(placed.settings);
  threads.push(thread);
  selected = threads.length - 1;
  keepsShape = true;
  syncUrl();
  editor.refresh();
}

/** 고른 실을 뺀다. 편집 패널은 실이 하나뿐이면 이 버튼을 끈다. */
function removeThread(): void {
  threads.splice(selected, 1);
  settings.threads.splice(selected, 1);
  selected = Math.min(selected, threads.length - 1);
  keepsShape = true;
  syncUrl();
  editor.refresh();
}

const editor = mountEditor(settings, {
  baseImageUrl: () => currentTemplate().redLinePicture,
  selectedThread: () => settings.threads[selected],
  lengthRange: () => ({
    min: threads[selected].minLength(),
    max: threads[selected].maxLength(otherThreads(threads[selected])),
  }),
  onThreadChange: applyThreadSettings,
  onAddThread: addThread,
  onRemoveThread: removeThread,
  onImageScale: (scale) => {
    // 펜던트 가운데에 보이던 부분이 그대로 가운데에 남도록 가운데를 기준으로 키운다.
    transformImage(scale / settings.image.scale, { x: 0, y: 0 }, { x: 0, y: 0 });
    syncUrl();
  },
  onReplaceImage: (file) => void replaceImage(file),
  onUseBaseImage: () => void useBaseImage(),
  onResetThread: resetThreads,
  onDone: () => setEditing(false),
});

const capture = mountCapture({
  drawFrame: (context, size) => renderer.drawCapture(context, size, pendant, threads),
  hint,
  recordButton,
  formatInputs: [...document.querySelectorAll<HTMLInputElement>('input[name="record-format"]')],
  photoButton,
  dialog: captureDialog,
  onActiveChange: (active) => {
    // 녹화 중에는 녹화 취소 버튼만 남긴다.
    editButton.hidden = active;
    photoButton.hidden = active;
    linkButton.hidden = active;
    helpButton.hidden = active;
    templateNav.hidden = active;
  },
});

mountLinkShare({
  button: linkButton,
  dialog: linkDialog,
  createLink: async () => {
    const pageUrl = location.href.split("#")[0];
    // 주소와 같은 주소를 만든다. 둘 다 같은 그림과 실 모양을 담는다.
    const shapes = keepsShape ? threads.map((thread) => thread.points()) : [];
    if (usingBaseImage) return createShareLink(pageUrl, settings, null, shapes);
    // 줄여 둔 그림이 있으면 그대로 쓴다. 없으면 지금 줄인다.
    const bytes = readyImage ?? (await (shareImage ?? prepareShareImage())).bytes;
    return bytes && createShareLink(pageUrl, settings, bytes, shapes);
  },
});

mountHelp({ button: helpButton, dialog: helpDialog });

// 템플릿을 누르면 그 템플릿의 그림과 실로 처음부터 시작한다. 지금 펜던트는 바로 바뀐다.
const templateBar = mountTemplateBar(templateNav, (index) => {
  track("select_content", { content_type: "template", content_id: TEMPLATES[index].name });
  void resetAll(index);
});

/** 템플릿 버튼 중 지금 띄운 템플릿 그림의 버튼을 눌린 상태로 둔다. 올린 그림을 띄우고 있으면 어느 버튼도 누르지 않는다. */
function markCurrentTemplate(): void {
  templateBar.setCurrent(usingBaseImage ? settings.template : null);
}

if (brokenLink) showBrokenLink();

function showBrokenLink(): void {
  hint.textContent = "This link is broken";
  hint.classList.remove("hidden");
}

// 주소가 잘못됐으면 마지막 펜던트로 연 뒤 주소를 그 펜던트로 고쳐, 지금 화면과 주소가 어긋난 채 남지 않게 한다.
if (brokenLink) {
  const last = loadSettings();
  if (last) {
    Object.assign(settings, last);
    renderer.setImageFrame(settings.image);
    threads = createThreads();
  }
}

/**
 * 링크로 받은 펜던트를 편집하면 링크 그림을 내 그림으로 저장하고 링크 데이터를 주소에서 지운다.
 * 주소의 # 이 상태의 원본이라, 지우고 나면 지금 상태를 그대로 # 뒤에 다시 적는다.
 */
function keepSharedPendant(): void {
  if (!shared) return;
  const saving = shared.image ? saveCustomImage(new Blob([shared.image])) : clearCustomImage();
  void saving.catch(() => editor.setStatus("Couldn't save the image. It will be gone after reload."));
  shared = null;
}

/**
 * 지금 그림을 링크에 실을 수 있는 크기로 줄여 둔 값. 그림이 없거나 아직 줄이지 않았으면 null 이다.
 * 주소에도 그림을 실어 새로고침하거나 주소를 복사해도 같은 사진 펜던트가 열리게 한다.
 */
let readyImage: Uint8Array | null = null;

/** 주소에 싣는 펜던트 주소. 그림이 있으면 줄여 둔 그림까지 함께 싣는다. 기본 펜던트면 # 없는 페이지 주소를 돌려준다. */
function settingsUrl(): string {
  const pageUrl = location.href.split("#")[0];
  const shapes = keepsShape ? threads.map((thread) => thread.points()) : [];
  const url = createShareLink(pageUrl, settings, usingBaseImage ? null : readyImage, shapes);
  // # 없는 주소도 기본 펜던트로 열리므로 기본 상태에서는 # 뒤를 적지 않는다.
  return url === createShareLink(pageUrl, DEFAULT_SETTINGS, null, []) ? pageUrl : url;
}

/** 마지막으로 적은 주소. 실이 계속 흔들려도 같은 주소를 다시 적지 않는다. */
let lastUrl = "";
/** 주소를 지금 상태로 다시 적는다. 새로고침하거나 주소를 복사해도 같은 펜던트가 열린다. */
function syncUrl(): void {
  const url = settingsUrl();
  if (url === lastUrl) return;
  lastUrl = url;
  history.replaceState(null, "", url);
  editor.setAddress(url);
}

// 따로 연 탭에 주소를 붙여 넣으면 hashchange 만 나므로 다시 읽는다. 편집 중에 붙여 넣어도 그 펜던트로 바뀌게 한다.
window.addEventListener("hashchange", () => {
  const next = readShareLink(location.hash);
  if (next) {
    track("shared_link_open");
    void openPendant(next);
  } else if (location.hash === "" || location.hash === "#") void resetAll(0);
});

/**
 * 그림을 펜던트 좌표의 pivot 을 중심으로 ratio 배 키운 뒤 shift 만큼 옮긴다.
 * 크기는 정해진 범위 안에 두고, 그림 가운데가 반폭·반높이보다 멀리 가지 않게 해 그림이 늘 원 가운데를 덮게 한다.
 * 주소 반영은 손을 뗄 때처럼 움직임이 끝났을 때 부르는 쪽에서 한다.
 */
function transformImage(ratio: number, pivot: Vec2, shift: Vec2): void {
  const frame = settings.image;
  const scale = Math.min(MAX_IMAGE_SCALE, Math.max(MIN_IMAGE_SCALE, frame.scale * ratio));
  const applied = scale / frame.scale;
  const half = renderer.imageHalfSize(scale);
  const x = pivot.x + (frame.x - pivot.x) * applied + shift.x;
  const y = pivot.y + (frame.y - pivot.y) * applied + shift.y;
  settings.image = {
    x: Math.min(half.x, Math.max(-half.x, x)),
    y: Math.min(half.y, Math.max(-half.y, y)),
    scale,
  };
  renderer.setImageFrame(settings.image);
  editor.refresh();
  onShareImageChange();
}

/** 새 그림이나 기본 그림을 띄울 때 그림을 원을 꽉 채우는 처음 자리로 되돌린다. */
function resetImageFrame(): void {
  settings.image = { ...DEFAULT_SETTINGS.image };
  renderer.setImageFrame(settings.image);
  editor.refresh();
}

// 그림은 불러오는 데 시간이 걸리므로, 늦게 끝난 이전 요청이 나중에 고른 그림을 덮지 않게 요청마다 번호를 매긴다.
let imageVersion = 0;
/** 템플릿 그림을 띄우고 있으면 true 다. 공유 링크에 그림을 담을지를 정한다. */
let usingBaseImage = true;

/**
 * 링크에 담을 그림을 줄이는 중이거나 줄인 결과. 기본 그림이거나, 그림이 바뀐 뒤 아직 줄이지 않았으면 null 이다.
 * 처음 띄운 그림은 링크 버튼을 누를 때 줄여, 그냥 보러 온 사람이 압축 프로그램을 받지 않게 한다.
 */
let shareImage: Promise<ShareImage> | null = null;
let shareImageTimer = 0;

/** 그림이나 그림 자리가 바뀌면 부른다. 앞서 줄인 결과를 버리고, 올린 그림이면 잠시 뒤 다시 줄인다. */
function onShareImageChange(): void {
  window.clearTimeout(shareImageTimer);
  shareImage = null;
  readyImage = null;
  setLinkAllowed(true);
  editor.setShareSize("");
  if (!usingBaseImage) shareImageTimer = window.setTimeout(() => void prepareShareImage(), SHARE_IMAGE_DELAY_MS);
}

/** 지금 그림을 링크에 담을 크기로 줄이고, 크기를 편집 패널에 보여 준다. 한도를 넘으면 링크 버튼을 끈다. */
function prepareShareImage(): Promise<ShareImage> {
  window.clearTimeout(shareImageTimer);
  editor.setShareSize("Checking share size...");
  const pending = compressShareImage((context, size) => renderer.drawCircleImage(context, size));
  shareImage = pending;
  pending.then(
    (result) => {
      if (pending === shareImage) useShareImage(result);
    },
    () => {
      // 줄이지 못했으면 링크 버튼을 누를 때 다시 줄인다.
      if (pending !== shareImage) return;
      shareImage = null;
      editor.setShareSize("");
    },
  );
  return pending;
}

/**
 * 링크로 받은 그림은 이미 링크용으로 줄인 파일이다. 다시 줄이면 링크를 건네받을 때마다 화질이 떨어지므로 그대로 싣는다.
 * 그림을 옮기거나 키우거나 바꾸면 onShareImageChange 가 그때 다시 줄인다.
 */
function useReceivedImage(bytes: Uint8Array): void {
  window.clearTimeout(shareImageTimer);
  const result = { bytes, size: bytes.length };
  shareImage = Promise.resolve(result);
  useShareImage(result);
}

/** 줄인 그림을 주소에도 실을 수 있게 두고 주소를 다시 적는다. 크기를 편집 패널에 보여 주고, 한도를 넘으면 링크 버튼을 끈다. */
function useShareImage(result: ShareImage): void {
  readyImage = result.bytes;
  syncUrl();
  const sizes = `${formatKilobytes(result.size)} (max ${formatKilobytes(MAX_SHARE_IMAGE_BYTES)})`;
  setLinkAllowed(result.bytes !== null);
  editor.setShareSize(
    result.bytes
      ? `Photo adds ${sizes} to the link. The address and the Send button both include it.`
      : `Too detailed to share. ${sizes}. Drag the photo in the circle, or copy the address without it.`,
  );
}

function setLinkAllowed(allowed: boolean): void {
  linkButton.disabled = !allowed;
  linkButton.title = allowed ? "Share link" : "Too detailed to share";
}

/** 바이트를 KB 로 적는다. 한도에 걸친 크기가 한도와 같아 보이지 않게 소수 첫째 자리에서 올림한다. */
function formatKilobytes(bytes: number): string {
  return `${Math.ceil(bytes / 100) / 10} KB`;
}

function showImage(version: number, image: ImageBitmap | null): void {
  if (!image) return;
  if (version === imageVersion) renderer.setImage(image);
  else image.close();
}

/**
 * 공유 링크로 들어왔으면 링크의 그림을, 아니면 저장해 둔 그림을 띄운다.
 * 그런 그림이 없거나 열 수 없으면 기본 그림을 띄운다.
 */
async function showStartImage(): Promise<void> {
  const version = ++imageVersion;
  let custom: ImageBitmap | null = null;
  if (shared?.image) {
    custom = await openSharedImage(shared.image).catch(() => null);
    if (!custom) showOwnPendant();
  }
  if (!shared) {
    const saved = await loadCustomImage().catch(() => undefined);
    custom = saved ? await createImageBitmap(saved).catch(() => null) : null;
  }
  // 템플릿 그림도 못 불러오면 빈 카드 위에서 실만 흔든다.
  const image = custom ?? (await loadBaseImage(currentTemplate().picture).catch(() => null));
  if (version === imageVersion) {
    usingBaseImage = custom === null;
    markCurrentTemplate();
    if (shared?.image) {
      useReceivedImage(shared.image);
    } else {
      syncUrl();
    }
  }
  showImage(version, image);
}

/** 그림이 잘린 공유 링크로 들어오면 마지막으로 연 펜던트를 대신 띄우고 링크가 손상됐다고 알린다. */
function showOwnPendant(): void {
  shared = null;
  Object.assign(settings, loadSettings() ?? structuredClone(DEFAULT_SETTINGS));
  threads = createThreads();
  renderer.setImageFrame(settings.image);
  editor.refresh();
  showBrokenLink();
}

/** 지금 상태를 저장해 두고 주소에 적는다. 새로고침하거나 주소를 복사해도 같은 펜던트로 열린다. */
function keepPendant(): void {
  saveSettings(settings);
  void storeOwnImage();
  syncUrl();
}

/**
 * 지금 그려진 그림을 저장소에 넣는다. 그림 파일이 없으면 기본 그림이라 저장한 그림을 지운다.
 * 링크로 받은 그림을 편집할 때는 링크의 그림을 그대로 넣고, 아니면 지금 보이는 부분을 다시 그려 넣는다.
 */
async function storeOwnImage(): Promise<void> {
  if (usingBaseImage) {
    await clearCustomImage().catch(() => undefined);
    return;
  }
  if (shared?.image) {
    await saveCustomImage(new Blob([shared.image])).catch(() => showImageSaveError());
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = SHARE_IMAGE_SIZE;
  canvas.height = SHARE_IMAGE_SIZE;
  renderer.drawCircleImage(canvas.getContext("2d")!, SHARE_IMAGE_SIZE);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (blob) await saveCustomImage(blob).catch(() => showImageSaveError());
  else showImageSaveError();
}

/** 그림을 저장소에 넣지 못했을 때 알린다. 주소에 실린 설정은 남는다. */
function showImageSaveError(): void {
  const text = "Couldn't save the photo. The address will still open the thread shape.";
  if (editing) editor.setStatus(text);
  else {
    hint.textContent = text;
    hint.classList.remove("hidden");
  }
}

/**
 * 주소나 다른 탭에서 연 펜던트로 지금 화면을 바꾼다. 편집 중에 붙여 넣어도 그 펜던트를 띄운다.
 * 링크의 그림은 새로 연 펜던트 것이므로, 받은 그림을 내 그림으로 저장한다.
 */
async function openPendant(next: SharedPendant): Promise<void> {
  shared = next;
  keepsShape = next.shapes.some((shape) => shape !== null);
  Object.assign(settings, structuredClone(next.settings));
  renderer.setImageFrame(settings.image);
  threads = createThreads();
  editor.refresh();
  hint.classList.remove("hidden");
  const image = next.image ? await openSharedImage(next.image).catch(() => null) : null;
  usingBaseImage = image === null;
  markCurrentTemplate();
  if (image) {
    renderer.setImage(image);
    useReceivedImage(next.image!);
    await saveCustomImage(new Blob([next.image!])).catch(() => showImageSaveError());
  } else {
    onShareImageChange();
    void clearCustomImage().catch(() => undefined);
    showImage(++imageVersion, await loadBaseImage(currentTemplate().picture).catch(() => null));
  }
  editor.setStatus(next.image && !image ? "Couldn't open the photo in this link." : "");
  lastUrl = location.href;
  syncUrl();
}

/**
 * template 번 템플릿의 그림과 처음 실 모양으로 다시 시작한다. 주소도 그 펜던트로 고치고, 기본 템플릿이면 # 뒤를 지운다.
 */
async function resetAll(template: number): Promise<void> {
  shared = null;
  keepsShape = false;
  Object.assign(settings, structuredClone(TEMPLATES[template].settings));
  renderer.setImageFrame(settings.image);
  // 지금 켠 휴대폰 흔들기는 그대로 두고 실만 처음 모양으로 놓는다.
  threads = createThreads();
  editor.refresh();
  usingBaseImage = true;
  markCurrentTemplate();
  onShareImageChange();
  void clearCustomImage().catch(() => undefined);
  hint.textContent = "Grab and shake";
  hint.classList.remove("hidden");
  lastUrl = "";
  syncUrl();
  showImage(++imageVersion, await loadBaseImage(currentTemplate().picture).catch(() => null));
}

async function replaceImage(file: File): Promise<void> {
  track("image_upload");
  const version = ++imageVersion;
  editor.setStatus("");
  const prepared = await prepareImage(file).catch(() => null);
  if (version !== imageVersion) {
    prepared?.bitmap.close();
    return;
  }
  if (!prepared) {
    editor.setStatus("Can't open this file. Use PNG, JPEG or WebP.");
    return;
  }
  // 움직일 선을 빨간색으로 그린 그림이면 빨간 선을 지우고 선마다 그 자리에 실을 놓는다.
  let redLines: RedLines | null = null;
  let redLineProblem = "";
  try {
    redLines = await traceRedLines(prepared.bitmap);
  } catch (error) {
    redLineProblem = error instanceof Error ? error.message : "Couldn't read the red line.";
  }
  if (version !== imageVersion) {
    prepared.bitmap.close();
    redLines?.image.bitmap.close();
    return;
  }
  editor.setStatus(redLineProblem);
  const image = redLines?.image ?? prepared;
  if (redLines) {
    prepared.bitmap.close();
    settings.threads = redLines.threads.map((line) => line.thread);
    threads = redLines.threads.map((line) => new Thread(line.thread, line.shape));
    threads.forEach((thread, index) => {
      settings.threads[index].length = thread.targetLength;
    });
    selected = 0;
    keepsShape = true;
    editor.setStatus(threads.length === 1 ? "The red line is now the thread." : "The red lines are now threads.");
  }
  resetImageFrame();
  renderer.setImage(image.bitmap);
  usingBaseImage = false;
  markCurrentTemplate();
  onShareImageChange();
  await saveCustomImage(image.blob).catch(() => {
    editor.setStatus("Couldn't save the image. It will be gone after reload.");
  });
}

async function useBaseImage(): Promise<void> {
  const version = ++imageVersion;
  editor.setStatus("");
  resetImageFrame();
  usingBaseImage = true;
  markCurrentTemplate();
  onShareImageChange();
  void clearCustomImage().catch(() => {
    editor.setStatus("Couldn't remove the image. It will be back after reload.");
  });
  const base = await loadBaseImage(currentTemplate().picture).catch(() => null);
  if (!base && version === imageVersion) editor.setStatus("Couldn't load the base image.");
  showImage(version, base);
}

// 흔들기 모드에서는 펜던트를 잡아 흔든다. 편집 모드에서는 실 손잡이나 실을 끌어 실을 휘고, 그 밖을 끌어 그림을 옮기고 키운다.
let editing = false;
let activePointer: number | null = null;
/** 편집 모드에서 끌고 있는 실 손잡이. 끌고 있지 않으면 null 이다. */
let dragged: HandlePick | null = null;
/** 손가락이 손잡이 중심에서 떨어진 거리. 잡는 순간 손잡이가 손가락 밑으로 튀지 않게 한다. */
let dragOffset: Vec2 = { x: 0, y: 0 };
/** 마지막으로 누른 손잡이와 그 시각, 화면 자리. 같은 손잡이를 빠르게 두 번 누른 것을 알아본다. */
let lastHandlePress = { thread: -1, handle: -1, time: -Infinity, x: 0, y: 0 };
/** 편집 모드에서 그림을 잡은 손가락들의 펜던트 좌표. 한 손가락이면 옮기고, 두 손가락이면 벌린 만큼 키운다. */
const imagePointers = new Map<number, Vec2>();

/**
 * 편집 패널이 화면 아래를 가로질러 덮으면(휴대폰 세로 화면) 그 높이만큼 펜던트를 위로 올려 손잡이가 가려지지 않게 한다.
 * 넓은 화면과 가로 화면에서는 패널이 왼쪽에 서므로, 펜던트가 패널과 겹칠 때만 오른쪽으로 비킨다(Renderer.resize 참고).
 */
function updateLayout(): void {
  const panel = editorPanel.getBoundingClientRect();
  // 아래 패널은 화면 아래 끝에 붙고, 왼쪽 패널은 위아래에 틈을 둔다. 좁은 가로 화면에서는 왼쪽 패널도 화면 가운데를 넘는다.
  const coversBottom = editing && panel.bottom >= window.innerHeight - 1;
  const standsLeft = editing && !coversBottom;
  renderer.resize(coversBottom ? window.innerHeight - panel.top : 0, standsLeft ? panel.right : 0);
}

updateLayout();
// Safari 에서 긴 링크를 열 때 창 resize 이벤트 없이 캔버스 크기만 바뀐 적이 있다.
// 처음 잰 크기가 남으면 펜던트가 늘어나 흐린 타원이 되므로, 창 대신 캔버스 크기를 직접 지켜본다.
new ResizeObserver(updateLayout).observe(canvas);
// 처음 연 주소가 깨졌으면 화면과 어긋나므로 맞는 주소로 바로 고친다. 열 때도 주소에 지금 상태를 적는다.
// 첫 그림을 띄운 뒤에 캔버스를 보여 준다. 그림을 불러오는 동안 빈 카드 위에 실만 먼저 보이지 않게
// 그림, 펜던트, 실을 한 번에 보여 준다. 그림을 못 불러와도 빈 카드 위에서 실을 흔들 수 있게 보여 준다.
void showStartImage()
  .then(() => syncUrl())
  .finally(() => {
    canvas.classList.add("ready");
    if (document.readyState === "complete") preloadLibraries();
    else window.addEventListener("load", preloadLibraries, { once: true });
  });

/**
 * MP4 녹화와 링크용 그림 압축에 쓰는 라이브러리를 미리 받는다. 버튼을 누를 때 받으면 그만큼 늦게 시작한다.
 * 첫 화면을 늦추지 않게 첫 그림을 띄우고 페이지를 다 불러온 뒤에 받는다.
 */
function preloadLibraries(): void {
  capture.preloadVideo();
  startShareEncoder();
}

startOverButton.addEventListener("click", () => void resetAll(settings.template));

function setEditing(next: boolean): void {
  if (next) keepSharedPendant();
  editing = next;
  pendant.endGrab();
  imagePointers.clear();
  dock.hidden = next;
  linkButton.hidden = next;
  helpButton.hidden = next;
  templateNav.hidden = next;
  editor.setOpen(next);
  canvas.classList.toggle("editing", next);
  updateLayout();
  // 저장해 둔 그림이나 받은 그림으로 편집을 열면 링크에 담을 크기를 그때 확인해 보여 준다.
  if (next) {
    void keepPendant();
    if (!usingBaseImage && !shareImage) void prepareShareImage();
  }
}

editButton.addEventListener("click", () => setEditing(true));

/** 펜던트를 잡거나 휴대폰을 세게 흔들면 안내를 숨기고, GIF·영상 녹화를 기다리던 중이면 녹화를 시작한다. */
function startShake(now: number): void {
  hint.classList.add("hidden");
  capture.onGrab(now);
  // 처음 흔든 때부터 페이지를 떠날 때까지를 한 판으로 센다.
  if (!played) {
    played = true;
    startRun();
  }
}
let played = false;

/** 화면 좌표를 펜던트 안쪽 좌표로 바꾼다. 실 고정점은 이 좌표로 저장된다. */
function pendantLocal(event: MouseEvent): Vec2 {
  const world = renderer.toWorld(event.clientX, event.clientY);
  return { x: world.x - pendant.x, y: world.y - pendant.y };
}

/** 그림을 잡은 손가락들의 가운데와, 가운데에서 손가락까지의 평균 거리 */
function pointerSpread(): { center: Vec2; spread: number } {
  const points = [...imagePointers.values()];
  const center = {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  };
  const spread = points.reduce((sum, point) => sum + Math.hypot(point.x - center.x, point.y - center.y), 0) / points.length;
  return { center, spread };
}

/** 그림을 잡은 손가락 하나가 움직이면, 손가락들의 가운데가 움직인 만큼 옮기고 손가락 사이가 벌어진 비율만큼 키운다. */
function moveImagePointer(pointerId: number, position: Vec2): void {
  const before = pointerSpread();
  imagePointers.set(pointerId, position);
  const after = pointerSpread();
  // 한 손가락이면 벌어진 거리가 0이라 크기는 그대로 두고 옮기기만 한다.
  const ratio = before.spread > 0 ? after.spread / before.spread : 1;
  transformImage(ratio, before.center, { x: after.center.x - before.center.x, y: after.center.y - before.center.y });
}

/**
 * 편집 모드에서 누른 자리의 실 손잡이. 손잡이 밖이라도 실 위를 눌렀으면 그 실의 그 자리에 조절점을 더해 돌려준다.
 * 실에서도 멀면 null 이다.
 */
function pressThread(event: PointerEvent): HandlePick | null {
  const picked = renderer.pickHandle(event.clientX, event.clientY, pendant, threads, selected);
  if (picked) return picked;
  const touched = renderer.touchedThread(event.clientX, event.clientY, pendant, threads);
  if (touched === null) return null;
  return { thread: touched, handle: threads[touched].addHandle(pendantLocal(event)) };
}

/** 같은 손잡이를 빠르게 두 번 눌렀으면 조절점은 지우고, 양 끝은 풀거나 다시 고정한 뒤 true 를 돌려준다. */
function handleDoubleTap(press: HandlePick, event: PointerEvent): boolean {
  const previous = lastHandlePress;
  lastHandlePress = { ...press, time: event.timeStamp, x: event.clientX, y: event.clientY };
  const tappedTwice =
    press.thread === previous.thread &&
    press.handle === previous.handle &&
    event.timeStamp - previous.time < DOUBLE_TAP_MS &&
    Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < DOUBLE_TAP_SLOP_PX;
  if (!tappedTwice) return false;
  // 세 번째로 누른 것을 다시 두 번 누른 것으로 보지 않게 한다.
  lastHandlePress.handle = -1;
  const thread = threads[press.thread];
  const last = thread.handles().length - 1;
  if (press.handle === 0 || press.handle === last) toggleEnd(press.thread, press.handle === 0 ? "start" : "end");
  else thread.removeHandle(press.handle);
  return true;
}

/** 실의 which 끝을 풀거나 다시 고정한다. 한쪽 끝은 늘 고정돼 있어야 하고, 실이 팽팽하거나 두 끝이 너무 가까우면 고정하지 않는다. */
function toggleEnd(index: number, which: ThreadEnd): void {
  const thread = threads[index];
  if (thread.loose === which) {
    if (!thread.pin()) {
      editor.setStatus("Can't pin here. The thread is too tight or the ends are too close.");
      return;
    }
  } else if (!thread.loosen(which)) {
    editor.setStatus("One end has to stay pinned.");
    return;
  }
  editor.setStatus("");
  settings.threads[index].loose = thread.loose;
  keepThreadEdit(index);
  syncUrl();
}

/** 손잡이로 바꾼 실의 끝과 길이를 설정에 적는다. 실 모양은 처음 옆선과 달라졌으므로 주소에 함께 싣는다. */
function keepThreadEdit(index: number): void {
  const thread = threads[index];
  const threadSettings = settings.threads[index];
  threadSettings.start = thread.endPoint("start");
  threadSettings.end = thread.endPoint("end");
  threadSettings.length = thread.targetLength;
  keepsShape = true;
  // 고정점 사이 거리가 바뀌거나 끝을 풀면 놓을 수 있는 실 길이도 바뀐다.
  editor.refresh();
}

canvas.addEventListener("pointerdown", (event) => {
  if (activePointer !== null) return;
  if (editing) {
    // 그림을 잡고 있을 때 닿은 두 번째 손가락은 실 근처여도 그림을 함께 잡는다.
    dragged = imagePointers.size === 0 ? pressThread(event) : null;
    if (dragged === null) {
      imagePointers.set(event.pointerId, pendantLocal(event));
      canvas.setPointerCapture(event.pointerId);
      canvas.classList.add("dragging");
      return;
    }
    // 잡은 실을 편집 패널의 Length·Thickness 가 바꾸게 한다.
    selected = dragged.thread;
    editor.refresh();
    if (handleDoubleTap(dragged, event)) {
      dragged = null;
      return;
    }
    const thread = threads[dragged.thread];
    const local = pendantLocal(event);
    const handle = thread.handles()[dragged.handle];
    dragOffset = { x: handle.x - local.x, y: handle.y - local.y };
    thread.grab(dragged.handle, otherThreads(thread));
  } else {
    pendant.startGrab(renderer.toWorld(event.clientX, event.clientY));
    startShake(performance.now());
  }
  activePointer = event.pointerId;
  canvas.setPointerCapture(event.pointerId);
  canvas.classList.add("dragging");
});

canvas.addEventListener("pointermove", (event) => {
  if (imagePointers.has(event.pointerId)) {
    moveImagePointer(event.pointerId, pendantLocal(event));
    return;
  }
  if (activePointer === null) {
    // 마우스가 손잡이나 실 위에 오면 커서로 잡을 수 있다는 걸 알린다.
    const overHandle =
      editing &&
      (renderer.pickHandle(event.clientX, event.clientY, pendant, threads, selected) !== null ||
        renderer.touchedThread(event.clientX, event.clientY, pendant, threads) !== null);
    canvas.classList.toggle("over-handle", overHandle);
    return;
  }
  if (event.pointerId !== activePointer) return;
  if (dragged === null) {
    pendant.moveGrab(renderer.toWorld(event.clientX, event.clientY));
    return;
  }
  const local = pendantLocal(event);
  threads[dragged.thread].dragTo({ x: local.x + dragOffset.x, y: local.y + dragOffset.y });
  keepThreadEdit(dragged.thread);
});

function release(event: PointerEvent): void {
  if (imagePointers.delete(event.pointerId)) {
    if (imagePointers.size === 0) {
      canvas.classList.remove("dragging");
      syncUrl();
      void storeOwnImage();
    }
    return;
  }
  if (event.pointerId !== activePointer) return;
  activePointer = null;
  canvas.classList.remove("dragging");
  if (dragged === null) {
    pendant.endGrab();
  } else {
    threads[dragged.thread].release();
    dragged = null;
    syncUrl();
  }
}

canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);
canvas.addEventListener("lostpointercapture", release);

// 마우스 휠이나 트랙패드 핀치로 커서 자리를 기준으로 그림 크기를 바꾼다.
canvas.addEventListener(
  "wheel",
  (event) => {
    if (!editing) return;
    event.preventDefault();
    transformImage(Math.exp(-event.deltaY * WHEEL_ZOOM_RATE), pendantLocal(event), { x: 0, y: 0 });
    syncUrl();
  },
  { passive: false },
);

// 그림 파일을 화면에 끌어다 놓아도 바꾼다. 결과와 오류 안내를 볼 수 있게 편집 모드를 연다.
// 창이 열려 있을 때는 미리보기 그림을 끌다 놓았을 수 있고 창 뒤라 결과도 보이지 않으므로 그림을 바꾸지 않는다.
window.addEventListener("dragover", (event) => event.preventDefault());
window.addEventListener("drop", (event) => {
  event.preventDefault();
  const file = event.dataTransfer?.files[0];
  if (!file || captureDialog.open || linkDialog.open || helpDialog.open) return;
  setEditing(true);
  void replaceImage(file);
});

// 휴대폰 흔들기. 화면 속 펜던트는 휴대폰과 함께 움직이므로 휴대폰 가속도를 펜던트 가속도로 보고 실에 관성력을 건다.
// 손으로만 흔들고 싶을 수도 있어 켜고 끄는 버튼을 두고 처음에는 꺼 둔다. 편집 중에는 손으로 흔들 때처럼 실이 움직이지 않는다.
let motionOn = false;
/** 마지막으로 받은 휴대폰 가속도 (m/s²). 화면 좌표라 x 는 오른쪽, y 는 아래쪽이다. */
let phoneAccel: Vec2 = { x: 0, y: 0 };
let phoneAccelTime = -Infinity;

/** iOS Safari 는 버튼을 누를 때 권한을 받아야 움직임 값을 보낸다. 권한이 필요 없는 브라우저는 바로 허락하거나 이 함수가 없다. */
type MotionEventClass = { requestPermission?: () => Promise<PermissionState> };
const MotionEvent = window.DeviceMotionEvent as MotionEventClass | undefined;
// 흔들 수 있는 기기에만 버튼을 보여 준다. iOS 는 권한을 받기 전에는 값을 보내지 않아 센서를 확인할 수 없으므로
// 처음에는 터치 화면인지로 정하고, 값이 오면 그 값으로 다시 정한다. 센서가 없는 컴퓨터에서는 Chrome 이 빈 값을 보낸다.
const touchScreen = matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
motionButton.hidden = !(MotionEvent && touchScreen);

function setMotion(on: boolean): void {
  motionOn = on;
  motionButton.setAttribute("aria-pressed", String(on));
  motionButton.classList.toggle("secondary", !on);
}

motionButton.addEventListener("click", async () => {
  if (motionOn) {
    setMotion(false);
    return;
  }
  // 권한 요청은 버튼을 누른 그 순간에 해야 iOS 가 권한 창을 띄운다.
  const permission = MotionEvent?.requestPermission ? await MotionEvent.requestPermission().catch(() => "denied") : "granted";
  if (permission !== "granted") {
    hint.textContent = "Motion access denied";
    hint.classList.remove("hidden");
    return;
  }
  setMotion(true);
});

/**
 * 기기 좌표의 가속도를 화면 좌표로 바꾼다. 기기 좌표는 휴대폰을 세로로 든 모양 기준으로 x 가 오른쪽, y 가 위쪽이고,
 * 화면이 가로로 돌아가도 그대로다. 화면이 돌아간 각도만큼 돌린 뒤 캔버스는 y 가 아래쪽이라 y 를 뒤집는다.
 */
function toScreen(x: number, y: number): Vec2 {
  const angle = ((screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: x * cos - y * sin, y: -(x * sin + y * cos) };
}

// 기울이기만 해도 실이 움직이지 않도록 중력을 뺀 가속도(acceleration)만 쓴다.
window.addEventListener("devicemotion", (event) => {
  const linear = event.acceleration;
  const available = linear?.x != null && linear.y != null;
  // 휴대폰은 빈 값이 한 번 오더라도 흔들 수 있으므로 버튼을 유지한다. 큰 화면은 센서가 있을 때만 보여 준다.
  motionButton.hidden = !available && !touchScreen;
  if (!available || !motionOn) return;
  phoneAccel = toScreen(linear.x, linear.y);
  phoneAccelTime = performance.now();
  // 실이 정지 마찰을 이기고 움직이기 시작할 만큼 세게 흔들면 펜던트를 잡은 것과 같이 본다.
  if (!editing && Math.hypot(phoneAccel.x, phoneAccel.y) >= STATIC_FRICTION * GRAVITY) startShake(phoneAccelTime);
});

let accumulator = 0;
let lastTime = performance.now();

function frame(now: number): void {
  accumulator += Math.min((now - lastTime) / 1000, MAX_FRAME_TIME);
  lastTime = now;
  // 화면에 보이는 펜던트를 그 크기 그대로의 실제 물건으로 보고 중력을 펜던트 반지름 단위로 바꾼다.
  // 펜던트는 손가락이 움직인 만큼 따라가므로, 실이 받는 관성력도 실제 손 움직임과 같은 크기가 된다.
  const radiiPerMeter = 1 / (renderer.pendantRadius * METERS_PER_CSS_PIXEL);
  const gravity = GRAVITY * radiiPerMeter;
  const phoneMoving = motionOn && !editing && now - phoneAccelTime < MOTION_TIMEOUT_MS;
  const phone = phoneMoving ? { x: phoneAccel.x * radiiPerMeter, y: phoneAccel.y * radiiPerMeter } : { x: 0, y: 0 };
  while (accumulator >= STEP) {
    pendant.step(STEP);
    const hand = pendant.acceleration();
    Thread.stepAll(threads, STEP, { accel: { x: hand.x + phone.x, y: hand.y + phone.y }, gravity });
    accumulator -= STEP;
  }
  renderer.draw(pendant, threads, editing, selected, dragged);
  capture.onFrame(now);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
