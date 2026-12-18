import assert from 'node:assert/strict';
import test from 'node:test';
import { createHeadlessGame } from '../src/app/headless.js';
import { EXAM_ARENA, EXAM_DODGE, EXAM_JUMP } from '../src/sequences/exam-arena.js';
import { EXAM_FINISHER_LIFT_DURATION, EXAM_RESCUE_BEATS, EXAM_RESCUE_DURATION, EXAM_DHARMA_SCALE, strikes, counterWindows, nightmareMonologue, examCinematicBoss } from '../src/sequences/exam-cinematic-timeline.js';
import { aimExamAt, examCameraPose, examCombatFov, examLookSensitivity, projectExamTarget, updateExamLook } from '../src/sequences/exam-look.js';

const FRAME = 0.05;
const idle = { left: false, right: false, forward: false, back: false, run: false,
  fire: false, aim: false, mouseDX: 0, mouseDY: 0 };
const view = game => game.getState().exam;
const hud = (game, name) => game.document.getElementById('exam-' + name);
const tick = (game, input = {}) => {
  // The real game now accepts a physical fire press, not an injected fire flag.
  if (input.fire) game.keyDown('KeyF');
  const { fire: _fire, ...controls } = input;
  const s = game.step(FRAME, { ...idle, ...controls }).exam;
  if (input.fire) game.keyUp('KeyF');
  return s;
};

// Drive the same inputs as the player. Never overwrite a saved life, phase, position or health.
function aim(s, target) {
  assert.ok(target, 'expected a visible target');
  const wanted = aimExamAt(s, target);
  const view = s.lookActive ? s : examCameraPose({ ...s, recoilYaw: 0, recoilPitch: 0 });
  const yawError = view.yaw + (s.lookActive ? s.recoilYaw || 0 : 0) * Math.exp(-25 * FRAME) - wanted.yaw;
  const pitchError = view.pitch + (s.lookActive ? s.recoilPitch || 0 : 0) * Math.exp(-22 * FRAME) - wanted.pitch;
  const sensitivity = examLookSensitivity((s.ads || 0) * Math.exp(-17 * FRAME));
  return { fire: true, mouseDX: Math.atan2(Math.sin(yawError), Math.cos(yawError)) / sensitivity,
    mouseDY: pitchError / sensitivity };
}

function until(game, predicate, seconds, label, control = () => ({})) {
  let s = view(game);
  for (let i = 0; i < seconds / FRAME && s && !predicate(s); i++) s = tick(game, control(s));
  assert.ok(s && predicate(s), label + ': ' + JSON.stringify(s && {
    phase: s.phase, chapter: s.chapter, boss: s.boss, hp: s.hp, lives: s.lives,
    time: s.clock, attack: s.attack, enemies: s.enemies?.map(e => e.id),
  }));
  return s;
}

function preview() {
  const game = createHeadlessGame({ search: '?boss', seed: 42 });
  game.start();
  assert.equal(game.getState().outsideTransition, null, 'the direct boss preview bypasses the wall cutscene');
  return game;
}

function leaveOverWall() {
  const game = createHeadlessGame({ search: '?test&x=-71.5&y=1.55&z=42', seed: 42 });
  game.teleport(-71.5, 1.55, 42, Math.PI / 2);
  const outside = game.step(0.45, { forward: true, run: true });
  assert.equal(outside.exam, null);
  assert.equal(outside.outsideTransition.active, true);
  assert.equal(game.step(7, idle).exam, null, 'shadow sequence precedes the exam');
  const examArrival = game.step(4.15, idle);
  assert.equal(examArrival.outsideTransition, null);
  assert.equal(examArrival.exam.route, '后墙 · 翻墙');
  return game;
}

function targetMinion(s) {
  return s.targets.find(t => s.enemies.some(e => e.id === t.id));
}

function firstWave(game) {
  return until(game, s => s.phase === 'fight' && !!targetMinion(s), 12, 'first wave');
}

function clearFirst(game) {
  return until(game, s => s.boss < s.maxBoss, 12, 'the first summon must advance the exam',
    s => aim(s, targetMinion(s)));
}

