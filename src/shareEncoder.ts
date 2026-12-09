import encode from "@jsquash/avif/encode";

/**
 * 링크에 담을 그림을 AVIF 로 줄이는 워커. 한 번 줄이는 데 시간이 걸려 화면이 멈추지 않게 따로 돌린다.
 * 낮은 품질부터 올려 가며 줄이고, 크기 한도를 넘지 않는 가장 높은 품질을 쓴다.
 * 가장 낮은 40 은 512px 컬러 그림에서 선이 뭉개지지 않는 정도로 잡았다.
 */
const QUALITIES = [40, 50, 60, 70];

export type EncodeRequest = { id: number; image: ImageData; maxBytes: number };
export type EncodeResult = {
  id: number;
  /** 한도 안에 든 가장 높은 품질의 AVIF 파일. 가장 낮은 품질로도 넘으면 null 이다. */
  bytes: ArrayBuffer | null;
  /** bytes 의 크기. bytes 가 null 이면 가장 낮은 품질로 줄인 크기다. */
  size: number;
  failed: boolean;
};

self.addEventListener("message", async (event: MessageEvent<EncodeRequest>) => {
  const { id, image, maxBytes } = event.data;
  let result: EncodeResult;
  try {
    let best: ArrayBuffer | null = null;
    let lowestQualitySize = 0;
    for (const quality of QUALITIES) {
      const encoded = await encode(image, { quality });
      if (quality === QUALITIES[0]) lowestQualitySize = encoded.byteLength;
      if (encoded.byteLength > maxBytes) break;
      best = encoded;
    }
    result = { id, bytes: best, size: best?.byteLength ?? lowestQualitySize, failed: false };
  } catch {
    result = { id, bytes: null, size: 0, failed: true };
  }
  self.postMessage(result);
});
