import { ammoLabel, combatMessage, updateMessageLane } from '../ui/exam-notebook.js';
import { createExamStage } from '../presentation/exam-stage.js';
import { EXAM_ARENA, EXAM_DODGE, EXAM_JUMP } from './exam-arena.js';
import { EXAM_FINISHER_LIFT_DURATION, EXAM_RESCUE_BEATS, EXAM_RESCUE_DURATION, counterWindows, nightmareMonologue } from './exam-cinematic-timeline.js';
import { updateExamElite } from './exam-elite.js';
import { projectExamTarget, stampExamShot, updateExamLook } from './exam-look.js';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const ease = t => (1 - Math.cos(Math.PI * clamp(t, 0, 1))) / 2;
const FIRST_BOSS = 120;
const SECOND_BOSS = 240;
const LOCK_BOSS = SECOND_BOSS * 0.10;
const EXAM_MAGAZINE = 24;
const RELOAD_SECONDS = 1.35;
export const TOY_ARRIVAL_LINE = '手中的玩具枪似乎变得更重了';
const RESCUE_HITS = [EXAM_RESCUE_BEATS.releaseHit, ...EXAM_RESCUE_BEATS.combo];
const SECOND_SIZE = 3;
const ARENA = EXAM_ARENA;
const DODGE = EXAM_DODGE;
const JUMP = EXAM_JUMP;
const COUNTER_TIME = 1.25;
function inputAxes(input) {
  return { lateral: Number(!!input.right) - Number(!!input.left), forward: Number(!!input.forward) - Number(!!input.back) };
}
function worldDirection(yaw, { lateral, forward }) {
  const norm = Math.max(1, Math.hypot(lateral, forward));
  return {
    x: (Math.cos(yaw) * lateral - Math.sin(yaw) * forward) / norm,
    z: (-Math.sin(yaw) * lateral - Math.cos(yaw) * forward) / norm,
  };
}
const FOODS = ['chips', 'cookies', 'spicy-snack'];
const FOOD_NAMES = ['薯片 · 护盾', '饼干 · 回血', '辣条 · 狂热'];
const ARRIVAL = {
  '正门': '请假条我都签了。怎么，你还在这儿？',
  '后墙 · 翻墙': '墙是翻过去了。那一页，你翻过去了吗？',
  '后墙 · 狗洞': '钻过铁网了？可你还在这张卷子里。',
};
const ENEMY_WAVE = [
  ['teacher',   15,  0,   1.9, 0.90],
  ['director',  15, -4.45, 1.4, 1.20],
  ['guard',     15,  5.25, 1.9, 1.23],
  ['teacher',   15, -0.85, 2.5, 1.20],
  ['backwall',  30,  5.65, 1.1, 1.12],
  ['backwall',  30, -5.65, 1.4, 1.12],
];
const PAPER_MOVES = ['ring', 'orb', 'fold'];
const BODY_MOVES = ['stomp', 'sweep', 'grab'];
const BANTER = ['就这点能耐吗。', '好熟悉的力量……', '你还是和上次一样，急着交卷。'];
const FIRST_THOUGHTS = {
  wave: '先击退靠近的敌人。',
  ring: '脚下有红圈……先离开这里。',
  orb: '它在追我。趁它靠近前打碎它。',
  fold: '纸浪中间有个缺口，从那里过去。',
};
const HINTS = {
  ring: '注意脚下的红圈，小心别被命中了。',
  orb: '注意集中火力击毁来袭的火球。',
  fold: '卷面合过来了，往留白处走！',
  stomp: '重踏要来了！离开实心圈，留意外扩纸浪。',
  grab: '它伸手来抓了，等落点定住再躲！',
};
const CONTROL_HINT = 'WASD 移动　/　Shift 闪避　/　空格 跳跃　/　右键开镜　/　左键或 F 连发';

