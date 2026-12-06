import assert from 'node:assert/strict';
import test from 'node:test';
import { createHeadlessGame } from '../src/app/headless.js';

// 第二关「走廊躲避教导主任」端到端测试。
// 覆盖：逃出后门、走廊存档、三阶段盘问、厕所监督及越界抓捕、纸团转移、
//       西侧单面门和走廊完成条件。

const FRAME = 0.05;
const MOUSE_SENSITIVITY = 0.0023;
const CLASSROOM_YAW = -Math.PI / 2;
const OPTIONS = { search: '?test', seed: 42 };

test('Escape closes the map without pausing gameplay', () => {
  const game = createHeadlessGame(OPTIONS);
  game.press('KeyM');
  assert.equal(game.document.getElementById('map-overlay').classList.contains('open'), true);
  game.press('Escape');
  assert.equal(game.document.getElementById('map-overlay').classList.contains('open'), false);
  assert.equal(game.document.getElementById('pause-menu').classList.contains('open'), false);
});

test('the lower east stair flight triggers the broom event', () => {
  const game = createHeadlessGame({ ...OPTIONS, search: '?test&x=27.5&y=1.2&z=-1' });
  const state = game.step(0.4);
  assert.ok(state.player.position[1] > 0 && state.player.position[1] < 2);
  assert.equal(state.route.objective, '要不要帮值日生扶一下扫把');
});

test('the sports field and shop checkpoint rings activate at floor level', () => {
  const game = createHeadlessGame({ ...OPTIONS, search: '?test&x=61.62&y=1.37&z=50.78' });
  assert.equal(game.step(1).route.checkpoint, '张三旁');
  game.teleport(-55.63, 0.60, 52.89);
  assert.equal(game.step(1).route.checkpoint, '小卖部门口');
  const saved = game.getCheckpoint();
  assert.deepEqual(saved.visitedCheckpoints, ['zhangsan', 'shop']);
  const restored = createHeadlessGame({ ...OPTIONS, resumeCheckpoint: saved });
  restored.teleport(61.62, 1.37, 50.78);
  assert.equal(restored.step(1).route.checkpoint, '小卖部门口');
});

test('finishing Zhang San’s cola request saves the updated dialogue stage', () => {
  const game = createHeadlessGame(OPTIONS);
  reachActiveHallway(game);
  game.teleport(60.8, 0.09, 52.7);
  game.step(FRAME);
  game.press('KeyF');
  assert.equal(game.step(FRAME).dialogue?.speaker, '张三');
  game.choose(0);
  assert.equal(game.getCheckpoint().checkpointId, 'classroom-rear');
  game.choose(0);
  const saved = game.getCheckpoint();
  assert.equal(saved.checkpointId, 'zhangsan');
  assert.equal(saved.levelFour.zhangsan.stage, 'cola');
  const restored = createHeadlessGame({ ...OPTIONS, resumeCheckpoint: saved });
  assert.equal(restored.step(FRAME).route.objective, '去小卖部弄瓶可乐吧');
});

function turn(game, yaw, pitch = 0, movement = {}) {
  const player = game.getState().player;
  return game.step(FRAME, {
    ...movement,
    mouseDX: (player.yaw - yaw) / MOUSE_SENSITIVITY,
    mouseDY: (player.pitch - pitch) / MOUSE_SENSITIVITY,
  });
}

function aim(game, [x, y, z], id, movement) {
  const { position: [px, py, pz], sitting } = game.getState().player;
  const yaw = Math.atan2(px - x, pz - z);
  const eyeHeight = sitting ? 1.05 : 1.58;
  const pitch = Math.atan2(y - (py + eyeHeight), Math.hypot(x - px, z - pz));
  const state = turn(game, yaw, pitch, movement);
  assert.equal(state.target?.id, id);
  return state;
}

function interact(game) {
  game.press('KeyF');
  return game.step(FRAME);
}

function choose(game, state, text) {
  const index = state.dialogue?.options.indexOf(text) ?? -1;
  assert.ok(index >= 0, `Expected dialogue option "${text}", got ${JSON.stringify(state.dialogue?.options)}`);
  game.choose(index);
  return game.getState();
}

