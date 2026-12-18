import assert from 'node:assert/strict';
import test from 'node:test';
import { createHeadlessGame } from '../src/app/headless.js';
import { createBackwallRoute } from '../src/behavior/backwall-route.js';
import { Vector3, Scene } from '../vendor/three/three.module.js';

const FRAME = 0.05;
const createAt = (x, y, z, options = {}) => createHeadlessGame({
  search: `?test&x=${x}&y=${y}&z=${z}`, seed: 42, ...options,
});

function press(game, code) {
  game.press(code);
  return game.step(FRAME);
}

function aimFrom(game, from, target) {
  const dx = target[0] - from[0], dz = target[2] - from[2];
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.atan2(target[1] - from[1] - 1.58, Math.hypot(dx, dz));
  game.teleport(...from, yaw, pitch);
  return game.step(FRAME);
}

test('jumping towards either third-floor bridge railing stays on the bridge', () => {
  const game = createAt(23.62, 8, 8.02);
  for (const [x, yaw] of [[22, Math.PI / 2], [25.5, -Math.PI / 2]]) {
    game.teleport(x, 8, 8.02, yaw);
    const { position } = game.step(0.8, { forward: true, jump: true }).player;
    assert.ok(position[0] > 21.5 && position[0] < 26);
    assert.equal(position[1], 8);
  }
});

test('the remaining low wall still supports the original vault exit', () => {
  const game = createAt(-71.5, 1.55, 42);
  game.teleport(-71.5, 1.55, 42, Math.PI / 2);
  const state = game.step(0.45, { forward: true, run: true });
  assert.equal(state.ended, null);
  assert.equal(state.exam, null);
  assert.equal(state.outsideTransition.active, true);
  const atWall = state.player.position;
  game.keyDown('KeyW');
  assert.deepEqual(game.step(2).player.position, atWall);
  game.press('Escape');
  const paused = game.getState().outsideTransition.time;
  assert.equal(game.step(1).outsideTransition.time, paused);
  game.press('Escape');
  assert.equal(game.press('Enter', true).exam, null);
  const entered = game.press('Enter');
  assert.equal(entered.outsideTransition, null);
  assert.match(entered.exam.route, /后墙 · 翻墙/);
  assert.deepEqual(game.step(.05).player.position, atWall);
});

test('the north-wall wire can still be cut and the crawl exit can be used', () => {
  const game = createAt(-55, 0, -20);
  assert.equal(game.give('pliers', '钳子'), true);
  assert.equal(game.step(FRAME).route.objective, '去狗洞尝试剪开铁丝网');
  const cut = game.step(5.15, { holdInteract: true }).route;
  assert.equal(cut.wireOpened, true);
  assert.equal(cut.objective, '可以爬出去了');
  const state = game.step(2.2, { holdInteract: false, crouch: true, forward: true });
  assert.equal(state.ended, null);
  assert.match(state.exam.route, /后墙 · 狗洞/);
});

function createEquipmentSearch(rolls) {
  const searchSpots = ['纸箱', '抽屉'].map((label, index) => ({
    x: index, y: 0, z: 0, label, heat: 4 + index, mesh: { visible: true },
  }));
  const player = { body: { pos: new Vector3() }, world: {} };
  const items = new Set();
  const events = [];
  const route = createBackwallRoute({
    scene: new Scene(), player,
    campus: {
      searchSpots, pickups: [], wall: { x1: -20, z1: -20 }, rearGate: {},
      hole: { x1: -2, x2: 2 }, holeWire: { mesh: {} },
      rearTeacherSeat: new Vector3(-25, 0, 0), lowWall: { z1: 0, z2: 1 },
    },
    inventory: { has: id => items.has(id), add: id => (items.add(id), true) },
    random: () => rolls.shift() ?? 0.5,
    notify: text => events.push(text),
    onHeat: amount => events.push(amount),
    onNoise: () => events.push('noise'),
    onRacket: (label, extra) => events.push([label, extra]),
  });
  return { route, spots: route.interactables.slice(0, searchSpots.length), player, items, events };
}

