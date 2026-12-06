// 精简第一人称控制器：走 / 跑 / 蹲 / 跳 / 蹲下钻低洞。
// 相比原项目 player.js 砍掉了武器、抓钩、滑铲、墙跳、空中冲刺。
import * as THREE from '../../vendor/three/three.module.js';
import { makeBody } from './physics.js';
import { clamp } from './util.js';

const G = 26;
export const PLAYER_RUN_SPEED = 5.6;
const WALK = 3.3, CROUCH_SPEED = 1.85;
const JUMP = 7.6;               // 约 1.1m 起跳高度
const STAND_H = 1.75;
const CROUCH_H = 0.64;          // 给桌斗下方留出 0.03m 净空
const CONTACT_MARGIN = 0.01;   // 将已被物理引擎分离的碰撞面纳入本帧接触检测
const EYE_STAND = 1.58, EYE_CROUCH = 0.5;
const ACCEL = 13;
// 扛着废椅子时的移速倍率（用户要求「身上有椅子时移动速度降低」）。
// 0.62 → 走路 3.3×0.62 ≈ 2.05，跑 5.6×0.62 ≈ 3.47，都比食堂阿姨的 3.3 慢，
// 扛着椅子从她面前过就真的会被追上的感觉。
const CARRY_SLOW = 0.62;
// ---- 跳跃的动静 ----
// 用户 (m11642)：「边跑边跳老师听不到，跳跃加声音，比跑步还大声」。
// 原来 noiseRadius 只看水平速度：原地跳时水平速度是 0，跳着走的那一瞬也不算，
// 于是"连跳赶路"成了完全无声的移动方式 —— 比蹲着爬还安静。
// 现在起跳和落地各响一声，半径比跑步（11）更大。
const JUMP_NOISE = 14;
const JUMP_NOISE_TAKEOFF = 0.5;  // 起跳这一声持续多久（一次跳跃全程约 0.58 秒）
const JUMP_NOISE_LAND = 0.35;    // 落地这一声
// 桶内可水平环视，上下视角仍限制在观察缝附近。
const BIN_PITCH_UP = 0.16;
const BIN_PITCH_DOWN = 0.10;
const BIN_SPEED = 0.85;

export class Player {
  constructor(camera, world, start) {
    // 显式校验：不校验的话，camera 是 undefined 时会在 update() 里
    // 报 "Cannot read properties of undefined (reading 'rotation')"，
    // 完全看不出是参数传错还是缓存里混了旧模块（实测踩过一次）。
    if (!camera || !camera.rotation) {
      throw new Error('Player 需要 THREE.Camera 实例：检查 game.js 里 new Player(R.camera, ...) '
        + '以及 render.js 的 InkRenderer 是否已初始化 this.camera。'
        + '（浏览器里出现多半是缓存了旧版 render.js，Ctrl+Shift+R 强刷。）');
    }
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
    // 躲进垃圾桶里时记下桶的数据（见 enterBin）。null = 没躲。
    this.hiddenIn = null;
    this.stunT = 0;
    // 站在体育课队伍里时的钉子：{ x, y, z, yaw }。null = 没站队。
    // 站队限制站位，躲藏时由垃圾桶的碰撞决定可移动范围。
    this.pinned = null;
    // 站队时按住方向键想走的累计时间（超过 0.4 秒就放开钉子）。
    this.escapeT = 0;
    // 身上有没有扛着大件（废椅子）。game.js 每帧同步，用来降速。
    this.carrying = false;
    // 跳跃动静的剩余时长（秒）。> 0 时 noiseRadius 按 JUMP_NOISE 算。
    // 起跳置 JUMP_NOISE_TAKEOFF、落地置 JUMP_NOISE_LAND，取较大值不叠加。
    this.jumpNoiseT = 0;
    // 上一帧是否在空中，用来识别"刚落地"这一刻。
    this.wasAirborne = false;
    this.hitClassroomDesk = false;
  }

  enterBin(bin) {
    if (this.hiddenIn || this.climbing || this.sitting || bin.tipped || bin.occupied) return false;
    this.hiddenIn = bin;
    bin.occupied = true;
    this.pinned = null;
    this.escapeT = 0;
    this.body.pos.set(bin.x, bin.y, bin.z);
    this.body.vel.set(0, 0, 0);
    this.body.height = CROUCH_H;
    this.body.onGround = true;
    this.crouching = true;
    this.eyeH = bin.eyeY;
    this.yaw = bin.yaw;
    this.pitch = 0;
    this.bobT = 0;
    this.jumpBuf = 0;
    this.jumpNoiseT = 0;
    this.wasAirborne = false;
    return true;
  }

