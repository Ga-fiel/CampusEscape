import * as THREE from '../vendor/three/three.module.js';
import { InkRenderer } from './render.js';
import { World } from './physics.js';
import { buildSchool } from './school.js';
import { buildCampus } from './campus.js';
import { Player } from './player.js';
import { buildTeacher, buildOfficeTeacher, buildDirector, buildFloorDirector, buildGateGuard, buildSportsTeacher, buildCanteenLady, setOfficeTeacherPose, setTeacherLookAt } from './npc.js';
import { createInventory } from './inventory.js';
import { createClassroomBehavior } from './classroom-behavior.js';
import { createDirectorBehavior } from './director-behavior.js';
import { createNpcNavigation } from './npc-navigation.js';
import { createSports } from './sports.js';
import { createSportsTeacher } from './sports-teacher.js';
import { createCanteenLady } from './canteen-lady.js';
import { createBackwallRoute } from './backwall-route.js';
import { createSound } from './sound.js';
import { createMap } from './map.js';

export function createGame({ document, window, location, performance, requestAnimationFrame, renderer } = {}) {
  const canvas = document.getElementById('c');
  const coordinates = document.getElementById('coordinates');
  const interaction = document.getElementById('interaction');
  const start = document.getElementById('start');
  const R = renderer || new InkRenderer(canvas);
  const sound = createSound(window);
  R.camera.fov = 74;
  R.camera.updateProjectionMatrix();

  const world = new World();
  const level = buildSchool(R.scene, world);
  const campus = buildCampus(R.scene, world);
  const player = new Player(R.camera, world, level.playerStart);
  player.teleport(level.playerStart, -Math.PI / 2);
  const teachers = level.teachers;
  const namedPeople = [];
  let classroomTeacher = null;
  for (const options of teachers) {
    const mesh = buildTeacher(R.scene, options);
    namedPeople.push({ id: `teacher-${namedPeople.length}`, type: 'person', label: '老师', mesh });
    if (Math.abs(options.position.x + 1.1) < 0.1 && Math.abs(options.position.y - 8.18) < 0.1) classroomTeacher = mesh;
  }
  const officeTeachers = level.officeTeachers.map((options, index) => {
    const mesh = buildOfficeTeacher(R.scene, options);
    namedPeople.push({ id: `office-teacher-${index}`, type: 'person', label: '办公室老师', mesh });
    return { mesh, yaw: mesh.rotation.y };
  });
  const director = buildDirector(R.scene, { position: new THREE.Vector3(-25.23, 8, 0.54), rotationY: -Math.PI / 2 });
  namedPeople.push({ id: 'director', type: 'person', label: '教导主任', mesh: director });
  const guard = buildGateGuard(R.scene, { position: new THREE.Vector3(2.71, 0.06, 70.48), rotationY: 0 });
  namedPeople.push({ id: 'gate-guard', type: 'person', label: '门卫大爷', mesh: guard });
  // 体育老师：固定站在操场西侧入口，位置由 sports-teacher.js 自己摆。
  const sportsTeacher = buildSportsTeacher(R.scene, { position: new THREE.Vector3(60.0, 0.06, 29.0), rotationY: Math.PI / 2 });
  namedPeople.push({ id: 'sports-teacher', type: 'person', label: '体育老师', mesh: sportsTeacher });
  // 食堂阿姨：一楼大厅取餐口前那条通道，位置由 canteen-lady.js 自己摆。
  const canteenLady = buildCanteenLady(R.scene, { position: new THREE.Vector3(-52.5, 0.03, 9.6), rotationY: Math.PI });
  namedPeople.push({ id: 'canteen-lady', type: 'person', label: '食堂阿姨', mesh: canteenLady });
  // 一楼教导主任：三楼那位管楼上，这位管地面层走廊。
  // 一楼三间教室全锁着（ROOMS[0] 都是 locked: true），所以他没有观察窗，
  // 巡逻退化成沿走廊来回走；模型加了红袖章跟三楼那位区分开。
  const floorDirector = buildFloorDirector(R.scene, { position: new THREE.Vector3(-25.23, 0, 0.54), rotationY: -Math.PI / 2 });
  namedPeople.push({ id: 'floor-director', type: 'person', label: '教导主任', mesh: floorDirector });
  const inventory = createInventory({ scene: R.scene, document, level, campus });
  const sports = createSports({ scene: R.scene, camera: R.camera, world, player, campus, document });
  const interactables = [...level.interactables, ...(campus.interactables || []), ...namedPeople, ...inventory.interactables, ...sports.interactables];
  const input = {
    forward: false, back: false, left: false, right: false,
    run: false, crouch: false, jump: false, interact: false, holdInteract: false, mouseDX: 0, mouseDY: 0,
  };
  const keys = {
    KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right',
    ShiftLeft: 'run', ShiftRight: 'run', KeyC: 'crouch',
  };
  let started = false;
  let copyStatus = '';
  let copyStatusUntil = 0;
  let suspicion = 0;
  let ended = null;
  let dialogue = null;
  const dialogueEl = document.getElementById('dialogue');
  const dialogueWho = document.getElementById('dialogue-who');
  const dialogueText = document.getElementById('dialogue-text');
  const dialogueOptions = document.getElementById('dialogue-options');
  const endingEl = document.getElementById('ending');
  const suspicionEl = document.getElementById('suspicion');
  const noticeWrapEl = document.getElementById('notice-wrap');
  const noticeNumEl = document.getElementById('notice-num');
  const noticeFillEl = document.getElementById('notice-fill');
  const heatWrapEl = document.getElementById('heat-wrap');
  const heatNumEl = document.getElementById('heat-num');
  const heatFillEl = document.getElementById('heat-fill');
  const bumpEl = document.getElementById('bump-text');
  const suspicionNotice = document.getElementById('suspicion-notice');
  const objectiveEl = document.getElementById('objective');
  const routeProgressEl = document.getElementById('route-progress');
  const searchEl = document.getElementById('search');
  const searchLab = document.getElementById('search-lab');
  const searchFill = document.getElementById('search-fill');
  const speechEl = document.getElementById('speech');
  const speechWho = document.getElementById('speech-who');
  const speechSay = document.getElementById('speech-say');
  let bumpCooldown = 0;
  let elapsedPlay = 0;
  let recoveries = 0;
  let questions = 0;
  let hidingVisits = 0;
  let checkpoint = { name: '座位', position: level.playerStart, yaw: -Math.PI / 2, rank: 0 };
  let hidden = false;
  let recoveryGrace = 0;

  // NPC 说的话统一是"角色名：内容"这种格式（主任：…… / 老师：…… / 门卫：……）。
  // 这类台词摆在屏幕正中央，和游戏指示分开：
  //   台词 = 有人在跟你说话，你得听清是谁、说了什么
  //   指示 = 系统告诉你下一步去哪、按什么键
  // 原来两样都挤在右上角同一块 #suspicion-notice 里，玩家分不清哪句要听、哪句要照做。
  const SPEECH_PREFIX = /^(后墙老师|体育老师|食堂阿姨|主任|老师|门卫|广播)\s*[：:]\s*/;

  function speak(who, say) {
    speechWho.textContent = who;
    speechSay.textContent = say;
    speechEl.classList.remove('bump-anim');
    void speechEl.offsetWidth;
    speechEl.classList.add('bump-anim');
  }

  function notify(text) {
    const match = SPEECH_PREFIX.exec(text);
    if (match) speak(match[1], text.slice(match[0].length));
    else flashText(suspicionNotice, text);
    if (text.includes('脚步')) sound.cue('patrol');
    else if (/站住|那边|停了笔|起疑/.test(text)) sound.cue('alert');
  }

  function clearInput() {
    for (const key of Object.values(keys)) input[key] = false;
    input.jump = input.interact = input.holdInteract = false;
    input.mouseDX = input.mouseDY = 0;
  }
  function flashText(element, text) {
    element.textContent = text;
    element.classList.remove('bump-anim');
    void element.offsetWidth;
    element.classList.add('bump-anim');
  }

  function lockPointer() {
    try {
      const request = canvas.requestPointerLock?.();
      request?.catch?.(() => {});
    } catch {}
  }

  function chooseDialogue(index) {
    const option = dialogue?.options[index];
    if (!option || option.disabled) return false;
    dialogue = null;
    dialogueEl.classList.remove('open');
    option.onSelect?.();
    return true;
  }
  // 返回 true 表示确实弹出来了，false 表示"已经有一个对话框在显示，这次没弹"。
  // 调用方（主任 / 教室老师）必须检查返回值：它们会先切到 dialogue / warning 模式
  // 再调这里，如果没弹出来还留在那个模式，update() 一进来就 return，
  // NPC 会永远站着不动、也没有任何对话框（踩过：主任卡在走廊中间不动）。
  function showDialogue(next) {
    if (ended || dialogue) return false;
    dialogue = next;
    if (next.speaker === '教导主任') questions++;
    clearInput();
    // 说话人单独一行（红色小字），正文在下面（16px），选项竖排带数字前缀 ——
    // 对齐 taoxue 那版对话卡片的排版：who / say / opts 三段。
    dialogueWho.textContent = next.speaker;
    dialogueText.textContent = next.text;
    dialogueOptions.innerHTML = '';
    next.options.forEach((option, i) => {
      const button = document.createElement('button');
      const num = document.createElement('b');
      num.textContent = String(i + 1);
      button.appendChild(num);
      button.appendChild(document.createTextNode(option.text));
      if (option.hint) {
        const hint = document.createElement('i');
        hint.textContent = option.hint;
        button.appendChild(hint);
      }
      button.disabled = !!option.disabled;
      button.addEventListener('click', () => {
        if (chooseDialogue(i) && !dialogue && !ended) lockPointer();
      });
      dialogueOptions.appendChild(button);
    });
    dialogueEl.classList.add('open');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    return true;
  }
  function endGame(reason) {
    if (ended) return;
    ended = reason;
    clearInput();
    dialogue = null;
    dialogueEl.classList.remove('open');
    document.getElementById('ending-text').textContent = reason;
    endingEl.classList.add('open');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }
  document.getElementById('restart').addEventListener('click', () => location.reload());
  let pendingRecovery = null;
  function caught(reason) {
    pendingRecovery ??= reason;
  }
  const classroom = createClassroomBehavior({
    world, level, player, teacher: classroomTeacher, showDialogue, endGame: caught, onCue: notify,
    // 注意值满了 = 老师开始追杀，可疑度加一截（不再是直接把进度条顶满）。
    onAlarm: () => addHeat('classroomChase'),
    // 抓捕判定：进 1.3m 就当场拎回座位，不留那半秒的干等。
    // 这两个数是留给后续微调的旋钮 —— 想让老师更好抓就把 catchRange 调大，
    // 想给玩家留一点反应时间就把 catchDelay 调成正数。
    catchRange: 1.3,
    catchDelay: 0,
    // 抓到之后不判输，直接把学生拎回座位。
    onEscort: () => {
      player.teleport(level.seat, -Math.PI / 2);
      player.sitAt(level.seat, -Math.PI / 2);
      addHeat('escort');
      notify('老师：坐好，别再让我看见你乱跑。');
      notify('老师把你按回了座位。坐好别动，等他转身再起身。');
    },
  });
  const directorBehavior = createDirectorBehavior({ world, level, player, director, inventory, showDialogue, endGame: caught, onCue: notify, onHeat: (amount) => addHeatAmount(amount), isHidden: () => hidden });
  const backwallRoute = createBackwallRoute({ scene: R.scene, campus, player, inventory, notify, onWin: (route) => win(route), onCaught: caught, onNoise: () => sound.cue('gate'), onStep: () => sound.cue('patrol') });
  interactables.push(...backwallRoute.interactables);
  const sportsTeacherBehavior = createSportsTeacher({
    teacher: sportsTeacher, player, sports, showDialogue, onCue: notify,
    onHeat: (amount) => addHeatAmount(amount),
  });
  // 食堂阿姨：不追人，看见就喊一句 + 加一小截可疑度，每 45 秒进后厨 12 秒。
  const canteenLadyBehavior = createCanteenLady({
    lady: canteenLady, player, notify,
    onHeat: (amount) => addHeatAmount(amount),
  });
  // 一楼教导主任：和楼上那位共用同一份行为，但换楼层 / 换巡逻范围 / 没有观察窗。
  // classroomStarts 传空数组：一楼三间教室全锁着，玩家根本进不去，
  // 所以"你一进教室他就放弃"这条退路不存在 —— 他只在走廊里管人。
  // bandZ1/bandZ2 = 0~20：他站的是底层前廊，正前方就是整个广场。
  // 三楼那位只看得见外廊那一条（-1.0~3.9），一楼这位要看得见玩家从广场上走过，
  // 所以索敌带一路放到 z=20（广场尽头、花圃前沿），视野锥也放宽到 ±104° ——
  // 他巡逻时脸是朝东西的，广场在正侧方，0.08 的窄锥会刚好漏掉。
  const floorDirectorBehavior = createDirectorBehavior({
    world, level, player, director: floorDirector, inventory, showDialogue,
    endGame: caught, onCue: notify, onHeat: (amount) => addHeatAmount(amount),
    isHidden: () => hidden,
    floor: 0, west: -25.23, east: 16.83, patrolZ: 0.54,
    windows: [], classroomStarts: [],
    bandZ1: 0, bandZ2: 20, cone: -0.25,
  });
  const map = createMap({ document, getPlayer: () => ({ x: player.body.pos.x, y: player.body.pos.y, z: player.body.pos.z, yaw: player.yaw }) });
  const stallDoors = level.interactables.filter(item => item.id?.startsWith('toilet-stall-'));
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
  // 贴着书堆走路时，噪声距离放大这么多米 —— 书堆是纸，蹭一下就响。
  const OFFICE_BOOK_HEAR = 3.0;
  // 听到声音之后"抬头张望"的时长（秒）。这段时间里他站着往声源方向看，
  // 你要是还站着不动，视线一确认就开始攒可疑度。
  const OFFICE_LISTEN_TIME = 1.8;
  // 注意值攒到多少才开口。1.0 → 2.2：原来他抬头看一眼就说话，
  // 玩家刚跨进门框就被拦住，感觉"太灵敏了"。
  const OFFICE_ALERT_TIME = 2.2;
  for (const t of officeTeachers) t.pose = 'writing';

  function escortOut() {
    officeAttention = 0;
    officeGrace = 12;
    // 被赶出去过：下次再进来要单独弹一段"怎么又是你"。
    officeVisits++;
    officeReentryPending = true;
    if (!officeDoor.isOpen) officeDoor.interact();
    officeEscort = { path: [], repath: 0, elapsed: 0 };
    player.body.vel.set(0, 0, 0);
  }

  function updateOfficeEscort(dt) {
    const escort = officeEscort;
    escort.elapsed += dt;
    escort.repath -= dt;
    if (escort.repath <= 0) {
      escort.path = officeNav.plan(officeExit, 0.24);
      escort.repath = 0.6;
    }
    // 阈值 0.035 → 0.2（理由同 npc-navigation.js 的速度封顶）：
    // 押送速度 4.2 m/s 时每个 0.05s 小步走 0.21m，阈值太小会冲过路径点。
    while (escort.path.length && officeNav.distance(escort.path[0]) < 0.2) escort.path.shift();
    // 【兜底】和 director / classroom 同一个死缝：A* 的 reach 是 0.24，
    // 而这里判"押送到了"用的是 0.3 —— 路径点被吃空、step(undefined) 原地不动，
    // 人就永远停在离出口 0.24~0.3m 的地方，等 escort.elapsed 超时才被硬拉过去。
    if (!escort.path.length && officeNav.distance(officeExit) > 0.02) escort.path = [officeExit];
    officeNav.step(escort.path[0], 4.2, dt);
    const p = player.body.pos;
    player.yaw = officeNav.distance(officeExit) < 0.3 ? Math.PI : officeNav.yaw;
    if (officeNav.distance(officeExit) < 0.3 || escort.elapsed >= 10) {
      if (officeNav.distance(officeExit) >= 0.3) player.teleport(officeExit, Math.PI);
      if (officeDoor.isOpen) officeDoor.interact();
      officeEscort = null;
      notify('老师：先出去，等我批完这几份。');
      player.yaw = Math.PI;
      player.pitch = 0;
    }
    R.camera.rotation.order = 'YXZ';
    R.camera.rotation.set(player.pitch, player.yaw, 0);
    R.camera.position.set(p.x, p.y + player.eyeH, p.z);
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

  // 玩家这一刻在办公室里制造了多大的"响声半径"（米）。
  // 基准就是 player.noiseRadius：站着不动 0 / 蹲着挪 2 / 走 6 / 跑 11。
  // 再叠一层"贴着书堆"的加成 —— 书堆是纸，从旁边蹭过去就响，
  // 这也是玩家在办公室里唯一能主动制造动静的东西。
  // 原来这里用的是 player.body.hitOfficeBooks，那个标记只在"这一帧真的被
  // 书堆 AABB 挡住"时才为 true（moveBody 每帧开头清掉），所以贴着书堆跑过去
  // 反而常常一声不响，观感就是"在试卷旁边跑来跑去都没动静"。
  function officeNoiseAt(p) {
    let noise = player.noiseRadius || 0;
    if (noise <= 0) return 0;
    for (const b of officeBooks) {
      if (Math.hypot(p.x - b.x, p.z - b.z) < 1.4) { noise += 2.5; break; }
    }
    return noise;
  }

  function updateOffice(dt) {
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

    if (!inside || (officeGrace > 0 && !officeReentryPending) || inventory.has('leave-slip') || officeSlipGiven) {
      officeAttention = 0;
      officeSeen = false;
      officeListen = 0;
      return;
    }

    // ---- 二次进入：又迈进来了就直接开口 ----
    // 被赶出去之后再进来，不再走"攒注意值"那套 —— 他一抬头看见门口站着人就知道
    // 是你回来了，直接弹"怎么又是你"。原来这里什么都不管（escortOut 清完注意值
    // 就再没别的标记），玩家出去转一圈回来，老师连看都不看一眼。
    // officeGrace 在 pending 状态下不算数，否则刚被赶出去 12 秒内进来会毫无反应。
    if (officeReentryPending) {
      officeAttention = OFFICE_ALERT_TIME;
      officeDialogue();
      return;
    }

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

  const gateEntrance = campus.gateSpot;
  const guardTriggerZ = guard.position.z - 2.3;
  const gatePanels = [campus.gateL, campus.gateR];
  const gateClosedX = gatePanels.map(panel => panel.mesh.position.x);
  let gateCheck = 0;
  let gateOpening = 0;
  let gateOpen = false;
  let gateApproached = false;

  function win(route) {
    sound.cue('success');
    const seconds = Math.floor(elapsedPlay);
    const time = `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, '0')} 秒`;
    const snack = inventory.has('spicy-snack') ? '\n还给同桌带了包辣条。' : '';
    const memory = route === '正门' ? '你拿着请假条走出去的样子，像是来办正事的。' : '鞋底沾了点草屑，教室里还没下课。';
    endGame(`成功逃离 · ${route}\n${time}　主任盘问 ${questions} 次　躲进隔间 ${hidingVisits} 次\n被抓 ${recoveries} 次\n${memory}${snack}`);
  }

  function guardDialogue() {
    showDialogue({ speaker: '门卫大爷', text: '上课时间出校？把请假条给我看看。', options: [
      { text: '出示请假条', disabled: !inventory.has('leave-slip'), onSelect() {
        gateCheck = 2.4;
        notify('门卫翻开登记本。等他核对请假条。');
      } },
      { text: '我先回去', onSelect() { notify('门卫：拿了请假条再来。'); } },
    ] });
  }

  function updateGuard(dt) {
    const p = player.body.pos;
    const near = Math.abs(p.y - gateEntrance.y) < 1.5 &&
      p.x >= campus.gateGap.x1 - 0.5 && p.x <= guard.position.x + 0.7 &&
      p.z >= guardTriggerZ && p.z <= campus.wall.z2 + 0.5;
    if (gateCheck > 0) {
      gateCheck = Math.max(0, gateCheck - dt);
      if (!gateCheck) {
        gateOpening = 0.001;
        sound.cue('gate');
      }
    }
    if (gateOpening && !gateOpen) {
      gateOpening = Math.min(1, gateOpening + dt * 1.5);
      gatePanels.forEach((panel, i) => {
        panel.mesh.position.x = gateClosedX[i] + (i ? 1 : -1) * gateOpening * 7;
        panel.collider.min.x = panel.mesh.position.x - 3.45;
        panel.collider.max.x = panel.mesh.position.x + 3.45;
      });
      world.finalize();
      if (gateOpening >= 1) {
        gateOpen = true;
        notify('门卫：行了，出去吧。');
      }
    }
    if (gateOpen && p.x > campus.gateGap.x1 && p.x < campus.gateGap.x2 && p.z > campus.wall.z2 + 1.1 && p.z < campus.wall.z2 + 3) win('正门');
    if (near && !gateApproached && !gateCheck && !gateOpening) guardDialogue();
    gateApproached = near;
  }

  window.addEventListener('keydown', e => {
    if (map.isOpen()) {
      if (e.code === 'KeyM' && !e.repeat) { map.close(); lockPointer(); e.preventDefault(); }
      return;
    }
    if (dialogue || ended) return;
    if (e.code === 'KeyM' && !e.repeat) { map.toggle(); if (!map.isOpen()) lockPointer(); e.preventDefault(); }
    if (keys[e.code]) { input[keys[e.code]] = true; e.preventDefault(); }
    if (e.code === 'Space' && !e.repeat) { input.jump = true; e.preventDefault(); }
    if (e.code === 'KeyF') {
      input.holdInteract = true;
      if (!e.repeat) input.interact = true;
      e.preventDefault();
    }
    if (/^Digit[1-8]$/.test(e.code) && !e.repeat) { inventory.select(Number(e.code.slice(5)) - 1); e.preventDefault(); }
    if (e.code === 'KeyP' && !e.repeat) {
      const p = player.body.pos;
      const text = `${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`;
      const showCopyStatus = message => { copyStatus = `${message}  ${text}`; copyStatusUntil = performance.now() + 2000; };
      if (window.navigator?.clipboard) window.navigator.clipboard.writeText(text).then(
        () => showCopyStatus('坐标已复制'),
        () => showCopyStatus('复制失败')
      );
      else showCopyStatus('剪贴板不可用');
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', e => {
    if (keys[e.code]) { input[keys[e.code]] = false; e.preventDefault(); }
    if (e.code === 'KeyF') { input.holdInteract = false; e.preventDefault(); }
  });
  window.addEventListener('blur', () => {
    for (const key of Object.values(keys)) input[key] = false;
    input.jump = false;
    input.interact = false;
    input.holdInteract = false;
  });
  document.addEventListener('mousemove', e => {
    if (document.pointerLockElement === canvas) {
      input.mouseDX += e.movementX;
      input.mouseDY += e.movementY;
    }
  });

  const qs = new URLSearchParams(location.search);
  if (!qs.has('test') || !qs.has('x') || !qs.has('z')) player.sitAt(level.seat, -Math.PI / 2);
  if (qs.has('test')) {
    if (qs.has('nohatch')) R.post.uniforms.uHatch.value = 0;
    if (qs.has('debugshade')) R.post.uniforms.uDebug.value = 1;
    if (qs.has('x') && qs.has('z')) {
      const x = Number(qs.get('x')), z = Number(qs.get('z'));
      const y = qs.has('y') ? Number(qs.get('y')) : 0.05;
      const yaw = qs.has('yaw') ? Number(qs.get('yaw')) : 0;
      if ([x, y, z, yaw].every(Number.isFinite)) player.teleport(new THREE.Vector3(x, y, z), yaw);
      const pitch = Number(qs.get('pitch'));
      if (Number.isFinite(pitch)) player.pitch = THREE.MathUtils.clamp(pitch, -1.35, 1.35);
    }
  }

  const raycaster = new THREE.Raycaster();
  raycaster.far = 2.5;
  const direction = new THREE.Vector3();
  const highlight = new THREE.BoxHelper(undefined, 0xffd45a);
  highlight.visible = false;
  R.scene.add(highlight);
  let target = null;

  function updateTarget() {
    target = null;
    if (started) {
      R.camera.updateMatrixWorld(true);
      R.camera.getWorldDirection(direction);
      raycaster.set(R.camera.position, direction);
      const objects = interactables;
      for (const item of objects) item.mesh.updateWorldMatrix(true, true);
      const hits = raycaster.intersectObjects(objects.map(item => item.mesh), true);
      if (hits.length) {
        const hit = hits[0];
        const blocked = world.raycast(raycaster.ray.origin, direction, Math.max(0, hit.distance - 0.05));
        if (!blocked) {
          target = objects.find(item => {
            for (let object = hit.object; object; object = object.parent) {
              if (object === item.mesh) return true;
            }
            return false;
          }) || null;
        }
      }
    }
    if (!target && started) {
      target = interactables.find(item => item.isNearby?.(player)) || null;
      const p = player.body.pos;
      if (!target && officeDoor.locked && Math.abs(p.y - officeExit.y) < 1 &&
          Math.abs(p.x - officeExit.x) < 0.8 && p.z >= officeExit.z - 0.8 && p.z < level.officeBounds.z1) {
        target = officeDoor;
      }
    }
    highlight.visible = !!target && target.type !== 'climb';
    if (highlight.visible) { highlight.setFromObject(target.mesh); highlight.update(); }
    interaction.textContent = target ? (target.type === 'person' ? target.label : `F  ${target.label}`) : '';
  }

  function updateCoordinates() {
    const p = player.body.pos;
    coordinates.textContent = performance.now() < copyStatusUntil ? copyStatus : `世界坐标  X ${p.x.toFixed(2)}  Y ${p.y.toFixed(2)}  Z ${p.z.toFixed(2)}`;
  }
  function beginPlay() {
    sound.resume();
    sound.cue('bell');
    started = true;
    start.classList.add('hide');
    lockPointer();
  }
  start.addEventListener('click', beginPlay);
  canvas.addEventListener('mousedown', () => {
    if (started && document.pointerLockElement !== canvas) lockPointer();
  });
  if (qs.has('test') || qs.has('autostart')) {
    started = true;
    start.classList.add('hide');
  }

  function updateHiding() {
    const p = player.body.pos;
    const concealed = stallDoors.some(door => !door.isOpen && Math.abs(p.y + 0.14 - door.mesh.position.y) < 1.4 &&
      Math.abs(p.x - door.mesh.position.x) < 1.05 && p.z < door.mesh.position.z - 0.15 && p.z > -14);
    if (concealed && !hidden) {
      hidingVisits++;
      notify('隔间门挡住了视线。等外面安静了再走。');
    }
    hidden = concealed;
  }

  function updateCheckpoint(inRoom) {
    const p = player.body.pos;
    if (checkpoint.rank < 1 && !inRoom && p.y > 6 && p.z > 0 && p.x > -15 && p.x < 1) {
      checkpoint = { name: '教室后门', position: new THREE.Vector3(-13.1, 8.05, 1.25), yaw: Math.PI / 2, rank: 1 };
      notify('检查点：教室后门。被抓后保留道具，从这里继续。');
    }
    if (checkpoint.rank < 2 && p.y < 1.5 && p.z > 3.4 && p.x > -35 && p.x < 33) {
      checkpoint = { name: '一楼楼梯口', position: new THREE.Vector3(-31, 0.05, 1.6), yaw: Math.PI, rank: 2 };
      notify('检查点：一楼。接下来选正门或后墙，不必重走教学楼。');
    }
  }

  function updateObjective() {
    const p = player.body.pos;
    let text;
    if (player.sitting) text = '目标：逃学\n观察老师，起身离开座位。后排有数学试卷，能应付主任。';
    else if (p.y > 6 && p.z < 0 && p.x < 14) text = '目标：从后门离开教室\nC 蹲下穿过课桌，F 开门。被提醒不等于失败。';
    else if (p.y > 6) text = inventory.has('leave-slip') ? '目标：带着请假条下楼\n从东西两侧楼梯到一楼，再去南墙正门。' : '目标：选一条逃学路线\n正门：东侧连廊办公室拿请假条\n后墙·狗洞：器材室翻箱倒柜找钳子（11 处容器随机）\n后墙·翻墙：食堂二楼搬椅子去西墙缺口\n按 M 看地图';
    else if (inventory.has('leave-slip')) text = '目标：正门逃学\n去南墙大门，向门卫出示请假条。\n等他开门后，真正走出校园。';
    else if (inventory.has('pliers') && !routeState.wireOpened) text = '目标：后墙·狗洞\n去北墙橙色标记的狗洞，按住 F 剪铁网。\n剪开后再按住 C 蹲着钻出去。';
    else if (inventory.has('chair') || routeState.carried || routeState.placed) text = '目标：后墙·翻墙\n把椅子搬到食堂西侧无栏杆缺口。\n观察实体巡查老师，F 放椅子，再按 F 翻越。';
    else text = '目标：选择出口\n正门需要办公室请假条。\n后墙·狗洞需要器材室翻出来的钳子（11 处容器随机藏）。\n后墙·翻墙需要食堂二楼废椅子。\n按 M 查看地图。';
    if (objectiveEl.textContent !== text) objectiveEl.textContent = text;
  }

  function recover(reason) {
    recoveries++;
    pendingRecovery = null;
    dialogue = null;
    dialogueEl.classList.remove('open');
    clearInput();
    classroom.reset();
    directorBehavior.reset();
    backwallRoute.reset();
    sportsTeacherBehavior.reset();
    canteenLadyBehavior.reset();
    floorDirectorBehavior.reset();
    officeEscort = null;
    officeAttention = 0;
    officeGrace = 5;
    // 被抓回档：二次进入 / 交卷子 的进度一起清掉，这一轮重新开始。
    officeVisits = 0;
    officeReentryPending = false;
    officeSlipGiven = false;
    officeBookBumps = 0;
    officeComplained = false;
    touchingBooks = false;
    hidden = false;
    recoveryGrace = 5;
    // 回档 = 这一轮翻篇：搜捕结束，可疑度砍一半（不是清零，
    // 免得玩家靠"故意被抓"来洗白）。
    raid = 0;
    heat = Math.min(heat, HEAT_MAX * 0.5);
    lastDirectorMode = '';
    lastBackwallWarning = false;
    lastOfficeSeen = false;
    player.teleport(checkpoint.position, checkpoint.yaw);
    if (checkpoint.rank === 0) player.sitAt(level.seat, checkpoint.yaw);
    notify(`${reason}\n回到${checkpoint.name}，道具和椅子状态保留。`);
  }

  let routeState = { label: '', warning: false, progress: 0 };
  // ================================================================
  //  总体可疑度（0~100）
  //  它只由"事件"往上加，不跟任何 NPC 的实时注意值挂钩。
  //  之前是 heat = max(heat, notice * 0.8) —— 老师注意值一涨到 100，
  //  可疑度瞬间顶到 80，等于"一下就满了"，那条进度条毫无意义。
  //  现在改成攒事件：被警告 / 被拎回座位 / 被主任盘问 / 被后墙老师发现 /
  //  翻器材室 / 撞课桌，每次加一小截；平时每秒回落一点，躲得好就慢慢洗白。
  //  攒满 100 → 全校搜捕：三个 NPC 一起进警戒，持续一段时间后回落。
  // ================================================================
  const HEAT_MAX = 100;
  // 每秒自然回落。原来是 0.6（100 点约 166 秒洗白），现在降到 0.1 ——
  // 差不多 10 秒才掉 1 点，一次"被主任看见"（3.5）要靠躲 35 秒才抵掉。
  // 可疑度因此变成"攒起来就赖着"的东西，玩家必须真的避开，而不是跑两圈就没事。
  const HEAT_DECAY = 0.1;
  const RAID_TIME = 20;          // 全校搜捕持续秒数
  const RAID_AFTER = 42;         // 搜捕结束后可疑度落回到这个值
  const HEAT_EVENT = {
    classroomChase: 22,   // 老师开始追杀（注意值满）
    escort: 14,           // 被老师拎回座位
    // 主任盘问那一路（试卷 / 厕所 / 回教室）的可疑度由 director-behavior.js
    // 的 question() 里精确记账，这里只留"他开始追"这一条 —— 看到人只加一点点。
    directorChase: 3.5,
    backwallAlert: 20,    // 后墙老师发现你
    // 办公室老师看见你只加一点点：办公室是必经关卡（拿请假条 / 试卷），
    // 一进门就被看见两次就满 100 直接全校搜捕，玩家根本没得玩。
    officeSeen: 5,
    searchSpot: 3,        // 器材室翻完一处
    bumpDesk: 1.5,        // 撞课桌 peng！
  };
  let heat = 0;
  let raid = 0;
  let lastDirectorMode = '';
  let lastBackwallWarning = false;
  let lastOfficeSeen = false;
  let lastOpenedSpots = 0;

  // 直接加一个数值（主任盘问那条路用）。addHeat(kind) 是查表版本。
  function addHeatAmount(amount) {
    if (!(amount > 0) || raid > 0) return;
    heat = Math.min(HEAT_MAX, heat + amount);
    if (heat >= HEAT_MAX) startRaid();
  }

  function addHeat(kind) {
    addHeatAmount(HEAT_EVENT[kind] || 0);
  }

  // 全校搜捕：所有 NPC 一起进警戒，走的是他们各自"发现你了"那条路。
  // 台词统一在这里喊一句，NPC 那边传 silent，否则几个人抢同一个位置说话。
  function startRaid() {
    raid = RAID_TIME;
    heat = HEAT_MAX;
    classroom.alarm();
    // 主任这一路要传搜捕时长：平时"你一进教室他就放弃"，搜捕期间他会追进去。
    directorBehavior.alarm(true, RAID_TIME);
    floorDirectorBehavior.alarm(true, RAID_TIME);
    backwallRoute.alarm();
    sound.cue('alert');
    notify('广播：全校搜捕。所有老师注意，找到那个逃学的学生。');
  }

  function updateStatus(dt) {
    recoveryGrace = Math.max(0, recoveryGrace - dt);
    const cs = classroom.getState();
    const classroomMode = cs.mode;
    const directorState = directorBehavior.getState();
    const directorMode = directorState.mode;
    const directorNotice = directorState.notice || 0;
    // 可疑度只随时间缓慢回落，不再从 NPC 的实时注意值同步过来 ——
    // 那样注意值一涨满，可疑度瞬间顶到 80，"一下就满了"。
    heat = Math.max(0, heat - HEAT_DECAY * dt);
    // ---- 事件累加：状态迁移的瞬间加一截 ----
    // 教室老师那一路不在这里判：他的"注意值满"由 onAlarm 回调直接 addHeat，
    // 这里再判一次 alerting/chasing 就会同一次发现记两份（实测 0 → 31.6）。
    // 主任盘问那一路也不在这里判：试卷 / 厕所 / 回教室的账在 director-behavior.js
    // 的 question() 里按"第几次被抓"精确记账（onHeat 回调），这里只管"他开始追"。
    if (directorMode === 'chasing' && lastDirectorMode !== 'chasing') addHeat('directorChase');
    if (routeState.warning && !lastBackwallWarning) addHeat('backwallAlert');
    if (officeSeen && !lastOfficeSeen) addHeat('officeSeen');
    const openedSpots = routeState.openedSpots || 0;
    if (openedSpots > lastOpenedSpots) {
      for (let i = lastOpenedSpots; i < openedSpots; i++) addHeat('searchSpot');
    }
    lastOpenedSpots = openedSpots;
    lastDirectorMode = directorMode;
    lastBackwallWarning = !!routeState.warning;
    lastOfficeSeen = officeSeen;
    // ---- 全校搜捕倒计时 ----
    if (raid > 0) {
      raid = Math.max(0, raid - dt);
      if (raid === 0) {
        heat = Math.min(heat, RAID_AFTER);
        notify('广播：搜捕结束。各班继续上课。');
      }
    }
    // 右上角全局可疑度：一直显示，涨起来变色。
    heatNumEl.textContent = `${Math.round(heat)}%`;
    heatFillEl.style.width = `${heat}%`;
    heatWrapEl.classList.toggle('warm', heat >= 25 && heat < 65);
    heatWrapEl.classList.toggle('hot', heat >= 65);
    // HUD 那条注意值进度条：只有老师真的在盯你的时候才显形。
    const showNotice = cs.notice > 0.5;
    noticeWrapEl.classList.toggle('hide', !showNotice);
    noticeWrapEl.classList.toggle('hot', cs.notice >= 60);
    if (showNotice) {
      noticeNumEl.textContent = String(Math.round(cs.notice));
      noticeFillEl.style.width = `${Math.min(100, cs.notice)}%`;
    }
    let status = '暂时没被发现';
    let levelOfRisk = 0;
    if (hidden) status = '隔间安全 · 等脚步远去';
    // 器材室翻找会留下痕迹：翻得越多，这边越容易被注意到。
    // 放在最前面，让后面更严重的状态（起疑 / 被盯上）能覆盖它。
    if (routeState.searchHeat > 0) {
      status = `在器材室翻东西 · 可疑度 ${Math.round(routeState.searchHeat)}%`;
      levelOfRisk = Math.max(levelOfRisk, routeState.searchHeat / 140);
    }
    if (officeAttention > 0) { status = '办公室老师起疑 · 蹲下或应答'; levelOfRisk = officeAttention / 1.75; }
    if (routeState.warning) { status = '巡查老师发现了你 · 切断视线'; levelOfRisk = 0.65; }
    if (['alerting', 'warning'].includes(classroomMode) || ['alerting'].includes(directorMode)) { status = '有人起疑 · 现在还能补救'; levelOfRisk = 0.55; }
    if (['chasing', 'searching'].includes(classroomMode) || ['chasing', 'searching'].includes(directorMode)) { status = '被盯上了！找遮挡或回教室'; levelOfRisk = 0.9; }
    // 老师正在攒注意值（还没满）：给个明确提示，玩家能看见自己快被发现了。
    if (cs.notice >= 60 && !['chasing', 'searching'].includes(classroomMode)) { status = '老师注意到你了 · 蹲下或回座位'; levelOfRisk = Math.max(levelOfRisk, 0.4); }
    if (recoveryGrace > 0) { status = `回到${checkpoint.name} · 5 秒缓冲`; levelOfRisk = 0; }
    // 全校搜捕优先级最高：这时候别再说"暂时没被发现"了。
    if (raid > 0) { status = `全校搜捕中 · 还剩 ${Math.ceil(raid)} 秒`; levelOfRisk = 1; }
    suspicion = Math.max(levelOfRisk, heat / 100);
    suspicionEl.textContent = status;
  }

  function step(dt, t, elapsed = dt) {
    if (map.isOpen()) {
      map.update();
      R.render(t, { hurt: 0, flash: 0, lowHp: 0 });
      input.mouseDX = 0;
      input.mouseDY = 0;
      return;
    }
    if (started && !dialogue && !ended) {
      elapsedPlay += elapsed;
      if (officeEscort) updateOfficeEscort(dt);
      else player.update(dt, input);
      sound.update(dt, player.body.onGround && !player.sitting && !player.climbing ? Math.hypot(player.body.vel.x, player.body.vel.z) : 0, input.run);
      inventory.update(dt);
      sports.update(dt);
      updateHiding();
      bumpCooldown = Math.max(0, bumpCooldown - elapsed);
      const p = player.body.pos, room = level.classroom;
      const inRoom = p.x > room.x1 && p.x < room.x2 && p.z > room.z1 && p.z < room.z2 && Math.abs(p.y - room.floor * level.fh) < 2;
      updateCheckpoint(inRoom);
      if (inRoom && player.body.hitWall && bumpCooldown <= 0) {
        const nearDesk = level.desks.some(d => Math.abs(p.x - d.x) < 0.39 + 0.34 + 0.12 && Math.abs(p.z - d.z) < 0.62 + 0.34 + 0.12);
        if (nearDesk) { bumpCooldown = 0.6; flashText(bumpEl, 'peng！'); classroom.bump(); addHeat('bumpDesk'); }
      }
      routeState = backwallRoute.update(dt, input.holdInteract && !officeEscort);
      if (!pendingRecovery && !officeEscort) updateOffice(dt);
      if (!pendingRecovery && !dialogue && recoveryGrace <= 0) classroom.update(dt);
      if (!pendingRecovery && !dialogue && !officeEscort && recoveryGrace <= 0) directorBehavior.update(dt);
      if (!pendingRecovery && !dialogue && !officeEscort) sportsTeacherBehavior.update(dt);
      if (!pendingRecovery && !dialogue && !officeEscort) canteenLadyBehavior.update(dt);
      if (!pendingRecovery && !dialogue && !officeEscort && recoveryGrace <= 0) floorDirectorBehavior.update(dt);
      if (!pendingRecovery && !dialogue) updateGuard(dt);
      routeProgressEl.textContent = routeState.label || '';
      // 器材室翻找进度条（屏幕中间偏下）。翻找文案已经从左上角的
      // #route-progress 里挪到这里，那边只在剪铁网 / 翻墙时才显示。
      const searching = !!routeState.searching;
      searchEl.classList.toggle('on', searching);
      if (searching) {
        const pct = Math.round((routeState.searchProgress || 0) * 100);
        searchLab.textContent = `翻找${routeState.searchSpot} ${pct}%`;
        searchFill.style.width = `${pct}%`;
      }
      updateObjective();
      updateStatus(dt);
    }
    updateTarget();
    if (started && !dialogue && !ended && !pendingRecovery && !officeEscort && !player.climbing && input.interact) {
      if (target?.interact) {
        const changed = target.interact(player);
        if (changed && target.type === 'item') sound.cue('paper');
      } else sports.action();
      updateTarget();
    }
    input.interact = false;
    if (pendingRecovery && !ended) recover(pendingRecovery);
    updateCoordinates();
    R.render(t, { hurt: 0, flash: 0, lowHp: 0 });
    input.mouseDX = 0;
    input.mouseDY = 0;
  }
  updateCoordinates();
  let last = performance.now();
  function tick() {
    requestAnimationFrame(tick);
    const now = performance.now();
    const elapsed = (now - last) / 1000;
    last = now;
    step(Math.min(0.05, elapsed), now / 1000, elapsed);
  }

  return {
    start: beginPlay, step, input, choose: chooseDialogue, select: inventory.select,
    getState: () => ({
      started, suspicion, ended, heat, raid, inventory: inventory.getState(), classroom: classroom.getState(), director: directorBehavior.getState(),
      sports: sports.getState(), sportsTeacher: sportsTeacherBehavior.getState(),
      canteenLady: canteenLadyBehavior.getState(), floorDirector: floorDirectorBehavior.getState(),
      office: { locked: officeDoor.locked === true, escorting: !!officeEscort, attention: officeAttention,
        noise: officeNoise, listening: officeListen > 0,
        visits: officeVisits, reentryPending: officeReentryPending, slipGiven: officeSlipGiven,
        bookBumps: officeBookBumps, complained: officeComplained, grace: officeGrace },
      route: { ...routeState, checkpoint: checkpoint.name, recoveries, questions, hidingVisits, gateOpen, gateChecking: gateCheck > 0, hidden, objective: objectiveEl.textContent },
      dialogue: dialogue ? { speaker: dialogue.speaker, text: dialogue.text, options: dialogue.options.map(o => o.text),
        disabledOptions: dialogue.options.flatMap((option, index) => option.disabled ? [index] : []) } : null,
      player: { position: player.body.pos.toArray(), velocity: player.body.vel.toArray(), yaw: player.yaw,
        pitch: player.pitch, crouching: player.crouching, sitting: player.sitting },
      target: target ? { id: target.id, type: target.type, label: target.label } : null,
      models: { students: level.students.length, teachers: teachers.length, desks: level.desks.length },
    }),
    run: () => requestAnimationFrame(tick),
    ...(qs.has('test') ? { teleport: (x, y, z, yaw = 0, pitch = 0) => {
      player.teleport(new THREE.Vector3(x, y, z), yaw);
      player.pitch = pitch;
      clearInput();
    } } : {}),
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  createGame({ document, window, location, performance, requestAnimationFrame }).run();
}
