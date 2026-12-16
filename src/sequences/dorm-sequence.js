import * as THREE from '../../vendor/three/three.module.js';
import { Player } from '../core/player.js';
import { createSound } from '../presentation/sound.js';
import { createDormScene, LADDER_X, LADDER_Z, ROOM_DOOR, ROOM_Y } from './dorm-scene.js';

const WAKE_DURATION = 2.05;
const THOUGHT_DURATION = 2.25;
const THOUGHT_GAP = 0.2;
const thoughtDuration = lines => lines.length * (THOUGHT_DURATION + THOUGHT_GAP);
const DESCENT_DURATION = 3.15;
const FALL_DURATION = 1.35;
const BLACKOUT_DURATION = 1.45;
const MOUSE_SENSITIVITY = 0.0023;
const DESK_PITCH = -0.39;
const DESK_YAW = 1.51;
const DESK_FOV = 50;
const CLIMB_YAW = Math.PI / 2;
const BED_EYE = new THREE.Vector3(1.02, ROOM_Y + 2.97, 2.20);
const LADDER_FOCUS = new THREE.Vector3(LADDER_X, ROOM_Y + 2.36, LADDER_Z).sub(BED_EYE);
const BED_YAW = Math.atan2(-LADDER_FOCUS.x, -LADDER_FOCUS.z);
const BED_PITCH = Math.atan2(LADDER_FOCUS.y, Math.hypot(LADDER_FOCUS.x, LADDER_FOCUS.z));
// Step alongside the ladder instead of stopping behind it: neither rail covers the desk.
const ROOM_ENTRY = new THREE.Vector3(LADDER_X + 0.53, ROOM_Y, 1.61);
const DOOR_YAW = Math.PI + Math.atan2(ROOM_DOOR.x - ROOM_ENTRY.x, ROOM_DOOR.z - ROOM_ENTRY.z);
const ROOM_GUIDE = '按 C 进入潜行状态，轻声走到寝室门边';
const CROUCH_GUIDE = '对准寝室门，按 F 开门';
const WAKE_THOUGHTS = ['呼，又做噩梦了', '出去走走吧'];
const ROOM_THOUGHT = '室友在睡觉，安静一点出去吧';
const STAIRS_THOUGHTS = ['我不是住三楼吗，怎么还有楼梯...', '我睡懵了吗...'];
const { clamp, lerp, smoothstep, euclideanModulo } = THREE.MathUtils;

