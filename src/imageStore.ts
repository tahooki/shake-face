/** 저장하는 그림의 긴 변 최대 길이(px) */
const MAX_SIDE = 2048;
const JPEG_QUALITY = 0.92;
const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];

const DB_NAME = "wobble-face";
const STORE_NAME = "images";
const CUSTOM_IMAGE_KEY = "custom";

export type PreparedImage = {
  /** 화면에 바로 그릴 그림 */
  bitmap: ImageBitmap;
  /** IndexedDB 에 저장할 파일 */
  blob: Blob;
};

export async function loadBaseImage(url: string): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("기본 그림을 받지 못했습니다.");
  return createImageBitmap(await response.blob());
}

/**
 * 올린 파일을 화면용 그림과 저장용 파일로 만든다. 휴대폰 사진의 회전 정보를 반영해 바로 세우고,
 * 긴 변이 MAX_SIDE 보다 크면 줄인다. 사진은 JPEG, 나머지는 투명한 부분이 남도록 PNG 로 저장한다.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!ACCEPTED_TYPES.includes(file.type)) throw new Error("지원하지 않는 파일 형식입니다.");
  const source = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(source.width * scale);
  canvas.height = Math.round(source.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D를 쓸 수 없습니다.");
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  source.close();

  const type = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, JPEG_QUALITY));
  if (!blob) throw new Error("그림을 저장용 파일로 바꾸지 못했습니다.");
  return { bitmap: await createImageBitmap(canvas), blob };
}

export function loadCustomImage(): Promise<Blob | undefined> {
  return runRequest<Blob | undefined>("readonly", (store) => store.get(CUSTOM_IMAGE_KEY));
}

export async function saveCustomImage(blob: Blob): Promise<void> {
  await runRequest("readwrite", (store) => store.put(blob, CUSTOM_IMAGE_KEY));
}

export async function clearCustomImage(): Promise<void> {
  await runRequest("readwrite", (store) => store.delete(CUSTOM_IMAGE_KEY));
}

// 연결을 하나만 열어 둔다. 같은 연결에서 만든 트랜잭션은 만든 순서대로 끝나므로,
// 그림을 연달아 바꾸거나 바꾼 직후 기본 그림으로 되돌려도 마지막 동작이 저장된다.
let database: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  // 사생활 보호 모드처럼 열 수 없었다면 다음 요청 때 다시 시도한다.
  database.catch(() => {
    database = null;
  });
  return database;
}

/** 요청 하나를 담은 트랜잭션을 실행하고, 트랜잭션이 끝나면 요청 결과를 돌려준다. */
async function runRequest<T>(mode: IDBTransactionMode, makeRequest: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, mode);
    const request = makeRequest(transaction.objectStore(STORE_NAME));
    transaction.oncomplete = () => resolve(request.result as T);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}
