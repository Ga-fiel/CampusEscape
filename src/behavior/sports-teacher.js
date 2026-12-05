import * as THREE from '../../vendor/three/three.module.js';
import { setTeacherLookAt, setTeacherWalking } from '../actors/npc.js';
import { createNpcNavigation } from '../actors/npc-navigation.js';

// 体育老师：固定站在操场西侧入口，玩家一进操场就被叫住。
//
// 机制（照用户 m13164 的要求）：
//   1. 进操场直接触发对话，只触发一次（本局不再理你）。
//   2. 说自己是哪个部，就去做对应的测验：
//        篮球部 → 投进 3 个球     足球部 → 踢进 3 个球
//      每个球给 4 次机会（进了就换下一个球，4 次没进这个球就作废）。
//   3. 选完直接把玩家和老师一起传送到场地。
//   4. 少进一个球加一截可疑度，全中则不加。
//   5. 也可以直接说"我上体育课来拿道具"——不用测验，但当场加可疑度。
//
// 为什么测验要用 sports.recycleBall：sports.js 的球投出去会飞走、落地、滚远，
// 玩家每投一次都要跑半个球场捡球的话，"4 次机会"根本没法玩。

const FIELD = { x1: 56, x2: 106, z1: 2, z2: 56 };
// 测验期间"还在场地里"的判定范围。不能直接用 FIELD：
// 篮球场 COURT 是 x 33~53、z 6~21，整个在操场（x 56~106）西边外面，
// 一传送到篮筐下就被判成"跑出操场"、8 秒后直接弃考（踩过）。
const ARENA = {
  basketball: { x1: 32.5, x2: 53.5, z1: 5.5, z2: 21.5 },
  football: { x1: 62.5, x2: 99.5, z1: 8.5, z2: 49.5 },
};
const HOME = new THREE.Vector3(60.0, 0.06, 29.0);
// 模型正面朝 -Z，rotation.y = PI/2 之后正面朝 -X（西），玩家从西边通道进来正好撞上。
const HOME_YAW = Math.PI / 2;

const BALL_TARGETS = 3;      // 总共只有 3 个球
// 每个球只有一次机会。用户 m02669 原话："你只能用三个球，一个球没进加一定可疑度，
// 而不是每个球给四次机会，这个进球很简单"。
// 原来是"投进 3 个球，每个球给 4 次机会"—— 等于最多能投 12 次，
// 玩家乱按也能蒙进 3 个，测验没有任何压力。
// 现在是一球一投，没进就是没进，代价当场结算。
const BALL_TRIES = 1;
const MISS_HEAT = 14;        // 一个球没进加多少可疑度
const EXCUSE_HEAT = 22;      // 说"我在上体育课"直接加多少
const RECYCLE_DELAY = 2.6;   // 出手后多久把球送回脚边
const LEAVE_GRACE = 8;       // 中途跑出场地多久算弃考

// 测验场地：正对篮筐 / 正对球门，站上去按 F 就能进。
// 篮球西筐 (35.52, 3.14, 13.5)：站在 z=20.6 朝北（yaw 0）。
//   距离 7.1 米、篮筐比眼睛高 1.26 米，视线与篮筐的夹角约 10°，
//   低于 shoot() 自动瞄准的 14° 对齐阈值 —— 玩家只要不刻意低头就能自动瞄准。
//   站太近（5 米内）夹角会超过 14°，反而不触发自动瞄准，别往前挪。
// 足球西门 (63.96, 0.09, 28.65)：站在 x=67 朝西（yaw PI/2）距离 3 米。
//   再远球会先落地，而 checkGoal 要求球心离地 0.14 以上，贴地滚进去不算。
const SPOTS = {
  basketball: { pos: new THREE.Vector3(35.52, 0.3, 20.6), yaw: 0, stand: new THREE.Vector3(38.3, 0.26, 20.9) },
  football: { pos: new THREE.Vector3(67.0, 0.14, 28.65), yaw: Math.PI / 2, stand: new THREE.Vector3(69.8, 0.09, 30.9) },
};

// ---- 全校搜捕 ----
// 搜捕期间他也会离岗去追人。速度必须明显高于玩家跑速 5.6，
// 否则玩家按住 Shift 就永远安全。抓到即死（不弹测验对话）。
const RAID_SPEED = 7.4;
const RAID_CATCH = 1.6;

