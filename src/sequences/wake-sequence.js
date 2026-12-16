import * as THREE from '../../vendor/three/three.module.js';
import { setTeacherBoardWriting } from '../actors/npc.js';
import { INK, makeInkMaterial } from '../presentation/render.js';

const { lerp, smoothstep } = THREE.MathUtils;
const LINE_GAP = 0.2;
const LOOK_AROUND = 2.15;
const LOOK_AT_FRIEND = 3.25;
const FRIEND_IN_VIEW = 4.85;

function line(text, start, duration) {
  return { text, start, end: start + duration };
}

const friendReaction = line('老八？！', FRIEND_IN_VIEW, 1.65);
const dormReaction = line('哎你大爷啊，给我干哪里来了，这还是我宿舍吗', friendReaction.end + LINE_GAP, 2.95);
const headache = line('嘶，头好痛', dormReaction.end + 1.55, 1.75);
const TURN_START = headache.end;
const WINDUP_START = TURN_START + 0.85;
const ARM_BACK = WINDUP_START + 0.28;
const RELEASE = ARM_BACK + 0.17;
const IMPACT = RELEASE + 0.55;
const firstScold = line('人家脸上有字是吧？', IMPACT + 0.37, 1.9);
const secondScold = line('再东张西望你给我站前面来', firstScold.end + LINE_GAP, 2.45);
const nightmare = line('又是噩梦吗...', secondScold.end + LINE_GAP, 1.85);
const leave = line('我真得离开这里了', nightmare.end + LINE_GAP, 2.05);
const FINISH = leave.end + 0.65;
const thoughts = [friendReaction, dormReaction, headache, nightmare, leave];
const speech = [firstScold, secondScold];

const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const yawToward = (from, to) => Math.atan2(from.x - to.x, from.z - to.z);

function showLine(element, textElement, lines, time) {
  const cue = lines.find(({ start, end }) => time >= start && time < end);
  const text = cue?.text ?? '';
  if (textElement.textContent !== text) textElement.textContent = text;
  element.style.opacity = cue
    ? smoothstep(time, cue.start, cue.start + 0.3) * (1 - smoothstep(time, cue.end - 0.38, cue.end))
    : 0;
}

