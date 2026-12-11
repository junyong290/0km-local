export const shortest = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const ease = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

// The signed throttle moves along the actor's local -Z. Only steering changes
// yaw, including while stationary or reversing. No state comes from the camera.
export class TravelFrame {
  speed = 0;
  release() {
    this.speed = 0;
  }
  advance(yaw: number, turn: number, throttle: number, dt: number) {
    const clamp = (n: number) => Math.max(-1, Math.min(1, n));
    const delta = clamp(turn) * Math.PI * 0.8 * dt;
    const target = clamp(throttle);
    this.speed += (target - this.speed) * (1 - Math.exp(-(target ? 24 : 32) * dt));
    if (!target && Math.abs(this.speed) < 0.005) this.speed = 0;
    const mid = yaw + delta / 2;
    return {
      yaw: shortest(yaw + delta),
      dx: -Math.sin(mid) * this.speed,
      dz: -Math.cos(mid) * this.speed,
    };
  }
}

export const restingPitch = -0.29;
const returnSeconds = 0.5;
export class RoomHeading {
  body = 0;
  yaw = 0;
  pitch = restingPitch;
  private follow = 0;
  private held = false;
  private remaining = 0;
  private offset = 0;
  private tilt = 0;
  private desiredYaw = 0;
  private desiredPitch = restingPitch;

  reset(yaw: number) {
    this.body = this.follow = this.yaw = yaw;
    this.pitch = restingPitch;
    this.held = false;
    this.remaining = 0;
  }

  hold() {
    this.held = true;
    this.remaining = 0;
    this.desiredYaw = this.yaw;
    this.desiredPitch = this.pitch;
  }

  drag(dx: number, dy: number) {
    if (!this.held) return;
    this.desiredYaw -= dx * 0.005;
    this.desiredPitch = Math.max(-1.08, Math.min(0.54, this.desiredPitch - dy * 0.004));
  }

  release() {
    if (!this.held) return;
    this.held = false;
    this.offset = shortest(this.yaw - this.follow);
    this.tilt = this.pitch - restingPitch;
    this.remaining = returnSeconds;
  }

  advance(target: number, dt: number, reduced: boolean) {
    // Exact solution for two successive first-order filters with a fixed target
    // over this frame. Keep the angles continuous across the +/- pi seam.
    const goal = this.body + shortest(target - this.body);
    const bodyError = this.body - goal;
    const fast = reduced ? 0 : Math.exp(-15 * dt);
    const slow = reduced ? 0 : Math.exp(-8 * dt);
    this.follow = goal + (this.follow - goal) * slow + bodyError * (8 / 7) * (slow - fast);
    this.body = goal + bodyError * fast;
    if (this.held) {
      const gain = reduced ? 1 : 1 - Math.exp(-36 * dt);
      this.yaw += (this.desiredYaw - this.yaw) * gain;
      this.pitch += (this.desiredPitch - this.pitch) * gain;
      return;
    }
    this.remaining = reduced ? 0 : Math.max(0, this.remaining - dt);
    const weight = ease(this.remaining / returnSeconds);
    this.yaw = this.follow + this.offset * weight;
    this.pitch = restingPitch + this.tilt * weight;
  }
}
