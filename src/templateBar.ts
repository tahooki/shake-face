import { TEMPLATES } from "./config";

export type TemplateBar = {
  /** 지금 펜던트에 띄운 템플릿 그림의 버튼을 눌린 상태로 둔다. 올린 그림을 띄우고 있으면 null 이다. */
  setCurrent: (index: number | null) => void;
};

/** 화면 왼쪽의 템플릿 버튼들. 버튼마다 그 템플릿의 작은 그림을 보여 주고, 누르면 onPick 에 템플릿 번호를 넘긴다. */
export function mountTemplateBar(bar: HTMLElement, onPick: (index: number) => void): TemplateBar {
  const buttons = TEMPLATES.map((template, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "template-button";
    button.title = template.name;
    button.setAttribute("aria-label", template.name);
    const thumbnail = document.createElement("img");
    thumbnail.src = template.thumbnail;
    thumbnail.alt = "";
    button.append(thumbnail);
    button.addEventListener("click", () => onPick(index));
    bar.append(button);
    return button;
  });
  return {
    setCurrent: (current) => {
      buttons.forEach((button, index) => button.setAttribute("aria-pressed", String(index === current)));
    },
  };
}