test('exam preview supplies optional items, pauses their effects, and preserves the route intro', () => {
  const game = preview();
  const line = () => hud(game, 'line').textContent;
  game.step(1);
  assert.equal(line(), '你还是走到这里了吗');
  game.step(2);
  assert.equal(line(), '好吧，那么打赢我你就能离开了');
  const middle = game.step(2.8).exam;
  assert.ok(middle.blot > 0 && middle.blot < 1);
  const wave = firstWave(game);
  assert.equal(wave.lives, 3);
  assert.equal(wave.enemies.length, 1);
  game.press('KeyQ');
  game.press('Digit1');
  game.press('Digit3');
  const before = game.press('Escape').exam;
  assert.ok(before.freeze && before.shield && before.hot);
  assert.deepEqual(game.step(4).exam, before);
  game.press('Escape');
  assert.deepEqual(game.getState().inventory.shop.snacks, { chips: 0, cookies: 1, 'spicy-snack': 0 });
  clearFirst(game);
  until(game, s => !s.shield, 35, 'shield is consumed on a hit');
  const hurt = until(game, s => s.hp < 100, 20, 'idle hero takes damage');
  const healed = game.press('Digit2');
  assert.equal(healed.exam.hp, Math.min(100, hurt.hp + 40));
  assert.equal(healed.inventory.shop.snacks.cookies, 0);
});

test('arrival thought acknowledges only a held toy that becomes heavier in the exam', () => {
  const equipped = createHeadlessGame({ pathname: '/boss', seed: 42 });
  equipped.start();
  equipped.step(.8);
  assert.equal(hud(equipped, 'arrival-thought').hidden, false);
  assert.equal(hud(equipped, 'arrival-thought').textContent, '手中的玩具枪似乎变得更重了');
  assert.ok(Number(hud(equipped, 'arrival-thought').style.opacity) > .95);
  equipped.step(3.4);
  assert.equal(hud(equipped, 'arrival-thought').hidden, true);
  const penOnly = leaveOverWall();
  penOnly.step(1.2);
  assert.equal(hud(penOnly, 'arrival-thought').hidden, true);
});
test('a real red mark lands just once; a surviving orb stuns before the next telegraph', () => {
  const game = preview();
  firstWave(game);
  clearFirst(game);
  const handleSmallWaves = s => {
    const minion = targetMinion(s);
    return minion && s.defeated < 4 ? aim(s, minion) : {};
  };
  const ring = until(game, s => s.attack === 'ring', 6, 'first mark', handleSmallWaves);
  const marked = until(game, s => s.hazard?.resolved, 4, 'damage at the end of the mark', handleSmallWaves);
  assert.ok(marked.hp < ring.hp);
  assert.ok(marked.clock - ring.clock >= 2.99 && marked.clock - ring.clock <= 3.06);
  const orb = until(game, s => s.attack === 'orb', 6, 'next telegraph', handleSmallWaves);
  assert.equal(orb.hp, marked.hp, 'the fading mark cannot deal damage again');
  const hit = until(game, s => s.stun > 0, 8, 'orb impact');
  assert.equal(hit.attack, 'orb');
  assert.equal(hit.hazard.resolved, true);
  assert.ok(hit.hp < orb.hp);
  const stunned = game.step(0.3, { ...idle, right: true }).exam;
  assert.equal(stunned.x, hit.x);
  assert.ok(stunned.attack === 'orb' || !stunned.attack);
  const moving = game.step(0.7, { ...idle, right: true }).exam;
  assert.ok(moving.x > hit.x);
  assert.equal(moving.stun, 0);
  assert.equal(moving.attack, null);
});

test('opening the paper sight narrows view without shifting the authoritative centre hit', () => {
  const s = { x: 1, y: 0, z: 9, ads: 0 };
  const target = { x: -2, y: 0.94, z: 1.8 };
  Object.assign(s, { ...aimExamAt(s, target), lookActive: true, swayX: 0, swayY: 0, recoilPitch: 0, recoilYaw: 0 });
  const ordinary = projectExamTarget(s, 16 / 9, target, 0.5, 0.9);
  const unscopedFov = examCombatFov(s);
  updateExamLook(s, 0.1, { aim: true });
  const zoomed = projectExamTarget(s, 16 / 9, target, 0.5, 0.9);
  assert.ok(s.ads > 0.6 && examCombatFov(s) < unscopedFov);
  assert.ok(zoomed.aimRadiusX > ordinary.aimRadiusX);
  assert.ok(Math.abs(zoomed.aimX) < 1e-8 && Math.abs(zoomed.aimY) < 1e-8);
});

