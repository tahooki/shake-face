/** 도움말 창 언어. 창 위 버튼에는 KO, EN, JP 로 적는다. */
type Language = "ko" | "en" | "ja";

/** index.html 도움말 창의 section data-section 값 */
type SectionKey = "browser" | "image" | "gif" | "motion" | "send";

type HelpText = {
  title: string;
  intro: string;
  sections: Record<SectionKey, { heading: string; paragraphs: string[] }>;
};

/**
 * 개발자가 쓴 짧은 노트처럼 가볍게 쓴다. 화면에 영어로 적힌 이름(Image, Length, Thickness, Zoom)은 그대로 둔다.
 * 제목의 Shake 와 Face 사이는 줄바꿈 없는 공백(\u00a0)이라, 좁은 화면에서 제목이 접혀도 게임 이름은 한 줄에 남는다.
 */
const HELP_TEXT: Record<Language, HelpText> = {
  ko: {
    title: "Shake\u00a0Face 노트",
    intro: "펜던트를 잡고 흔들어 보세요. 코와 입을 그리는 실이 움직여서 흔들 때마다 다른 표정이 나와요.",
    sections: {
      browser: {
        heading: "브라우저에서만 돌아가요",
        paragraphs: ["서버 없이 만들었어요. 직접 넣은 그림이나 사진은 어디에도 올라가지 않고 이 브라우저에만 저장돼요."],
      },
      image: {
        heading: "내 그림으로 바꾸기",
        paragraphs: [
          "아래 연필 버튼을 누르고 Image 옆 사진 버튼으로 그림을 골라요.",
          "움직일 선만 빨간색으로 그려서 올리면 그 선이 그대로 실이 돼요. 빨간 선은 네 개까지 그릴 수 있고 선마다 실이 하나씩 생겨요. 선은 한 획으로, 양 끝이 떨어지게 그려요. Image 줄의 내려받기 버튼으로 받는 기본 그림에는 실 자리가 빨간 선으로 그려져 있어요. AI로 그릴 때는 '정사각형에 흰 바탕, 검은 선으로 그려 줘. 흔들릴 선 하나만 검은 선과 같은 굵기의 빨간 선으로 그려 줘'라고 하면 돼요.",
          "실 위의 점을 끌면 실이 휘어요. 점이 없는 데는 실을 그냥 끌면 되고, 점을 두 번 누르면 지워져요.",
          "양 끝의 큰 점을 끌면 실이 붙는 자리가 바뀌어요. 큰 점을 두 번 누르면 그쪽 끝이 풀려서 실과 같이 움직이고, 다시 두 번 누르면 그 자리에 붙어요. 한쪽 끝은 늘 붙어 있어야 해요.",
          "Thread 옆 + 버튼으로 실을 더하고, 휴지통 버튼으로 마지막에 만진 실을 빼요. Length와 Thickness도 마지막에 만진 실의 길이와 굵기를 바꿔요.",
        ],
      },
      gif: {
        heading: "영상·GIF로 남기기",
        paragraphs: [
          "녹화 버튼을 누르고 펜던트를 잡아 흔들기 시작하면 그때부터 5초 동안 MP4 영상으로 녹화돼요. 다 만들어지면 저장하거나 바로 공유할 수 있어요.",
          "GIF로 받으려면 연필 버튼을 누르고 Recording에서 GIF를 골라요. 영상을 만들 수 없는 브라우저에서는 GIF로만 녹화돼요.",
        ],
      },
      motion: {
        heading: "폰 흔들기",
        paragraphs: [
          "아래 버튼 줄 맨 왼쪽에 있는데, 휴대폰에서만 보여요. 켜 두면 펜던트를 잡지 않아도 폰을 흔드는 대로 실이 움직여요.",
        ],
      },
      send: {
        heading: "링크로 보내기",
        paragraphs: [
          "오른쪽 위 종이비행기 버튼을 누르면 지금 펜던트가 그대로 링크가 돼요. 링크를 연 사람도 같은 그림과 실로 바로 흔들어 볼 수 있어요.",
          "서버가 없다 보니 그림을 링크 안에 통째로 넣었어요. 그래서 링크가 수십만 자까지 길어지고, SNS나 메신저로 보내면 잘리거나 안 열리기 쉬워요.",
        ],
      },
    },
  },
  en: {
    title: "Shake\u00a0Face notes",
    intro: "Grab the pendant and shake it. The thread that draws the nose and mouth slides around, and you get a different face every time.",
    sections: {
      browser: {
        heading: "Browser only",
        paragraphs: ["I built this without a server, so pictures you add never get uploaded. They stay in this browser."],
      },
      image: {
        heading: "Use your own picture",
        paragraphs: [
          "Tap the pencil at the bottom, then the photo button next to Image to pick a picture.",
          'Draw the part you want to wiggle as one red line and upload the picture. The red line turns into the thread. You can draw up to four red lines, and each one becomes its own thread. Keep each one stroke with two separate ends. The base picture from the download button in the Image row has the thread drawn as a red line. To make one with AI, ask for something like "A square black line drawing on white. Draw only the line that should wiggle in red, as thick as the black lines."',
          "Drag the dots on the thread to bend it. Between dots, just grab the thread. Tap a dot twice to remove it.",
          "The bigger dots at either end move where the thread is pinned. Tap one twice and that end comes loose and slides with the thread. Tap it twice again to pin it where it is. One end always stays pinned.",
          "The + next to Thread adds a thread, and the trash button removes the one you touched last. Length and Thickness change that thread too.",
        ],
      },
      gif: {
        heading: "Record a video or GIF",
        paragraphs: [
          "Press the record button, then grab the pendant and shake. Recording starts right then and runs for 5 seconds as an MP4 video. When it's done, save it or share it.",
          "For a GIF, tap the pencil and pick GIF under Recording. Browsers that can't make videos record GIFs only.",
        ],
      },
      motion: {
        heading: "Shake your phone",
        paragraphs: [
          "The leftmost button at the bottom only shows up on phones. Turn it on and the thread follows the phone, so you don't have to hold the pendant.",
        ],
      },
      send: {
        heading: "Send a link",
        paragraphs: [
          "The paper plane at the top right turns your pendant into a link. Whoever opens it gets the same picture and thread to shake.",
          "With no server, the picture has to ride inside the link, so the link can grow to hundreds of thousands of characters. Social apps and messengers tend to cut it off or refuse to open it.",
        ],
      },
    },
  },
  ja: {
    title: "Shake\u00a0Face メモ",
    intro: "ペンダントをつかんで振ってみてください。鼻と口を描いている糸が動いて、振るたびに違う顔になります。",
    sections: {
      browser: {
        heading: "ブラウザの中だけで動きます",
        paragraphs: ["サーバーなしで作りました。自分で入れた絵や写真はどこにもアップロードされず、このブラウザにだけ保存されます。"],
      },
      image: {
        heading: "自分の絵に変える",
        paragraphs: [
          "下の鉛筆ボタンを押して、Image の横の写真ボタンから画像を選びます。",
          "動かしたい線だけを赤で描いてアップロードすると、その線がそのまま糸になります。赤い線は4本まで描けて、1本ごとに糸が1本できます。線は一筆で、両端を離して描いてください。Image の行のダウンロードボタンで保存できる基本の絵には、糸の位置が赤い線で描かれています。AIで描くなら「正方形、白い背景に黒い線で描いて。揺れる線1本だけ、黒い線と同じ太さの赤い線で描いて」と頼めばOKです。",
          "糸の上の点をドラッグすると糸が曲がります。点がないところは糸をそのままドラッグすればよくて、点を2回タップすると消えます。",
          "両端の大きい点をドラッグすると、糸を留める位置が変わります。大きい点を2回タップするとその端が外れて糸と一緒に動き、もう一度2回タップするとその場所に留まります。片方の端はいつも留まっています。",
          "Thread の横の + ボタンで糸を足し、ゴミ箱ボタンで最後に触った糸を消します。Length と Thickness も最後に触った糸の長さと太さを変えます。",
        ],
      },
      gif: {
        heading: "動画・GIFで残す",
        paragraphs: [
          "録画ボタンを押してからペンダントをつかんで振ると、そこから5秒間MP4動画で録画します。できたら保存もシェアもできます。",
          "GIFにしたいときは鉛筆ボタンを押して、Recording で GIF を選びます。動画を作れないブラウザではGIFだけで録画します。",
        ],
      },
      motion: {
        heading: "スマホを振る",
        paragraphs: [
          "下のボタン列の一番左にあるボタンで、スマホでだけ表示されます。オンにすると、ペンダントをつかまなくてもスマホを振るだけで糸が動きます。",
        ],
      },
      send: {
        heading: "リンクで送る",
        paragraphs: [
          "右上の紙飛行機ボタンを押すと、今のペンダントがリンクになります。開いた人も同じ絵と糸ですぐ遊べます。",
          "サーバーがないので、絵はリンクの中にまるごと入れています。そのぶんリンクが数十万文字まで長くなり、SNSやメッセージアプリでは切れたり開けなかったりしがちです。",
        ],
      },
    },
  },
};