export function createSportsTeacher({ world, teacher, player, sports, showDialogue, onCue, onHeat, onCaught,
  // 玩家是否躲在完全看不见的地方（隔间门关上 / 钻进垃圾桶）。搜捕期间唯一有效的退路。
  isHidden = () => false,
  // 背包：greet() 要用它判断"辣条 + 请假条都在"时直接放行。
  inventory = null }) {
  let mode = 'idle';     // idle | asking | drill | done
  let sport = null;      // 'basketball' | 'football'
  let attempt = 0;       // 正在投第几个球（0 起）
  let tries = 0;         // 这个球已经用掉几次机会
  let goals = 0;         // 进了几个
  // 已经当场记过账的失球数。一球一投之后，投丢的那一刻就加 heat，
  // finish() 里只补"还没投就跑了"的那部分，避免重复加。
  let missedCharged = 0;
  // 球已经出手、还没判定进不进（等球飞到筐 / 落回地面）。
  // shots 在出手那一刻就 +1，score 要等命中才 +1，中间有约 1 秒的空窗。
  // 一球一投必须靠这个标志把"判丢"推迟到球回收那一刻，否则出手即判死。
  let shotPending = false;
  let baseScore = 0;
  let baseShots = 0;
  let lastScore = 0;
  let lastShots = 0;
  let recycleT = 0;
  let leaveT = 0;
  let askCooldown = 0;
  let finished = false;
  // 全校搜捕剩余秒数：> 0 时他离岗追人（A* 走遍校园），贴到 RAID_CATCH 直接判死。
  let raidT = 0;
  let raidPath = [];
  let raidRepath = 0;
  // 他原来完全没有移动能力（teacher.position 只在 beginDrill/finish/reset 里被写死）。
  // 搜捕要追人就必须有 A* 网格；world 没传进来时退化成直线追，不至于崩。
  const nav = world ? createNpcNavigation({ world, actor: teacher, doors: [], students: [], floorY: 0 }) : null;
  const home = HOME.clone();

  teacher.position.copy(home);
  teacher.rotation.y = HOME_YAW;

  function inField(p) {
    return p.x > FIELD.x1 + 0.5 && p.x < FIELD.x2 && p.z > FIELD.z1 + 0.5 && p.z < FIELD.z2 && p.y < 2.6;
  }

  // 测验期间用各自场地的范围，而不是操场。
  function inArena(p) {
    if (!sport) return true;
    const a = ARENA[sport];
    return p.x > a.x1 && p.x < a.x2 && p.z > a.z1 && p.z < a.z2 && p.y < 3.2;
  }

  function facePlayer() {
    const dx = player.body.pos.x - teacher.position.x;
    const dz = player.body.pos.z - teacher.position.z;
    teacher.rotation.y = Math.atan2(-dx, -dz);
  }

  // 搜捕期间能不能"伸手抓到你"。
  // 用户 (m11234)：不能只看距离 —— 隔着一堵墙贴脸站着也算"抓住"。
  // 两条射线（胸位 + 膝下），任一被挡就不算抓到；膝下那条专治
  // "蹲在矮墙 / 砖沿 / 器材箱后面，眼位射线从上方掠过"的假阳性。
  // world 没传进来时（退化成直线追的兜底路径）不做遮挡判定。
  const touchEye = new THREE.Vector3(), touchEye2 = new THREE.Vector3();
  function canTouch(p) {
    if (!world) return true;
    if (Math.abs(p.y - teacher.position.y) > 1.6) return false;
    touchEye.set(teacher.position.x, teacher.position.y + 1.35, teacher.position.z);
    touchEye2.set(p.x, p.y + (player.crouching ? 0.55 : 1.30), p.z);
    if (!world.hasLineOfSight(touchEye, touchEye2)) return false;
    touchEye.y = teacher.position.y + 0.45;
    touchEye2.y = p.y + 0.18;
    return world.hasLineOfSight(touchEye, touchEye2);
  }

  function greet() {
    // 用户要求（m09777）：身上有请假条就免问 —— 空白条也算（你正拿着条子到处跑，
    // 一看就是办手续的），不用再配辣条。
    // 注意只免这一处自动对话，不影响搜捕时的追击。
    if (inventory && (inventory.has('leave-slip') || inventory.has('leave-slip-blank'))) {
      finished = true;
      mode = 'done';
      return;
    }
    mode = 'asking';
    facePlayer();
    const shown = showDialogue({
      speaker: '体育老师',
      text: '哎，站住。上课时间在操场晃什么？',
      options: [
        { text: '篮球部的，老师让我去拿个球', hint: '投进 3 个球', onSelect: () => beginDrill('basketball') },
        { text: '足球部的，老师让我去拿个球', hint: '踢进 3 个球', onSelect: () => beginDrill('football') },
        { text: '我上体育课，来器材室拿道具', hint: '直接放行，但会被记住', onSelect: excuse },
      ],
    });
    // 已经有一个对话框在显示（主任正在盘问你之类），这次没弹出来：
    // 退回 idle，半秒后再试，别把状态卡在 asking 上。
    if (!shown) {
      mode = 'idle';
      askCooldown = 0.6;
      return;
    }
    onCue('体育老师：上课来操场作甚。');
  }

  function excuse() {
    mode = 'done';
    finished = true;
    onHeat(EXCUSE_HEAT);
    onCue('体育老师：行，快点啊，别在操场瞎转。');
    onCue(`体育老师记住了你的脸 · 可疑度 +${EXCUSE_HEAT}%`);
  }

  function beginDrill(kind) {
    const spot = SPOTS[kind];
    sport = kind;
    mode = 'drill';
    attempt = 0;
    tries = 0;
    goals = 0;
    missedCharged = 0;
    shotPending = false;
    lastScore = 0;
    lastShots = 0;
    recycleT = 0;
    leaveT = 0;
    const state = sports.getState();
    baseScore = state[kind].score;
    baseShots = state[kind].shots;
    player.teleport(spot.pos, spot.yaw);
    teacher.position.copy(spot.stand);
    teacher.rotation.y = Math.atan2(-(spot.pos.x - spot.stand.x), -(spot.pos.z - spot.stand.z));
    sports.recycleBall(kind);
    onCue(kind === 'basketball'
      ? '体育老师：三个球，看看你们篮球部的实力。'
      : '体育老师：三个球，看看你们足球部的实力。');
  }

  function finish(ranAway = false) {
    const missed = Math.max(0, BALL_TARGETS - goals);
    mode = 'done';
    finished = true;
    // 没进的球在投丢的那一瞬间就已经当场加过可疑度了（见 tickDrill），
    // 这里只补"还没投就跑了"的那部分，避免重复记账。
    const uncharged = Math.max(0, missed - missedCharged);
    if (uncharged > 0) onHeat(uncharged * MISS_HEAT);
    if (missed === 0) {
      onCue('体育老师：可以啊小子，有我当年风采。');
    } else if (uncharged > 0) {
      onCue(`体育老师：${goals} 个。还没练完就跑？`);
      onCue(`测验没过 · 可疑度 +${uncharged * MISS_HEAT}%`);
    } else {
      onCue(`体育老师：${goals} 个。你来干嘛来的`);
    }
    if (sport) sports.recycleBall(sport);
    teacher.position.copy(home);
    teacher.rotation.y = HOME_YAW;
  }

  function tickDrill(dt) {
    const state = sports.getState();
    const current = state[sport];
    const score = current.score - baseScore;
    const shots = current.shots - baseShots;

    if (score > lastScore) {
      lastScore = score;
      // 进球那一帧 shots 也 +1，必须同步 lastShots，否则下一帧还会走进出手分支。
      lastShots = shots;
      goals = score;
      shotPending = false;      // 这一投已经有结果（进了）
      attempt += 1;
      tries = 0;
      recycleT = RECYCLE_DELAY;
      if (goals >= BALL_TARGETS) {
        finish();
        return;
      }
      onCue('体育老师：好球啊小子');
    } else if (shots > lastShots) {
      lastShots = shots;
      tries = 1;
      // 球刚出手。**这一帧不能判投丢**：shots 是"投出"那一刻 +1，
      // 而 score 要等球飞到篮筐才 +1（约 1 秒）。
      // 原来每个球 4 次机会时这个时间差被 tries 计数盖住了；
      // 改成一球一投之后，出手即判死 —— 实测"进了 1 个但 missed 也 +1、
      // heat 照涨 13.5"，球员全中也照样被判不及格。
      // 现在把"算不算丢"推迟到球回收那一刻（recycleT 归零）。
      shotPending = true;
      recycleT = RECYCLE_DELAY;
    }

    if (recycleT > 0) {
      recycleT -= dt;
      if (recycleT <= 0 && mode === 'drill') {
        // 球回来了还没进 → 这一投才算丢。一球一投，当场记账。
        // 原来要等三个球全打完才在 finish 里一次性加 heat，
        // 玩家投丢时完全没有反馈，也不知道自己已经完蛋了。
        if (shotPending) {
          shotPending = false;
          attempt += 1;
          missedCharged += 1;
          onHeat(MISS_HEAT);
          if (attempt >= BALL_TARGETS) {
            finish();
            return;
          }
          onCue('体育老师：行不行啊你');
          onCue(`投丢一个 · 可疑度 +${MISS_HEAT}%`);
        }
        sports.recycleBall(sport);
      }
    }

    if (inArena(player.body.pos)) leaveT = 0;
    else {
      leaveT += dt;
      if (leaveT > LEAVE_GRACE) finish(true);
    }
  }

  return {
    update(dt) {
      if (askCooldown > 0) askCooldown -= dt;
      // ---- 全校搜捕：离岗追人 ----
      // 用户原话："全校搜捕期间，所有 NPC 都会自动往你这边赶并且获得大量的移动速度加成，
      // 而且找到你了不会触发各自的对话，你是直接死的"。
      // 所以搜捕期间完全跳过 idle/asking/drill 那套测验流程，只追人。
      raidT = Math.max(0, raidT - dt);
      if (raidT > 0) {
        const p = player.body.pos;
        const dx = p.x - teacher.position.x, dz = p.z - teacher.position.z;
        const distance = Math.hypot(dx, dz);
        teacher.rotation.y = Math.atan2(-dx, -dz);
        setTeacherLookAt(teacher, p);
        // 躲好了（隔间门关上 / 钻进垃圾桶）= 找不到人，停下不抓。
        // 必须放在判距离之前，否则他会隔着桶壁抓人。
        if (isHidden()) {
          setTeacherWalking(teacher, false, RAID_SPEED, dt);
          return;
        }
        if (distance <= RAID_CATCH && canTouch(p)) {
          setTeacherWalking(teacher, false, RAID_SPEED, dt);
          raidT = 0;
          onCaught?.('全校搜捕中被体育老师抓住了。');
          return;
        }
        raidRepath -= dt;
        if (nav) {
          if (raidRepath <= 0 || !raidPath.length) {
            raidRepath = 0.45;
            raidPath = nav.plan(p, RAID_CATCH - 0.35);
            if (!raidPath.length && distance > 1) raidPath = [{ x: p.x, y: p.y, z: p.z }];
          }
          while (raidPath.length && nav.distance(raidPath[0]) <= 0.25) raidPath.shift();
          const next = raidPath[0];
          if (next) nav.step(next, RAID_SPEED, dt);
        } else if (distance > 0.05) {
          // 兜底：没有 world 就直线追（会撞墙，但至少不会站桩）。
          teacher.position.x += dx / distance * RAID_SPEED * dt;
          teacher.position.z += dz / distance * RAID_SPEED * dt;
        }
        setTeacherWalking(teacher, true, RAID_SPEED, dt);
        return;
      }
      if (mode === 'idle') {
        if (!finished && askCooldown <= 0 && inField(player.body.pos)) greet();
        setTeacherWalking(teacher, false, 1, dt);
        setTeacherLookAt(teacher, inField(player.body.pos) ? player.body.pos : null);
        return;
      }
      if (mode === 'asking') {
        // 对话还没选完：老师看着你，别动。
        setTeacherLookAt(teacher, player.body.pos);
        return;
      }
      if (mode === 'drill') {
        setTeacherLookAt(teacher, player.body.pos);
        tickDrill(dt);
        return;
      }
      setTeacherWalking(teacher, false, 1, dt);
      setTeacherLookAt(teacher, null);
    },
    // 搜捕结束后 3 秒被 game.js 调用：直接拎回原位。
    // 他原本没有寻路能力（搜捕才加的），跨楼层追人更容易卡住。
    goHome() {
      mode = 'idle';
      sport = null;
      attempt = 0;
      tries = 0;
      goals = 0;
      missedCharged = 0;
      shotPending = false;
      recycleT = 0;
      leaveT = 0;
      askCooldown = 1.5;
      raidT = 0;
      raidPath = [];
      raidRepath = 0;
      teacher.position.copy(home);
      teacher.rotation.y = HOME_YAW;
      if (nav) {
        nav.body.vel.set(0, 0, 0);
        nav.body.pos.set(home.x, home.y, home.z);
        nav.body.onGround = true;
        nav.clearCache();
      }
      setTeacherWalking(teacher, false, 1, 0.016);
      setTeacherLookAt(teacher, null);
    },
    reset() {
      mode = 'idle';
      sport = null;
      attempt = 0;
      tries = 0;
      goals = 0;
      missedCharged = 0;
      shotPending = false;
      lastScore = 0;
      lastShots = 0;
      recycleT = 0;
      leaveT = 0;
      askCooldown = 1.5;
      finished = false;
      raidT = 0;
      raidPath = [];
      raidRepath = 0;
      teacher.position.copy(home);
      teacher.rotation.y = HOME_YAW;
    },
    // 全校搜捕：由 game.js 统一调用，立刻离岗去追人。
    raid(silent = true, raidSeconds = 0) {
      raidT = Math.max(raidT, raidSeconds > 0 ? raidSeconds : 20);
      raidPath = [];
      raidRepath = 0;
      if (!silent) onCue('体育老师：操场上的，都给我站住。');
    },
    getState() {
      return {
        mode,
        sport,
        attempt,
        tries,
        goals,
        missed: missedCharged,
        targets: BALL_TARGETS,
        triesPerBall: BALL_TRIES,
        finished,
        raidT,
        teacher: { x: teacher.position.x, y: teacher.position.y, z: teacher.position.z },
      };
    },
  };
}
