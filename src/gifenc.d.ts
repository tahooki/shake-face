// gifenc 는 타입 선언을 함께 내지 않아서, 이 프로젝트가 쓰는 함수만 선언한다.
declare module "gifenc" {
  /** [r, g, b] 색 목록. 256개까지 쓸 수 있다. */
  export type Palette = number[][];

  export function quantize(rgba: Uint8Array | Uint8ClampedArray, maxColors: number): Palette;
  export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, palette: Palette): Uint8Array;

  export function GIFEncoder(): {
    /** palette 를 주지 않은 장은 첫 장의 팔레트를 쓴다. delay 는 ms 다. */
    writeFrame(index: Uint8Array, width: number, height: number, options?: { palette?: Palette; delay?: number }): void;
    finish(): void;
    bytes(): Uint8Array<ArrayBuffer>;
  };
}
