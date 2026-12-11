import type { ImageFrame, Vec2 } from "./config";
import type { Pendant } from "./pendant";
import type { Thread } from "./thread";

/** 그림이 원을 다 덮지 못할 때 보이는 바탕색. 기본 그림의 바탕색과 같아서 기본 그림을 옮기거나 줄여도 경계가 보이지 않는다. */
const CARD_FALLBACK = "#ffffff";
/** 기본 그림의 선과 같은 색 */
const THREAD_COLOR = "#0b0a09";
/** 펜던트 고리 중심 (펜던트 좌표계) */
const LOOP_CENTER_Y = -1.115;
/** 은색 케이스 바깥 테두리의 반지름 (펜던트 반지름 단위) */
const CASE_OUTER_RADIUS = 1.07;
/** 펜던트 반지름의 하한(화면 px). 편집 패널이 화면을 거의 다 덮어도 반지름이 0이나 음수가 되어 그리기와 중력 계산이 깨지지 않게 한다. */
const MIN_RADIUS_PX = 40;
/** 편집 모드 고정점 손잡이 크기(화면 px). 손가락으로 잡기 쉽도록 잡히는 범위는 그린 원보다 넓게 둔다. */
const HANDLE_RADIUS_PX = 9;
const HANDLE_ACTIVE_RADIUS_PX = 12;
const HANDLE_REACH_PX = 26;
/** 실 위 조절점 크기(화면 px). 고정점 손잡이와 구별되게 작게 그린다. 잡히는 범위는 고정점과 같다. */
const CONTROL_RADIUS_PX = 5;
const CONTROL_ACTIVE_RADIUS_PX = 8;
/** 손잡이 밖에서 실 가장자리로부터 이만큼 안을 누르면 그 자리에 조절점을 더해 끈다(화면 px). */
const THREAD_REACH_PX = 12;
const HANDLE_COLOR = "#2f2b26";
/** 손잡이 불투명도. 손잡이 밑의 실 끝이 비쳐 보여 고정점의 정확한 자리를 알 수 있게 한다. */
const HANDLE_OPACITY = 0.5;
/** 고르지 않은 실의 끝 손잡이 불투명도. 고른 실의 손잡이와 구별되게 더 옅게 그린다. */
const OTHER_HANDLE_OPACITY = 0.3;
/** 풀린 끝 손잡이 테두리의 점선 길이와 간격(화면 px) */
const LOOSE_DASH_PX = [3, 3];
/** GIF 정사각형의 반변 (펜던트 반지름 단위). 고리와 아래로 진 그림자까지 들어간다. */
const CAPTURE_HALF = 1.5;
/** GIF 영역 가운데를 펜던트 가운데보다 이만큼 아래에 둔다. 그림자가 아래로 지기 때문이다. */
const CAPTURE_DROP = 0.05;
/**
 * GIF 안에서 펜던트가 가운데에서 벗어날 수 있는 거리. 이만큼은 흔드는 움직임이 보이고,
 * 더 멀리 가면 GIF 영역이 따라가 펜던트가 잘리지 않는다.
 */
const CAPTURE_ROOM = 0.2;

/** 편집 모드에서 누른 실 손잡이. thread 는 실 번호, handle 은 그 실의 손잡이 번호(Thread.handles 참고)다. */
export type HandlePick = { thread: number; handle: number };

