import assert from 'node:assert/strict';
import test from 'node:test';
import { createHeadlessGame } from '../src/app/headless.js';

const FRAME = 0.05;
const MOUSE_SENSITIVITY = 0.0023;
const CLASSROOM_YAW = -Math.PI / 2;
const REAR_DOOR = 'classroom-2--14-0';
const OPTIONS = { search: '?test', seed: 42 };

/** Turns the player through the normal per-frame mouse input. */
function turn(game, yaw, pitch = 0, movement = {}) {
  const player = game.getState().player;
  return game.step(FRAME, {
    ...movement,
    mouseDX: (player.yaw - yaw) / MOUSE_SENSITIVITY,
    mouseDY: (player.pitch - pitch) / MOUSE_SENSITIVITY,
  });
}

/** Aims at a visible point and verifies the production raycast hit. */
function aim(game, [x, y, z], id, movement) {
  const { position: [px, py, pz], sitting } = game.getState().player;
  const yaw = Math.atan2(px - x, pz - z);
  const eyeHeight = sitting ? 1.05 : 1.58;
  const pitch = Math.atan2(y - (py + eyeHeight), Math.hypot(x - px, z - pz));
  const state = turn(game, yaw, pitch, movement);
  assert.equal(state.target?.id, id);
  return state;
}

/** Sends an actual key press and advances the frame that handles interaction. */
function interact(game) {
  game.press('KeyF');
  return game.step(FRAME);
}

/** Selects a dialogue option by its visible text. */
function choose(game, state, text) {
  const index = state.dialogue?.options.indexOf(text) ?? -1;
  assert.ok(index >= 0, `Expected dialogue option ${text}`);
  game.choose(index);
  return game.getState();
}

/** Walks from the seat down the side aisle and along the wall to the rear door. */
function walkToRearDoor(game) {
  turn(game, CLASSROOM_YAW);
  game.step(2.65, { right: true });
  const state = game.step(1.85, { right: false, back: true });
  assert.equal(state.player.sitting, false);
  assert.ok(Math.abs(state.player.position[0] + 13.1) < 0.25);
  assert.ok(state.player.position[2] < 0);
  return state;
}

test('the dorm prologue leaves the classroom timer and teacher paused', () => {
  const game = createHeadlessGame({ seed: 42 });
  const initial = game.getState().opening;
  game.start();
  game.step(12);
  assert.equal(game.document.getElementById('objective').textContent, '对准自己床边的梯子，按 F 下床');
  const prompt = game.document.getElementById('interaction');
  assert.equal(prompt.textContent, 'F 下床 · 身边床梯');
  game.step(0.05, { mouseDY: -300 });
  assert.equal(prompt.textContent, '');
  game.step(0.05, { mouseDY: 300 });
  assert.equal(prompt.textContent, 'F 下床 · 身边床梯');
  game.press('KeyF');
  game.step(4);
  assert.match(game.document.getElementById('objective').textContent, /潜行状态/);
  assert.equal(game.document.getElementById('class-countdown').hidden, true);
  assert.equal(game.getState().opening.phaseTime, initial.phaseTime);
  assert.equal(game.getState().ended, null);
});