type HelpOptions = {
  button: HTMLButtonElement;
  dialog: HTMLDialogElement;
};

/**
 * 왼쪽 위 ? 버튼을 누르면 게임 설명 창을 띄운다.
 * 처음에는 브라우저 언어와 상관없이 영어로 보여 주고, 창 위의 KO·EN·JP 버튼으로 바꾼다.
 */
export function mountHelp({ button, dialog }: HelpOptions): void {
  const title = dialog.querySelector<HTMLElement>(".help-title")!;
  const intro = dialog.querySelector<HTMLElement>(".help-intro")!;
  const sections = [...dialog.querySelectorAll<HTMLElement>("[data-section]")];
  const languageButtons = [...dialog.querySelectorAll<HTMLButtonElement>("[data-language]")];

  function show(language: Language): void {
    const text = HELP_TEXT[language];
    // 같은 한자라도 언어에 맞는 글꼴로 그리도록 창의 언어를 바꾼다.
    dialog.lang = language;
    title.textContent = text.title;
    intro.textContent = text.intro;
    for (const section of sections) {
      const { heading, paragraphs } = text.sections[section.dataset.section as SectionKey];
      section.querySelector("h3")!.textContent = heading;
      const paragraphElements = paragraphs.map((paragraph) => {
        const element = document.createElement("p");
        element.textContent = paragraph;
        return element;
      });
      section.querySelector(".help-text")!.replaceChildren(...paragraphElements);
    }
    for (const languageButton of languageButtons) {
      languageButton.setAttribute("aria-pressed", String(languageButton.dataset.language === language));
    }
  }

  show("en");

  button.addEventListener("click", () => dialog.showModal());
  for (const languageButton of languageButtons) {
    languageButton.addEventListener("click", () => show(languageButton.dataset.language as Language));
  }
  dialog.querySelector("#help-close")!.addEventListener("click", () => dialog.close());
  // 창 안은 머리와 내용이 꽉 채우므로, 창 자신이 눌렸으면 바깥 어두운 곳을 누른 것이다. 그때도 닫는다.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}