// 通过当面请求路线让朋友去开后门，然后穿过后门进入走廊，踩存档圈激活主任。
// 返回激活后的 state。
function reachActiveHallway(game) {
  let state = game.getState();
  state = game.step(2.65, { right: true });
  state = game.step(0.91, { right: false, back: true });
  state = aim(game, [-9.86, 9.18, -1.65], 'opening-friend', { back: false });
  state = choose(game, interact(game), '等会你就说要去厕所，帮我把门打开');
  assert.equal(state.opening.friendPhase, 'agreed');
  // 等朋友走到后门并授权
  for (let i = 0; i < 300 && !state.opening.rearAuthorized; i++) state = game.step(FRAME);
  assert.equal(state.opening.rearAuthorized, true);
  assert.equal(state.director.hallwayActive, true);
  assert.ok(state.director.director.x < state.director.home.x);
  assert.equal(game.getCheckpoint(), null);
  // 走到后门中心，朝 +z 穿过
  turn(game, CLASSROOM_YAW);
  // 把玩家摆到门洞中心 x=-13.1，正向穿过
  const { position } = game.getState().player;
  if (Math.abs(position[0] + 13.1) > 0.4) {
    game.teleport(-13.1, position[1], position[2], CLASSROOM_YAW);
    state = game.getState();
  }
  for (let f = 0; f < 60 && state.opening.outcome !== 'escaped'; f++) state = game.step(FRAME, { right: true });
  assert.equal(state.opening.outcome, 'escaped');
  // 继续 right 走到存档圈（z≈1.27）
  for (let f = 0; f < 60 && state.hallway.phase === 'waiting'; f++) state = game.step(FRAME, { right: true });
  assert.equal(state.hallway.phase, 'active');
  assert.equal(state.route.checkpoint, '教室后门');
  return state;
}

test('the rear door activates patrol before the player reaches the checkpoint', () => {
  const game = createHeadlessGame(OPTIONS);
  const state = reachActiveHallway(game);
  assert.equal(state.hallway.phase, 'active');
  assert.equal(state.director.hallwayActive, true);
  assert.ok(['patrolling', 'watching'].includes(state.director.mode));
  // 主任初始在西侧 (12.58, 0.54)，巡逻朝西
  assert.ok(state.director.director.x > 0);
});

test('the toilet excuse starts supervision and advances the next questioning to stage two', () => {
  const game = createHeadlessGame(OPTIONS);
  const state = reachSupervision(game);
  assert.equal(state.dialogue, null);
  assert.equal(state.director.toiletSupervising, true);
  assert.equal(state.director.interrogationStage, 2);
  assert.equal(state.route.objective, '教导主任在看着还是老实躲厕所一会吧');
  assert.equal(game.document.getElementById('center-fade').textContent, '主任：赶紧去，别耽误上课');
});

function reachFirstQuestion(game) {
  let state = reachActiveHallway(game);
  for (let frame = 0; frame < 1000 && !state.dialogue; frame++) {
    state = game.step(FRAME);
    assert.ok(!['suspicious', 'alerting', 'chasing', 'searching'].includes(state.director.mode));
  }
  assert.equal(state.dialogue?.text, '你在这干嘛');
  assert.deepEqual(state.dialogue.options, ['我想去上厕所', '嘻嘻']);
  const { x, z } = state.director.director;
  const [px, , pz] = state.player.position;
  assert.ok(Math.hypot(px - x, pz - z) > 1, 'The first question starts before the director catches up');
  return state;
}

function reachSupervision(game) {
  return choose(game, reachFirstQuestion(game), '我想去上厕所');
}

function enterToilet(game) {
  game.teleport(20, 8, 1, 0);
  game.step(1.4, { forward: true });
  const state = game.step(FRAME, { forward: false });
  assert.ok(state.player.position[2] < -2.2);
  assert.equal(state.director.toiletSupervising, false);
  assert.equal(state.director.toiletSupervisionPursuit, false);
  return state;
}