test('view yaw steers movement and the space dodge without changing the arena bounds', () => {
  const game = preview();
  const first = firstWave(game);
  const turned = tick(game, { mouseDX: (first.yaw - Math.PI / 2) / examLookSensitivity(first.ads) });
  assert.ok(Math.abs(turned.yaw - Math.PI / 2) < 1e-6);
  game.press('ShiftLeft');
  const backstep = game.step(0.31, idle).exam;
  assert.ok(backstep.x - turned.x > EXAM_DODGE.distance - 0.1, 'without a direction, dodge away from the facing');
  assert.ok(Math.abs(backstep.z - turned.z) < 1e-6);
  assert.ok(backstep.dodgeCooldown > 0);
  game.press('ShiftRight');
  const noRepeat = game.step(0.3, idle).exam;
  assert.equal(noRepeat.x, backstep.x, 'cooldown prevents a second backstep');
  assert.equal(noRepeat.lives, 3);
  game.step(0.7, idle);
  game.step(0, { ...idle, forward: true });
  game.press('ShiftRight');
  const directed = game.step(0.31, idle).exam;
  assert.ok(Math.abs(directed.x - turned.x) < 0.1, 'held W steers the queued dodge toward the facing');
  assert.ok(Math.abs(directed.z - turned.z) < 1e-6);
  const boundary = game.step(4, { ...idle, forward: true, run: true }).exam;
  assert.equal(boundary.x, EXAM_ARENA.minX);
  assert.ok(Math.abs(boundary.z - turned.z) < 1e-6);
});

test('a timed dodge at the actual mark impact awards one counter, not an extra life or permanent damage boost', () => {
  const game = preview();
  firstWave(game);
  clearFirst(game);
  const warned = until(game, s => s.attack === 'ring' && s.hazard.elapsed >= 2.94, 10, 'last instant before the mark');
  const h = warned.hazard;
  const untilImpact = h.duration - h.elapsed;
  game.step(Math.max(0, untilImpact - .018), idle);
  game.press('ShiftLeft');
  const dodged = game.step(.026, idle).exam;
  assert.equal(dodged.hazard?.phase, 'impact');
  assert.ok(Math.hypot(dodged.x - h.x, dodged.z - h.z) < h.radius, 'the dodge protected an otherwise real hit');
  assert.equal(dodged.hp, warned.hp);
  assert.equal(dodged.lives, warned.lives);
  assert.equal(dodged.feedback.kind, 'perfect-dodge');
  assert.ok(dodged.perfectDodge > 0 && dodged.counterCharges === 1);
  const ready = until(game, s => !s.dodgeTime && !!targetMinion(s), 0.6, 'after the step');
  const hit = tick(game, aim(ready, targetMinion(ready)));
  assert.equal(hit.counterCharges, 0);
  assert.equal(hit.feedback.kind, 'counter-hit');
  const next = until(game, s => s.shotSerial > hit.shotSerial, 0.5, 'second hit',
    s => aim(s, targetMinion(s)));
  assert.equal(next.feedback.kind, 'ink-hit');
  assert.ok(next.feedback.amount < hit.feedback.amount);
});

test('three revivals require confirmation; a fourth defeat triggers rescue without restarting', () => {
  const game = preview();
  firstWave(game);
  clearFirst(game);
  const button = hud(game, 'revive');
  for (let remaining = 3; remaining > 0; remaining--) {
    const down = until(game, s => s.phase === 'failed', 90, 'waiting for revival ' + remaining);
    assert.equal(down.hp, 0);
    assert.equal(down.lives, remaining);
    assert.equal(down.hazard, null);
    assert.equal(button.hidden, false);
    assert.equal(game.step(1, idle).exam.lives, remaining);
    game.press('Escape');
    button.click();
    assert.equal(view(game).phase, 'failed', 'cannot revive behind the pause menu');
    assert.equal(view(game).lives, remaining);
    game.press('Escape');
    assert.equal(game.press('KeyR', true).exam.lives, remaining, 'held key should not buy a life');
    if (remaining === 2) game.press('Enter');
    else button.click();
    button.click();
    game.press('KeyR');
    const revived = tick(game);
    assert.equal(revived.phase, 'fight');
    assert.equal(revived.lives, remaining - 1);
    assert.equal(revived.boss, down.boss);
    assert.equal(revived.chapter, down.chapter);
    assert.match(hud(game, 'warn').textContent, /毫毛金光一闪/);
    assert.equal((hud(game, 'hairs').textContent.match(/✦/g) ?? []).length, remaining - 1);
    assert.ok(revived.hp > 0 && revived.protection > 1.8);
    assert.equal(game.step(1.3, idle).exam.hp, revived.hp);
  }
  const rescue = until(game, s => s.phase !== 'fight', 90, 'fourth defeat');
  assert.equal(rescue.phase, 'rescue');
  assert.equal(rescue.rescueReason, 'exhausted');
  assert.equal(rescue.lives, 0);
  assert.equal(rescue.enemies.length, 0);
  assert.equal(rescue.hazard, null);
  assert.equal(game.press('KeyR').exam.phase, 'rescue');
  const paused = game.press('Escape').exam;
  assert.deepEqual(game.step(3).exam, paused);
  game.press('Escape');
  const result = game.step(EXAM_RESCUE_DURATION + 2);
  assert.equal(result.exam, null);
  assert.match(result.ended, /成功逃离 · 试演/);
  assert.equal(game.step(3).ended, result.ended);
});

