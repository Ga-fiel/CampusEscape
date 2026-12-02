import * as THREE from '../vendor/three/three.module.js';
import { setTeacherLookAt, setTeacherWalking } from './npc.js';

// 操场东北角那堂体育课 —— 混进队伍、报数、解散、找朋友代签。
//
// 用户定的流程（m07389 / m07403 / m08984 / m09213）：
//   ① 靠近队伍按 F 混进去：随机挑一个同学，把他的建模藏起来，玩家顶替他的位置
//   ② 朋友（五彩刺头那位）提醒"记住你前面有几个人"
//   ③ 4 秒观察时间：队伍按 S 型顺序依次报 1、2、3……
//   ④ 老师问"轮到你了，报数"，弹三个选项，选错加可疑值
//   ⑤ 老师喊"解散！"，同学各自走到活动区的固定位置
//   ⑥ 拿着辣条找朋友，换一张签好字的请假条
//
// 设计上的几个约束（都在别处踩过坑）：
//   · 报数播报用 notify，不用 showDialogue —— game.js 里六个 NPC 的 update 门禁是
//     (raiding || !dialogue)，一旦常驻对话框，全体 NPC 会跟着冻住。
//   · 解散后的移动用纯数学，不碰 npc-navigation —— 那边有 PLANS_PER_FRAME=1 的
//     每帧规划配额（为搜捕卡顿加的），三十个人同时要路径会排队几十帧像卡死。
//   · 队伍状态不放 sports-teacher.js：那个文件的 update 开头就是
//     `if (raidT > 0) { ... return; }`，goHome() 还会把 mode 硬重置成 idle。

const S_IDLE = 'idle';
const S_OBSERVE = 'observe';
const S_ASK = 'ask';
const S_DONE = 'done';
const S_DISMISSED = 'dismissed';

const OBSERVE_TIME = 4.0;      // 用户要的 4 秒观察时间
const REPORT_STEP = 0.30;      // 每秒约 3 个人报数
const WRONG_HEAT = 10;         // 报错数的可疑值
const SIGN_HEAT = 0;           // 代签本身不加可疑值（在队伍里已经担过风险）
const WALK_SPEED = 2.4;        // 解散后走去活动区的速度

// 玩家能顶替的格子：按报数顺序排在前 11 个里随机挑。
// 理由：4 秒 ÷ 0.3 秒 = 最多播 13 个数，排太后玩家根本数不完，
// 那就变成纯猜了。前 11 个保证"观察时间"真的够用。
const JOIN_RANGE = 11;