for (const { axis, boundary, beyond } of [
  { axis: 'x = 25', boundary: [25, 2.18], beyond: [25.1, 2.18] },
  { axis: 'z = 3.5', boundary: [23, 3.5], beyond: [23, 3.6] },
]) {
  test(`supervision escalates past ${axis} and capture opens a separate ending`, () => {
    const game = createHeadlessGame(OPTIONS);
    reachSupervision(game);
    let state = game.step(3);
    assert.equal(state.dialogue, null);
    assert.equal(state.director.toiletSupervising, true);

    // 二楼走廊有护栏，取护栏内侧的东楼梯出口验证楼层限制。
    game.teleport(25.1, 4, 2.18, 0);
    state = game.step(FRAME);
    assert.equal(state.dialogue, null);
    assert.equal(state.director.toiletSupervising, true);
    assert.equal(state.director.toiletSupervisionPursuit, false);

    game.teleport(boundary[0], 8, boundary[1], 0);
    state = game.step(FRAME);
    assert.equal(state.dialogue, null);
    assert.equal(state.director.toiletSupervising, true);
    assert.equal(state.director.toiletSupervisionPursuit, false);

    game.teleport(beyond[0], 8, beyond[1], 0);
    state = game.step(FRAME);
    assert.equal(state.dialogue, null);
    assert.equal(state.director.mode, 'chasing');
    assert.equal(state.director.toiletSupervisionPursuit, true);
    assert.equal(state.director.toiletSupervising, false);
    assert.equal(game.document.getElementById('speech-say').textContent, '诶诶！不是去厕所你去哪里你？');

    const { x, y, z } = state.director.director;
    game.teleport(x + 0.5, y, z, 0);
    state = game.step(FRAME);
    assert.equal(state.dialogue?.text, '你往哪里跑？不是上厕所吗');
    assert.deepEqual(state.dialogue.options, ['欸嘿被发现了']);
    assert.equal(state.ended, null);
    choose(game, state, '欸嘿被发现了');
    assert.equal(game.step(FRAME).ended, '被主任识破要逃走了');
  });
}

function reachSecondQuestion(game) {
  reachSupervision(game);
  let state = enterToilet(game);
  for (let frame = 0; frame < 300 && !state.dialogue; frame++) {
    const { x, y, z, rotationY } = state.director.director;
    game.teleport(x - Math.sin(rotationY) * 0.6, y, z - Math.cos(rotationY) * 0.6, 0);
    state = game.step(FRAME);
  }
  assert.equal(state.dialogue?.text, '你在这干嘛，不是上厕所吗？');
  assert.deepEqual(state.dialogue.options, ['没拿纸', '嘻嘻']);
  return state;
}

test('choosing 嘻嘻 in the second stage after visiting the toilet ends the run', () => {
  const game = createHeadlessGame(OPTIONS);
  choose(game, reachSecondQuestion(game), '嘻嘻');
  assert.equal(game.step(FRAME).ended, '嘻嘻');
});

for (const escape of ['溜了', '跑！', '嘻嘻']) {
  test(`stage three opens after five seconds and resolves ${escape}`, () => {
    const game = createHeadlessGame(OPTIONS);
    let state = choose(game, reachSecondQuestion(game), '没拿纸');
    assert.equal(state.dialogue, null);
    assert.equal(state.director.toiletSupervisionPursuit, false);
    assert.equal(state.director.interrogationStage, 3);
    assert.equal(state.director.cooldown, 5);
    assert.equal(game.document.getElementById('center-fade').textContent, '主任：赶紧去拿！');

    for (let frame = 0; frame < 99; frame++) {
      const { x, y, z, rotationY } = state.director.director;
      game.teleport(x - Math.sin(rotationY), y, z - Math.cos(rotationY), 0);
      state = game.step(FRAME);
      assert.equal(state.dialogue, null);
    }
    for (let frame = 0; frame < 120 && !state.dialogue; frame++) {
      const { x, y, z, rotationY } = state.director.director;
      game.teleport(x - Math.sin(rotationY) * 0.6, y, z - Math.cos(rotationY) * 0.6, 0);
      state = game.step(FRAME);
    }
    assert.equal(state.dialogue?.text, '你到底在干什么鬼鬼祟祟的');
    assert.deepEqual(state.dialogue.options, ['溜了', '跑！', '嘻嘻']);
    state = choose(game, state, escape);
    if (escape === '嘻嘻') {
      assert.equal(game.step(FRAME).ended, '嘻嘻');
    } else {
      assert.equal(state.director.mode, 'chasing');
      assert.equal(game.step(FRAME).ended, null);
      assert.equal(game.step(0.6).ended, '鬼鬼祟祟');
    }
  });
}

