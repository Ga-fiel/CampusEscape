import * as THREE from '../../vendor/three/three.module.js';
import { setTeacherWalking } from '../actors/npc.js';
import { createNpcNavigation, LAYER_TOL } from '../actors/npc-navigation.js';

const WEST = -25.23, EAST = 16.83, PATROL_Z = 0.54;
// 追击速度对齐玩家：玩家跑速 RUN = 5.6，主任 5.2 —— 只慢一点点，
// 玩家全速跑能拉开一点距离，但停下来或转弯就会被追上。
const PATROL_SPEED = 1.65, CHASE_SPEED = 5.2;
// ---- 全校搜捕 ----
// 搜捕期间主任的速度加成：必须明显高于玩家跑速 5.6，否则玩家按住 Shift 就永远安全。
// 抓到即死，不再弹盘问对话（用户原话："找到你了不会触发各自的对话，你是直接死的"）。
const RAID_SPEED = 7.4;
// 搜捕期间的抓捕半径。平时是 TALK_RANGE(2.6) 停下来说话，这里比它小，
// 但比玩家体宽大不少 —— 贴到 1.6m 就算被按住。
const RAID_CATCH = 1.6;
// 搜捕抓捕的"进圈后要待多久"：0 = 进圈当场判死，不再有那 0.35 秒的停顿。
const RAID_CATCH_DELAY = 0;
const ALERT_TIME = 1.35, SEARCH_TIME = 3.2;
// ---- 追猎（searching）----
// 用户要求（m09947）：searching 不再是"走到最后看见的位置、站一会儿没人就回家"，
// 这个状态本身就代表"你已经被发现了"，他会一直朝你当前位置追。
// 只有满足下面任一条件才放弃：
//   ① 拉开 SEARCH_GIVE_UP（10 米）并且当前视锥看不见你；
//   ② 你躲进隔间 / 垃圾桶 / 蹲进花坛（isHidden）；
//   ③ 你进教室（平时有效，搜捕期间无效）。
const SEARCH_GIVE_UP = 10;
const MIN_PURSUIT_DISTANCE = 20;
const BLOCKED_SEARCH_LIMIT = 5;
// 追到多近就开口盘问。原来是 1.25m —— 得和玩家几乎贴在一起才弹对话框，
// 玩家感觉"他都撞我身上了才说话"，走廊窄的时候还常常贴脸推着走也不开口。
// 放到 2.6m：只要他一伸手能够到你，就停下来说话。
const TALK_RANGE = 2.6;
// 三种"放你一马"之后各自的冷却（秒）。原来只有 COOLDOWN = 7 一个数，而且只有
// 盘问正常结束（finishDialogue）才用得上；追丢了只给 2.5、被抓回档只给 4 ——
// 于是"上一秒抓完、下一秒再见到又扑上来"。这里拆成三个，越严重给得越长：
//   COOLDOWN         盘问结束（你答完话，他放过你）→ 9 秒
//   DISENGAGE_COOLDOWN 追丢了 / 你躲进教室或隔间   → 6 秒
//   CAUGHT_COOLDOWN    被抓住、回档到检查点之后     → 14 秒
// 回档给的检查点（教室后门 / 楼梯口）本身就在走廊上，主任常常就在几步之外，
// 所以这一档必须最长，否则刚回档又立刻被扑一次。
const COOLDOWN = 9, DISENGAGE_COOLDOWN = 6, CAUGHT_COOLDOWN = 14;
// 刚追完人之后的一段时间里不再进入"看窗户"分支。
// 原来 chase → returning → patrolling 会立刻接着巡逻，走到下一个观察窗
// 又有 22% 概率停下来盯教室 4 秒，观感就是"刚追完你又开始发呆看窗"。
const WINDOW_COOLDOWN = 8;
// 听觉：玩家脚步的噪声半径（蹲 2 / 走 6 / 跑 11，见 player.noiseRadius），
// 这里再套一个上限 —— 主任不会因为你在走廊另一头跑步就回头，12m 是"走廊里能听清"的范围。
// 听到之后不是直接锁定，而是进 suspicious 回头看一眼，看得见才开始累积 notice。
const HEAR_RANGE = 12;
// 回头张望的时长：这段时间里一直朝声音方向看，notice 归零了才转回巡逻。
const SUSPICIOUS_TIME = 1.4;
const HALLWAY_START_X = 12.58;
const HALLWAY_GRACE = 2;
const HALLWAY_RANGE = 8;
const HALLWAY_HEIGHT = 8; // 总高度；楼层隔离另行判定，视线仍受楼板与墙体遮挡。
const HALLWAY_CONE = Math.cos(Math.PI / 3);
const HALLWAY_CATCH = 1;
const HALLWAY_DISTRACTION = 2;
const SPEAKER = '教导主任';
// ---- 盘问：三条出路，成败都按"这是第几次被他拦下"算 ----
// 第一次好糊弄，第二次开始他心里有数，第三次基本糊不过去。
const PAPER_CHANCE = [1.0, 0.5, 0.1];      // 出示数学试卷的通过率
const CLASSROOM_DEADLINE = 5;              // 说"马上回教室"之后给多少秒
// 可疑度增量（交给 game.js 的 addHeatAmount）。设计意图：
//   远远看见你 → 只加一点点（3.5），"被看见"本身不该是大事件；
//   真正的重量全压在盘问上 —— 答得漂亮几乎不加，答砸了才痛。
const HEAT_DIRECTOR_SIGHT = 3.5;   // 他开始追（还没拦下）—— 实际由 game.js 的 HEAT_EVENT 记账，这里只留数值备查
const HEAT_PAPER_PASS = 2;         // 试卷蒙混过关：他还是半信半疑
const HEAT_PAPER_FAIL = 14;        // 试卷被识破
const HEAT_TOILET_1 = 9;           // 第一次说去厕所
const HEAT_TOILET_2 = 20;          // 第二次说去厕所（假装窜稀）
const HEAT_TOILET_3 = 100;         // 第三次：直接拉满
const HEAT_CLASSROOM_MISS = 26;    // 说回教室但没在 5 秒内到
// ---- "我去厕所"的期限（秒）----
// 用户 (m11160)「被教导主任抓了选去厕所的选项必须在 10s 内进厕所，第二次 8s
// 不然会被追 '你不是说去厕所吗？' 然后加较多可疑度」。
// 第一次给 10 秒、第二次只给 8 秒（他明显不信你，催得更紧）。
const TOILET_DEADLINE_1 = 10;
const TOILET_DEADLINE_2 = 8;
const HEAT_TOILET_MISS = 22;       // 说了去厕所却没进厕所，被追上的代价
const CLASSROOM_STARTS = [-28, -14, 0];
const WINDOWS = CLASSROOM_STARTS.flatMap(x => [Math.max(WEST, x + 2.75), x + 4.95, x + 9.05, x + 11.25]);

function facing(yaw, dx, dz, threshold) {
  const distance = Math.hypot(dx, dz);
  return distance < 1e-6 || (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) >= distance * threshold;
}

