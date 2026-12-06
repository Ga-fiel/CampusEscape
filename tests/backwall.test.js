import assert from 'node:assert/strict';
import test from 'node:test';
import { createHeadlessGame } from '../src/app/headless.js';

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
  assert.match(state.ended, /后墙 · 翻墙/);
});

test('the north-wall wire can still be cut and the crawl exit can be used', () => {
  const game = createAt(-55, 0, -20);
  assert.equal(game.give('pliers', '钳子'), true);
  assert.equal(game.step(FRAME).route.objective, '去狗洞尝试剪开铁丝网');
  const cut = game.step(5.15, { holdInteract: true }).route;
  assert.equal(cut.wireOpened, true);
  assert.equal(cut.objective, '可以爬出去了');
  const state = game.step(2.2, { holdInteract: false, crouch: true, forward: true });
  assert.match(state.ended, /后墙 · 狗洞/);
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

test('Zhang San updates the objective when the player chooses to return to the office or vault the wall', () => {
  const game = createAt(60.8, 0.09, 52.7);
  game.give('cola', '可乐');
  game.step(FRAME);
  function choose(text) {
    const index = game.getState().dialogue?.options.indexOf(text) ?? -1;
    assert.ok(index >= 0, text);
    game.choose(index);
    return game.step(FRAME);
  }
  press(game, 'KeyF');
  choose('....');
  choose('行，我去小卖部。');
  press(game, 'KeyF');
  choose('买到了');
  choose('我没拿到请假条，还有别的办法吗？');
  assert.equal(choose('算了，我还是去办公室试一下拿条子吧。').route.objective, '回去办公室拿请假条');
  press(game, 'KeyF');
  choose('我还想问问后墙。');
  choose('行，那具体怎么办？');
  assert.match(choose('明白了').route.objective, /绕过后门老师爬墙出去/);
});

test('the first walk downstairs shows the revised thought', () => {
  const game = createAt(5.29, 0.06, 9.86);
  game.step(FRAME);
  assert.equal(game.document.getElementById('center-fade').textContent, '这是什么啊，我真是在做梦吧...？');
});

test('shelf drinks can stack and only the selected item is consumed or thrown', () => {
  const game = createAt(-59.27, 0, 44);
  for (const [x, z] of [[-59.27, 42.48], [-53.93, 42.72]]) {
    assert.equal(aimFrom(game, [x, 0, 44], [x, 1.93, z]).target?.id, 'cola');
    press(game, 'KeyF');
  }
  assert.equal(aimFrom(game, [-57.21, 0, 44], [-57.21, 1.89, 42.48]).target?.id, 'chips');
  assert.deepEqual(press(game, 'KeyF').inventory.slots.slice(0, 3).map(item => item?.id), ['cola', 'cola', 'chips']);

  game.teleport(-50, 0, 53, Math.PI);
  game.press('Digit2');
  assert.deepEqual(press(game, 'KeyF').inventory.slots.slice(0, 3).map(item => item?.id), ['cola', undefined, 'chips']);
  game.press('Digit3');
  assert.deepEqual(press(game, 'KeyG').inventory.slots.slice(0, 3).map(item => item?.id), ['cola', undefined, undefined]);
});

test('a thrown drink draws the teacher away and the rear gate becomes an exit', () => {
  const game = createAt(-69, 0, 48.5);
  game.give('cola', '可乐');
  game.teleport(-69, 0, 48.5, 0, -0.1);
  assert.equal(game.step(FRAME).route.teacherMode, 'sitting');
  game.press('KeyG');
  const flight = game.step(0.8).route;
  assert.equal(flight.teacherMode, 'rising');
  assert.ok(Math.abs(flight.distractionTarget[0] + 69) < 0.1);
  assert.ok(flight.distractionTarget[2] > 40 && flight.distractionTarget[2] < 43);
  assert.equal(flight.observationRemaining, 0);
  const observing = game.step(2).route;
  assert.equal(observing.teacherMode, 'observing');
  assert.ok(observing.observationRemaining > 2.8);
  assert.ok(Math.hypot(observing.teacher.x - flight.distractionTarget[0], observing.teacher.z - flight.distractionTarget[2]) < 0.8);

  game.teleport(-70.5, 0, 30.61, Math.PI / 2);
  assert.equal(game.step(FRAME).target?.id, 'rear-gate');
  press(game, 'KeyF');
  assert.equal(game.step(FRAME).route.rearGateOpen, true);
  const state = game.step(0.8, { forward: true });
  assert.match(state.ended, /后墙 · 铁门/);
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
  assert.equal(restored.document.getElementById('center-fade').textContent, '找个办法吸引他的注意力吧先');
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