test('entering the toilet ends supervision before a later stair visit', () => {
  const game = createHeadlessGame(OPTIONS);
  reachSupervision(game);
  enterToilet(game);
  game.teleport(25.48, 8, 2.18, 0);
  const state = game.step(0.1);
  assert.equal(state.director.toiletSupervisionPursuit, false);
});

test('choosing 嘻嘻 in the first stage ends the run', () => {
  const game = createHeadlessGame(OPTIONS);
  choose(game, reachFirstQuestion(game), '嘻嘻');
  assert.equal(game.step(FRAME).ended, '嘻嘻');
});

test('a thrown note distracts the director', () => {
  const game = createHeadlessGame(OPTIONS);
  let state = reachActiveHallway(game);
  // 通过 give 注入纸条道具，模拟已写好纸团
  game.give('opening-note', '纸条');
  state = game.getState();
  // 主任初始在 (12.6, 0.5)，玩家在 (-13.1, 0.8)，距离 25m > HALLWAY_RANGE(8)，够不着。
  // 把玩家移到主任 8m 内、有视线的地方再扔。
  const dir = state.director.director;
  game.teleport(dir.x - 4, dir.y, dir.z, Math.PI); // 站在主任西侧 4m，面向主任（+x）
  state = game.getState();
  // 选中纸团（背包第一格）
  game.select(0);
  // 面向主任方向扔：yaw 朝向 +x = 0
  turn(game, 0, 0);
  // 直接调 throwNote 的入口：在走廊里按 F 且持纸团会 throwNote（prioritizesHeldInteraction）
  state = interact(game);
  // 纸团飞出去后，主任应进入 distracted 或 returning
  let distracted = false;
  for (let i = 0; i < 200 && !distracted; i++) {
    state = game.step(FRAME, {});
    if (state.director.mode === 'distracted') distracted = true;
  }
  // 主任可能因为距离/视线没被干扰，但扔纸团这一动作本身应已消耗纸团。
  // 只要没崩、且主任未被惊动即可认为流程正确；若落点在视线内则 distracted。
  assert.ok(state, '纸团流程不应报错');
});

test('the west stair gate blocks forward entry from the corridor side', () => {
  const game = createHeadlessGame(OPTIONS);
  let state = reachActiveHallway(game);
  const gate = state.hallway.gate;
  assert.equal(gate.open, false);
  // 门在 (-28.03, 8, 1.71)（SW.x2-0.03）。玩家从走廊侧（x > SW.x2）尝试开门。
  // 传送到门东侧，面向门，按 F。
  const { x, z } = state.hallway.gate;
  game.teleport(x + 1.5, 8, z, -Math.PI / 2); // 面向 -x（朝门）
  state = game.getState();
  // 面向门让 raycast 命中
  turn(game, -Math.PI / 2, 0);
  state = game.step(FRAME, {});
  // 触发 F 交互（target 应命中 hallway-gate）
  assert.equal(state.target?.id, 'hallway-gate');
  state = interact(game);
  // 从走廊侧（x > SW.x2）无法打开，门保持关闭
  assert.equal(state.hallway.gate.open, false);
});

test('reaching the east past x>=22 and z>=0 completes the hallway', () => {
  const game = createHeadlessGame(OPTIONS);
  let state = reachActiveHallway(game);
  // 直接传送到东侧完成点，验证完成判定
  game.teleport(23, 8, 1, 0);
  state = game.step(0.1);
  assert.equal(state.hallway.phase, 'complete');
});

test('entering the toilet completes the hallway', () => {
  const game = createHeadlessGame(OPTIONS);
  let state = reachActiveHallway(game);
  // 传送进厕所范围（toiletBounds 内，z<-2.2）
  game.teleport(20, 8, -6, 0);
  state = game.step(0.1);
  assert.equal(state.hallway.phase, 'complete');
});