  leaveBin({ force = false } = {}) {
    const bin = this.hiddenIn;
    if (!bin) return false;
    const b = this.body;
    const origin = new THREE.Vector3(bin.x, bin.y + EYE_CROUCH, bin.z);
    const exit = origin.clone();
    const probe = { pos: exit, halfW: b.halfW, height: STAND_H };
    // 优先从桶正面出来，被挡时尝试两侧和背面。
    for (const offset of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
      const yaw = bin.yaw + offset;
      exit.set(bin.x - Math.sin(yaw) * 0.9, bin.y + EYE_CROUCH, bin.z - Math.cos(yaw) * 0.9);
      if (!this.world.hasLineOfSight(origin, exit, box => box === bin.collider)) continue;
      exit.y = bin.y;
      probe.height = STAND_H;
      if (this.world.overlapsBody(probe)) {
        probe.height = CROUCH_H;
        if (this.world.overlapsBody(probe)) continue;
      }
      bin.occupied = false;
      this.hiddenIn = null;
      this.crouching = probe.height === CROUCH_H;
      b.height = probe.height;
      this.eyeH = this.crouching ? EYE_CROUCH : EYE_STAND;
      b.pos.copy(exit);
      b.vel.set(0, 0, 0);
      b.onGround = false;
      return true;
    }
    if (!force) return false;
    // 桶已被掀开，四周受阻时留在原处并保持蹲姿。
    bin.occupied = false;
    this.hiddenIn = null;
    this.eyeH = EYE_CROUCH;
    return true;
  }