test('seated note delivery opens the rear door and its checkpoint survives defeat', () => {
  let restored;
  const game = createHeadlessGame({
    ...OPTIONS,
    onRestoreCheckpoint(checkpoint) {
      // Browser reload sends the checkpoint through sessionStorage as JSON.
      restored = createHeadlessGame({ ...OPTIONS, resumeCheckpoint: JSON.parse(JSON.stringify(checkpoint)) });
      return true;
    },
  });
  assert.equal(game.getCheckpoint(), null);
  assert.equal(game.getState().player.sitting, true);
  const seat = game.getState().player.position;

  aim(game, [-6.31, 8.846, -8.57], 'opening-book');
  assert.equal(interact(game).opening.book.open, true);

  aim(game, [-6.20, 8.79, -8.04], 'opening-desk');
  let state = choose(game, interact(game), '拿数学试卷');
  assert.equal(state.inventory.slots[0]?.id, 'math-paper');
  state = choose(game, interact(game), '拿草稿纸');
  assert.equal(state.inventory.slots[1]?.id, 'opening-draft-paper');

  assert.equal(state.inventory.slots.length, 12);
  // 12 格：1–9、0、-、= 对应格位 0–11，每个键都要能切换选中。
  const keys = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6',
    'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];
  keys.forEach((code, index) => {
    assert.equal(game.press(code).inventory.selected, index);
  });
  game.press('Digit2');
  state = interact(game);
  assert.equal(state.inventory.slots[1]?.id, 'opening-note');

  state = aim(game, [-9.86, 9.18, -1.65], 'opening-friend');
  assert.equal(state.player.sitting, true);
  assert.deepEqual(state.player.position, seat);
  state = interact(game);
  assert.equal(state.opening.noteFlight?.hit, true);
  assert.equal(state.opening.friendPhase, 'seated');
  state = game.step(0.8);
  assert.equal(state.opening.friendPhase, 'reading');
  assert.equal(game.step(state.opening.friendTime - 0.05).opening.friendPhase, 'reading');
  assert.equal(game.step(0.05).opening.friendPhase, 'agreed');
  assert.equal(state.inventory.slots[1], null);

  state = walkToRearDoor(game);
  assert.equal(state.opening.rearAuthorized, true);
  assert.equal(state.opening.rearDoor.target, 1);
  assert.ok(state.opening.rearDoor.progress > 0 && state.opening.rearDoor.progress < 1);
  assert.equal(game.getCheckpoint(), null);

  // Keep walking while the door swings. It can physically clear the player before it finishes.
  for (let frame = 0; frame < 60 && state.opening.active; frame++) {
    state = game.step(FRAME, { back: false, right: true });
  }
  assert.equal(state.opening.outcome, 'escaped');
  assert.equal(state.route.objective, '成功出来了');
  assert.ok(state.player.position[2] >= 0);
  assert.ok(state.opening.rearDoor.progress < 1, 'Checkpoint should capture the door mid-swing');
  assert.equal(state.opening.friendPhase, 'walking');
  assert.ok(state.opening.friend.walking);

  // New corridor design: crossing the door only escapes; the checkpoint is written
  // once the player steps into the orange circle just outside the rear door.
  assert.equal(state.route.checkpoint, '未存档');
  assert.equal(game.getCheckpoint(), null);
  for (let frame = 0; frame < 60 && state.hallway.phase === 'waiting'; frame++) {
    state = game.step(FRAME, { back: false, right: true });
  }
  assert.equal(state.hallway.phase, 'active');
  assert.equal(state.route.checkpoint, '教室后门');
  const checkpoint = game.getCheckpoint();
  assert.deepEqual(checkpoint?.opening, state.opening);
  assert.deepEqual(checkpoint?.inventory, state.inventory);
  assert.deepEqual(checkpoint?.player.position, state.player.position);
  const advanced = game.step(1.5, { right: false });
  assert.equal(advanced.opening.rearDoor.progress, 1);
  assert.notDeepEqual(advanced.opening.friend.position, state.opening.friend.position);
  assert.deepEqual(game.getCheckpoint(), checkpoint);

  // 序章完成后，用后墙老师的本地追击触发一次真实抓捕。
  game.teleport(-67, 0, 36);
  game.step(0.1);
  game.teleport(-69, 0, 22);
  let defeated = game.getState();
  for (let frame = 0; frame < 500 && !defeated.ended; frame++) defeated = game.step(FRAME);
  assert.equal(defeated.ended, '跑？你跑不过我你信不信');
  const buttons = game.document.getElementById('ending-options').children;
  const resume = buttons.find(button => button.textContent === '回到教室后门');
  assert.ok(resume);
  resume.click();

  assert.ok(restored);
  const resumed = restored.getState();
  assert.equal(resumed.ended, null);
  assert.equal(resumed.route.checkpoint, '教室后门');
  assert.deepEqual(resumed.opening, state.opening);
  assert.deepEqual(resumed.inventory, state.inventory);
  assert.deepEqual(resumed.player.position, state.player.position);
  assert.deepEqual(resumed.player.velocity, state.player.velocity);
  assert.equal(resumed.player.yaw, state.player.yaw);
  assert.equal(resumed.player.pitch, state.player.pitch);
  const advancedAfterReload = restored.step(1.5);
  assert.deepEqual(advancedAfterReload.opening.rearDoor, advanced.opening.rearDoor);
  assert.deepEqual(advancedAfterReload.opening.friend, advanced.opening.friend);
});

