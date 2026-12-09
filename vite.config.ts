import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  server: { host: true },
  // AVIF 압축 프로그램은 WebAssembly 파일을 자기 위치에서 찾으므로 미리 묶지 않는다.
  optimizeDeps: { exclude: ["@jsquash/avif"] },
  // 압축 워커가 압축 프로그램을 필요할 때 불러오도록 워커도 ES 모듈로 만든다.
  worker: { format: "es" },
});
