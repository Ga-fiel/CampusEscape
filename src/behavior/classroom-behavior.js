import * as THREE from '../../vendor/three/three.module.js';
import { createNpcNavigation, LAYER_TOL } from '../actors/npc-navigation.js';
import { setTeacherPointing, setTeacherWalking, setTeacherLookAt } from '../actors/npc.js';

const ROUND_SPEED = 2, CHASE_SPEED = 5.2;
const ALERT_TIME = 1.25, SEARCH_TIME = 2.4;
// ---- 追猎（searching）----
// 用户要求（m09947）：searching 不再是"走到最后看见的位置、站一会儿没人就回讲台"，
// 这个状态本身就代表"你已经被发现了"，他会一直朝你当前位置追。
// 只有满足下面任一条件才放弃：
//   ① 拉开 SEARCH_GIVE_UP（10 米）并且当前视锥看不见你；
//   ② 你躲进隔间 / 垃圾桶 / 蹲进花坛（isHidden）；
//   ③ 你坐回自己座位。
const SEARCH_GIVE_UP = 10;
// ---- 全校搜捕 ----
// 搜捕期间老师不再"攒注意值 → 警告 → 追"，而是直接朝玩家赶，速度大幅加成。
// RAID_SPEED 必须明显高于玩家奔跑的 5.6 m/s：追不上的话搜捕就是个摆设，
// 玩家只要一直按住 Shift 就永远安全。
const RAID_SPEED = 7.4;
// 搜捕期间的抓捕半径比平时的 catchRange（1.3）再放宽一点：
// 这个阶段本来就是"被找到就死"，不该再让玩家贴着 1.35m 擦边跑掉。
const RAID_CATCH = 1.5;
// ---- 抓捕判定（两个都能从 game.js 传参覆盖，方便后续多方向微调）----
// CATCH_RANGE：中心到中心的水平距离，进到这个圈里就算被够到。
//   原来是 1.2 且配 0.45 秒的计时，实测两个毛病：
//   ① 追击时 move() 的到达阈值是 0.55，但 A* 的 0.3m 网格常常只能把老师带到
//      离玩家 0.9~1.1m 的地方（玩家贴着护栏、桌角站着时尤其明显），1.2 的判定
//      偶尔刚好差一点点 —— 观感就是"离得挺近了他还在那儿追"。
//   ② 0.45 秒的计时意味着玩家站定不动、老师已经贴上来了，还要再等半秒多才被拎走。
//   现在放宽到 1.3m、延迟归零：只要进了这个圈，当场抓回座位。
const CATCH_RANGE = 1.3;
const CATCH_DELAY = 0;
// 听觉：老师背对黑板写字时，玩家在教室里走动会被听见，回头看一眼。
// 半径取 5.5 —— 教室本身才 14×10，走（6m）和跑（11m）都能覆盖到，
// 蹲着挪（2m）只有贴到讲台边才会被听见，正好对应"蹲着走更安全"。
const HEAR_RANGE = 5.5;
// 回头张望的时长，比正常巡视（1 秒）久一点，玩家能明显感觉到"他听到了"。
const HEAR_LOOK_TIME = 1.6;
// 两次听声回头的冷却，避免玩家一路小跑时老师每秒都在甩头。
const HEAR_COOLDOWN = 2.5;
// 自己桌子周围这一圈算"起身范围"：站起来、侧身、弯腰捡东西都不算离座。
// 半径 1.35 是按实际桌距取的 —— 玩家座位在 (-6.98, -8.4)，同一列前排椅子在
// z=-6.15（相距 2.25m）、左右邻座在 x=-9.98 / -4.5（相距 3.0 / 2.48m），
// 1.35 既够玩家绕着自己桌子转半圈，又不会把邻桌圈进来。
const SEAT_SAFE_R = 1.35;
// 台词只留"人在说话"的部分。"快回座位，或找遮挡避开老师的视线"是系统在教你
// 怎么办，不能混进台词里 —— 它走 onCue 的第二句，落到右上角的指示区。
const CHASE_CUE = '站住！再不回座位，我就过去了！';
const CHASE_HINT = '快回座位，或找遮挡避开老师的视线。';
// ---- 注意值（0~100）：老师升级成追杀的**唯一**通道 ----
// 涨：暴露在视野里（越近涨得越快）、听到脚步声（一次加一点）。
// 掉：既看不见也听不见时慢慢回落。
// 满 100 → alertPlayer()（追杀），同时通过 onAlarm 让 game.js 涨总体可疑度。
// 视野速率沿用听声回头那套公式（100 / max(0.5, dist * 0.5)）：
//   1 米约 0.5 秒满、6 米约 3 秒满、12 米约 6 秒满 —— 贴脸站着几乎瞬间满。
const NOTICE_DECAY = 22;       // 看不见也听不见时每秒掉多少
const NOTICE_HEAR_HIT = 18;    // 听到一次脚步声，注意值直接加这么多
const NOTICE_WARN_AT = 55;     // 涨到这里老师先喊一句，给玩家留反应时间
const NOTICE_WARN_HIT = 34;    // 被当面警告（离座）时直接加这么多
const NOTICE_LOCK_TIME = 6;    // 追杀结束 / 被抓回座位后的注意值冷却（秒）
// 整体倍率。用户要"加的很快"：站在他视野里几乎一两秒就被盯上，
// 所以底速再乘这个数 —— 1 米瞬间满、6 米约 1 秒、12 米约 2 秒。
const NOTICE_GAIN = 2.2;