/** 펜던트, 그림, 실, 투명 케이스를 캔버스에 그린다. 그림 단위는 펜던트 반지름이다. */
export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private width = 0;
  private height = 0;
  private radius = 0;
  private centerX = 0;
  private centerY = 0;
  private card: HTMLCanvasElement | null = null;
  private image: ImageBitmap | null = null;
  private frame: ImageFrame = { x: 0, y: 0, scale: 1 };

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D를 쓸 수 없습니다.");
    this.ctx = ctx;
  }

  /** 화면에 그린 펜던트 안쪽 원의 반지름 (CSS px) */
  get pendantRadius(): number {
    return this.radius;
  }

  /**
   * 캔버스 크기에 맞춰 펜던트 자리와 크기를 정한다. bottomInset 은 화면 아래를 덮은 패널의 높이(px)이고,
   * leftInset 은 화면 왼쪽에 선 패널의 오른쪽 끝(px)이다. 펜던트는 화면 가운데에 두고,
   * 그 자리가 왼쪽 패널과 겹치면 패널 오른쪽 빈자리의 가운데로 옮겨 그 폭에 맞게 줄인다.
   */
  resize(bottomInset: number, leftInset: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * this.dpr);
    this.canvas.height = Math.round(rect.height * this.dpr);
    const usableHeight = this.height - bottomInset;
    this.radius = Math.min(this.width * 0.42, usableHeight * 0.34);
    this.centerX = this.width / 2;
    if (this.centerX - this.radius * CASE_OUTER_RADIUS < leftInset) {
      const usableWidth = this.width - leftInset;
      this.radius = Math.min(usableWidth * 0.42, usableHeight * 0.34);
      this.centerX = leftInset + usableWidth / 2;
    }
    this.radius = Math.max(this.radius, MIN_RADIUS_PX);
    this.centerY = usableHeight * 0.48;
    this.buildCard();
  }

  /** 카드에 그릴 그림을 바꾼다. 앞 그림은 더 쓰지 않으므로 메모리를 돌려준다. */
  setImage(image: ImageBitmap): void {
    this.image?.close();
    this.image = image;
    this.buildCard();
  }

  /** 그림의 자리와 크기를 바꾼다. */
  setImageFrame(frame: ImageFrame): void {
    this.frame = { ...frame };
    this.buildCard();
  }

  /** 그림 크기가 scale 일 때 그림의 반폭과 반높이 (펜던트 반지름 단위). 그림이 없으면 원 크기로 본다. */
  imageHalfSize(scale: number): Vec2 {
    if (!this.image) return { x: scale, y: scale };
    const shorter = Math.min(this.image.width, this.image.height);
    return { x: (scale * this.image.width) / shorter, y: (scale * this.image.height) / shorter };
  }

  /** 화면 좌표를 펜던트 반지름 단위의 위치로 바꾼다. 원점은 펜던트가 쉬는 자리다. */
  toWorld(clientX: number, clientY: number): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.centerX) / this.radius,
      y: (clientY - rect.top - this.centerY) / this.radius,
    };
  }

  /**
   * GIF 한 장을 size px 정사각형 캔버스에 그린다. 바탕은 부르는 쪽이 먼저 깐다.
   * 화면과 따로 그리므로 창이 좁아 펜던트가 화면 밖으로 나가도 GIF 에서는 잘리지 않는다.
   */
  drawCapture(target: CanvasRenderingContext2D, size: number, pendant: Pendant, threads: Thread[]): void {
    const room = (offset: number) => Math.min(CAPTURE_ROOM, Math.max(-CAPTURE_ROOM, offset));
    const scale = size / (2 * CAPTURE_HALF);
    target.save();
    target.translate(size / 2 + room(pendant.x) * scale, size / 2 + (room(pendant.y) - CAPTURE_DROP) * scale);
    target.scale(scale, scale);
    // 화면 크기로 만든 그림을 작게 줄여 그리므로 부드럽게 줄인다.
    target.imageSmoothingQuality = "high";
    this.drawPendant(target, scale, threads);
    target.restore();
  }

  /**
   * 편집 모드에서 화면 좌표에 가장 가까운 실 손잡이를 찾는다. 보이는 손잡이만 고른다(visibleHandles 참고).
   * 잡히는 범위 안에 없으면 null 이다.
   */
  pickHandle(clientX: number, clientY: number, pendant: Pendant, threads: Thread[], selected: number): HandlePick | null {
    const world = this.toWorld(clientX, clientY);
    let picked: HandlePick | null = null;
    let nearest = HANDLE_REACH_PX / this.radius;
    threads.forEach((thread, index) => {
      for (const { point, handle } of visibleHandles(thread, index === selected)) {
        const distance = Math.hypot(world.x - pendant.x - point.x, world.y - pendant.y - point.y);
        if (distance <= nearest) {
          nearest = distance;
          picked = { thread: index, handle };
        }
      }
    });
    return picked;
  }

  /** 편집 모드에서 화면 좌표가 닿은 실의 번호. 여러 실에 닿으면 가장 가까운 실이고, 실 위가 아니면 null 이다. */
  touchedThread(clientX: number, clientY: number, pendant: Pendant, threads: Thread[]): number | null {
    const world = this.toWorld(clientX, clientY);
    const local = { x: world.x - pendant.x, y: world.y - pendant.y };
    let touched: number | null = null;
    let nearest = Infinity;
    threads.forEach((thread, index) => {
      // 실 가장자리에서 잰 거리라 굵기가 다른 실끼리도 손가락에 가까운 쪽을 고른다.
      const distance = thread.distanceTo(local) - thread.thickness / 2;
      if (distance <= THREAD_REACH_PX / this.radius && distance < nearest) {
        nearest = distance;
        touched = index;
      }
    });
    return touched;
  }

  /** editing 이면 실 손잡이를 그린다. selected 는 편집 패널이 바꾸는 실 번호이고, active 는 끌고 있는 손잡이다. */
  draw(pendant: Pendant, threads: Thread[], editing: boolean, selected: number, active: HandlePick | null): void {
    const { ctx } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    ctx.save();
    ctx.translate(this.centerX + pendant.x * this.radius, this.centerY + pendant.y * this.radius);
    ctx.scale(this.radius, this.radius);
    this.drawPendant(ctx, this.radius * this.dpr, threads);
    if (editing) this.drawHandles(threads, selected, active);
    ctx.restore();
  }

  /** 펜던트 가운데를 원점, 반지름을 1로 맞춘 ctx 에 펜던트를 그린다. pixels 는 반지름 1이 차지하는 캔버스 px 이다. */
  private drawPendant(ctx: CanvasRenderingContext2D, pixels: number, threads: Thread[]): void {
    this.drawShadow(ctx, pixels);
    this.drawLoop(ctx);
    this.drawBody(ctx);
    if (this.card) ctx.drawImage(this.card, -1, -1, 2, 2);
    for (const thread of threads) this.drawThread(ctx, thread);
    this.drawGlass(ctx);
  }

  private buildCard(): void {
    if (this.radius === 0) return;
    const size = Math.ceil(2 * this.radius * this.dpr);
    // 그림을 옮기거나 키우는 동안 계속 다시 그리므로 크기가 같으면 캔버스를 다시 쓴다.
    let card = this.card;
    if (!card || card.width !== size) {
      card = document.createElement("canvas");
      card.width = size;
      card.height = size;
      this.card = card;
    }
    const c = card.getContext("2d");
    if (!c) return;
    c.save();
    c.clearRect(0, 0, size, size);
    c.beginPath();
    c.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = CARD_FALLBACK;
    c.fillRect(0, 0, size, size);
    this.drawFramedImage(c, size);
    // 케이스 벽 가까이가 살짝 어두워 보이게 한다.
    const shade = c.createRadialGradient(size / 2, size / 2, size * 0.36, size / 2, size / 2, size / 2);
    shade.addColorStop(0, "rgba(60, 45, 30, 0)");
    shade.addColorStop(0.8, "rgba(60, 45, 30, 0.05)");
    shade.addColorStop(1, "rgba(60, 45, 30, 0.24)");
    c.fillStyle = shade;
    c.fillRect(0, 0, size, size);
    c.restore();
  }

  /**
   * 원 안에 보이는 그림을 size px 정사각형에 그린다. 그림이 덮지 않는 자리와 원 밖은 바탕색으로 칠한다.
   * 공유 링크에 넣을 그림을 만들 때 쓴다. 원 밖을 한 색으로 칠해 두면 압축한 파일이 작아진다.
   */
  drawCircleImage(context: CanvasRenderingContext2D, size: number): void {
    context.fillStyle = CARD_FALLBACK;
    context.fillRect(0, 0, size, size);
    context.save();
    context.beginPath();
    context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    context.clip();
    this.drawFramedImage(context, size);
    context.restore();
  }

  /** 그림을 정해 둔 자리와 크기로 그린다. size 는 원 지름(px)이다. */
  private drawFramedImage(c: CanvasRenderingContext2D, size: number): void {
    if (!this.image) return;
    // frame.scale 이 1이면 짧은 변을 원 지름에 맞춰 원을 꽉 채운다.
    const scale = (size / Math.min(this.image.width, this.image.height)) * this.frame.scale;
    const drawWidth = this.image.width * scale;
    const drawHeight = this.image.height * scale;
    const centerX = (size / 2) * (1 + this.frame.x);
    const centerY = (size / 2) * (1 + this.frame.y);
    c.imageSmoothingQuality = "high";
    c.drawImage(this.image, centerX - drawWidth / 2, centerY - drawHeight / 2, drawWidth, drawHeight);
  }

  /** 그림자 흐림과 거리는 변환을 받지 않아 캔버스 px 로 정한다. */
  private drawShadow(ctx: CanvasRenderingContext2D, pixels: number): void {
    ctx.save();
    ctx.shadowColor = "rgba(45, 38, 30, 0.28)";
    ctx.shadowBlur = 0.22 * pixels;
    ctx.shadowOffsetX = 0.035 * pixels;
    ctx.shadowOffsetY = 0.09 * pixels;
    ctx.fillStyle = "#dcdfe2";
    ctx.beginPath();
    ctx.arc(0, 0, CASE_OUTER_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawLoop(ctx: CanvasRenderingContext2D): void {
    ctx.beginPath();
    ctx.arc(0, LOOP_CENTER_Y, 0.066, 0, Math.PI * 2);
    ctx.lineWidth = 0.042;
    ctx.strokeStyle = "rgba(206, 210, 214, 0.95)";
    ctx.stroke();
    ctx.lineWidth = 0.006;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.18)";
    for (const ringRadius of [0.045, 0.087]) {
      ctx.beginPath();
      ctx.arc(0, LOOP_CENTER_Y, ringRadius, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private drawBody(ctx: CanvasRenderingContext2D): void {
    const body = ctx.createLinearGradient(-1, -1, 1, 1);
    body.addColorStop(0, "#eef0f2");
    body.addColorStop(1, "#c6cbd0");
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(0, 0, CASE_OUTER_RADIUS, 0, Math.PI * 2);
    ctx.fill();
  }

  /** 실을 그림의 잉크 선처럼 그리고, 옅은 그림자와 가는 반사광으로 판 위에 놓인 실처럼 보이게 한다. */
  private drawThread(ctx: CanvasRenderingContext2D, thread: Thread): void {
    const width = thread.thickness;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // 빛은 화면 왼쪽 위에서 오므로 그림자는 오른쪽 아래, 반사광은 왼쪽 위로 비킨다.
    this.traceThread(ctx, thread, { x: 0.2 * width, y: 0.4 * width });
    ctx.lineWidth = width * 1.15;
    ctx.strokeStyle = "rgba(40, 30, 20, 0.2)";
    ctx.stroke();

    this.traceThread(ctx, thread, { x: 0, y: 0 });
    ctx.lineWidth = width;
    ctx.strokeStyle = THREAD_COLOR;
    ctx.stroke();

    this.traceThread(ctx, thread, { x: -0.17 * width, y: -0.2 * width });
    ctx.lineWidth = width * 0.25;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.13)";
    ctx.stroke();
    ctx.restore();
  }

  /** 계산 점 사이의 중간점을 이어 각진 곳 없는 곡선 경로를 만든다. 계산 점이 곡선의 조절점이 된다. */
  private traceThread(ctx: CanvasRenderingContext2D, thread: Thread, offset: Vec2): void {
    const { xs, ys, count } = thread;
    ctx.beginPath();
    ctx.moveTo(xs[0] + offset.x, ys[0] + offset.y);
    for (let i = 1; i < count - 1; i++) {
      const midX = (xs[i] + xs[i + 1]) / 2;
      const midY = (ys[i] + ys[i + 1]) / 2;
      ctx.quadraticCurveTo(xs[i] + offset.x, ys[i] + offset.y, midX + offset.x, midY + offset.y);
    }
    ctx.lineTo(xs[count - 1] + offset.x, ys[count - 1] + offset.y);
  }

  private drawGlass(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.clip();
    const sheen = ctx.createLinearGradient(-1, -1, 0.6, 0.6);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.28)");
    sheen.addColorStop(0.42, "rgba(255, 255, 255, 0.06)");
    sheen.addColorStop(0.5, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();

    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
    ctx.lineWidth = 0.024;
    ctx.beginPath();
    ctx.arc(0, 0, 0.9, Math.PI * 1.12, Math.PI * 1.36);
    ctx.stroke();

    const rim = ctx.createLinearGradient(-1, -1, 1, 1);
    rim.addColorStop(0, "rgba(255, 255, 255, 0.95)");
    rim.addColorStop(0.5, "rgba(205, 209, 214, 0.9)");
    rim.addColorStop(1, "rgba(150, 156, 163, 0.95)");
    ctx.strokeStyle = rim;
    ctx.lineWidth = 0.07;
    ctx.beginPath();
    ctx.arc(0, 0, 1.035, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 0.008;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.2)";
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(0, 0, 0, 0.16)";
    ctx.beginPath();
    ctx.arc(0, 0, CASE_OUTER_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
  }

  /**
   * 실 양 끝과 실 위 조절점에 끌 수 있는 손잡이를 그린다(visibleHandles 참고). 끝은 크게, 조절점은 작게 그리고,
   * 풀린 끝은 테두리를 점선으로 그린다. 고르지 않은 실의 손잡이는 더 옅게 그린다. 크기는 펜던트 크기와 상관없이 화면 px 로 정한다.
   */
  private drawHandles(threads: Thread[], selected: number, active: HandlePick | null): void {
    const { ctx } = this;
    const pixel = 1 / this.radius;
    ctx.save();
    threads.forEach((thread, index) => {
      const last = thread.handles().length - 1;
      ctx.globalAlpha = index === selected ? HANDLE_OPACITY : OTHER_HANDLE_OPACITY;
      for (const { point, handle } of visibleHandles(thread, index === selected)) {
        const isEnd = handle === 0 || handle === last;
        const isLoose = (handle === 0 && thread.loose === "start") || (handle === last && thread.loose === "end");
        const isActive = active?.thread === index && active.handle === handle;
        const [restRadius, activeRadius] = isEnd
          ? [HANDLE_RADIUS_PX, HANDLE_ACTIVE_RADIUS_PX]
          : [CONTROL_RADIUS_PX, CONTROL_ACTIVE_RADIUS_PX];
        const radius = (isActive ? activeRadius : restRadius) * pixel;
        ctx.beginPath();
        ctx.arc(point.x, point.y, radius + (isEnd ? 5 : 3) * pixel, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(47, 43, 38, 0.14)";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = (isEnd ? 2.5 : 2) * pixel;
        ctx.strokeStyle = HANDLE_COLOR;
        ctx.setLineDash(isLoose ? LOOSE_DASH_PX.map((length) => length * pixel) : []);
        ctx.stroke();
      }
    });
    ctx.restore();
  }
}

/**
 * 편집 모드에서 보이는 손잡이와 그 번호(Thread.handles 참고). 고른 실은 모든 손잡이를, 다른 실은 양 끝만 보여 준다.
 * 실이 여럿일 때 모든 실의 조절점을 다 보여 주면 점이 너무 많아 어느 실의 점인지 알기 어렵다.
 */
function visibleHandles(thread: Thread, chosen: boolean): Array<{ point: Vec2; handle: number }> {
  const handles = thread.handles().map((point, handle) => ({ point, handle }));
  return chosen ? handles : [handles[0], handles[handles.length - 1]];
}