test('equipment search sweeps back after F and opens the selected container on a timed confirmation', () => {
  const { route, spots, items, events } = createEquipmentSearch([0.75, 0.5]);
  const idle = route.update(2, true);
  assert.equal(idle.searching, false);
  assert.equal(idle.searchDanger, null);
  assert.equal(idle.searchInDanger, false);
  assert.equal(spots[1].interact(), true);
  const start = route.update(0, false);
  assert.equal(start.searchSpot, '抽屉');
  assert.equal(start.searchProgress, 0);
  assert.deepEqual(start.searchDanger, { start: 0.44, end: 0.67 });
  assert.ok(route.update(1.3, false).searchProgress > 0.89);
  assert.equal(spots[1].interact(), false);
  const returning = route.update(0.8, false);
  assert.ok(returning.searchProgress < 0.89);
  assert.equal(returning.searchInDanger, true);
  assert.equal(returning.openedSpots, 0);
  assert.deepEqual(events, []);

  route.stopSearch();
  const opened = route.update(0, false);
  assert.equal(opened.searching, false);
  assert.equal(opened.openedSpots, 1);
  assert.equal(items.has('pliers'), true);
  assert.equal(spots[1].mesh.visible, false);
  assert.deepEqual(events.slice(0, 2), [5, 'noise']);
  assert.equal(spots[1].interact(), false);
});

test('equipment search only charges the first two misses and walking away cancels it', () => {
  const { route, spots, player, items, events } = createEquipmentSearch([0.75]);
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal(spots[0].interact(), true);
    route.stopSearch();
    assert.equal(route.searching, false);
  }
  assert.deepEqual(events, [['纸箱', 3], ['纸箱', 3], ['纸箱', 0]]);
  assert.equal(route.update(0, false).openedSpots, 0);
  assert.equal(spots[0].mesh.visible, true);

  assert.equal(spots[0].interact(), true);
  assert.equal(route.update(0.8, false).searchInDanger, true);
  player.body.pos.x = 6;
  assert.equal(route.update(FRAME, false).searching, false);
  route.stopSearch();
  assert.equal(events.length, 3);

  player.body.pos.x = 0;
  assert.equal(spots[0].interact(), true);
  assert.equal(route.update(0.8, false).searchInDanger, true);
  route.stopSearch();
  assert.equal(items.has('pliers'), false);
  assert.equal(route.update(0, false).openedSpots, 1);
  assert.deepEqual(events.slice(3, 5), [4, 'noise']);
});

test('C toggles crouching and a repeated keydown keeps the current stance', () => {
  const game = createAt(-69, 0, 48.5);
  game.step(0.2);
  assert.equal(press(game, 'KeyC').player.crouching, true);
  assert.equal(game.step(0.2).player.crouching, true);
  game.press('KeyC', true);
  assert.equal(game.step(FRAME).player.crouching, true);
  assert.equal(press(game, 'KeyC').player.crouching, false);
});

test('the second-floor east stair door stays locked when the player presses F', () => {
  const game = createAt(24.6, 4, 1.66);
  game.teleport(24.6, 4, 1.66, -Math.PI / 2);
  assert.equal(game.step(FRAME).target?.id, 'east-stair-door-2f');
  press(game, 'KeyF');
  assert.equal(game.document.getElementById('center-fade').textContent, '门从另一边锁上了');
  const state = game.step(0.8, { forward: true });
  assert.ok(state.player.position[0] < 25.97);
});

test('Zhang San updates the objective for cola and the signed front-gate route', () => {
  const game = createAt(60.8, 0.09, 52.7);
  game.step(FRAME);
  function choose(text) {
    const index = game.getState().dialogue?.options.indexOf(text) ?? -1;
    assert.ok(index >= 0, text);
    game.choose(index);
    return game.step(FRAME);
  }
  assert.equal(press(game, 'KeyF').dialogue?.speaker, '张三');
  choose('....');
  assert.equal(choose('行，我去小卖部。').route.objective, '去小卖部弄瓶可乐吧');
  game.give('cola', '可乐');
  game.give('leave-slip-blank', '请假条（未签名）');
  assert.equal(game.step(FRAME).route.objective, '回去给张三可乐');
  press(game, 'KeyF');
  choose('买到了');
  choose('条子我拿到了，帮我签一下。');
  assert.equal(choose('收好请假条').route.objective, '可以从正门溜出去了');
});