export function createDirectorBehavior({ world, level, player, director, inventory, showDialogue, endGame, onCue, onFade = onCue, onPursuit, onHeat, isHidden = () => false, random = Math.random,
  // ---- 多实例支持（v2：一楼也放一位教导主任）----
  // 原来这些全是模块常量，只够跑三楼那一位。一楼主任要换楼层、换巡逻范围、
  // 而且一楼三间教室全锁着（ROOMS[0] 全是 locked），盯着窗户看没有意义 ——
  // 所以 windows 允许传空数组，那样他就只是沿着走廊直线来回走。
  floor = 2,
  west = WEST,
  east = EAST,
  patrolZ = PATROL_Z,
  windows = WINDOWS,
  speaker = SPEAKER,
  // 哪些教室区间算"回教室了 / 躲进教室了"。一楼三间教室全锁着（ROOMS[0] 都是
  // locked: true），玩家根本进不去，所以一楼那位传空数组 —— 他就没有"你一进教室
  // 就放弃"这条退路，只能靠厕所隔间（isHidden）或者跑出视野。
  classroomStarts = CLASSROOM_STARTS,
  // ---- 索敌带（走廊横向的 z 范围）----
  // 三楼那位站在外廊巡逻，能看见的就是外廊这一条（z -1.0~3.9）。
  // 一楼那位不一样：他站的是教学楼底层的前廊，正前方就是整个广场（z 一直到 20），
  // 玩家从前广场走过时他本来就该看得见 —— 所以一楼传 bandZ1: 0, bandZ2: 20。
  bandZ1 = -1.0,
  bandZ2 = 3.9,
  // 视野锥的余弦阈值（越大越窄）。0.08 ≈ ±85°，几乎只剩"完全在背后"才看不见。
  // 一楼那位要盯着整个广场，而他巡逻时脸是朝东/朝西的 —— 广场在正侧方（90°），
  // 0.08 会刚好差几度漏掉，所以一楼传 -0.25（≈ ±104°），正侧方和略微偏后都能扫到。
  cone = 0.08,
  hallwayOpening = false,
} = {}) {
  const floorY = floor * level.fh;
  director.position.set(hallwayOpening ? HALLWAY_START_X : west, floorY, patrolZ);
  director.rotation.y = hallwayOpening ? 0 : -Math.PI / 2;
  const doors = level.interactables.filter(item => item.type === 'door');
  const students = level.students.filter(student => Math.abs(student.position.y - floorY) < 0.5);
  const nav = createNpcNavigation({ world, actor: director, doors, students, floorY });
  const { body, face, distance, plan, step, clearCache } = nav;
  const playerPos = player.body.pos;
  const eye = new THREE.Vector3(), playerEye = new THREE.Vector3();
  const home = director.position.clone();
  const returnPoint = director.position.clone();
  let mode, direction, nextWindow, windowTime, timer, caught, cooldown, ended;
  let repath = 0, path = [], detouring = false;
  let dialogueVersion = 0;
  let hallwayActive = !hallwayOpening;
  let interrogationStage = 1;
  let distractionRemaining = 0;
  let pursuitIsLethal = false;
  let pursuitHeadStart = 0;
  const distractionPoint = new THREE.Vector3();
  let lastSeen = playerPos.clone();
  let closeTime = 0;
  let toiletUsed = false;
  let toiletUntil = 0;
  let toiletDeadline = 0;   // > 0：说"我去厕所"之后必须进厕所的倒计时
  // 第三关第一阶段专用：不走通用厕所倒计时，也不用走廊视野/听觉重新报警。
  let toiletSupervising = false;
  let toiletSupervisionPursuit = false;
  let pursuitDistance = 0;
  let pursuitStalled = 0;
  let windowCooldown = 0;   // > 0 时巡逻路过观察窗不再停下来盯
  let notice = 0;           // 0~100：可疑值，满了才转成追击
  let suspiciousT = 0;      // 回头张望的剩余时间
  let hearClock = 0;        // 听觉判定的节流计时（每 0.25 秒判一次就够）
  let raidT = 0;            // 全校搜捕剩余时间：> 0 时他会追进教室，不再"你一进门就放弃"
  let classroomDeadline = 0; // > 0：说"马上回教室"之后的倒计时，归零还没到教室就重罚
  const noisePoint = new THREE.Vector3();   // 最后一次听到的脚步声位置

  // 涨可疑度：交给 game.js 的 addHeatAmount（那边管 HUD、搜捕、回落）。
  function heat(amount) {
    if (amount > 0) onHeat?.(amount);
  }

  // 玩家现在算不算"回到教室了"。和 playerInClassroom() 的区别：
  // 这个要求真的进到教室里面（z 在教室区间内、y 在这一层），
  // 而不是站在门洞前沿也算。说"马上回教室"之后要按这个判。
  // 玩家这一刻算不算"进了厕所"。
  // 判据和 updateHiding 里的隔间判定不一样：这里只要求人真的站在厕所那间屋子里
  // （x/z 落在 toiletBounds 内、并且在本楼层），不要求关隔间门 ——
  // 主任要的是"你说去厕所，人到底有没有往厕所走"。
  // 用 level.toiletBounds（school.js 导出的 TOI.x1/x2 + TZ0/Z0），
  // 不在代码里再抄一份坐标，改布局时不会静默失效。
  const TOILET = level.toiletBounds || { x1: 14, x2: 26, z1: -14, z2: -10 };
  function inToilet() {
    if (Math.abs(playerPos.y - floorY) > 1.35) return false;
    return playerPos.x > TOILET.x1 && playerPos.x < TOILET.x2 &&
      playerPos.z > TOILET.z1 && playerPos.z < TOILET.z2;
  }

  function passedEscapeLine() {
    return Math.abs(playerPos.y - floorY) < 0.8 && (playerPos.x > 25 || playerPos.z > 3.5);
  }

  function backInClassroom() {
    const { z1, z2 } = level.classroom;
    if (playerPos.z <= z1 || playerPos.z >= z2) return false;
    if (Math.abs(playerPos.y - floorY) > 1.2) return false;
    return classroomStarts.some(x => playerPos.x > x && playerPos.x < x + 14);
  }

  function visibleFrom(position) {
    eye.set(position.x, position.y + 1.55, position.z);
    playerEye.set(playerPos.x, playerPos.y + (player.sitting ? 1.05 : player.crouching ? 0.55 : 1.48), playerPos.z);
    return world.hasLineOfSight(eye, playerEye);
  }

  function canTalk(position = director.position) {
    return Math.abs(position.y - playerPos.y) < 0.65 && visibleFrom(position);
  }

  // 搜捕期间能不能"伸手抓到你"。
  // 用户 (m11234)「全校搜捕老是被后墙老师隔墙抓了，修一下 bug，不要只看距离，
  // 加一个障碍物判定」—— 同样的问题在主任身上也会发生（贴墙 0.8 米直接判死）。
  // 判据：胸位一条 + 膝下一条，两条都不能被挡。
  // 只用一条眼位射线不够：蹲在 0.62 米花坛砖沿后面时眼位射线正好从砖沿上方掠过，
  // 看起来"看得见"，但人根本够不着。
  function canTouch() {
    // 【不能用固定的 floorY】1F 主任的 floorY 恒为 0，但他搜捕时会追到二楼/三楼
    // （跨楼层寻路修好之后他真能上来）。用 floorY 判高差会让他在楼上永远抓不到人：
    // 玩家 y=3.55、floorY=0，差 3.55 > 1.6 → canTouch 恒 false，
    // 表现就是"贴到玩家身上（d=0.00）却一直不判死"。
    // 改成用他自己当前的位置判高差 —— 同一层才谈得上"伸手抓到你"。
    if (Math.abs(playerPos.y - director.position.y) > 1.6) return false;
    eye.set(director.position.x, director.position.y + 1.35, director.position.z);
    playerEye.set(playerPos.x, playerPos.y + (player.crouching ? 0.55 : 1.30), playerPos.z);
    if (!world.hasLineOfSight(eye, playerEye)) return false;
    eye.y = director.position.y + 0.45;
    playerEye.y = playerPos.y + 0.18;
    return world.hasLineOfSight(eye, playerEye);
  }

  function playerInClassroom() {
    const { z1, z2 } = level.classroom;
    const floor = Math.floor((playerPos.y + 0.1) / level.fh);
    return floor >= 0 && floor < level.floors && playerPos.z > z1 && playerPos.z < z2 &&
      classroomStarts.some(x => playerPos.x > x && playerPos.x < x + 14);
  }

  function hallwayCanPursue(position) {
    return Math.abs(position.y - floorY) <= 0.65 && position.z >= 0 &&
      position.z <= bandZ2 && position.x >= west - 2 && position.x < 22 &&
      !playerInClassroom() && !isHidden();
  }

  function hallwayCanSee() {
    const dx = playerPos.x - director.position.x, dz = playerPos.z - director.position.z;
    const verticalOffset = playerPos.y + (player.crouching ? 0.55 : 1.48) - (director.position.y + 1.55);
    return hallwayCanPursue(playerPos) && Math.abs(verticalOffset) <= HALLWAY_HEIGHT / 2 &&
      Math.hypot(dx, dz) <= HALLWAY_RANGE &&
      facing(director.rotation.y, dx, dz, HALLWAY_CONE) && visibleFrom(director.position);
  }

  function canDetectPlayer() {
    if (ended || mode === 'dialogue' || mode === 'ended') return false;
    // 第三关厕所监督：主任正在盯着你确认是否真进厕所，不是"发现你追你"。
    // 这期间绝不触发 alertPlayer / beginQuestion，否则选完「我想去上厕所」后
    // 主任会立刻又贴上来盘问 stage1，陷入无限循环（用户报的卡死）。
    if (toiletSupervising) return false;
    if (hallwayOpening) {
      return hallwayActive && cooldown <= 1e-8 && !player.sitting &&
        (mode === 'patrolling' || mode === 'watching') && hallwayCanSee();
    }
    if (cooldown > 0 || player.sitting || isHidden() || toiletUntil > 0 ||
        Math.abs(playerPos.y - floorY) > 1.35) return false;
    // 走廊带从 z 0.2~3.4 放宽到 -0.6~3.6：原来玩家只要站到走廊边沿（z<0.2）就完全隐形，
    // 明明就在主任面前走过也不触发，观感是"他瞎了"。
    // 再放宽到 -1.0~3.9（整条外廊 + 靠教室一侧的门洞前沿）：玩家贴着教室墙根走、
    // 或者半个身子还在门洞里，也该算"在走廊上"。
    // 一楼那位改成 0~20（前廊 + 整个广场），由 game.js 传 bandZ1/bandZ2 覆盖。
    // 全校搜捕期间（raidT > 0）不再限定走廊带 —— 他会直接追进教室翻人。
    if (!raidT && (playerPos.z < bandZ1 || playerPos.z > bandZ2)) return false;
    const dx = playerPos.x - director.position.x, dz = playerPos.z - director.position.z;
    const near = Math.hypot(dx, dz);
    // 近身感知：贴脸站在他身边（哪怕在背后、哪怕他正在看窗户）都该察觉。
    // 这里特意不判 mode —— 原来整段被"只在 patrolling / returning 才算"挡住，
    // 而 watching（停下盯教室窗户 4 秒）时他其实就站在走廊中间一动不动，
    // 玩家贴脸站在 1.3m 处他也毫无反应，正是用户报的"卡在这里，贴脸也不理我"。
    // 1.6m 之内一律算察觉：这个距离已经能听见呼吸、感觉到有人站在旁边。
    // 放到 2.2m：他伸手就能碰到你，就算正在看窗户、背对着你，也该察觉。
    if (near <= 2.2) return visibleFrom(director.position);
    // 远距离发现只在"走路巡逻"和"走回原地"这两种状态成立。
    // 原来这里还允许 watching，于是出现用户报的那个鬼畜：
    // 追完人 → returning → patrolling → 走到下一个观察窗 → watching 把脸转向教室（yaw=0）
    // → 而 canDetectPlayer 在 watching 下也成立 → 立刻又 alertPlayer。
    // 观感就是"他刚追完你，路过窗户还顺便回头看一眼"。
    // 看窗户时他盯的是教室里，走廊上的人本来就不该被他"顺便"发现。
    // returning 加回来：他往回走的时候也该看得见走廊上的人。
    // watching 也加回来（v2）：锥角已经从 0.45 收到 0.08，盯着教室（yaw=0）时
    // 走廊上的人（dz≈0）本来就落不进这个窄锥，不会再"顺便"发现；
    // 而站在教室门口（dz<0）的人他确实该看得见 —— 那正是他在盯的方向。
    if (mode !== 'patrolling' && mode !== 'returning' && mode !== 'watching') return false;
    // 视距：站着 14m（整条走廊基本一眼扫到），蹲着 4m（蹲下仍然有用，但不再贴脸才发现）。
    // 站着 14 → 22（走廊全长约 42m，原来站在走廊两头互相看不见，玩家可以大摇大摆
    // 从这头走到那头）；蹲着 4 → 6.5（蹲下还是明显更难被发现，但不再"退两步就隐身"）。
    const range = player.crouching ? 6.5 : 22;
    // 视野锥从 0.45（约 ±63°）放宽到 0.22（约 ±77°），余光也能扫到人。
    // 再放宽到 0.08（约 ±85°）—— 几乎正侧方也能扫到，只剩"完全在背后"才看不见。
    // 走廊是窄长空间，玩家贴着护栏从他身边横穿过去，0.22 的锥角会漏掉。
    return near <= range && facing(director.rotation.y, dx, dz, cone) && visibleFrom(director.position);
  }

  function changeMode(next) {
    const startingPursuit = next === 'alerting' || (next === 'chasing' &&
      !['alerting', 'chasing', 'searching'].includes(mode));
    if (startingPursuit) pursuitDistance = pursuitStalled = 0;
    mode = next;
    path = [];
    repath = 0;
    detouring = false;
    closeTime = 0;
  }

  // 听到脚步声：只是"回头看一眼"，不锁定。
  // 这是 taoxue 那版的行为 —— 玩家在背后跑过去，NPC 会转头朝声音方向张望，
  // 如果这时候正好看见你（在视野锥内 + 没遮挡），notice 才开始涨；
  // 看不见就自己转回去，观感是"他好像听见了什么"，而不是"凭空被锁定"。
  function hearsFootstep() {
    if (hallwayOpening) {
      if (!hallwayCanPursue(playerPos) || !visibleFrom(director.position)) return false;
      if (mode !== 'patrolling' && mode !== 'watching') return false;
    } else if (mode !== 'patrolling') return false;
    if (cooldown > 1e-8) return false;
    const noise = player.noiseRadius || 0;
    if (noise <= 0) return false;
    const distanceTo = distance(playerPos);
    // 噪声半径和 NPC 听觉上限取小：蹲着走（2m）几乎听不到，跑（11m）走廊里能听见。
    if (distanceTo > Math.min(noise, HEAR_RANGE)) return false;
    // 同一层才听得见（上下楼隔一层楼板，脚步声传不过去）。
    if (Math.abs(playerPos.y - floorY) > 1.35) return false;
    return true;
  }

  function startSuspicious() {
    notice = 0;
    suspiciousT = SUSPICIOUS_TIME;
    noisePoint.copy(playerPos);
    face(noisePoint);
    changeMode('suspicious');
  }

  // 正前方能不能看见人（suspicious 张望时用）。
  // 和 canDetectPlayer 的区别：这个不看 mode/cooldown，只看"脸朝哪儿 + 有没有遮挡"，
  // 因为张望时他脸已经转向声音方向了，接下来就是判断"转过去之后看见了没有"。
  function canSeeInFront() {
    if (hallwayOpening) return hallwayCanSee();
    const dx = playerPos.x - director.position.x, dz = playerPos.z - director.position.z;
    const d = Math.hypot(dx, dz);
    // 和 canDetectPlayer 用同一套距离/锥角：张望是"转身之后看见了没有"，
    // 没道理比正面巡逻时的视力更差（原来这里还是旧的 4/14 + 0.22）。
    if (d > (player.crouching ? 6.5 : 22)) return false;
    return facing(director.rotation.y, dx, dz, cone) && visibleFrom(director.position);
  }

  function alertPlayer(silent = false, raidSeconds = 0) {
    if (hallwayOpening && (!hallwayActive || (!raidSeconds && !hallwayCanPursue(playerPos)))) return;
    if (raidSeconds > 0) { toiletSupervising = false; toiletSupervisionPursuit = false; }
    if (hallwayOpening) {
      pursuitIsLethal = false;
      pursuitHeadStart = 0;
    }
    returnPoint.copy(director.position);
    lastSeen.copy(playerPos);
    if (hallwayOpening && caught === 0 && raidSeconds <= 0 && raidT <= 0) {
      beginQuestion();
      return;
    }
    timer = ALERT_TIME;
    face(playerPos);
    changeMode('alerting');
    // 全校搜捕：这段时间里他不再"你一进教室就放弃"，会直接追进去。
    // 这是唯一让"可疑度满 → 全校搜捕"真正有压力的地方 —— 不然玩家只要往
    // 教室一躲，走廊上的三个 NPC 全部原地放弃，搜捕等于没有。
    if (raidSeconds > 0) raidT = Math.max(raidT, raidSeconds);
    // 全校搜捕时由外面统一喊话，这里就不再各自喊一遍（否则三个 NPC 的台词
    // 会互相覆盖，玩家只看得到最后一句）。
    // 台词和提示分两路发：前者进屏幕正中央（他在跟你说话），
    // 后者留在右上角（系统告诉你现在有哪些选择）。混在一句里就是"指引混进浮窗"。
    if (!silent) onPursuit?.('ordinary', speaker);
  }

  function disengage() {
    // 追丢了 / 你躲起来了：给 6 秒冷却，而不是原来的 2.5 —— 2.5 秒连"转身走开"
    // 都来不及，玩家从教室门口探头出来就又被他看见。
    cooldown = Math.max(cooldown, DISENGAGE_COOLDOWN);
    windowCooldown = WINDOW_COOLDOWN;
    changeMode('returning');
  }

  function moveTo(destination, reach, speed, dt, canStop) {
    repath -= dt;
    if (repath <= 0) {
      path = plan(destination, reach, canStop);
      repath = 0.45;
    }
    // 到达阈值 0.04 → 0.2：路径点是 0.3m 网格，追击速度 5.2 m/s 时
    // update() 每 0.05s 小步就走 0.26m，0.04 的阈值一步就冲过去了，
    // 结果 path[0] 永远在身后、NPC 在原地来回摆（实测位移 0.00m）。
    // 阈值必须大于单步位移，才能正常吃点前进。
    // planned 记下"这次规划到底给没给路径"：规划出空路径 = 目标根本走不到，
    // 那种情况不能兜底，否则会一直撞墙（调用方靠 path 空来判"到不了"）。
    const planned = path.length;
    while (path.length && distance(path[0]) <= 0.2 && Math.abs(director.position.y - path[0].y) <= body.stepHeight) path.shift();
    // 【兜底】路径点吃完了但人还没到目标：直接朝目标走最后这一段。
    // 原来这里直接 step(path[0]) —— path 空了就是 step(undefined)，NPC 原地站着，
    // 而外面又一直判"还没回到 returnPoint"，于是永久卡住。
    // 三个阈值天生留了一条死缝：A* 的 reach = 0.27（够近就不规划了）、
    // 本函数吃掉路径点的阈值 0.2、而 returning 判定"到没到"用的是 0.32 ——
    // NPC 会停在离目标 0.2~0.35m 的地方，既不算到、也没路径可走。
    // 实测卡在 (-22.73, 0.75) 对 returnPoint (-23.0025, 0.54)，差 0.344m。
    //
    // 【但目标在够不着的高度时不能兜底】用户报「(-18.61, 0.60, 24.26) 教导主任追到
    // 这个地方会原地鬼畜」—— 那个 y=0.60 是花坛北面砖沿的顶面，玩家跳上去站着，
    // 而 A* 的 stepHeight 只有 0.23，规划永远到不了那一格。原来的兜底会把
    // destination（玩家位置，y=0.60）直接塞进 path，于是他朝砖沿撞过去：
    // body.hitWall && !moved 立刻 repath = 0 → 下一帧重新规划 → A* 给出的是
    // 砖沿外侧的贴边格 → 走过去吃掉 → 又兜底塞玩家位置 → 再撞墙……
    // 一帧前进一帧后退，看起来就是原地抽搐。所以只有"高度够得着"才兜底。
    // 【不能用 body.stepHeight 判"够不够得着"】stepHeight 是 0.23（一级台阶），
    // 而玩家会跳（峰值 1.11m）。用 0.23 判的话，玩家一起跳，这里就认定"目标在
    // 够不着的高度"，于是不肯走直线兜底，只 face(destination) 站着看他 ——
    // 表现就是"我跳一下他就愣住/回头，落地又开始追"。
    // 用 LAYER_TOL（1.3）判：跳跃范围内一律算够得着，照常直线逼近。
    const reachable = Math.abs(destination.y - director.position.y) <= LAYER_TOL;
    if (!path.length && planned > 0 && distance(destination) > 0.05 && reachable) path = [destination];
    // 目标在够不着的地方：站着看他，别对着墙来回蹭。
    // 盘问判定用的是水平距离（TALK_RANGE 2.6），他站在砖沿外侧照样能问话。
    if (!path.length) {
      body.vel.x = 0;
      body.vel.z = 0;
      face(destination);
      return;
    }
    const { x, y, z } = director.position;
    const openedDoor = step(path[0], speed, dt);
    const moved = Math.hypot(director.position.x - x, director.position.y - y, director.position.z - z) > 1e-5;
    if (openedDoor || (body.hitWall && !moved)) repath = 0;
  }

  function finishDialogue(reason) {
    cooldown = COOLDOWN;
    if (reason) {
      ended = reason;
      changeMode('ended');
      endGame(reason);
    } else changeMode('returning');
  }

  function question(text = '上课时间，你在走廊做什么？') {
    const version = ++dialogueVersion;
    // 这是第几次被他拦下（1 起）。三个选项的成败全按这个次数算：
    // 第一次好糊弄，第二次他心里有数，第三次基本糊不过去。
    const round = Math.min(caught, 3);
    const option = (label, select, disabled = false) => ({ text: label, disabled, onSelect() {
      if (disabled || mode !== 'dialogue' || dialogueVersion !== version) return;
      select();
    } });
    // 卷子通过率：100% / 50% / 10%。掷一次骰子决定这一轮的结果。
    const paperPass = random() < PAPER_CHANCE[round - 1];
    return showDialogue({ speaker, text, options: [
      option(inventory.has('math-paper') ? '出示数学试卷：去办公室问题目' : '去办公室问题目（没有试卷）', () => {
        if (!inventory.has('math-paper')) {
          // 没卷子就别谈通过率了，直接算答砸。
          question('空着手问什么题？你给我说实话。');
          return;
        }
        if (paperPass) {
          heat(HEAT_PAPER_PASS);
          finishDialogue();
          onCue?.('主任：卷子我看一眼……行，去吧。');
          onCue?.('他半信半疑地让开了路。');
        } else {
          heat(HEAT_PAPER_FAIL);
          finishDialogue();
          onCue?.('主任：这卷子是你的？我怎么看着不像。');
          onCue?.('他记住了你，别再让他看见你在走廊晃。');
        }
      }),
      // ---- 说去厕所：一次比一次难圆 ----
      // 第 1 次：他嘀咕一句放你走；第 2 次：假装窜稀，他更不信；
      // 第 3 次：直接拉满可疑度（基本等于当场开搜捕）。
      option('我去厕所', () => {
        if (round <= 1) {
          heat(HEAT_TOILET_1);
          toiletUsed = true;
          toiletUntil = 12;
          toiletDeadline = TOILET_DEADLINE_1;
          finishDialogue();
          onCue?.('主任：你想去厕所，真的假的？');
          onCue?.('主任好像有点不信。。。');
          onCue?.('10 秒内进厕所，不然他知道你在骗他。');
        } else if (round === 2) {
          heat(HEAT_TOILET_2);
          toiletUsed = true;
          toiletUntil = 10;
          toiletDeadline = TOILET_DEADLINE_2;
          finishDialogue();
          onCue?.('主任：又去？……行，快去快回。');
          onCue?.('他明显不信。这次只给你 8 秒。');
        } else {
          heat(HEAT_TOILET_3);
          finishDialogue();
          onCue?.('主任：鬼鬼祟祟的，你来我办公室。');
          onCue?.('可疑度已经拉满 —— 全校为你聚焦。');
        }
      }),
      // ---- 说马上回教室：5 秒内真得进教室 ----
      // 一楼没有可进的教室（三间全锁），所以一楼那位换成"我这就走" ——
      // 判据改成"离开这条走廊"，同样给 5 秒。
      option(classroomStarts.length ? '刚方便完，马上回教室' : '我这就回教室', () => {
        classroomDeadline = CLASSROOM_DEADLINE;
        finishDialogue();
        onCue?.('主任：走吧，别让我再看见你在这层晃。');
        onCue?.(classroomStarts.length ? '5 秒内回到教室，否则他会追上来。' : '5 秒内离开这条走廊，否则他会追上来。');
      }),
    ] });
  }

  function hallwayQuestion() {
    const version = ++dialogueVersion;
    const option = (text, select) => ({ text, onSelect() {
      if (mode === 'dialogue' && dialogueVersion === version) select();
    } });
    const run = () => {
      pursuitIsLethal = true;
      // 盘问发生在一米内，给玩家先跑出抓捕范围的机会。
      pursuitHeadStart = 0.45;
      lastSeen.copy(playerPos);
      timer = SEARCH_TIME;
      changeMode('chasing');
    };
    if (toiletSupervisionPursuit) {
      return showDialogue({ speaker, text: '你往哪里跑？不是上厕所吗', options: [
        option('欸嘿被发现了', () => {
          toiletSupervisionPursuit = false;
          finishDialogue('被主任识破要逃走了');
        }),
      ] });
    }
    const stage = interrogationStage;
    const text = ['你在这干嘛', '你在这干嘛，不是上厕所吗？', '你到底在干什么鬼鬼祟祟的'][stage - 1];
    const options = stage === 1
      ? [option('我想去上厕所', () => {
          interrogationStage = 2;
          returnPoint.copy(director.position);
          toiletSupervising = true;
          changeMode('watching');
          onFade?.('主任：赶紧去，别耽误上课');
        })]
      : stage === 2
        ? [option('没拿纸', () => {
            interrogationStage = 3;
            cooldown = 5;
            changeMode('returning');
            onFade?.('主任：赶紧去拿！');
          })]
        : [option('溜了', run), option('跑！', run)];
    options.push(option('嘻嘻', () => finishDialogue('嘻嘻')));
    return showDialogue({ speaker, text, options });
  }

  function beginQuestion() {
    face(playerPos);
    // 先切模式再弹对话框是原来就有的顺序，但 showDialogue 在"已经有一个对话框"时
    // 会直接 return（比如教室老师正弹着警告）。那样模式停在 dialogue，
    // 而 update() 第一行 `mode === 'dialogue'` 就 return —— 主任会永远站着不动、
    // 也没有任何对话框。这里改成：切模式 → 弹 → 没弹出来就退回追击，下个 tick 重试。
    changeMode('dialogue');
    // 只有面板真正弹出才算拦到，不会因别的 NPC 对话而跳过阶段。
    if (!hallwayOpening) caught++;
    const shown = hallwayOpening ? hallwayQuestion() : question();
    if (shown && hallwayOpening) caught++;
    if (!shown) {
      changeMode('chasing');
      closeTime = 0;
    }
  }

  function patrol(dt) {
    // 用参数而不是模块常量：一楼那位没有观察窗（windows 传空数组），
    // 走到端点就掉头，退化成"沿走廊直线来回走"。
    const windowX = windows[nextWindow];
    const endpoint = direction > 0 ? east : west;
    const destination = { x: windowX ?? endpoint, y: floorY, z: patrolZ };
    if (detouring && distance(destination) > 0.32) moveTo(destination, 0.27, PATROL_SPEED, dt);
    else {
      if (!detouring) returnPoint.copy(director.position);
      step(destination, PATROL_SPEED, dt);
      detouring = body.hitWall;
    }
    // 到达判定 1e-6 → 0.35。原来必须精确到微米才算"走到窗口"，
    // 但 step() 是朝目标直线逼近的，最后总会差几厘米停住（实测停在离窗口 0.014m 处），
    // 于是这里永远 return、永远不推进 nextWindow —— 人站在窗口前面一动不动，
    // 而 mode 还是 patrolling，看起来就是"巡逻中卡住了"。0.35 和 0.3m 导航网格对齐。
    if (distance(destination) > 0.35) return;
    detouring = false;
    path = [];
    if (windowX !== undefined) {
      nextWindow += direction;
      // 刚追完人的 8 秒内路过窗户不停：原来这里只有 22% 概率，但触发时是"停下 4 秒盯教室"，
      // 在玩家眼里就是"追到一半突然开始看窗"。windowCooldown 由 disengage() 设。
      if (windowCooldown <= 0 && random() < 0.22) {
        windowTime = 4;
        changeMode('watching');
        director.rotation.y = 0;
      }
    } else {
      direction = -direction;
      nextWindow = direction > 0 ? 1 : windows.length - 1;
      director.rotation.y = -direction * Math.PI / 2;
    }
  }

  function loseHallwayPursuit() {
    pursuitIsLethal = false;
    pursuitHeadStart = 0;
    disengage();
  }

  function pursueHallway(dt) {
    if (isHidden()) {
      loseHallwayPursuit();
      return;
    }
    if (pursuitHeadStart > 1e-8) {
      pursuitHeadStart -= dt;
      face(playerPos);
      return;
    }
    const d = distance(playerPos);
    const seen = Math.abs(playerPos.y - director.position.y) <= 2 && visibleFrom(director.position);
    // 盘问使用眼位视线，伸手抓人还需要低位无遮挡。
    if (d <= HALLWAY_CATCH && canTalk() && (!pursuitIsLethal || canTouch())) {
      if (pursuitIsLethal) finishDialogue('鬼鬼祟祟');
      else beginQuestion();
      return;
    }
    if ((pursuitStalled >= BLOCKED_SEARCH_LIMIT && (!seen || !pursuitIsLethal)) ||
        (!seen && pursuitDistance >= MIN_PURSUIT_DISTANCE && d >= SEARCH_GIVE_UP)) {
      loseHallwayPursuit();
      return;
    }
    const next = seen ? 'chasing' : 'searching';
    if (mode !== next) changeMode(next);
    if (seen) lastSeen.copy(playerPos);
    moveTo(lastSeen, HALLWAY_CATCH - 0.2, CHASE_SPEED, dt, seen && !pursuitIsLethal ? canTalk : undefined);
  }

  function activateHallway() {
    if (hallwayActive) return false;
    hallwayActive = true;
    cooldown = HALLWAY_GRACE;
    changeMode('patrolling');
    return true;
  }

  function distractAt(position) {
    if (!hallwayOpening || !hallwayActive || ended || raidT > 0 || toiletSupervising ||
        toiletSupervisionPursuit || mode === 'dialogue' ||
        !position || ![position.x, position.y, position.z].every(Number.isFinite) ||
        Math.abs(position.y - floorY) > 0.9 || distance(position) > HALLWAY_RANGE) return false;
    eye.copy(director.position).y += 1.55;
    const landing = new THREE.Vector3(position.x, position.y + 0.05, position.z);
    // 墙另一边的纸团不打断巡逻；沿实际走廊可见的落点才起作用。
    if (!world.hasLineOfSight(eye, landing)) return false;
    distractionPoint.copy(landing);
    if (mode === 'patrolling' || mode === 'watching') returnPoint.copy(director.position);
    distractionRemaining = HALLWAY_DISTRACTION;
    notice = 0;
    face(distractionPoint);
    changeMode('distracted');
    onFade?.('主任：嗯？什么东西');
    return true;
  }

  function tick(dt) {
    cooldown = Math.max(0, cooldown - dt);
    toiletUntil = Math.max(0, toiletUntil - dt);
    windowCooldown = Math.max(0, windowCooldown - dt);
    raidT = Math.max(0, raidT - dt);
    if (toiletSupervising) {
      if (inToilet()) {
        toiletSupervising = false;
        disengage();
      } else if (passedEscapeLine()) {
        toiletSupervising = false;
        toiletSupervisionPursuit = true;
        lastSeen.copy(playerPos);
        changeMode('chasing');
        onPursuit?.('stairs', speaker);
      } else {
        face(playerPos);
        return;
      }
    }
    if (toiletSupervisionPursuit && raidT <= 0) {
      const seen = visibleFrom(director.position);
      const separated = director.position.distanceTo(playerPos) > 15;
      if (isHidden() || pursuitStalled >= BLOCKED_SEARCH_LIMIT ||
          (!seen && separated && pursuitDistance >= MIN_PURSUIT_DISTANCE)) {
        toiletSupervisionPursuit = false;
        disengage();
      } else if (distance(playerPos) <= HALLWAY_CATCH && canTouch()) {
        beginQuestion();
      } else {
        if (seen) lastSeen.copy(playerPos);
        moveTo(lastSeen, HALLWAY_CATCH - 0.2, CHASE_SPEED, dt);
      }
      return;
    }
    if (mode === 'distracted') {
      distractionRemaining = Math.max(0, distractionRemaining - dt);
      face(distractionPoint);
      if (distractionRemaining <= 1e-8) {
        distractionRemaining = 0;
        changeMode(pursuitIsLethal ? 'searching' : 'returning');
        if (pursuitIsLethal) timer = SEARCH_TIME;
      }
      return;
    }
    // ---- "我去厕所"的倒计时（10 秒 / 第二次 8 秒）----
    // 用户 (m11160)：说了去厕所就必须真进厕所，否则他会追上来并质问
    // "你不是说去厕所吗？"，同时加较多可疑度。
    // 判定用 inToilet()（整间厕所的平面范围，不要求关隔间门）——
    // 他要确认的是"人往厕所走了"，不是"你躲好了"。
    if (toiletDeadline > 0) {
      if (inToilet()) {
        // 真到了，倒计时作废。注意这里不清 toiletUntil：
        // 那个是"暂时别再盯我"的免检窗口，让他真的等一会儿。
        toiletDeadline = 0;
      } else {
        toiletDeadline = Math.max(0, toiletDeadline - dt);
        if (toiletDeadline === 0) {
          heat(HEAT_TOILET_MISS);
          onCue?.('主任：你不是说去厕所吗？');
          onCue?.('他一直在等你拐进厕所 —— 你根本没去。');
          if (mode !== 'dialogue') alertPlayer(true);
        }
      }
    }
    // ---- "马上回教室"的 5 秒倒计时 ----
    // 说回教室是最省事的一条出路，所以必须真的回去：倒计时归零还没进教室，
    // 就按"当着我的面骗我"重罚，并立刻转成追击。
    if (classroomDeadline > 0) {
      // 有教室的楼层判"进教室"，没教室的楼层（一楼）判"离开这条走廊"。
      const ok = classroomStarts.length
        ? backInClassroom()
        : (playerPos.z < bandZ1 || playerPos.z > bandZ2 || Math.abs(playerPos.y - floorY) > 1.35);
      if (ok) {
        classroomDeadline = 0;
      } else {
        classroomDeadline = Math.max(0, classroomDeadline - dt);
        if (classroomDeadline === 0) {
          heat(HEAT_CLASSROOM_MISS);
          onCue?.('主任：我说了回教室。');
          onCue?.('他没再等，直接追了上来。');
          if (mode !== 'dialogue') alertPlayer(true);
        }
      }
    }
    // 只在"还没盯上你"的状态里才重新报警。
    // 近身感知（1.6m 内不看 mode）加上来之后，alerting 里每帧都会再判一次"发现了"，
    // 于是 alertPlayer() 把 timer 反复重置回 ALERT_TIME —— 主任永远停在 alerting、
    // 永远站定瞪着你、永远不进入 chasing，实测贴脸后 12 秒一直 alerting 不动。
    if (mode !== 'alerting' && mode !== 'chasing' && canDetectPlayer()) {
      if (hallwayOpening && caught > 0 && raidT <= 0) startSuspicious();
      else alertPlayer();
    }
    // 看到人优先，没看到才轮到听。听的判定按 0.25 秒节流，
    // 免得每帧都重新算朝向和距离（也避免 notice 在临界距离上抖）。
    hearClock -= dt;
    if ((mode === 'patrolling' || (hallwayOpening && mode === 'watching')) && hearClock <= 0) {
      hearClock = 0.25;
      if (hearsFootstep()) {
        if (hallwayOpening && caught === 0) alertPlayer();
        else startSuspicious();
      }
    }
    if (hallwayOpening && raidT <= 0 && (mode === 'chasing' || mode === 'searching')) {
      pursueHallway(dt);
      return;
    }
    if (mode === 'alerting') {
      face(playerPos);
      timer -= dt;
      // 用户要求（m09947）：alerting 已经是"我看见你了"，这时你转身跑进教室，
      // 他该跟进来，而不是当场收工回家 —— 原来这里带 playerInClassroom()，
      // 结果玩家一进教室门就直接 disengage()，永远转不到 chasing / searching，
      // 追猎那套代码根本没机会跑（实测 alerting 之后立刻变 watching）。
      // 现在只有"真的躲起来了"（隔间 / 垃圾桶 / 蹲花坛）才算甩掉他。
      if (!raidT && isHidden()) disengage();
      else if (hallwayOpening && raidT <= 0 && distance(playerPos) <= HALLWAY_CATCH && canTalk()) beginQuestion();
      // 搜捕期间不等 ALERT_TIME 站定瞪人，立刻转追击 —— 用户要的是"全员往你这边赶"。
      else if (raidT > 0 || timer <= 0) changeMode('chasing');
      // 用户要求（m11096）「让他在警告状态就已经可以开始追人」：
      // 原来 alerting 这一秒多是纯站定瞪人（只 face 不动脚），玩家转身走两步就拉开距离，
      // 观感是"他指着我骂但站着不动"。现在边逼近边警告 —— 速度给 0.7 倍追击速度，
      // 比正常追人慢（还留着"你可以站住解释"的余地），但绝不会被你原地晾着。
      else {
        if (hallwayOpening && visibleFrom(director.position)) lastSeen.copy(playerPos);
        const reach = (hallwayOpening ? HALLWAY_CATCH : TALK_RANGE) - 0.2;
        if (distance(playerPos) > reach) {
          const target = hallwayOpening ? lastSeen : playerPos;
          moveTo(target, reach, CHASE_SPEED * 0.7, dt, visibleFrom);
        }
      }
    } else if (mode === 'chasing') {
      // 搜捕期间不再因为"玩家在别的楼层 / 躲进教室 / 躲进隔间"就放弃 ——
      // A* 网格能爬楼梯（台阶高 0.167m < stepHeight 0.23m），他会真的追上来；
      // 隔间门也会被他推开。用户要的就是"所有 NPC 自动往你这边赶"。
      // 用户要求（m11096）「索敌有问题，很容易脱离追击状态」：
      // 原来这里只要玩家进教室、或换了一层楼，立刻 disengage() 回家 ——
      // 于是"跑进教室再跑出来"就是免费甩人。现在只认**真的躲起来**
      // （隔间 / 垃圾桶 / 蹲花坛），进教室、上下楼都不再是免死金牌。
      if (!raidT && isHidden()) {
        disengage();
      } else if (raidT > 0) {
        // ---- 全校搜捕：不盘问，贴到 RAID_CATCH 就当场按住（判死）----
        // 用户原话："全校搜捕期间……找到你了不会触发各自的对话，你是直接死的"。
        // 所以这里跳过 TALK_RANGE + beginQuestion 那一整套，直接判距离。
        // 追赶也不再看视线（visibleFrom）：广播已经报过位置，他就是知道你在哪。
        // 但躲藏有效：隔间门关上 / 钻进垃圾桶，他就停在附近原地转，不判死
        // （用户要的"厕所能躲"）。这条必须放在判距离之前。
        if (isHidden()) {
          closeTime = 0;
          if (distance(lastSeen) > 0.8) moveTo(lastSeen, 0.6, RAID_SPEED, dt);
          return;
        }
        lastSeen.copy(playerPos);
        // 用户 (m11234)：不能只看距离 —— 隔着一堵墙 / 一排砖沿贴脸站着也算"抓住"。
        // 加两条射线（胸位 + 膝下），任一被挡就不算抓到。
        if (distance(playerPos) <= RAID_CATCH && canTouch()) {
          closeTime += dt;
          if (closeTime >= RAID_CATCH_DELAY - 1e-8) {
            caught++;   // 计入"被主任拦下"的次数，结局统计用
            changeMode('returning');
            closeTime = 0;
            endGame?.('全校搜捕中被教导主任按住了。');
          }
        } else {
          closeTime = 0;
          moveTo(playerPos, RAID_CATCH - 0.2, RAID_SPEED, dt);
        }
      } else if (distance(playerPos) <= TALK_RANGE && canTalk()) {
        closeTime += dt;
        if (closeTime >= 0.35) beginQuestion();
        else moveTo(playerPos, TALK_RANGE - 0.2, CHASE_SPEED, dt, visibleFrom);
      } else {
        lastSeen.copy(playerPos);
        if (!visibleFrom(director.position)) {
          timer = SEARCH_TIME;
          changeMode('searching');
        } else moveTo(playerPos, TALK_RANGE - 0.2, CHASE_SPEED, dt, visibleFrom);
      }
    } else if (mode === 'searching') {
      // ---- 追猎：这个状态就是"你已经被发现了" ----
      // 用户要求（m09947）：原来这里是"走到 lastSeen 站 SEARCH_TIME 秒，
      // 到点没抓着就 disengage() 回家"，玩家只要跑快一点就能看着他走到
      // 你刚才站的位置然后一起松口气。现在改成真追：
      // 一直朝你当前位置追，只有**两条**路能让他放弃（用户原话只给了这两条）——
      //   ① 拉开 SEARCH_GIVE_UP（10 米）并且当前视锥看不见你；
      //   ② 你躲进躲藏点（隔间 / 垃圾桶 / 蹲花坛，isHidden）。
      // 注意：这里**不再**因为"玩家进教室"就放弃 —— 追猎途中你跑进教室，
      // 他也会跟进去，否则教室就成了随时可用的免死金牌。
      if (isHidden()) { disengage(); return; }
      const inSight = visibleFrom(director.position);
      if (inSight) lastSeen.copy(playerPos);
      const huntDistance = distance(playerPos);
      if (!inSight && ((huntDistance >= SEARCH_GIVE_UP && pursuitDistance >= MIN_PURSUIT_DISTANCE) ||
          pursuitStalled >= BLOCKED_SEARCH_LIMIT)) { disengage(); return; }
      // 追到能问话的距离就开始盘问 —— 追猎的终点是"拦住你问"，不是"抓你"。
      if (huntDistance <= TALK_RANGE && canTalk()) {
        closeTime += dt;
        if (closeTime >= 0.35) beginQuestion();
        else moveTo(playerPos, TALK_RANGE - 0.2, CHASE_SPEED, dt, visibleFrom);
      } else {
        closeTime = 0;
        // 追的是**玩家真实位置**，不是 lastSeen。
        // 原来这里用 `inSight ? playerPos : lastSeen`：你一转墙角，他就走到最后看见
        // 的那个点站住 —— path 空了、人不动，而"拉开 10 米"又没满足，
        // 于是永远定在那儿（教室老师那边实测过同样卡死）。
        // 用户要的是"会一直寻敌玩家"，那就当作他知道你大概在哪儿。
        moveTo(playerPos, TALK_RANGE - 0.2, CHASE_SPEED, dt, visibleFrom);
      }
    } else if (mode === 'returning') {
      if (distance(returnPoint) <= 0.32 && Math.abs(director.position.y - returnPoint.y) <= body.stepHeight) {
        director.rotation.y = -direction * Math.PI / 2;
        changeMode('patrolling');
      } else moveTo(returnPoint, 0.27, PATROL_SPEED, dt);
    } else if (mode === 'watching') {
      windowTime = Math.max(0, windowTime - dt);
      // 注意：这里**不**做发现判定。看窗户时他脸朝教室里（yaw=0），
      // 走廊上的人本来就不该被他"顺便"发现 —— 这正是用户报过的那个鬼畜，
      // 见 canDetectPlayer() 里的说明。所以 watching 只负责看够时间就转回巡逻。
      if (windowTime === 0) {
        director.rotation.y = -direction * Math.PI / 2;
        changeMode('patrolling');
      }
    } else if (mode === 'suspicious') {
      // 回头张望：脸朝声音方向，看得见就慢慢涨 notice，看不见就慢慢消。
      // 涨得比"明确发现"慢得多 —— 这是"好像听见了什么"，不是"看见你了"。
      face(noisePoint);
      if (suspiciousT > 0) suspiciousT -= dt;
      if (canSeeInFront()) {
        // 越近涨得越快。用户 (m11096)「回头张望看到角色好久才进入警告流程」：
        // 原来 12m 要 6 秒才涨满（100 / (12*0.5)），张望时间只有 1.4 秒，
        // 等于远处看见你根本走不到警告 —— 观感就是"他盯着你看半天没反应"。
        // 现在按距离线性但把下限抬到 0.8：1m 约 0.8 秒、6m 约 1.1 秒、12m 约 2.2 秒。
        notice = Math.min(100, notice + (100 / Math.max(0.8, distance(playerPos) * 0.18)) * dt);
      } else {
        notice = Math.max(0, notice - 40 * dt);
      }
      if (notice >= 100) alertPlayer();
      else if (notice <= 0 && suspiciousT <= 0) {
        notice = 0;
        director.rotation.y = -direction * Math.PI / 2;
        changeMode('patrolling');
      }
    } else if (mode === 'patrolling') patrol(dt);
  }

  function update(dt) {
    if (!hallwayActive || !Number.isFinite(dt) || dt <= 0 || ended || mode === 'dialogue') return;
    const x = director.position.x, z = director.position.z;
    const elapsed = dt;
    while (dt > 1e-8 && !ended && mode !== 'dialogue') {
      const stepTime = Math.min(dt, 0.05);
      const beforeX = director.position.x, beforeY = director.position.y, beforeZ = director.position.z;
      tick(stepTime);
      if (mode === 'alerting' || mode === 'chasing' || mode === 'searching') {
        const moved = Math.hypot(director.position.x - beforeX, director.position.y - beforeY, director.position.z - beforeZ);
        pursuitDistance += moved;
        pursuitStalled = moved > 0.005 ? 0 : pursuitStalled + stepTime;
      }
      dt -= stepTime;
    }
    const moving = Math.hypot(director.position.x - x, director.position.z - z) > 1e-4;
    // searching 现在也是真追猎（一直追到拉开 10 米且看不见），
    // 腿必须按 CHASE_SPEED 摆 —— 否则人是 5.2 m/s 滑过去、腿还按巡逻速度走。
    const hunting = mode === 'chasing' || mode === 'searching';
    const gait = raidT > 0 ? RAID_SPEED : hunting ? CHASE_SPEED : PATROL_SPEED;
    setTeacherWalking(director, moving && mode !== 'dialogue' && mode !== 'watching' && !ended, gait, elapsed);
  }

  function reset() {
    director.position.copy(home);
    body.vel.set(0, 0, 0);
    clearCache();
    direction = hallwayOpening ? -1 : 1;
    nextWindow = hallwayOpening ? windows.findLastIndex(x => x <= home.x) : 0;
    if (hallwayOpening) director.rotation.y = 0;
    interrogationStage = 1;
    distractionRemaining = 0;
    pursuitIsLethal = false;
    pursuitHeadStart = 0;
    windowTime = 0;
    timer = 0;
    caught = 0;
    // 被抓回档：给最长的一档冷却（14 秒）。原来这里是 4 秒，而回档的检查点
    // （教室后门 / 一楼楼梯口）本身就在走廊上，主任常常就站在几步之外 ——
    // 4 秒一到立刻又被他扑一次，观感就是"没有冷却"。
    cooldown = CAUGHT_COOLDOWN;
    ended = null;
    returnPoint.copy(home);
    lastSeen.copy(home);
    dialogueVersion++;
    toiletUsed = false;
    toiletUntil = 0;
    toiletDeadline = 0;
    toiletSupervising = false;
    toiletSupervisionPursuit = false;
    windowCooldown = 0;
    notice = 0;
    suspiciousT = 0;
    hearClock = 0;
    raidT = 0;
    classroomDeadline = 0;
    changeMode(hallwayActive ? 'patrolling' : 'frozen');
  }

  // 搜捕结束后 3 秒被 game.js 调用：直接拎回原位。
  // 主任在一楼，玩家跑到食堂二楼 / 三楼时他的 A* 上不了楼梯，
  // 会卡在一楼楼梯口一直"朝玩家赶"。瞬移比卡住好看。
  function goHome() {
    director.position.copy(home);
    body.vel.set(0, 0, 0);
    body.pos.set(home.x, home.y, home.z);
    body.onGround = true;
    clearCache();
    raidT = 0;
    closeTime = 0;
    lastSeen.copy(home);
    returnPoint.copy(home);
    notice = 0;
    suspiciousT = 0;
    hearClock = 0;
    classroomDeadline = 0;
    toiletDeadline = 0;
    toiletSupervising = false;
    toiletSupervisionPursuit = false;
    if (hallwayOpening) {
      direction = -1;
      nextWindow = windows.findLastIndex(x => x <= home.x);
      director.rotation.y = 0;
      distractionRemaining = 0;
      pursuitIsLethal = false;
      pursuitHeadStart = 0;
    }
    changeMode(hallwayActive ? 'patrolling' : 'frozen');
  }

  function getState() {
    const { x, y, z } = director.position;
    return { mode, direction, caught, cooldown, windowTime, toiletUntil, toiletDeadline, notice, suspiciousT, raidT,
      classroomDeadline, toiletSupervising, toiletSupervisionPursuit, pursuitDistance,
      ...(hallwayOpening ? { hallwayActive, interrogationStage, distractionRemaining } : {}),
      dialogueOpen: mode === 'dialogue', ended,
      director: { x, y, z, rotationY: director.rotation.y },
      // returnPoint / home 一起吐出来：排查"回不去原地、卡在走廊里"这类问题时
      // 只看 mode 和 path 看不出目标点到底在哪。
      returnPoint: { x: returnPoint.x, y: returnPoint.y, z: returnPoint.z },
      home: { x: home.x, y: home.y, z: home.z },
      path: path.map(({ x, y, z }) => ({ x, y, z })) };
  }

  reset();
  // alarm：全校搜捕时由 game.js 统一调用，直接进入警戒。
  // silent = true 表示"别自己喊话"（外面会喊一句统一的）；
  // raidSeconds > 0 表示"这是全校搜捕，接下来这么多秒里你会追进教室"。
  return { update, getState, reset, goHome, activateHallway, distractAt, alarm: (silent = false, raidSeconds = 0) => alertPlayer(silent, raidSeconds) };
}