test('the real exam opens with one summon, a locked ring, a destructible orb and a folding page', () => {
  const game = leaveOverWall();
  assert.match(hud(game, 'line').textContent, /翻过去/);
  game.step(2.2);
  assert.match(hud(game, 'line').textContent, /你每次都问怎么出去/);
  const protectedBoss = until(game, s => s.phase === 'fight', 7, 'intro complete');
  const blocked = tick(game, aim(protectedBoss, protectedBoss.targets.find(t => t.id === 'boss')));
  assert.equal(blocked.boss, protectedBoss.maxBoss, 'direct hits do not reduce the protected bar');
  assert.match(hud(game, 'warn').textContent, /被保护/);
  const first = firstWave(game);
  assert.equal(first.chapter, 1);
  assert.equal(first.lives, 3);
  assert.equal(first.enemies.length, 1);
  assert.equal(first.maxBoss, 120);
  assert.equal(first.hazard, null);
  assert.equal(hud(game, 'food').textContent, '');
  assert.match(hud(game, 'weapon').textContent, /钢笔/);
  assert.doesNotMatch(hud(game, 'weapon').textContent, /金箍/);
  assert.equal(clearFirst(game).boss, 105);
  const ring = until(game, s => s.attack === 'ring', 10, 'ring is taught first');
  const { x, z } = ring.hazard;
  const moved = game.step(0.7, { ...idle, right: true }).exam;
  assert.equal(moved.hazard.x, x);
  assert.equal(moved.hazard.z, z);
  assert.ok(Math.hypot(moved.x - x, moved.z - z) > moved.hazard.radius);
  assert.equal(game.step(2.15, idle).exam.hazard.resolved, false, 'no hit at 2.85s');
  // The hit is settled at three seconds; the red cross may linger briefly afterwards.
  const settled = game.step(0.25, idle).exam;
  assert.equal(settled.hazard.resolved, true);
  assert.equal(settled.hp, ring.hp);
  assert.equal(game.step(0.35, idle).exam.hazard, null);
  const orb = until(game, s => !!s.targets.find(t => t.id === 'orb'), 10, 'orb follows ring');
  assert.equal(orb.attack, 'orb');
  assert.match(hud(game, 'warn').textContent, /火球/);
  const orbHP = orb.hazard.hp;
  assert.ok(orbHP > 0);
  const afterOrb = until(game, s => s.attack !== 'orb', 4, 'orb can be erased by the pen',
    s => aim(s, s.targets.find(t => t.id === 'orb')));
  assert.equal(afterOrb.phase, 'fight');
  assert.equal(afterOrb.boss, orb.boss);
  assert.equal(afterOrb.targets.some(t => t.id === 'orb'), false);
  assert.match(hud(game, 'warn').textContent, /火球碎了/);
  const fold = until(game, s => s.attack === 'fold', 10, 'sheet follows orb');
  assert.match(hud(game, 'warn').textContent, /留白/);
  assert.ok(fold.hazard.gapWidth > 0 && Number.isFinite(fold.hazard.gapX));
  const safe = until(game, s => s.attack !== 'fold', 8, 'walk through the blank part', s => ({
    left: s.x > s.hazard.gapX + 0.2, right: s.x < s.hazard.gapX - 0.2,
  }));
  assert.ok(Math.abs(safe.x - fold.hazard.gapX) < fold.hazard.gapWidth / 2);
  assert.equal(safe.lives, 3);
  assert.equal(safe.phase, 'fight');
});

