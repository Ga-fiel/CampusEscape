// 精简第一人称控制器：走 / 跑 / 蹲 / 跳 / 蹲下钻低洞。
// 相比原项目 player.js 砍掉了武器、抓钩、滑铲、墙跳、空中冲刺。
import * as THREE from '../vendor/three/three.module.js';
import { makeBody } from './physics.js';
import { clamp } from './util.js';

const G = 26;
const WALK = 3.3, RUN = 5.6, CROUCH_SPEED = 1.85;
const JUMP = 7.6;               // 约 1.1m 起跳高度
const STAND_H = 1.75;
const CROUCH_H = 0.72;          // 低于课桌(0.74)，蹲下才真的藏得住
const EYE_STAND = 1.58, EYE_CROUCH = 0.5;
const ACCEL = 13;

export class Player {
  constructor(camera, world, start) {
    this.camera = camera;
    this.world = world;
    this.spawn = start.clone();
    this.body = makeBody(start.clone(), 0.34, STAND_H, 0.55);
    this.yaw = 0;
    this.pitch = 0;
    this.crouching = false;
    this.eyeH = EYE_STAND;
    this.bobT = 0;
    this.jumpBuf = 0;
    this.startYaw = 0;
    this.sitting = false;
    this.seatExit = null;
    this.climbing = null;
  }

  climbTo(destination, clearance = 0.45, duration = 0.55) {
    if (this.climbing || this.sitting) return false;
    this.climbing = { from: this.body.pos.clone(), to: destination.clone(), clearance, duration, elapsed: 0 };
    this.body.vel.set(0, 0, 0);
    this.jumpBuf = 0;
    return true;
  }

  sitAt(position, yaw) {
    const seat = position.position || position;
    this.seatExit = this.body.pos.clone();
    this.body.pos.copy(seat);
    this.body.vel.set(0, 0, 0);
    this.sitting = true;
    this.crouching = false;
    this.body.height = STAND_H;
    this.eyeH = EYE_CROUCH + 0.55;
    this.camera.position.set(seat.x, seat.y + this.eyeH, seat.z);
    this.jumpBuf = 0;
  }

  teleport(pos, yaw = 0) {
    this.climbing = null;
    this.sitting = false;
    this.seatExit = null;
    this.body.pos.copy(pos);
    this.body.vel.set(0, 0, 0);
    this.body.height = STAND_H;
    this.crouching = false;
    this.eyeH = EYE_STAND;
    this.yaw = yaw;
    this.startYaw = yaw;
  }

  get eye() {
    return new THREE.Vector3(
      this.body.pos.x,
      this.body.pos.y + this.eyeH,
      this.body.pos.z
    );
  }

  // 脚步声的传播半径（米）。NPC 的"听声音回头"用这个值判距离。
  // 静止 0（完全没声）、蹲行 2（几乎是爬）、走 6、跑 11。
  // 注意用实际速度判，不是按键：贴墙走不动的时候也不该发出脚步声，
  // 否则玩家会听到"我没动但他回头了"。
  get noiseRadius() {
    const speed = Math.hypot(this.body.vel.x, this.body.vel.z);
    if (speed < 0.4) return 0;
    if (this.crouching) return 2;
    return speed > WALK + 0.5 ? 11 : 6;
  }

  update(dt, input) {
    const b = this.body;

    // ---- 视角 ----
    this.yaw -= input.mouseDX * 0.0023;
    this.pitch = clamp(this.pitch - input.mouseDY * 0.0023, -1.35, 1.35);

    if (this.climbing) {
      const climb = this.climbing;
      climb.elapsed += dt;
      const t = Math.min(climb.elapsed / climb.duration, 1);
      const ease = t * t * (3 - 2 * t);
      b.pos.lerpVectors(climb.from, climb.to, ease);
      b.pos.y += Math.sin(Math.PI * t) * climb.clearance;
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(this.pitch - Math.sin(Math.PI * t) * 0.17, this.yaw, 0);
      this.camera.position.set(b.pos.x, b.pos.y + this.eyeH, b.pos.z);
      if (t === 1) this.climbing = null;
      return;
    }

    if (this.sitting) {
      if (input.forward || input.back || input.left || input.right || input.jump) {
        this.sitting = false;
        if (this.seatExit) b.pos.copy(this.seatExit);
        this.seatExit = null;
        b.vel.set(0, 0, 0);
      } else {
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.set(this.pitch, this.yaw, 0);
        this.camera.position.set(b.pos.x, b.pos.y + this.eyeH, b.pos.z);
        return;
      }
    }

    // ---- 蹲 / 起 ----
    if (input.crouch) {
      this.crouching = true;
      b.height = CROUCH_H;
    } else if (this.crouching) {
      b.height = STAND_H;
      if (this.world.overlapsBody(b)) b.height = CROUCH_H;  // 头顶有东西，站不起来
      else this.crouching = false;
    }
    const wantEye = this.crouching ? EYE_CROUCH : EYE_STAND;
    this.eyeH += (wantEye - this.eyeH) * Math.min(1, dt * 14);

    // ---- 水平移动 ----
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);

    let wx = 0, wz = 0;
    if (input.forward) { wx += fx; wz += fz; }
    if (input.back) { wx -= fx; wz -= fz; }
    if (input.right) { wx += rx; wz += rz; }
    if (input.left) { wx -= rx; wz -= rz; }
    const wl = Math.hypot(wx, wz);
    if (wl > 0.001) { wx /= wl; wz /= wl; }

    const speed = this.crouching ? CROUCH_SPEED : (input.run ? RUN : WALK);
    const k = 1 - Math.exp(-ACCEL * dt);
    b.vel.x += (wx * speed - b.vel.x) * k;
    b.vel.z += (wz * speed - b.vel.z) * k;

    // ---- 跳跃（0.15 秒输入缓冲） ----
    if (input.jump) { this.jumpBuf = 0.15; input.jump = false; }
    else if (this.jumpBuf > 0) this.jumpBuf -= dt;
    if (this.jumpBuf > 0 && b.onGround) {
      b.vel.y = JUMP;
      b.onGround = false;
      this.jumpBuf = 0;
    }

    // ---- 重力 + 碰撞 ----
    b.vel.y -= G * dt;
    this.world.moveBody(b, dt);
    if (b.pos.y < -30) this.teleport(this.spawn, this.startYaw);

    // ---- 相机 ----
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, 0);

    const sp = Math.hypot(b.vel.x, b.vel.z);
    if (sp > 0.4 && b.onGround) this.bobT += dt * sp * 2.4;
    const bob = Math.sin(this.bobT) * Math.min(0.03, sp * 0.0055);

    this.camera.position.set(b.pos.x, b.pos.y + this.eyeH + bob, b.pos.z);

  }
}
