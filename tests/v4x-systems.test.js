import assert from 'node:assert/strict';
import test from 'node:test';
import { createHeadlessGame } from '../src/app/headless.js';
import { createDreamState } from '../src/core/checkpoint.js';

const FRAME = 0.05;
const OPTIONS = { search: '?test', seed: 42 };

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
}

function failAtFrontDoor(sessionStorage, game = createHeadlessGame({ ...OPTIONS, sessionStorage })) {
  game.step(2.65, { right: true });
  game.step(1.8, { right: false, forward: true });
  game.step(0.35, { forward: false, right: true });
  game.step(0.75, { right: false });
  return game;
}

test('dread persists across same-tab restarts and the tenth defeat starts a new dream', () => {
  const sessionStorage = memoryStorage();
  for (let death = 1; death <= 9; death++) {
    const state = failAtFrontDoor(sessionStorage).getState();
    assert.equal(state.dread.value, death * 10);
    assert.equal(state.ended, '走前门太嚣张了，我还是走后门吧');
  }
  const game = createHeadlessGame({ ...OPTIONS, sessionStorage });
  assert.equal(game.getState().dread.value, 90);
  const defeated = failAtFrontDoor(sessionStorage, game).getState();
  assert.equal(defeated.dread.value, 100);
  assert.equal(defeated.ended, '沉沦在噩梦中了');
  assert.equal(game.document.getElementById('dread-blackout').classList.contains('active'), true);
  game.step(1.5);
  assert.equal(game.document.getElementById('ending-text').textContent, '沉沦在噩梦中了');
  game.document.getElementById('ending-options').children[0].click();
  assert.equal(createDreamState({ sessionStorage }).value, 0);
});

test('a broken dread meter stays disabled until a full nightmare resets the cycle', () => {
  const sessionStorage = memoryStorage();
  const dream = createDreamState({ sessionStorage });
  dream.fail();
  dream.breakMeter();
  assert.equal(dream.fail(), 0);
  assert.equal(createDreamState({ sessionStorage }).broken, true);
  dream.reset();
  assert.equal(createDreamState({ sessionStorage }).value, 0);
  assert.equal(createDreamState({ sessionStorage }).broken, false);
});

test('Wukong breaks dread, grants both story items, and the reusable hoop freezes and releases one NPC', () => {
  const sessionStorage = memoryStorage();
  const game = createHeadlessGame({ search: '?test&x=42&y=0.2&z=13.54', seed: 42, sessionStorage });
  game.step(2);
  assert.equal(game.getState().dread.broken, true);
  assert.equal(game.getState().dialogue?.speaker, '大圣');
  game.choose(0);
  game.choose(0);
  const inventory = game.getState().inventory;
  const hoopIndex = inventory.slots.findIndex(item => item?.id === 'golden-hoop');
  assert.ok(inventory.slots.some(item => item?.id === 'monkey-hair'));
  assert.ok(hoopIndex >= 0);
  assert.equal(failAtFrontDoor(sessionStorage).getState().dread.value, 0);

  game.teleport(-65.6, 0, 39.3, Math.PI / 2, -0.3);
  let state = game.step(FRAME);
  assert.equal(state.target?.id, 'backwall-teacher');
  game.select(hoopIndex);
  game.press('KeyF');
  state = game.step(FRAME);
  assert.equal(state.encounters.frozenId, 'backwall-teacher');
  const frozenPosition = { ...state.route.teacher };
  state = game.step(2);
  assert.deepEqual(state.route.teacher, frozenPosition);
  assert.equal(state.ended, null);
  game.press('KeyF');
  state = game.step(FRAME);
  assert.equal(state.encounters.frozenId, null);
  assert.equal(game.document.getElementById('fps').textContent.endsWith('FPS'), true);
});

test('the selected hoop binds and retrieves NPCs at up to 25 m without going through walls or extending normal interactions', () => {
  const game = createHeadlessGame({ search: '?test&x=-43.2&y=0&z=39.3', seed: 42 });
  game.give('golden-hoop', '金箍');
  game.give('cola', '可乐');
  const slots = game.getState().inventory.slots;
  const aimAtTeacher = (x) => {
    game.teleport(x, 0, 39.3, Math.PI / 2, -0.022);
    return game.step(FRAME);
  };
  const interact = () => {
    game.press('KeyF');
    return game.step(FRAME);
  };

  game.select(slots.findIndex(item => item?.id === 'cola'));
  assert.equal(aimAtTeacher(-43.2).target, null, 'ordinary F cannot aim at the teacher from 24.5 m');
  assert.equal(interact().encounters.frozenId, null);
  game.select(slots.findIndex(item => item?.id === 'golden-hoop'));
  assert.equal(aimAtTeacher(-43.2).target?.id, 'backwall-teacher');
  assert.equal(interact().encounters.frozenId, 'backwall-teacher');

  const wall = game.world.addBox({ x: -58.2, y: 0, z: 38.8 }, { x: -58, y: 3, z: 39.8 });
  assert.equal(game.step(FRAME).target, null, 'an obstacle blocks the extended aim ray');
  assert.equal(interact().encounters.frozenId, 'backwall-teacher', 'the hoop stays bound behind a wall');
  game.world.removeBox(wall);
  assert.equal(interact().encounters.frozenId, null, 'the hoop is recoverable from the same long range');

  assert.equal(aimAtTeacher(-41).target, null, 'the teacher is out of reach beyond 25 m');
  assert.equal(interact().encounters.frozenId, null);
});

test('twelve-slot restore keeps old saves and serializes shop counters', () => {
  const game = createHeadlessGame({ search: '?test&x=-55.63&y=0.6&z=52.89', seed: 42 });
  game.step(1);
  const checkpoint = game.getCheckpoint();
  assert.ok(checkpoint);
  const saved = { selected: 7, slots: Array(8).fill(null), shop: {
    money: 4, boughtCola: true, snacks: { chips: 2, cookies: 0, 'spicy-snack': 1 }, products: [],
  } };
  saved.slots[0] = { id: 'cola', name: '可乐' };
  // 通过读档路径恢复旧档，格位必须扩到 12，已购买状态不能丢失。
  checkpoint.inventory = saved;
  const restored = createHeadlessGame({ ...OPTIONS, resumeCheckpoint: checkpoint });
  const state = restored.getState().inventory;
  assert.equal(state.slots.length, 12);
  assert.equal(state.selected, 7);
  assert.equal(state.slots[0].id, 'cola');
  assert.deepEqual(state.shop.snacks, saved.shop.snacks);
  assert.equal(state.shop.money, 4);
});