test('every shade materializes before it can act, including the independent back-wall elite', () => {
  const game = preview();
  const summoned = firstWave(game);
  const raw = summoned.enemies[0];
  assert.ok(raw.spawnProtected && raw.spawnProgress < 1);
  assert.equal(raw.move, 0);
  assert.equal(raw.eliteSkill, null);
  const stillForming = tick(game, aim(summoned, targetMinion(summoned)));
  assert.equal(stillForming.enemies[0].hp, raw.maxHp);
  assert.ok(stillForming.enemies[0].spawnProgress > raw.spawnProgress);
  assert.equal(stillForming.aimTarget?.protected, true);
  clearFirst(game);
  const eliteWave = until(game, s => s.enemies.some(e => e.id === 'e5'), 45, 'an elite emerges independently', s => {
    const small = s.targets.find(t => t.kind !== 'boss' && t.kind !== 'orb' && t.kind !== 'backwall');
    return small ? aim(s, small) : {};
  });
  const unborn = eliteWave.enemies.find(e => e.id === 'e5');
  assert.equal(unborn.kind, 'backwall');
  assert.equal(unborn.maxHp, 30);
  assert.ok(unborn.spawnProtected && !unborn.eliteSkill);
  const telegraph = until(game, s => s.enemies.some(e => e.id === 'e5' && e.eliteSkill?.phase === 'telegraph'),
    14, 'an elite gets its own stamp');
  const active = telegraph.enemies.find(e => e.id === 'e5');
  assert.equal(active.spawnProgress, 1);
  assert.equal(active.spawnProtected, false);
  assert.equal(active.eliteSkill.kind, 'stamp');
  assert.ok(active.eliteSkill.radius > 0);
  assert.notEqual(telegraph.hazard, active.eliteSkill);
  game.press('KeyQ');
  assert.equal(view(game).enemies.find(e => e.id === 'e5').eliteSkill, null, 'interrupt cancels the elite telegraph too');
});

test('the second-chapter preview grows visibly, and Space jumps the expanding footfall', () => {
  const game = createHeadlessGame({ search: '?boss=2', seed: 93 });
  game.start();
  const transition = until(game, s => s.phase === 'transition', 10, 'phase-two preview transforms');
  assert.equal(transition.maxBoss, 240);
  assert.equal(transition.enemies.length, 0);
  const growing = game.step(1.1, idle).exam;
  assert.ok(growing.bossScale > transition.bossScale && growing.bossScale < 5.1);
  const second = until(game, s => s.phase === 'fight' && s.chapter === 2, 4, 'corporeal chapter');
  assert.equal(second.boss, 240);
  assert.equal(second.bossScale, second.zoom * 3);

  const windup = until(game, s => s.attack === 'stomp', 6, 'giant lifts its foot');
  const base = windup.hazard;
  assert.equal(base.radius, 4.8, 'the close stomp and its warning keep the same size');
  assert.equal(base.outerRadius, 13.2, 'the outer wave now covers the larger marked radius');
  assert.ok(base.waveDuration > 1.5, 'wider wave is given time to travel');
  const farther = until(game, s => Math.hypot(s.x - base.x, s.z - base.z) >= base.radius + 1.25,
    1.2, 'retreat to the wave band', () => ({ back: true }));
  assert.ok(Math.hypot(farther.x - base.x, farther.z - base.z) < base.outerRadius - 0.5);
  const impact = until(game, s => s.hazard?.phase === 'impact', 2, 'core impact precedes wave');
  assert.equal(impact.hp, farther.hp);
  assert.equal(impact.hazard.waveRadius, impact.hazard.radius);
  assert.match(hud(game, 'warn').textContent, /空格跳/);
  game.press('Space');
  const crossed = until(game, s => s.hazard?.waveCrossed, 0.65, 'visible wave crosses jumping player');
  assert.ok(crossed.y >= EXAM_JUMP.clearance);
  assert.ok(crossed.hazard.waveRadius > impact.hazard.waveRadius);
  assert.equal(crossed.hp, impact.hp);
  assert.equal(crossed.dodgeTime, 0, 'jump is not a dodge');
  assert.equal(crossed.feedback.kind, 'jump-clear');
  assert.equal(game.step(0.7, idle).exam.y, 0);
});