export function createClassroomBehavior({ world, level, player, teacher, showDialogue, endGame, onCue, onAlarm, onNotice, onEscort, onCaught, random = Math.random,
  // 玩家是否躲在完全看不见的地方（厕所隔间门关上 / 钻进垃圾桶里）。
  // 搜捕期间这是唯一有效的退路 —— 用户明确要求"厕所能躲"。
  isHidden = () => false,
  // 抓捕判定的两个旋钮，不传就用上面的模块默认值。
  // catchRange：中心到中心的水平距离（米），进圈即算够到。
  // catchDelay：进圈后要连续待够多少秒才算抓到，0 = 当场抓。
  catchRange = CATCH_RANGE,
  catchDelay = CATCH_DELAY,
} = {}) {
  const room = level.classroom;
  const floorY = room.floor * level.fh;
  const students = level.students.filter(student => student.userData.classroom ||
    (student.position.x > room.x1 && student.position.x < room.x2 && student.position.z > room.z1 && student.position.z < room.z2 && Math.abs(student.position.y - floorY) < 0.5));
  const initial = students.map(student => student.userData.pose === 'sleep');
  const home = teacher.position.clone();
  const homeRotation = teacher.rotation.y;
  const doors = level.interactables.filter(item => item.type === 'door');
  const { body, plan, face, distance, step, clearCache } = createNpcNavigation({ world, actor: teacher, doors, students, floorY });
  let mode, warnings, timer, sleepClock, target, path, repath, dialogueOpen, ended, wakeQueue;
  let supervision, noise, patrol, wasCrouching;
  let lastSeen, closeTime, dialogueVersion = 0;
  // 听觉状态：hearClock 是判定节流，hearCooldown 是两次回头的间隔，
  // heardPoint 是最后一次听到脚步的位置（回头就朝那儿看）。
  let hearClock = 0, hearCooldown = 0;
  // 这一次 inspecting 是不是"听声回头"引起的。用显式标记而不是靠 hearCooldown 判，
  // 因为正常巡视（nextInspection）也可能在冷却期里发生，混在一起会走错收尾分支。
  let heardLook = false;
  // 听声回头期间的可疑值 0~100：转身看见人先涨这个，满了才走警告。
  let notice = 0;
  // 追击中"连续看不见"的计时（0.6 秒才算真跟丢），以及追丢喊话的节流。
  let lostTime = 0, searchCueCd = 0;
  // 注意值涨到 NOTICE_WARN_AT 时喊过话没有（喊一次就够，别每帧重复）。
  let noticeWarned = false;
  // 注意值冷却：刚被抓回座位 / 刚放你一马之后，这段时间内不攒注意值。
  // 不加这个的话，被拎回座位后你还站着，1 秒内又满 100、又被追 —— 和主任那边
  // "上一秒抓完下一秒又扑上来"是同一个毛病。
  let noticeLock = 0;
  // 全校搜捕剩余秒数。> 0 时他无视"玩家回座位 / 进教室就放弃"这条退路，
  // 一直朝玩家赶，并且用 RAID_SPEED 而不是 CHASE_SPEED。
  // 抓到玩家时走 onCaught（由 game.js 传入，直接判死），不再 escortBack。
  let raidT = 0;
  const heardPoint = new THREE.Vector3();
  const eye = new THREE.Vector3(), playerEye = new THREE.Vector3();
  // 视线射线要忽略门扇本身（门开着时它就立在走廊里，会把"看得见"挡成"看不见"）。
  const thruDoor = (b) => b.data && b.data.door;

  function setSleeping(student, sleeping) {
    if (student.userData.setSleeping) student.userData.setSleeping(sleeping);
    else student.userData.pose = sleeping ? 'sleep' : 'read';
  }

  function seatDistance(p) { return Math.hypot(p.x - level.seat.x, p.z - level.seat.z); }
  function playerInRoom() {
    const p = player.body.pos;
    return p.x > room.x1 && p.x < room.x2 && p.z > room.z1 && p.z < room.z2 && Math.abs(p.y - floorY) < 1.2;
  }
  // 玩家站在门外走廊时，返回"他正对着的那扇开着的门"；不在门外、或该层没有开着的门
  // 就返回 null。范围只认门口 6 米内 —— 走廊再远就跟"教室里的老师"没关系了。
  function outsideDoorAt() {
    const p = player.body.pos;
    if (Math.abs(p.y - floorY) > 1.2) return null;
    if (p.x > room.x1 && p.x < room.x2 && p.z > room.z1 && p.z < room.z2) return null;
    if (p.z < room.z2 || p.z > 3.4) return null;
    for (const d of doors) {
      if (!d.isOpen || d.floorY !== floorY) continue;
      // 6m → 20m：老师现在会追到走廊上，但原来只认门口 6 米，
      // 玩家往东跑出 6 米就整个"隐形"，老师追到那儿就只会原地转圈喊
      // "刚才人还在这儿"。放宽到 20 米（整条走廊），具体看不看得见仍由
      // visible() 的两段射线判 —— 偏出门洞方向的射线自己会撞墙。
      if (Math.hypot(p.x - d.x, p.z - d.z) <= 20.0) return d;
    }
    return null;
  }
  // 「算不算在老师能看见的范围里」。
  // 原来这里只有 playerInRoom()（严格的教室矩形 z < 0），玩家一退到门口
  // z > 0 就整个隐形了 —— 门开着也看不见，观感是"老师眼瞎"。
  // 现在放宽到"教室 + 门口 4 米内的走廊（且那扇门是开着的）"，
  // 具体能不能看见交给 visible() 里的两段射线判。
  function playerVisibleAsInside() {
    if (playerInRoom()) return true;
    // 【老师已经追出教室】他自己就站在走廊上，这时候"必须正对某扇开着的门、
    // 且离门 20 米内"这套教室语义的门槛就不适用了 —— 他会沿着走廊一直追下去。
    // 原来这层门槛一直在生效，玩家往东跑出 20 米（走廊 x 才 54 米长）就整个隐形，
    // 老师追到那儿只会原地转圈喊"刚才人还在这儿"，就是用户报的
    // "追出教室一小段就看不到玩家在哪"。
    // 现在他人在走廊时只保留"同一层 + 在走廊带里"，看不看得见交给 visible() 的射线。
    if (!teacherInRoom()) {
      const p = player.body.pos;
      return Math.abs(p.y - floorY) <= 1.2 && p.z >= -1.0 && p.z <= 3.9;
    }
    return outsideDoorAt() !== null;
  }
  // 老师此刻是不是还在教室里面（用教室矩形判，和 playerInRoom 同一套边界）。
  // 追出教室之后他用的是"走廊视线"，两套判据的切换就靠这个函数。
  function teacherInRoom() {
    const t = teacher.position;
    return t.x > room.x1 && t.x < room.x2 && t.z > room.z1 && t.z < room.z2;
  }
  function changeMode(next) {
    mode = next;
    path = [];
    repath = 0;
    closeTime = 0;
  }
  function showWarning(text, onSelect) {
    const version = ++dialogueVersion;
    const acknowledge = () => {
      if (!dialogueOpen || ended || dialogueVersion !== version) return;
      dialogueOpen = false;
      onSelect();
    };
    // 弹不出来（已经有一个对话框，比如主任正弹着盘问）就当场认了，
    // 直接跑收尾。原来无条件把 dialogueOpen 置 true，弹不出来时会永远停在 true，
    // update() 第一行就 return —— 老师会永远站着不动、也没有任何对话框。
    const shown = showDialogue
      ? showDialogue({ speaker: '老师', text, options: [{ text: '我知道了', onSelect: acknowledge }] })
      : false;
    if (shown) dialogueOpen = true;
    else { dialogueOpen = false; onSelect(); }
  }
  function alertPlayer() {
    supervision = null;
    target = null;
    lastSeen = player.body.pos.clone();
    face(lastSeen);
    setTeacherPointing(teacher, true);
    changeMode('alerting');
    timer = ALERT_TIME;
    // 注意值满了 = 事情闹大了：把注意值清零（不然下帧又满、又触发一次），
    // 并通知外面涨一次总体可疑度。这是"注意值 → 可疑度"唯一的通道。
    notice = 0;
    noticeWarned = false;
    noticeLock = NOTICE_LOCK_TIME;
    onAlarm?.();
    // 两句分开发：台词走中央（老师说的），提示走右上（系统提示你怎么躲）。
    if (onCue) {
      onCue(`老师：${CHASE_CUE}`);
      onCue(CHASE_HINT);
    } else showWarning(CHASE_CUE, () => {});
  }
  // 全校搜捕：外面（game.js 的 startRaid）命令他进入搜捕状态。
  // silent 由外面统一喊话时传 true，避免几个 NPC 抢同一个位置说话。
  // raidSeconds 是搜捕剩余时长，跟主任那边保持同一个签名。
  function startRaid(silent = false, raidSeconds = 0) {
    raidT = Math.max(raidT, raidSeconds > 0 ? raidSeconds : 20);
    // 搜捕期间没有"攒注意值"这一层：直接进 chasing，朝玩家赶。
    supervision = null;
    target = null;
    // lastSeen 平时只有 alertPlayer 才会初始化成 Vector3；
    // 搜捕是"凭空开始"的（heat 涨满广播），这时它还是 undefined，直接 copy 会崩。
    lastSeen = player.body.pos.clone();
    setTeacherPointing(teacher, false);
    changeMode('chasing');
    timer = 0;
    lostTime = 0;
    if (!silent) onCue?.('老师：小伙子挺能跑啊');
  }
  // ---- 注意值 ----
  // 视野内涨：越近越快，沿用听声回头那套 100 / max(0.5, dist * 0.5)。
  // 听到脚步：一次直接加 NOTICE_HEAR_HIT（不用等张望）。
  // 看不见也听不见：每秒掉 NOTICE_DECAY。
  function addNotice(amount) {
    if (amount <= 0) return;
    // 冷却期内不攒：刚被拎回座位、或刚放你一马，给玩家几秒喘息。
    if (noticeLock > 0) return;
    notice = Math.min(100, notice + amount);
    onNotice?.(notice);
    // 涨到 60 先喊一句，给玩家蹲下 / 回座位的反应时间；喊过就不再重复。
    if (!noticeWarned && notice >= NOTICE_WARN_AT) {
      noticeWarned = true;
      onCue?.('老师：那边那个，站住！');
    }
  }
  function noticeRate(p) {
    return (100 / Math.max(0.5, distance(p) * 0.5)) * NOTICE_GAIN;
  }
  // 抓到之后不判输，直接把学生拎回座位 —— 用户要的"追上了直接把学生拉回座位"。
  // 原来的 finish('猖狂！') 会走 endGame → 整局结束，太狠了：教室里被老师逮到一次
  // 就重开，玩家连试第二次的机会都没有。
  function escortBack() {
    supervision = null;
    target = null;
    lastSeen = null;
    closeTime = 0;
    lostTime = 0;
    notice = 0;
    noticeWarned = false;
    noticeLock = NOTICE_LOCK_TIME;
    setTeacherPointing(teacher, false);
    changeMode('returning');
    timer = 0;
    onEscort?.();
  }
  function disengage() {
    lastSeen = null;
    setTeacherPointing(teacher, false);
    changeMode('returning');
    timer = 0;
  }
  function search() {
    setTeacherPointing(teacher, false);
    // 追丢之后会反复进出 searching。原来每次进来都喊一句"刚才人还在这儿"，
    // 玩家看到的就是老师在走廊里站着不停重复这句话 —— 加 6 秒节流，只喊一次。
    // 注意 searching 现在不是"放弃倒计时"（timer 不再决定什么时候回家），
    // 这里只留一个兜底值，真正决定放弃的是 SEARCH_GIVE_UP 与 isHidden。
    if (searchCueCd <= 0) { searchCueCd = 6; onCue?.('老师：刚才人还在这儿……'); }
    changeMode('searching');
    timer = SEARCH_TIME;
  }
  function move(destination, reach, speed, dt) {
    repath -= dt;
    if (repath <= 0) {
      path = plan(destination, reach);
      repath = mode === 'chasing' ? 0.55 : 1;
    }
    // 到达阈值 0.04 → 0.2（理由同 director-behavior.js）：追击 5.2 m/s 时
    // 每个 0.05s 小步走 0.26m，阈值太小会一步冲过路径点，在原地来回摆。
    // planned 记下"这次规划到底给没给路径"：空路径 = 目标根本走不到，
    // 那种情况要原样返回 false 让调用方放弃（巡到 unreachable 的点就换下一个）。
    const planned = path.length;
    while (path.length && distance(path[0]) <= 0.2) path.shift();
    // 【兜底】路径点吃完了但人还没到目标，就直接朝目标走最后这一段。
    // 和 director-behavior.js 是同一个死缝：A* 的 reach（0.12~1.2）比吃点的 0.2 还小，
    // 路径常常只剩一个"已经够近"的点，被这里吃掉之后 path 就空了，
    // step(undefined) 原地不动，而外面又判"还没回到 home"→ 永久站桩。
    //
    // 【但目标在够不着的高度时不能兜底】和 director-behavior.js 同一个坑：
    // 玩家跳上花坛砖沿（y=0.60）或课桌（y≈0.78）时，A* 的 stepHeight 只有 0.23，
    // 规划永远到不了那一格，兜底塞进去之后他对着障碍一帧前进一帧后退，就是"原地鬼畜"。
    // 【不能用 body.stepHeight】玩家会跳（峰值 1.11m）。用 0.23 判"够不着"的话，
    // 玩家一起跳老师就站住不动、只转头盯着，落地才继续走 —— 和主任那边同一个 bug。
    const reachable = Math.abs(destination.y - body.pos.y) <= LAYER_TOL;
    if (!path.length && planned > 0 && distance(destination) > 0.02 && reachable) path = [destination];
    // 目标够不着：站住盯着他。盘问判定用的是水平距离，隔着砖沿照样能问话。
    if (!path.length) {
      body.vel.x = 0;
      body.vel.z = 0;
      face(destination);
      return false;
    }
    const next = path[0];
    if (step(next, speed, dt)) repath = 0;
    return !!next;
  }
  function nextInspection() {
    changeMode('teaching');
    timer = 5 + random() * 5;
    target = null;
    wakeQueue = [];
    supervision = noise = patrol = lastSeen = null;
    heardLook = false;
    teacher.rotation.y = homeRotation;
  }
  function inspect(position) {
    changeMode('inspecting');
    timer = 1;
    face(position || { x: (room.x1 + room.x2) / 2, z: (room.z1 + room.z2) / 2 });
  }
  function startRounds(position) {
    patrol = position;
    target = null;
    wakeQueue = students.filter(student => student.userData.pose === 'sleep');
    changeMode(patrol ? 'patrolling' : 'waking');
  }
  function finish(reason) {
    ended = reason;
    changeMode('ended');
    setTeacherPointing(teacher, false);
    endGame(reason);
  }
  function trackPlayer() {
    const p = player.body.pos;
    const pos = teacher.position;
    if (player.sitting || !playerVisibleAsInside()) return false;
    if (Math.abs(p.y - floorY) >= 1.35 || Math.abs(p.y - pos.y) >= 1.35) return false;
    // 追击视野：蹲着 3.5 → 6.5，站着 12 → 18。
    // 原来蹲着超过 3.5m 就直接判"看不见"，而 A* 绕桌椅常常要兜一大圈，
    // 玩家往后退几步就"失去索敌"—— 用户反馈的"追得不远就丢"就是这个。
    if (distance(p) > (player.crouching ? 6.5 : 18)) return false;
    // 用 visible()（带门洞两段射线、忽略门扇）而不是裸 hasLineOfSight：
    // 追到走廊上以后视线必须穿过门洞，裸射线会被开着的门扇挡住。
    return visible(player.crouching ? 0.55 : 1.4);
  }
  function visible(playerHeight) {
    const p = player.body.pos;
    eye.set(teacher.position.x, teacher.position.y + 1.55, teacher.position.z);
    playerEye.set(p.x, p.y + playerHeight, p.z);
    // 【先试直线】老师和玩家之间真的没有墙时，一条直线就够 —— 而且这是
    // 唯一正确的判据：老师一旦离开讲台、走到门口或者追出走廊，他跟玩家之间
    // 就什么遮挡都没有了，还按"老师眼 → 门洞中心 → 玩家"这条折线算，
    // 第一段会变成往回看门框，明明是条通路却判成"看不见"。
    // 实测：老师站在教室门内侧 z=-0.6、玩家站在门外走廊 2.3 米处，
    // 折线判据段1 = false → 老师就停在门口反复 searching，再也追不出来。
    if (world.hasLineOfSight(eye, playerEye, thruDoor)) return true;
    // 【再试折线】老师还在教室深处、玩家在走廊上：教室南墙挡着，只能
    // "从门洞里看出去"。门开着时门扇立在走廊里会挡住第一段，所以两段都
    // 忽略门扇（thruDoor）。门关着时 outsideDoorAt() 直接返回 null，
    // 下面这条路径根本不会走 —— 关着门就是看不见，这是对的。
    const door = outsideDoorAt();
    if (!door) return false;
    const mid = new THREE.Vector3(door.x, door.floorY + 1.4, door.z + 0.02);
    if (!world.hasLineOfSight(eye, mid, thruDoor)) return false;
    return world.hasLineOfSight(mid, playerEye, thruDoor);
  }
  function canSeePlayer() {
    // 站在开着的门洞里也算看得见（门洞是通的，没理由隐形）。
    if (player.sitting || !playerVisibleAsInside()) return false;
    const p = player.body.pos;
    const d = distance(p);
    // 【蹲着不再等于隐形】原来这里第一行就是 `player.crouching → return false`，
    // 等于蹲下以后在老师眼皮子底下他也完全看不见 —— 用户反馈"太离谱了"。
    //
    // 但光删掉那一行不够：蹲下时眼睛只有 0.55m 高，比课桌桌面（0.79m）还低，
    // 视线射线必然被第一排课桌挡死，实测整个教室只有 (-3.5,-2) 一个点能看见。
    // 所以分两段处理：
    //   · 4 米以内 = "就在他眼皮子底下"，不再跑射线，只要在视野锥里就算看见
    //     （真实场景里人蹲在你脚边，你低头就看见了，中间也不可能有桌子）；
    //   · 4 米以外 = 蹲着露不出课桌，看不见 —— 这才是蹲下的意义。
    const cone = (() => {
      const dx = p.x - teacher.position.x, dz = p.z - teacher.position.z;
      const length = Math.hypot(dx, dz) || 1;
      return (-Math.sin(teacher.rotation.y) * dx - Math.cos(teacher.rotation.y) * dz) / length;
    })();
    if (player.crouching) {
      if (d > 4) return false;
      // 近身：只需要视野锥（贴到背后仍然看不见，符合直觉）。
      if (d < 2.2) return cone > -0.2;
      return cone > 0.15 && visible(0.55);
    }
    if (!visible(1.4)) return false;
    return cone > 0.15;
  }
  // 听脚步：老师背对黑板写字时本来"看不见"，但玩家在教室里走动是有声音的。
  // 听到之后不是直接抓人，而是回头看一眼（复用 inspecting）—— 回头这一秒半里
  // 如果正好看见你（canSeePlayer 成立），才走警告流程。
  // 蹲着挪（noiseRadius = 2）只有贴到讲台边才会被听见，这是蹲着走更安全的原因。
  function hearsFootstep() {
    // 门洞是通的，站在门洞里跑动的声音一样在教室里 —— 和看得见用同一套范围。
    if (hearCooldown > 0 || !playerVisibleAsInside() || player.sitting) return false;
    const noise = player.noiseRadius || 0;
    if (noise <= 0) return false;
    return distance(player.body.pos) <= Math.min(noise, HEAR_RANGE);
  }
  function warnPlayer() {
    warnings++;
    // 被当面警告一次，注意值直接加一大截（不是清零）：三级警告走完 = 三次警告
    // 已经攒够 90，剩下那点随便再暴露一下就到 100 了。原来警告完 notice 归零，
    // 玩家被警告三次仍然"没事人"一样，注意值形同虚设。
    addNotice(NOTICE_WARN_HIT);
    if (warnings >= 3) { alertPlayer(); return; }
    face(player.body.pos);
    setTeacherPointing(teacher, true);
    changeMode('warning');
    showWarning(warnings === 1 ? '干什么的？擅自离开座位！马上回去！' : '别在教室里乱走，回座位！', () => {
      setTeacherPointing(teacher, false);
      const p = player.body.pos.clone();
      supervision = { seatDistance: seatDistance(p), startZ: p.z, anchor: p, still: 0 };
      startRounds(p.clone());
      noise = null;
    });
  }
  // 玩家此刻是否已经进到"伸手够得着"的圈里。
  // 水平距离 <= catchRange，且高度差 < 0.65m（防止楼上楼下隔一层被误抓）。
  // 单独抽出来是因为 alerting 和 chasing 两个状态都要判它 —— 见下面的用法。
  function withinCatch() {
    // 躲好了（隔间门关上 / 钻进垃圾桶）就够不到人。
    // 不加这条会出一个很难看的 bug：搜捕结束的那一帧 raidT 归 0，抓捕半径从
    // RAID_CATCH 退回平时的 catchRange，而老师还贴在隔间外面，于是"门关着、
    // 他根本看不见"的玩家被判抓到、直接拎回座位（实测 t=19.95 从
    // 16.23,8.05,-12.2 瞬移到座位 -6.98,8.05,-8.4）。
    if (isHidden()) return false;
    const p = player.body.pos;
    const range = raidT > 0 ? Math.max(catchRange, RAID_CATCH) : catchRange;
    if (!(Math.abs(p.y - teacher.position.y) < 0.65 && distance(p) <= range)) return false;
    // 用户 (m11234)：不能只看距离 —— 隔着一堵墙贴脸站着也算"抓住"。
    // 两条射线（胸位 + 膝下），任一被挡就不算抓到。膝下那条专治
    // "蹲在 0.62 米砖沿 / 桌子后面，眼位射线从上方掠过"的假阳性。
    eye.set(teacher.position.x, teacher.position.y + 1.35, teacher.position.z);
    playerEye.set(p.x, p.y + (player.crouching ? 0.55 : 1.30), p.z);
    if (!world.hasLineOfSight(eye, playerEye)) return false;
    eye.y = teacher.position.y + 0.45;
    playerEye.y = p.y + 0.18;
    return world.hasLineOfSight(eye, playerEye);
  }
  // 进圈后按 catchDelay 计时，够时长就拎回座位。返回 true 表示"这一帧已经抓到了"，
  // 调用方应当立刻结束本帧（escortBack 已经把 mode 切成 returning）。
  function tryCatch(dt) {
    if (!withinCatch()) { closeTime = 0; return false; }
    closeTime += dt;
    if (closeTime >= catchDelay - 1e-8) {
      // 搜捕期间抓到 = 直接死，不再拎回座位。
      // 用户原话："找到你了不会触发各自的对话，你是直接死的"。
      if (raidT > 0 && onCaught) {
        changeMode('returning');
        timer = 0;
        onCaught('全校搜捕中被老师找到了。');
        return true;
      }
      escortBack();
      return true;
    }
    return false;
  }
  function updateEncounter(dt) {
    const p = player.body.pos;
    // 搜捕期间不认"玩家已回座位"这条退路 —— 用户要的是"所有 NPC 自动往你这边赶"。
    // 平时（raidT === 0）保持原样：坐回座位就等于躲过去了。
    if (raidT <= 0 && player.sitting) { disengage(); return; }
    const seen = trackPlayer();
    if (seen) lastSeen.copy(p);
    // ---- 全校搜捕：所有老师无条件朝玩家赶，不看视线、不攒注意值 ----
    // 搜捕期间"看不见"不成立：广播已经把你的位置报出去了，他们就是知道你在哪。
    // 这是用户明确要的"自动往你这边赶"，而不是原来看得见才追。
    if (raidT > 0) {
      // 搜捕期间躲好 = 真安全：隔间门关上 / 钻进垃圾桶，他看不见人，
      // 走到门口就停住、原地转一圈，不判死。这是用户要的"厕所能躲"。
      // 放在 tryCatch 之前判，否则他会隔着桶壁抓人。
      if (isHidden()) {
        closeTime = 0;
        if (distance(p) > 1.0) move(lastSeen, 0.9, RAID_SPEED, dt);
        return;
      }
      if (tryCatch(dt)) return;
      // 直接朝玩家真实位置走（不是 lastSeen），并且用 RAID_SPEED。
      move(p, 0.55, RAID_SPEED, dt);
      return;
    }
    if (mode === 'alerting') {
      if (seen) face(p);
      // 【追捕即抓】alerting 也是"已经进入追捕"的状态，必须判抓捕距离。
      // 原来只有 chasing 才判，于是老师发现你之后先站定瞪 ALERT_TIME(1.25s)，
      // 这 1.25 秒里玩家哪怕贴到 0.5m 也毫无反应 —— 用户报的"离得挺近了他还是
      // 抓不到我"、"停下等他靠近了还要再等一秒才被拉回座位"，都是这一条造成的。
      // 现在只要他进入追捕（alerting / chasing），进 catchRange 就当场拎走。
      if (tryCatch(dt)) return;
      timer -= dt;
      if (timer <= 1e-8) {
        if (seen) {
          setTeacherPointing(teacher, false);
          changeMode('chasing');
        } else search();
      }
    } else if (mode === 'chasing') {
      // 追出教室以后，视线会被门框、桌椅、走廊护栏挡一下，`seen` 会一帧有一帧无。
      // 原来只要有一帧看不见就立刻 search()，而 search() 会把 mode 切成 searching，
      // 下一帧又看见 → 切回 chasing → 再丢 → 再 search()……
      // 结果就是老师站在走廊里反复喊"刚才人还在这儿"，而且永远不往前走。
      // 这里加 0.6 秒的"跟丢宽限"：连续看不见够久才算真跟丢。
      if (!seen) {
        lostTime += dt;
        if (lostTime >= 0.6) { lostTime = 0; search(); return; }
      } else lostTime = 0;
      // 抓人判定：水平距离进 catchRange（默认 1.3m）且高度差小于 0.65m 就算够到。
      // catchDelay 默认 0 —— 进圈当场拎走，不再让玩家站在原地干等半秒。
      // 两个数都能从 game.js 传进来，后面微调只改那一处。
      // 抓到之后不再判整局失败，而是把学生拎回座位（见 escortBack）。
      if (!tryCatch(dt)) move(p, 0.55, CHASE_SPEED, dt);
    } else {
      // ---- 追猎（searching）：这个状态就是"你已经被发现了" ----
      // 用户要求（m09947）：原来 searching 是"走到最后看见的位置、站 2.4 秒没人
      // 就回讲台"，玩家只要跑快一点就能看着他走到你刚才站的地方然后一起松口气。
      // 现在改成真追：一直朝你当前位置追，只有三条路能让他放弃 ——
      //   ① 拉开 SEARCH_GIVE_UP（10 米）并且当前视锥看不见你；
      //   ② 你躲进隔间 / 垃圾桶 / 蹲进花坛（isHidden）；
      //   ③ 你坐回自己座位（player.sitting，由上面的 updateEncounter 开头处理）。
      if (isHidden()) { disengage(); return; }
      if (seen) { lastSeen.copy(p); lostTime = 0; }
      const huntDistance = distance(p);
      const inSight = canSeePlayer();
      if (huntDistance >= SEARCH_GIVE_UP && !inSight) { disengage(); return; }
      if (tryCatch(dt)) return;
      // 追的是**玩家真实位置**，不是 lastSeen。
      // 原来这里用 lastSeen：玩家一转身躲到墙后，老师走到最后看见的那个点就站住了，
      // 而"拉开 10 米"又没满足 → 永远停在原地不动（实测卡在 (-1.99,-1.02)，
      // path 为空、5 秒零位移）。用户要的是"会一直寻敌玩家"，
      // 那就当作他知道你大概在哪儿 —— 只有真的拉开 10 米且看不见才放人。
      // 速度用 CHASE_SPEED —— 追猎不比正面追人慢，否则玩家跑两步就白拿。
      move(p, 0.55, CHASE_SPEED, dt);
    }
  }
  // 搜捕结束后 3 秒被 game.js 调用：直接把老师拎回原位。
  // 为什么不让他自己走回去 —— A* 在"玩家在食堂二楼/别的楼层"这种跨楼层
  // 场景下经常规划不出路径，老师会卡在楼梯口原地踏步，观感比瞬移差得多。
  // 这里只复位位置和追击状态，不动 warnings / ended 这类进度。
  function goHome() {
    teacher.position.copy(home);
    teacher.rotation.y = homeRotation;
    body.vel.set(0, 0, 0);
    body.pos.set(home.x, home.y, home.z);
    body.onGround = true;
    clearCache();
    raidT = 0;
    lastSeen = null;
    closeTime = 0;
    lostTime = 0;
    setTeacherPointing(teacher, false);
    setTeacherLookAt(teacher, null);
    nextInspection();
  }
  function reset() {
    students.forEach((student, i) => setSleeping(student, initial[i]));
    teacher.position.copy(home);
    body.vel.set(0, 0, 0);
    body.onGround = true;
    clearCache();
    warnings = 0; sleepClock = 0; dialogueOpen = false; ended = null;
    hearClock = 0; hearCooldown = 0; heardLook = false; notice = 0;
    lostTime = 0; searchCueCd = 0; noticeWarned = false; noticeLock = 0;
    raidT = 0;
    wasCrouching = player.crouching;
    setTeacherPointing(teacher, false);
    setTeacherLookAt(teacher, null);
    nextInspection();
  }
  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0 || ended || dialogueOpen) return;
    const fullDt = dt;
    const prevX = teacher.position.x, prevZ = teacher.position.z;
    while (dt > 1e-8 && !ended && !dialogueOpen) {
      const step = Math.min(dt, 0.05); dt -= step;
      // 搜捕倒计时：只在 update 里推进，保证和 game.js 的 raid 同步收敛。
      raidT = Math.max(0, raidT - step);
      const p = player.body.pos;
      const stoodUp = wasCrouching && !player.crouching;
      wasCrouching = player.crouching;
      sleepClock += step;
      while (sleepClock >= 1 - 1e-8) {
        sleepClock -= 1;
        for (const student of students) if (student.userData.pose !== 'sleep' && random() < 1 / 40) setSleeping(student, true);
      }
      if (supervision && !player.sitting) {
        // 自己桌子周围这一圈是"起身安全区"：站起来、侧身、弯腰捡笔都不算离座。
        // 原来这里三条判定（不在教室 / z 往走廊多走 0.6 / 离座超过 1m）一碰就
        // alertPlayer()，连站起来转身拿个东西都不行 —— 玩家反馈"刚起身就被抓"。
        // 现在先在圈内直接放行，出圈之后才按原来的"站着不动 3 秒 → 警告"走。
        if (seatDistance(p) <= SEAT_SAFE_R) { supervision.still = 0; }
        else if (!playerInRoom() || p.z > supervision.startZ + 0.6 || seatDistance(p) > supervision.seatDistance + 1) alertPlayer();
        else if (!player.crouching) {
          if (Math.hypot(p.x - supervision.anchor.x, p.z - supervision.anchor.z) > 0.12) {
            supervision.anchor.copy(p);
            supervision.still = 0;
          } else supervision.still += step;
          if (supervision.still >= 3 - 1e-8 || (stoodUp && canSeePlayer())) { warnPlayer(); continue; }
        } else supervision.still = 0;
      }
      const onRounds = mode === 'patrolling' || mode === 'waking' || mode === 'slapping' || mode === 'returning';
      // ---- 注意值：暴露在视野里就涨，看不见就慢慢掉 ----
      // 这是老师升级成追杀的**唯一**通道（原来"一看见就 warnPlayer"改成了攒注意值）。
      // 自己桌子周围那圈安全区不算"暴露"—— 站起来伸个懒腰不该被记恨。
      const hunting = mode === 'alerting' || mode === 'chasing' || mode === 'searching';
      const exposed = canSeePlayer();
      if (!hunting) {
        const inSeatZone = playerInRoom() && seatDistance(p) <= SEAT_SAFE_R;
        if (exposed && !inSeatZone) addNotice(noticeRate(p) * step);
        else notice = Math.max(0, notice - NOTICE_DECAY * step);
        if (notice >= 100) { alertPlayer(); continue; }
      }
      // 听声回头：**不管他正在做什么**（写板书、巡堂、叫醒学生、扇人、走回讲台），
      // 只要有动静就转头找来源。原来只写了 `mode === 'teaching'`，
      // 于是玩家在他巡堂 / 叫醒学生的时候在后面跑来跑去，他完全不理会 ——
      // 用户反馈"不管在做什么动作有动静就找来源"。
      hearCooldown = Math.max(0, hearCooldown - step);
      searchCueCd = Math.max(0, searchCueCd - step);
      noticeLock = Math.max(0, noticeLock - step);
      hearClock -= step;
      if (!hunting && mode !== 'dialogue' && mode !== 'warning' && hearClock <= 0) {
        hearClock = 0.2;
        if (hearsFootstep()) {
          heardPoint.copy(player.body.pos);
          hearCooldown = HEAR_COOLDOWN;
          heardLook = true;
          // 听到声音 = 注意值直接加一截（不再清零）。注意值是唯一升级通道，
          // 声音也该往里记 —— 用户在教室后面来回跑几趟就该被盯上。
          addNotice(NOTICE_HEAR_HIT);
          // 巡堂 / 叫醒学生途中被打断，就地停下转头（不硬塞回讲台，
          // 否则"听到声音 → 回去写字"等于没听见）。
          if (supervision) { supervision = null; noise = null; }
          target = null;
          inspect(heardPoint);
          timer = HEAR_LOOK_TIME;
          onCue?.('老师：嗯？什么声音……');
          continue;
        }
      }
      if (['alerting', 'chasing', 'searching'].includes(mode)) {
        updateEncounter(step);
      } else if (mode === 'teaching') {
        timer -= step;
        if (timer <= 0) inspect();
      } else if (mode === 'inspecting') {
        // 听到声音回头（timer = HEAR_LOOK_TIME）和正常巡视（timer = 1）共用这个分支。
        // 区别：听声回头不是"看见了就抓"，而是转身先攒可疑值 —— 和 taoxue 那版一致，
        // 玩家有一两秒时间蹲下或退回座位。正常巡视仍然是看见就警告。
        if (heardLook) {
          if (canSeePlayer()) {
            // 越近涨得越快：1m 约 0.5 秒满，5.5m 约 2.7 秒满。
            // 统一走 addNotice，这样"涨到 60 喊一句"和"满 100 追杀"只有一处实现。
            addNotice(noticeRate(player.body.pos) * step);
            if (notice >= 100) { heardLook = false; alertPlayer(); continue; }
          } else {
            notice = Math.max(0, notice - NOTICE_DECAY * step);
          }
          // 张望结束的条件是"可疑值已经归零"，不是"时间到了"。
          // 原来只看 timer，1.6 秒一到就无条件回去写字，notice 攒到 70 多也白攒 ——
          // 玩家站着不动永远等不到警告，观感是"他明明看见了却装没看见"。
          // 现在跟主任一致：看得见就一直张望到攒满，看不见就等它降到 0 再回去。
          if ((timer -= step) <= 0 && notice <= 0) {
            // 张望结束：没攒满就当什么也没发生，回去接着写板书。
            heardLook = false;
            notice = 0;
            noticeWarned = false;
            changeMode('teaching');
            teacher.rotation.y = homeRotation;
            timer = 5 + random() * 5;
          }
        } else if (canSeePlayer()) {
          // 正常巡视看见人也走注意值（原来是一看见就 warnPlayer，等于没有注意值）。
          // 安全区里不算 —— 站在自己桌边不该被记恨。
          if (!(playerInRoom() && seatDistance(p) <= SEAT_SAFE_R)) addNotice(noticeRate(p) * step);
          if (notice >= 100) { alertPlayer(); continue; }
          if ((timer -= step) <= 0) { startRounds(noise); noise = null; }
        } else if ((timer -= step) <= 0) { startRounds(noise); noise = null; }
      } else if (mode === 'patrolling') {
        if (distance(patrol) <= 1.3 || !move(patrol, 1.2, 2, step)) changeMode('waking');
      } else if (mode === 'waking') {
        if (!target || target.userData.pose !== 'sleep') target = wakeQueue.shift();
        if (!target) changeMode('returning');
        else if (distance(target.position) <= 1.25) {
          face(target.position);
          setTeacherPointing(teacher, true);
          changeMode('slapping'); timer = 0.6;
        } else if (!move(target.position, 1.15, 2, step)) { target = null; repath = 0; }
      } else if (mode === 'slapping') {
        timer -= step;
        if (timer <= 0.3 && teacher.userData.pointing) setTeacherPointing(teacher, false);
        if (timer <= 0) {
          if (target.userData.pose === 'sleep') setSleeping(target, false);
          target = null;
          changeMode('waking');
        }
      } else if (mode === 'returning') {
        // 0.16 → 0.25：和 director 那边统一。吃点阈值是 0.2，到达判定必须比它大，
        // 否则"停下来了但判不到达"会永远站在讲台旁边（实测卡在 (-2.71, 1.50)）。
        if (distance(home) <= 0.25 && Math.abs(body.pos.y - home.y) <= 0.04) {
          teacher.position.copy(home);
          if (!supervision || player.sitting || player.crouching) nextInspection();
        } else move(home, 0.12, 2, step);
      }
    }
    const moved = Math.hypot(teacher.position.x - prevX, teacher.position.z - prevZ);
    // searching 现在也是真追猎（一直追到拉开 10 米且看不见），
    // 腿必须按 CHASE_SPEED 摆 —— 否则人是 5.2 m/s 滑过去、腿还在按 2 m/s 巡逻走，
    // 视觉上像贴地平移。
    const hunting = mode === 'chasing' || mode === 'searching';
    const gait = raidT > 0 ? RAID_SPEED : hunting ? CHASE_SPEED : ROUND_SPEED;
    setTeacherWalking(teacher, moved > 1e-4, gait, fullDt);
  }
  function bump() {
    if (ended || mode === 'warning' || mode === 'chasing' || supervision) return;
    if (mode === 'teaching' || mode === 'inspecting') {
      noise = player.body.pos.clone();
      inspect(noise);
    }
  }
  function getState() {
    return { mode, warnings, timer: Math.max(0, timer), notice, noticeWarned, heardLook, dialogueOpen, ended, raidT: Math.max(0, raidT), teacher: { x: teacher.position.x, y: teacher.position.y, z: teacher.position.z, rotationY: teacher.rotation.y, pointing: !!teacher.userData.pointing }, students: students.map(student => ({ x: student.position.x, y: student.position.y, z: student.position.z, pose: student.userData.pose })), target: target ? students.indexOf(target) : null, path: path.map(({ x, y, z }) => ({ x, y, z })) };
  }
  reset();
  // alarm：外面（全校搜捕）直接命令他进入警戒 —— 走的是和注意值涨满同一条路，
  // 只是跳过攒注意值那一段。
  // raid：全校搜捕专用。和 alarm 的区别是"不管看不看得见都朝玩家赶 + 抓到即死"。
  return { update, getState, reset, goHome, bump, alarm: alertPlayer, raid: startRaid };
}