export function createPeClass({
  scene,
  player,
  peClass,
  inventory,
  notify,
  onCue,
  onHeat = () => {},
  showDialogue,
  isBusy = () => false,        // 已有对话框 / 结局时不要抢
}) {
  const { teacher, students, slots, origin, rows, perRow, colGap, friendIndex } = peClass;

  let phase = S_IDLE;
  let observeT = 0;
  let reportT = 0;
  let reportIndex = 0;
  let reportTotal = 0;
  let mySlot = -1;          // 玩家顶替的 slots 下标
  let myNumber = 0;         // 玩家该报的数
  let dismissedT = 0;
  let answered = false;
  let dialogOpen = false;

  // ---- 报数顺序：S 型 ----
  // 第一排（离老师最近，row 0）从"最右边"开始向左。
  // 学生面向 +x（yaw = -PI/2），按 player.js 的 (fx,fz)=(-sin,-cos) 推，
  // 他的右手边是 +z —— 所以"最右边"是 z 最大的那个，也就是 col = perRow-1。
  const order = [];
  for (let r = 0; r < rows; r += 1) {
    const leftToRight = r % 2 === 0;
    for (let k = 0; k < perRow; k += 1) {
      const c = leftToRight ? perRow - 1 - k : k;
      order.push(r * perRow + c);
    }
  }

  // ---- 解散后的活动区：三五成群，两人面对面、多人围圈 ----
  // 用户原话（m07403）"同学们三五成群的在操场上散步"，
  // 之后又补（m09721）"操场那么大，旁边器材那么多，分散的范围完全可以扩的很大，
  // 然后做出几个人在聊天的感觉，比如两人面对面，或者多人围个圈"。
  // 第一版是每人走到一张均匀网格上（像列队走格子），第二版是 7 个紧凑小圈，
  // 都被嫌"抽象"。这一版把 9 个小组铺满整个操场，组内按人数摆成
  // 两人对视 / 三角 / 四角 / 五人圈，各自朝向圈心，看着像在说话。
  const GROUP_SIZES = [2, 2, 3, 3, 4, 4, 4, 4, 4];   // 合计 30，和队伍人数一致
  const GROUP_CENTERS = [
    [61.0, 7.5],    // 西北角，跑道边
    [73.0, 11.5],
    [93.5, 6.0],    // 东北，器材室那侧
    [102.0, 15.5],  // 东侧
    [62.5, 24.5],   // 西侧跑道
    [81.0, 19.0],
    [97.5, 28.0],
    [68.0, 40.0],   // 南侧
    [88.5, 47.5],   // 南侧远处
  ];

  function groupOf(index) {
    let acc = 0;
    for (let g = 0; g < GROUP_SIZES.length; g += 1) {
      acc += GROUP_SIZES[g];
      if (index < acc) return { group: g, seat: index - (acc - GROUP_SIZES[g]), size: GROUP_SIZES[g] };
    }
    return { group: GROUP_SIZES.length - 1, seat: 0, size: GROUP_SIZES[GROUP_SIZES.length - 1] };
  }

  function activityTarget(index) {
    const { group, seat, size } = groupOf(index);
    const [cx, cz] = GROUP_CENTERS[group];

    // 两人组：面对面站着，中间留约 1.1 米，各朝对方 —— 一眼就是"在说话"。
    if (size === 2) {
      const half = 0.55;
      const x = seat === 0 ? cx - half : cx + half;
      const z = cz + (seat === 0 ? -0.06 : 0.06);   // 稍微错开，不是笔直一条线
      const yaw = seat === 0 ? -Math.PI / 2 : Math.PI / 2;
      return { x, z, yaw };
    }

    // 三人以上：围成一个圈，都朝圈心。
    // 半径按人数给，人越多圈越大（三人贴得近，五人松一些）。
    const base = size === 3 ? 0.90 : size === 4 ? 1.10 : 1.32;
    const radius = base + ((index * 37) % 7) / 7 * 0.22;   // 抖一点，别是标准圆
    const angle = (seat / size) * Math.PI * 2 + group * 1.13;
    const x = cx + Math.cos(angle) * radius;
    const z = cz + Math.sin(angle) * radius;
    // 朝圈心，再抖 ±0.1 弧度，免得所有人像罗盘一样齐。
    const yaw = Math.atan2(-(cx - x), -(cz - z)) + ((index % 5) - 2) * 0.10;
    return { x, z, yaw };
  }

  // 老师解散后往场边挪几步，不站在原地盯着队伍。
  const teacherExit = new THREE.Vector3(origin.x + 1.5, origin.y, origin.z + 6.0);
  let teacherWalking = false;

  const walkTargets = new Map();   // studentIndex -> { x, z, yaw, delay }
  // 已经走到活动区的人：记下朝向基准，用来做"聊天时轻微转身"的摆动。
  const settled = new Map();       // studentIndex -> baseYaw

  function slotOf(index) {
    return slots[index];
  }

  function modelOf(index) {
    return students[index];
  }

  // ---- 混进队伍 ----
  function canJoin() {
    if (phase !== S_IDLE) return false;
    if (player.pinned || player.hiddenIn || player.sitting) return false;
    return true;
  }

  function join() {
    if (!canJoin()) return false;
    if (!inventory.has('leave-slip-blank')) {
      notify('得先弄到一张没签字的请假条 —— 站进队伍也没用。');
      return false;
    }
    // 随机挑一个前 JOIN_RANGE 个位置（跳过朋友：他还得给你签字）。
    const pool = order.slice(0, JOIN_RANGE).filter(i => i !== friendIndex);
    const pick = pool[Math.floor(Math.random() * pool.length)];
    mySlot = pick;
    myNumber = order.indexOf(pick) + 1;

    const slot = slotOf(pick);
    const model = modelOf(pick);
    // 藏起被顶替的那位（他"去厕所了"）。
    model.visible = false;

    // 先把人搬进格子，再上钉 —— 顺序反了会立刻脱钉：
    // player.update 里判的是"离钉点超过 0.3 米就自动离队"，
    // 玩家站在队伍外按 F 时离格子有好几米，一帧就被判成"自己走开了"。
    player.teleport(new THREE.Vector3(slot.x, slot.y, slot.z), -Math.PI / 2);
    player.pinned = { x: slot.x, y: slot.y, z: slot.z, yaw: -Math.PI / 2 };

    phase = S_OBSERVE;
    observeT = OBSERVE_TIME;
    reportT = 0;
    reportIndex = 0;
    // 玩家前面有 myNumber - 1 个人要报数。
    reportTotal = myNumber - 1;
    answered = false;

    onCue('体育老师：站好了啊，别东张西望。');
    notify('朋友（五彩头发那个）：记住你前面有几个人 —— 一会儿别报错。');
    return true;
  }

  // ---- 报数播报 ----
  function announceNext() {
    if (reportIndex >= reportTotal) return false;
    const who = order[reportIndex];
    reportIndex += 1;
    const slot = slotOf(who);
    notify(`第 ${slot.row + 1} 排的同学：${reportIndex}`);
    return true;
  }

  function askPlayer() {
    phase = S_ASK;
    onCue('体育老师：轮到你了，报数。');
    const correct = myNumber;
    // 两个错项：优先 ±1、±2，保证和正确答案、彼此都不重复。
    const candidates = [correct - 1, correct + 1, correct - 2, correct + 2, correct + 3];
    const wrongs = [];
    for (const value of candidates) {
      if (value >= 1 && value !== correct && !wrongs.includes(value)) wrongs.push(value);
      if (wrongs.length === 2) break;
    }
    const options = [
      { text: String(correct), onSelect: () => answer(true) },
      { text: String(wrongs[0]), onSelect: () => answer(false) },
      { text: String(wrongs[1]), onSelect: () => answer(false) },
    ];
    // 打乱，别让正确答案永远在第一项。
    for (let i = options.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [options[i], options[j]] = [options[j], options[i]];
    }
    dialogOpen = true;
    const shown = showDialogue({ speaker: '体育老师', text: '轮到你了，报数。', options });
    if (!shown) {
      // 已有别的对话框占着：等它关掉再问，别把状态卡死。
      dialogOpen = false;
      phase = S_OBSERVE;
      observeT = 0.8;
      return;
    }
    for (const option of options) {
      const inner = option.onSelect;
      option.onSelect = () => {
        dialogOpen = false;
        inner();
      };
    }
  }

  function answer(correct) {
    if (answered) return;
    answered = true;
    if (correct) {
      onCue('体育老师：嗯。下一个。');
    } else {
      onHeat(WRONG_HEAT);
      onCue('体育老师：你这小同学看挺面生啊。');
      onCue(`报错了数 · 可疑度 +${WRONG_HEAT}%`);
    }
    phase = S_DONE;
    observeT = 1.6;
  }

  // ---- 解散 ----
  function dismiss() {
    phase = S_DISMISSED;
    dismissedT = 0;
    if (player.pinned) player.pinned = null;
    onCue('体育老师：解散！');
    teacherWalking = true;
    // 每个人一个错开的起步延迟（0~1.1 秒），看起来是一群人陆续散开，
    // 而不是三十个人同一帧集体转身。
    for (let i = 0; i < students.length; i += 1) {
      const model = students[i];
      // 玩家顶替的那位这时候"上完厕所回来了" —— 不恢复的话解散后永久少一个人。
      model.visible = true;
      const spot = activityTarget(i);
      walkTargets.set(i, { ...spot, delay: (i * 0.37) % 1.1 });
    }
  }

  function reset() {
    phase = S_IDLE;
    observeT = 0;
    reportT = 0;
    reportIndex = 0;
    reportTotal = 0;
    mySlot = -1;
    myNumber = 0;
    dismissedT = 0;
    answered = false;
    dialogOpen = false;
    teacherWalking = false;
    walkTargets.clear();
    settled.clear();
    if (player.pinned) player.pinned = null;
    for (let i = 0; i < students.length; i += 1) {
      const model = students[i];
      model.visible = true;
      model.position.copy(model.userData.home);
      model.rotation.y = -Math.PI / 2;
    }
    teacher.position.copy(origin);
    teacher.rotation.y = Math.PI / 2;
  }

  // ---- 交互点：混进队伍 ----
  const joinSpot = {
    id: 'pe-class-join',
    type: 'peJoin',
    get label() {
      if (phase === S_DISMISSED) return '体育课已经解散了';
      if (phase !== S_IDLE) return '队伍正在报数';
      return '混进体育课的队伍';
    },
    mesh: students[friendIndex]?.children?.[0] || teacher,
    isNearby(player) {
      if (phase !== S_IDLE) return false;
      // 注意：updateTarget() 传进来的是 player 实例，不是坐标 ——
      // 必须自己取 player.body.pos，直接读 p.y 会拿到 undefined。
      const p = player.body.pos;
      // 站在朋友旁边时要优先"递辣条"，不能让"混进队伍"把这个交互吃掉
      // （joinSpot 在 interactables 里排在前面，范围又大，实测会抢）。
      const friend = students[friendIndex];
      if (friend && Math.hypot(p.x - friend.position.x, p.z - friend.position.z) < 1.9) return false;
      // 队伍中心：第一排中间那个格子。
      const cx = origin.x - 5.0 - 0.85;
      return Math.abs(p.y - origin.y) < 2.0 &&
        Math.abs(p.x - cx) < 7.5 &&
        Math.abs(p.z - origin.z) < 8.5;
    },
    interact() {
      return join();
    },
  };

  // ---- 交互点：朋友（递辣条） ----
  const friendSpot = {
    id: 'pe-class-friend',
    type: 'friend',
    label: '递一包辣条',
    mesh: students[friendIndex]?.children?.[0] || teacher,
    isNearby(player) {
      const model = students[friendIndex];
      if (!model) return false;
      // 同 joinSpot：传进来的是 player 实例。
      const p = player.body.pos;
      return Math.abs(p.y - model.position.y) < 2.0 &&
        Math.hypot(p.x - model.position.x, p.z - model.position.z) < 1.8;
    },
    interact() {
      const model = students[friendIndex];
      if (!model || !model.visible) {
        notify('那个位置的同学不见了。');
        return false;
      }
      if (inventory.has('leave-slip')) {
        notify('朋友：已经帮你签过了，快走吧。');
        return false;
      }
      if (!inventory.has('leave-slip-blank')) {
        notify('朋友：你请假条呢？空着手我怎么给你签。');
        return false;
      }
      if (!inventory.has('spicy-snack')) {
        notify('朋友：空手来的？连包辣条都没有，我凭什么帮你签。');
        return false;
      }
      inventory.remove('spicy-snack');
      inventory.remove('leave-slip-blank');
      inventory.add('leave-slip', '请假条');
      if (SIGN_HEAT > 0) onHeat(SIGN_HEAT);
      notify('朋友把辣条塞进兜里，掏出笔在你的请假条上签了字。');
      onCue('朋友：行了，快走，别让老师看见。');
      return true;
    },
  };

  function update(dt) {
    // 玩家自己从格子里走掉了（player.update 里按住方向键 0.4 秒就会脱钉）：
    // 把被顶替的那位放回原位、队伍回到待命 —— 否则那个学生永远隐身，
    // 队伍里也就一直缺一个人。
    if (phase !== S_IDLE && phase !== S_DISMISSED && !player.pinned && mySlot >= 0) {
      const model = students[mySlot];
      if (model) {
        model.visible = true;
        model.position.copy(model.userData.home);
        model.rotation.y = -Math.PI / 2;
      }
      phase = S_IDLE;
      mySlot = -1;
      myNumber = 0;
      reportIndex = 0;
      reportTotal = 0;
      notify('你从队伍里退了出来。');
      return;
    }
    if (phase === S_OBSERVE) {
      observeT -= dt;
      // 前面的人依次报数（每秒约 3 个）。
      reportT -= dt;
      if (reportT <= 0) {
        if (announceNext()) reportT = REPORT_STEP;
      }
      setTeacherLookAt(teacher, player.body.pos);
      setTeacherWalking(teacher, false, 1, dt);
      if (observeT <= 0) {
        // 还没报完的一口气补齐，然后问玩家。
        while (announceNext()) { /* 补播 */ }
        askPlayer();
      }
      return;
    }
    if (phase === S_ASK) {
      setTeacherLookAt(teacher, player.body.pos);
      setTeacherWalking(teacher, false, 1, dt);
      // 对话框被别的东西顶掉（例如搜捕把 dialogue 清了）→ 退回观察态重来。
      if (!dialogOpen) {
        phase = S_OBSERVE;
        observeT = 0.6;
        reportTotal = myNumber - 1;
        reportIndex = 0;
      }
      return;
    }
    if (phase === S_DONE) {
      observeT -= dt;
      setTeacherLookAt(teacher, null);
      setTeacherWalking(teacher, false, 1, dt);
      if (observeT <= 0) dismiss();
      return;
    }
    if (phase === S_DISMISSED) {
      dismissedT += dt;
      setTeacherLookAt(teacher, null);
      // 老师自己也走开 —— 解散后还杵在原地盯人，很像在罚站。
      if (teacherWalking) {
        const tdx = teacherExit.x - teacher.position.x;
        const tdz = teacherExit.z - teacher.position.z;
        const tdist = Math.hypot(tdx, tdz);
        if (tdist < 0.15) {
          teacherWalking = false;
          setTeacherWalking(teacher, false, 1, dt);
        } else {
          const tstep = Math.min(tdist, 1.9 * dt);
          teacher.position.x += tdx / tdist * tstep;
          teacher.position.z += tdz / tdist * tstep;
          teacher.rotation.y = Math.atan2(-tdx, -tdz);
          setTeacherWalking(teacher, true, 1.9, dt);
        }
      } else {
        setTeacherWalking(teacher, false, 1, dt);
      }
      // 解散后同学各走各的：纯数学直线移动，不做寻路。
      for (const [index, target] of walkTargets) {
        const model = students[index];
        if (!model) continue;
        // 起步延迟：一群人陆续散开，而不是同一帧集体转身。
        if (target.delay > 0) { target.delay -= dt; continue; }
        const dx = target.x - model.position.x;
        const dz = target.z - model.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 0.12) {
          model.position.x = target.x;
          model.position.z = target.z;
          model.rotation.y = target.yaw;
          walkTargets.delete(index);
          settled.set(index, target.yaw);
          continue;
        }
        // 太远了就直接传送（用户允许："如果寻路会卡就直接传送"）。
        if (distance > 26) {
          model.position.x = target.x;
          model.position.z = target.z;
          model.rotation.y = target.yaw;
          walkTargets.delete(index);
          settled.set(index, target.yaw);
          continue;
        }
        const step = Math.min(distance, WALK_SPEED * dt);
        model.position.x += dx / distance * step;
        model.position.z += dz / distance * step;
        model.rotation.y = Math.atan2(-dx, -dz);
      }
      // 站定之后给一点极轻的转身摆动 —— 三十个人全像雕像一样定住太死板，
      // 每人相位不同、幅度只有 ±0.09 弧度，看起来像在跟圈里的人说话。
      for (const [index, baseYaw] of settled) {
        const model = students[index];
        if (!model) continue;
        model.rotation.y = baseYaw + Math.sin(dismissedT * 0.9 + index * 1.7) * 0.09;
      }
      return;
    }
    // idle：老师站在原位看着队伍
    setTeacherWalking(teacher, false, 1, dt);
    setTeacherLookAt(teacher, null);
  }

  // 搜捕一开始就被 game.js 叫到：队伍立刻解散，玩家被踢出格子。
  function onRaidStart() {
    if (phase === S_IDLE || phase === S_DISMISSED) return;
    phase = S_IDLE;
    dialogOpen = false;
    if (player.pinned) player.pinned = null;
    walkTargets.clear();
    settled.clear();
    teacherWalking = false;
    for (let i = 0; i < students.length; i += 1) {
      const model = students[i];
      model.visible = true;
      model.position.copy(model.userData.home);
      model.rotation.y = -Math.PI / 2;
    }
    mySlot = -1;
    myNumber = 0;
    notify('体育老师：都散了都散了！');
  }

  function getState() {
    return {
      phase,
      mySlot,
      myNumber,
      answered,
      observe: Math.max(0, observeT),
      reported: reportIndex,
      reportTotal,
      dismissed: phase === S_DISMISSED,
      moving: walkTargets.size,
    };
  }

  reset();

  return {
    update,
    getState,
    reset,
    onRaidStart,
    interactables: [joinSpot, friendSpot],
    isBusy: () => dialogOpen,
  };
}