test('pen-only escape exhausts a finite first bar, baits the second and triggers a single ending', () => {
  const game = leaveOverWall();
  const start = firstWave(game);
  const ledger = new Map();
  let previous = start;
  const transition = until(game, s => s.phase === 'transition', 65, 'first bar cleared', s => {
    assert.equal(s.phase, 'fight');
    assert.equal(s.chapter, 1);
    for (const e of s.enemies) ledger.set(e.id, e.maxHp);
    const active = new Set(s.enemies.map(e => e.id));
    const spent = [...ledger].reduce((sum, [id, max]) => active.has(id) ? sum : sum + max, 0);
    assert.equal(s.boss, 120 - spent, 'one bar deduction per fully defeated summon');
    assert.ok(s.enemies.length <= 3);
    previous = s;
    const target = targetMinion(s);
    return target ? aim(s, target) : {};
  });
  assert.deepEqual([...ledger.values()].sort((a,b) => a - b), [15, 15, 15, 15, 30, 30]);
  assert.equal(transition.enemies.length, 0);
  assert.equal(transition.hazard, null);
  assert.ok(previous.boss > 0);
  assert.equal(transition.boss, 0);
  const reloading = game.step(1.35, idle).exam;
  assert.ok(reloading.boss > 0 && reloading.boss < 240 && reloading.trail < reloading.boss);
  const second = until(game, s => s.phase === 'fight' && s.chapter === 2, 8, 'new bar');
  assert.equal(second.boss, 240);
  assert.equal(second.maxBoss, 240);
  assert.equal(second.bossScale, second.zoom * 3);
  assert.equal(second.hp, transition.hp, 'no stale hit crosses the break');
  assert.equal(second.enemies.length, 0);
  const seen = new Set();
  const miss = until(game, s => s.grabMiss, 30, 'baited grab should expose a recovery window', s => {
    assert.equal(s.phase, 'fight');
    if (s.attack) seen.add(s.attack);
    if (s.attack === 'sweep') return { left: s.hazard.side > 0, right: s.hazard.side < 0 };
    if (s.attack === 'grab' || s.attack === 'stomp') {
      return { left: s.hazard.x >= 0, right: s.hazard.x < 0, run: true };
    }
    return {};
  });
  assert.deepEqual([...seen], ['stomp', 'sweep', 'grab']);
  assert.ok(miss.recovery > 0);
  const finish = until(game, s => s.phase === 'finisher', 45, 'ten percent threshold', s => {
    assert.equal(s.phase, 'fight');
    assert.ok(s.boss > 24);
    return aim(s, s.targets.find(t => t.id === 'boss'));
  });
  assert.equal(finish.boss, 24);
  assert.equal(finish.lives, 0);
  assert.equal(finish.hazard, null);
  assert.equal(finish.enemies.length, 0);
  assert.ok(second.lives > 0, 'forced rescue must be exercised with unspent lives');
  const rescue = until(game, s => s.phase === 'rescue', 4, 'cinematic, not a retry', s => {
    assert.equal(s.phase, 'finisher');
    assert.equal(s.boss, 24);
    return { fire: true };
  });
  assert.equal(rescue.lives, 0);
  assert.equal(rescue.boss, 24);
  assert.equal(rescue.rescueReason, 'finisher');
  assert.equal(hud(game, 'revive').hidden, true);
  game.step(1.83 - view(game).clock, idle);
  assert.match(hud(game, 'line').textContent, /大圣/);
  assert.equal(hud(game, 'speaker').textContent, '你');
  game.step(2.48 - view(game).clock, idle);
  assert.match(hud(game, 'line').textContent, /我们会再见面的/);
  assert.equal(hud(game, 'speaker').textContent, '大圣');
  for (const cue of nightmareMonologue) {
    const time = cue.start + .25, expected = cue.text;
    game.step(time - view(game).clock, idle);
    assert.equal(hud(game, 'speaker').textContent, '张三');
    assert.equal(hud(game, 'line').textContent, expected);
  }
  const preImpact = game.step(EXAM_RESCUE_BEATS.palmImpact - .1 - view(game).clock);
  assert.equal(preImpact.exam.phase, 'rescue');
  assert.equal(preImpact.exam.boss, 24);
  assert.equal(preImpact.ended, null);
  assert.equal(game.step(0.35).exam.boss, 0);
  const passing = until(game, s => s.phase === 'pass', 3, 'gold fades before the ending');
  assert.equal(passing.boss, 0);
  assert.equal(game.getState().ended, null);
  const result = game.step(3);
  assert.equal(result.exam, null);
  assert.match(result.ended, /成功逃离 · 后墙 · 翻墙/);
  assert.equal(game.document.getElementById('victory-summary').hidden, false);
  assert.match(game.document.getElementById('victory-path').textContent, /后墙 · 翻墙.*离校用时/);
  assert.match(game.document.getElementById('victory-stats').textContent, /回档 0 次/);
  assert.match(game.document.getElementById('victory-memory').textContent, /风/);
  assert.equal(game.step(12).ended, result.ended);
});