test('trying the rear door before the friend helps ends with chalk and no checkpoint', () => {
  const game = createHeadlessGame(OPTIONS);
  walkToRearDoor(game);
  let state = turn(game, Math.PI, 0, { back: false });
  assert.equal(state.target?.id, REAR_DOOR);
  assert.equal(state.opening.rearAuthorized, false);
  state = interact(game);
  assert.equal(state.opening.failCause, 'rear-door');
  assert.ok(state.opening.chalkFlight);
  assert.equal(state.ended, null);

  state = game.step(0.1);
  assert.ok(state.opening.rearDoor.progress > 0);
  assert.equal(state.ended, null);

  state = game.step(0.75);
  assert.equal(state.opening.outcome, 'failed');
  assert.equal(state.ended, '开门的声音太大了，被老师注意到了。想个办法把门开开');
  assert.match(state.route.objective, /找个纸条传给朋友/);
  assert.equal(game.getCheckpoint(), null);
  const buttons = game.document.getElementById('ending-options').children;
  assert.deepEqual(buttons.map(button => button.textContent), ['从头开始']);
});

test('walking up to the friend allows a verbal request without using the note', () => {
  const game = createHeadlessGame(OPTIONS);
  game.step(2.65, { right: true });
  const approach = game.step(0.91, { right: false, back: true });
  assert.equal(approach.player.sitting, false);
  aim(game, [-9.86, 9.18, -1.65], 'opening-friend', { back: false });

  let state = choose(game, interact(game), '等会你就说要去厕所，帮我把门打开');
  assert.equal(state.opening.friendPhase, 'agreed');
  assert.ok(state.inventory.slots.every(item => item === null));
  state = game.step(6.5);
  assert.equal(state.opening.rearAuthorized, true);
  assert.equal(state.opening.rearDoor.progress, 1);
  assert.equal(state.ended, null);
});

test('walking through the initially open front door triggers defeat', () => {
  const game = createHeadlessGame(OPTIONS);
  assert.equal(game.getState().opening.frontDoor.progress, 1);
  game.step(2.65, { right: true });
  game.step(1.8, { right: false, forward: true });
  const crossing = game.step(0.35, { forward: false, right: true });
  assert.ok(crossing.player.position[2] >= 0);
  assert.equal(crossing.opening.failCause, 'front-door');
  assert.ok(crossing.opening.chalkFlight);

  const defeated = game.step(0.75, { right: false });
  assert.equal(defeated.opening.outcome, 'failed');
  assert.equal(defeated.ended, '走前门太嚣张了，我还是走后门吧');
  assert.equal(defeated.route.objective, defeated.ended);
  assert.equal(game.getCheckpoint(), null);
});

test('the turn warning gives the player half a second before the teacher scans', () => {
  const game = createHeadlessGame(OPTIONS);
  const warning = game.document.getElementById('center-fade');
  game.step(4.45);
  assert.notEqual(warning.textContent, '老师要回头了，快躲起来');
  const warned = game.step(FRAME);
  assert.equal(warning.textContent, '老师要回头了，快躲起来');
  assert.equal(warning.classList.contains('turn-warning'), true);
  assert.equal(warned.opening.phase, 'writing');
  assert.equal(game.step(0.45).opening.phase, 'writing');
  assert.equal(game.step(FRAME).opening.phase, 'scanning');
  assert.equal(warning.classList.contains('turn-warning'), false);
});

test('the turn warning is not shown to a player already outside the classroom', () => {
  const game = createHeadlessGame(OPTIONS);
  game.teleport(-7, 8, 1.5);
  assert.equal(game.step(4.55).opening.phase, 'writing');
  assert.notEqual(game.document.getElementById('center-fade').textContent, '老师要回头了，快躲起来');
});

test('the teacher scans past the seated player but catches the standing player', () => {
  const game = createHeadlessGame(OPTIONS);
  let state = game.step(game.getState().opening.phaseTime + 0.1);
  assert.equal(state.opening.phase, 'scanning');
  assert.equal(state.player.sitting, true);
  state = game.step(state.opening.phaseTime + 0.1);
  assert.equal(state.opening.phase, 'writing');
  assert.equal(state.ended, null);

  state = game.step(FRAME, { right: true });
  assert.equal(state.player.sitting, false);
  state = game.step(state.opening.phaseTime + 0.1, { right: false });
  assert.equal(state.opening.phase, 'scanning');
  state = game.step(3.4);
  assert.equal(state.opening.failCause, 'scan');
  assert.equal(state.opening.outcome, 'failed');
  assert.equal(state.ended, '擅自下座位被老师逮到了');
  assert.equal(game.getCheckpoint(), null);
});
