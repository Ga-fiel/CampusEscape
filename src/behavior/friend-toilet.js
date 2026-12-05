import * as THREE from '../../vendor/three/three.module.js';
import { createNpcNavigation } from '../actors/npc-navigation.js';

const NAME = '被硬控的兄弟';
const DESTINATION = new THREE.Vector3(20.87, 8.05, -12.46);
const SPEED = 2.15;
const RETURN_DELAY = 2;
const INTEL_TEXT = '你是打算溜出去吧？大门出去要请假条。怎么说，你打算怎么弄？';
const RESPONSES = {
  front: '行，不过光拿到条子没用，还得有老师签字。你拿到以后去找张三，他模仿签名有一手。他们班这节应该是体育课，你去体育场看看。',
  back: '那你想去后墙？那边有巡逻老师，墙也高，未必好翻。我还是建议你去找张三问问。他在上体育课，说不定有办法。',
};
const STATUS = {
  front: '条子记得签字。张三在体育场。',
  back: '后墙那边自己小心。张三在体育场。',
};

/** Runs the toilet encounter, optional paper help, and the friend's walk back to class. */
export function createFriendToilet({ world, level, speak, showDialogue, notify, onFade, onIntel, hasPaper, givePaper }) {
  const friend = level.opening.friend;
  // Construction happens before the classroom intro moves him, so this is his real seat.
  const home = friend.position.clone();
  const homeYaw = friend.rotation.y;
  const doors = level.interactables.filter(item => item.type === 'door');
  const stall = doors.find(item => item.id === 'toilet-stall-2-2');
  const approach = new THREE.Vector3(stall.x, level.opening.rearDoor.floorY, stall.z + 0.7);
  const nav = createNpcNavigation({ world, actor: friend, doors: [stall], students: [], floorY: approach.y });
  // The return route uses the rear classroom door too; stall doors remain player-controlled.
  const returnDoors = doors.filter(door => Math.abs(door.floorY - home.y) < 0.5);
  const returnNav = createNpcNavigation({ world, actor: friend, doors: returnDoors, students: [], floorY: home.y });
  const originalName = friend.name;
  let phase = 'waiting';
  let path = [];
  let doorChanged = false;
  let retry = 0;
  let stalled = 0;
  let intelGiven = false;
  let intelChoice = null;
  let paperGiven = false;
  let returnTimer = 0;
  let dialogueStage = 'none';

  /** Resets walking and restores the project's seated/read pose at the captured seat. */
  function settleHome() {
    friend.userData.setToiletPose(false);
    friend.userData.setStanding(false);
    friend.userData.setWalking(false);
    friend.userData.pose = 'read';
    friend.rotation.y = homeYaw;
    friend.name = originalName;
    phase = 'home';
    path = [];
  }

  /** Finishes the selected intel conversation once; onIntel is never called here or during restore. */
  function finishIntel() {
    if (phase !== 'arrived') return;
    phase = 'returnWait';
    returnTimer = RETURN_DELAY;
    dialogueStage = 'none';
  }

  /** Displays the response after an intel choice, recording the choice before showing it. */
  function chooseIntel(choice) {
    if (intelGiven) return;
    intelGiven = true;
    intelChoice = choice;
    onIntel?.(choice);
    showIntelResponse(choice);
  }

  /** Shows the intel response without firing onIntel, making it safe to call from restore. */
  function showIntelResponse(choice = intelChoice) {
    dialogueStage = choice;
    return showDialogue?.({ speaker: NAME, text: RESPONSES[choice], options: [
      { text: '知道了', onSelect: finishIntel },
    ] });
  }

  /** Shows the one-time route question, with optional paper help kept independent of route progress. */
  function showIntel() {
    dialogueStage = 'initial';
    const options = [
      { text: '我去厕所对面那间教师办公室摸一张', onSelect: () => chooseIntel('front') },
      { text: '我不打算走正门', onSelect: () => chooseIntel('back') },
    ];
    if (paperOptionAvailable()) options.push({ text: '把纸递给他', onSelect: offerPaper });
    return showDialogue?.({ speaker: NAME, text: INTEL_TEXT, options });
  }

  /** Gives short route feedback after the full intel conversation has already completed. */
  function showStatus() {
    dialogueStage = 'status';
    const options = [{ text: '知道了' }];
    if (paperOptionAvailable()) options.push({ text: '把纸递给他', onSelect: offerPaper });
    if (showDialogue) return showDialogue({ speaker: NAME, text: STATUS[intelChoice], options });
    speak?.(NAME, STATUS[intelChoice]);
    return true;
  }

  function paperOptionAvailable() {
    return !paperGiven && typeof hasPaper === 'function' && typeof givePaper === 'function' && hasPaper();
  }

  /** Offers paper without advancing or replacing the route conversation. */
  function offerPaper() {
    if (!paperOptionAvailable()) return showStatus();
    if (givePaper() === false) return false;
    paperGiven = true;
    dialogueStage = 'paper';
    if (showDialogue) {
      return showDialogue({ speaker: NAME, text: '谢了，正好用上。', options: [
        { text: '继续', onSelect: () => intelGiven ? showStatus() : showIntel() },
      ] });
    }
    notify?.('兄弟：谢了，正好用上。');
    return true;
  }

  /** Restores only presentation of an in-progress conversation; no inventory or intel side effects fire. */
  function restoreDialogue() {
    if (!showDialogue) return;
    if (dialogueStage === 'initial') showIntel();
    else if (dialogueStage === 'paper' && paperGiven) {
      showDialogue({ speaker: NAME, text: '谢了，正好用上。', options: [
        { text: '继续', onSelect: () => intelGiven ? showStatus() : showIntel() },
      ] });
    } else if (dialogueStage === 'front' || dialogueStage === 'back') showIntelResponse(dialogueStage);
    else if (dialogueStage === 'status') showStatus();
  }

  const interactable = {
    id: 'friend-toilet', type: 'talk', label: NAME, mesh: friend,
    canInteract: () => phase === 'arrived',
    interact() {
      if (phase !== 'arrived') return false;
      if (!intelGiven && dialogueStage === 'none') onFade?.('干嘛...有纸没');
      return intelGiven ? showStatus() : showIntel();
    },
  };

  /** Follows the current path through the world colliders, reopening only normal route doors. */
  function follow(target, navigation, dt) {
    while (path.length && navigation.distance(path[0]) < 0.035) path.shift();
    retry = Math.max(0, retry - dt);
    if (!path.length && !retry) {
      path = navigation.plan(target, 0.17, undefined, 12000);
      while (path.length && navigation.distance(path[0]) < 0.035) path.shift();
      retry = 0.35;
    }
    const next = path[0] ?? (navigation.distance(target) < 0.3 ? target : null);
    const { x, z } = friend.position;
    navigation.step(next, SPEED, dt);
    const moved = Math.hypot(friend.position.x - x, friend.position.z - z);
    friend.userData.setWalking(moved > 0.001, SPEED, dt);
    stalled = moved > 0.001 ? 0 : stalled + dt;
    if (stalled >= 0.5) {
      path = [];
      stalled = 0;
    }
  }

  /** Walks to the toilet, waits two seconds after intel, then returns home without teleporting. */
  function update(dt, released) {
    if (phase === 'arrived' || phase === 'home' || dt <= 0) return;
    if (phase === 'returnWait') {
      returnTimer = Math.max(0, returnTimer - dt);
      if (returnTimer > 0) return;
      phase = 'returning';
      path = [];
      retry = 0;
      stalled = 0;
    }
    if (phase === 'returning') {
      friend.userData.setToiletPose(false);
      friend.userData.setStanding(true);
      follow(home, returnNav, dt);
      if (returnNav.distance(home) < 0.015 && Math.abs(friend.position.y - home.y) < 0.1) settleHome();
      return;
    }
    if (!released) return;
    if (phase === 'waiting') phase = 'hall';
    if (phase === 'hall' && nav.distance(approach) < 0.22) {
      phase = 'stall';
      path = [];
      retry = 0;
      stalled = 0;
    }
    if (phase === 'stall' && !stall.isOpen) {
      stall.setOpen(true);
      doorChanged = true;
    }
    const target = phase === 'hall' ? approach : DESTINATION;
    follow(target, nav, dt);
    if (phase === 'stall' && nav.distance(target) < 0.015) {
      friend.position.copy(DESTINATION);
      friend.rotation.y = Math.PI;
      friend.name = NAME;
      friend.userData.setWalking(false);
      friend.userData.setToiletPose(true);
      phase = 'arrived';
    }
  }

  /** Includes both navigation phases and dialogue state while preserving the old snapshot fields. */
  function getState() {
    return { phase, path: path.map(({ x, y, z }) => ({ x, y, z })), doorChanged,
      door: doorChanged ? stall.getState() : null, retry, stalled, verticalSpeed: nav.body.vel.y,
      onGround: nav.body.onGround, returnVerticalSpeed: returnNav.body.vel.y, returnOnGround: returnNav.body.onGround,
      intelGiven, intelChoice, paperGiven, returnTimer, dialogueStage };
  }

  /** Restores state and presentation without replaying onIntel or giving paper again. */
  function restore(state) {
    if (!state) return;
    ({ phase, doorChanged, retry, stalled } = state);
    path = (state.path || []).map(point => ({ ...point }));
    nav.body.vel.y = state.verticalSpeed;
    nav.body.onGround = state.onGround;
    returnNav.body.vel.y = state.returnVerticalSpeed ?? 0;
    returnNav.body.onGround = state.returnOnGround ?? false;
    intelGiven = state.intelGiven ?? false;
    intelChoice = state.intelChoice ?? null;
    paperGiven = state.paperGiven ?? false;
    returnTimer = state.returnTimer ?? 0;
    dialogueStage = state.dialogueStage ?? 'none';
    if (doorChanged) stall.setState(state.door);
    if (phase === 'arrived') {
      friend.name = NAME;
      friend.userData.setToiletPose(true);
      friend.userData.setWalking(false);
      restoreDialogue();
    } else if (phase === 'returnWait' || phase === 'returning') {
      friend.name = NAME;
      friend.userData.setToiletPose(false);
      friend.userData.setStanding(true);
      friend.userData.setWalking(false);
    } else if (phase === 'home') {
      settleHome();
    } else {
      friend.name = originalName;
      friend.userData.setToiletPose(false);
    }
  }

  return { interactable, update, getState, restore,
    get phase() { return phase; },
    get intelGiven() { return intelGiven; } };
}