test('cinematic keeps six directional replies and palm contact after Zhang San speaks', () => {
  assert.deepEqual(strikes.map(s => s.direction), ['front', 'back', 'left', 'top', 'right', 'front']);
  assert.deepEqual(strikes.map(s => s.hit), EXAM_RESCUE_BEATS.combo);
  assert.deepEqual(strikes.filter(s => s.counter).map(s => s.direction), ['front', 'back', 'left', 'top', 'right', 'front']);
  assert.ok(EXAM_RESCUE_BEATS.releaseHit < strikes[0].start);
  assert.ok(strikes.at(-1).end < EXAM_RESCUE_BEATS.dharmaStart);
  assert.ok(EXAM_RESCUE_BEATS.finalLineStart < EXAM_RESCUE_BEATS.palmImpact);
  assert.ok(EXAM_RESCUE_BEATS.palmImpact < EXAM_RESCUE_BEATS.finalLineEnd);
  assert.ok(EXAM_RESCUE_BEATS.palmImpact < EXAM_RESCUE_DURATION);
  assert.equal(EXAM_DHARMA_SCALE, 10);
  assert.equal(EXAM_RESCUE_BEATS.palmImpact - EXAM_RESCUE_BEATS.dharmaStart, 10);
  assert.deepEqual(nightmareMonologue.map(x => x.text), ['是你....', '哈哈，好啊', '那恭喜你了']);
  const poseAt = clock => examCinematicBoss({phase:'rescue', rescueReason:'finisher', clock});
  for (const window of counterWindows) {
    const reply = poseAt(window.slash);
    assert.ok(Math.abs(reply.counter - window.power) < .01);
    assert.equal(reply.counterDirection, window.direction);
    assert.ok(reply.step > .45 && reply.stepTravel > .5);
    const missed = poseAt(window.stop + .065);
    assert.ok(missed.search > .24);
    assert.equal(missed.counter, 0);
  }
  assert.equal(poseAt(strikes.at(-1).hit).kneel, 0);
  assert.equal(poseAt(EXAM_RESCUE_BEATS.dharmaStart).kneel, 1);
  assert.ok(poseAt(counterWindows[1].slash).turn < -2.2);
  assert.equal(poseAt(EXAM_RESCUE_BEATS.finalLineStart + 2).lookUp, 1);
  assert.equal(poseAt(EXAM_RESCUE_BEATS.palmImpact - .02).collapse, 0);
  assert.ok(poseAt(EXAM_RESCUE_BEATS.palmImpact + .2).collapse > 0);
  for (const [i,strike] of strikes.entries()) {
    const pose = poseAt(strike.counterAt);
    assert.ok(pose.counter > 0);
    assert.equal(pose.counterSide, counterWindows[i].side);
  }
});
test('direct boss routes start combat without old intro; finish route starts at the locked bar', () => {
  for (const [search, chapter, maxBoss] of [['', 1, 120], ['?phase=2', 2, 240]]) {
    const game = createHeadlessGame({ pathname: '/boss', search, seed: 92 });
    game.start();
    const state = view(game);
    assert.equal(state.phase, 'fight');
    assert.equal(state.chapter, chapter);
    assert.equal(state.maxBoss, maxBoss);
    assert.equal(state.boss, maxBoss);
    assert.equal(state.ammo, 24);
  }
  const preview = createHeadlessGame({ pathname: '/boss/', search: '?phase=finish', seed: 92 });
  preview.start();
  const finish = preview.step(.03).exam;
  assert.equal(finish.phase, 'finisher');
  assert.equal(finish.boss, 24);
  const lifted = preview.step(1).exam;
  assert.equal(lifted.phase, 'finisher');
  assert.ok(examCinematicBoss(lifted).lift > 0);
  assert.equal(until(preview, s => s.phase === 'rescue', EXAM_FINISHER_LIFT_DURATION + .2, 'lift ends in rescue').phase, 'rescue');
  assert.equal(until(preview, s => s.phase === 'pass', EXAM_RESCUE_DURATION + .3, 'rescue ends in victory').phase, 'pass');
});
test('V5 floor is roughly five times larger and has no internal walking clamps', () => {
  const oldArea = 28 * (20 - 5.7);
  const area = (EXAM_ARENA.maxX-EXAM_ARENA.minX) * (EXAM_ARENA.maxZ-EXAM_ARENA.minZ);
  assert.ok(Math.abs(area / oldArea - 5) < .03);
  const game = preview();
  firstWave(game);
  // Drive straight through former bounds, then stop at the actual boundary.
  const rear = game.step(4, { ...idle, back: true }).exam;
  assert.equal(rear.z, EXAM_ARENA.maxZ);
  assert.ok(rear.z > 20);
  const front = game.step(6, { ...idle, forward: true }).exam;
  assert.equal(front.z, EXAM_ARENA.minZ);
  assert.ok(front.z < 5.7);
});