export function createFinalExam({ document, renderer, student, inventory, sound, route, previewChapter = 1, previewFinisher = false, directFight = false, onPass, onRevivePrompt = () => {} }) {
  const el = id => document.getElementById('exam-' + id);
  const root = document.getElementById('exam');
  const reviveButton = el('revive');
  const rifle = inventory.has('rifle');
  const hoop = inventory.has('golden-hoop');
  const stage = createExamStage(renderer, student, rifle);
  const arrival = ARRIVAL[route];
  const s = {
    phase: 'intro', chapter: 1, clock: 0, arrivalAge: 0, x: 0, y: 0, z: 3, bx: 0, by: 0,
    bossX: 0, bossZ: 0, zoom: 1, bossScale: 1, yaw: 0, pitch: 0, ads: 0, lookActive: false,
    hp: 100, boss: FIRST_BOSS, maxBoss: FIRST_BOSS, trail: FIRST_BOSS, blot: 0, kick: 0, hit: 0, hurt: 0, hitX: 0, hitY: 1.5, hitZ: 0,
    hard: false, attack: null, progress: 0, tx: 0, tz: 0, radius: 0, side: 0,
    hazard: null, enemies: [], move: 0, windup: 0, recovery: 0, grabMiss: false, lastAttack: null,
    shield: 0, hot: 0, freeze: 0, lives: 3, cooldown: 0, protection: 0, stun: 0,
    defeated: 0, rescueReason: null, shotSerial: 0, shotFX: null,
    ammo: rifle ? EXAM_MAGAZINE : null, magazine: rifle ? EXAM_MAGAZINE : null,
    reloadTime: 0, reloadDuration: RELOAD_SECONDS, thought: '', thoughtTime: 0,
    dodgeTime: 0, dodgeCooldown: 0, dodgeX: 0, dodgeZ: 0, dodgeProtection: 0, perfectDodge: 0,
    feedback: null, feedbackTime: 0, counterCharges: 0, walkAmount: 0, jumpTime: 0, aimTarget: null,
  };
  let next = 0, shot = 0, notice = 0, message = '', feedbackId = 0;
  let dodgeRequest = null;
  let lastAxes = { lateral: 0, forward: 0 };
  let spawnIndex = 0, spawnWait = 0, paperIndex = 0, bodyIndex = 0;
  let recoveryTime = 0, recoveryLength = 0;
  let banterAt = 0, banterTime = 0, banterIndex = 0;
  let damageGrace = 0, disposed = false;

  root.classList.add('open');
  if (reviveButton) {
    reviveButton.hidden = true;
    reviveButton.disabled = true;
    reviveButton.addEventListener?.('click', revive);
  }
  sound.cue('bell');

  function notify(text, duration = 1.55) {
    message = text;
    notice = duration;
  }

  function think(text, duration = 2.65) {
    s.thought = text;
    s.thoughtTime = duration;
  }

  function feedback(kind, point = s, amount = 0) {
    s.feedback = { id: ++feedbackId, kind, x: point.x, y: point.y ?? 0, z: point.z, amount };
    s.feedbackTime = 0.27;
  }

  function clearDodge() {
    dodgeRequest = null;
    s.dodgeTime = s.dodgeProtection = s.dodgeCooldown = s.dodgeX = s.dodgeZ = 0;
    s.perfectDodge = s.counterCharges = 0;
  }

  function switchPhase(phase) {
    s.phase = phase;
    s.clock = 0;
    if (phase !== 'fight') {
      s.walkAmount = 0; s.aimTarget = null; s.reloadTime = 0;
      s.thought = ''; s.thoughtTime = 0;
    }
  }

  function clearAttack() {
    s.hazard = null;
    s.attack = null;
    s.progress = s.windup = 0;
  }

  function clearPressure() {
    clearAttack();
    s.move = s.recovery = s.stun = s.freeze = 0;
    s.grabMiss = false;
    s.lastAttack = null;
    recoveryTime = recoveryLength = banterTime = 0;
    for (const e of s.enemies) {
      if (e.kind !== 'backwall') continue;
      e.eliteSkill = null;
      e.windup = e.move = 0;
      e.cooldown = Math.max(e.cooldown, 1.3);
    }
  }

  function startFight() {
    switchPhase('fight');
    Object.assign(s, { x: 0, y: 0, z: 9, zoom: 1.55, bossScale: 1.55, blot: 0.8, lookActive: false });
    spawnWait = 1.35;
    next = 3.2;
    banterAt = 15.0;

  }

  function revive(event) {
    event?.preventDefault?.();
    if (s.phase !== 'failed' || s.lives < 1 || onRevivePrompt(false) === false) return;
    s.lives--;
    switchPhase('fight');
    clearPressure();
    clearDodge();
    Object.assign(s, { hp: 100, x: 0, y: 0, z: 9.5, hurt: 0, protection: 2, lookActive: false,
      yaw: 0, pitch: 0, ads: 0, recoilPitch: 0, recoilYaw: 0, jumpTime: 0, shotFX: null });
    lastAxes = { lateral: 0, forward: 0 };
    shot = damageGrace = 0;
    next = s.chapter === 1 ? 3.0 : 2.35;
    spawnWait = Math.max(1.2, spawnWait);
    for (const [i, enemy] of s.enemies.entries()) {
      enemy.windup = 0;
      enemy.cooldown = Math.max(1.3, enemy.cooldown);
      if (Math.hypot(enemy.x - s.x, enemy.z - s.z) < 2.8 || enemy.z > s.z - 1.5) {
        enemy.x = (i - 1) * 1.25;
        enemy.z = 5.9 - i * 0.3;
      }
    }
    if (s.chapter === 2) {
      s.bossX = s.bx = clamp(s.bossX, ARENA.bossMinX, ARENA.bossMaxX);
      s.bossZ = Math.min(s.bossZ, s.z - ARENA.bossStandOff);
    }
    if (reviveButton) reviveButton.hidden = reviveButton.disabled = true;
    notify('口袋里的毫毛金光一闪，消失了一根。', 2.4);
    sound.cue('bell');
  }

  function startReload() {
    if (!rifle || s.reloadTime > 0 || s.ammo >= s.magazine) return;
    s.reloadTime = RELOAD_SECONDS;
    sound.cue('paper');
  }

  function press(code, input) {
    if (s.phase === 'failed' && (code === 'KeyR' || code === 'Enter')) return revive();
    if (s.phase !== 'fight' || s.stun > 0) return;
    if (code === 'ShiftLeft' || code === 'ShiftRight') {
      if (!s.dodgeCooldown && !s.dodgeTime && !dodgeRequest) dodgeRequest = input ? inputAxes(input) : lastAxes;
      return;
    }
    if (code === 'KeyR' && rifle) return startReload();
    if (code === 'Space') {
      if (!s.jumpTime && !s.dodgeTime) s.jumpTime = JUMP.duration;
      return;
    }
    if (code === 'KeyQ' && hoop && s.cooldown <= 0) {
      clearPressure();
      s.freeze = 2.8;
      s.cooldown = 13;
      next = s.chapter === 1 ? 2.55 : 0.65;
      sound.cue('bell');
      return notify('金箍 · 停笔 2.8 秒', 2);
    }
    const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(code);
    if (i < 0) return;
    if (i === 1 && s.hp === 100) return notify('生命已满');
    if (i === 0 && s.shield) return notify('护盾仍在');
    if (!inventory.consumeSnack(FOODS[i])) return notify('没有剩下的' + FOOD_NAMES[i].slice(0, 2));
    if (i === 0) s.shield = 1;
    if (i === 1) s.hp = Math.min(100, s.hp + 40);
    if (i === 2) s.hot += 6;
    sound.cue('paper');
    notify(['薯片挡下一次伤害', '饼干 · 恢复 40 点生命', '辣条 · 六秒双倍伤害'][i]);
  }

  function beginRescue(reason) {
    switchPhase('rescue');
    clearPressure();
    s.rescueReason = reason;
    s.enemies.length = 0;
    s.lives = s.hp = s.shield = s.hot = s.protection = 0;
    s.hurt = s.kick = s.jumpTime = 0;
    clearDodge();
    notice = 0;
  }

  function hurt(amount, { practice = false, stun = 0, groundOnly = false } = {}) {
    if (s.phase !== 'fight') return;
    if (groundOnly && s.y >= JUMP.clearance) {
      feedback('jump-clear');
      sound.cue('paper');
      return notify('跃过纸浪。', 1.0);
    }
    if (practice) return notify('这一招是试答，不扣生命。', 1.5);
    if (s.protection > 0 || damageGrace > 0) return;
    if (s.dodgeProtection > 0) {
      if (!s.perfectDodge) {
        s.perfectDodge = COUNTER_TIME;
        s.counterCharges = 1;
        feedback('perfect-dodge');
        sound.cue('paper');
        notify('擦身而过 · 下一击可以回敬。', 1.3);
      }
      return;
    }
    damageGrace = 0.45;
    if (s.shield) {
      s.shield = 0;
      feedback('shield');
      sound.cue('paper');
      return notify('薯片碎了一地。没受伤！');
    }
    s.hp = Math.max(0, s.hp - amount);
    feedback('hurt', s, amount);
    s.hurt = 1;
    s.stun = Math.max(s.stun, stun);
    sound.cue('gate');
    if (s.hp > 0) return;
    if (!s.lives) return beginRescue('exhausted');
    switchPhase('failed');
    clearPressure();
    s.hot = s.kick = s.protection = s.jumpTime = 0;
    clearDodge();
    notice = 0;
    if (reviveButton) {
      reviveButton.hidden = reviveButton.disabled = false;
      reviveButton.focus?.({ preventScroll: true });
    }
    onRevivePrompt(true);
  }

  function beginDodge(axes) {
    // Without a direction, step back along the player's view, not along the world Z axis.
    const dir = worldDirection(s.yaw, axes.lateral || axes.forward ? axes : { lateral: 0, forward: -1 });
    s.dodgeTime = DODGE.duration;
    s.dodgeProtection = DODGE.protection;
    s.dodgeCooldown = DODGE.cooldown;
    s.dodgeX = dir.x;
    s.dodgeZ = dir.z;
    s.ads *= 0.58;
    feedback('dodge');
    sound.cue('exam-dodge');
  }

  function movePlayer(dt, input) {
    for (const key of ['freeze', 'hot', 'cooldown', 'protection', 'stun', 'dodgeCooldown', 'perfectDodge']) {
      s[key] = Math.max(0, s[key] - dt);
    }
    damageGrace = Math.max(0, damageGrace - dt);
    if (!s.perfectDodge) s.counterCharges = 0;
    lastAxes = inputAxes(input);
    s.jumpTime = Math.max(0, s.jumpTime - dt);
    const jumpProgress = 1 - s.jumpTime / JUMP.duration;
    s.y = 4 * JUMP.height * jumpProgress * (1 - jumpProgress);
    updateExamLook(s, dt, input, renderer.camera.aspect);
    s.dodgeProtection = Math.max(0, s.dodgeProtection - dt);
    if (dodgeRequest) {
      if (!s.dodgeCooldown && !s.stun) beginDodge(dodgeRequest);
      dodgeRequest = null;
    }
    if (s.stun > 0) {
      s.walkAmount *= Math.exp(-14 * dt);
      return;
    }
    const oldX = s.x, oldZ = s.z;
    const dodging = s.dodgeTime > 0;
    if (dodging) {
      const before = 1 - s.dodgeTime / DODGE.duration;
      s.dodgeTime = Math.max(0, s.dodgeTime - dt);
      const after = 1 - s.dodgeTime / DODGE.duration;
      const easedDistance = DODGE.distance * ((1 - before) ** 1.6 - (1 - after) ** 1.6);
      s.x += s.dodgeX * easedDistance;
      s.z += s.dodgeZ * easedDistance;
    } else {
      const dir = worldDirection(s.yaw, lastAxes);
      const stride = dt * (input.run ? 9.1 : 6.45);
      s.x += dir.x * stride;
      s.z += dir.z * stride;
    }
    s.x = clamp(s.x, ARENA.minX, ARENA.maxX);
    s.z = clamp(s.z, ARENA.minZ, ARENA.maxZ);

    // The corporeal boss occupies centre space. The rest of the sheet stays
    // navigable in every direction, including the strip behind him.
    if (s.chapter === 2) {
      let dx = s.x - s.bossX, dz = s.z - s.bossZ;
      const minimum = ARENA.bossRadius;
      let distance = Math.hypot(dx, dz);
      if (distance < minimum) {
        if (distance < 1e-5) {
          dx = oldX - s.bossX; dz = oldZ - s.bossZ;
          distance = Math.hypot(dx, dz);
          if (distance < 1e-5) { dz = 1; distance = 1; }
        }
        s.x = clamp(s.bossX + dx / distance * minimum, ARENA.minX, ARENA.maxX);
        s.z = clamp(s.bossZ + dz / distance * minimum, ARENA.minZ, ARENA.maxZ);
      }
    }
    const moving = dodging ? 0 : clamp(Math.hypot(s.x - oldX, s.z - oldZ) / Math.max(dt * 6.45, 1e-5), 0, 1);
    s.walkAmount += (moving - s.walkAmount) * (1 - Math.exp(-14 * dt));
  }

  function aimable(target, rx, ry) {
    return projectExamTarget(s, renderer.camera.aspect, target, rx, ry);
  }

  function currentTargets() {
    if (s.phase !== 'fight') return [];
    const targets = [];
    if (s.hazard?.kind === 'orb' && !s.hazard.resolved) {
      const { hp, maxHp, x, y, z } = s.hazard;
      targets.push(aimable({ id: 'orb', kind: 'orb', hp, maxHp, x, y, z }, 0.59, 0.59));
    }
    for (const e of s.enemies) {
      const heavy = e.kind === 'backwall';
      const centerY = heavy ? 1.26 : e.kind === 'director' ? 1.05 : e.kind === 'guard' ? 0.91 : 0.98;
      targets.push(aimable({ id: e.id, kind: e.kind, hp: e.hp, maxHp: e.maxHp, x: e.x, y: centerY, z: e.z,
        protected: e.spawnProtected }, heavy ? 0.72 : 0.54, heavy ? 1.21 : 0.98));
    }
    const boss = { id: 'boss', kind: 'boss', hp: s.boss, maxHp: s.maxBoss, x: s.bossX, z: s.bossZ,
      y: s.chapter === 2 ? 4.56 : 1.3, protected: s.chapter === 1 };
    targets.push(aimable(boss, s.chapter === 2 ? 1.86 : 0.58, s.chapter === 2 ? 3.42 : 0.96));
    return targets.filter(Boolean).sort((a, b) => a.depth - b.depth);
  }

  function selectedTarget() {
    return currentTargets().find(target => Math.hypot(
      target.aimX / target.aimRadiusX, target.aimY / target.aimRadiusY
    ) <= 1);
  }

  function beginTransition() {
    switchPhase('transition');
    s.maxBoss = SECOND_BOSS;
    s.jumpTime = 0;
    clearPressure();
    s.enemies.length = 0;
    clearDodge();
    shot = notice = 0;
    feedback('transition', { x: s.bossX, z: s.bossZ });
    sound.cue('blot');
  }

  function beginFinisher() {
    switchPhase('finisher');
    clearPressure();
    s.enemies.length = 0;
    s.lives = s.shield = s.hot = s.protection = s.kick = s.jumpTime = 0;
    clearDodge();
    notice = 0;
    feedback('finisher', { x: s.bossX, z: s.bossZ });
    sound.cue('blot');
  }

  function hitTarget(target) {
    if (target.protected) {
      const blocked = target.kind === 'boss' ? '梦魇被保护着。击退它召来的影子。' : '纸影还没站稳，等它显形。';
      if (message !== blocked || notice <= 0) {
        notify(blocked, 1.4);
        sound.cue('paper');
      }
      return;
    }
    const base = s.chapter === 1 ? (rifle ? 1.8 : 2.75) : (rifle ? 1.64 : 2.85);
    const counter = s.counterCharges > 0;
    const opening = target.kind === 'boss' && s.grabMiss ? 2.25 : 1;
    const damage = base * (rifle ? 0.5 : 1) * (s.hot ? 2 : 1) * Math.max(opening, counter ? 1.75 : 1);
    if (counter) { s.counterCharges = 0; sound.cue('exam-counter'); }
    feedback(counter ? 'counter-hit' : target.kind === 'boss' ? 'boss-hit' : 'ink-hit', target, damage);
    Object.assign(s, { hit: 1, hitX: target.x, hitY: target.y, hitZ: target.z });
    if (target.kind === 'orb') {
      s.hazard.hp = Math.max(0, s.hazard.hp - damage);
      if (!s.hazard.hp) {
        clearAttack();
        next = 3.05;
        feedback('orb-burst', target);
        sound.cue('cut');
        notify('火球碎了。');
      }
      return;
    }
    if (target.kind === 'boss') {
      s.boss = Math.max(LOCK_BOSS, s.boss - damage);
      if (s.boss <= LOCK_BOSS) beginFinisher();
      return;
    }
    const i = s.enemies.findIndex(e => e.id === target.id);
    if (i < 0) return;
    const e = s.enemies[i];
    e.hp = Math.max(0, e.hp - damage);
    if (e.hp) return;
    s.enemies.splice(i, 1);
    s.defeated++;
    s.boss = Math.max(0, s.boss - e.maxHp);
    feedback('enemy-down', target, e.maxHp);
    if (s.defeated === 1) next = 3.2;
    notify('击退梦影 · 梦魇 −' + e.maxHp, 1.5);
    sound.cue('paper');
    if (!s.boss) beginTransition();
  }

  function aimAndFire(dt, input) {
    const target = selectedTarget();
    s.aimTarget = target ? { id: target.id, kind: target.kind, protected: !!target.protected,
      x: target.x, y: target.y, z: target.z } : null;
    el('aim').classList.toggle('ready', !!target && !target.protected);
    shot = Math.max(0, shot - dt);
    if (s.reloadTime > 0) {
      s.reloadTime = Math.max(0, s.reloadTime - dt);
      if (!s.reloadTime) s.ammo = s.magazine;
      return;
    }
    if (rifle && s.ammo === 0) return startReload();
    if (!input.fire || s.stun || s.dodgeTime || shot > 1e-6) return;
    if (rifle) s.ammo--;
    shot = rifle ? 0.105 : 0.235;
    // The actual shot uses the current camera centre, before this shot's paper kick.
    stampExamShot(s, target, rifle);
    sound.cue('exam-ink-launch');
    s.kick = 1;
    if (target) hitTarget(target);
    if (rifle && s.ammo === 0 && s.phase === 'fight') startReload();
  }

  function spawnEnemies(dt) {
    const limit = s.defeated < 2 ? 1 : 2;
    if (s.enemies.length >= limit || spawnIndex >= ENEMY_WAVE.length) return;
    // Hold the heavier summons until the first orb and fold have been introduced.
    if ((spawnIndex > 0 && !s.defeated) || (spawnIndex === 4 && paperIndex < 2) || (spawnIndex === 5 && paperIndex < 3)) return;
    spawnWait -= dt;
    if (spawnWait > 0) return;
    const [kind, maxHp, x, z, speed] = ENEMY_WAVE[spawnIndex];
    s.enemies.push({ id: 'e' + (++spawnIndex), kind, x, z, speed, hp: maxHp, maxHp,
      windup: 0, cooldown: 0.45, move: 0, spawnProgress: 0, spawnProtected: true,
      spawnDuration: kind === 'backwall' ? 1.10 : 0.78, eliteSkill: null, eliteSequence: 0 });
    spawnWait = 2.30;
    sound.cue('paper');
  }

  function advanceEnemies(dt) {
    for (const e of s.enemies) {
      if (e.spawnProtected) {
        e.spawnProgress = Math.min(1, e.spawnProgress + dt / e.spawnDuration);
        e.spawnProtected = e.spawnProgress < 1;
        if (!e.spawnProtected && e.id === 'e1') think(FIRST_THOUGHTS.wave);
        e.move = e.windup = 0;
        continue;
      }
      if (e.kind === 'backwall') {
        const strike = updateExamElite(e, s, dt);
        if (strike) {
          feedback('elite-impact', { x: strike.x ?? e.x, z: strike.z ?? e.z });
          sound.cue('exam-impact');
          hurt(strike.damage, { groundOnly: !!strike.groundOnly });
          if (s.phase !== 'fight') return;
        }
        continue;
      }
      const dx = s.x - e.x, dz = s.z - 0.42 - e.z;
      const d = Math.hypot(dx, dz);
      e.cooldown = Math.max(0, e.cooldown - dt);
      e.move = d > 1.1 ? 1 : 0;
      if (e.move) {
        const step = Math.min(d - 1.03, e.speed * dt);
        e.x += dx * step / d;
        e.z += dz * step / d;
        e.windup = 0;
      } else if (!e.cooldown) {
        e.windup = Math.min(1, e.windup + dt / 0.65);
        if (e.windup >= 1) {
          e.windup = 0;
          e.cooldown = e.kind === 'backwall' ? 1.85 : 1.55;
          hurt(e.kind === 'guard' ? 21 : 19);
          if (s.phase !== 'fight') return;
        }
      }
    }
  }

  function beginPaperMove() {
    const kind = PAPER_MOVES[paperIndex % 3];
    const h = { kind, phase: 'telegraph', x: s.x, y: 0, z: s.z, progress: 0, elapsed: 0, duration: 3,
      practice: !!arrival && paperIndex < 3, resolved: false, linger: 0 };
    if (paperIndex < PAPER_MOVES.length) think(FIRST_THOUGHTS[kind]);
    paperIndex++;
    if (kind === 'ring') h.radius = 1.9;
    if (kind === 'orb') Object.assign(h, { x: s.bossX, y: 1.25, z: s.bossZ + 0.55, radius: 0.52,
      duration: Math.max(8, Math.hypot(s.x - s.bossX, s.z - s.bossZ) / 2.65 + 2), launchDelay: 0.65, hp: 11, maxHp: 11 });
    if (kind === 'fold') {
      // The enlarged sheet still offers a reachable gap from either margin.
      const gapX = ARENA.foldGapCenters.reduce((best, x) => Math.abs(x - s.x) < Math.abs(best - s.x) ? x : best);
      Object.assign(h, { x: 0, z: ARENA.foldStartZ, duration: 5.5,
        gapX, gapWidth: ARENA.foldGapWidth, crossed: false });
    }
    s.hazard = h;
    s.attack = kind;
    sound.cue(kind === 'fold' ? 'paper' : 'alert');
  }

  function finishPaperMove(h) {
    clearAttack();
    next = h.kind === 'orb' ? 3.5 : 3.05;
  }

  function advancePaper(dt, previousZ) {
    if (!s.defeated) return;
    if (!s.hazard) {
      next -= dt;
      if (next <= 0) beginPaperMove();
      return;
    }
    const h = s.hazard;
    if (h.resolved) {
      h.phase = 'impact';
      h.linger += dt;
      if (h.linger >= 0.28) finishPaperMove(h);
      return;
    }
    h.elapsed += dt;
    s.progress = h.progress = clamp(h.elapsed / h.duration, 0, 1);
    if (h.kind === 'ring' && h.progress >= 1) {
      h.resolved = true;
      h.phase = 'impact';
      feedback('paper-impact', h);
      sound.cue('exam-impact');
      if (Math.hypot(s.x - h.x, s.z - h.z) <= h.radius) hurt(23, h);
    } else if (h.kind === 'orb') {
      if (h.elapsed >= h.launchDelay) {
        const dx = s.x - h.x, dz = s.z - h.z;
        const d = Math.hypot(dx, dz);
        const step = Math.min(d, 2.65 * dt);
        if (d > 0) { h.x += dx * step / d; h.z += dz * step / d; }
        if (d - step < 0.66) {
          h.resolved = true;
          h.phase = 'impact';
          feedback('paper-impact', h);
          sound.cue('exam-impact');
          hurt(25, { practice: h.practice, stun: 0.75 });
        }
      }
      if (h.progress >= 1) h.resolved = true;
    } else if (h.kind === 'fold') {
      const previous = h.z - previousZ;
      h.z = ARENA.foldStartZ + (ARENA.foldEndZ - ARENA.foldStartZ) * ease((h.elapsed - 0.82) / (h.duration - 0.82));
      const current = h.z - s.z;
      if (!h.crossed && Math.min(previous, current) <= 0.27 && Math.max(previous, current) >= -0.27) {
        h.crossed = true;
        if (Math.abs(s.x - h.gapX) > h.gapWidth / 2) {
          feedback('paper-impact', h);
          sound.cue('exam-impact');
          hurt(24, h);
        }
      }
      if (h.progress >= 1) h.resolved = true;
    }
  }

  function beginBodyMove() {
    const kind = BODY_MOVES[bodyIndex++ % 3];
    const h = { kind, phase: 'telegraph', x: s.bossX, y: 0, z: s.bossZ, progress: 0,
      elapsed: 0, duration: 1.46, radius: 4.8, resolved: false, impactTime: 0 };
    if (kind === 'stomp') Object.assign(h, { outerRadius: 13.2, waveRadius: 4.8, waveCrossed: false, waveDuration: 1.78 });
    if (kind === 'sweep') Object.assign(h, { duration: 1.57, side: s.x >= 0 ? 1 : -1 });
    if (kind === 'grab') Object.assign(h, { duration: 1.83, x: s.x, z: s.z, radius: 2.55, locked: false });
    s.hazard = h;
    s.attack = kind;
    s.move = 0;
    sound.cue('alert');
  }

  function chaseBoss(dt) {
    const tx = clamp(s.x * 0.82, ARENA.bossMinX, ARENA.bossMaxX);
    const tz = clamp(s.z - ARENA.bossStandOff, ARENA.bossMinZ, ARENA.bossMaxZ);
    const dx = tx - s.bossX, dz = tz - s.bossZ;
    const d = Math.hypot(dx, dz);
    s.move = clamp(d / 0.6, 0, 1);
    if (d > 1e-5) {
      const step = Math.min(d, 4.35 * dt);
      s.bossX += dx * step / d;
      s.bossZ += dz * step / d;
      s.bx = s.bossX;
    }
  }

  function recoverBody(time, missed = false) {
    recoveryTime = recoveryLength = time;
    s.recovery = 1;
    s.grabMiss = missed;
    s.lastAttack = s.attack;
    clearAttack();
    if (missed) notify('它的手卡在卷面里了。就是现在！', time);
    next = 1.12;
  }

  function advanceBody(dt, previousX, previousZ) {
    if (recoveryTime > 0) {
      recoveryTime = Math.max(0, recoveryTime - dt);
      s.recovery = recoveryTime / recoveryLength;
      if (!recoveryTime) { s.grabMiss = false; s.lastAttack = null; }
      return;
    }
    if (!s.hazard) {
      chaseBoss(dt);
      next -= dt;
      if (next <= 0) beginBodyMove();
      return;
    }
    const h = s.hazard;
    if (h.resolved) {
      h.impactTime += dt;
      if (h.kind === 'stomp') {
        const previousRadius = h.waveRadius;
        h.waveRadius = h.radius + (h.outerRadius - h.radius) * clamp(h.impactTime / h.waveDuration, 0, 1);
        const oldDistance = Math.hypot(previousX - h.x, previousZ - h.z);
        const distance = Math.hypot(s.x - h.x, s.z - h.z);
        if (!h.waveCrossed && Math.max(oldDistance, distance) >= h.radius &&
            Math.min(oldDistance - previousRadius, distance - h.waveRadius) <= 0.11 &&
            Math.max(oldDistance - previousRadius, distance - h.waveRadius) >= -0.11) {
          h.waveCrossed = true;
          hurt(23, { groundOnly: true });
          if (s.phase !== 'fight') return;
        }
        if (h.impactTime >= h.waveDuration + 0.2) recoverBody(1.08);
      } else if (h.impactTime >= 0.22) {
        if (h.kind === 'sweep') recoverBody(1.28);
        else recoverBody(h.missed ? 2.85 : 1.05, h.missed);
      }
      return;
    }
    h.elapsed += dt;
    s.windup = s.progress = h.progress = clamp(h.elapsed / h.duration, 0, 1);
    if (h.kind === 'grab' && !h.locked) {
      h.x = s.x; h.z = s.z;
      if (h.elapsed >= 0.66) h.locked = true;
    }
    if (h.progress < 1) return;
    // Each move latches impact once; the short pose linger cannot strike again.
    h.resolved = true;
    h.phase = 'impact';
    feedback('body-impact', h);
    sound.cue('exam-impact');
    if (h.kind === 'stomp') {
      if (Math.hypot(s.x - h.x, s.z - h.z) < h.radius) {
        h.waveCrossed = true;
        hurt(31);
      }
    } else if (h.kind === 'sweep') {
      if (h.side * s.x >= 0) hurt(31);
    } else {
      h.missed = Math.hypot(s.x - h.x, s.z - h.z) >= h.radius || s.dodgeProtection > 0;
      if (h.missed) sound.cue('cut');
      // A precise dodge inside the marked area still goes through hurt(),
      // so it can award a genuine one-use counter opportunity.
      if (Math.hypot(s.x - h.x, s.z - h.z) < h.radius) hurt(37);
    }
  }

  function combat(dt, input) {
    const previousX = s.x, previousZ = s.z;
    movePlayer(dt, input);
    aimAndFire(dt, input);
    if (s.phase !== 'fight') return;
    if (s.freeze > 0) {
      for (const e of s.enemies) e.move = 0;
      return;
    }
    if (s.chapter === 1) {
      spawnEnemies(dt);
      advancePaper(dt, previousZ);
      if (s.phase !== 'fight') return;
      advanceEnemies(dt);
    } else advanceBody(dt, previousX, previousZ);
    if (s.phase !== 'fight') return;
    s.thoughtTime = Math.max(0, s.thoughtTime - dt);
    banterAt -= dt;
    banterTime = Math.max(0, banterTime - dt);
    if (s.chapter === 1 && !s.hazard && !s.thoughtTime && s.defeated && banterAt <= 0 && notice <= 0) {
      banterIndex++;
      banterTime = 2.65;
      banterAt = 11.0;
    }
  }

  function dialogueForPhase() {
    const { phase, clock } = s;
    if (phase === 'intro') {
      if (clock < 2.6) return ['张三', arrival ?? '你还是走到这里了吗'];
      return ['张三', arrival ? '你每次都问怎么出去。这次，自己答。' : '好吧，那么打赢我你就能离开了'];
    }
    if (phase === 'failed') return ['终考 · 倒下', '还有毫毛。点击复活，或按 R / Enter。'];
    if (phase === 'transition') return ['张三（梦魇）', '翻页。下一题，我自己来。'];
    if (phase === 'finisher' && clock < 1.21) return ['张三（梦魇）', '最后一页，不准你答。'];
    if (phase === 'rescue' && clock >= 1.58 && clock < 2.18) return ['你', '大……大圣？'];
    if (phase === 'rescue' && clock >= 2.18 && clock < 3.32) return ['大圣', '小娃娃，我说了，我们会再见面的。'];
    if (phase === 'rescue') {
      const monologue = nightmareMonologue.find(cue => clock >= cue.start && clock < cue.end);
      if (monologue) return ['张三', monologue.text, monologue];
    }
    if (phase === 'pass') return ['', ''];
    return ['', ''];
  }

  const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

  function hud() {
    const { phase, clock } = s;
    const playing = phase === 'fight';
    const meterScene = phase === 'transition' || (phase === 'rescue' && clock >= EXAM_RESCUE_BEATS.palmImpact && clock < EXAM_RESCUE_BEATS.palmImpact + .55);
    root.classList.toggle('playing', playing);
    root.classList.toggle('meter-scene', meterScene);
    root.classList.toggle('chapter-two', s.chapter === 2);
    root.classList.toggle('aiming', playing && s.ads > 0.45 && !s.dodgeTime);
    root.classList.toggle('dodge-ready', playing && !s.dodgeCooldown && !s.stun);
    root.classList.toggle('perfect-dodge', playing && s.perfectDodge > 0);
    root.classList.toggle('passed', phase === 'pass');
    root.classList.toggle('red', s.blot > 0.45);
    root.setAttribute('data-phase', phase);
    if (reviveButton) reviveButton.hidden = reviveButton.disabled = phase !== 'failed';
    const toyThought = el('arrival-thought');
    const showToyThought = rifle && !previewFinisher && (phase === 'intro' || phase === 'fight')
      && s.arrivalAge >= .24 && s.arrivalAge < 3.82;
    toyThought.hidden = !showToyThought;
    setText(toyThought, showToyThought ? TOY_ARRIVAL_LINE : '');
    if (showToyThought) toyThought.style.opacity = ease((s.arrivalAge - .24) / .45) * (1 - ease((s.arrivalAge - 3.18) / .64));
    const [speaker, line, monologue] = dialogueForPhase();
    root.classList.toggle('dharma-monologue', !!monologue);
    setText(el('speaker'), speaker);
    el('speaker').hidden = !speaker;
    setText(el('line'), line);
    el('dialog').style.opacity = phase === 'intro' ? clamp((5.8 - clock) * 3, 0, 1)
      : monologue ? .32 + .68 * Math.min(ease((clock - monologue.start) / .27), ease((monologue.end - clock) / .32)) : 1;
    el('dialog').style.visibility = line ? '' : 'hidden';
    el('title').textContent = phase === 'transition' ? '换页' : s.chapter === 1 ? '壹  /  梦影' : '贰  /  梦魇';
    el('bar').style.width = (100 * s.boss / s.maxBoss) + '%';
    const trail = el('trail');
    if (trail) trail.style.width = (100 * s.trail / s.maxBoss) + '%';
    const hairs = el('hairs');
    if (hairs) hairs.textContent = '毫毛　' + '✦ '.repeat(s.lives) + '· '.repeat(3 - s.lives);
    const warning = el('warn');
    if (!playing) {
      setText(warning, '');
      return;
    }
    const h = s.hazard;
    setText(el('guide'), CONTROL_HINT + (rifle ? '　/　打空自动换弹 · R 手动换弹' : ''));
    el('life').style.width = s.hp + '%';
    el('hp').textContent = s.hp + (s.shield ? ' + 护盾' : '');
    el('aim').style.left = '50%';
    el('aim').style.top = '50%';
    el('aim').classList.toggle('hit', s.hit > 0.4);
    const stock = inventory.getState().shop.snacks;
    for (let i=0;i<FOODS.length;i++) {
      const count=stock[FOODS[i]] || 0;
      el('snack-'+i).hidden=!count;
      setText(el('snack-qty-'+i), String(count));
    }
    setText(el('weapon'), rifle ? '突击步枪' : '钢笔');
    setText(el('ammo'), ammoLabel(s.ammo, s.reloadTime));
    setText(el('gear'), [(s.hot ? '狂热 '+Math.ceil(s.hot)+' 秒' : ''), (hoop ? '[Q] 金箍 · '+(s.cooldown ? Math.ceil(s.cooldown)+' 秒' : '可用') : '')].filter(Boolean).join('　'));
    let danger='';
    if(s.stun) danger='晕眩 · 稍等片刻';
    else if(h?.kind==='stomp' && h.resolved && !h.waveCrossed && h.impactTime<h.waveDuration) danger='外圈纸浪来了，按空格跳过去！';
    else if(h && !h.resolved) danger=(h.practice?'试答 · ':'')+(h.kind==='sweep'?'移出红区，或在横扫命中前按 Shift 闪避。':h.kind==='grab' && h.locked?'落点定住了，躲开那只手！':HINTS[h.kind]);
    else {
      const elite=s.enemies.find(e=>e.eliteSkill?.phase==='telegraph')?.eliteSkill;
      if(elite) danger=elite.kind==='charge' ? '精英冲线 · 侧向离开红线，或按 Shift 闪避。' : '精英地面批改 · 空格跳跃，或走出标记。';
    }
    const msg=combatMessage({danger, notice:notice>0?message:'', thought:s.thoughtTime>0?s.thought:s.grabMiss?'手卡住了，趁现在反击。':'', banter:!s.hazard && banterTime>0?'梦魇：'+BANTER[(banterIndex-1)%BANTER.length]:''});
    updateMessageLane(warning,msg,msg.kind==='banter'?banterTime:msg.kind==='feedback'?notice:msg.kind==='thought' && s.thoughtTime>0?s.thoughtTime:Infinity);
    el('timer').style.width = (h && !h.resolved ? 100 * (1 - h.progress) : 0) + '%';
  }

  function update(dt, time, input = {}) {
    if (disposed) return;
    if (previewFinisher && s.phase === 'intro') {
      startFight();
      Object.assign(s, { chapter: 2, hard: true, boss: LOCK_BOSS, trail: LOCK_BOSS, maxBoss: SECOND_BOSS,
        x: -1.0, z: 9.75, bossX: 0, bx: 0, bossZ: 4.7, zoom: 1.7, bossScale: 5.1 });
      beginFinisher();
    }
    const prior = s.clock;
    s.clock += dt;
    s.arrivalAge = Math.min(4.2, s.arrivalAge + dt);
    notice = Math.max(0, notice - dt);
    s.feedbackTime = Math.max(0, s.feedbackTime - dt);
    s.hurt = Math.max(0, s.hurt - dt * 2);
    s.hit = Math.max(0, s.hit - dt * 7);
    s.kick = Math.max(0, s.kick - dt * 10);
    if (s.phase === 'intro') {
      s.z = 3.1 - 0.65 * ease(s.clock / 5) + 6.55 * ease((s.clock - 5.45) / 1.25);
      s.zoom = 1 + 0.55 * ease((s.clock - 5.45) / 1.25);
      s.bossScale = s.zoom;
      if (prior < 5.4 && s.clock >= 5.4) sound.cue('blot');
      s.blot = clamp((s.clock - 5.39) / 0.69, 0, 1) ** 2;
      if (s.clock >= 6.7) {
        startFight();
        if (previewChapter === 2) {
          s.boss = s.trail = 0;
          beginTransition();
        }
      }
    } else if (s.phase === 'fight') {
      combat(dt, input);
    } else if (s.phase === 'transition') {
      s.y *= Math.exp(-dt * 6);
      s.boss = s.maxBoss * ease((s.clock - 0.58) / 1.35);
      s.zoom = 1.55 + 0.15 * ease(s.clock / 1.7);
      s.bossScale = s.zoom * (1 + (SECOND_SIZE - 1) * ease((s.clock - 0.31) / 1.6));
      s.blot = 0.8 + 0.2 * Math.sin(Math.PI * clamp(s.clock / 2.15, 0, 1));
      if (s.clock >= 2.15) {
        switchPhase('fight');
        s.chapter = 2;
        s.hard = true;
        s.bossScale = s.zoom * SECOND_SIZE;
        s.lookActive = false;
        s.boss = s.maxBoss;
        next = 2.1;
        notify('看动作找破绽。胸前红印露出来时，抬头瞄准。', 2.9);
        sound.cue('bell');
      }
    } else if (s.phase === 'finisher') {
      s.blot = 0;
      if (prior < 1.23 && s.clock >= 1.23) {
        s.hp = 0;
        sound.cue('gate');
      }
      if (s.clock >= EXAM_FINISHER_LIFT_DURATION) beginRescue('finisher');
    } else if (s.phase === 'rescue') {
      if (prior < EXAM_RESCUE_BEATS.reveal && s.clock >= EXAM_RESCUE_BEATS.reveal) sound.cue('cut');
      for (const hit of RESCUE_HITS) {
        if (prior < hit && s.clock >= hit) sound.cue('exam-impact');
      }
      for (const counter of counterWindows) {
        if (prior < counter.slash - .10 && s.clock >= counter.slash - .10) sound.cue('exam-dodge');
        if (prior < counter.slash && s.clock >= counter.slash) sound.cue('nightmare-air-slash');
      }
      if (prior < EXAM_RESCUE_BEATS.combo.at(-1) + .43 && s.clock >= EXAM_RESCUE_BEATS.combo.at(-1) + .43) sound.cue('gate');
      if (prior < EXAM_RESCUE_BEATS.dharmaStart && s.clock >= EXAM_RESCUE_BEATS.dharmaStart) sound.cue('dharma-reveal');
      if (prior < EXAM_RESCUE_BEATS.dharmaStart + 4 && s.clock >= EXAM_RESCUE_BEATS.dharmaStart + 4) sound.cue('dharma-pressure');
      if (prior < EXAM_RESCUE_BEATS.palmImpact - 1.8 && s.clock >= EXAM_RESCUE_BEATS.palmImpact - 1.8) sound.cue('dharma-pressure');
      if (prior < EXAM_RESCUE_BEATS.palmImpact && s.clock >= EXAM_RESCUE_BEATS.palmImpact) {
        s.boss = s.trail = 0;
        s.hit = 1;
        feedback('rescue-impact', { x: s.bossX, z: s.bossZ });
        sound.cue('dharma-palm');
      }
      if (s.clock >= EXAM_RESCUE_DURATION) switchPhase('pass');
    } else if (s.phase === 'pass' && s.clock >= 0.55) {
      disposed = true;
      reviveButton?.removeEventListener?.('click', revive);
      root.classList.remove('open', 'passed', 'playing', 'meter-scene', 'aiming', 'dodge-ready', 'perfect-dodge', 'dharma-monologue');
      stage.dispose();
      onPass();
      return;
    }
    const chase = s.phase === 'transition' ? 5.2 : 7.3;
    s.trail += (s.boss - s.trail) * (1 - Math.exp(-chase * dt));
    stage.draw(s, time);
    hud();
  }

  function state() {
    return { ...s, route, hazard: s.hazard ? { ...s.hazard } : null,
      feedback: s.feedback ? { ...s.feedback } : null, shotFX: s.shotFX ? { ...s.shotFX } : null,
      aimTarget: s.aimTarget ? { ...s.aimTarget } : null,
      enemies: s.enemies.map(enemy => ({ ...enemy, eliteSkill: enemy.eliteSkill ? { ...enemy.eliteSkill } : null })),
      targets: currentTargets() };
  }

  if (directFight && !previewFinisher) {
    startFight();
    if (previewChapter === 2) {
      Object.assign(s, { chapter: 2, hard: true, maxBoss: SECOND_BOSS, boss: SECOND_BOSS, trail: SECOND_BOSS,
        zoom: 1.7, bossScale: 5.1, bossX: 0, bx: 0, bossZ: 3.2 });
      next = 2.1;
      notify('看动作找破绽。胸前红印露出来时，抬头瞄准。', 2.9);
    }
    hud();
  }
  return { press, update, state };
}