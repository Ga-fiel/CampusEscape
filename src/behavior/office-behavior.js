import * as THREE from '../../vendor/three/three.module.js';
import { setOfficeTeacherPose, setTeacherLookAt } from '../actors/npc.js';
import { createNpcNavigation } from '../actors/npc-navigation.js';
import { createSearchRhythm, advance as advanceSearch, inDanger, SEARCH_SWEEP_SECONDS } from './search-rhythm.js';

export function createOfficeBehavior({ world, level, officeTeachers, player, camera, inventory, worldRandom,
  sound, notify, showDialogue, fadeText, addHeatAmount, hasMetZhangsan, isDeskBlocked, onDeskBump }) {
  const officeDoor = level.interactables.find(item => item.id === 'office-door');
  const officeNav = createNpcNavigation({ world, actor: { position: player.body.pos, rotation: { y: 0 } },
    doors: [officeDoor], students: [], floorY: 2 * level.fh, halfWidth: player.body.halfW });
  officeNav.body.height = player.body.height;
  const officeExit = level.officeDoorSpot.clone();
  officeExit.z = level.officeBounds.z1 - 1.35;
  let officeEscort = null;
  let touchingBooks = false;
  let officeAttention = 0;
  let officeGrace = 0;
  let officeSeen = false;
  let officeNoise = 0;
  let officeListen = 0;
  let officeListenCue = 0;
  const officeEye = new THREE.Vector3();
  const officeListenPoint = new THREE.Vector3();
  const officeBooks = level.officeBooks || [];
  // ---- 二次进入 / 交过卷子 ----
  // officeVisits        被赶出去过几次（只用来记录，HUD 不显示）
  // officeReentryPending 下次再进来要弹"你怎么又进来了"
  // officeSlipGiven     卷子给他看过：本次游戏内一直不再管你
  // officeBookBumps     交过卷子之后又碰了几次卷子堆
  // officeComplained    已经埋怨过一次
  let officeVisits = 0;
  let officeReentryPending = false;
  let officeSlipGiven = false;
  let officeBookBumps = 0;
  let officeComplained = false;

  // 办公桌抽屉：按 F 开始，空格把指针停在黄区。
  // deskSpots     两个抽屉的交互点（school.js 的 office-desk-0/1）
  // slipDesk      请假条藏在哪个抽屉（开局随机）
  // deskOpened    哪些抽屉已经被翻开了
  // deskTarget    当前正在翻的抽屉下标
  const deskSpots = level.interactables.filter(item => item.type === 'deskSearch');
  const slipDesk = deskSpots.length ? Math.floor(worldRandom() * deskSpots.length) : -1;
  const deskOpened = new Set();
  let deskTarget = null;
  let deskRhythm = null;
  let deskArrowPhase = 0;
  // ---- 抽屉响了的三种结局（用户 m01584 第 4 条）----
  // officeDeskRacket  已经响过几次（0 = 没响过）
  // officeDeskRetry   靠卷子进来的，响一次还有一次机会
  // officeSealed      彻底封死：门锁上，整场游戏不能靠请假条通关
  let officeDeskRacket = 0;
  let officeDeskRetry = false;
  let officeSealed = false;
  let officeFailed = false;
  let officeThoughtShown = false;
  // 贴着书堆走路时，噪声距离放大这么多米 —— 书堆是纸，蹭一下就响。
  const OFFICE_BOOK_HEAR = 3.0;
  // 听到声音之后"抬头张望"的时长（秒）。这段时间里他站着往声源方向看，
  // 你要是还站着不动，视线一确认就开始攒可疑度。
  const OFFICE_LISTEN_TIME = 1.8;
  // 注意值攒到多少才开口。
  // 历史：1.0 → 2.2（"刚跨进门框就被拦住，太灵敏"）→ 0.9（用户实测 2.2 太钝：
  // 大摇大摆走到桌前他还在低头批卷子）。现在窗口 0.8~1.0 秒，取 0.9。
  // 注意 officeAttention 是"看见"时 +dt 累积，所以这个值直接就是秒数。
  const OFFICE_ALERT_TIME = 0.9;
  for (const t of officeTeachers) t.pose = 'writing';

  // line：押送结束时老师说的那句话。不传就是默认的"先出去，等我批完这几份"。
  // 抽屉响了被赶出去那种情况要说别的（"你搞什么叮叮当当的"），所以留个口子。
  // opener：押送**开始时**说的那句话。原来押送全程零台词，玩家会看到自己
  // 莫名其妙地往门口滑 —— 既不知道自己为什么被赶，也不知道是"被押着走"。
  function escortOut(line = null, opener = '老师：你哪个班的？想干嘛！') {
    officeAttention = 0;
    officeGrace = 12;
    // 被赶出去过：下次再进来要单独弹一段"怎么又是你"。
    officeVisits++;
    officeReentryPending = true;
    if (!officeDoor.isOpen) officeDoor.interact();
    // 押送期间 updateOffice 不跑，老师会一直保持"坐着写字"的姿态 ——
    // 看上去像玩家自己走出去的。这里手动让他站起来、盯着玩家。
    for (const t of officeTeachers) {
      if (t.pose !== 'standing') { setOfficeTeacherPose(t.mesh, 'standing'); t.pose = 'standing'; }
    }
    // hold：押送开始前先在原地停一下（老师站起来、开口说话），
    // 停完再开始走。这是"被押着走"和"自己滑出去"的观感差别所在。
    officeEscort = { path: [], repath: 0, elapsed: 0, line, opener, nudge: 0, nudged: false, hold: 0.7 };
    // 【碰撞体高度对齐】押送走的是 officeNav 的 body，它的 height 是创建时
    // 快照下来的站立高度（1.75）。玩家蹲着（0.72）在桌边被抓时，这个 1.75 的
    // 碰撞体直接和桌板重叠 → 物理把人顶到桌面上去（实测 y 从 8.00 跳到 8.79）。
    // 不能靠"强制站起来"解决：站起来同样会和桌板重叠，一样被顶上去。
    // 正确做法是每帧把押送体的高度同步成玩家当前高度（蹲着就按蹲着押送）。
    officeNav.body.height = player.body.height;
    for (const t of officeTeachers) setTeacherLookAt(t.mesh, player.body.pos, 0.05);
    for (const t of officeTeachers) setTeacherLookAt(t.mesh, player.body.pos, 0.05);
    // 一开口就把话说清楚：谁在赶你、为什么。
    if (opener) notify(opener);
    player.body.vel.set(0, 0, 0);
  }

  function updateOfficeEscort(dt) {
    const escort = officeEscort;
    escort.elapsed += dt;
    // 每帧同步高度：玩家可能还蹲着（在桌边被抓就是这种情况）。
    officeNav.body.height = player.body.height;
    // 【起始停顿】被抓住的瞬间不该立刻开始滑 —— 先让老师把话说完（0.7 秒），
    // 玩家才反应过来"哦，我被赶出去了"。原来一抓到就 4.2 m/s 往门口冲，
    // 看起来就是"莫名其妙自己走到门口"。
    if (escort.hold > 0) {
      escort.hold -= dt;
      player.body.vel.set(0, 0, 0);
      for (const t of officeTeachers) setTeacherLookAt(t.mesh, player.body.pos, dt);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(player.pitch, player.yaw, 0);
      camera.position.set(player.body.pos.x, player.body.pos.y + player.eyeH, player.body.pos.z);
      // 停顿结束的瞬间把第二句说出来（锁门那句）。原来两句连着 notify，
      // 中央台词区只有 who / say 两行，前一句当场被后一句覆盖 = 白说。
      if (escort.hold <= 0 && escort.lockLine) {
        notify(escort.lockLine);
        escort.lockLine = null;
      }
      return;
    }
    escort.repath -= dt;
    if (escort.repath <= 0) {
      escort.path = officeNav.plan(officeExit, 0.24);
      escort.repath = 0.6;
    }
    // 阈值 0.035 → 0.2（理由同 npc-navigation.js 的速度封顶）：
    // 押送速度 3.6 m/s 时每个 0.05s 小步走 0.18m，阈值太小会冲过路径点。
    while (escort.path.length && officeNav.distance(escort.path[0]) < 0.2) escort.path.shift();
    // 【兜底】和 director / classroom 同一个死缝：A* 的 reach 是 0.24，
    // 而这里判"押送到了"用的是 0.3 —— 路径点被吃空、step(undefined) 原地不动，
    // 人就永远停在离出口 0.24~0.3m 的地方，等 escort.elapsed 超时才被硬拉过去。
    if (!escort.path.length && officeNav.distance(officeExit) > 0.02) escort.path = [officeExit];
    officeNav.step(escort.path[0], 3.6, dt);
    const p = player.body.pos;
    player.yaw = officeNav.distance(officeExit) < 0.3 ? Math.PI : officeNav.yaw;
    // 押送路上老师一直转头盯着玩家 —— 不然就是"玩家自己莫名其妙往门口滑"。
    // updateOffice 在押送期间不跑，没人更新老师的头，这里必须自己补。
    for (const t of officeTeachers) setTeacherLookAt(t.mesh, p, dt);
    // 走到一半再补一句，让这段路有"被押着走"的感觉，而不是卡住。
    escort.nudge += dt;
    if (escort.nudge > 1.0 && !escort.nudged) {
      escort.nudged = true;
      notify('老师：走快点，别磨蹭。');
    }
    if (officeNav.distance(officeExit) < 0.3 || escort.elapsed >= 12) {
      if (officeNav.distance(officeExit) >= 0.3) player.teleport(officeExit, Math.PI);
      // 押送到了：人已经在门外，这时候才真正锁门（见 sealOffice 里的说明）。
      // 顺序还是"先关门再上锁"：interact() 开头就判 locked，
      // 反了的话门会永远卡在敞开状态（锁住了但人还是能进出）。
      if (escort.lockDoor) {
        if (officeDoor.isOpen) officeDoor.interact();
        officeDoor.locked = true;
        officeDoor.collider.data.door = officeDoor;
      } else if (officeDoor.isOpen) {
        officeDoor.interact();
      }
      officeEscort = null;
      if (officeFailed && !officeThoughtShown && !hasMetZhangsan() &&
          !inventory.has('leave-slip-blank') && !inventory.has('leave-slip')) {
        officeThoughtShown = true;
        fadeText('没招了，去看看张三那边还有没有什么办法。');
      } else {
        notify(escort.line || '老师：先出去，等我批完这几份。');
      }
      player.yaw = Math.PI;
      player.pitch = 0;
    }
    camera.rotation.order = 'YXZ';
    camera.rotation.set(player.pitch, player.yaw, 0);
    camera.position.set(p.x, p.y + player.eyeH, p.z);
  }

  function officeDialogue() {
    // showDialogue 在"已经有一个对话框"时直接 return false —— 主任正在盘问、
    // 或者别的对话框占着的时候就会走到这里。原来无条件把 officeAttention 清零、
    // 也不看返回值，于是"弹不出来"这件事就彻底丢了：老师只会站起来看你，
    // 永远不说话，注意值又已经清零，得再攒 1.75 秒才重试 ——
    // 用户看到的就是"只抬头看不对话"。
    // 现在：弹出来了才清零；弹不出来就留着注意值，下一帧继续尝试。
    //
    // ---- 三种情况分开处理 ----
    // ①交过卷子（officeSlipGiven）：他不管你了，连对话框都不弹。
    // ②被赶出去过（officeReentryPending）：弹"怎么又是你"那一套。
    // ③第一次进来：原来那套"你是来交卷子的？"。
    if (officeSlipGiven) return false;
    // 办公室已经被锁死（抽屉响过两次 / 悄摸摸进来响了一次）——
    // 老师不会再跟你说话，门也打不开了。这里只是兜底：
    // 玩家理论上进不来了，万一还在里面就直接送出去。
    if (officeSealed) { if (!officeEscort) escortOut(); return true; }
    if (officeReentryPending) return officeReentryDialogue();
    // 已经被赶出去过、二次进入的对话也答完了 —— 他不会再跟你客气，
    // 直接把你送出去（不再弹窗，否则玩家可以站在门口反复刷对话）。
    if (officeVisits > 0) { escortOut(); return true; }
    const shown = showDialogue({ speaker: '办公室老师', text: '同学，你是来交卷子的？', options: [
      { text: '出示数学试卷', disabled: !inventory.has('math-paper'), onSelect() {
        officeGrace = 18;
        // 卷子给他看过 = 这次游戏内不再管你（用户要求）。
        officeSlipGiven = true;
        officeBookBumps = 0;
        officeComplained = false;
        notify('老师：卷子先放桌上。我把这几份改完再看。');
      } },
      { text: '我晚点再来', onSelect: escortOut },
    ] });
    if (shown) officeAttention = 0;
    return shown;
  }

  // 二次进入：被赶出去过、又进来了。两条出路 ——
  //   ① 老实说"我东西落这儿了"：加一小截可疑度，他放你进来找
  //   ② 装傻"我刚进来啊"：七成能蒙过去（不加），三成被识破（加一大截）
  // 这比第一次那套更凶：第一次还能拿卷子抵，第二次只能赌。
  function officeReentryDialogue() {
    const shown = showDialogue({ speaker: '办公室老师', text: '怎么又是你？我不是让你先出去吗。', options: [
      { text: '我东西落这儿了，拿完就走', hint: '老实说', onSelect() {
        officeReentryPending = false;
        officeAttention = 0;
        officeGrace = 10;
        addHeatAmount(6);
        notify('老师：快点，别乱翻。');
      } },
      { text: '我刚进来啊，第一次', hint: '赌一把', onSelect() {
        officeAttention = 0;
        if (Math.random() < 0.7) {
          officeReentryPending = false;
          officeGrace = 14;
          notify('老师：……行吧，拿了赶紧走。');
        } else {
          // 被识破 = 又被赶出去了，下次进来还得再问一次。
          officeReentryPending = true;
          officeGrace = 4;
          addHeatAmount(16);
          notify('老师：少跟我来这套。我看见你出去又进来的。');
        }
      } },
    ] });
    if (shown) officeAttention = 0;
    return shown;
  }

  // ---- 办公桌抽屉搜索 ----
  // 用户要求：请假条不能摆桌上随便拿，要长按搜出来；搜索本身有节奏风险 ——
  // 白条中间一段黄区，走到黄区必须松一次手，一路按穿就会"叮叮当当"。
  //
  // 响声之后的三种结局（同一条需求的第 4 点）：
  //   · 靠卷子进来的（officeSlipGiven）：老师问"你搞什么叮叮当当的"，赶出去，
  //     但还能悄悄摸回来再试一次；
  //   · 再试一次又响：等同"悄摸摸进来"的下场 —— 赶出去 + 大量可疑值 + 锁门，
  //     整场游戏都不能靠请假条这条路通关；
  //   · 一开始就是悄摸摸进来的：一次就锁死。
  function startDeskSearch(spot) {
    if (officeSealed || !spot.isNearby(player)) return;
    const index = deskSpots.indexOf(spot);
    if (deskTarget === index) return;
    if (deskOpened.has(index)) { fadeText('这个抽屉已经翻过了。'); return; }
    deskTarget = index;
    deskRhythm = createSearchRhythm(worldRandom);
  }

  function deskInWindow() {
    return deskTarget !== null && inDanger(deskRhythm);
  }

  function stopDeskSearch() {
    const spot = deskSpots[deskTarget];
    if (!spot) return;
    const success = deskInWindow();
    deskTarget = null;
    if (!spot.isNearby(player) || officeSealed || officeEscort) return;
    if (success) openDesk(spot);
    else {
      onDeskBump('哐！');
      deskRacket();
    }
  }

  function openDesk(spot) {
    const index = deskSpots.indexOf(spot);
    // 已经翻开的抽屉直接不认 —— 这是"无限刷请假条"的第二道保险：
    // 主循环那边也会拦，但这里再判一次，避免以后有人从别处调 openDesk。
    if (deskOpened.has(index)) return;
    if (index === slipDesk && !inventory.has('leave-slip-blank') && !inventory.has('leave-slip') &&
        !inventory.add('leave-slip-blank', '请假条（未签名）')) {
      notify('背包满了，腾出一格再来拿。');
      return;
    }
    deskOpened.add(index);
    if (index !== slipDesk) {
      notify(`${spot.label}里全是批了一半的卷子。请假条不在这儿。`);
    }
  }

  // 抽屉响了：按用户给的三分支走。
  //   ①悄摸摸进来的（没交卷）：一次就封死。
  //   ②靠卷子进来的：老师只当你是"手笨"，赶出去，还有一次机会。
  //   ③再试一次又响：等同悄摸摸进来的下场。
  function deskRacket() {
    sound.cue('alert');
    officeDeskRacket++;
    officeFailed = true;
    const usedSlip = officeSlipGiven;
    if (!usedSlip && !officeDeskRetry) {
      // ①第一次就悄摸摸进来 → 直接封死这条路。
      sealOffice('老师：你哪个班的？翻我抽屉想干嘛！');
      return;
    }
    if (usedSlip && !officeDeskRetry) {
      // ②靠卷子进来的：还有一次机会。
      officeDeskRetry = true;
      officeAttention = 0;
      officeGrace = 14;
      addHeatAmount(10);
      escortOut(null, '老师：你搞什么叮叮当当的？');
      notify('（还能悄悄摸回来再翻一次 —— 但这次再响就没下次了。）');
      return;
    }
    // ③再试一次又响 → 和悄摸摸进来一样的下场。
    sealOffice('老师：我说过了吧。你还敢回来翻。');
  }

  // 锁门 + 大量可疑值 + 这场游戏的正门路线彻底作废。
  function sealOffice(reason) {
    if (officeSealed) return;
    officeSealed = true;
    officeFailed = true;
    officeAttention = 0;
    officeGrace = 0;
    addHeatAmount(38);
    notify(reason);
    // 锁门这件事必须由老师**说出来**，而不是只弹一行系统提示 ——
    // 用户原话："锁门这个事也没告诉玩家，可以通过老师说 看来这门真得锁了 来表现"。
    // 但这句不能紧接着上面那句说：中央台词区只有 who / say 两行，
    // 连着 notify 两次只会看到最后一句，前一句直接被吞掉。
    // 所以把它挂到押送的 hold 停顿上 —— 停顿结束（0.7 秒后）才说第二句。
    //
    // 【门不能现在锁】A* 的 column() 把 `locked` 的门当成实心障碍
    // （npc-navigation.js:36 的 solid 过滤：`!door || isOpen || locked`）。
    // 如果在押送开始前就 locked，办公室出口对 officeNav 立刻变成一堵墙，
    // plan() 返回空路径 → 玩家停在门口不动，一直耗到 elapsed >= 12 秒超时
    // 才被 teleport 硬扔出去。实测那 8 秒完全静止，就是用户说的"像是被卡住了"。
    // 所以：先押送出去，等押送到门口、人已经在门外了，再真正锁上。
    if (!officeEscort) {
      // 押送时也要让老师站起来说这句，否则他就是坐着不动、门自己关上。
      for (const t of officeTeachers) {
        if (t.pose !== 'standing') { setOfficeTeacherPose(t.mesh, 'standing'); t.pose = 'standing'; }
      }
      for (const t of officeTeachers) setTeacherLookAt(t.mesh, player.body.pos, 0.05);
      // hold 字段必须给：updateOfficeEscort 靠它判"先停顿再说下一句"，
      // 漏掉的话 `undefined > 0` 为假，停顿逻辑整段被跳过，人立刻开始滑。
      officeEscort = {
        path: [], repath: 0, elapsed: 0, line: null, opener: null,
        nudge: 0, nudged: false, hold: 0.7, lockLine: '老师：看来这门真得锁了。',
        lockDoor: true,
      };
      player.body.vel.set(0, 0, 0);
    } else {
      officeEscort.lockLine = '老师：看来这门真得锁了。';
      officeEscort.lockDoor = true;
    }
  }

  function updateDeskArrows(dt) {
    deskArrowPhase = (deskArrowPhase + dt * 5.5) % (2 * Math.PI);
    const canShow = !officeSealed && !officeEscort && !isDeskBlocked() &&
      !player.climbing && !player.hiddenIn && !(player.stunT > 0) && deskTarget === null;
    for (const [index, spot] of deskSpots.entries()) {
      const arrow = spot.searchArrow;
      if (!arrow) continue;
      arrow.visible = canShow && !deskOpened.has(index) && spot.isNearby(player);
      if (!arrow.visible) continue;
      const bob = Math.sin(deskArrowPhase);
      arrow.position.y = spot.spot.y + 1.95 + bob * 0.13;
      arrow.rotation.y = Math.atan2(camera.position.x - arrow.position.x, camera.position.z - arrow.position.z);
      arrow.scale.setScalar(1 + bob * 0.08);
    }
  }

  function updateDeskSearch(dt) {
    updateDeskArrows(dt);
    if (deskTarget === null) return;
    if (isDeskBlocked() || officeEscort || officeSealed || player.climbing ||
        !deskSpots[deskTarget].isNearby(player)) {
      deskTarget = null;
      return;
    }
    advanceSearch(deskRhythm, dt);
  }

  // 玩家这一刻在办公室里制造了多大的"响声半径"（米）。
  // 基准是 player.noiseRadius：站着不动 0 / 蹲着挪 2 / 走 6 / 跑 11，
  // 但那个值是给"走廊、操场"这种开阔场地定的 —— 办公室只有 20×10，
  // 两位老师又坐在房间两端，6 米半径几乎覆盖半个房间，
  // 于是玩家一迈步（走 1 秒）就必然被听见、老师必然抬头（用户报的
  // "老师办公室里面走路1秒也会被听见使老师抬头"）。
  // 办公室里换成一套更"闷"的听觉：同样动作的传播距离砍一半 ——
  // 走 3.0 米、跑 5.5 米、蹲 1.0 米。
  // 标定依据（办公室 OFF = x 12~32 / z 13~23，两张桌占 x 14.9~17.9 与
  // 26.1~29.1，老师坐在 (14.13,14.85) 与 (28.73,21.26)）：
  // 玩家站在桌前最近也就离老师 2.76 米，而走道中央离老师 5.98 米。
  // 取 0.6（走 3.6 米）时，房间右半边几乎全在 3.6 米内，玩家一进门走两步
  // 老师就抬头 —— 用户报的"走路 1 秒也会被听见"。
  // 取 0.5 之后：走道、房间另一头（>3 米）随便走不会被听见；
  // 【这是刻意设计，不是灵敏度 bug】办公室里"走一步就被听见"是想要的效果：
  // 办公室只有 20×10，两位老师坐在房间两端，玩家进门到桌前最近也只有 3 米出头。
  // 走路噪声半径 6 米、跑步 11 米 —— 也就是说**只要在办公室里走路，就必然落在
  // 某位老师的听觉范围内**。玩家想过这一关只能蹲着挪（2 米）或者等 grace 窗口，
  // 站着大摇大摆走进去一定会被听见、老师抬头、注意值开始累积。
  // 曾经试过把噪声按 0.5 缩放（走 3 米）来"修灵敏度"，方向错了：
  // 那样玩家可以站在房间另一头来回走而完全无声，这间屋子就没有紧张感了。
  //
  // 再叠一层"贴着书堆"的加成 —— 书堆是纸，从旁边蹭过去更响。
  // 这里不用 player.body.hitOfficeBooks：那个标记只在"这一帧真的被
  // 书堆 AABB 挡住"时才为 true（moveBody 每帧开头清掉），所以贴着书堆跑过去
  // 反而常常一声不响，观感就是"在试卷旁边跑来跑去都没动静"。
  const BOOK_NOISE_R = 1.4;
  function officeNoiseAt(p) {
    const base = player.noiseRadius || 0;
    if (base <= 0) return 0;
    let noise = base;
    for (const b of officeBooks) {
      if (Math.hypot(p.x - b.x, p.z - b.z) < BOOK_NOISE_R) { noise += OFFICE_BOOK_HEAR; break; }
    }
    return noise;
  }

  function updateOffice(dt, elapsedPlay) {
    const p = player.body.pos;
    const { x1, x2, z1, z2 } = level.officeBounds;
    const inside = p.x > x1 && p.x < x2 && p.z > z1 && p.z < z2 && Math.abs(p.y - officeExit.y) < 1.5;
    const glance = elapsedPlay % 14 < 4;
    officeGrace = Math.max(0, officeGrace - dt);

    // ---- 听：先算这一帧的响声，再看哪位老师听得到 ----
    const noise = inside ? officeNoiseAt(p) : 0;
    officeNoise = noise;
    let heard = false;
    if (noise > 0) {
      for (const t of officeTeachers) {
        const d = Math.hypot(p.x - t.mesh.position.x, p.z - t.mesh.position.z);
        if (d <= noise) { heard = true; break; }
      }
    }
    const hitBooks = inside && player.body.hitOfficeBooks;
    const bumped = hitBooks && !touchingBooks;
    touchingBooks = hitBooks;
    // 交过卷子之后他不管你，但卷子堆还是会响 —— 碰两次他就埋怨一句。
    if (bumped && officeSlipGiven && !officeComplained) {
      officeBookBumps++;
      if (officeBookBumps >= 2) {
        officeComplained = true;
        notify('老师：哎哎，那摞别碰，刚理好的。');
      }
    }
    if (inside && (heard || bumped)) {
      officeListen = OFFICE_LISTEN_TIME;
      officeListenPoint.set(p.x, p.y + 1.0, p.z);
      if (bumped) {
        if (!officeSlipGiven) notify('卷子堆一晃，老师抬起了头。');
      } else if (officeListenCue <= 0) {
        officeListenCue = 4;
        if (!officeSlipGiven) notify('老师放下笔，朝声音那边看。');
      }
    }
    officeListenCue = Math.max(0, officeListenCue - dt);
    officeListen = Math.max(0, officeListen - dt);
    const listening = officeListen > 0;

    // ---- 姿态：听到动静就站起来抬头看，安静下来再坐下写字 ----
    // 交过卷子（officeSlipGiven）之后他不再起身张望 —— 只管批他的卷子。
    for (const t of officeTeachers) {
      const want = listening && !officeSlipGiven ? 'standing' : 'writing';
      if (t.pose !== want) { setOfficeTeacherPose(t.mesh, want); t.pose = want; }
      setTeacherLookAt(t.mesh, listening && !officeSlipGiven ? officeListenPoint : null);
    }

    if (!inside || (officeGrace > 0 && !officeReentryPending) || inventory.has('leave-slip') || inventory.has('leave-slip-blank') || officeSlipGiven) {
      officeAttention = 0;
      officeSeen = false;
      officeListen = 0;
      return;
    }

    // ---- 二次进入：不再"一进门就开口"，要真的被看见才弹 ----
    // 原来这里是无条件 `officeAttention = OFFICE_ALERT_TIME; officeDialogue();`：
    // 只要 officeReentryPending 还在，玩家脚一迈进门框老师就立刻说话，
    // 蹲着贴着墙根摸进去也一样 —— 用户要求改成"第二次悄悄进来不直接触发，
    // 等被发现之后再弹那段对话"。
    // 现在这里只清掉被赶出去时发的 12 秒门外缓冲，之后照常走视线 + 注意值，
    // 攒满 OFFICE_ALERT_TIME 才开口；而 officeDialogue() 看到 reentryPending
    // 会分支到 officeReentryDialogue()（"怎么又是你"）。
    // 清缓冲是为了"第二次进门 = 这一轮重新开始算"：不清的话，玩家在门口犹豫
    // 十几秒再进来，缓冲还没走完，相当于白送一段隐身时间。
    if (officeReentryPending) officeGrace = 0;

    // ---- 视线：只让墙和门挡，桌子和卷子堆一律透过去 ----
    // 原来直接用 world.hasLineOfSight 从老师眼高 1.25m 打到玩家眼睛，
    // 而办公室里到处都是办公桌隔板、卷子堆（0.7~1.2m 高），
    // 射线几乎必然撞在某一堆纸上 —— 于是老师"抬头看了一眼"却什么都没看见，
    // 可疑度一直涨、对话永远不弹（用户反馈的"不敏感"就是这个）。
    // 这里给射线加一个 ignore：凡是"底面在地面上、顶面不超过 1.55m"的矮物件
    // （办公桌、隔板、书堆、椅子）全部忽略，只留墙、门、窗这些真正挡视线的。
    const officeBlocker = (b) => b.min.y >= officeExit.y - 0.25 && b.max.y <= officeExit.y + 1.55;
    let nearest = Infinity;
    const visible = officeTeachers.some(({ mesh }) => {
      officeEye.copy(mesh.position);
      officeEye.y += 1.25;
      const d = Math.hypot(p.x - officeEye.x, p.z - officeEye.z);
      if (d >= 12) return false;
      if (!world.hasLineOfSight(officeEye, player.eye, officeBlocker)) return false;
      nearest = Math.min(nearest, d);
      return true;
    });
    // ---- 被发现的条件（v2：放宽）----
    // 原来"4 米以内一律算看见"，加上阈值只有 1 秒 —— 玩家蹲着刚进门就被拦下，
    // 用户反馈"太灵敏了，蹲着进去都会直接触发对话"。现在分开算：
    //   · 站着走进去：3 米以内、或者他正好抬头（glance）、或者已经起疑 → 算看见
    //   · 蹲着摸进去：只有 1.6 米以内（真的贴到他桌边）才算，或者他听到声音抬头看你
    // 蹲下的意义回到"能贴着墙根摸进去"，而不是"蹲了也一样"。
    const nearRange = player.crouching ? 1.6 : 3.0;
    const noticed = visible && (
      nearest < nearRange ||
      officeAttention > 0 ||
      (listening && !player.crouching) ||
      (glance && !player.crouching)
    );
    if (noticed && !officeSeen) notify('老师停了笔。蹲下离开视线，或者准备应答。');
    officeSeen = noticed;
    officeAttention = Math.max(0, officeAttention + (noticed ? dt : -2 * dt));
    // 攒满了就开口。阈值 1.0 → 2.2 秒：他抬头看一眼就说话太快了，
    // 给玩家"看见他抬头 → 蹲下 / 退出去"的反应时间。
    // officeDialogue() 返回 false（已有别的对话框占着）时保留 officeAttention，
    // 下一帧接着尝试，直到真的弹出来。
    if (officeAttention >= OFFICE_ALERT_TIME) officeDialogue();
  }

  function getLockedDoorTarget() {
    const p = player.body.pos;
    if (officeDoor.locked && Math.abs(p.y - officeExit.y) < 1 &&
        Math.abs(p.x - officeExit.x) < 0.8 && p.z >= officeExit.z - 0.8 && p.z < level.officeBounds.z1) {
      return officeDoor;
    }
    return null;
  }

  function resetAfterCapture() {
    officeEscort = null;
    deskTarget = null;
    officeAttention = 0;
    officeGrace = 5;
    // 被抓回档：二次进入 / 交卷子 的进度一起清掉，这一轮重新开始。
    officeVisits = 0;
    officeReentryPending = false;
    officeSlipGiven = false;
    officeBookBumps = 0;
    officeComplained = false;
    touchingBooks = false;
  }

  function getCheckpointState() {
    return { officeFailed, officeThoughtShown, officeSealed, deskOpened: [...deskOpened] };
  }

  function restoreCheckpoint({ officeFailed: failed = false, officeThoughtShown: thoughtShown = false,
    officeSealed: sealed = false, deskOpened: opened = [] } = {}) {
    officeFailed = failed;
    officeThoughtShown = thoughtShown;
    officeSealed = sealed === true;
    if (officeSealed) officeDoor.setOpen(false);
    officeDoor.locked = officeSealed;
    deskOpened.clear();
    if (Array.isArray(opened)) {
      for (const index of opened) {
        if (Number.isInteger(index) && index >= 0 && index < deskSpots.length) deskOpened.add(index);
      }
    }
  }

  function getState() {
    return {
      locked: officeSealed, escorting: !!officeEscort, attention: officeAttention,
      noise: officeNoise, listening: officeListen > 0,
      visits: officeVisits, reentryPending: officeReentryPending, slipGiven: officeSlipGiven,
      bookBumps: officeBookBumps, complained: officeComplained, grace: officeGrace,
      deskRacket: officeDeskRacket, deskRetry: officeDeskRetry,
      deskTarget: deskTarget === null ? -1 : deskTarget, deskProgress: deskRhythm?.progress ?? 0,
      deskDanger: deskRhythm?.danger ?? null, deskInDanger: deskInWindow(),
      deskOpened: [...deskOpened], slipDesk, deskSeconds: SEARCH_SWEEP_SECONDS
    };
  }

  return {
    get escorting() { return !!officeEscort; },
    get failed() { return officeFailed; },
    get sealed() { return officeSealed; },
    get seen() { return officeSeen; },
    get attention() { return officeAttention; },
    get deskSearching() { return deskTarget !== null; },
    get deskProgress() { return deskRhythm?.progress ?? 0; },
    get deskWindow() { return deskRhythm?.danger ?? null; },
    updateOffice, updateOfficeEscort, startDeskSearch, stopDeskSearch, updateDeskSearch,
    getLockedDoorTarget, resetAfterCapture, getCheckpointState, restoreCheckpoint, getState,
  };
}
