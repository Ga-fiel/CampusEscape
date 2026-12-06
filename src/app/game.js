import * as THREE from '../../vendor/three/three.module.js';
import { InkRenderer, INK, makeInkMaterial } from '../presentation/render.js';
import { World } from '../core/physics.js';
import { buildSchool } from '../world/school.js';
import { buildCampus } from '../world/campus.js';
import { buildDutyArea } from '../world/duty-area.js';
import { createDuty } from '../behavior/duty.js';
import { Player } from '../core/player.js';
import { buildTeacher, buildOfficeTeacher, buildDirector, buildGateGuard, buildCanteenLady, buildPeClass } from '../actors/npc.js';
import { createInventory } from '../core/inventory.js';
import { createClassroomBehavior } from '../behavior/classroom-behavior.js';
import { createClassroomOpening } from '../behavior/classroom-opening.js';
import { createFriendToilet } from '../behavior/friend-toilet.js';
import { createWorldRandom, reloadClassroomCheckpoint } from '../core/checkpoint.js';
import { createDirectorBehavior } from '../behavior/director-behavior.js';
import { createOfficeBehavior } from '../behavior/office-behavior.js';
import { beginNavigationFrame } from '../actors/npc-navigation.js';
import { createSports } from '../behavior/sports.js';
import { createPeClass } from '../behavior/pe-class.js';
import { createBackwallRoute } from '../behavior/backwall-route.js';
import { createSound } from '../presentation/sound.js';
import { createMap } from '../ui/map.js';
import { createEndingSequence } from '../sequences/ending-sequence.js';
import { createWakeSequence } from '../sequences/wake-sequence.js';
import { appendOptionHint, createGameHud, flashText } from '../ui/game-hud.js';

export const isSpectatorPath = path => path === '/admin' || path === '/admin/';
export const isEndingPath = path => path === '/end' || path === '/end/';

