import * as THREE from '../../vendor/three/three.module.js';
import { setTeacherBoardWriting, setTeacherLookAt, setTeacherPointing } from '../actors/npc.js';
import { INK, makeInkMaterial } from '../presentation/render.js';

const DRAFT = 'opening-draft-paper';
const NOTE = 'opening-note';
const MATH = 'math-paper';
const NOTE_TEXT = '兄弟我要逃课了，你得想个办法帮我把门打开';
const NOTE_READ_SECONDS = 2;
const WRITING_DURATION = 5;
const TURN_WARNING_SECONDS = 0.5;
const TURN_WARNING = '老师要回头了，快躲起来';
const FRONT_DOOR_FAILURE = '走前门太嚣张了，我还是走后门吧';
const SCAN_DURATION = 2.5;
const HALLWAY_THROW_DISTANCE = 7;
const CONFIRM_TIME = 0.55;
const FRIEND_SPEED = 2.15 * 1.5;
const MAX_THROW_DISTANCE = 10;
const CHALK_FAILURE = '擅自下座位被老师逮到了';
const REAR_DOOR_FAILURE = '开门的声音太大了，被老师注意到了。想个办法把门开开';

const yawToward = (from, to) => Math.atan2(from.x - to.x, from.z - to.z);
const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Runs the classroom escape before the other campus encounters begin. */
export function createClassroomOpening({
  scene, world, level, player, teacher, inventory, notify, showDialogue, showPickup, onFade,
  onFail, onEscape, onFriendDoor, onDoorSound = () => {}, onHallwayNote = () => {},
  onTurnWarning = () => {}, onClearTurnWarning = () => {},
  speak = (speaker, text) => notify?.(`${speaker}：${text}`),
}) {
  const { rearDoor, frontDoor, friend, classmates, book, desk } = level.opening;
  const room = level.classroom;
  const floorY = rearDoor.floorY;
  const teacherHomeYaw = teacher.rotation.y;
  const friendHome = friend.position.clone();
  const friendHomeYaw = friend.rotation.y;
  const friendAtDoor = new THREE.Vector3(rearDoor.x, floorY, rearDoor.z - 0.85);
  // Step back from the chair and approach the latch through the rear aisle.
  const friendPath = [
    new THREE.Vector3(friendHome.x - 0.65, floorY, friendHome.z),
    new THREE.Vector3(rearDoor.x, floorY, friendHome.z),
    friendAtDoor,
    new THREE.Vector3(rearDoor.x, floorY, rearDoor.z + 1.65),
  ];
  const students = [...new Set([friend, ...classmates])].map((mesh, index) => ({
    id: mesh === friend ? 'opening-friend' : `opening-classmate-${index}`,
    type: 'opening-classmate',
    label: mesh === friend ? '和朋友说话' : '和同学说话',
    mesh,
  }));
  const friendTarget = students.find(target => target.mesh === friend);
  const paperMaterial = makeInkMaterial({ ink: INK.ORANGE, shadeBias: 0.45 });
  const chalkMaterial = makeInkMaterial({ ink: INK.BLACK, shadeBias: 0.55 });
  const paper = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.14), paperMaterial);
  const chalk = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.16, 8), chalkMaterial);
  paper.name = 'opening-paper-flight';
  chalk.name = 'opening-flying-chalk';
  scene.add(paper, chalk);

  const personEye = new THREE.Vector3();
  const teacherEye = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const cameraOffset = new THREE.Vector3();
  const point = new THREE.Vector3();
  const before = player.body.pos.clone();
  let outcome, phase, phaseTime, exposure, friendPhase, friendTime, friendWaypoint;
  let rearAuthorized, rearCrossed, gotDraft, gotMath, noteFlight, chalkFlight, failCause;
  let dialogueVersion = 0;

  const selectedId = () => inventory.selectedItem()?.id;
  const active = () => outcome === null;
  const onFloor = p => Math.abs(p.y - floorY) < 1.45;
  const inRoom = p => onFloor(p) && p.x > room.x1 && p.x < room.x2 && p.z > room.z1 && p.z < room.z2;
  const friendAvailable = () => active() && friendPhase === 'seated';
  const isFriend = target => target === friendTarget;
  const teacherFocus = () => phase === 'distracted' || (phase === 'escaped' && friendPhase === 'walking') ? friend.position : null;

  /** Lets integration extend just the selected note's raycast against the available friend. */
  function acceptsHeldTarget(target) {
    return isFriend(target) && friendAvailable() && !chalkFlight && selectedId() === NOTE && inRoom(player.body.pos);
  }

  function inHallway() {
    const p = player.body.pos;
    return outcome === 'escaped' && onFloor(p) && p.z >= room.z2 && p.z <= room.z2 + 3.4;
  }

  /** Use paper on an empty aim or a classroom recipient, preserving real prop interactions. */
  function prioritizesHeldInteraction(target = null) {
    if (chalkFlight || noteFlight || target === rearDoor || target === frontDoor) return false;
    const id = selectedId();
    if (inHallway() && (!target || target.type === 'person')) return id === DRAFT || id === NOTE;
    if (!friendAvailable() || !inRoom(player.body.pos)) return false;
    return id === DRAFT || (id === NOTE && (!target || students.includes(target)));
  }

  /** Returns a complete key hint for a held opening item. */
  function heldHint(target = null) {
    if (active() && !chalkFlight && target === rearDoor && !rearAuthorized) return 'F  开后门 · 门轴看起来很松';
    if (!prioritizesHeldInteraction(target)) return '';
    if (selectedId() === DRAFT) return 'F  写纸条';
    if (inHallway()) return 'F  扔纸团，转移注意';
    return acceptsHeldTarget(target) ? 'F  把纸条扔给朋友' : 'F  扔纸条（瞄准朋友）';
  }

  /** Guards modal callbacks against a reset, escape or pending failure. */
  function choose(speaker, text, options) {
    const version = ++dialogueVersion;
    return showDialogue?.({ speaker, text, options: options.map(({ text, onSelect }) => ({
      text,
      onSelect: () => {
        if (version === dialogueVersion && !chalkFlight && outcome !== 'failed') onSelect?.();
      },
    })) });
  }

  /** Keeps desk items available independently, including after a verbal escape. */
  function searchDesk() {
    const options = [];
    if (!gotMath && !inventory.has(MATH)) options.push({ text: '拿数学试卷', onSelect: () => {
      if (inventory.add(MATH, '数学试卷')) gotMath = true;
      else notify?.('背包满了。');
    } });
    if (!gotDraft && !inventory.has(DRAFT) && !inventory.has(NOTE)) {
      options.push({ text: '拿草稿纸', onSelect: () => {
        if (inventory.add(DRAFT, '草稿纸')) {
          gotDraft = true;
          showPickup?.('拿到草稿纸', '选中草稿纸，按 F 写纸条。');
        } else notify?.('背包满了。');
      } });
    }
    if (options.length) {
      options.push({ text: '合上桌斗' });
      choose('课桌', '桌斗里放着几张纸。', options);
    } else notify?.('桌斗里没有其他要拿的东西了。');
  }

  /** Begins the distraction after either delivery route succeeds. */
  function recruitFriend() {
    if (!friendAvailable() || chalkFlight) return;
    friendPhase = 'agreed';
    friendTime = 0.65;
    speak('朋友', '行');
  }

  /** Creates a serializable description of a visible flight. */
  function flight(from, to, duration, arc, hit = true) {
    return { from: from.toArray(), to: to.toArray(), duration, arc, hit, elapsed: 0, end: 1 };
  }

  /** Samples a projectile's parabolic height over its straight horizontal path. */
  function flightPoint(trajectory, t, out) {
    return out.fromArray(trajectory.from).lerp(cameraOffset.fromArray(trajectory.to), t)
      .addScaledVector(THREE.Object3D.DEFAULT_UP, 4 * trajectory.arc * t * (1 - t));
  }

  /** Consumes the note at launch and resolves its impact against the live scene. */
  function throwNote(target) {
    const hallway = inHallway();
    const aimed = acceptsHeldTarget(target);
    if (!inventory.replaceSelected(null)) return;
    const from = player.eye;
    player.camera.getWorldDirection(direction);
    const to = aimed ? friend.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0.09, 1.13, 0))
      : from.clone().addScaledVector(direction, hallway ? HALLWAY_THROW_DISTANCE : 3.6);
    if (hallway) to.y = Math.min(to.y, floorY - 0.3);
    else if (!aimed) to.y -= 0.48;
    const distance = from.distanceTo(to);
    noteFlight = flight(from, to, THREE.MathUtils.clamp(distance / 10, 0.23, 0.84), hallway ? 0.7 : aimed ? 0.25 : 0.12,
      aimed && distance <= MAX_THROW_DISTANCE + 0.25);
    noteFlight.hallway = hallway;
    paper.visible = true;
    paper.position.copy(from);
  }

  function updateNote(dt) {
    const trajectory = noteFlight;
    const t = Math.min((trajectory.elapsed += dt) / trajectory.duration, 1);
    flightPoint(trajectory, t, point);
    const segment = direction.subVectors(point, paper.position);
    const length = segment.length();
    const contact = length > 1e-6 ? world.raycast(paper.position, segment.normalize(), length + 1e-6) : null;
    if (contact) paper.position.copy(contact.point);
    else paper.position.copy(point);
    paper.rotation.set(t * 6, t * 13, t * 10);
    if (!contact && t < 1) return;

    noteFlight = null;
    paper.visible = false;
    if (trajectory.hallway) {
      if (contact) onHallwayNote(contact.point);
    } else if (!contact && trajectory.hit && friendAvailable()) {
      friendPhase = 'reading';
      friendTime = NOTE_READ_SECONDS;
      onFade?.('先坐着等老八看完纸条。');
    } else if (friendAvailable()) {
      onFade?.('哎 没丢中 ，直接蹲下过去找他吧');
    }
  }

  /** Handles opening inputs before ordinary gameplay dispatch. */
  function interact(target = null) {
    if (chalkFlight || outcome === 'failed') return true;
    if (target === rearDoor && active()) {
      rearDoor.animateOpen();
      if (!rearAuthorized) startFailure('rear-door');
      return true;
    }
    if (target === frontDoor && active()) {
      frontDoor.animateOpen(!frontDoor.getState().target);
      return true;
    }
    if (prioritizesHeldInteraction(target)) {
      if (selectedId() === DRAFT) {
        if (inventory.replaceSelected(NOTE, '纸条')) {
          onFade?.(inHallway() ? '揉成一个纸团，可以扔出去转移注意。' : NOTE_TEXT);
        }
      } else {
        throwNote(target);
      }
      return true;
    }
    if (target === book) {
      book.interact(player);
      if (book.isOpen && active() && !gotDraft) notify?.('看看课桌桌斗。');
      return true;
    }
    if (target === desk) {
      desk.interact(player);
      searchDesk();
      return true;
    }
    if (!active() || !students.includes(target)) return false;
    if (isFriend(target)) {
      if (friendAvailable()) choose('朋友', 'woc 你咋还下座位了？', [
        { text: '等会你就说要去厕所，帮我把门打开', onSelect: recruitFriend },
        { text: '没事' },
      ]);
    } else speak('同学', '嗯，干嘛?');
    return true;
  }

  /** Turns at a constant angular rate so scans and distraction turns stay legible. */
  function turnTeacher(yaw, dt) {
    teacher.rotation.y += THREE.MathUtils.clamp(angleDelta(teacher.rotation.y, yaw), -8 * dt, 8 * dt);
  }

  /** Switches to the next timed writing interval. */
  function beginWriting() {
    phase = 'writing';
    phaseTime = WRITING_DURATION;
    exposure = 0;
  }

  function beginScan() {
    onClearTurnWarning(TURN_WARNING);
    phase = 'scanning';
    phaseTime = SCAN_DURATION;
    exposure = 0;
  }


  /** Confirms detection only when the stood-up player stays in visible classroom space. */
  function playerVisible() {
    const p = player.body.pos;
    if (player.sitting || !inRoom(p)) return false;
    const dx = p.x - teacher.position.x;
    const dz = p.z - teacher.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 17 || (distance > 0.01 && (-Math.sin(teacher.rotation.y) * dx - Math.cos(teacher.rotation.y) * dz) / distance < 0.58)) return false;
    teacherEye.copy(teacher.position).y += 1.62;
    personEye.copy(p).y += player.crouching ? 0.52 : 1.42;
    return world.hasLineOfSight(teacherEye, personEye);
  }

  /** Launches the chalk once and prevents a later door crossing from overriding the result. */
  function startFailure(cause) {
    if (!active() || chalkFlight) return;
    failCause = cause;
    phase = 'chalk';
    phaseTime = 0;
    const from = teacher.position.clone().add(new THREE.Vector3(0, 1.48, 0));
    const to = player.eye;
    chalkFlight = flight(from, to, THREE.MathUtils.clamp(from.distanceTo(to) / 20, 0.28, 0.68), 0.22);
    chalk.position.copy(from);
    chalk.visible = true;
    noteFlight = null;
    paper.visible = false;
    setTeacherBoardWriting(teacher);
    setTeacherPointing(teacher, true);
    if (cause === 'rear-door') onDoorSound();
    speak('老师', cause === 'rear-door' ? '谁在那偷偷摸摸' : '站住！');
  }

  /** Animates projectiles without making checkpoint state depend on render objects. */
  function updateFlights(dt) {
    if (chalkFlight) {
      const to = player.eye;
      chalkFlight.to = to.toArray();
      chalkFlight.elapsed += dt;
      const t = Math.min(chalkFlight.elapsed / chalkFlight.duration, 1);
      flightPoint(chalkFlight, t, chalk.position);
      chalk.rotation.set(t * 16, t * 6, t * 10);
      turnTeacher(yawToward(teacher.position, to), dt);
      if (t === 1) {
        chalkFlight = null;
        chalk.visible = false;
        setTeacherPointing(teacher, false);
        outcome = 'failed';
        const reason = failCause === 'front-door' ? FRONT_DOOR_FAILURE
          : failCause === 'rear-door' ? REAR_DOOR_FAILURE : CHALK_FAILURE;
        onFail?.(reason);
      }
      return;
    }
    if (noteFlight) updateNote(dt);
  }

  /** Advances the friend in small steps along the classroom aisle and through the opening. */
  function updateFriend(dt) {
    if (friendPhase === 'reading') {
      friendTime -= dt;
      if (friendTime > 1e-8) return;
      friendPhase = 'seated';
      recruitFriend();
      return;
    }
    if (friendPhase === 'agreed') {
      friendTime -= dt;
      if (friendTime > 0) return;
      friend.userData.setStanding(true);
      friend.rotation.y = yawToward(friend.position, teacher.position);
      friendPhase = 'asking';
      friendTime = 0.85;
      if (phase === 'writing') {
        phase = 'distracted';
        phaseTime = 0;
        exposure = 0;
      }
      speak('朋友', '老师我上厕所');
      return;
    }
    if (friendPhase === 'asking') {
      friendTime -= dt;
      if (friendTime > 0) return;
      speak('老师', '行，我记着你了，快去快回');
      friendPhase = 'standing';
      friendTime = 0.32;
      return;
    }
    if (friendPhase === 'standing') {
      friendTime -= dt;
      if (friendTime > 0) return;
      friendPhase = 'walking';
      friendTime = 0;
    }
    if (friendPhase !== 'walking') return;
    if (friendWaypoint === 3 && !rearDoor.isOpen) {
      friend.userData.setWalking?.(false);
      return;
    }
    const destination = friendPath[friendWaypoint];
    const distance = friend.position.distanceTo(destination);
    if (distance > 0.001) {
      const yaw = yawToward(friend.position, destination);
      friend.rotation.y += THREE.MathUtils.clamp(angleDelta(friend.rotation.y, yaw), -10 * dt, 10 * dt);
      friend.position.lerp(destination, Math.min(FRIEND_SPEED * dt / distance, 1));
      friend.userData.setWalking?.(true, FRIEND_SPEED, dt);
    }
    if (distance > FRIEND_SPEED * dt) return;
    friend.position.copy(destination);
    friendWaypoint++;
    if (destination === friendAtDoor) {
      rearAuthorized = true;
      rearDoor.animateOpen();
      onFriendDoor?.();
      onFade?.('大门发出了吱吱嘎嘎的大动静，引得老师有点不满，乘机溜出去吧');
    }
    if (friendWaypoint === friendPath.length) {
      friendPhase = 'left';
      friend.userData.setWalking?.(false);
      if (phase === 'distracted') phaseTime = 3.5;
    }
  }

  /** Gives the teacher a visible chalk stroke while facing the board. */
  function writeAtBoard(dt) {
    const stroke = Math.sin(phaseTime * 7);
    turnTeacher(teacherHomeYaw + stroke * 0.035, dt);
    setTeacherLookAt(teacher, null, dt);
    setTeacherBoardWriting(teacher, phaseTime);
  }

  /** Updates the main teacher's distinct writing, scanning and responding poses. */
  function updateTeacher(dt) {
    if (phase === 'escaped') {
      if (!teacherFocus()) {
        phaseTime += dt;
        writeAtBoard(dt);
      } else {
        setTeacherBoardWriting(teacher);
        turnTeacher(yawToward(teacher.position, friend.position), dt);
        setTeacherLookAt(teacher, friend.position, dt);
      }
      return;
    }
    if (phase === 'distracted') {
      turnTeacher(yawToward(teacher.position, friend.position), dt);
      setTeacherLookAt(teacher, friend.position, dt);
      if (friendPhase === 'left' && (phaseTime -= dt) <= 0) beginWriting();
    } else if (phase === 'writing') {
      writeAtBoard(dt);
      const beforeWarning = phaseTime > TURN_WARNING_SECONDS + 1e-8;
      phaseTime -= dt;
      if (beforeWarning && phaseTime <= TURN_WARNING_SECONDS + 1e-8 && inRoom(player.body.pos)) {
        phaseTime = TURN_WARNING_SECONDS;
        onTurnWarning(TURN_WARNING);
      }
      if (phaseTime <= 1e-8) beginScan();
    } else if (phase === 'scanning') {
      const middle = { x: (room.x1 + room.x2) / 2, z: (room.z1 + room.z2) / 2 };
      const sweep = (0.5 - phaseTime / SCAN_DURATION) * 1.24;
      turnTeacher(yawToward(teacher.position, middle) + sweep, dt);
      exposure = playerVisible() ? exposure + dt : 0;
      if (exposure >= CONFIRM_TIME) startFailure('scan');
      else if ((phaseTime -= dt) <= 0) beginWriting();
    }
    if (phase !== 'writing') setTeacherBoardWriting(teacher);
  }

  /** Detects a forward crossing through a door aperture, including across multiple metres. */
  function crossed(door, from, to) {
    if (!onFloor(from) || !onFloor(to) || from.z >= door.z || to.z < door.z) return false;
    const t = (door.z - from.z) / (to.z - from.z);
    return Math.abs(THREE.MathUtils.lerp(from.x, to.x, t) - door.x) <= door.width / 2;
  }

  /**
   * Aligns the body with the rear-door aperture before swept collision runs.
   * Keeping this before player.update is essential: a post-move correction is
   * pushed back into the jamb on the next physics step.
   */
  function preparePlayerMovement(previousPosition = before) {
    const position = player.body.pos;
    if (!active() || (!rearAuthorized && !rearDoor.isOpen) || !onFloor(position)) return;
    const nearApproach = position.z >= rearDoor.z - 1.2 && position.z <= rearDoor.z + 0.7;
    if (!nearApproach || Math.abs(position.x - rearDoor.x) >= rearDoor.width / 2 + player.body.halfW) return;
    // Leave a visible margin on both jambs instead of relying on EPS contact.
    const safeHalfWidth = Math.max(0, rearDoor.width / 2 - player.body.halfW - 0.04);
    const alignedX = THREE.MathUtils.clamp(position.x, rearDoor.x - safeHalfWidth, rearDoor.x + safeHalfWidth);
    previousPosition.x += alignedX - position.x;
    position.x = alignedX;
    if (Math.abs(position.z - rearDoor.z) < 0.7) player.body.vel.x = 0;
  }

  /** Advances the scripted opening. The supplied position is from before player movement. */
  function update(dt, previousPosition = before, { teacherControlled = true } = {}) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const position = player.body.pos;
    if (!inRoom(position) && inRoom(previousPosition)) onClearTurnWarning(TURN_WARNING);
    if (active()) {
      if (crossed(frontDoor, previousPosition, position)) startFailure('front-door');
      if (position.z < rearDoor.z) rearCrossed = false;
      if (crossed(rearDoor, previousPosition, position) && (rearAuthorized || rearDoor.isOpen)) rearCrossed = true;
    }
    let remaining = dt;
    while (remaining > 1e-8 && outcome !== 'failed') {
      const step = Math.min(remaining, 0.05);
      remaining -= step;
      rearDoor.update(step);
      frontDoor.update(step);
      const friendWasReading = friendPhase === 'reading';
      updateFlights(step);
      if (chalkFlight || outcome === 'failed') continue;
      if (friendPhase !== 'reading' || friendWasReading) updateFriend(step);
      if (teacherControlled && (!active() || !rearCrossed)) updateTeacher(step);
    }
    before.copy(position);
    // The door collider allows a physical crossing before the swing reaches its final frame.
    if (rearCrossed && active() && !chalkFlight) {
      outcome = 'escaped';
      phase = 'escaped';
      phaseTime = 0;
      exposure = 0;
      setTeacherBoardWriting(teacher, teacherFocus() ? null : phaseTime);
      setTeacherLookAt(teacher, teacherFocus(), 8);
      onEscape?.();
    }
  }

  /** Returns JSON-safe state for checkpoints, including unfinished visual sequences. */
  function getState() {
    return {
      active: active(), outcome, phase, phaseTime, exposure, friendPhase, friendTime, friendWaypoint,
      rearAuthorized, rearCrossed, gotDraft, gotMath, failCause,
      noteFlight: noteFlight ? structuredClone(noteFlight) : null,
      chalkFlight: chalkFlight ? structuredClone(chalkFlight) : null,
      teacherYaw: teacher.rotation.y,
      friend: {
        position: friend.position.toArray(), yaw: friend.rotation.y, pose: friend.userData.pose,
        walking: friend.userData.getWalkingState?.() ?? null,
      },
      rearDoor: rearDoor.getState(), frontDoor: frontDoor.getState(), book: book.getState(),
    };
  }

  /** Reapplies a saved checkpoint without firing any gameplay callbacks. */
  function restore(state) {
    dialogueVersion++;
    ({ outcome, phase, phaseTime, exposure, friendPhase, friendTime, friendWaypoint,
      rearAuthorized, rearCrossed, gotDraft, gotMath, failCause } = state);
    noteFlight = state.noteFlight ? structuredClone(state.noteFlight) : null;
    chalkFlight = state.chalkFlight ? structuredClone(state.chalkFlight) : null;
    friend.position.fromArray(state.friend.position);
    friend.rotation.y = state.friend.yaw;
    friend.userData.setSleeping?.(state.friend.pose === 'sleep');
    friend.userData.setStanding(state.friend.pose === 'stand');
    friend.userData.setWalking?.(false);
    if (state.friend.walking) friend.userData.setWalkingState?.(state.friend.walking);
    teacher.rotation.y = state.teacherYaw;
    setTeacherLookAt(teacher, teacherFocus(), 8);
    setTeacherPointing(teacher, Boolean(chalkFlight));
    rearDoor.setState(state.rearDoor);
    frontDoor.setState(state.frontDoor);
    book.setState(state.book);
    setTeacherBoardWriting(teacher, phase === 'writing' || (phase === 'escaped' && !teacherFocus()) ? phaseTime : null);
    paper.visible = Boolean(noteFlight);
    chalk.visible = Boolean(chalkFlight);
    if (noteFlight) flightPoint(noteFlight, Math.min(noteFlight.elapsed / noteFlight.duration, noteFlight.end), paper.position);
    if (chalkFlight) flightPoint(chalkFlight, Math.min(chalkFlight.elapsed / chalkFlight.duration, 1), chalk.position);
    before.copy(player.body.pos);
  }

  /** Starts a new intro or loads the bypass state for existing debug entry points. */
  function reset({ completed = false } = {}) {
    restore({
      outcome: completed ? 'escaped' : null,
      phase: completed ? 'escaped' : 'writing', phaseTime: 0, exposure: 0,
      friendPhase: 'seated', friendTime: 0, friendWaypoint: 0,
      rearAuthorized: completed, rearCrossed: false, gotDraft: false, gotMath: false,
      noteFlight: null, chalkFlight: null, failCause: null,
      teacherYaw: teacherHomeYaw,
      friend: { position: friendHome.toArray(), yaw: friendHomeYaw, pose: 'read' },
      rearDoor: { progress: 0, target: 0 }, frontDoor: { progress: 1, target: 1 }, book: { open: false },
    });
    if (!completed) beginWriting();
  }

  reset();
  return { interactables: students, interact, heldHint, acceptsHeldTarget, prioritizesHeldInteraction,
    preparePlayerMovement, update, getState, restore, reset,
    get active() { return active(); },
    get friendReleased() { return friendPhase === 'left'; },
    get playerLocked() { return Boolean(chalkFlight); },
  };
}