export function createWakeSequence({ document, scene, camera, player, teacher, friend, onFinish }) {
  const wakeOverlay = document.getElementById('wake-overlay');
  const thought = document.getElementById('center-fade');
  const dialogue = document.getElementById('speech');
  const dialogueWho = document.getElementById('speech-who');
  const dialogueText = document.getElementById('speech-say');
  const chalk = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.16, 8),
    makeInkMaterial({ ink: INK.BLACK, shadeBias: 0.55 }));
  chalk.name = 'wake-flying-chalk';

  const eye = new THREE.Vector3();
  const target = new THREE.Vector3();
  const chalkFrom = new THREE.Vector3();
  const chalkTo = new THREE.Vector3();
  let active = false;
  let wakeTime = 0;
  let homeYaw, homePitch, friendYaw, friendPitch, teacherYaw, teacherPitch;
  let boardYaw, facingYaw;
  let heldChalk, forearm, arm, boardArm, boardForearm, chalkWasVisible;

  function aimAt(actor, height) {
    actor.getWorldPosition(target);
    target.y += height;
    return [homeYaw + angleDelta(homeYaw, yawToward(eye, target)),
      Math.atan2(target.y - eye.y, Math.hypot(target.x - eye.x, target.z - eye.z))];
  }

  function updateCamera() {
    const lift = smoothstep(wakeTime, 0.65, LOOK_AROUND);
    const glance = smoothstep(wakeTime, LOOK_AROUND, LOOK_AT_FRIEND);
    const findFriend = smoothstep(wakeTime, LOOK_AT_FRIEND, FRIEND_IN_VIEW);
    const findTeacher = smoothstep(wakeTime, dormReaction.end, headache.start);
    const settle = smoothstep(wakeTime, leave.end, FINISH);
    const lean = (1 - lift) * 0.51;
    const impactTime = Math.max(0, wakeTime - IMPACT);
    const shake = Math.sin(impactTime * 31) * (1 - smoothstep(impactTime, 0, 0.48));

    let yaw = lerp(homeYaw, homeYaw - Math.sign(friendYaw - homeYaw) * 0.48, glance);
    yaw = lerp(yaw, friendYaw, findFriend);
    yaw = lerp(yaw, friendYaw + angleDelta(friendYaw, teacherYaw), findTeacher);
    yaw += angleDelta(yaw, homeYaw) * settle;
    let pitch = lerp(homePitch - 1.05, homePitch, lift);
    pitch = lerp(pitch, friendPitch, findFriend);
    pitch = lerp(pitch, teacherPitch, findTeacher);
    pitch = lerp(pitch, homePitch, settle);

    camera.position.copy(eye);
    camera.position.x -= Math.sin(homeYaw) * lean;
    camera.position.y -= (1 - lift) * 0.17 + shake * 0.01;
    camera.position.z -= Math.cos(homeYaw) * lean;
    camera.rotation.set(pitch + shake * 0.018, yaw - shake * 0.014,
      (1 - lift) * (0.22 + Math.sin(wakeTime * 4) * 0.013) + shake * 0.027, 'YXZ');
  }

  function poseThrow(time) {
    const windup = smoothstep(time, WINDUP_START, ARM_BACK);
    const swing = smoothstep(time, ARM_BACK, RELEASE);
    const relax = smoothstep(time, RELEASE, IMPACT + 0.16);
    arm.rotation.x = lerp(2.65 * windup, 1.38, swing) * (1 - relax);
    arm.rotation.z = lerp(0.36 * windup, 0.08, swing) * (1 - relax);
    forearm.rotation.x = lerp(1.2 * windup, 0.11, swing) * (1 - relax);
  }

  function updateTeacher() {
    if (wakeTime < TURN_START) {
      setTeacherBoardWriting(teacher, wakeTime);
      return;
    }
    const turn = smoothstep(wakeTime, TURN_START, WINDUP_START);
    const returnToBoard = smoothstep(wakeTime, secondScold.end, nightmare.start + 0.65);
    teacher.rotation.y = boardYaw + angleDelta(boardYaw, facingYaw) * turn * (1 - returnToBoard);
    heldChalk.visible = chalkWasVisible && (wakeTime < RELEASE || returnToBoard === 1);

    if (returnToBoard === 1) {
      setTeacherBoardWriting(teacher, wakeTime);
      const settle = smoothstep(wakeTime, leave.end, FINISH);
      arm.rotation.x = lerp(arm.rotation.x, boardArm.x, settle);
      arm.rotation.z = lerp(arm.rotation.z, boardArm.z, settle);
      forearm.rotation.x = lerp(forearm.rotation.x, boardForearm.x, settle);
    } else if (wakeTime < WINDUP_START) {
      arm.rotation.x = boardArm.x * (1 - turn);
      arm.rotation.z = boardArm.z * (1 - turn);
      forearm.rotation.x = boardForearm.x * (1 - turn);
    } else {
      poseThrow(wakeTime);
    }
  }

  function updateChalk() {
    chalk.visible = wakeTime >= RELEASE && wakeTime < IMPACT;
    if (!chalk.visible) return;
    const flight = (wakeTime - RELEASE) / (IMPACT - RELEASE);
    chalk.position.lerpVectors(chalkFrom, chalkTo, flight);
    chalk.position.y += Math.sin(Math.PI * flight) * 0.22;
    chalk.rotation.set(flight * 16, flight * 6, flight * 10);
  }

  function update(dt) {
    if (!active) return;
    wakeTime = Math.min(wakeTime + dt, FINISH);
    updateCamera();
    updateTeacher();
    updateChalk();

    const blink = Math.max(0, 1 - Math.abs(wakeTime - 0.78) / 0.16) * 0.86;
    const eyelids = Math.max(1 - smoothstep(wakeTime, 0.12, 0.65), blink);
    wakeOverlay.style.setProperty('--eyelids', `${eyelids}`);
    showLine(thought, thought, thoughts, wakeTime);
    showLine(dialogue, dialogueText, speech, wakeTime);
    if (wakeTime < FINISH) return;

    active = false;
    chalk.removeFromParent();
    teacher.rotation.y = boardYaw;
    arm.rotation.copy(boardArm);
    forearm.rotation.copy(boardForearm);
    heldChalk.visible = chalkWasVisible;
    camera.position.copy(eye);
    camera.rotation.set(homePitch, homeYaw, 0, 'YXZ');
    thought.style.removeProperty('opacity');
    dialogue.style.removeProperty('opacity');
    dialogueWho.textContent = '';
    wakeOverlay.classList.remove('open', 'classroom');
    onFinish();
  }

  function start() {
    if (active) return;
    active = true;
    wakeTime = 0;
    eye.copy(player.eye);
    homeYaw = player.yaw;
    homePitch = player.pitch;
    [friendYaw, friendPitch] = aimAt(friend, 1.19);
    [teacherYaw, teacherPitch] = aimAt(teacher, 1.62);
    boardYaw = teacher.rotation.y;
    teacher.getWorldPosition(target);
    facingYaw = yawToward(target, eye);
    // The teacher rig uses a short tapered cylinder for the chalk held in its right hand.
    teacher.traverse(node => {
      const geometry = node.geometry;
      if (geometry?.type === 'CylinderGeometry' && geometry.parameters.height === 0.11
        && geometry.parameters.radiusTop === 0.012) heldChalk = node;
    });
    forearm = heldChalk.parent;
    arm = forearm.parent;
    boardArm = arm.rotation.clone();
    boardForearm = forearm.rotation.clone();
    chalkWasVisible = heldChalk.visible;

    teacher.rotation.y = facingYaw;
    poseThrow(RELEASE);
    heldChalk.getWorldPosition(chalkFrom);
    teacher.rotation.y = boardYaw;
    arm.rotation.copy(boardArm);
    forearm.rotation.copy(boardForearm);
    chalkTo.copy(eye);
    scene.add(chalk);
    thought.classList.remove('bump-anim', 'turn-warning');
    dialogue.classList.remove('bump-anim');
    dialogueWho.textContent = '老师';
    wakeOverlay.classList.add('open', 'classroom');
    update(0);
  }

  return { start, update, get active() { return active; } };
}
