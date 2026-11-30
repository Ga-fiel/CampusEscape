import * as THREE from '../vendor/three/three.module.js';
import { setTeacherLookAt, setTeacherWalking } from './npc.js';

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

const BALL_TARGETS = 3;      // 要进几个球
const BALL_TRIES = 4;        // 每个球几次机会
const MISS_HEAT = 14;        // 少进一个球加多少可疑度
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

export function createSportsTeacher({ teacher, player, sports, showDialogue, onCue, onHeat }) {
  let mode = 'idle';     // idle | asking | drill | done
  let sport = null;      // 'basketball' | 'football'
  let attempt = 0;       // 正在投第几个球（0 起）
  let tries = 0;         // 这个球已经用掉几次机会
  let goals = 0;         // 进了几个
  let baseScore = 0;
  let baseShots = 0;
  let lastScore = 0;
  let lastShots = 0;
  let recycleT = 0;
  let leaveT = 0;
  let askCooldown = 0;
  let finished = false;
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

  function greet() {
    mode = 'asking';
    facePlayer();
    const shown = showDialogue({
      speaker: '体育老师',
      text: '哎，站住。上课时间在操场晃什么？你是哪个部的？',
      options: [
        { text: '篮球部的，我来练投篮', hint: '投进 3 个球', onSelect: () => beginDrill('basketball') },
        { text: '足球部的，我来练射门', hint: '踢进 3 个球', onSelect: () => beginDrill('football') },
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
    onCue('体育老师：那就按规矩来。');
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
      ? '体育老师：投进三个，每个球给你四次机会。'
      : '体育老师：踢进三个，每个球给你四次机会。');
  }

  function finish(ranAway = false) {
    const missed = Math.max(0, BALL_TARGETS - goals);
    mode = 'done';
    finished = true;
    if (missed === 0) {
      onCue('体育老师：可以啊，三个全进。去拿你的东西吧。');
    } else {
      onHeat(missed * MISS_HEAT);
      onCue(`体育老师：${goals} 个。${ranAway ? '还没练完就跑？' : '差得远，回去多练练。'}`);
      onCue(`测验没过 · 可疑度 +${missed * MISS_HEAT}%`);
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
      goals = score;
      attempt += 1;
      tries = 0;
      recycleT = RECYCLE_DELAY;
      if (goals >= BALL_TARGETS) {
        finish();
        return;
      }
      onCue(`体育老师：进了一个，还剩 ${BALL_TARGETS - goals} 个。`);
    } else if (shots > lastShots) {
      lastShots = shots;
      tries += 1;
      recycleT = RECYCLE_DELAY;
      if (tries >= BALL_TRIES) {
        attempt += 1;
        tries = 0;
        if (attempt >= BALL_TARGETS) {
          finish();
          return;
        }
        onCue('体育老师：这个球不算了，换下一个。');
      }
    }

    if (recycleT > 0) {
      recycleT -= dt;
      if (recycleT <= 0 && mode === 'drill') sports.recycleBall(sport);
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
    reset() {
      mode = 'idle';
      sport = null;
      attempt = 0;
      tries = 0;
      goals = 0;
      lastScore = 0;
      lastShots = 0;
      recycleT = 0;
      leaveT = 0;
      askCooldown = 1.5;
      finished = false;
      teacher.position.copy(home);
      teacher.rotation.y = HOME_YAW;
    },
    getState() {
      return {
        mode,
        sport,
        attempt,
        tries,
        goals,
        targets: BALL_TARGETS,
        triesPerBall: BALL_TRIES,
        finished,
        teacher: { x: teacher.position.x, y: teacher.position.y, z: teacher.position.z },
      };
    },
  };
}