for (const [choice, objective, rearWallKnown, dogHoleKnown] of [
  ['后墙是什么情况', /找椅子垫脚.*翻过矮墙/, true, false],
  ['狗洞是什么情况', /去器材室看看是否可以找一把钳子/, true, true],
  ['算了我还是去办公室试一下拿条子吧', /回去办公室拿请假条/, false, false],
]) {
  test(`Zhang San updates the objective and follow-up menu for ${choice}`, () => {
    const game = createAt(60.8, 0.09, 52.7);
    game.give('cola', '可乐');
    game.step(FRAME);
    function choose(text) {
      const index = game.getState().dialogue?.options.indexOf(text) ?? -1;
      assert.ok(index >= 0, text);
      assert.equal(game.choose(index), true);
      return game.step(FRAME);
    }
    press(game, 'KeyF');
    choose('....');
    choose('行，我去小卖部。');
    press(game, 'KeyF');
    choose('买到了');
    assert.deepEqual(choose('我没拿到请假条，还有别的办法吗？').dialogue.options, [
      '后墙是什么情况', '狗洞是什么情况', '算了我还是去办公室试一下拿条子吧',
    ]);
    const branch = choose(choice);
    assert.match(branch.route.objective, objective);
    const closed = branch.dialogue ? choose('明白了') : branch;
    assert.equal(closed.dialogue, null);
    assert.match(closed.route.objective, objective);
    assert.equal(closed.intel.rearWallKnown, rearWallKnown);
    assert.equal(closed.intel.dogHoleKnown, dogHoleKnown);
    if (dogHoleKnown) assert.equal(game.document.getElementById('center-fade').textContent, '地图已更新');

    const { dialogue } = press(game, 'KeyF');
    assert.equal(dialogue.text, '咋了');
    assert.deepEqual(dialogue.options, ['我拿到条了', '没事']);
    assert.equal(game.choose(0), false);
    assert.equal(choose('没事').dialogue, null);
    game.give('leave-slip-blank', '请假条（未签名）');
    press(game, 'KeyF');
    assert.equal(choose('我拿到条了').dialogue.text, '行');
    assert.equal(choose('收好请假条').route.objective, '可以从正门溜出去了');
    assert.equal(game.document.getElementById('center-fade').textContent, '好了，出门的时候自然点，别自己先露怯。');
  });
}

test('Zhang San signals completed conversations after inventory and route updates', async () => {
  const { createPeClass } = await import('../src/behavior/pe-class.js');
  let card;
  const events = [];
  const items = new Set(['cola']);
  const peClass = createPeClass({
    peClass: { students: [{ position: { clone: () => ({}), set() {} }, rotation: {} }], friendIndex: 0 },
    inventory: { has: id => items.has(id), remove: id => items.delete(id), add: id => !!items.add(id) },
    showDialogue: next => { card = next; return true; },
    onMapIntel: intel => events.push(intel),
    onFade: text => events.push(text),
    onConversationFinished: () => {
      assert.equal(peClass.isBusy(), false);
      const { stage, routeChoice } = peClass.serialize();
      events.push({ stage, routeChoice, items: [...items] });
    },
  });
  const { interact } = peClass.interactables[0];
  const choose = index => card.options[index].onSelect();
  interact();
  choose(0);
  assert.deepEqual(events, []);
  choose(0);
  assert.deepEqual(events.splice(0), [{ stage: 'cola', routeChoice: null, items: ['cola'] }]);
  interact();
  choose(0);
  choose(0);
  choose(1);
  assert.deepEqual(events, []);
  choose(0);
  choose(0);
  assert.deepEqual(events.splice(0), [
    { rearWall: true, dogHole: true },
    '地图已更新',
    { stage: 'return', routeChoice: 'hole', items: [] },
  ]);
  interact();
  choose(1);
  assert.deepEqual(events.splice(0), [{ stage: 'return', routeChoice: 'hole', items: [] }]);
  items.add('leave-slip-blank');
  interact();
  choose(0);
  assert.deepEqual(events, []);
  choose(0);
  assert.deepEqual(events, [
    '好了，出门的时候自然点，别自己先露怯。',
    { stage: 'return', routeChoice: 'signed', items: ['leave-slip'] },
  ]);
});

test('the first walk downstairs shows the revised thought', () => {
  const game = createAt(5.29, 0.06, 9.86);
  game.step(FRAME);
  assert.equal(game.document.getElementById('center-fade').textContent, '这是什么啊，我真是在做梦吧...？');
});

