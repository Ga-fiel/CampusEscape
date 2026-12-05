import * as THREE from '../../vendor/three/three.module.js';
import { buildTeacher, setTeacherPointing, setTeacherWalking } from '../actors/npc.js';
import { createNpcNavigation } from '../actors/npc-navigation.js';
import { makeBody } from '../core/physics.js';
import { INK } from '../presentation/render.js';
import { createSearchRhythm, advance as advanceSearch, inDanger } from './search-rhythm.js';

const PATROL_SPEED = 1.35;
// 追击速度对齐玩家跑速 5.6，只慢一点点。
const CHASE_SPEED = 5.2;
// ---- 全校搜捕 ----
// 速度加成必须明显高于玩家跑速 5.6，否则玩家按住 Shift 就永远甩得掉。
const RAID_SPEED = 7.4;
// 搜捕期间的抓捕半径：平时是 CATCH_RANGE（1.4m），搜捕时放宽到 1.6m。
const RAID_CATCH = 1.6;
// 平时的抓捕半径。
// 【用户 m11575】「现在后墙老师碰到人要过几秒才能抓，导致一直贴着玩家但是抓不到，
// 抓人距离改长或者抓人碰到就死都行」——
// 原来平时是 `distance < 1.05 && visible()` 再站 0.35 秒。两个问题叠在一起：
//   ① 追人时 A* 的 reach 就是 1.0（见 chase()），他本来就停在 1.0~1.25 米，
//      刚好卡在 1.05 这条线外面；
//   ② 玩家一直在动，1.05 米内连续站满 0.35 秒几乎凑不齐。
// 结果就是他贴着玩家一路小跑、看起来已经"碰到"了，却怎么都不判死。
// 现在改成 1.4 米 + 碰到即抓（和搜捕用同一套 canTouch 障碍判定，不会隔墙抓）。
const CATCH_RANGE = 1.4;
const CUT_SECONDS = 5;
// 听觉：西墙外这片是开阔地，脚步声传得远。取 13m 上限，
// 玩家跑（11m）能听见、走（6m）要靠近些、蹲着挪（2m）基本听不到。
const HEAR_RANGE = 13;
// 听到之后回头张望多久；张望期间看见人才开始累积 notice。
const SUSPICIOUS_TIME = 1.5;
// 张望时每秒钟涨多少可疑值（100 为满）。12m 外约 5 秒，贴脸约 1 秒。
const NOTICE_RATE = 100 / 5;
// ---- 翻找的可疑度 ----
// 完美搜索（黄区都松了手）只加这一处容器自己的 heat（2~6，见 campus.js 的 spots）。
// 没完全成功（按穿了黄区、东西撞响）额外加 RACKET_HEAT 一点。
// 原来这里是每次响 +12 且进度清零，等于一处失手就要重翻两遍还赔 12，
// 比"翻完三处"还贵 —— 玩家干脆不看黄条一路按到底反而更亏，节奏设计失效。
const RACKET_HEAT = 3;
// 同一处容器最多记 2 次响声代价。之后还响只惊动老师、不再涨可疑度：
// 否则手抖的人一处能刷到 30+，而"多加一点"的本意是提醒，不是惩罚。
const RACKET_MAX_PER_SPOT = 2;
// ---- 追猎（searching）----
// 用户要求（m09947）：searching 不再是"走到最后看见的位置、站 2.6 秒没人就回家"，
// 这个状态本身就代表"你已经被发现了"。他会一直朝你当前的位置追，
// 只有满足下面任一条件才放弃：
//   ① 拉开 SEARCH_GIVE_UP（10 米）并且当前视锥里看不见你；
//   ② 你躲进隔间 / 垃圾桶 / 蹲进花坛（isHidden）；
//   ③ 你已经翻到墙外。
const SEARCH_GIVE_UP = 10;
// 追丢之后走回原位的速度。比巡逻 1.35 快一点、比追击 5.2 慢很多 ——
// 观感上是"他没找到人，悻悻地走回去"，不是又冲过来。
const RETURN_SPEED = 2.1;
// 回原位规划的迭代上限。默认 PLAN_BUDGET 是 4000（为搜捕时的帧率压出来的），
// 但"绕过整栋楼回家"要走 231 格、要扩展上万个格子 —— 4000 次迭代全花在
// 贴着墙的格子上，最后返回"最接近目标"的贴墙点，路径长度 1，人顶着墙原地踏步
// （实测把老师引到食堂内部再躲进垃圾桶，他卡在 (-65.61, 28.50) 65 秒不动）。
// 实测 12000 就够（46ms 首次），24000 更稳（19ms，因为 A* 收敛后提前 break）。
// 只在 returning 状态用，且目标固定、不每帧重算，所以不会影响搜捕帧率。
const RETURN_PLAN_BUDGET = 24000;

