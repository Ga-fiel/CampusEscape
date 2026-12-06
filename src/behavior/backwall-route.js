import * as THREE from '../../vendor/three/three.module.js';
import { buildBackwallTeacher, setBackwallTeacherPose } from '../actors/npc.js';
import { createNpcNavigation } from '../actors/npc-navigation.js';
import { PLAYER_RUN_SPEED } from '../core/player.js';
import { createSearchRhythm, advance as advanceSearch, inDanger } from './search-rhythm.js';

const WALK_SPEED = 2.1;
const CHASE_SPEED = PLAYER_RUN_SPEED * 0.9;
const RAID_SPEED = 7.4;
const CATCH_RANGE = 1.4;
const RAID_CATCH = 1.6;
const TRANSFORM_DISTANCE = 8;
const RISE_SECONDS = 0.65;
const TRANSFORM_SECONDS = 1.35;
const LOOK_SECONDS = 3;
const JUMP_RANGE = 5;
const JUMP_SECONDS = 0.68;
const JUMP_HEIGHT = 1.8;
const CUT_SECONDS = 5;
const WALL_HINT_RADIUS = 16;
const RACKET_HEAT = 3;
const RACKET_MAX_PER_SPOT = 2;
const RETURN_PLAN_BUDGET = 24000;
const TEACHER_ID = 'backwall-teacher';