  stun(duration) {
    this.stunT = Math.max(this.stunT, duration);
    this.body.vel.x = this.body.vel.z = 0;
    this.jumpBuf = 0;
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

  // 强制站起来（不改位置）。押送 / 剧情演出时用：
  // 蹲着被 NPC 带走，碰撞体高度还是 0.72，走到桌子边上会被顶到桌面上。
  standUp() {
    this.crouching = false;
    this.body.height = STAND_H;
    this.eyeH = EYE_STAND;
  }

  teleport(pos, yaw = 0) {
    this.climbing = null;
    this.sitting = false;
    this.seatExit = null;
    if (this.hiddenIn) this.hiddenIn.occupied = false;
    this.hiddenIn = null;
    this.stunT = 0;
    this.pinned = null;
    // 传送会清掉跳跃动静 —— 否则传送后残留的 14 米噪声会让远处的 NPC
    // 突然"听见"一个根本不存在的声音（探针里表现为传送到操场后
    // 后墙老师隔着半个校园回头）。
    this.jumpNoiseT = 0;
    this.wasAirborne = false;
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
    // 桶内缓慢移动仍属于躲藏，不产生脚步声。
    if (this.hiddenIn) return 0;
    // 跳跃的动静优先于脚步声：起跳 / 落地那一瞬间即使水平速度是 0 也算很响。
    // 用户 (m11642)：「边跑边跳老师听不到，跳跃加声音，比跑步还大声」。
    if (this.jumpNoiseT > 0) return JUMP_NOISE;
    const speed = Math.hypot(this.body.vel.x, this.body.vel.z);
    if (speed < 0.4) return 0;
    if (this.crouching) return 2;
    return speed > WALK + 0.5 ? 11 : 6;
  }

  update(dt, input) {
    const b = this.body;
    this.hitClassroomDesk = false;

    if (this.stunT > 0) {
      this.stunT = Math.max(0, this.stunT - dt);
      this.jumpNoiseT = Math.max(0, this.jumpNoiseT - dt);
      input.jump = false;
      if (!this.sitting && !this.climbing && !this.hiddenIn) {
        b.vel.y -= G * dt;
        this.world.moveBody(b, dt);
        this.wasAirborne = !b.onGround;
      }
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(this.pitch, this.yaw, this.stunT * 0.24);
      this.camera.position.set(b.pos.x, b.pos.y + this.eyeH, b.pos.z);
      return;
    }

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

    // 方向键按相机朝向移动，斜向输入保持同样移速。
    const forward = Number(!!input.forward) - Number(!!input.back);
    const right = Number(!!input.right) - Number(!!input.left);
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const length = Math.hypot(forward, right) || 1;
    const wx = (-sin * forward + cos * right) / length;
    const wz = (-cos * forward - sin * right) / length;

    // 桶内只响应方向键，玩家、视点和桶一起移动。
    if (this.hiddenIn) {
      const bin = this.hiddenIn;
      if (forward || right) bin.move(wx * BIN_SPEED * dt, wz * BIN_SPEED * dt);
      input.jump = false;
      this.pitch = clamp(this.pitch, -BIN_PITCH_DOWN, BIN_PITCH_UP);
      b.pos.set(bin.x, bin.y, bin.z);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(this.pitch, this.yaw, 0);
      this.camera.position.set(bin.x, bin.y + bin.eyeY, bin.z);
      return;
    }

    // ---- 站在体育课队伍里：位置钉在格子中心，朝向强制面向老师 ----
    // 允许 ±0.3 米的小幅挪动（被挤一下的感觉）；按住方向键 0.4 秒就自动离队，
    // 免得玩家被永久锁在一个格子里出不来。
    if (this.pinned) {
      const pin = this.pinned;
      const wantsMove = input.forward || input.back || input.left || input.right || input.jump;
      this.escapeT = wantsMove ? (this.escapeT || 0) + dt : 0;
      const drift = Math.hypot(b.pos.x - pin.x, b.pos.z - pin.z);
      if (this.escapeT > 0.4 || drift > 0.3) {
        this.pinned = null;
        this.escapeT = 0;
      } else {
        b.pos.x = pin.x;
        b.pos.z = pin.z;
        b.pos.y = pin.y;
        b.vel.set(0, 0, 0);
        this.yaw = pin.yaw;
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.set(this.pitch, this.yaw, 0);
        this.camera.position.set(pin.x, pin.y + this.eyeH, pin.z);
        return;
      }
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
    // 扛着废椅子时整体降速（CARRY_SLOW）：椅子是翻墙路线的关键道具，
    // 但"扛着大件东西还能跑得一样快"不真实，也让她/老师有抓到的机会。
    const speed = (this.crouching ? CROUCH_SPEED : (input.run ? PLAYER_RUN_SPEED : WALK)) * (this.carrying ? CARRY_SLOW : 1);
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
      // 起跳这一声 —— 比跑步（11 米）更响，见文件头 JUMP_NOISE 的注释。
      this.jumpNoiseT = Math.max(this.jumpNoiseT, JUMP_NOISE_TAKEOFF);
    }

    // ---- 重力 + 碰撞 ----
    b.vel.y -= G * dt;
    this.world.moveBody(b, dt);
    if (b.hitWall || b.hitCeiling || b.landVel < -1) {
      const { x, y, z } = b.pos;
      const { x: nx, z: nz } = b.wallNormal;
      const w = b.halfW;
      const low = {
        x: x - w - (nx > 0 ? CONTACT_MARGIN : 0),
        y: y - (b.landVel < -1 ? CONTACT_MARGIN : 0),
        z: z - w - (nz > 0 ? CONTACT_MARGIN : 0),
      };
      const high = {
        x: x + w + (nx < 0 ? CONTACT_MARGIN : 0),
        y: y + b.height + (b.hitCeiling ? CONTACT_MARGIN : 0),
        z: z + w + (nz < 0 ? CONTACT_MARGIN : 0),
      };
      this.hitClassroomDesk = this.world.query(low, high).some(box => box.data.tag === 'classroom-desk');
    }
    if (b.pos.y < -30) this.teleport(this.spawn, this.startYaw);

    // ---- 落地这一声 ----
    // 从空中回到地面时补一次响。起跳那声覆盖不了整个滞空（一次跳跃约 0.58 秒），
    // 不补的话"跑跳"只有起跳响、落地无声，连跳赶路仍然是"每隔一下有一声"。
    const airborne = !b.onGround;
    if (this.wasAirborne && !airborne) {
      this.jumpNoiseT = Math.max(this.jumpNoiseT, JUMP_NOISE_LAND);
    }
    this.wasAirborne = airborne;
    if (this.jumpNoiseT > 0) this.jumpNoiseT = Math.max(0, this.jumpNoiseT - dt);

    // ---- 相机 ----
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, 0);

    const sp = Math.hypot(b.vel.x, b.vel.z);
    if (sp > 0.4 && b.onGround) this.bobT += dt * sp * 2.4;
    const bob = Math.sin(this.bobT) * Math.min(0.03, sp * 0.0055);

    this.camera.position.set(b.pos.x, b.pos.y + this.eyeH + bob, b.pos.z);

  }
}