export function createBackwallRoute({ scene, campus, player, inventory, notify, onWin, onCaught, onNoise = () => {}, onStep = () => {}, onHeat = () => {}, onRacket = () => {},
  // 玩家是否躲在完全看不见的地方（隔间门关上 / 钻进垃圾桶）。搜捕期间唯一有效的退路。
  isHidden = () => false, random = Math.random }) {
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
  // 搜捕时他要穿过整个校园追人，光靠 moveTo 的直线位移会被墙挡住。
  // 这里挂一套 A* 网格（和主任、食堂阿姨同一套），只在 raidT > 0 时用。
  // doors 传空数组：他在户外区域活动，不需要推门（教学楼的门由主任和老师负责）。
  const nav = createNpcNavigation({ world, actor: teacher, doors: [], students: [], floorY: 0 });
  let raidPath = [], raidRepath = 0;
  // 追丢之后走回原位用的路径（A*）。和 raidPath 分开存：
  // 搜捕随时可能打断回程，两套路径混用会互相清空。
  // 四个状态各一套（巡逻 / 追人 / 回程 / 搜捕），互不清空 ——
  // 搜捕随时可能插进来，回程走一半又可能重新发现玩家。
  const patrolPath = { path: [], repath: 0 };
  const chasePath = { path: [], repath: 0 };
  const returnPath = { path: [], repath: 0 };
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
  // 每处容器响过几次（决定这次响声还收不收可疑度）。
  const racketCount = new Map();
  // 翻找的节奏状态：白条推进 + 中间一段黄色危险区，走到黄区必须松一次手，
  // 一路按过去就会响（onRacket → 老师盘问）。每换一处容器重掷一次。
  let rhythm = createSearchRhythm(random);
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
  // 全校搜捕剩余秒数。> 0 时他不再守着西墙那片地（inPatrolArea），
  // 而是穿过整个校园朝玩家赶，速度用 RAID_SPEED，贴到 RAID_CATCH 直接判死。
  let raidT = 0;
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
    // 躲好了就看不见 —— 包括蹲在花坛里（砖沿 0.62 米，蹲下只露头顶）。
    // 这条不光是搜捕期间的事：搜捕结束后他还挂在 chasing 状态上，
    // 会顺着最后位置走进花坛，贴到 1 米内。实测不判 hidden 的话，
    // 搜捕结束那一帧（t=20.25）玩家就被"后墙巡查老师抓住了"。
    if (isHidden()) return false;
    eye.copy(teacher.position).y += 1.55;
    playerEye.copy(player.body.pos);
    playerEye.y += player.crouching ? 0.55 : 1.4;
    return world.hasLineOfSight(eye, playerEye);
  }
  // 搜捕期间能不能"伸手抓到你"。
  // 用户 (m11234)「全校搜捕老是被后墙老师隔墙抓了，修一下 bug，不要只看距离，
  // 加一个障碍物判定」—— 原来 raid 分支里只有 `distance <= RAID_CATCH`，
  // 只要水平距离进了 1.6 米就当场判死，哪怕中间隔着一堵墙 / 一排砖沿：
  // 他在墙那头、你在墙这头，两个人贴着一堵 0.3 米厚的墙站着，距离 0.8 米，
  // 照样"被抓住了"。搜捕是全校园跑动，这种贴墙相遇几乎每局都会发生。
  //
  // 判据：胸前一条 + 膝下一条，两条都不能被挡。
  //   · 只用一条眼位射线不够 —— 蹲在 0.62 米花坛砖沿后面时，眼位射线正好从
  //     砖沿上方掠过去（1.55 → 0.55），看起来"看得见"，但人根本够不着。
  //   · 加一条膝下的低位射线（0.55 → 0.15）就能把矮墙 / 砖沿 / 垃圾桶壁挡住。
  // 注意这里**不判 isHidden()** —— 躲藏点的判定在上面的分支里已经提前 return 了，
  // 走到这一步说明没躲，只是中间隔着东西。
  function canTouch() {
    const p = player.body.pos;
    if (Math.abs(p.y - teacher.position.y) > 1.6) return false;
    eye.set(teacher.position.x, teacher.position.y + 1.35, teacher.position.z);
    playerEye.set(p.x, p.y + (player.crouching ? 0.55 : 1.30), p.z);
    if (!world.hasLineOfSight(eye, playerEye)) return false;
    eye.y = teacher.position.y + 0.45;
    playerEye.y = p.y + 0.18;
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
  // 全校搜捕专用入口：不再守着西墙那片地，直接进入 chasing 并朝玩家赶。
  // 和 alert() 的区别是"跳过站定瞪人的 1.25 秒" + "不看视线也不看区域"。
  function startRaid(silent = false, raidSeconds = 0) {
    raidT = Math.max(raidT, raidSeconds > 0 ? raidSeconds : 20);
    raidPath = [];
    raidRepath = 0;
    closeTime = 0;
    lost = 0;
    lastSeen.copy(player.body.pos);
    if (mode !== 'chasing') {
      mode = 'chasing';
      setTeacherPointing(teacher, false);
    }
    if (!silent) notify('后墙老师：全校搜捕，墙外也别待了。');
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
    // 已经在张望时只续计时，不再喊一句 —— 否则连续撞响会每帧 notify 一次刷屏。
    const already = mode === 'suspicious';
    mode = 'suspicious';
    notice = 0;
    suspiciousT = SUSPICIOUS_TIME;
    noisePoint.copy(player.body.pos);
    face(noisePoint);
    setTeacherPointing(teacher, false);
    body.vel.x = body.vel.z = 0;
    if (!already) notify('后墙老师：什么动静？');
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
  // ---- 统一的 A* 移动 ----
  // 用户反馈（m10426）："后墙老师寻路逻辑不合理，有点像是取直线，所以就不管撞墙了一直卡墙"。
  // 根因：patrol / chasing / searching 三个状态原来都调 moveTo() ——
  // 那个函数只是"朝目标方向给速度"，完全不看中间有没有墙。
  // 他被引到教学楼或食堂那边之后，目标方向就固定指向墙面，
  // body.vel 有值、位移为 0，看起来就是"卡墙"。真正走 A* 的只有 returning 和搜捕分支。
  // 现在统一走这里：nav.plan 出一串网格点，nav.step 沿路走。
  // 三个状态各用一套 path 变量（见文件头的 patrolPath / chasePath / returnPath），
  // 互不清空 —— 搜捕随时可能插进来。
  function walkPath(state, target, speed, dt, reach, budget) {
    state.repath -= dt;
    // budget 非空 = 回原位这种"目标固定、可能要绕整栋楼"的规划。
    // 这类路径一次要 19ms（231 格），不能每 0.4 秒重算 —— 只在路径走完、
    // 或者目标挪了 0.6 米以上时才重规划。追人必须按节流重算（玩家一直在动）。
    const goalMoved = !state.goal || Math.hypot(state.goal.x - target.x, state.goal.z - target.z) > 0.6;
    const needPlan = budget
      ? (!state.path.length || goalMoved)
      : (state.repath <= 0 || !state.path.length);
    if (needPlan) {
      state.repath = 0.4;
      state.goal = { x: target.x, z: target.z };
      state.path = budget ? nav.plan(target, reach, () => true, budget) : nav.plan(target, reach);
      // 规划不出来（目标在楼上 / 被围死 / 不在导航网格上）才退回直线 ——
      // 至少别站桩，剩下的交给物理把墙挡掉。
      if (!state.path.length) state.path = [{ x: target.x, y: target.y, z: target.z }];
    }
    while (state.path.length && nav.distance(state.path[0]) <= 0.25) state.path.shift();
    // 路径被吃点阈值吃空、但人还没到目标 —— 补一个直线点。
    // 不补的话会死锁：nav.plan(target, reach) 的 reach（0.5）大于吃点阈值（0.25），
    // 规划出的最后一点落在 0.25~0.5 之间被吃掉，path 变空、next 为 undefined、
    // 人原地停住；下一帧重新规划还是同一条路径，于是永久站桩
    // （实测改 A* 后自然巡逻卡在 z=46.58，离 waypoint 47 只差 0.42）。
    if (!state.path.length) {
      const rest = Math.hypot(target.x - teacher.position.x, target.z - teacher.position.z);
      if (rest > 0.25) state.path = [{ x: target.x, y: target.y, z: target.z }];
    }
    const next = state.path[0];
    if (next) nav.step(next, speed, dt);
    else { body.vel.x = 0; body.vel.z = 0; }
  }
  // ---- 追人（chasing / searching）----
  function chase(dt) {
    const target = visible() ? player.body.pos : lastSeen;
    walkPath(chasePath, target, CHASE_SPEED, dt, 1.0);
  }
  function patrol(dt) {
    if (wait > 0) {
      wait -= dt;
      face({ x: teacher.position.x + 5, z: teacher.position.z });
      body.vel.x = body.vel.z = 0;
      if (wait <= 0) { waypoint = 1 - waypoint; patrolPath.path = []; patrolPath.repath = 0; }
      return;
    }
    const target = waypoints[waypoint];
    if (Math.hypot(target.x - teacher.position.x, target.z - teacher.position.z) < 0.3) {
      wait = 1.8;
      return;
    }
    // 巡逻也走 A*：他回到巡逻状态时可能还在教学楼/食堂那一侧，
    // 直线朝 (-68.5, 28.5) 或 (-68.5, 47) 走会顶在墙上原地踏步
    // （实测卡在 (-68.48, 38.10) 十几秒不动，y 正常、朝向正常、附近也没有碰撞体 ——
    //  就是直线被食堂西墙那条走廊卡住）。
    walkPath(patrolPath, target, PATROL_SPEED, dt, 0.5);
  }
  // ---- 追丢之后走回原位 ----
  // 用户要求（m10282）：玩家离开视野后，NPC 要"寻路"回初始位置。
  // 原来 searching 放弃后直接切回 patrolling，而 patrol() 用的是直线 moveTo ——
  // 他可能已经被引到校园中段甚至食堂那边，直线朝 (-68.5, 28.5) 走会顶在教学楼外墙上
  // 原地踏步（那一片本来就没有巡逻点，只有两段 z 方向的直线）。
  // 这里给他一条真正的 A* 回程路径；走回原地才恢复巡逻。
  function returnHome(dt) {
    const target = waypoints[0];
    // 到达阈值必须比 nav.plan 的接近半径（0.5）大一点 —— 否则规划出的最后一点
    // 落在离原位 0.5 米处、被 while 吃掉后 path 变空、人停在 0.54 米处，
    // 而这里判 0.4 永远不成立 → 卡在 returning 状态不动（实测死锁）。
    if (Math.hypot(target.x - teacher.position.x, target.z - teacher.position.z) <= 0.9) {
      mode = 'patrolling';
      waypoint = 1;
      wait = 0.6;
      returnPath.path = [];
      returnPath.repath = 0;
      patrolPath.path = [];
      patrolPath.repath = 0;
      return;
    }
    walkPath(returnPath, target, RETURN_SPEED, dt, 0.5, RETURN_PLAN_BUDGET);
  }
  let observationWindow = 0;
  function updateTeacher(dt) {
    cooldown = Math.max(0, cooldown - dt);
    raidT = Math.max(0, raidT - dt);
    observationWindow = Math.max(0, observationWindow - dt);
    const beforeX = teacher.position.x, beforeZ = teacher.position.z;
    if (raidT > 0) {
      // ---- 全校搜捕：全校园范围追人，不看区域、不看视线、抓到直接判死 ----
      // 用户原话："全校搜捕期间，所有 NPC 都会自动往你这边赶并且获得大量的移动速度加成，
      // 而且找到你了不会触发各自的对话，你是直接死的"。
      if (mode !== 'chasing') { mode = 'chasing'; setTeacherPointing(teacher, false); }
      lastSeen.copy(player.body.pos);
      lost = 0;
      const distance = distanceToPlayer();
      // 躲好了（隔间门关上 / 钻进垃圾桶）= 他找不到人，在附近转圈。
      // 这条必须放在判距离之前，否则他会隔着桶壁抓人。
      // 注意 moveTo 是 (target, speed, dt) 三个参数 —— 传错位数会把 dt 顶成 7.4，
      // 重力项 20*dt 一步就把 body 的 y 甩到几百万。
      if (isHidden()) {
        closeTime = 0;
        // 走 A* 而不是直线 moveTo：玩家可能蹲在花坛里，花坛四面是 0.62 米砖沿，
        // 只有北面留了 1.5 米豁口。直线 moveTo 会被砖沿顶住，人卡在花坛外干瞪眼
        // （实测最近只能到 9.7 米）。走 A* 他会从豁口真的绕进来，走到最后看见
        // 的位置就站住四处看 —— 这就是"躲花坛"的代价：他会进来找你，只是找不到。
        raidRepath -= dt;
        if (raidRepath <= 0 || !raidPath.length) {
          raidRepath = 0.45;
          raidPath = nav.plan(lastSeen, 1.0);
          if (!raidPath.length && distance > 1.2) raidPath = [{ x: lastSeen.x, y: lastSeen.y, z: lastSeen.z }];
        }
        while (raidPath.length && nav.distance(raidPath[0]) <= 0.25) raidPath.shift();
        const hiddenNext = raidPath[0];
        if (hiddenNext) nav.step(hiddenNext, RAID_SPEED, dt);
        else { body.vel.x = 0; body.vel.z = 0; }
        const movedHidden = Math.hypot(teacher.position.x - beforeX, teacher.position.z - beforeZ) > 0.001;
        setTeacherWalking(teacher, movedHidden, RAID_SPEED, dt);
        stepClock -= dt;
        if (movedHidden && distanceToPlayer() < 24 && stepClock <= 0) {
          onStep();
          stepClock = 0.4;
        }
        return;
      }
      if (distance <= RAID_CATCH && canTouch()) {
        body.vel.x = body.vel.z = 0;
        closeTime += dt;
        if (closeTime >= 0.05) {
          closeTime = 0;
          mode = 'patrolling';
          onCaught('全校搜捕中被后墙巡查老师抓住了。');
        }
      } else {
        closeTime = 0;
        // 用 A* 而不是 moveTo：他要从西墙外一路穿过校园（可能翻过台阶、绕过教学楼）。
        raidRepath -= dt;
        const p = player.body.pos;
        if (raidRepath <= 0 || !raidPath.length) {
          raidRepath = 0.45;
          raidPath = nav.plan(p, RAID_CATCH - 0.35);
          if (!raidPath.length && distance > 1) raidPath = [{ x: p.x, y: p.y, z: p.z }];
        }
        while (raidPath.length && nav.distance(raidPath[0]) <= 0.25) raidPath.shift();
        const next = raidPath[0];
        if (next) nav.step(next, RAID_SPEED, dt);
        else moveTo(p, RAID_SPEED, dt);
      }
      const movingRaid = Math.hypot(teacher.position.x - beforeX, teacher.position.z - beforeZ) > 0.001;
      setTeacherWalking(teacher, movingRaid, RAID_SPEED, dt);
      stepClock -= dt;
      if (movingRaid && distanceToPlayer() < 24 && stepClock <= 0) {
        onStep();
        stepClock = 0.4;
      }
      return;
    }
    if (mode === 'patrolling') {
      if (observationWindow > 0) patrol(dt);
      else if (canDetect()) alert();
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
      // 追人阶段：看得见就一直记位置；丢视线 0.65 秒就转 searching（追猎）。
      // 注意 searching 现在不再是"放弃"而是"继续追"，所以这里转过去是加强不是减弱。
      if (visible()) { lastSeen.copy(player.body.pos); lost = 0; }
      else lost += dt;
      const distance = distanceToPlayer();
      // 碰到就抓（不再要求站满 0.35 秒）—— 见文件头 CATCH_RANGE 的注释。
      // canTouch() 保证不会隔墙 / 隔砖沿抓人。
      // 【必须额外判 isHidden】canTouch() 只看"中间有没有东西"，不看"你躲没躲"。
      // 而 visible() 是判 hidden 的。原来用 `distance < 1.05 && visible()` 时，
      // 玩家在 chasing 中途钻进垃圾桶，下一帧就 visible=false、抓不到。
      // 换成 canTouch() 之后这条保护没了 —— 桶壁是 noCollide 的装饰，
      // 两条射线都能穿过去，玩家钻进桶里照样会被抓。
      if (distance <= CATCH_RANGE && !isHidden() && canTouch()) {
        body.vel.x = body.vel.z = 0;
        onCaught('后墙巡查老师抓住了你。\n观察他的朝向，等巡逻空档再搬椅子或翻墙。');
      } else {
        closeTime = 0;
        chase(dt);
      }
      if (lost > 0.65) { mode = 'searching'; timer = 2.6; }
    } else if (mode === 'searching') {
      // ---- 追猎：这个状态就是"你已经暴露了" ----
      // 原来的实现是"走到 lastSeen 站 2.6 秒，到点没抓着就回巡逻"——
      // 玩家只要跑快一点，看着他走到你刚才站的位置，然后两个人一起松口气。
      // 现在改成真正的追逐：一直朝玩家当前位置追，只有三条路能让他放弃
      // （见文件头 SEARCH_GIVE_UP 的注释）。
      if (isHidden()) {
        // 躲进隔间 / 垃圾桶 / 蹲花坛：找不到人，寻路走回原位。
        mode = 'returning';
        wait = 0;
        notice = 0;
      } else if (player.body.pos.x < wallX) {
        // 已经翻到墙外了，追不到 —— 也得走回去，别在原地发呆。
        mode = 'returning';
        wait = 0;
      } else {
        const distance = distanceToPlayer();
        const seen = visible();
        if (seen) { lastSeen.copy(player.body.pos); lost = 0; }
        // 满足"拉开 10 米 + 看不见"才放人。
        if (distance >= SEARCH_GIVE_UP && !seen) {
          mode = 'returning';
          wait = 0;
          notice = 0;
        } else if (distance <= CATCH_RANGE && !isHidden() && canTouch()) {
          // 追上就是抓 —— 和 chasing 用同一套判定（碰到即抓，不站桩）。
          // isHidden 同 chasing：躲进桶 / 隔间 / 蹲花坛就不该被抓住。
          body.vel.x = body.vel.z = 0;
          onCaught('后墙巡查老师抓住了你。\n他看见你之后就一路追到底 —— 得先切断视线再跑。');
        } else {
          closeTime = 0;
          // 看得见就追实时位置；看不见就追最后一次看见的位置（他"往那边去了"）。
          // 走 A* —— 追猎同样会跨校园，直线会卡墙（见 chase() 的注释）。
          chase(dt);
        }
      }
    } else if (mode === 'returning') {
      // 追丢了：用 A* 走回原位（不是直线 —— 他可能已经被引到食堂那边，
      // 直线朝 (-68.5, 28.5) 会顶在墙上原地踏步）。走到才恢复巡逻。
      // 回程途中照常能发现人 —— 否则玩家只要把他引出来一次，
      // 就能大摇大摆跟着他背后翻墙。
      if (canDetect()) alert();
      else returnHome(dt);
    }
    const moving = Math.hypot(teacher.position.x - beforeX, teacher.position.z - beforeZ) > 0.001;
    // searching 也在跑（5.2 m/s），步态和脚步声都要按追人的节奏算，
    // 否则腿在原地慢慢挪、脚步声还是巡逻的 0.95 秒一拍，看着像滑行。
    const hunting = mode === 'chasing' || mode === 'searching';
    const gaitSpeed = mode === 'returning' ? RETURN_SPEED : hunting ? CHASE_SPEED : PATROL_SPEED;
    setTeacherWalking(teacher, moving, gaitSpeed, dt);
    stepClock -= dt;
    if (moving && distanceToPlayer() < 18 && stepClock <= 0) {
      onStep();
      stepClock = hunting ? 0.55 : 0.95;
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
      notify('食堂二楼好像有一把废椅子来着...');
      return false;
    },
  };

  function update(dt, holding) {
    if (!escaped) updateTeacher(dt);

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
        // 这里必须用 startSuspicious 而不是 alert：
        // alert 会把 mode 设成 alerting，而 game.js 的 updateStatus 是拿
        // routeState.warning（= mode 为 alerting/chasing）来记 HEAT_EVENT.backwallAlert（20）。
        // 于是"翻东西撞响了"被当成"老师发现你了"，一次涨 20 而不是 3 ——
        // 用户说的"现在加的太多了"就是这个。撞响只是"他听到动静回头看"，
        // 该走 suspicious（回头张望，不记发现），真被发现才走 alert。
        //
        // 还有一条：器材室在校园东南角（x 96~112 / z 60~70），他守在西墙外，
        // 隔着 150 多米。原来撞响无条件 startSuspicious，玩家在器材室翻个抽屉，
        // 后墙老师也会喊"什么动静？"——用户报的就是这个。只有在他听力范围内
        // 才惊动他；听不见的时候可疑度照加（翻东西留痕迹），但别喊、别转身。
        const heard = distanceToPlayer() <= HEAR_RANGE;
        if (heard) startSuspicious();
        onRacket(spots[nearIndex].label, times < RACKET_MAX_PER_SPOT ? RACKET_HEAT : 0, heard);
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
        campus.holeWire.mesh.visible = false;
        campus.holeLamp.visible = false;
        world.removeBox(campus.holeWire.collider);
        notify('铁网开了！。');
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
      // 黄区信息交给 UI：起点/终点百分比 + 现在是不是正踩在黄区里还没松手。
      searchDanger: rhythm.danger,
      searchReleased: rhythm.released,
      searchInDanger: searching ? inDanger(rhythm, searchProgress) : false,
      cutting,
      cut: cut / CUT_SECONDS, wireOpened, holeEscaped,
      // searching 也算"被发现了"：它现在是真追猎（一直追到你拉开 10 米 + 断视线），
      // 不再是"走两步就回家"。状态行该一直提醒玩家，可疑度记账也该认这一档。
      warning: mode === 'alerting' || mode === 'chasing' || mode === 'searching',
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
    pliersIndex = spots.length ? Math.floor(random() * spots.length) : 0;
  }
  rollPliers();

  // 搜捕结束后 3 秒被 game.js 调用：直接拎回原位。
  // 他在西墙外守墙，玩家躲进教学楼里时 A* 进不了楼，
  // 会贴着墙根一直走 —— 瞬移回原位比在墙外徘徊好看。
  function goHome() {
    teacher.position.copy(home);
    body.vel.set(0, 0, 0);
    body.pos.set(home.x, home.y, home.z);
    body.onGround = true;
    teacher.rotation.y = Math.PI;
    setTeacherPointing(teacher, false);
    mode = 'patrolling'; waypoint = 1; wait = 0; timer = 0; lost = 0; closeTime = 0;
    raidT = 0; raidPath = []; raidRepath = 0;
    patrolPath.path = []; patrolPath.repath = 0;
    chasePath.path = []; chasePath.repath = 0;
    returnPath.path = []; returnPath.repath = 0;
    notice = 0; suspiciousT = 0; hearClock = 0;
    lastSeen.copy(home);
  }

  function reset() {
    teacher.position.copy(home);
    body.vel.set(0, 0, 0);
    teacher.rotation.y = Math.PI;
    setTeacherPointing(teacher, false);
    mode = 'patrolling'; waypoint = 1; wait = 0; timer = 0; lost = 0; closeTime = 0; cooldown = 5; stepClock = 0;
    notice = 0; suspiciousT = 0; hearClock = 0;
    raidT = 0; raidPath = []; raidRepath = 0;
    patrolPath.path = []; patrolPath.repath = 0;
    chasePath.path = []; chasePath.repath = 0;
    returnPath.path = []; returnPath.repath = 0;
    vaulting = false;
    search = 0;
    searchTarget = null;
    rhythm = createSearchRhythm(random);
    opened.clear();
    for (const spot of spots) spot.mesh.visible = true;
    rollPliers();
  }

  const teacherTarget = { id: 'backwall-teacher', type: 'person', label: '后墙巡查老师', mesh: teacher };
  return {
    interactables: [...spotInteractables, wire, chairPickup, vault, teacherTarget],
    update,
    reset,
    goHome,
    // 全校搜捕：直接进警戒，台词由 game.js 统一喊（silent）。
    alarm: () => alert(true),
    // 搜捕专用：不再守着西墙，跨校园 A* 追人 + 抓到即死。
    raid: (silent = true, raidSeconds = 0) => startRaid(silent, raidSeconds),
    // 玩家按 G 把椅子扔了（game.js 的 dropHeldItem 调）。
    // 必须同步这个模块的 carried，否则它会一直以为玩家还扛着椅子：
    // 走到墙边按 F 会弹"椅子放好了"，可玩家手上根本没有。
    //
    // dropPos 是落点（玩家身前 0.8 米、y 取脚下地面高度）。**必须真的搬 mesh**：
    // 第一版只把 carried 置 false，结果椅子 mesh 还停在食堂二楼原位、
    // visible 仍是 false —— 玩家看到的是"扔下去之后椅子回了原位还隐身了"
    // （用户报的就是这个）。pos 也要跟着走，否则回原位捡不到、扔的地方也捡不到。
    dropChair(dropPos) {
      if (!carried) return false;
      carried = false;
      if (dropPos) {
        const delta = dropPos.clone().sub(chair.pos);
        for (const mesh of chair.meshes) { mesh.position.add(delta); mesh.visible = true; }
        chair.pos.copy(dropPos);
      } else {
        for (const mesh of chair.meshes) mesh.visible = true;
      }
      chair.taken = false;
      return true;
    },
    openObservationWindow() {
      if (mode !== 'patrolling' || raidT > 0) return false;
      observationWindow = 5;
      return true;
    },
    getProgress: () => placed ? 1 : carried ? 0.5 : 0,
    getState: () => ({
      carried, placed, mode, wireOpened, teacher: teacher.position.toArray(),
      pliersIndex, opened: [...opened], raidT,
    }),
  };
}
