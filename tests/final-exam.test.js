import assert from 'node:assert/strict';
import test from 'node:test';
import { createHeadlessGame } from '../src/app/headless.js';
import { EXAM_ARENA, EXAM_DODGE, EXAM_JUMP } from '../src/sequences/exam-arena.js';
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
  return game;
}

function leaveOverWall() {
  const game = createHeadlessGame({ search: '?test&x=-71.5&y=1.55&z=42', seed: 42 });
  game.teleport(-71.5, 1.55, 42, Math.PI / 2);
  game.step(0.45, { forward: true, run: true });
  game.step(0.8, idle);
  return game;
}

function targetMinion(s) {
  return s.targets.find(t => s.enemies.some(e => e.id === t.id));
}

function firstWave(game) {
  return until(game, s => s.phase === 'fight' && !!targetMinion(s), 12, 'first wave');
}

function clearFirst(game) {
  return until(game, s => s.boss < s.maxBoss, 6, 'the first summon must advance the exam',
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
  const boundary = game.step(3, { ...idle, forward: true, run: true }).exam;
  assert.equal(boundary.x, EXAM_ARENA.minX);
  assert.ok(Math.abs(boundary.z - turned.z) < 1e-6);
});

test('a timed dodge at the actual mark impact awards one counter, not an extra life or permanent damage boost', () => {
  const game = preview();
  firstWave(game);
  clearFirst(game);
  const warned = until(game, s => s.attack === 'ring' && s.hazard.elapsed >= 2.94, 10, 'last instant before the mark');
  const h = warned.hazard;
  game.press('ShiftLeft');
  const dodged = until(game, s => s.hazard?.phase === 'impact', 0.2, 'one impact frame');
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
  const result = game.step(12);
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
  const eliteWave = until(game, s => s.enemies.some(e => e.id === 'e5'), 28, 'an elite emerges independently', s => {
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
  const finish = until(game, s => s.phase === 'finisher', 38, 'one-third threshold', s => {
    assert.equal(s.phase, 'fight');
    assert.ok(s.boss > 80);
    return aim(s, s.targets.find(t => t.id === 'boss'));
  });
  assert.equal(finish.boss, 80);
  assert.equal(finish.lives, 0);
  assert.equal(finish.hazard, null);
  assert.equal(finish.enemies.length, 0);
  assert.ok(second.lives > 0, 'forced rescue must be exercised with unspent lives');
  const rescue = until(game, s => s.phase === 'rescue', 4, 'cinematic, not a retry', s => {
    assert.equal(s.phase, 'finisher');
    assert.equal(s.boss, 80);
    return { fire: true };
  });
  assert.equal(rescue.lives, 0);
  assert.equal(rescue.boss, 80);
  assert.equal(rescue.rescueReason, 'finisher');
  assert.equal(hud(game, 'revive').hidden, true);
  game.step(3, idle);
  assert.match(hud(game, 'line').textContent, /大圣/);
  game.step(0.9);
  assert.match(hud(game, 'line').textContent, /我们会再见面的/);
  const preImpact = game.step(2.9);
  assert.equal(preImpact.exam.phase, 'rescue');
  assert.equal(preImpact.exam.boss, 80);
  assert.equal(preImpact.ended, null);
  assert.equal(game.step(0.35).exam.boss, 0);
  const passing = until(game, s => s.phase === 'pass', 2, 'gold fades before the ending');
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