export function createBackwallRoute({ scene, campus, player, inventory, notify, onWin, onCaught, onFade = () => {}, onNoise = () => {}, onStep = () => {}, onHeat = () => {}, onRacket = () => {},
  isHidden = () => false, random = Math.random }) {
  const world = player.world;
  const wallX = campus.wall.x1;
  const rearGate = campus.rearGate;
  const chairs = campus.pickups.filter(pickup => pickup.name === '椅子');
  const hole = campus.hole;
  const holeX = (hole.x1 + hole.x2) / 2;
  const holeZ = campus.wall.z1;
  const spots = campus.searchSpots;

  const home = campus.rearTeacherSeat;
  const homeYaw = -Math.PI / 2;
  const teacher = buildBackwallTeacher(scene, { position: home, rotationY: homeYaw });
  const nav = createNpcNavigation({ world, actor: teacher, doors: [], students: [], floorY: home.y });
  const { body } = nav;
  const eye = new THREE.Vector3();
  const playerEye = new THREE.Vector3();
  const movementGoal = new THREE.Vector3();
  const soundTarget = new THREE.Vector3();
  const jumpFrom = new THREE.Vector3();
  const jumpTarget = new THREE.Vector3();
  const jumpSample = new THREE.Vector3();
  const jumpBody = { pos: jumpSample, halfW: 0.38, height: 3.3 };
  let path = [];
  let repath = 0;

  let carriedChair = null;
  let crossedWall = false;
  let crossedGate = false;
  let escaped = false;
  let rearGateEscaped = false;
  let wallHintShown = false;
  const previousPosition = player.body.pos.clone();
  const opened = new Set();
  let pliersIndex = 0;
  let searchTarget = null;
  let search = 0;
  const racketCount = new Map();
  let rhythm = createSearchRhythm(random);
  let cut = 0;
  let wireOpened = false;
  let holeEscaped = false;

  let mode = 'sitting';
  let stage = 1;
  let locked = false;
  let modeElapsed = 0;
  let chaseDistance = 0;
  let observationWindow = 0;
  let raidT = 0;
  let stepClock = 0;
  let jumpCooldown = 0;
  let pose = 'sitting';
  setBackwallTeacherPose(teacher, { pose });

  function changeMode(next) {
    mode = next;
    modeElapsed = 0;
    path = [];
    repath = 0;
    body.vel.set(0, 0, 0);
  }

  function animate(next, dt, progress = 0, speed = 0) {
    pose = next;
    setBackwallTeacherPose(teacher, { pose, stage, dt, progress, speed });
  }

  function walk(target, speed, dt, reach = 0.35, budget, canStop) {
    let moved = 0;
    repath -= dt;
    if (repath <= 0) {
      path = nav.plan(target, reach, canStop, budget);
      repath = 0.25;
    }
    // 快速追逐在一帧内可以走过多个短路径点，仍逐段经过物理碰撞。
    let remaining = dt;
    while (remaining > 0.0001) {
      const next = path[0] ?? target;
      const distance = nav.distance(next);
      if (!path.length && distance < 0.06) break;
      if (path.length && distance < 0.025) {
        path.shift();
        continue;
      }
      const stepTime = Math.min(remaining, distance / speed);
      const x = teacher.position.x, z = teacher.position.z;
      nav.step(next, speed, stepTime);
      moved += Math.hypot(teacher.position.x - x, teacher.position.z - z);
      remaining -= stepTime;
      if (!path.length || nav.distance(next) > 0.025) break;
      path.shift();
    }
    animate(moved > 0.001 ? 'walking' : 'standing', dt, 0, moved / dt);
    if (moved > 0.001 && nav.distance(player.body.pos) < 24 && stepClock <= 0) {
      onStep();
      stepClock = speed >= CHASE_SPEED ? 0.4 : 0.85;
    }
    return moved;
  }

  function canDetect() {
    if (observationWindow > 0 || isHidden() || player.hiddenIn || inventory.selectedItem()?.id === 'broom') return false;
    const p = player.body.pos;
    // 西墙沿线和食堂与小卖部之间的巷口，以地面层为限。
    const alongWall = p.x > wallX && p.x < -66 && p.z > 10 && p.z < 46;
    const betweenBuildings = p.x >= -66 && p.x < -60 && p.z > 34 && p.z < 40;
    if (Math.abs(p.y - home.y) > 1.65 || !(alongWall || betweenBuildings)) return false;
    eye.copy(teacher.position).y += mode === 'sitting' ? 1.17 : 1.55;
    playerEye.copy(p).y += player.crouching ? 0.55 : 1.4;
    return world.hasLineOfSight(eye, playerEye);
  }

  function canTouch(target, range, ignoreBox, from = teacher.position) {
    if (Math.abs(target.y - from.y) > 1.4 || Math.hypot(target.x - from.x, target.z - from.z) > range) return false;
    const ignore = ignoreBox ? box => box === ignoreBox : undefined;
    eye.copy(from).y += 1.25;
    playerEye.set(target.x, target.y + 0.6, target.z);
    if (!world.hasLineOfSight(eye, playerEye, ignore)) return false;
    eye.y = from.y + 0.45;
    playerEye.y = target.y + 0.18;
    return world.hasLineOfSight(eye, playerEye, ignore);
  }

  function beginChase(silent = false) {
    if (locked) return;
    locked = true;
    chaseDistance = 0;
    if (mode === 'sitting') changeMode('alerting');
    else if (mode !== 'rising') changeMode('chasing');
    else mode = 'alerting';
    if (!silent) onFade('诶！那边那个同学！干什么的，过来');
  }

  function startRaid(silent, seconds) {
    raidT = Math.max(raidT, seconds > 0 ? seconds : 20);
    if (!locked && mode !== 'raiding' && mode !== 'raid-rising') {
      changeMode(mode === 'sitting' || mode === 'rising' ? 'raid-rising' : 'raiding');
    }
    if (!silent) notify('后墙老师：全校搜捕，墙外也别待了。');
  }

  function distractAt(position) {
    if (escaped || locked || raidT > 0 || !position || nav.distance(position) > 24) return false;
    const surface = world.groundBelow(position.x, position.y + 0.15, position.z, 4);
    if (Math.abs(surface - teacher.position.y) > 1.4) return false;
    soundTarget.set(position.x, surface, position.z);
    if (mode === 'sitting') changeMode('rising');
    else if (mode !== 'rising') changeMode('investigating');
    return true;
  }

  function catchPlayer() {
    onCaught('跑？你跑不过我你信不信', TEACHER_ID);
  }

  function sampleJump(t) {
    const travel = THREE.MathUtils.smoothstep(t, 0.14, 0.87);
    jumpSample.lerpVectors(jumpFrom, jumpTarget, travel);
    jumpSample.y += 4 * JUMP_HEIGHT * travel * (1 - travel);
    return jumpSample;
  }

  function beginJump() {
    const p = player.body.pos;
    const dx = -Math.sin(player.yaw), dz = -Math.cos(player.yaw);
    jumpFrom.copy(teacher.position);
    for (const lead of [1.1, 0.85, 1.35]) {
      const x = p.x + dx * lead, z = p.z + dz * lead;
      const floor = world.groundBelow(x, Math.max(p.y, jumpFrom.y) + 0.18, z, 1.8);
      if (Math.abs(floor - jumpFrom.y) > 0.38 || Math.abs(floor - p.y) > 0.75) continue;
      jumpTarget.set(x, floor, z);
      if (!canTouch(p, 1.65, undefined, jumpTarget)) continue;
      const samples = Math.ceil(Math.max(24, nav.distance(jumpTarget) / 0.12));
      let clear = true;
      for (let i = 1; i <= samples; i++) {
        sampleJump(i / samples);
        if (!world.overlapsBody(jumpBody)) continue;
        clear = false;
        break;
      }
      if (!clear) continue;
      changeMode('jumping');
      nav.face(jumpTarget);
      animate('jumping', 0);
      return true;
    }
    return false;
  }

  function updateJump(dt) {
    // 桶可以在老师起跳后才藏入。结束这次跳跃后转为步行掀桶。
    const progress = Math.min(1, modeElapsed / JUMP_SECONDS);
    teacher.position.copy(sampleJump(progress));
    animate('jumping', dt, progress);
    if (progress < 1) return;
    body.onGround = true;
    jumpCooldown = 1.05;
    changeMode('chasing');
    nav.face(player.body.pos);
    if (!isHidden() && !player.hiddenIn && canTouch(player.body.pos, 2.6)) {
      player.stun(0.5);
      changeMode('landing');
      animate('standing', dt);
    }
    onStep();
  }

  function updatePursuit(dt) {
    const p = player.body.pos;
    const bin = player.hiddenIn;
    const hidden = !!bin || isHidden();
    const speed = stage === 2 ? CHASE_SPEED * 3 : raidT > 0 ? RAID_SPEED : CHASE_SPEED;
    if (bin && stage === 2 && locked) {
      movementGoal.set(bin.x, bin.y, bin.z);
      if (canTouch(movementGoal, CATCH_RANGE, bin.collider)) {
        bin.upend();
        player.leaveBin({ force: true });
        catchPlayer();
      } else {
        walk(movementGoal, speed, dt, 0.9, undefined,
          point => canTouch(movementGoal, RAID_CATCH, bin.collider, point));
      }
      return;
    }
    if (stage === 2 && !hidden && jumpCooldown <= 0 && nav.distance(p) <= JUMP_RANGE && beginJump()) return;
    if (!hidden && canTouch(p, raidT > 0 && !locked ? RAID_CATCH : CATCH_RANGE)) {
      catchPlayer();
      return;
    }
    if (hidden && !locked && nav.distance(p) <= 1) {
      animate('standing', dt);
      return;
    }
    const moved = walk(p, speed, dt, 0.8, undefined,
      point => canTouch(p, CATCH_RANGE, bin?.collider, point));
    if (locked && stage === 1) {
      chaseDistance += moved;
      if (chaseDistance >= TRANSFORM_DISTANCE) {
        changeMode('transforming');
        animate('transforming', 0);
      }
    }
  }

  function seatTeacher() {
    changeMode('sitting');
    teacher.position.copy(home);
    teacher.rotation.y = homeYaw;
    stage = 1;
    locked = false;
    chaseDistance = 0;
    jumpCooldown = 0;
    animate('sitting', 0);
  }

  function updateTeacher(dt) {
    raidT = Math.max(0, raidT - dt);
    observationWindow = Math.max(0, observationWindow - dt);
    jumpCooldown = Math.max(0, jumpCooldown - dt);
    stepClock -= dt;
    modeElapsed += dt;

    if (locked && stage === 1 && player.hiddenIn) {
      locked = false;
      chaseDistance = 0;
      changeMode(raidT > 0 ? 'raiding' : 'returning');
    }
    if ((mode === 'raiding' || mode === 'raid-rising') && raidT <= 0) changeMode('returning');
    if ((mode === 'sitting' || mode === 'returning' || mode === 'raiding') && canDetect()) beginChase();

    switch (mode) {
      case 'sitting':
        teacher.rotation.y = homeYaw + (observationWindow > 0 ? Math.PI / 2 : 0);
        break;
      case 'alerting':
      case 'raid-rising':
      case 'rising':
        nav.face(locked || raidT > 0 ? player.body.pos : soundTarget);
        animate('rising', dt, modeElapsed / RISE_SECONDS);
        if (modeElapsed >= RISE_SECONDS) changeMode(locked ? 'chasing' : raidT > 0 ? 'raiding' : 'investigating');
        break;
      case 'chasing':
      case 'raiding':
        updatePursuit(dt);
        break;
      case 'transforming':
        animate('transforming', dt, modeElapsed / TRANSFORM_SECONDS);
        if (modeElapsed >= TRANSFORM_SECONDS) {
          stage = 2;
          changeMode('chasing');
          animate('standing', dt);
        }
        break;
      case 'jumping':
        updateJump(dt);
        break;
      case 'landing':
        if (player.stunT <= 0) {
          changeMode('chasing');
          updatePursuit(dt);
        }
        break;
      case 'investigating':
        if (nav.distance(soundTarget) <= 0.75 && Math.abs(teacher.position.y - soundTarget.y) <= 0.45) {
          changeMode('observing');
          nav.face(soundTarget);
          animate('standing', dt);
        } else walk(soundTarget, WALK_SPEED, dt, 0.45, RETURN_PLAN_BUDGET);
        break;
      case 'observing':
        teacher.rotation.y += dt * 0.95;
        if (modeElapsed >= LOOK_SECONDS - 1e-6) changeMode('returning');
        break;
      case 'returning':
        if (nav.distance(home) <= 0.35 && Math.abs(teacher.position.y - home.y) <= 0.4) seatTeacher();
        else walk(home, WALK_SPEED, dt, 0.25, RETURN_PLAN_BUDGET);
        break;
    }
  }

  // ---- 可交互物件 ----
  // 器材室 11 个容器，每个都是独立的可交互对象：走近按住 F 才翻得动，
  // 进度按容器分开记（走开就清零），翻完一处可疑度涨 heat 点。
  // 钳子藏在其中随机一处，翻错了只有一句"这里没有"。
  const spotInteractables = spots.map((spot, index) => ({
    id: `equipment-spot-${index}`,
    type: 'search',
    mesh: spot.mesh,
    get label() {
      if (opened.has(index)) return `${spot.label}翻过了`;
      if (inventory.has('pliers')) return spot.label;
      return `按住 F 翻找${spot.label}（约 ${spot.secs.toFixed(1)} 秒）`;
    },
    isNearby() {
      if (opened.has(index)) return false;
      const p = player.body.pos;
      return Math.abs(p.y - spot.y) < 1.5 && Math.hypot(p.x - spot.x, p.z - spot.z) < 2.25;
    },
    interact() {
      if (opened.has(index)) return false;
      notify(`站近${spot.label}，继续按住 F。翻完会涨可疑度，别让人看见。`);
      return false;
    },
  }));

  const wire = {
    id: 'backwall-wire', type: 'search', mesh: campus.holeWire.mesh,
    get label() {
      if (wireOpened) return '铁网已剪开，按住 C 蹲着钻出去';
      return inventory.has('pliers') ? '按住 F 剪开铁网（可中断）' : '需要钳子；器材室应该有吧...';
    },
    isNearby() {
      if (wireOpened || holeEscaped) return false;
      const p = player.body.pos;
      return Math.abs(p.y) < 1.5 && Math.abs(p.x - holeX) < 2.4 && p.z > holeZ && p.z - holeZ < 2.6;
    },
    interact() {
      notify(inventory.has('pliers') ? '保持靠近并按住 F。剪网会发出响声，松开后进度保留。' : '先去器材室（操场东南角）拿钳子。');
    },
  };

  const gateInteractable = {
    id: 'rear-gate', type: 'door', label: '打开后墙铁门', mesh: rearGate.mesh,
    get collider() { return rearGate.collider; },
    canInteract() { return !rearGate.opened; },
    isNearby() {
      const p = player.body.pos;
      if (rearGate.opened || player.hiddenIn || p.x <= wallX || p.x - wallX >= 2.5 ||
          p.z <= rearGate.z1 || p.z >= rearGate.z2 || Math.abs(p.y - home.y) >= 1.5) return false;
      return world.hasLineOfSight(player.eye, { x: wallX, y: home.y + 1.4, z: p.z },
        box => box === rearGate.collider);
    },
    interact() {
      if (!this.isNearby()) return false;
      rearGate.setOpen(true);
      nav.clearCache();
      repath = 0;
      onNoise();
      return true;
    },
  };

  function chairBounds(chair, position, height) {
    const { x, y, z } = position;
    const w = chair.width / 2, d = chair.depth / 2;
    return {
      min: { x: x - w, y, z: z - d },
      max: { x: x + w, y: y + height, z: z + d },
    };
  }

  function setChairState(chair, position, taken, dropped) {
    if (chair.collider) world.removeBox(chair.collider);
    chair.collider = null;
    chair.pos.copy(position);
    chair.mesh.visible = !taken;
    chair.taken = taken;
    chair.dropped = dropped;
    if (taken) return;
    if (dropped) {
      const { min, max } = chairBounds(chair, position, chair.seatHeight);
      chair.collider = world.addBox(min, max, { tag: 'canteen-chair' });
    } else if (chair.homeCollider) {
      const { min, max, data } = chair.homeCollider;
      chair.collider = world.addBox(min, max, data);
    }
    if (chair.collider) world.finalize();
  }

  const chairPickups = chairs.map(chair => {
    function reachable(range) {
      const p = player.body.pos;
      if (carriedChair || chair.taken || Math.abs(p.y - chair.pos.y) >= 1.5 ||
          Math.hypot(p.x - chair.pos.x, p.z - chair.pos.z) >= range) return false;
      const seat = chair.pos.clone();
      seat.y += chair.seatHeight;
      return world.hasLineOfSight(player.eye, seat, box => box === chair.collider);
    }
    return {
      id: chair.id, type: 'item', mesh: chair.mesh, label: '搬起椅子',
      get collider() { return chair.collider; },
      canInteract() { return !carriedChair && !chair.taken; },
      isNearby() { return reachable(1.2); },
      interact() {
        if (!reachable(2.5) || inventory.has('chair') || !inventory.add('chair', '椅子')) return false;
        carriedChair = chair;
        setChairState(chair, chair.pos, true, false);
        notify('搬起椅子了。按 G 放下。');
        return true;
      },
    };
  });

  function dropChair(dropPos) {
    if (!carriedChair || !dropPos) return false;
    const chair = carriedChair;
    const position = dropPos.clone();
    const ground = world.raycast({ x: position.x, y: position.y + 0.02, z: position.z }, { x: 0, y: -1, z: 0 }, 2.5);
    if (!ground) return false;
    position.y = ground.point.y;
    const { min, max } = chairBounds(chair, position, chair.height);
    min.y += 0.001;
    const p = player.body.pos, w = player.body.halfW;
    const overlapsPlayer = min.x < p.x + w && max.x > p.x - w && min.z < p.z + w && max.z > p.z - w &&
      min.y < p.y + player.body.height && max.y > p.y;
    if (overlapsPlayer || world.overlapsAABB(min, max)) return false;
    setChairState(chair, position, false, true);
    carriedChair = null;
    inventory.remove('chair');
    return true;
  }

  function chairAtWall() {
    return chairs.some(chair => chair.dropped && chair.pos.x > wallX && chair.pos.x < wallX + 3 &&
      chair.pos.z > campus.lowWall.z1 && chair.pos.z < campus.lowWall.z2);
  }

  function syncWire() {
    if (!wireOpened) return;
    campus.holeWire.mesh.visible = false;
    campus.holeLamp.visible = false;
    world.removeBox(campus.holeWire.collider);
  }

  function update(dt, holding) {
    // 器材室翻找：按住 F 累积到该容器自己的 secs 才出结果。
    // 同时只翻一处（手只有一双）。
    // 松手不清零 —— 现在松手是"必要操作"（黄区里必须松一次），
    // 清零就等于让玩家永远翻不完。只有走开才丢进度。
    const near = holding ? spotInteractables.find(item => item.isNearby()) : null;
    const nearIndex = near ? spotInteractables.indexOf(near) : -1;
    if (nearIndex >= 0 && !opened.has(nearIndex)) {
      if (searchTarget !== nearIndex) {
        searchTarget = nearIndex;
        search = 0;
        rhythm = createSearchRhythm(random);
      }
      search = Math.min(spots[nearIndex].secs, search + dt);
      const progress = search / spots[nearIndex].secs;
      if (advanceSearch(rhythm, { holding: true, progress }) === 'racket') {
        // 一路按穿了黄区：东西撞响。这一处多记一点可疑度，但不丢进度 ——
        // 玩家已经花时间翻到这儿了，清零等于"没完全成功"就永远搜不完，
        // 那"多加一点"就成了空话。
        const times = racketCount.get(nearIndex) || 0;
        if (times < RACKET_MAX_PER_SPOT) racketCount.set(nearIndex, times + 1);
        onRacket(spots[nearIndex].label, times < RACKET_MAX_PER_SPOT ? RACKET_HEAT : 0);
      } else if (progress >= 1) {
        opened.add(nearIndex);
        spots[nearIndex].mesh.visible = false;
        // 翻东西真的会留下痕迹：这一处的 heat 直接进全局可疑度。
        onHeat(spots[nearIndex].heat);
        onNoise();
        if (nearIndex === pliersIndex) {
          inventory.add('pliers', '钳子');
          notify(`在${spots[nearIndex].label}里找到钳子！去校园北墙，剪开狗洞的铁网。`);
        } else {
          notify(`${spots[nearIndex].label}里只有灰。钳子不在这一处。`);
        }
        search = 0;
        searchTarget = null;
        rhythm = createSearchRhythm(random);
      }
    } else if (searchTarget !== null) {
      // 松手（或走开）。松手这一帧是"已在黄区里松过手"的唯一记录时机。
      const spot = spots[searchTarget];
      const progress = spot ? Math.min(1, search / spot.secs) : 0;
      advanceSearch(rhythm, { holding: false, progress });
      // 人还站在跟前：保留进度，接着按就行；走开了才清零重来。
      if (!spotInteractables[searchTarget].isNearby()) {
        search = 0;
        searchTarget = null;
        rhythm = createSearchRhythm(random);
      }
    }

    // 狗洞剪网（长按 F 累积）
    const cutting = !wireOpened && holding && inventory.has('pliers') && wire.isNearby();
    if (cutting) {
      cut = Math.min(CUT_SECONDS, cut + dt);
      if (cut >= CUT_SECONDS) {
        wireOpened = true;
        syncWire();
        notify('铁网开了！。');
      }
    }

    // 钻洞出校
    if (wireOpened && !holeEscaped && player.body.pos.z < holeZ - 0.85 &&
        Math.abs(player.body.pos.x - holeX) < hole.x2 - hole.x1 && Math.abs(player.body.pos.y) < 1.5) {
      if (player.crouching) { holeEscaped = true; onWin('后墙 · 狗洞'); }
      else notify('洞口太矮，按住 C 蹲着过去。');
    }

    const p = player.body.pos;
    const lowWall = campus.lowWall;
    const wallSpot = campus.lowWallSpot;
    if (!wallHintShown && !locked && p.x > wallX && p.z > lowWall.z1 && p.z < lowWall.z2 &&
        Math.abs(p.y - campus.lowWallTop) < 2 && Math.hypot(p.x - wallSpot.x, p.z - wallSpot.z) < WALL_HINT_RADIUS) {
      wallHintShown = true;
      onFade('后墙还是太高了，在附近找个东西踮脚好了');
    }
    if (p.x >= wallX) {
      crossedWall = false;
      crossedGate = false;
    } else if (previousPosition.x >= wallX) {
      const crossing = (previousPosition.x - wallX) / (previousPosition.x - p.x);
      const y = THREE.MathUtils.lerp(previousPosition.y, p.y, crossing);
      const z = THREE.MathUtils.lerp(previousPosition.z, p.z, crossing);
      crossedWall = z > lowWall.z1 && z < lowWall.z2 && y >= campus.lowWallTop - 0.001;
      crossedGate = rearGate.opened && z > rearGate.z1 && z < rearGate.z2 && Math.abs(y - home.y) < 1.5;
    }
    previousPosition.copy(p);
    if (!escaped && !holeEscaped && (crossedWall || crossedGate) && p.x < wallX - 0.6) {
      escaped = true;
      rearGateEscaped = crossedGate;
      onWin(crossedGate ? '后墙 · 铁门' : '后墙 · 翻墙');
    }
    if (!escaped && !holeEscaped) updateTeacher(dt);

    const carried = !!carriedChair;
    const placed = chairAtWall();
    const searching = searchTarget !== null && search > 0;
    const spot = searching ? spots[searchTarget] : null;
    const searchProgress = spot ? Math.min(1, search / spot.secs) : 0;
    const progress = searching ? searchProgress : cutting ? cut / CUT_SECONDS : placed ? 1 : carried ? 0.5 : 0;

    return {
      carried, placed, escaped,
      searched: opened.size > 0, searching: !!searching,
      openedSpots: opened.size, spotCount: spots.length,
      // 屏幕中间下方那条进度条要用的两个字段：
      // searchSpot = 当前正在翻的容器名（没在翻就是空串），
      // searchProgress = 这一处的进度 0~1（按该容器自己的 secs 算）。
      searchSpot: searching ? spot.label : '',
      searchProgress: searching ? searchProgress : 0,
      // 黄区信息交给 UI：起点/终点百分比 + 现在是不是正踩在黄区里还没松手。
      searchDanger: rhythm.danger,
      searchReleased: rhythm.released,
      searchInDanger: searching ? inDanger(rhythm, searchProgress) : false,
      cutting,
      cut: cut / CUT_SECONDS, wireOpened, holeEscaped,
      ...teacherState(),
      teacher: { x: teacher.position.x, y: teacher.position.y, z: teacher.position.z, rotationY: teacher.rotation.y },
      progress,
      label: cutting ? `剪开铁网 ${Math.round(progress * 100)}%` : '',
    };
  }

  // 重开时重新掷一次：钳子每次都藏在不同的容器里。
  function rollPliers() {
    pliersIndex = spots.length ? Math.floor(random() * spots.length) : 0;
  }
  rollPliers();

  function teacherState() {
    return {
      warning: locked,
      teacherMode: mode, teacherStage: stage, teacherPose: pose, chaseDistance, raidT,
      observationRemaining: mode === 'observing' ? Math.max(0, LOOK_SECONDS - modeElapsed) : 0,
      distractionTarget: ['rising', 'investigating', 'observing'].includes(mode) && raidT <= 0
        ? soundTarget.toArray() : null,
      jumpTarget: mode === 'jumping' ? jumpTarget.toArray() : null,
      rearGateOpen: rearGate.opened, rearGateEscaped,
    };
  }

  function goHome() {
    raidT = 0;
    if (mode === 'raiding' || mode === 'raid-rising') changeMode('returning');
  }

  function reset() {
    seatTeacher();
    raidT = 0;
    observationWindow = 0;
    stepClock = 0;
    crossedWall = false;
    crossedGate = false;
    escaped = false;
    rearGateEscaped = false;
    rearGate.setOpen(false);
    nav.clearCache();
    previousPosition.copy(player.body.pos);
    search = 0;
    searchTarget = null;
    rhythm = createSearchRhythm(random);
    opened.clear();
    for (const spot of spots) spot.mesh.visible = true;
    rollPliers();
  }

  const teacherTarget = { id: TEACHER_ID, type: 'person', label: '后墙老师', mesh: teacher };
  return {
    interactables: [...spotInteractables, wire, gateInteractable, ...chairPickups, teacherTarget],
    getCheckpointState: () => ({
      carriedChairId: carriedChair?.id,
      placedChairs: chairs.filter(chair => chair.dropped).map(chair => [chair.id, chair.pos.toArray()]),
      wallHintShown, opened: [...opened], pliersIndex, racketCount: [...racketCount], cut, wireOpened,
      rearGateOpen: rearGate.opened,
    }),
    restoreCheckpoint(state) {
      if (!state) return;
      ({ pliersIndex, cut, wireOpened } = state);
      wallHintShown = !!state.wallHintShown;
      if (state.rearGateOpen) {
        rearGate.setOpen(true);
        nav.clearCache();
      }
      const legacyId = 'backwall-chair-pickup';
      const dropped = new Map(state.placedChairs ?? (state.placed ? [[legacyId, state.chairPosition]] : []));
      const carriedId = state.carriedChairId ?? (state.carried ? legacyId : null);
      carriedChair = chairs.find(chair => chair.id === carriedId) ?? null;
      for (const chair of chairs) {
        const position = dropped.get(chair.id);
        if (chair === carriedChair) setChairState(chair, chair.home, true, false);
        else if (position) setChairState(chair, new THREE.Vector3().fromArray(position), false, true);
      }
      for (const index of state.opened) {
        opened.add(index);
        spots[index].mesh.visible = false;
      }
      for (const [index, count] of state.racketCount) racketCount.set(index, count);
      syncWire();
    },
    update,
    reset,
    goHome,
    alarm: () => beginChase(true),
    raid: (silent = true, raidSeconds = 0) => startRaid(silent, raidSeconds),
    distractAt,
    dropChair,
    openObservationWindow() {
      if (mode !== 'sitting' || raidT > 0) return false;
      observationWindow = 5;
      return true;
    },
    getProgress: () => chairAtWall() ? 1 : carriedChair ? 0.5 : 0,
    getState: () => ({
      ...teacherState(),
      carried: !!carriedChair, placed: chairAtWall(), mode, wireOpened, teacher: teacher.position.toArray(),
      pliersIndex, opened: [...opened],
    }),
  };
}
