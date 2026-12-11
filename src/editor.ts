import { MAX_IMAGE_SCALE, MAX_THREADS, MIN_IMAGE_SCALE, type Settings, type ThreadShape } from "./config";

type EditorOptions = {
  /** 내려받기 버튼이 주는 그림. 지금 템플릿의 실 자리에 빨간 선을 그린 그림이다. */
  baseImageUrl: () => string;
  /** Length·Thickness 슬라이더가 바꾸는 실의 설정. 편집 모드에서 마지막으로 잡은 실이다. */
  selectedThread: () => ThreadShape;
  /** 고른 실을 지금 놓을 수 있는 길이의 범위. 길이 슬라이더의 양 끝이 된다. */
  lengthRange: () => { min: number; max: number };
  /** 고른 실의 길이나 굵기를 바꿨을 때 */
  onThreadChange: () => void;
  onAddThread: () => void;
  /** 고른 실을 뺀다. */
  onRemoveThread: () => void;
  /** 그림 크기 슬라이더를 움직였을 때. 새 크기를 받는다. */
  onImageScale: (scale: number) => void;
  onReplaceImage: (file: File) => void;
  onUseBaseImage: () => void;
  onResetThread: () => void;
  onDone: () => void;
};

type Slider = {
  input: HTMLInputElement;
  read: () => number;
  apply: (value: number) => void;
};

export type Editor = {
  setOpen: (open: boolean) => void;
  /** 설정값이 밖에서 바뀌었을 때 슬라이더를 맞춘다. */
  refresh: () => void;
  /** 지금 주소를 패널 아래에 보여 준다. 직접 복사하거나 Send 대신 쓸 수 있다. */
  setAddress: (text: string) => void;
  /** 그림을 열거나 저장하지 못했을 때 패널에 알린다. 빈 문자열이면 지운다. */
  setStatus: (text: string) => void;
  /** 링크에 담을 그림의 크기와 한도를 그림 묶음 아래에 보여 준다. 빈 문자열이면 지운다. */
  setShareSize: (text: string) => void;
};

/** 편집 패널의 슬라이더와 버튼을 설정과 동작에 잇는다. 실 손잡이 끌기는 main.ts 에서 처리한다. */
export function mountEditor(settings: Settings, options: EditorOptions): Editor {
  const panel = document.querySelector<HTMLElement>("#editor")!;
  const status = document.querySelector<HTMLElement>("#editor-status")!;
  const shareSize = document.querySelector<HTMLElement>("#share-size")!;
  const addressBox = document.querySelector<HTMLInputElement>("#address-text")!;
  const fileInput = document.querySelector<HTMLInputElement>("#image-input")!;
  const lengthInput = document.querySelector<HTMLInputElement>("#length-input")!;
  const imageScaleInput = document.querySelector<HTMLInputElement>("#image-scale-input")!;
  const addThreadButton = document.querySelector<HTMLButtonElement>("#thread-add")!;
  const removeThreadButton = document.querySelector<HTMLButtonElement>("#thread-remove")!;
  const downloadLink = document.querySelector<HTMLAnchorElement>("#image-download")!;
  // 크기는 배율이라 슬라이더는 log2 값으로 움직인다. 줄일 때와 키울 때 같은 거리를 끌면 같은 비율로 바뀐다.
  imageScaleInput.min = String(Math.log2(MIN_IMAGE_SCALE));
  imageScaleInput.max = String(Math.log2(MAX_IMAGE_SCALE));
  const sliders: Slider[] = [
    {
      input: lengthInput,
      read: () => options.selectedThread().length,
      apply: (v) => {
        options.selectedThread().length = v;
        options.onThreadChange();
      },
    },
    {
      input: document.querySelector<HTMLInputElement>("#thickness-input")!,
      read: () => options.selectedThread().thickness,
      apply: (v) => {
        options.selectedThread().thickness = v;
        options.onThreadChange();
      },
    },
    {
      input: imageScaleInput,
      read: () => Math.log2(settings.image.scale),
      apply: (v) => options.onImageScale(2 ** v),
    },
  ];

  const refresh = (): void => {
    // 고정점을 옮기거나 굵기를 바꾸거나 다른 실을 고르면 놓을 수 있는 길이가 달라지므로 범위부터 맞춘다.
    const range = options.lengthRange();
    lengthInput.min = String(range.min);
    lengthInput.max = String(range.max);
    for (const slider of sliders) {
      slider.input.value = String(slider.read());
    }
    addThreadButton.disabled = settings.threads.length >= MAX_THREADS;
    removeThreadButton.disabled = settings.threads.length <= 1;
    // 템플릿을 바꾸면 내려받을 그림도 바뀐다.
    downloadLink.href = options.baseImageUrl();
  };

  for (const slider of sliders) {
    slider.input.addEventListener("input", () => {
      slider.apply(Number(slider.input.value));
      // 실 길이는 고정점 사이에 놓을 수 있는 범위로, 굵기는 점 수 상한 안으로 맞춰지므로 반영하면서 값이 바뀌었을 수 있다.
      refresh();
    });
  }

  document.querySelector("#image-replace")!.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    // 같은 파일을 다시 골라도 change 가 오도록 비운다.
    fileInput.value = "";
    if (file) options.onReplaceImage(file);
  });
  document.querySelector("#image-reset")!.addEventListener("click", options.onUseBaseImage);
  addThreadButton.addEventListener("click", options.onAddThread);
  removeThreadButton.addEventListener("click", options.onRemoveThread);
  document.querySelector("#thread-reset")!.addEventListener("click", options.onResetThread);
  document.querySelector("#edit-done")!.addEventListener("click", options.onDone);
  refresh();

  // 주소 상자는 늘 지금 주소를 보여 주기만 한다. 고쳐 써도 주소창이 바뀌지 않게 읽기 전용으로 둔다.
  addressBox.addEventListener("focus", () => addressBox.select());
  addressBox.addEventListener("click", () => addressBox.select());
  addressBox.addEventListener("change", () => {
    addressBox.value = addressBox.defaultValue;
  });

  return {
    setOpen: (open) => {
      panel.hidden = !open;
      status.textContent = "";
      refresh();
    },
    refresh,
    setAddress: (text) => {
      addressBox.value = text;
      addressBox.defaultValue = text;
      addressBox.title = text;
      document.querySelector<HTMLAnchorElement>("#address-open")!.href = text;
    },
    setStatus: (text) => {
      status.textContent = text;
    },
    setShareSize: (text) => {
      shareSize.textContent = text;
    },
  };
}