function createDormHud(document) {
  const objective = document.getElementById('objective');
  const thought = document.getElementById('center-fade');
  const interaction = document.getElementById('interaction');
  const crosshair = document.getElementById('crosshair');
  const rightColumn = document.querySelector?.('#top-hud .hud-column:last-child');
  const otherHud = ['coordinates', 'inventory', 'held-item', 'route-progress', 'sports-hud', 'speech', 'pickup-toast']
    .map(id => document.getElementById(id));
  const blackout = document.createElement('div');
  blackout.setAttribute('aria-hidden', 'true');
  Object.assign(blackout.style, { position: 'fixed', inset: '0', zIndex: '28', pointerEvents: 'none' });
  const hidden = [rightColumn, ...otherHud, crosshair].filter(Boolean);
  let previous;

  function showThought(text, opacity) {
    if (thought.textContent !== text) thought.textContent = text;
    thought.style.opacity = `${opacity}`;
  }

  return {
    start() {
      previous = {
        objective: objective.textContent,
        interaction: interaction.textContent,
        thought: thought.textContent,
        opacity: thought.style.opacity ?? '',
        thoughtClasses: ['bump-anim', 'turn-warning'].filter(name => thought.classList.contains(name)),
        visibility: hidden.map(element => element.style.visibility ?? ''),
      };
      for (const element of hidden) element.style.visibility = 'hidden';
      objective.textContent = '';
      interaction.textContent = '';
      thought.classList.remove('bump-anim', 'turn-warning');
      showThought('', 0);
      blackout.style.background = '#000';
      document.body?.appendChild(blackout);
    },
    guide(text) { if (objective.textContent !== text) objective.textContent = text; },
    aim(text) { if (interaction.textContent !== text) interaction.textContent = text; },
    showCrosshair(visible) { if (crosshair) crosshair.style.visibility = visible ? '' : 'hidden'; },
    showThought,
    openEyes(time) {
      const open = smoothstep(time, 0.08, 0.76);
      const blink = Math.max(0, 1 - Math.abs(time - 0.91) / 0.13) * 0.56;
      const height = clamp(open - blink, 0, 1) * 50;
      blackout.style.background = `linear-gradient(to bottom, #000 ${50 - height}%, transparent ${Math.min(50, 54 - height)}%, transparent ${Math.max(50, 46 + height)}%, #000 ${50 + height}%)`;
      if (open === 1 && blink === 0) blackout.style.background = 'transparent';
    },
    closeIn(time) {
      const progress = smoothstep(time, 0, BLACKOUT_DURATION);
      if (progress === 0) return;
      const radius = 116 * (1 - progress);
      blackout.style.background = radius === 0 ? '#000' :
        `radial-gradient(ellipse farthest-corner at center, transparent ${Math.max(0, radius - 16)}%, #000 ${radius}%)`;
    },
    finish() {
      const removeBlackout = () => blackout.remove?.();
      if (document.defaultView?.requestAnimationFrame) document.defaultView.requestAnimationFrame(removeBlackout);
      else removeBlackout();
      objective.textContent = previous.objective;
      interaction.textContent = previous.interaction;
      showThought(previous.thought, previous.opacity);
      for (const className of previous.thoughtClasses) thought.classList.add(className);
      hidden.forEach((element, i) => { element.style.visibility = previous.visibility[i]; });
    },
  };
}

function animateThoughts(hud, lines, time) {
  const span = THOUGHT_DURATION + THOUGHT_GAP;
  const index = Math.floor(time / span);
  const offset = time - index * span;
  if (index < 0 || index >= lines.length || offset >= THOUGHT_DURATION) {
    hud.showThought('', 0);
    return;
  }
  const opacity = smoothstep(offset, 0, 0.35) * (1 - smoothstep(offset, THOUGHT_DURATION - 0.42, THOUGHT_DURATION));
  hud.showThought(lines[index], opacity);
}