test('rifle reloads automatically at zero, ignores an extra R and still supports early manual reload', () => {
  const game = preview();
  assert.equal(firstWave(game).ammo, 24);
  assert.equal(game.press('KeyR').exam.reloadTime, 0, 'the full magazine is not reloaded');
  game.keyDown('KeyF');
  const empty = until(game, s => s.ammo === 0, 4.0, 'last shot starts reload');
  game.keyUp('KeyF');
  assert.equal(empty.shotSerial, 24);
  assert.ok(empty.reloadTime > 1.25);
  assert.equal(game.press('KeyR').exam.reloadTime, empty.reloadTime, 'manual R does not restart the automatic reload');
  game.keyDown('KeyF');
  const blocked = game.step(.55, idle).exam;
  assert.equal(blocked.shotSerial, 24, 'holding fire cannot shoot during reload');
  assert.equal(blocked.ammo, 0);
  const resumed = game.step(blocked.reloadTime + .18, idle).exam;
  game.keyUp('KeyF');
  assert.ok(resumed.shotSerial > 24 && resumed.ammo < 24, 'held trigger resumes after reload');
  const partiallyUsed = game.press('KeyR').exam;
  assert.ok(partiallyUsed.reloadTime > 1.25);
  assert.equal(game.step(1.45, idle).exam.ammo, 24, 'manual refill does not deplete reserve');
});

test('V5 rifle hits for half its old base damage and keeps 40 percent of the old upward kick', () => {
  const game = preview();
  firstWave(game);
  const ready = until(game, s => !s.enemies[0]?.spawnProtected, 2, 'first shade becomes targetable');
  const before = ready.enemies[0].hp;
  const after = tick(game, aim(ready, targetMinion(ready)));
  assert.ok(Math.abs(before - after.enemies[0].hp - .90) < 1e-8);
  assert.ok(Math.abs(after.recoilPitch - .0092) < 1e-8);
  assert.equal(after.ammo, ready.ammo - 1);
});

test('map shows only the next requested errand, then follows the selected route', () => {
  const game = createHeadlessGame({search:'?test&x=60.8&y=0.09&z=52.7', seed:42});
  const step = () => game.step(0.05);
  const talk = () => { game.press('KeyF'); step(); };
  const choose = text => {
    const index = game.getState().dialogue?.options.indexOf(text) ?? -1;
    assert.ok(index >= 0, text);
    assert.equal(game.choose(index),true);
    step();
  };
  const mapGoal = () => {
    game.press('KeyM');
    const text = game.document.getElementById('map-goal').textContent;
    assert.equal(game.document.getElementById('map-intel-markers').children.length,1);
    game.press('KeyM');
    return text;
  };
  step();
  talk();
  choose('....');
  choose('行，我去小卖部。');
  assert.match(mapGoal(), /小卖部/);
  game.give('cola','可乐');
  assert.match(mapGoal(), /运动场/);
  talk();
  choose('买到了');
  choose('我没拿到请假条，还有别的办法吗？');
  choose('狗洞是什么情况');
  choose('明白了');
  assert.match(mapGoal(), /器材室/);
  game.give('pliers','钳子');
  assert.match(mapGoal(), /按住 F/);
  game.give('leave-slip-blank','请假条（未签名）');
  talk();
  choose('我拿到条了');
  choose('收好请假条');
  assert.match(mapGoal(), /正门/);
});