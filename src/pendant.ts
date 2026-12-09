import type { Vec2 } from "./config";

// 펜던트를 질량 1인 물체로 보고 계산한다. 위치 단위는 펜던트 반지름이다.
// 원본처럼 손에 쥐고 흔드는 장난감이라 펜던트는 돌지 않고 위치만 움직인다.

/** 잡은 점을 손가락 위치로 끌어당기는 용수철. 손가락 움직임을 부드럽게 해 실에 튀는 힘이 걸리지 않게 한다. */
const GRAB_STIFFNESS = 900;
const GRAB_DAMPING = 40;
/** 손을 놓았을 때 화면 가운데로 돌아오는 용수철. 덜 감쇠시켜 한두 번 출렁이게 한다. */
const HOME_STIFFNESS = 140;
const HOME_DAMPING = 7;

/** 손가락이 처음 잡은 점과 펜던트 중심 사이 거리, 그리고 지금 손가락 위치 */
type Grab = { offsetX: number; offsetY: number; targetX: number; targetY: number };

/** 화면 위 펜던트의 위치. 손가락이 잡은 점을 용수철로 끌어 움직인다. */
export class Pendant {
  x = 0;
  y = 0;
  private vx = 0;
  private vy = 0;
  private accelX = 0;
  private accelY = 0;
  private grab: Grab | null = null;

  startGrab(world: Vec2): void {
    this.grab = { offsetX: world.x - this.x, offsetY: world.y - this.y, targetX: world.x, targetY: world.y };
  }

  moveGrab(world: Vec2): void {
    if (!this.grab) return;
    this.grab.targetX = world.x;
    this.grab.targetY = world.y;
  }

  endGrab(): void {
    this.grab = null;
  }

  step(dt: number): void {
    if (this.grab) {
      this.accelX = GRAB_STIFFNESS * (this.grab.targetX - this.grab.offsetX - this.x) - GRAB_DAMPING * this.vx;
      this.accelY = GRAB_STIFFNESS * (this.grab.targetY - this.grab.offsetY - this.y) - GRAB_DAMPING * this.vy;
    } else {
      this.accelX = -HOME_STIFFNESS * this.x - HOME_DAMPING * this.vx;
      this.accelY = -HOME_STIFFNESS * this.y - HOME_DAMPING * this.vy;
    }
    this.vx += this.accelX * dt;
    this.vy += this.accelY * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }

  /** 펜던트 중심의 가속도. 실 계산에 넘겨 관성력을 구한다. */
  acceleration(): Vec2 {
    return { x: this.accelX, y: this.accelY };
  }
}