export function createDormSequence({ document, renderer, onFinish, onDoorSound }) {
  const camera = renderer.camera.clone(false);
  camera.rotation.order = 'YXZ';
  const normalFov = camera.fov;
  const reduceMotion = document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  let guideTurn = false;
  function deskZoom(weight) {
    const next = lerp(normalFov, DESK_FOV, reduceMotion ? 0 : weight);
    if (Math.abs(camera.fov - next) < 0.001) return;
    camera.fov = next;
    camera.updateProjectionMatrix();
  }
  const hud = createDormHud(document);
  const sound = createSound(document.defaultView);
  const direction = new THREE.Vector3();
  const targetBox = new THREE.Box3();
  const aimRay = new THREE.Ray(camera.position, direction);
  const aimPoint = new THREE.Vector3();
  const climbStart = new THREE.Vector3();
  const fallStart = new THREE.Vector3();
  const fallLook = new THREE.Euler();
  let level;
  let player;
  let phase = 'idle';
  let phaseTime = 0;
  let lookYaw = BED_YAW;
  let lookPitch = BED_PITCH;
  let stairThoughtTime = null;
  let climbYaw = 0;
  let climbPitch = 0;

  function enter(next) {
    phase = next;
    phaseTime = 0;
  }

  function aimedAt(bounds, distance, checkOcclusion = false) {
    camera.getWorldDirection(direction);
    targetBox.min.copy(bounds.min);
    targetBox.max.copy(bounds.max);
    if (!aimRay.intersectBox(targetBox, aimPoint) || camera.position.distanceTo(aimPoint) > distance) return false;
    if (!checkOcclusion) return true;
    const hit = level.world.raycast(camera.position, direction, distance);
    return hit?.box === bounds;
  }

  function renderWake() {
    const upright = smoothstep(phaseTime, 0.28, WAKE_DURATION);
    const shake = Math.sin(phaseTime * 20) * (1 - smoothstep(phaseTime, 0.32, 0.7)) * 0.022;
    camera.position.set(BED_EYE.x - 0.16 * (1 - upright), BED_EYE.y - 0.55 * (1 - upright), BED_EYE.z - 0.48 * (1 - upright));
    camera.rotation.set(lerp(1.08, BED_PITCH, upright) + shake, lerp(-1.9, BED_YAW, upright), (1 - upright) * 0.23);
    hud.openEyes(phaseTime);
  }

  function beginDescent() {
    climbStart.copy(camera.position);
    climbYaw = CLIMB_YAW + euclideanModulo(lookYaw - CLIMB_YAW + Math.PI, 2 * Math.PI) - Math.PI;
    climbPitch = lookPitch;
    hud.guide('');
    hud.aim('');
    hud.showCrosshair(false);
    enter('descending');
  }

  function renderDescent() {
    const approach = smoothstep(phaseTime, 0, 0.78);
    const descent = smoothstep(phaseTime, 0.68, 2.62);
    const stepOff = smoothstep(phaseTime, 2.34, DESCENT_DURATION);
    const rungSway = Math.sin(descent * Math.PI * 12) * Math.sin(Math.PI * descent) * 0.027;
    const x = lerp(climbStart.x, LADDER_X + 0.29, approach);
    const z = lerp(climbStart.z, LADDER_Z, approach);
    camera.position.set(lerp(x, ROOM_ENTRY.x, stepOff) + rungSway,
      lerp(climbStart.y, ROOM_Y + 1.58, descent) + rungSway,
      lerp(z, ROOM_ENTRY.z, stepOff));
    camera.rotation.set(lerp(lerp(climbPitch, -0.36, approach), DESK_PITCH, stepOff),
      lerp(lerp(climbYaw, CLIMB_YAW, approach), DESK_YAW, stepOff), rungSway * 0.7);
    deskZoom(stepOff);
  }

  function enterRoom(input) {
    player.teleport(ROOM_ENTRY, DESK_YAW);
    player.body.onGround = true;
    player.pitch = DESK_PITCH;
    input.crouch = false;
    guideTurn = !reduceMotion;
    hud.guide(ROOM_GUIDE);
    hud.showCrosshair(true);
    enter('room');
  }

  function beginFall() {
    fallStart.copy(camera.position);
    fallLook.copy(camera.rotation);
    sound.update(0, 0, false);
    hud.guide('');
    hud.aim('');
    hud.showCrosshair(false);
    enter('falling');
  }

  function renderFall() {
    const stumble = smoothstep(phaseTime, 0, 0.48);
    const fall = smoothstep(phaseTime, 0.23, FALL_DURATION);
    const sway = Math.sin(stumble * Math.PI) * 0.09;
    camera.position.set(fallStart.x + sway + 0.17 * fall,
      lerp(fallStart.y, player.body.pos.y + 0.23, fall), fallStart.z + 0.36 * fall);
    camera.rotation.set(lerp(fallLook.x, -0.34, fall) - sway, fallLook.y + 0.22 * fall, sway - 1.24 * fall);
  }

  function updateMovement(dt, input) {
    if (phase === 'room') {
      // The desk is a clue, not another cutscene. Any movement or look input takes precedence.
      if (input.mouseDX || input.mouseDY || input.forward || input.back || input.left || input.right || input.jump) guideTurn = false;
      deskZoom(1 - smoothstep(phaseTime, 0.78, 1.68));
      if (guideTurn) {
        const turn = smoothstep(phaseTime, 0.90, 2.42);
        player.yaw = lerp(DESK_YAW, DOOR_YAW, turn);
        player.pitch = lerp(DESK_PITCH, player.crouching ? 0.07 : -0.12, turn);
        if (turn === 1) guideTurn = false;
      }
    }
    const beforeZ = player.body.pos.z;
    level.door.update(dt);
    player.update(dt, input);
    const { pos, vel, onGround } = player.body;
    sound.update(dt, onGround && !player.crouching ? Math.hypot(vel.x, vel.z) : 0, input.run);
    if (phase === 'room') {
      const inRange = !level.door.opening && aimedAt(level.door.collider, 2.65, true);
      hud.aim(inRange ? 'F 开门' : '');
      if (input.interact && inRange) {
        level.door.opening = true;
        hud.aim('');
        if (onDoorSound) onDoorSound();
        else sound.cue('gate');
      }
      hud.guide(level.door.opening ? '走出寝室，到走廊去' :
        inRange || player.crouching ? CROUCH_GUIDE : ROOM_GUIDE);
      if (beforeZ <= ROOM_DOOR.z && pos.z > ROOM_DOOR.z && Math.abs(pos.x - ROOM_DOOR.x) < ROOM_DOOR.width / 2) {
        deskZoom(0);
        enter('hall');
        hud.showThought('', 0);
        hud.guide('出门右转，沿走廊找楼梯。Shift 疾跑，空格跳跃');
      }
    }
    if (phase === 'hall' && onGround && level.onSecondLanding(pos) && stairThoughtTime === null) {
      stairThoughtTime = 0;
    }
    if (phase === 'hall' && onGround && level.belowFirstFloor(pos)) {
      stairThoughtTime ??= 0;
      enter('landing');
      sound.update(0, 0, false);
    }
  }

  function start() {
    if (phase !== 'idle') return;
    level ??= createDormScene(document);
    player ??= new Player(camera, level.world, ROOM_ENTRY);
    level.door.reset();
    lookYaw = BED_YAW;
    lookPitch = BED_PITCH;
    stairThoughtTime = null;
    hud.start();
    sound.resume();
    enter('waking');
    renderWake();
  }

  function update(dt, t, input) {
    if (phase === 'idle') return;
    phaseTime += dt;
    if (phase === 'waking') {
      renderWake();
      if (phaseTime >= WAKE_DURATION) {
        enter('bed');
        hud.showCrosshair(true);
      }
    } else if (phase === 'bed') {
      lookYaw -= (input.mouseDX || 0) * MOUSE_SENSITIVITY;
      lookPitch = clamp(lookPitch - (input.mouseDY || 0) * MOUSE_SENSITIVITY, -1.35, 1.35);
      camera.rotation.set(lookPitch, lookYaw, 0);
      const thoughtsDone = phaseTime >= thoughtDuration(WAKE_THOUGHTS);
      if (thoughtsDone) hud.guide('对准自己床边的梯子，按 F 下床');
      const ladderInView = thoughtsDone && aimedAt(level.ladderTarget, 2.3);
      hud.aim(ladderInView ? 'F 下床 · 身边床梯' : '');
      animateThoughts(hud, WAKE_THOUGHTS, phaseTime);
      if (ladderInView && input.interact) beginDescent();
    } else if (phase === 'descending') {
      renderDescent();
      if (phaseTime >= DESCENT_DURATION) enterRoom(input);
    } else if (phase === 'room' || phase === 'hall') {
      if (phase === 'room') animateThoughts(hud, [ROOM_THOUGHT], phaseTime - 1.05);
      updateMovement(dt, input);
    }
    if (stairThoughtTime !== null && (phase === 'hall' || phase === 'landing')) {
      animateThoughts(hud, STAIRS_THOUGHTS, stairThoughtTime);
      if (phase === 'landing' && stairThoughtTime >= thoughtDuration(STAIRS_THOUGHTS)) beginFall();
      stairThoughtTime += dt;
    }
    if (phase === 'falling') {
      renderFall();
      if (phaseTime >= FALL_DURATION) enter('blackout');
    }
    if (phase === 'blackout') hud.closeIn(phaseTime);
    input.mouseDX = 0;
    input.mouseDY = 0;
    input.interact = false;
    input.jump = false;
    renderer.render(t, {}, camera, level.scene);
    if (phase === 'blackout' && phaseTime >= BLACKOUT_DURATION + 0.1) {
      enter('idle');
      hud.finish();
      onFinish?.();
    }
  }

  return { start, update, get active() { return phase !== 'idle'; } };
}