export function createGame({ document, window, location, performance, requestAnimationFrame, renderer, setTimeout: setTimeoutFn, clearTimeout: clearTimeoutFn,
  resumeCheckpoint = null, resumeNeedsClick = false, onRestoreCheckpoint = null, skipWake = false,
  seed = Math.floor(Math.random() * 4294967296) } = {}) {
  seed = resumeCheckpoint?.seed ?? seed;
  const worldRandom = createWorldRandom(seed);
  const qs = new URLSearchParams(location.search);
  const legacyDebug = qs.has('test') && (qs.has('x') || qs.has('raid'));
  // 定时器：浏览器里就是 window 的；headless 会传自己的（跟着模拟时钟走）。
  // 不接这两个的话，headless 下 setTimeout 落到 Node 真实时间上，
  // 模拟时间跑完 2.6 秒也等不到回调，提示卡永远不关（探针里实测 open=true）。
  const later = typeof setTimeoutFn === 'function' ? setTimeoutFn : (fn, ms) => setTimeout(fn, ms);
  const cancel = typeof clearTimeoutFn === 'function' ? clearTimeoutFn : (id) => clearTimeout(id);
  const { speak, fadeText, showPickup, updateSearchHud } = createGameHud({ document, later, cancel });
  const canvas = document.getElementById('c');
  const coordinates = document.getElementById('coordinates');
  const interaction = document.getElementById('interaction');
  const start = document.getElementById('start');
  const startButton = document.getElementById('start-button');
  const R = renderer || new InkRenderer(canvas);
  const sound = createSound(window);
  R.camera.fov = 74;
  R.camera.updateProjectionMatrix();
  const spectator = isSpectatorPath(location.pathname) ? R.camera.clone() : null;

  const world = new World();
  const level = buildSchool(R.scene, world, worldRandom);
  const campus = buildCampus(R.scene, world, worldRandom);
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
  const canteenLady = buildCanteenLady(R.scene, { position: new THREE.Vector3(-48.16, 0, 7.24), rotationY: Math.PI });
  const peClass = buildPeClass(R.scene, { origin: new THREE.Vector3(107.59, -0.02, -8.95) });
  const inventory = createInventory({
    scene: R.scene, document, level, campus,
    // 每拿到一件东西都弹一张和对话同款的提示卡（用户要求）。
    // 文案按道具给一句"这东西能干什么"，而不是干巴巴的"获得 X" ——
    // 玩家真正需要知道的是下一步去哪用。
    onPickup: (name) => {
      const lines = {
        '数学试卷': '考得还不错的试卷，上面有几行笔记。',
        '请假条（未签名）': '一张还没有教师签字的请假条。现在这样交给门卫也不会算数。',
        '请假条': '教师签字已经补全，可以作为正门的离校凭证。',
        '可乐': '一瓶可口可乐',
        '钳子': '一把老虎钳，看着挺唬人。',
        '椅子': '可以拿来垫脚，按 G 放下。',
      };
      showPickup(`拿到 ${name}`, lines[name] || `背包里多了一件东西：${name}。`);
      sound.cue('paper');
    },
  });
  const sports = createSports({ scene: R.scene, camera: R.camera, world, player, campus, document });
  const dutyArea = buildDutyArea(R.scene, world);
  const duty = createDuty({
    area: dutyArea, player, world, inventory, showDialogue, fadeText, caught,
    isHidden: () => hidden,
    isHandsBusy: () => inventory.has('chair') || sports.holdingBall,
  });
  const interactables = [...level.interactables, ...(campus.interactables || []), ...namedPeople,
    ...inventory.interactables, ...sports.interactables, ...duty.interactables];
  // 解散后的体育课和张三的交易独立于体育老师的盘问与搜捕。
  const peClassBehavior = createPeClass({
    player, peClass, inventory, notify,
    showDialogue,
    isBusy: () => !!dialogue,
    onMeetFriend: () => { zhangsanMet = true; learnZhangsanPosition(); },
    onSeeFriend: learnZhangsanPosition,
    canSeeFriend(position) {
      const eye = player.eye;
      const direction = position.clone().sub(eye);
      return direction.lengthSq() <= 25 ** 2 &&
        R.camera.getWorldDirection(new THREE.Vector3()).dot(direction.normalize()) > 0.78 &&
        world.hasLineOfSight(eye, position);
    },
    getOfficeFailed: () => office.failed,
    onMapIntel: markRearExits,
    onFade: fadeText,
    onHelpRearWall: () => { if (!rearHelpUsed) rearHelpReady = true; },
    onConversationFinished: () => captureCheckpoint('zhangsan'),
  });
  interactables.push(...peClassBehavior.interactables);
  const input = {
    forward: false, back: false, left: false, right: false,
    run: false, crouch: false, jump: false, interact: false, holdInteract: false, mouseDX: 0, mouseDY: 0,
  };
  const keys = {
    KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right',
    ShiftLeft: 'run', ShiftRight: 'run',
  };
  let started = false;
  let pausedAt = null;
  let hadPointerLock = false;
  const pauseMenu = document.getElementById('pause-menu');
  const pauseResume = document.getElementById('pause-resume');
  const waitingToResume = !!resumeCheckpoint && resumeNeedsClick;
  let copyStatus = '';
  let copyStatusUntil = 0;
  let suspicion = 0;
  let ended = null;
  let endingSequence = null;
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
  const noteReminder = document.getElementById('note-reminder');
  const objectiveEl = document.getElementById('objective');
  let elapsedPlay = 0;
  const classDuration = 18 * 60 * 1000;
  const countdownEl = document.getElementById('class-countdown');
  let classDeadline = resumeCheckpoint?.classDeadline ?? null;
  let countdownRemaining = classDeadline === null ? classDuration : Math.max(0, classDeadline - Date.now());
  let countdownLast = performance.now();
  const recoveries = resumeCheckpoint?.recoveries ?? 0;
  let backwallRecoveryHintSeen = !!resumeCheckpoint?.backwallRecoveryHintSeen;
  let questions = 0;
  let hidingVisits = 0;
  let checkpoint = resumeCheckpoint;
  const checkpointNames = { 'classroom-rear': '教室后门', 'east-stairs': '东楼梯平台', zhangsan: '张三旁', shop: '小卖部门口' };
  const checkpointName = () => checkpointNames[checkpoint?.checkpointId] ?? '教室后门';
  const visitedCheckpoints = new Set(resumeCheckpoint?.visitedCheckpoints ?? (checkpoint ? [checkpoint.checkpointId] : []));
  let hidden = false;

  const hideBins = campus.hideBins || [];
  let binRaidHint = 0;      // 搜捕期间刷新提示的节流
  let inBin = null;         // 当前躲着的桶（= player.hiddenIn，单独存一份方便判断）

  // 一楼两个花坛。蹲在里面算躲藏 —— 砖沿 0.62 米高，蹲下只有 0.72 米，
  // 人整个缩在沿口下面，老师站在外面平视看不到。
  // 花坛北面留了 1.5 米豁口（src/world/campus.js），老师也能走进来，
  // 所以"躲花坛"不是绝对安全：他走进来贴到跟前还是抓得到。
  const flowerBeds = campus.beds || [];
  let inBed = null;         // 当前蹲着的花坛（null = 不在花坛里）
  let bedRaidNoted = false; // 搜捕时提示"花坛挡不住"只说一次
  // 搜捕结束后的"送所有人回原位"倒计时（秒）。见 updateStatus 里那段注释。
  let raidHomeDelay = 0;
  function bedAt(p) {
    for (const b of flowerBeds) {
      if (p.x > b.x1 + 0.3 && p.x < b.x2 - 0.3 && p.z > b.z1 + 0.3 && p.z < b.z2 - 0.3) return b;
    }
    return null;
  }

  // NPC 说的话统一是"角色名：内容"这种格式（主任：…… / 老师：…… / 门卫：……）。
  // 这类台词摆在屏幕正中央，和游戏指示分开：
  //   台词 = 有人在跟你说话，你得听清是谁、说了什么
  //   指示 = 系统告诉你下一步去哪、按什么键
  // 原来两样都挤在右上角同一块 #suspicion-notice 里，玩家分不清哪句要听、哪句要照做。
  const SPEECH_PREFIX = /^(后墙老师|体育老师|食堂阿姨|主任|老师|门卫|广播)\s*[：:]\s*/;

  function notify(text) {
    const match = SPEECH_PREFIX.exec(text);
    if (match) speak(match[1], text.slice(match[0].length));
    else flashText(suspicionNotice, text);
    if (text.includes('脚步')) sound.cue('patrol');
    else if (/站住|那边|停了笔|起疑/.test(text)) sound.cue('alert');
  }

  let directorPursuitShown = false;
  function directorPursuit(reason, speaker = '主任') {
    const first = !directorPursuitShown;
    if (first) {
      directorPursuitShown = true;
      flashText(suspicionNotice, '可以站住接受盘问，或躲进教室、厕所隔间。');
    }
    speak(speaker, reason === 'stairs' ? '诶诶！不是去厕所你去哪里你？' : first ? '哪个班的，停下！' : '站住，别跑！');
    sound.cue('alert');
  }

  const snackModels = new Map(campus.pickups.filter(item => item.itemId).map(item => [item.itemId, item.mesh]));
  const snackFlights = [];
  const snackPoint = new THREE.Vector3();
  const snackSegment = new THREE.Vector3();

  function updateSnackThrows(dt) {
    for (let i = snackFlights.length - 1; i >= 0; i--) {
      const { mesh, from, velocity } = snackFlights[i];
      const t = (snackFlights[i].elapsed += dt);
      snackPoint.copy(from).addScaledVector(velocity, t);
      snackPoint.y -= 7 * t * t;
      snackSegment.subVectors(snackPoint, mesh.position);
      const length = snackSegment.length();
      const contact = length > 1e-6
        ? world.raycast(mesh.position, snackSegment.divideScalar(length), length + 1e-6)
        : null;
      if (contact || t >= 5) {
        R.scene.remove(mesh);
        snackFlights.splice(i, 1);
        if (contact) {
          sound.cue('step');
          backwallRoute.distractAt(contact.point);
        }
      } else {
        mesh.position.copy(snackPoint);
        mesh.rotation.set(t * 11, t * 6, t * 8);
      }
    }
  }

  function dropHeldItem() {
    const selected = inventory.selectedItem();
    const snack = snackModels.get(selected?.id);
    if (snack) {
      if (player.hiddenIn || player.climbing || office.escorting || pendingRecovery) return false;
      if (!inventory.replaceSelected(null)) return false;
      const mesh = snack.clone();
      mesh.visible = true;
      const from = player.eye;
      const velocity = R.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(13);
      velocity.y += 1.8;
      mesh.position.copy(from);
      R.scene.add(mesh);
      snackFlights.push({ mesh, from, velocity, elapsed: 0 });
      return true;
    }
    const p = player.body.pos;
    const drop = (id, label) => {
      if (!inventory.has(id)) return false;
      inventory.remove(id);
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
      dropToast(label, p.x + fx * 0.8, p.z + fz * 0.8);
      return true;
    };
    if (inventory.has('chair')) {
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
      const placed = backwallRoute.dropChair(new THREE.Vector3(p.x + fx, p.y, p.z + fz));
      notify(placed ? '椅子放下了，可以再搬起来。' : '这里放不下椅子，换个空一点的位置。');
      return placed;
    }
    if (drop('tongs', '老虎钳')) {
      notify('老虎钳扔在地上了。');
      return true;
    }
    notify('手上没有能扔的东西。');
    return false;
  }

  // 扔在地上的道具：不重新建模，只弹一句提示（地上的东西靠"回来还能捡"
  // 这句文案交代）。真要在地上放模型，得给 inventory 加一套落点回收逻辑，
  // 收益不抵复杂度 —— 玩家真正需要的反馈是"确实扔掉了"。
  function dropToast(label, x, z) {
    showPickup(`放下 ${label}`, `${label}扔在 (${x.toFixed(1)}, ${z.toFixed(1)}) 附近的地上。`);
  }

  function clearInput() {
    for (const key of Object.values(keys)) input[key] = false;
    input.jump = input.interact = input.holdInteract = false;
    input.mouseDX = input.mouseDY = 0;
  }
  function lockPointer() {
    try {
      const request = canvas.requestPointerLock?.();
      request?.catch?.(() => {});
    } catch {}
  }

  function pauseGame() {
    if (pausedAt !== null || !started || spectator || ended || pendingRecovery) return;
    if (updateCountdown()) return;
    pausedAt = performance.now();
    clearInput();
    document.getElementById('pause-status').textContent = [countdownEl.textContent,
      `全局可疑度：${Math.round(heat)}%`, `最近存档：${checkpoint ? checkpointName() : '未激活'}`].join('\n');
    pauseMenu.classList.add('open');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    pauseResume.focus?.();
  }

  function resumeGame() {
    if (pausedAt === null) return;
    countdownLast = last = performance.now();
    if (classDeadline !== null) classDeadline = Date.now() + countdownRemaining;
    pausedAt = null;
    pauseMenu.classList.remove('open');
    if (!dialogue && !map.isOpen()) lockPointer();
  }

  pauseResume.addEventListener('click', resumeGame);
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (hadPointerLock && !locked && !dialogue && !map.isOpen()) pauseGame();
    hadPointerLock = locked;
  });

  function chooseDialogue(index) {
    if (pausedAt !== null) return false;
    const option = dialogue?.options[index];
    if (!option || option.disabled) return false;
    dialogue = null;
    dialogueEl.classList.remove('open');
    option.onSelect?.();
    if (!ended) updateObjective();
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
      appendOptionHint(document, button, option.hint);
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
  // 结束面板：文案 + 一组按钮。
  // 原来只有一个写死的「重开」按钮，死亡也走这条，等于"被抓 = 重开"。
  // 现在按钮按 options 动态建：死亡给你「回到存档点 / 从头开始」，
  // 胜利只给「重开一局」。
  let lastEndingOptions = [];
  function showEnding(text, options) {
    document.getElementById('ending-text').textContent = text;
    const box = document.getElementById('ending-options');
    box.innerHTML = '';
    lastEndingOptions = options.map(option => option.text);
    for (const option of options) {
      const button = document.createElement('button');
      if (option.primary) button.className = 'primary';
      button.textContent = option.text;
      appendOptionHint(document, button, option.hint);
      button.addEventListener('click', option.onSelect);
      box.appendChild(button);
    }
    endingEl.classList.add('open');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }
  function startCountdown() {
    if (classDeadline !== null) return;
    countdownRemaining = Math.max(0, classDuration - (resumeCheckpoint?.elapsedPlay ?? 0) * 1000);
    classDeadline = Date.now() + countdownRemaining;
    countdownLast = performance.now();
  }
  function updateCountdown() {
    if (classDeadline === null) return false;
    const now = performance.now();
    countdownRemaining = Math.max(0, Math.min(countdownRemaining - Math.max(0, now - countdownLast), classDeadline - Date.now()));
    countdownLast = now;
    classDeadline = Date.now() + countdownRemaining;
    const seconds = Math.ceil(countdownRemaining / 1000);
    if (countdownEl) countdownEl.textContent = `下课倒计时：${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    if (countdownRemaining > 0) return false;
    if (ended !== '下课了') {
      ended = '下课了';
      pendingRecovery = null;
      clearInput();
      dialogue = null;
      dialogueEl.classList.remove('open');
      map.close();
      start.classList.add('hide');
      document.getElementById('wake-overlay')?.classList.remove('open');
      showEnding('下课了', [{ text: '从头开始', primary: true, onSelect: restartPlay }]);
    }
    return true;
  }
  function playEnding(reason) {
    if (ended) return;
    ended = reason;
    clearInput();
    dialogue = null;
    dialogueEl.classList.remove('open');
    map.close();
    start.classList.add('hide');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    endingSequence = createEndingSequence({ document, canvas, renderer: R, campus });
    endingSequence.start();
  }
  function restartPlay() {
    if (!location.href) {
      location.reload();
      return;
    }
    const url = new URL(location.href);
    url.searchParams.set('restart', '');
    location.replace(url.href);
  }
  // 被抓 = 真死，不是"拎回座位继续"。没存过档就只能重来，
  // 存过档才让你选回存档点还是从头开始。
  function die({ reason, source }) {
    if (ended) return;
    ended = reason;
    pendingRecovery = null;
    clearInput();
    dialogue = null;
    dialogueEl.classList.remove('open');
    const options = [];
    if (checkpoint) {
      options.push({
        text: `回到${checkpointName()}`,
        hint: '恢复最近的自动存档',
        primary: true,
        onSelect: () => {
          if (updateCountdown()) return;
          const restore = onRestoreCheckpoint ?? (snapshot => reloadClassroomCheckpoint(window, location, snapshot));
          const backwallRecoveryHintPending = source === 'backwall-teacher' && !backwallRecoveryHintSeen;
          if (!restore({ ...checkpoint, classDeadline, recoveries: recoveries + 1,
            backwallRecoveryHintSeen, backwallRecoveryHintPending })) {
            document.getElementById('ending-text').textContent = `${reason}\n\n存档暂时读不出来。`;
          }
        },
      });
    }
    options.push({ text: '从头开始', primary: !checkpoint, onSelect: restartPlay });
    const tail = checkpoint ? `存档点：${checkpointName()}` : '还没有存档。';
    const { failCause } = opening.getState();
    if (failCause === 'front-door' || failCause === 'rear-door') {
      document.getElementById('top-hud').classList.add('show-ending-objective');
    }
    if (failCause === 'front-door') objectiveEl.textContent = reason;
    if (failCause === 'rear-door') {
      objectiveEl.textContent = '后门发出的动静太大了，不然想办法在桌子上找个纸条传给朋友让他帮我打开吧';
    }
    showEnding(`${reason}\n\n${tail}`, options);
  }
  // 被抓统一排队，由主循环打开结束面板。
  let pendingRecovery = null;
  function caught(reason, source) {
    pendingRecovery ??= { reason, source };
  }
  const classroom = createClassroomBehavior({
    world, level: { ...level, students: level.students.filter(student => student !== level.opening.friend) },
    random: worldRandom, player, teacher: classroomTeacher, showDialogue, endGame: caught, onCue: notify,
    // 全校搜捕期间被他找到 = 直接死（不再拎回座位）。
    onCaught: caught,
    // 搜捕期间躲好（隔间门关上 / 钻进垃圾桶）他就看不见人 —— 用户要的"厕所能躲"。
    isHidden: () => hidden,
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
  const directorBehavior = createDirectorBehavior({ world, level, player, director, inventory, random: worldRandom, hallwayOpening: !legacyDebug, showDialogue, endGame: caught, onCue: notify, onFade: fadeText, onPursuit: directorPursuit, onHeat: (amount) => addHeatAmount(amount), isHidden: () => hidden });
  const backwallRoute = createBackwallRoute({
    scene: R.scene, campus, player, inventory, notify, random: worldRandom,
    onWin: (route) => win(route),
    onCaught(reason, source) {
      if (inBin && !player.hiddenIn) { inBin = null; hidden = false; }
      caught(reason, source);
    },
    onFade: fadeText,
    onNoise: () => sound.cue('gate'), onStep: () => sound.cue('patrol'),
    // 搜捕期间躲好（隔间门关上 / 钻进垃圾桶）他就看不见人。
    isHidden: () => hidden,
    // 翻器材室留下的痕迹要真的进全局可疑度（以前只记在 backwall-route 自己的
    // 局部变量里，翻到 100% 也不触发搜捕 —— 用户报的就是这个 bug）。
    onHeat: (amount) => addHeatAmount(amount),
    onRacket: (label, extra) => {
      sound.cue('alert');
      if (extra > 0) addHeatAmount(extra);
      notify(`${label}里的东西被你撞响了。`);
    },
  });
  interactables.push(...backwallRoute.interactables);
  const map = createMap({ document, getPlayer: () => ({ x: player.body.pos.x, y: player.body.pos.y, z: player.body.pos.z, yaw: player.yaw }) });
  const stallDoors = level.interactables.filter(item => item.id?.startsWith('toilet-stall-'));
  const office = createOfficeBehavior({
    world, level, officeTeachers, player, camera: R.camera, inventory, worldRandom,
    sound, notify, showDialogue, fadeText, addHeatAmount,
    hasMetZhangsan: () => zhangsanMet,
    isDeskBlocked: () => pendingRecovery || dialogue,
    onDeskBump: text => flashText(bumpEl, text),
  });

  namedPeople.find(person => person.id === 'gate-guard').interact = () => {
    if (!gateCheck && !gateOpening) guardDialogue();
  };
  const gateEntrance = campus.gateSpot;
  const guardTriggerZ = guard.position.z - 2.3;
  const gatePanels = [campus.gateL, campus.gateR];
  const gateClosedX = gatePanels.map(panel => panel.mesh.position.x);
  let gateCheck = 0;
  let gateOpening = 0;
  let gateOpen = false;
  let gateApproached = false;

  function win(route) {
    if (ended || updateCountdown()) return;
    sound.cue('success');
    const seconds = Math.floor(elapsedPlay);
    const time = `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, '0')} 秒`;
    const memory = route === '正门' ? '你拿着请假条走出去的样子，像是来办正事的。' : '鞋底沾了点草屑，教室里还没下课。';
    playEnding(`成功逃离 · ${route}\n${time}　主任盘问 ${questions} 次　躲进隔间 ${hidingVisits} 次\n被抓 ${recoveries} 次\n${memory}`);
  }

  function gateUnderPursuit() {
    const pursuing = state => ['alerting', 'chasing', 'searching'].includes(state.mode);
    return raid > 0 || pursuing(directorBehavior.getState()) ||
      routeState.warning;
  }

  function guardDialogue() {
    return showDialogue({ speaker: '门卫大爷', text: '上课时间出校？把请假条给我看看。', options: [
      { text: '出示请假条', onSelect() {
        if (gateUnderPursuit()) { speak('门卫', '等那边的老师把话问清楚了再过来。'); return; }
        if (!inventory.has('leave-slip') && !inventory.has('leave-slip-blank')) { speak('门卫', '你身上没有请假条。'); return; }
        if (!inventory.has('leave-slip')) {
          // 拿空白条来蒙：门卫一眼就看出来没签字，把你打发回去。
          // 用户要求「把没签名的请假条给门卫室会把你打发回去并加一定值的可疑度」。
          addHeatAmount(12);
          notify('门卫把请假条退回来：“没有教师签字，这张不算数。”');
          notify('拿空白请假条糊弄门卫 · 可疑度 +12%');
          return;
        }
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
    if (gateCheck > 0 && gateUnderPursuit()) {
      gateCheck = 0;
      speak('门卫', '先等等，我看有老师在找你。');
    }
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
    if (gateOpen && !gateUnderPursuit() && p.x > campus.gateGap.x1 && p.x < campus.gateGap.x2 && p.z > campus.wall.z2 + 1.1 && p.z < campus.wall.z2 + 3) win('正门');
    if (!near) gateApproached = false;
    else if (!gateApproached && !gateCheck && !gateOpening && !gateUnderPursuit()) gateApproached = guardDialogue();
  }

  const flightKeys = new Set();
  const flightBindings = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ControlLeft', 'ControlRight', 'KeyC', 'ShiftLeft', 'ShiftRight',
  ]);
  window.addEventListener('keydown', e => {
    if (spectator) {
      if (flightBindings.has(e.code)) {
        flightKeys.add(e.code);
        e.preventDefault();
      }
      // 管理员（自由观察）模式按 P 复制相机坐标，和普通模式一致。
      if (e.code === 'KeyP' && !e.repeat) {
        const p = spectator.position;
        const text = `${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`;
        const showCopyStatus = message => { copyStatus = `${message}  ${text}`; copyStatusUntil = performance.now() + 2000; };
        if (window.navigator?.clipboard) window.navigator.clipboard.writeText(text).then(
          () => showCopyStatus('坐标已复制'),
          () => showCopyStatus('复制失败')
        );
        else showCopyStatus('剪贴板不可用');
        e.preventDefault();
      }
      return;
    }
    if (e.code === 'Escape' && !e.repeat && started && !ended) {
      if (map.isOpen()) { map.close(); lockPointer(); }
      else if (pausedAt === null) pauseGame(); else resumeGame();
      e.preventDefault();
      return;
    }
    if (pausedAt !== null) return;
    if (map.isOpen()) {
      if (e.code === 'KeyM' && !e.repeat) { map.close(); lockPointer(); e.preventDefault(); }
      return;
    }
    if (!started || dialogue || ended || wakeSequence.active) return;
    if (e.code === 'KeyM' && !e.repeat) { map.toggle(); if (!map.isOpen()) lockPointer(); e.preventDefault(); }
    if (keys[e.code]) { input[keys[e.code]] = true; e.preventDefault(); }
    if (e.code === 'KeyC') {
      if (!e.repeat) input.crouch = !input.crouch;
      e.preventDefault();
    }
    if (e.code === 'Space' && !e.repeat) {
      if (office.deskSearching) office.stopDeskSearch();
      else if (backwallRoute.searching) backwallRoute.stopSearch();
      else input.jump = true;
      e.preventDefault();
    }
    if (e.code === 'KeyF') {
      if (player.stunT <= 0) {
        input.holdInteract = true;
        if (!e.repeat) input.interact = true;
      }
      e.preventDefault();
    }
    if (/^Digit[1-8]$/.test(e.code) && !e.repeat) { inventory.select(Number(e.code.slice(5)) - 1); e.preventDefault(); }
    if (e.code === 'KeyG' && !e.repeat && player.stunT <= 0) { dropHeldItem(); e.preventDefault(); }
    if (e.code === 'KeyQ' && !e.repeat && player.stunT <= 0 && !player.hiddenIn && !player.climbing && !office.escorting && target?.type === 'bin') {
      if (target.bin.kick(player)) sound.cue('gate');
      e.preventDefault();
    }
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
    if (spectator) {
      if (flightBindings.has(e.code)) { flightKeys.delete(e.code); e.preventDefault(); }
      return;
    }
    if (keys[e.code]) { input[keys[e.code]] = false; e.preventDefault(); }
    if (e.code === 'KeyF') { input.holdInteract = false; e.preventDefault(); }
  });
  window.addEventListener('blur', () => {
    flightKeys.clear();
    clearInput();
  });
  document.addEventListener('mousemove', e => {
    if (document.pointerLockElement === canvas) {
      input.mouseDX += e.movementX;
      input.mouseDY += e.movementY;
    }
  });

  let hallwayPhase = legacyDebug ? 'complete' : 'waiting';
  const rearThreshold = new THREE.Vector3(level.opening.rearDoor.x, level.opening.rearDoor.floorY, 1.27);
  const checkpointMarker = new THREE.Mesh(
    new THREE.TorusGeometry(0.49, 0.045, 8, 28),
    makeInkMaterial({ ink: INK.ORANGE, fill: true }),
  );
  checkpointMarker.rotation.x = -Math.PI / 2;
  checkpointMarker.position.copy(rearThreshold).y += 0.06;
  checkpointMarker.visible = false;
  const stairCheckpoint = new THREE.Vector3(27.75, 2, -3.42);
  const stairCheckpointMarker = checkpointMarker.clone();
  stairCheckpointMarker.position.copy(stairCheckpoint).y += 0.035;
  stairCheckpointMarker.visible = !visitedCheckpoints.has('east-stairs');
  R.scene.add(checkpointMarker, stairCheckpointMarker);
  const campusCheckpoints = [
    { id: 'zhangsan', position: new THREE.Vector3(61.62, 1.37, 50.78) },
    { id: 'shop', position: new THREE.Vector3(-55.63, 0.60, 52.89) },
  ];
  for (const spot of campusCheckpoints) {
    const marker = checkpointMarker.clone();
    const { x, y, z } = spot.position;
    marker.position.set(x, world.groundBelow(x, y + 0.1, z, 2) + 0.035, z);
    marker.visible = !visitedCheckpoints.has(spot.id);
    spot.marker = marker;
    R.scene.add(marker);
  }

  // 第三关只记录玩家亲自获得的情报；地图本身始终完整可见。
  let friendIntel = null;
  let zhangsanKnown = false;
  let zhangsanMet = false;
  let fallbackUsed = false;
  let rearWallKnown = false;
  let dogHoleKnown = false;
  let rearHelpReady = false;
  let rearHelpUsed = false;
  function learnZhangsanPosition() {
    if (zhangsanKnown) return;
    zhangsanKnown = true;
    updateIntelMarkers();
  }
  function markRearExits({ rearWall, dogHole }) {
    rearWallKnown ||= !!rearWall;
    dogHoleKnown ||= !!dogHole;
    updateIntelMarkers();
  }
  function updateIntelMarkers() {
    const markers = [];
    if (friendIntel === 'front') markers.push({
      id: 'office', x: (level.officeBounds.x1 + level.officeBounds.x2) / 2,
      z: (level.officeBounds.z1 + level.officeBounds.z2) / 2, label: '教师办公室', color: '#a01c28',
    });
    if (rearWallKnown) {
      markers.push({
        id: 'back-wall', x: campus.lowWallSpot.x, z: campus.lowWallSpot.z, label: '翻墙点', color: '#d89e25',
      }, {
        id: 'rear-gate', x: campus.rearGate.x, z: campus.rearGate.z, label: '后墙铁门', color: '#d89e25',
      });
    } else if (friendIntel === 'back') markers.push({
      id: 'back-wall-area', x: campus.lowWallSpot.x + 7, z: campus.lowWallSpot.z, label: '后墙一带', color: '#d89e25',
    });
    if (dogHoleKnown) markers.push({
      id: 'dog-hole', x: campus.holeSpot.x, z: campus.holeSpot.z, label: '狗洞', color: '#d89e25',
    });
    if (zhangsanKnown) {
      const position = peClassBehavior.getFriendPosition();
      markers.push({ id: 'zhangsan', x: position.x, z: position.z, label: '张三·体育场', color: '#a01c28' });
    }
    map.setMarkers(markers);
  }
  function learnFriendIntel(route) {
    if (friendIntel) return;
    friendIntel = route;
    zhangsanKnown = true;
    updateIntelMarkers();
    notify('兄弟提到的地点已经圈在地图上，按 M 查看。');
  }

  // 楼梯间兜底：玩家到了三楼又一直没从兄弟那问出情报，走近楼梯口时
  // 淡入一句「听说张三他们班在上体育课」，并把张三标到地图上。
  function maybeStairFallback() {
    if (fallbackUsed || zhangsanKnown || hallwayPhase !== 'complete') return;
    const p = player.body.pos;
    if (p.y < 7.5) return;   // 已经下楼了，这局不补这条情报
    const stairs = level.stairs || [];
    const spot = stairs.find(s => s.floor === 2 && Math.hypot(p.x - s.x, p.z - s.z) < 2.0);
    if (!spot) return;
    fallbackUsed = true;
    zhangsanKnown = true;
    updateIntelMarkers();
    fadeText('听说张三他们班在上体育课，也许他有办法。');
  }
  const friendToilet = createFriendToilet({
    world, level, speak, showDialogue, notify, onFade: fadeText, onIntel: learnFriendIntel,
    hasPaper: () => inventory.has('math-paper'),
    givePaper: () => inventory.remove('math-paper'),
  });
  const opening = createClassroomOpening({
    scene: R.scene, world, level, player, teacher: classroomTeacher, inventory, notify, speak,
    showDialogue, showPickup, onFade: fadeText, random: createWorldRandom(seed ^ 0x7363686f),
    onTurnWarning(text) {
      fadeText(text);
      document.getElementById('center-fade').classList.add('turn-warning');
    },
    onClearTurnWarning(text) {
      const fade = document.getElementById('center-fade');
      fade.classList.remove('turn-warning');
      if (fade.textContent !== text) return;
      fade.classList.remove('bump-anim');
      fade.textContent = '';
    },
    onDoorSound: () => sound.cue('gate'),
    onFriendDoor: () => directorBehavior.activateHallway(),
    onFail: caught,
    onEscape: () => {
      checkpointMarker.visible = true;
      notify('踩到走廊地面的橙色圆环存档');
    },
    onHallwayNote: position => directorBehavior.distractAt(position),
  });
  if (!legacyDebug) interactables.push(...opening.interactables, friendToilet.interactable);
  const inOpening = () => !legacyDebug && opening.active;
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
  const toClassmate = new THREE.Vector3();
  const highlight = new THREE.BoxHelper(undefined, 0xffd45a);
  highlight.visible = false;
  R.scene.add(highlight);
  let target = null;

  function updateTarget() {
    target = player.hiddenIn ? interactables.find(item => item.bin === player.hiddenIn) : null;
    if (!target && started) {
      R.camera.updateMatrixWorld(true);
      R.camera.getWorldDirection(direction);
      raycaster.set(R.camera.position, direction);
      const objects = interactables.filter(item => (inOpening() || item.type !== 'opening-classmate') && item.mesh.visible && item.canInteract?.() !== false);
      const heldTargets = inOpening() ? objects.filter(item => opening.acceptsHeldTarget(item)) : [];
      raycaster.far = heldTargets.length ? 10 : 2.5;
      for (const item of objects) item.mesh.updateWorldMatrix(true, true);
      const hits = raycaster.intersectObjects(objects.map(item => item.mesh), true);
      for (const hit of hits) {
        const item = objects.find(candidate => {
          for (let object = hit.object; object; object = object.parent) {
            if (!object.visible) return false;
            if (object === candidate.mesh) return true;
          }
          return false;
        });
        if (!item || (hit.distance > 2.5 && !heldTargets.includes(item))) continue;
        const blocked = world.raycast(raycaster.ray.origin, direction, Math.max(0, hit.distance - 0.05));
        if (!blocked || blocked.box === item.collider) target = item;
        break;
      }
      // A small aim assist keeps the far-away friend selectable even at low resolution.
      // It only runs for a selected note and still needs a clear line to the head.
      const friendTarget = heldTargets[0];
      if (!target && friendTarget) {
        toClassmate.copy(friendTarget.mesh.position).y += 1.16;
        if (toClassmate.distanceTo(R.camera.position) <= raycaster.far &&
            raycaster.ray.distanceSqToPoint(toClassmate) <= 0.19 ** 2 &&
            world.hasLineOfSight(R.camera.position, toClassmate)) {
          target = friendTarget;
        }
      }
    }
    if (!target && started) {
      target = interactables.find(item => item.isNearby?.(player)) || null;
      if (!target) target = office.getLockedDoorTarget();
    }
    highlight.visible = !!target && target.type !== 'climb';
    if (highlight.visible) { highlight.setFromObject(target.mesh); highlight.update(); }
    const heldHint = legacyDebug ? '' : opening.heldHint(target);
    interaction.textContent = heldHint || (target ? (target.type === 'person' ? target.label : `F  ${target.label}`) : '');
    if (player.hiddenIn) interaction.textContent += '\n按下w a s d来带着垃圾桶移动';
    const held = inventory.selectedItem();
    noteReminder.hidden = !inOpening() || held?.id !== 'opening-note' || !!ended;
    const itemHint = held && {
      'math-paper': '考得还不错的试卷，上面有笔记。',
      'opening-draft-paper': '按 F 写入东西',
      'opening-note': inOpening() ? '瞄准后门边的朋友，按 F 投递' : '瞄准空处，按 F 投掷以转移注意',
    }[held.id];
    const hintEl = document.getElementById('held-item');
    let hint = itemHint ? `${held.name} · ${itemHint}` : '';
    if (snackModels.has(held?.id)) {
      const consumeHint = target ? '' : `按 F ${held.id === 'cola' ? '喝掉' : '吃掉'} · `;
      hint = `${held.name} · ${consumeHint}按 G 投掷`;
    } else if (inventory.has('chair')) hint = '椅子 · 按 G 放下';
    if (hintEl && hintEl.textContent !== hint) hintEl.textContent = hint;
  }

  function updateCoordinates() {
    const p = player.body.pos;
    coordinates.textContent = performance.now() < copyStatusUntil ? copyStatus : `世界坐标  X ${p.x.toFixed(2)}  Y ${p.y.toFixed(2)}  Z ${p.z.toFixed(2)}`;
  }
  const wakeSequence = createWakeSequence({ document, camera: R.camera, player, onFinish: clearInput });
  const endingPreview = isEndingPath(location.pathname);
  const autoStart = qs.has('test') || qs.has('autostart');
  const showWakeUp = !spectator && !endingPreview && !autoStart && !resumeCheckpoint && !skipWake;
  const coverCamera = R.camera.clone();
  const coverCenterX = (campus.wall.x1 + campus.wall.x2) / 2;
  const coverCenterZ = (campus.wall.z1 + campus.wall.z2) / 2;
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let starting = false;
  let last;
  let coverStartTime;

  function renderCover(t) {
    const phase = reduceMotion?.matches ? 0 : (t - coverStartTime) * 0.12;
    coverCamera.position.set(coverCenterX - 52 + 36 * Math.sin(phase),
      123 + 7 * Math.sin(phase * 2), coverCenterZ + 86 + 10 * Math.sin(phase));
    coverCamera.lookAt(coverCenterX + 8, 0, coverCenterZ - 9);
    const aspect = Math.max(0.6, Math.min(1, R.camera.aspect / 1.4));
    const fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(26)) / aspect));
    if (coverCamera.fov !== fov) {
      coverCamera.fov = fov;
      coverCamera.updateProjectionMatrix();
    }
    R.render(reduceMotion?.matches ? coverStartTime : t, {}, coverCamera);
  }

  function startPlay(playWake = false) {
    if (ended) return;
    started = true;
    starting = false;
    last = performance.now();
    clearInput();
    start.classList.add('hide');
    if (playWake) {
      updateObjective();
      wakeSequence.start();
    }
    if (resumeCheckpoint?.backwallRecoveryHintPending && !backwallRecoveryHintSeen) {
      backwallRecoveryHintSeen = true;
      fadeText('找个办法吸引他的注意力吧先');
    }
  }

  function beginPlay() {
    if (started || starting || ended) return;
    sound.resume();
    sound.cue('bell');
    lockPointer();
    if (!showWakeUp) {
      startPlay();
      return;
    }
    startPlay(true);
  }
  startButton.addEventListener('click', () => {
    if (!spectator && !endingPreview && !started && !starting && !ended) startCountdown();
  }, { capture: true });
  startButton.addEventListener('click', beginPlay);
  canvas.addEventListener('mousedown', () => {
    if (started && !ended && !endingSequence && document.pointerLockElement !== canvas) lockPointer();
  });
  if (spectator) {
    spectator.position.copy(player.eye);
    spectator.rotation.set(0, player.yaw, 0, 'YXZ');
    document.getElementById('spectator-hud').classList.add('open');
    startPlay();
  } else if (waitingToResume) {
    document.getElementById('start-title').textContent = `已回到${checkpointName()}`;
    startButton.textContent = '点击继续';
    start.classList.add('resume');
  } else if (autoStart || resumeCheckpoint) {
    startPlay();
  }
  // 截图用：?test&raid=1 开局就进搜捕，方便拍"橙色光束指示"。
  // 注意 RAID_TIME 是 const，声明在下面（:1393 附近），这里直接调 startRaid()
  // 会抛 "Cannot access 'RAID_TIME' before initialization"。所以只置个标记，
  // 由第一次 tick 去触发。
  //
  // 【必须挂在 ?test 下面】第一版写成 `qs.get('raid') === '1'`，没限制在调试模式里，
  // 结果正常开局只要 URL 带 raid=1 就一进门全校搜捕（用户踩到了，以为是 bug）。
  let raidOnStart = !spectator && qs.has('test') && qs.get('raid') === '1';

  function updateHiding() {
    const p = player.body.pos;
    // 躲进垃圾桶：桶身是实心的，人完全在桶里，谁看都看不见。
    if (player.hiddenIn) {
      inBin = player.hiddenIn;
      inBed = null;
      if (!hidden) { hidingVisits++; notify('桶盖合上了。从这条缝往外看，别出声。'); }
      hidden = true;
      return;
    }
    inBin = null;
    // 蹲在花坛里：砖沿 0.62 米，蹲下只有 0.72 米 —— 只露出一点头顶，
    // 从花坛外面平视过去看不到人。站着不算（半个身子在沿口上面）。
    //
    // 【搜捕期间花坛不顶用】全校都盯着你，砖沿挡不住"他们知道你在这儿"。
    // 所以 raid > 0 时不给 hidden，人照样被抓 —— 只留 inBed 用于状态行文案。
    const bed = player.crouching ? bedAt(p) : null;
    if (bed && raid > 0) {
      inBed = bed;
      if (!bedRaidNoted) {
        bedRaidNoted = true;
        notify('搜捕的时候花坛挡不住 —— 他们知道你在这儿，快跑。');
      }
    } else if (bed) {
      inBed = bed;
      if (!hidden) { hidingVisits++; notify('蹲在花坛里，砖沿挡住了外面的视线。'); }
      hidden = true;
      return;
    } else {
      inBed = null;
    }
    const concealed = stallDoors.some(door => !door.isOpen && Math.abs(p.y + 0.14 - door.mesh.position.y) < 1.4 &&
      Math.abs(p.x - door.mesh.position.x) < 1.05 && p.z < door.mesh.position.z - 0.15 && p.z > -14);
    if (concealed && !hidden) {
      hidingVisits++;
      notify('隔间门挡住了视线。等外面安静了再走。');
    }
    hidden = concealed;
  }

  // 按 F 钻桶、出桶或扶正垃圾桶。
  function useBin(bin) {
    if (player.hiddenIn) {
      const wasIn = player.hiddenIn;
      if (!player.leaveBin()) {
        notify('旁边被挡住了，先挪一下垃圾桶。');
        return true;
      }
      wasIn.occupied = false;
      inBin = null;
      hidden = false;
      sound.cue('paper');
      notify(`从${wasIn.name}的垃圾桶里爬出来。`);
      return true;
    }
    if (bin.tipped) {
      const stoodUp = bin.standUp(player);
      if (stoodUp) sound.cue('gate');
      notify(stoodUp ? '垃圾桶扶正了。' : '立桶的位置被挡住了。');
      return true;
    }
    if (!player.enterBin(bin)) return false;
    bin.occupied = true;
    bin.marker.visible = false;
    inBin = bin;
    hidden = true;
    hidingVisits++;
    sound.cue('paper');
    notify(`躲进${bin.name}的垃圾桶。WASD 可以慢慢移动，按 F 爬出来。`);
    return true;
  }

  // 搜捕期间：所有还没用过的桶顶上浮一个橙色方块，并且高亮离玩家最近的那一个。
  // 光靠方块不够显眼（方块在建筑后面就被挡住了），所以再在最近那个桶上面
  // 立一根橙色光柱指路。
  //
  // 【为什么是"垂直光柱"而不是"从玩家拉一条线过去"】
  // 试过从玩家胸口连一条线到桶顶 —— 玩家朝目标看时，这条线正好在视线方向上，
  // 投影退化成一个小点，等于看不见（实测截图 BEAM3 完全找不到线）。
  // 垂直光柱则跟视线垂直，任何角度都看得到，而且"那边有一根柱子"本身就足够醒目。
  //
  // 【为什么不用 THREE.Line / LineBasicMaterial】这个项目的后处理只读 rt 的
  // .r(shade) / .g(inkId) / .ba(法线)，再用 inkColor(inkId) 重新上色 —— 材质自己的
  // rgb 会被整个丢掉。实测 LineBasicMaterial(0xffd45a) 的 g 通道 0.83 被解析成
  // inkId 1 = 红色，而且 WebGL 下线宽恒为 1px、还会被距离淡出到 28%。
  // 所以用实心 box + makeInkMaterial（走正常 ink 协议），depthTest 关掉 ——
  // 这根柱子要穿过墙才叫"透视指示"。
  const binBeamMat = makeInkMaterial({ ink: INK.ORANGE, fill: true });
  binBeamMat.depthTest = false;
  binBeamMat.depthWrite = false;
  const BEAM_W = 0.16;
  const BEAM_H = 4.2;
  const binBeam = new THREE.Mesh(new THREE.BoxGeometry(BEAM_W, BEAM_H, BEAM_W), binBeamMat);
  binBeam.frustumCulled = false;
  binBeam.renderOrder = 999;
  binBeam.visible = false;
  R.scene.add(binBeam);
  // 柱子顶端一个小箭头（一个竖起来的方块），让人一眼看出是"这里"而不是电线杆。
  const binTip = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.44, 0.44), binBeamMat);
  binTip.frustumCulled = false;
  binTip.renderOrder = 999;
  binTip.visible = false;
  R.scene.add(binTip);

  function updateBinMarkers(dt) {
    const p = player.body.pos;
    let nearest = null;
    let nearestD = Infinity;
    for (const bin of hideBins) {
      const usable = !bin.tipped && !bin.occupied && !player.hiddenIn;
      bin.marker.visible = usable && raid > 0;
      if (bin.marker.visible) {
        // 方块上下浮动一点，穿墙也更容易被注意到
        bin.marker.position.y = bin.y + 2.61 + Math.sin(performance.now() * 0.004) * 0.12;
        const d = Math.hypot(p.x - bin.x, p.z - bin.z);
        if (d < nearestD) { nearestD = d; nearest = bin; }
      }
    }
    if (!nearest) {
      binRaidHint = 0;
      binBeam.visible = false;
      binTip.visible = false;
      return;
    }
    // 最近那个再放大一圈（渲染器没有透明，用尺寸差做区分）
    for (const bin of hideBins) {
      if (!bin.marker.visible) continue;
      const isNear = bin === nearest;
      const s = isNear ? 0.62 : 0.30;
      bin.marker.scale.setScalar(s / 0.36);
    }
    // 橙色光柱：立在最近那个桶的正上方，从桶顶往上 4.2 米。
    // depthTest 已关，隔着墙也能看见 —— 这就是"透视指示"。
    binBeam.visible = true;
    binBeam.position.set(nearest.x, nearest.y + 1.15 + BEAM_H / 2, nearest.z);
    binTip.visible = true;
    binTip.position.set(nearest.x, nearest.y + 1.15 + BEAM_H + 0.24, nearest.z);
    binTip.rotation.y = performance.now() * 0.0016;
    // 文字提示每 2 秒刷一次，避免每帧覆盖右上角其它提示
    binRaidHint -= dt;
    if (binRaidHint <= 0) {
      binRaidHint = 2;
      notify(`最近的躲藏点：${nearest.name}的垃圾桶 · ${nearestD.toFixed(0)} 米`);
    }
  }

  function objectiveText() {
    if (inOpening()) {
      const { rearAuthorized } = opening.getState();
      return rearAuthorized ? '趁老师没注意，从教室后门溜出去' : '在课桌上找到草稿纸，折成字条传给后门处绿色衣服的朋友，请他打开后门';
    }
    const { stage, routeChoice } = peClassBehavior.getState();
    const hasBlankSlip = inventory.has('leave-slip-blank');
    const exit = stage === 'hole-answer' ? 'hole' : stage === 'wall-details' || stage === 'wall-answer' ? 'wall' : routeChoice;
    if (exit === 'wall') return '去后门尝试在找个能踮脚的东西然后想办法绕过后门老师爬墙出去';
    if (exit !== 'hole' && inventory.has('leave-slip')) return '可以从正门溜出去了';
    if (exit === 'hole' || (!exit && (routeState.wireOpened || inventory.has('pliers')))) {
      if (routeState.wireOpened) return '可以爬出去了';
      if (inventory.has('pliers')) return '去狗洞尝试剪开铁丝网';
      return '去器材室看看是否可以找一把钳子之类的';
    }
    if (routeChoice === 'office' && !hasBlankSlip && !office.sealed) return '回去办公室拿请假条';
    if (stage === 'offer' || stage === 'cola') {
      return inventory.has('cola') ? '回去给张三可乐' : '去小卖部弄瓶可乐吧';
    }
    if (!zhangsanMet && !duty.leftAreaWithIntel && duty.objective) return duty.objective;
    if (hasBlankSlip || office.sealed) return '打开地图去找张三帮忙吧';
    if (stage === 'routes') return '问问张三怎么离开校园';
    if (!zhangsanMet && duty.leftAreaWithIntel) return duty.objective;
    if (friendIntel === 'front') return '蹲下偷偷进入厕所对面的办公室，尽量不要引起老师的注意力';
    if (friendIntel === 'back' || zhangsanKnown) return '打开地图去找张三打听一点情况吧';

    const { x, y, z } = player.body.pos;
    const toilet = level.toiletBounds;
    if (Math.abs(y - level.opening.rearDoor.floorY) < 1.35 &&
        x > toilet.x1 && x < toilet.x2 && z > toilet.z1 && z < toilet.z2) {
      return '等兄弟过来向他打探点事情';
    }
    const { toiletSupervising, toiletSupervisionPursuit } = directorBehavior.getState();
    if (toiletSupervising || toiletSupervisionPursuit) return '教导主任在看着还是老实躲厕所一会吧';
    if (questions > 0) return '避开教导主任，往厕所或东侧楼梯走';
    return !legacyDebug && opening.getState().rearCrossed ? '成功出来了' : '短暂自由';
  }

  function updateObjective() {
    const text = objectiveText();
    if (objectiveEl.textContent !== text) objectiveEl.textContent = text;
  }

  let routeState = { label: '', warning: false, progress: 0 };
  // ================================================================
  //  总体可疑度（0~100）
  //  它只由"事件"往上加，不跟任何 NPC 的实时注意值挂钩。
  //  之前是 heat = max(heat, notice * 0.8) —— 老师注意值一涨到 100，
  //  可疑度瞬间顶到 80，等于"一下就满了"，那条进度条毫无意义。
  //  现在改成攒事件：被警告 / 被拎回座位 / 被主任盘问 / 被后墙老师发现 /
  // 翻器材室等事件会增加可疑度，平时可疑度随时间下降。
  //  攒满 100 → 全校搜捕：三个 NPC 一起进警戒，持续一段时间后回落。
  // ================================================================
  const HEAT_MAX = 100;
  // 还没离开过教室时的可疑值上限。差 1 点不满格，就不会触发全校搜捕。
  const HEAT_SOFT_CAP = 99;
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
    // 器材室每翻完一处的可疑度不在这里 —— 每处容器不一样（2~6），
    // 由 backwall-route.js 通过 onHeat 回调按 spots[i].heat 精确记账。
    // 搜索黄区里没松手撞响东西的代价也在那边算（RACKET_HEAT = 3，每处最多两次），
    // 这里不再重复记一笔。
  };
  let heat = 0;
  let raid = 0;
  // 玩家是否离开过教室。没出去过的时候可疑值封顶 99 —— 开学阶段人还坐在
  // 自己座位上，老师转两圈、碰两下桌子就能把可疑值顶到 100 直接全校搜捕，
  // 玩家连动都没动就被抓，没法玩。真走出教室（任何一次）之后这个保护取消。
  let everLeftClassroom = false;
  let lastDirectorMode = '';
  let lastBackwallWarning = false;
  let lastOfficeSeen = false;
  let lastOpenedSpots = 0;

  // 直接加一个数值（主任盘问那条路用）。addHeat(kind) 是查表版本。
  function addHeatAmount(amount) {
    if (!(amount > 0) || raid > 0) return;
    // 没出过班：可疑值封顶 99，永远差一点满格，也就永远不触发全校搜捕。
    // 注意上限是 99 而不是 HEAT_MAX，所以下面那个 >= HEAT_MAX 的判据也不会成立。
    const cap = everLeftClassroom ? HEAT_MAX : HEAT_SOFT_CAP;
    heat = Math.min(cap, heat + amount);
    if (heat >= HEAT_MAX) startRaid();
  }

  function addHeat(kind) {
    addHeatAmount(HEAT_EVENT[kind] || 0);
  }

  // 全校搜捕：所有 NPC 一起进入"主动猎杀"状态。
  // 和普通警戒（alarm）的区别是：
  //   1. 不看视线、不看楼层、不管玩家躲哪，一律朝玩家真实位置赶；
  //   2. 拿到明显的移动速度加成（RAID_SPEED = 7.4 > 玩家跑速 5.6）；
  //   3. 抓到即死，不弹各自的对话。
  // 台词统一在这里喊一句，NPC 那边传 silent，否则几个人抢同一个位置说话。
  function startRaid() {
    raid = RAID_TIME;
    heat = HEAT_MAX;
    // 搜捕一开始就把当前对话关掉：整段 step 的主体包在 `!dialogue` 里，
    // 不关的话玩家在操场被体育老师拦住问话时触发搜捕，NPC 会全体冻住
    // （实测 raidT 已经是 20，体育老师 mode 还是 asking、位置一动不动）。
    if (dialogue) { dialogue = null; dialogueEl.classList.remove('open'); }
    // 教室老师：raid() 比 alarm() 多"无视回座位/进教室"和"抓到判死"两件事。
    classroom.raid(true, RAID_TIME);
    // 主任这一路要传搜捕时长：平时"你一进教室他就放弃"，搜捕期间他会追进去。
    directorBehavior.alarm(true, RAID_TIME);
    backwallRoute.raid(true, RAID_TIME);
    peClassBehavior.onRaidStart();
    sound.cue('alert');
    notify('广播：所有老师注意，你们的教资要飞了。');
    notify('此刻你就是全场焦点，奋力跑吧');
  }

  function updateStatus(dt) {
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
    if (legacyDebug && directorMode === 'chasing' && lastDirectorMode !== 'chasing') addHeat('directorChase');
    if (routeState.warning && !lastBackwallWarning) addHeat('backwallAlert');
    if (office.seen && !lastOfficeSeen) addHeat('officeSeen');
    // 器材室每翻完一处的可疑度，现在由 backwall-route.js 通过 onHeat 直接记账
    // （每处 heat 不同：2~6）。这里原来还有一段 addHeat('searchSpot') 兜底，
    // 结果是每处双份（实测翻完一处涨 7 = 4 + 3）—— 已经删掉。
    const openedSpots = routeState.openedSpots || 0;
    lastOpenedSpots = openedSpots;
    lastDirectorMode = directorMode;
    lastBackwallWarning = !!routeState.warning;
    lastOfficeSeen = office.seen;
    // ---- 全校搜捕倒计时 ----
    if (raid > 0) {
      raid = Math.max(0, raid - dt);
      if (raid === 0) {
        heat = Math.min(heat, RAID_AFTER);
        bedRaidNoted = false;
        notify('广播：搜捕结束。各班继续上课。');
        // 搜捕结束后让所有 NPC 各自走回去 —— 他们的寻路在跨楼层场景下
        // 经常规划不出来（玩家躲食堂二楼，一楼主任上不了楼梯），
        // 与其看他们贴着墙根原地踏步，不如给 3 秒缓冲后直接拎回原位。
        raidHomeDelay = 3;
      }
    }
    // 搜捕结束 3 秒后把所有 NPC 传送回原位（见上面那段注释）。
    if (raidHomeDelay > 0) {
      raidHomeDelay -= dt;
      if (raidHomeDelay <= 0) {
        raidHomeDelay = 0;
        classroom.goHome();
        directorBehavior.goHome();
        backwallRoute.goHome();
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
    if (hidden) status = inBin ? `躲在${inBin.name}的垃圾桶里 · 别出声`
      : inBed ? '蹲在花坛里 · 砖沿挡着，别站起来'
      : '隔间安全 · 等脚步远去';
    // 器材室翻找会留下痕迹 —— 但那个数字只由右上角"全局可疑度"那一栏负责显示，
    // 这里只留纯状态文案。以前这里也拼了「可疑度 N%」，屏幕上就出现两个数字。
    if (routeState.searched) {
      status = '在器材室翻过东西 · 别停留太久';
      levelOfRisk = Math.max(levelOfRisk, 0.15);
    }
    if (office.attention > 0) { status = '办公室老师起疑 · 蹲下或应答'; levelOfRisk = office.attention / 1.75; }
    if (routeState.warning) { status = '后墙老师发现了你 · 快跑'; levelOfRisk = 0.65; }
    if (['alerting', 'warning'].includes(classroomMode) || ['alerting'].includes(directorMode)) { status = '有人起疑 · 现在还能补救'; levelOfRisk = 0.55; }
    if (['chasing', 'searching'].includes(classroomMode) || ['chasing', 'searching'].includes(directorMode)) { status = '被盯上了！找遮挡或回教室'; levelOfRisk = 0.9; }
    // 老师正在攒注意值（还没满）：给个明确提示，玩家能看见自己快被发现了。
    if (cs.notice >= 60 && !['chasing', 'searching'].includes(classroomMode)) { status = '老师注意到你了 · 蹲下或回座位'; levelOfRisk = Math.max(levelOfRisk, 0.4); }
    // 全校搜捕优先级最高：这时候别再说"暂时没被发现"了。
    // 但如果玩家已经躲好了（隔间 / 垃圾桶），要让他看见"躲是有效的" ——
    // 原来这条无条件盖掉 hidden 文案，躲进桶里屏幕上还写"全校搜捕中"，玩家以为白躲了。
    if (raid > 0) {
      // 花坛在搜捕期间不算躲藏（砖沿挡不住"他们知道你在这儿"），单独给一句，
      // 否则玩家蹲在花坛里看到"全校搜捕中"会以为蹲了没用但不知道该怎么办。
      status = hidden
        ? `${inBin ? `躲在${inBin.name}的垃圾桶里` : inBed ? '蹲在花坛里' : '隔间安全'} · 搜捕中，别出声（${Math.ceil(raid)} 秒）`
        : inBed
          ? `花坛挡不住搜捕 · 快跑（${Math.ceil(raid)} 秒）`
          : `全校搜捕中 · 还剩 ${Math.ceil(raid)} 秒`;
      levelOfRisk = hidden ? 0.3 : 1;
    }
    suspicion = Math.max(levelOfRisk, heat / 100);
    suspicionEl.textContent = status;
  }

  function captureCheckpoint(checkpointId, position = player.body.pos) {
    visitedCheckpoints.add(checkpointId);
    for (const spot of campusCheckpoints) if (spot.id === checkpointId) spot.marker.visible = false;
    checkpoint = {
      version: 1, checkpointId, seed, elapsedPlay, classDeadline, opening: opening.getState(), inventory: inventory.getState(),
      duty: duty.snapshot(),
      visitedCheckpoints: [...visitedCheckpoints],
      backwall: backwallRoute.getCheckpointState(),
      hallway: true, hallwayPhase, friendToilet: friendToilet.getState(), hallwayGate: level.hallwayGate?.getState(),
      intel: { friendIntel, zhangsanKnown, zhangsanMet, fallbackUsed, rearWallKnown, dogHoleKnown },
      levelFour: { zhangsan: peClassBehavior.serialize(), ...office.getCheckpointState(), rearHelpReady, rearHelpUsed },
      directorPursuitShown,
      player: { position: position.toArray(), velocity: checkpointId === 'classroom-rear' ? player.body.vel.toArray() : [0, 0, 0],
        yaw: player.yaw, pitch: player.pitch, startYaw: player.startYaw, crouching: player.crouching, height: player.body.height,
        eyeH: player.eyeH, onGround: player.body.onGround, bobT: player.bobT, jumpBuf: player.jumpBuf,
        jumpNoiseT: player.jumpNoiseT, wasAirborne: player.wasAirborne },
    };
    sound.cue('bell');
    notify('已存档');
  }

  if (resumeCheckpoint) {
    opening.restore(resumeCheckpoint.opening);
    if (resumeCheckpoint.hallway) {
      hallwayPhase = resumeCheckpoint.hallwayPhase ?? 'active';
      if (resumeCheckpoint.friendToilet) friendToilet.restore(resumeCheckpoint.friendToilet);
      if (resumeCheckpoint.hallwayGate) level.hallwayGate?.setState(resumeCheckpoint.hallwayGate);
      if (resumeCheckpoint.intel) {
        ({ friendIntel, zhangsanKnown, zhangsanMet, fallbackUsed, rearWallKnown = false, dogHoleKnown = false } = resumeCheckpoint.intel);
        updateIntelMarkers();
      }
      directorBehavior.activateHallway();
    } else if (!legacyDebug) {
      checkpointMarker.visible = true;
      if (resumeCheckpoint.opening?.rearAuthorized) directorBehavior.activateHallway();
    }
    inventory.restore(resumeCheckpoint.inventory);
    duty.restore(resumeCheckpoint.duty);
    backwallRoute.restoreCheckpoint(resumeCheckpoint.backwall);
    directorPursuitShown = resumeCheckpoint.directorPursuitShown ?? false;
    if (resumeCheckpoint.levelFour) {
      office.restoreCheckpoint(resumeCheckpoint.levelFour);
      ({ rearHelpReady, rearHelpUsed = false } = resumeCheckpoint.levelFour);
      peClassBehavior.restore(resumeCheckpoint.levelFour.zhangsan);
    }
    const saved = resumeCheckpoint.player;
    player.teleport(new THREE.Vector3().fromArray(saved.position), saved.yaw);
    player.body.vel.fromArray(saved.velocity);
    player.body.height = saved.height;
    player.body.onGround = saved.onGround;
    const { pitch, startYaw, crouching, eyeH, bobT, jumpBuf, jumpNoiseT, wasAirborne } = saved;
    Object.assign(player, { pitch, startYaw, crouching, eyeH, bobT, jumpBuf, jumpNoiseT, wasAirborne });
    input.crouch = crouching;
    R.camera.position.copy(player.eye);
    R.camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    elapsedPlay = resumeCheckpoint.elapsedPlay;
    notify(`已回到${checkpointName()} · 点击继续`);
  }

  function updateOpeningActors(dt, before, teacherControlled = true) {
    opening.update(dt, before, { teacherControlled });
    friendToilet.update(dt, opening.friendReleased);
  }

  function updateHallway() {
    const p = player.body.pos;
    if (checkpointMarker.visible && Math.abs(p.y - rearThreshold.y) < 0.7 &&
        Math.hypot(p.x - rearThreshold.x, p.z - rearThreshold.z) <= 0.6) {
      if (hallwayPhase === 'waiting') hallwayPhase = 'active';
      checkpointMarker.visible = false;
      if (!checkpoint || checkpoint.checkpointId === 'classroom-rear') captureCheckpoint('classroom-rear');
      return;
    }
    if (hallwayPhase === 'complete') return;
    const pastPatrol = p.x >= 22 && p.z >= 0;
    const insideToilet = p.x > level.toiletBounds.x1 && p.x < level.toiletBounds.x2 &&
      p.z < level.toiletBounds.z2 && p.z > level.toiletBounds.z1;
    if (p.y < 7.5 || pastPatrol || insideToilet) {
      hallwayPhase = 'complete';

    }
  }

  const previousPosition = new THREE.Vector3();
  const flightDirection = new THREE.Vector3();
  const flightRight = new THREE.Vector3();
  const flightMovement = new THREE.Vector3();

  function updateSpectator(dt) {
    spectator.rotation.y -= input.mouseDX * 0.0023;
    spectator.rotation.x = THREE.MathUtils.clamp(spectator.rotation.x - input.mouseDY * 0.0023, -1.55, 1.55);
    input.mouseDX = input.mouseDY = 0;

    const forward = Number(flightKeys.has('KeyW')) - Number(flightKeys.has('KeyS'));
    const strafe = Number(flightKeys.has('KeyD')) - Number(flightKeys.has('KeyA'));
    const descending = flightKeys.has('ControlLeft') || flightKeys.has('ControlRight') || flightKeys.has('KeyC');
    const vertical = Number(flightKeys.has('Space')) - Number(descending);
    const fast = flightKeys.has('ShiftLeft') || flightKeys.has('ShiftRight');
    spectator.getWorldDirection(flightDirection);
    flightRight.set(Math.cos(spectator.rotation.y), 0, -Math.sin(spectator.rotation.y));
    flightMovement.copy(flightDirection).multiplyScalar(forward).addScaledVector(flightRight, strafe);
    flightMovement.y += vertical;
    spectator.position.addScaledVector(flightMovement.normalize(), dt * (fast ? 28 : 9));

    const { x, y, z } = spectator.position;
    coordinates.textContent = performance.now() < copyStatusUntil ? copyStatus : `相机坐标  X ${x.toFixed(2)}  Y ${y.toFixed(2)}  Z ${z.toFixed(2)}`;
  }

  function updateFootsteps(dt, audible) {
    const { x, z } = player.body.vel;
    sound.update(dt, audible ? Math.hypot(x, z) : 0, input.run);
  }

  function updateClassroomFrame(dt, elapsed) {
    elapsedPlay += elapsed;
    previousPosition.copy(player.body.pos);
    opening.preparePlayerMovement(previousPosition);
    if (!opening.playerLocked) player.update(dt, input);
    updateFootsteps(dt, player.body.onGround && !player.sitting);
    updateOpeningActors(dt, previousPosition);
    if (!pendingRecovery) directorBehavior.update(dt);
  }

  function updateHallwayEntryFrame(dt, elapsed) {
    elapsedPlay += elapsed;
    previousPosition.copy(player.body.pos);
    opening.preparePlayerMovement(previousPosition);
    player.update(dt, input);
    updateOpeningActors(dt, previousPosition);
    updateFootsteps(dt, player.body.onGround);
    updateHallway();
    if (!pendingRecovery) directorBehavior.update(dt);
  }

  function updateFreePlayFrame(dt, elapsed) {
    elapsedPlay += elapsed;
    previousPosition.copy(player.body.pos);
    // 身上扛着废椅子 → 移速降低（player.js 的 CARRY_SLOW）。
    // 必须在 player.update 之前同步，否则这一帧的降速会晚一帧生效。
    player.carrying = inventory.has('chair');
    if (office.escorting) office.updateOfficeEscort(dt);
    else player.update(dt, input);
    if (!legacyDebug) updateOpeningActors(dt, previousPosition, raid <= 0);
    updateFootsteps(dt, player.body.onGround && !player.sitting && !player.climbing);
    inventory.update(dt);
    sports.update(dt);
    updateHiding();
    updateBinMarkers(dt);
    if (!office.escorting) duty.update(dt);
    if (duty.leftAreaWithIntel) learnZhangsanPosition();
    const feet = player.body.pos;
    if (!office.escorting && player.body.onGround && !player.hiddenIn && !pendingRecovery) {
      const spot = campusCheckpoints.find(({ marker }) => marker.visible &&
        Math.abs(feet.y - marker.position.y) < 0.35 && Math.hypot(feet.x - marker.position.x, feet.z - marker.position.z) <= 0.65);
      if (spot) captureCheckpoint(spot.id);
    }
    if (stairCheckpointMarker.visible && !office.escorting && player.body.onGround &&
        Math.abs(feet.y - stairCheckpoint.y) < 0.3 && Math.abs(feet.x - stairCheckpoint.x) <= 1.3 &&
        feet.z >= -4.85 && feet.z <= -2.55) {
      stairCheckpointMarker.visible = false;
      captureCheckpoint('east-stairs', stairCheckpoint);
    }
    const p = player.body.pos, room = level.classroom;
    const inRoom = p.x > room.x1 && p.x < room.x2 && p.z > room.z1 && p.z < room.z2 && Math.abs(p.y - room.floor * level.fh) < 2;
    // 离开教室后，可疑度可以涨到全校搜捕阈值。
    if (!inRoom) everLeftClassroom = true;
    const wall = campus.lowWallSpot;
    if (rearHelpReady && raid <= 0 && Math.abs(p.y - wall.y) < 1.4 &&
        [wall, campus.rearGate].some(exit => Math.hypot(p.x - exit.x, p.z - exit.z) < 8) &&
        backwallRoute.openObservationWindow()) {
      rearHelpReady = false;
      rearHelpUsed = true;
      fadeText('后墙老师转开了，趁现在过去。');
    }
    routeState = backwallRoute.update(dt, input.holdInteract && !office.escorting && player.stunT <= 0);
    if (endingSequence) return false;
    if (!pendingRecovery && !office.escorting) office.updateOffice(dt, elapsedPlay);
    office.updateDeskSearch(dt);
    const raiding = raid > 0;
    if (!pendingRecovery && (raiding || (legacyDebug && !dialogue))) classroom.update(dt);
    if (!pendingRecovery && (raiding || !dialogue) && !office.escorting) directorBehavior.update(dt);
    if (!pendingRecovery && !office.escorting) peClassBehavior.update(dt);
    if (!pendingRecovery && !dialogue) updateGuard(dt);
    if (endingSequence) return false;
    updateSearchHud(routeState, office.deskSearching, office.deskProgress, office.deskWindow);
    if (!pendingRecovery && !dialogue && !ended) updateHallway();
    maybeStairFallback();
    updateStatus(dt);
    return true;
  }

  function step(dt, t, elapsed = dt) {
    if (pausedAt !== null) return;
    if (!spectator && !endingPreview) {
      if (started && classDeadline === null) startCountdown();
      if (classDeadline !== null && !endingSequence && updateCountdown()) return;
    }
    if (endingSequence) {
      endingSequence.update(elapsed, t);
      return;
    }
    if (spectator) {
      updateSpectator(dt);
      dutyArea.update(dt);
      R.render(t, {}, spectator);
      return;
    }
    if (!started) {
      renderCover(t);
      return;
    }
    if (wakeSequence.active) {
      wakeSequence.update(dt);
      R.render(t);
      input.mouseDX = input.mouseDY = 0;
      return;
    }
    // 在更新各 NPC 前重置本帧寻路配额。
    beginNavigationFrame();
    if (map.isOpen()) {
      map.update();
      R.render(t, { hurt: 0, flash: 0, lowHp: 0 });
      input.mouseDX = 0;
      input.mouseDY = 0;
      return;
    }
    if (!ended && !pendingRecovery) updateSnackThrows(dt);
    const openingFrame = inOpening();
    if (started && !dialogue && !ended && openingFrame) updateClassroomFrame(dt, elapsed);
    const atHallwayEntry = !openingFrame && hallwayPhase === 'waiting';
    if (started && !dialogue && !ended && atHallwayEntry) updateHallwayEntryFrame(dt, elapsed);
    if (started && !dialogue && !ended && !openingFrame && !atHallwayEntry) {
      if (!updateFreePlayFrame(dt, elapsed)) return;
    }
    updateTarget();
    if (started && !dialogue && !ended && !pendingRecovery && !office.escorting && !player.climbing && player.stunT <= 0 && input.interact) {
      if (openingFrame) {
        if (opening.active && !opening.interact(target) && target?.type === 'seat') target.interact(player);
      } else if (target === level.hallwayGate && target) {
        target.interact(player, fadeText);
      } else if (!legacyDebug && (opening.prioritizesHeldInteraction(target) || target === level.opening.book || target === level.opening.desk)) {
        opening.interact(target);
      } else if (target?.type === 'bin') {
        useBin(target.bin);
      } else if (target?.type === 'deskSearch') {
        office.startDeskSearch(target);
      } else if (target?.interact) {
        const changed = target.interact(player, fadeText);
        if (changed && target.type === 'item') sound.cue('paper');
        if (!changed && snackModels.has(target.id)) notify('背包满了。');
      } else if (!target && snackModels.has(inventory.selectedItem()?.id)) {
        const { id, name } = inventory.selectedItem();
        inventory.replaceSelected(null);
        sound.cue('paper');
        notify(`${id === 'cola' ? '喝掉了' : '吃掉了'}${name}。`);
      } else sports.action();
      updateTarget();
    }
    input.interact = false;
    if (pendingRecovery && !ended) die(pendingRecovery);
    if (!ended) updateObjective();
    duty.updatePresentation(ended || dialogue ? 0 : dt);
    updateCoordinates();
    R.render(t, { hurt: 0, flash: 0, lowHp: 0 });
    input.mouseDX = 0;
    input.mouseDY = 0;
  }
  updateCoordinates();
  if (endingPreview) playEnding('成功逃离 · 预览');
  last = performance.now();
  coverStartTime = last / 1000;
  function tick() {
    requestAnimationFrame(tick);
    // ?test&raid=1：第一次 tick 才触发搜捕（RAID_TIME 那时已初始化）。
    if (raidOnStart) {
      raidOnStart = false;
      startRaid();
    }
    const now = performance.now();
    const elapsed = (now - last) / 1000;
    last = now;
    step(Math.min(0.05, elapsed), now / 1000, elapsed);
  }

  return {
    start: beginPlay, step, input, choose: chooseDialogue, select: inventory.select,
    getState: () => ({
      started, suspicion, ended, heat, raid, inventory: inventory.getState(), classroom: classroom.getState(), director: directorBehavior.getState(),
      opening: opening.getState(),
      hallway: { phase: hallwayPhase, checkpoint: rearThreshold.toArray(), friend: friendToilet.getState(), gate: level.hallwayGate?.getState() },
      intel: { friendIntel, zhangsanKnown, zhangsanMet, fallbackUsed, rearWallKnown, dogHoleKnown },
      sports: sports.getState(),
      canteenLady: { mode: 'idle', position: canteenLady.position.toArray() },
      office: office.getState(),
      route: { ...routeState, checkpoint: checkpoint ? checkpointName() : '未存档', recoveries, questions, hidingVisits, gateOpen, gateChecking: gateCheck > 0, hidden, objective: objectiveEl.textContent },
      dialogue: dialogue ? { speaker: dialogue.speaker, text: dialogue.text, options: dialogue.options.map(o => o.text),
        disabledOptions: dialogue.options.flatMap((option, index) => option.disabled ? [index] : []) } : null,
      player: { position: player.body.pos.toArray(), velocity: player.body.vel.toArray(), yaw: player.yaw,
        pitch: player.pitch, crouching: player.crouching, sitting: player.sitting, pinned: !!player.pinned, stunned: player.stunT > 0,
        // noiseRadius 是 NPC 听觉的唯一输入（见 src/core/player.js）。暴露出来才能验证
        // "跳跃比跑步更响"这类改动 —— 不然只能隔着整个校园猜老师为什么回头。
        noiseRadius: player.noiseRadius, jumpNoiseT: player.jumpNoiseT },
      peClass: peClassBehavior.getState(),
      target: target ? { id: target.id, type: target.type, label: target.label } : null,
      models: { students: level.students.length, teachers: teachers.length, desks: level.desks.length },
    }),
    run: () => requestAnimationFrame(tick),
    ...(qs.has('test') ? { teleport: (x, y, z, yaw = 0, pitch = 0) => {
      player.teleport(new THREE.Vector3(x, y, z), yaw);
      player.pitch = pitch;
      clearInput();
      input.crouch = false;
    },
    // 测试钩子：直接触发全校搜捕。搜捕只能由 heat 涨满触发，
    // 而 heat 又只能靠事件累积，跑一个探针要几十秒。
    // 这里只给 ?test 用，正式游玩时不存在这个入口。
    raid: () => startRaid(),
    addHeat: (amount) => addHeatAmount(amount),
    // 测试钩子：直接塞一件道具进背包。请假条现在要"翻抽屉 → 买辣条 → 混队报数 → 代签"
    // 四步才能拿到，跑一个探针要把这套流程走完太慢。
    give: (id, name) => inventory.add(id, name),
    // 截图专用：URL 带 ?test&raid=1 时开局就进搜捕，方便拍"橙色光束指示"。
    // 只在 ?test 下存在，正式游玩没有这个入口。
    // 探针专用：碰撞体世界。合并几何反查不到"哪块盒子在挡人"时（用户报
    // "这里有个莫名其妙的立方体"），只能靠碰撞体 AABB 精确定位。
    world,
    getCheckpoint: () => structuredClone(checkpoint),
    } : {}),
  };
}
