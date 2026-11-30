import * as THREE from '../vendor/three/three.module.js';
import { buildTeacher, setTeacherPointing, setTeacherWalking } from './npc.js';
import { makeBody } from './physics.js';
import { INK } from './render.js';

const PATROL_SPEED = 1.35;
// 追击速度对齐玩家跑速 5.6，只慢一点点。
const CHASE_SPEED = 5.2;
const CUT_SECONDS = 5;
// 听觉：西墙外这片是开阔地，脚步声传得远。取 13m 上限，
// 玩家跑（11m）能听见、走（6m）要靠近些、蹲着挪（2m）基本听不到。
const HEAR_RANGE = 13;
// 听到之后回头张望多久；张望期间看见人才开始累积 notice。
const SUSPICIOUS_TIME = 1.5;
// 张望时每秒钟涨多少可疑值（100 为满）。12m 外约 5 秒，贴脸约 1 秒。
const NOTICE_RATE = 100 / 5;

export function createBackwallRoute({ scene, campus, player, inventory, notify, onWin, onCaught, onNoise = () => {}, onStep = () => {} }) {
  const world = player.world;
  const wallX = campus.wall.x1;
  const wallZ = (campus.lowWall.z1 + campus.lowWall.z2) / 2;

  // ---- 翻墙（西墙无栏杆缺口，食堂二楼废椅子）----
  const chair = campus.pickups.find(pickup => pickup.name === '椅子');
  const placedPosition = new THREE.Vector3(wallX + 0.95, campus.lowWallSpot.y, wallZ);

  // ---- 狗洞（北墙，器材室/监控室拿钳子剪铁网）----
  const hole = campus.hole;
  const holeX = (hole.x1 + hole.x2) / 2;
  const holeZ = campus.wall.z1;
  // 器材室的 11 个容器。钳子藏在哪一个由 pliersIndex 决定，开局和重开时重新掷。
  const spots = campus.searchSpots;

  // ---- 实体巡查老师：只巡逻西墙翻墙点 ----
  const home = new THREE.Vector3(-68.5, 0.05, 28.5);
  const waypoints = [home, new THREE.Vector3(-68.5, 0.05, 47)];
  const teacher = buildTeacher(scene, { position: home, ink: INK.BLUE, pants: true, glasses: true, rotationY: Math.PI });
  const body = makeBody(teacher.position, 0.3, 1.75, 0.45);
  body.pos = teacher.position;
  const eye = new THREE.Vector3();
  const playerEye = new THREE.Vector3();
  const lastSeen = new THREE.Vector3();
  const moveTarget = new THREE.Vector3();

  // 状态
  let carried = false;
  let placed = false;
  let vaulting = false;
  let escaped = false;
  // 翻找：每处容器各自记进度，翻完就进 opened；钳子藏在 spots[pliersIndex]。
  const opened = new Set();
  let pliersIndex = 0;
  let searchTarget = null;   // 当前正在翻的那处（用于 getState / 进度条文案）
  let search = 0;
  let searchHeat = 0;        // 翻找累积的可疑度（0~100），会被 onNoise 之外单独消费
  let cut = 0;
  let wireOpened = false;
  let holeEscaped = false;
  let mode = 'patrolling';
  let waypoint = 1;
  let wait = 0;
  let timer = 0;
  let lost = 0;
  let closeTime = 0;
  let cooldown = 0;
  let stepClock = 0;
  // 听觉状态
  let notice = 0;            // 0~100 可疑值
  let suspiciousT = 0;       // 回头张望剩余时间
  let hearClock = 0;         // 判定节流
  const noisePoint = new THREE.Vector3();   // 最后一次听到脚步的位置

  function distanceToPlayer() {
    return Math.hypot(player.body.pos.x - teacher.position.x, player.body.pos.z - teacher.position.z);
  }
  function face(position) {
    teacher.rotation.y = Math.atan2(teacher.position.x - position.x, teacher.position.z - position.z);
  }
  function visible() {
    eye.copy(teacher.position).y += 1.55;
    playerEye.copy(player.body.pos);
    playerEye.y += player.crouching ? 0.55 : 1.4;
    return world.hasLineOfSight(eye, playerEye);
  }
  function inPatrolArea() {
    const p = player.body.pos;
    return p.y < 4 && p.x > wallX - 0.5 && p.x < -57 && p.z > 23 && p.z < 53;
  }
  function canDetect() {
    if (cooldown > 0 || escaped || !inPatrolArea() || !visible()) return false;
    const p = player.body.pos;
    const dx = p.x - teacher.position.x, dz = p.z - teacher.position.z;
    const distance = Math.hypot(dx, dz);
    // 视距放大：蹲 4.5 / 扛椅子 18 / 空手 16。原来 3.2/12/10.5 太近，
    // 玩家在西墙外侧来回走他都不抬头。
    const range = player.crouching ? 4.5 : carried ? 18 : 16;
    if (distance > range) return false;
    // 视野锥放宽到 0.02（约 ±89°），基本是"正前方整个半圆"。
    const forward = (-Math.sin(teacher.rotation.y) * dx - Math.cos(teacher.rotation.y) * dz) / (distance || 1);
    return forward > 0.02;
  }
  function alert(silent = false) {
    if (mode === 'alerting' || mode === 'chasing') return;
    mode = 'alerting';
    timer = 1.25;
    closeTime = 0;
    lastSeen.copy(player.body.pos);
    face(lastSeen);
    setTeacherPointing(teacher, true);
    // 全校搜捕时由 game.js 统一喊一句，这里静默（否则三个人抢同一个位置说话）。
    // 台词走中央（他在说话），提示走右上（系统告诉你先躲开）。
    if (!silent) {
      notify('后墙老师：那边那位同学，放下东西！');
      notify('先躲开视线，别急着翻墙。');
    }
  }
  // 听脚步：西墙外是空地，玩家搬着椅子跑过来声音很大。
  // 听到不是直接抓，而是转身张望 —— 张望时看得见才累积 notice，满了才 alert()。
  function hearsFootstep() {
    if (cooldown > 0 || escaped || mode !== 'patrolling') return false;
    const noise = player.noiseRadius || 0;
    if (noise <= 0) return false;
    if (distanceToPlayer() > Math.min(noise, HEAR_RANGE)) return false;
    // 同层才听得见（他在墙内一楼、你在墙外地面，y 差得不多，用 2.2 兜一下）。
    return Math.abs(player.body.pos.y - teacher.position.y) < 2.2;
  }
  // 张望时"看得见"的判定：不要求 inPatrolArea（玩家可能正贴着墙根走，
  // 那也是他听见声音的位置），只要没遮挡 + 在视野锥里。
  function seesNoiseSource() {
    if (!visible()) return false;
    const p = player.body.pos;
    const dx = p.x - teacher.position.x, dz = p.z - teacher.position.z;
    const distance = Math.hypot(dx, dz) || 1;
    const range = player.crouching ? 4.5 : carried ? 18 : 16;
    if (distance > range) return false;
    return (-Math.sin(teacher.rotation.y) * dx - Math.cos(teacher.rotation.y) * dz) / distance > 0.02;
  }
  function startSuspicious() {
    mode = 'suspicious';
    notice = 0;
    suspiciousT = SUSPICIOUS_TIME;
    noisePoint.copy(player.body.pos);
    face(noisePoint);
    setTeacherPointing(teacher, false);
    body.vel.x = body.vel.z = 0;
    notify('后墙老师：什么动静？');
  }
  function moveTo(target, speed, dt) {
    moveTarget.copy(target);
    face(moveTarget);
    const dx = moveTarget.x - teacher.position.x, dz = moveTarget.z - teacher.position.z;
    const distance = Math.hypot(dx, dz);
    body.vel.x = distance > 0.05 ? dx / distance * speed : 0;
    body.vel.z = distance > 0.05 ? dz / distance * speed : 0;
    body.vel.y -= 20 * dt;
    world.moveBody(body, dt);
  }
  function patrol(dt) {
    if (wait > 0) {
      wait -= dt;
      face({ x: teacher.position.x + 5, z: teacher.position.z });
      body.vel.x = body.vel.z = 0;
      if (wait <= 0) waypoint = 1 - waypoint;
      return;
    }
    const target = waypoints[waypoint];
    if (Math.hypot(target.x - teacher.position.x, target.z - teacher.position.z) < 0.3) {
      wait = 1.8;
      return;
    }
    moveTo(target, PATROL_SPEED, dt);
  }
  function updateTeacher(dt) {
    cooldown = Math.max(0, cooldown - dt);
    const beforeX = teacher.position.x, beforeZ = teacher.position.z;
    if (mode === 'patrolling') {
      if (canDetect()) alert();
      else {
        // 看见人优先，看不见才听。判定节流 0.25 秒。
        hearClock -= dt;
        if (hearClock <= 0) {
          hearClock = 0.25;
          if (hearsFootstep()) startSuspicious();
        }
        if (mode === 'patrolling') patrol(dt);
      }
    } else if (mode === 'suspicious') {
      // 回头张望：脸朝声音方向，看得见就涨可疑值，看不见就消。
      face(noisePoint);
      body.vel.x = body.vel.z = 0;
      if (suspiciousT > 0) suspiciousT -= dt;
      if (seesNoiseSource()) notice = Math.min(100, notice + NOTICE_RATE * dt);
      else notice = Math.max(0, notice - 45 * dt);
      if (notice >= 100) { notice = 0; alert(); }
      else if (notice <= 0 && suspiciousT <= 0) { notice = 0; mode = 'patrolling'; wait = 0; }
    } else if (mode === 'alerting') {
      face(player.body.pos);
      timer -= dt;
      if (!visible()) {
        mode = 'searching'; timer = 2.6; setTeacherPointing(teacher, false);
      } else if (timer <= 0) {
        mode = 'chasing'; setTeacherPointing(teacher, false);
      }
    } else if (mode === 'chasing') {
      if (visible() && inPatrolArea()) { lastSeen.copy(player.body.pos); lost = 0; }
      else lost += dt;
      const distance = distanceToPlayer();
      if (distance < 1.05 && visible()) {
        closeTime += dt;
        body.vel.x = body.vel.z = 0;
        if (closeTime >= 0.35) onCaught('后墙巡查老师抓住了你。\n观察他的朝向，等巡逻空档再搬椅子或翻墙。');
      } else {
        closeTime = 0;
        moveTo(player.body.pos, CHASE_SPEED, dt);
      }
      if (lost > 0.65) { mode = 'searching'; timer = 2.6; }
    } else if (mode === 'searching') {
      timer -= dt;
      if (visible() && inPatrolArea()) { mode = 'chasing'; lost = 0; }
      else if (timer <= 0 || player.body.pos.x < wallX) { mode = 'patrolling'; wait = 0; }
      else moveTo(lastSeen, 3.4, dt);
    }
    const moving = Math.hypot(teacher.position.x - beforeX, teacher.position.z - beforeZ) > 0.001;
    setTeacherWalking(teacher, moving, mode === 'chasing' ? CHASE_SPEED : PATROL_SPEED, dt);
    stepClock -= dt;
    if (moving && distanceToPlayer() < 18 && stepClock <= 0) {
      onStep();
      stepClock = mode === 'chasing' ? 0.55 : 0.95;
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
      return inventory.has('pliers') ? '按住 F 剪开铁网（可中断）' : '需要钳子；器材室 11 处容器里随机藏着一把';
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

  const chairPickup = {
    id: 'backwall-chair-pickup', type: 'item', mesh: chair.mesh,
    label: '搬起废椅子',
    isNearby() {
      if (carried || placed) return false;
      const p = player.body.pos;
      return Math.abs(p.y - chair.pos.y) < 1.5 && Math.hypot(p.x - chair.pos.x, p.z - chair.pos.z) < 2.2;
    },
    interact() {
      if (carried || placed || !this.isNearby()) return false;
      if (!inventory.add('chair', '废椅子')) return false;
      carried = true;
      chair.taken = true;
      for (const mesh of chair.meshes) mesh.visible = false;
      notify('搬起椅子了。去食堂西侧的无栏杆围墙，注意巡逻老师。');
      return true;
    },
  };

  const vault = {
    id: 'backwall-vault', type: 'climb', mesh: chair.mesh,
    get label() {
      if (placed) return '踩椅翻墙';
      return carried ? '把椅子放到墙边' : '需要食堂二楼的废椅子';
    },
    isNearby() {
      if (escaped || vaulting) return false;
      const p = player.body.pos;
      return Math.abs(p.y) < 2 && Math.abs(p.z - wallZ) < 2.3 && Math.abs(p.x - campus.lowWallSpot.x) < 2.6;
    },
    interact() {
      if (vaulting || escaped) return false;
      if (carried && !placed) {
        const delta = placedPosition.clone().sub(chair.pos);
        for (const mesh of chair.meshes) { mesh.position.add(delta); mesh.visible = true; }
        chair.pos.copy(placedPosition);
        placed = true; carried = false;
        inventory.remove('chair');
        onNoise();
        notify('椅子放好了。对准围墙按 F 翻越；动作完成前仍可能被抓。');
        return true;
      }
      if (placed && player.body.pos.x > wallX + 0.25) {
        vaulting = player.climbTo(campus.lowWallOut, 1.35, 1.05);
        if (vaulting) { player.yaw = Math.PI / 2; notify('踩上椅子，撑住墙沿……'); }
        return vaulting;
      }
      notify('先去食堂二楼杂物间，搬那把松了一条腿的废椅子。');
      return false;
    },
  };

  function update(dt, holding) {
    if (!escaped) updateTeacher(dt);

    // 器材室翻找：按住 F 累积到该容器自己的 secs 才出结果。
    // 同时只翻一处（手只有一双），走开或松手进度清零。
    const near = holding ? spotInteractables.find(item => item.isNearby()) : null;
    const nearIndex = near ? spotInteractables.indexOf(near) : -1;
    if (nearIndex >= 0) {
      if (searchTarget !== nearIndex) { searchTarget = nearIndex; search = 0; }
      search += dt;
      if (search >= spots[nearIndex].secs) {
        opened.add(nearIndex);
        spots[nearIndex].mesh.visible = false;
        searchHeat = Math.min(100, searchHeat + spots[nearIndex].heat);
        onNoise();
        if (nearIndex === pliersIndex) {
          inventory.add('pliers', '钳子');
          notify(`在${spots[nearIndex].label}里找到钳子！去校园北墙，剪开狗洞的铁网。`);
        } else {
          notify(`${spots[nearIndex].label}里只有灰。钳子不在这一处，可疑度 +${spots[nearIndex].heat}%。`);
        }
        search = 0;
        searchTarget = null;
      }
    } else {
      search = 0;
      searchTarget = null;
    }

    // 狗洞剪网（长按 F 累积）
    const cutting = !wireOpened && holding && inventory.has('pliers') && wire.isNearby();
    if (cutting) {
      cut = Math.min(CUT_SECONDS, cut + dt);
      if (cut >= CUT_SECONDS) {
        wireOpened = true;
        campus.holeWire.mesh.visible = false;
        campus.holeLamp.visible = false;
        world.removeBox(campus.holeWire.collider);
        notify('铁网开了！按住 C，蹲着穿过北墙狗洞。');
      }
    }

    // 钻洞出校
    if (wireOpened && !holeEscaped && player.body.pos.z < holeZ - 0.85 &&
        Math.abs(player.body.pos.x - holeX) < hole.x2 - hole.x1 && Math.abs(player.body.pos.y) < 1.5) {
      if (player.crouching) { holeEscaped = true; onWin('后墙 · 狗洞'); }
      else notify('洞口太矮，按住 C 蹲着过去。');
    }

    // 翻墙出校
    if (vaulting && !player.climbing && player.body.pos.x < wallX - 0.6 && Math.abs(player.body.pos.y) < 2) {
      escaped = true;
      onWin('后墙 · 翻墙');
    }

    const searching = searchTarget !== null && search > 0;
    const spot = searching ? spots[searchTarget] : null;
    const searchProgress = spot ? Math.min(1, search / spot.secs) : 0;
    const progress = searching ? searchProgress :
      cutting ? cut / CUT_SECONDS :
      vaulting && player.climbing ? player.climbing.elapsed / player.climbing.duration :
      placed ? 1 : carried ? 0.5 : 0;

    return {
      carried, placed, vaulting, escaped,
      searched: opened.size > 0, searching: !!searching,
      openedSpots: opened.size, spotCount: spots.length,
      // 屏幕中间下方那条进度条要用的两个字段：
      // searchSpot = 当前正在翻的容器名（没在翻就是空串），
      // searchProgress = 这一处的进度 0~1（按该容器自己的 secs 算）。
      searchSpot: searching ? spot.label : '',
      searchProgress: searching ? searchProgress : 0,
      searchHeat, cutting,
      cut: cut / CUT_SECONDS, wireOpened, holeEscaped,
      warning: mode === 'alerting' || mode === 'chasing',
      teacherMode: mode,
      teacher: { x: teacher.position.x, y: teacher.position.y, z: teacher.position.z, rotationY: teacher.rotation.y },
      progress,
      // 翻找的文案不再写在这里 —— 它现在显示在屏幕中间下方那条进度条上
      // （index.html 的 #search）。这里只留剪铁网 / 翻墙这两种需要留在左上角的。
      label: cutting ? `剪开铁网 ${Math.round(progress * 100)}%` :
             vaulting ? `翻越围墙 ${Math.round(progress * 100)}%` : '',
    };
  }

  // 重开时重新掷一次：钳子每次都藏在不同的容器里。
  function rollPliers() {
    pliersIndex = spots.length ? Math.floor(Math.random() * spots.length) : 0;
  }
  rollPliers();

  function reset() {
    teacher.position.copy(home);
    body.vel.set(0, 0, 0);
    teacher.rotation.y = Math.PI;
    setTeacherPointing(teacher, false);
    mode = 'patrolling'; waypoint = 1; wait = 0; timer = 0; lost = 0; closeTime = 0; cooldown = 5; stepClock = 0;
    notice = 0; suspiciousT = 0; hearClock = 0;
    vaulting = false;
    search = 0;
    searchTarget = null;
    searchHeat = 0;
    opened.clear();
    for (const spot of spots) spot.mesh.visible = true;
    rollPliers();
  }

  const teacherTarget = { id: 'backwall-teacher', type: 'person', label: '后墙巡查老师', mesh: teacher };
  return {
    interactables: [...spotInteractables, wire, chairPickup, vault, teacherTarget],
    update,
    reset,
    // 全校搜捕：直接进警戒，台词由 game.js 统一喊（silent）。
    alarm: () => alert(true),
    getProgress: () => placed ? 1 : carried ? 0.5 : 0,
    getState: () => ({
      carried, placed, mode, wireOpened, teacher: teacher.position.toArray(),
      pliersIndex, opened: [...opened], searchHeat,
    }),
  };
}