test('the shop enforces a cola-first limit, per-item budget and separate snack counters', async () => {
  const { createInventory } = await import('../src/core/inventory.js');
  const product = (itemId, name, x) => ({
    itemId, name, taken: false,
    pos: new Vector3(x, 1, 44),
    mesh: { position: new Vector3(x, 1, 44), visible: true, raycast() {} },
  });
  const cola = product('cola', '可乐', 0);
  const secondCola = product('cola', '可乐', 2);
  const chips = product('chips', '薯片', 1);
  const fades = [];
  const inventory = createInventory({
    scene: new Scene(),
    document: { getElementById: () => null },
    level: { pickups: [] },
    campus: { pickups: [cola, secondCola, chips] },
  });
  const byId = (id, index = 0) => inventory.interactables.filter(item => item.id === id)[index];
  const state = () => inventory.getState().shop;

  // 预算 10 元、每件 2 元。
  assert.equal(state().money, 10);
  // 没买可乐前不能买零食。
  assert.equal(byId('chips').interact(null, text => fades.push(text)), false);
  assert.equal(fades.pop(), '还是先买可乐吧');
  // 买可乐：扣钱、进背包、标记限购。
  assert.equal(byId('cola').interact(null, text => fades.push(text)), true);
  assert.equal(state().money, 8);
  assert.equal(state().boughtCola, true);
  assert.equal(inventory.has('cola'), true);
  // 可乐只能买一瓶。
  assert.equal(byId('cola', 1).interact(null, text => fades.push(text)), false);
  assert.equal(fades.pop(), '可乐一瓶就够了，买点其他零食好了，或许用得上呢');
  assert.equal(state().money, 8);
  // 可乐之后可以买零食：独立计数、不进背包格。
  const slotsBefore = inventory.getState().slots.filter(Boolean).length;
  assert.equal(byId('chips').interact(null, text => fades.push(text)), true);
  assert.equal(state().money, 6);
  assert.equal(state().snacks.chips, 1);
  assert.equal(inventory.getState().slots.filter(Boolean).length, slotsBefore);
});

test('the west iron gate stays closed and cannot be opened or used as an exit', () => {
  const game = createAt(-70.5, 0, 30.61);
  game.teleport(-70.5, 0, 30.61, Math.PI / 2);
  game.step(FRAME);
  assert.notEqual(game.getState().target?.id, 'rear-gate');
  press(game, 'KeyF');
  assert.equal(game.getCheckpoint(), null);
  const state = game.step(0.8, { forward: true, run: true });
  assert.equal(state.ended, null);
  assert.ok(state.player.position[0] > -72);
});

test('the rear teacher transforms in place and the landed jump stuns before capture and recovery', () => {
  let snapshot;
  const game = createAt(27.75, 2, -3.42, { onRestoreCheckpoint: checkpoint => { snapshot = checkpoint; return true; } });
  game.step(FRAME);
  game.teleport(-67, 0, 36);
  assert.equal(game.step(0.1).route.teacherMode, 'alerting');
  game.teleport(-69, 0, 22);
  let state = game.getState();
  for (let i = 0; i < 60 && state.route.teacherMode !== 'transforming'; i++) state = game.step(FRAME);
  assert.equal(state.route.teacherMode, 'transforming');
  assert.ok(state.route.chaseDistance >= 8 && state.route.chaseDistance < 8.3);
  const transformPosition = state.route.teacher;
  assert.deepEqual(game.step(0.5).route.teacher, transformPosition);
  for (let i = 0; i < 50 && state.route.teacherMode !== 'jumping'; i++) state = game.step(FRAME);
  assert.equal(state.route.teacherStage, 2);
  assert.ok(state.route.jumpTarget[2] < state.player.position[2]);

  for (let i = 0; i < 20 && !state.player.stunned; i++) state = game.step(FRAME);
  assert.equal(state.player.stunned, true);
  assert.equal(game.step(0.45).ended, null);
  assert.equal(game.step(0.15).ended, '跑？你跑不过我你信不信');
  game.document.getElementById('ending-options').children[0].click();
  assert.equal(snapshot.backwallRecoveryHintPending, true);
  const restored = createAt(27.75, 2, -3.42, { resumeCheckpoint: snapshot });
  assert.equal(restored.document.getElementById('center-fade').textContent, '先在食堂找把椅子，趁老师转开再去翻矮墙。');
});

test('a tipped bin can be stood upright and used again', () => {
  const game = createAt(-52.6, 0, 54.3);
  assert.equal(game.step(FRAME).target?.id, 'hide-bin-3');
  assert.match(press(game, 'KeyQ').target?.label, /扶正垃圾桶/);
  game.teleport(-52.6, 0, 53.48, 0, -0.5);
  game.step(FRAME);
  assert.match(press(game, 'KeyF').target?.label, /扶正垃圾桶/);
  game.teleport(-52.6, 0, 54.3);
  game.step(FRAME);
  assert.match(press(game, 'KeyF').target?.label, /躲进垃圾桶/);
  assert.equal(press(game, 'KeyF').route.hidden, true);
  assert.match(game.document.getElementById('interaction').textContent, /从垃圾桶里爬出来[^\n]+\n按下w a s d来带着垃圾桶移动/);
});
