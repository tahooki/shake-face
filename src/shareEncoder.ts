import encode, { init } from "@jsquash/avif/encode";

/**
 * 링크에 담을 그림을 AVIF 로 줄이는 워커. 한 번 줄이는 데 몇 초 걸려 화면이 멈추지 않게 따로 돌린다.
 * 높은 품질부터 줄여 보고, 크기 한도를 넘지 않는 첫 품질을 쓴다.
 * 그린 그림은 대개 95 에서 한 번에 끝나고, 사진은 90 안팎에서 한도 안에 든다.
 */
const QUALITIES = [95, 90, 80, 70, 60];
/**
 * 색 정보를 줄이지 않는다(4:4:4, libavif 값 3). 색을 절반으로 줄이면(4:2:0) 볼터치 같은 가는 색 선이 번지고,
 * 품질 100 으로 올려도 4:4:4 품질 85 보다 원본과 차이가 크다.
 */
const FULL_COLOR = 3;

export type EncodeRequest = { image: ImageData; maxBytes: number };
export type EncodeResult = {
  /** 한도 안에 든 가장 높은 품질의 AVIF 파일. 가장 낮은 품질로도 넘으면 null 이다. */
  bytes: ArrayBuffer | null;
  /** bytes 의 크기. bytes 가 null 이면 가장 낮은 품질로 줄인 크기다. */
  size: number;
  failed: boolean;
};

/** 압축 프로그램(WebAssembly)을 받는 중이거나 받은 결과. 받지 못하면 비워서 다음 요청 때 다시 받는다. */
let loading: Promise<unknown> | null = null;

function loadEncoder(): Promise<unknown> {
  loading ??= init().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

// 워커가 뜨자마자 압축 프로그램을 받아 두어, 처음 그림을 줄일 때 기다리지 않게 한다.
loadEncoder().catch(() => {});

self.addEventListener("message", async (event: MessageEvent<EncodeRequest>) => {
  const { image, maxBytes } = event.data;
  let result: EncodeResult;
  try {
    await loadEncoder();
    let bytes: ArrayBuffer | null = null;
    let size = 0;
    for (const quality of QUALITIES) {
      const encoded = await encode(image, { quality, subsample: FULL_COLOR });
      size = encoded.byteLength;
      if (size <= maxBytes) {
        bytes = encoded;
        break;
      }
    }
    result = { bytes, size, failed: false };
  } catch {
    result = { bytes: null, size: 0, failed: true };
  }
  self.postMessage(result);
});
