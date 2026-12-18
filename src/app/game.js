import * as THREE from '../../vendor/three/three.module.js';
import { InkRenderer, INK, makeInkMaterial } from '../presentation/render.js';
import { createCampusToyView } from '../presentation/campus-toy.js';
import { QUALITY_MODES } from '../presentation/render-quality.js';
import { World } from '../core/physics.js';
import { buildSchool } from '../world/school.js';
import { buildCampus } from '../world/campus.js';
import { buildDutyArea } from '../world/duty-area.js';
import { createDuty } from '../behavior/duty.js';
import { Player } from '../core/player.js';
import { buildTeacher, buildOfficeTeacher, buildDirector, buildGateGuard, buildCanteenLady, buildPeClass } from '../actors/npc.js';
import { createInventory, INVENTORY_KEYS } from '../core/inventory.js';
import { createClassroomBehavior } from '../behavior/classroom-behavior.js';
import { createClassroomOpening } from '../behavior/classroom-opening.js';
import { createFriendToilet } from '../behavior/friend-toilet.js';
import { createDreamState, createWorldRandom, reloadClassroomCheckpoint } from '../core/checkpoint.js';
import { createDirectorBehavior } from '../behavior/director-behavior.js';
import { createOfficeBehavior } from '../behavior/office-behavior.js';
import { beginNavigationFrame } from '../actors/npc-navigation.js';
import { createSports } from '../behavior/sports.js';
import { createPeClass } from '../behavior/pe-class.js';
import { createBackwallRoute } from '../behavior/backwall-route.js';
import { createCampusEncounters } from '../behavior/campus-encounters.js';
import { createSound } from '../presentation/sound.js';
import { createMap } from '../ui/map.js';
import { createFinalExam } from '../sequences/final-exam.js';
import { createOutsideTransition } from '../sequences/outside-transition.js';
import { createEndingSequence } from '../sequences/ending-sequence.js';
import { createWakeSequence } from '../sequences/wake-sequence.js';
import { createDormSequence } from '../sequences/dorm-sequence.js';
import { appendOptionHint, createGameHud, flashText } from '../ui/game-hud.js';

export const isSpectatorPath = path => path === '/admin' || path === '/admin/';
export const isBossPath = path => path === '/boss' || path === '/boss/';
export const isEndingPath = path => path === '/end' || path === '/end/';

export function createGame({ document, window, location, performance, requestAnimationFrame, renderer, setTimeout: setTimeoutFn, clearTimeout: clearTimeoutFn,
  resumeCheckpoint = null, resumeNeedsClick = false, onRestoreCheckpoint = null, skipWake = false,
  seed = Math.floor(Math.random() * 4294967296) } = {}) {
  seed = resumeCheckpoint?.seed ?? seed;
  const worldRandom = createWorldRandom(seed);
  const qs = new URLSearchParams(location.search);
  const legacyDebug = qs.has('test') && qs.has('x');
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
  const campusToy = createCampusToyView(R.scene, R.camera);
  let toyAimHeld = false;
  R.camera.fov = 74;
  R.camera.updateProjectionMatrix();
  const spectator = isSpectatorPath(location.pathname) ? R.camera.clone() : null;
  let strangerPreviewScene = null;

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
  const canteenLady = buildCanteenLady(R.scene, { position: new THREE.Vector3(-48.16, 0, 7.24), rotationY: Math.PI, appearance: 'stranger' });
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
        '玩具枪': '友人送你的一份礼物。',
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
  let ended = null;
  let endingSequence = null;
  let exam = null;
  let outsideTransition = null;
  let revivePromptOpen = false;
  const directExam = isBossPath(location.pathname);
  const examPreview = (directExam || qs.has('boss')) && !spectator && !isEndingPath(location.pathname);
  const examPreviewMode = directExam ? qs.get('phase') : qs.get('boss');
  let dialogue = null;
  const dialogueEl = document.getElementById('dialogue');
  const dialogueWho = document.getElementById('dialogue-who');
  const dialogueText = document.getElementById('dialogue-text');
  const dialogueOptions = document.getElementById('dialogue-options');
  const endingEl = document.getElementById('ending');
  const bumpEl = document.getElementById('bump-text');
  const suspicionNotice = document.getElementById('suspicion-notice');
  const noteReminder = document.getElementById('note-reminder');
  const objectiveEl = document.getElementById('objective');
  const dream = createDreamState(window);
  const dreadWrap = document.getElementById('dread-wrap');
  const dreadValue = document.getElementById('dread-value');
  const dreadFill = document.getElementById('dread-fill');
  const fpsEl = document.getElementById('fps');
  fpsEl.hidden = false;
  let fpsFrames = 0;
  let fpsElapsed = 0;
  let resetDreamOnRestart = false;
  function updateDread() {
    dreadWrap.hidden = dream.broken;
    dreadValue.textContent = `${dream.value}%`;
    dreadFill.style.width = `${dream.value}%`;
  }
  updateDread();
  let elapsedPlay = 0;
  const classDuration = 18 * 60 * 1000;
  const countdownEl = document.getElementById('class-countdown');
  let classDeadline = resumeCheckpoint?.classDeadline ?? null;
  let countdownRemaining = classDeadline === null ? classDuration : Math.max(0, classDeadline - Date.now());
  let countdownLast = performance.now();
  const recoveries = resumeCheckpoint?.recoveries ?? 0;
  let backwallRecoveryHintSeen = !!resumeCheckpoint?.backwallRecoveryHintSeen;
  let questions = resumeCheckpoint?.questions ?? 0;
  let hidingVisits = resumeCheckpoint?.hidingVisits ?? 0;
  let checkpoint = resumeCheckpoint;
  const checkpointNames = { 'classroom-rear': '教室后门', 'east-stairs': '东楼梯平台', zhangsan: '张三旁', shop: '小卖部门口' };
  const checkpointName = () => checkpointNames[checkpoint?.checkpointId] ?? '教室后门';
  const visitedCheckpoints = new Set(resumeCheckpoint?.visitedCheckpoints ?? (checkpoint ? [checkpoint.checkpointId] : []));
  let hidden = false;

  let inBin = null;         // 当前躲着的桶（= player.hiddenIn，单独存一份方便判断）

  // 一楼两个花坛。蹲在里面算躲藏 —— 砖沿 0.62 米高，蹲下只有 0.72 米，
  // 人整个缩在沿口下面，老师站在外面平视看不到。
  // 花坛北面留了 1.5 米豁口（src/world/campus.js），老师也能走进来，
  // 所以"躲花坛"不是绝对安全：他走进来贴到跟前还是抓得到。
  const flowerBeds = campus.beds || [];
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

  function dropHeldItem() {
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

  let examMouseFire = false, examKeyFire = false;

  function clearInput() {
    toyAimHeld = false;
    campusToy.hide();
    examMouseFire = examKeyFire = input.aim = false;
    for (const key of Object.values(keys)) input[key] = false;
    input.fire = input.jump = input.interact = input.holdInteract = false;
    input.mouseDX = input.mouseDY = 0;
  }
  function lockPointer() {
    if (revivePromptOpen || pausedAt !== null) return;
    try {
      const request = canvas.requestPointerLock?.();
      request?.catch?.(() => {});
    } catch {}
  }

  function onRevivePrompt(open) {
    if (!open && (!revivePromptOpen || pausedAt !== null || !exam || ended)) return false;
    revivePromptOpen = open;
    clearInput();
    if (open) {
      // Exit is asynchronous: an immediate keyboard revive can beat pointerlockchange.
      hadPointerLock = false;
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    } else {
      // Preserve the click/keypress user gesture required by the browser.
      lockPointer();
    }
    return true;
  }

  function pauseGame() {
    if (pausedAt !== null || !started || spectator || ended || pendingRecovery) return;
    if (!exam && !outsideTransition && updateCountdown()) return;
    pausedAt = performance.now();
    clearInput();
    document.getElementById('pause-status').textContent = exam ? '终考 · 张三' : outsideTransition ? '门外有人' : dormSequence?.active || wakeSequence.active
      ? '序章暂停'
      : [countdownEl.textContent,
          `最近存档：${checkpoint ? checkpointName() : '未激活'}`].join('\n');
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
  const pauseQuality = document.getElementById('pause-quality');
  const qualityNames = { auto: '自动', fast: '流畅', high: '高清' };
  const qualityKey = 'campus-render-quality-v1';
  let storedQuality;
  try { storedQuality = window.localStorage?.getItem(qualityKey); } catch {}
  const forcedQuality = qs.get('quality');
  let qualityMode = QUALITY_MODES.includes(forcedQuality) ? forcedQuality
    : QUALITY_MODES.includes(storedQuality) ? storedQuality : 'auto';
  function syncQuality() {
    R.setQuality?.(qualityMode);
    pauseQuality.textContent = '画质：' + qualityNames[qualityMode];
  }
  syncQuality();
  R.showPerformance = qs.has('perf');
  pauseQuality.addEventListener('click', () => {
    qualityMode = QUALITY_MODES[(QUALITY_MODES.indexOf(qualityMode) + 1) % QUALITY_MODES.length];
    try { window.localStorage?.setItem(qualityKey, qualityMode); } catch {}
    syncQuality();
  });
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (revivePromptOpen || pausedAt !== null) {
      // A lock requested on a previous frame may have just arrived under the menu.
      hadPointerLock = false;
      if (locked) document.exitPointerLock();
      return;
    }
    if (!locked && exam) clearInput();
    if (hadPointerLock && !locked && !dialogue && !map.isOpen()) pauseGame();
    hadPointerLock = locked;
  });

  function closeDialogue() {
    dialogue = null;
    dialogueEl.classList.remove('open');
  }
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
  function failDream() {
    const value = dream.fail();
    updateDread();
    if (value < 100) return false;
    resetDreamOnRestart = true;
    ended = '沉沦在噩梦中了';
    clearInput();
    map.close();
    start.classList.add('hide');
    endingEl.classList.remove('open');
    document.getElementById('dread-blackout').classList.add('active');
    // 先让黑场完整收拢，再让文字从黑屏里淡入。
    later(() => {
      endingEl.classList.add('dream-ending');
      showEnding('沉沦在噩梦中了', [{ text: '开启新的梦境', primary: true, onSelect: restartPlay }]);
    }, 1500);
    return true;
  }
  function updateCountdown() {
    if (classDeadline === null) return false;
    if (ended === '沉沦在噩梦中了') return true;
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
      if (!failDream()) showEnding('下课了', [{ text: '从头开始', primary: true, onSelect: restartPlay }]);
    }
    return true;
  }
  function playEnding(reason, summary = null) {
    if (ended) return;
    ended = reason;
    clearInput();
    dialogue = null;
    dialogueEl.classList.remove('open');
    map.close();
    start.classList.add('hide');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    const record = document.getElementById('victory-summary');
    record.hidden = !summary || summary.route === '试演';
    if (!record.hidden) {
      const { route, time, recoveries, questions, hidingVisits, memory } = summary;
      document.getElementById('victory-path').textContent = route + '　/　离校用时 ' + time;
      document.getElementById('victory-stats').textContent =
        '回档 ' + recoveries + ' 次　·　盘问 ' + questions + ' 次　·　藏身 ' + hidingVisits + ' 次';
      document.getElementById('victory-memory').textContent = memory;
    }
    endingSequence = createEndingSequence({ document, canvas, renderer: R, campus, summary });
    endingSequence.start();
  }
  function restartPlay() {
    if (resetDreamOnRestart) dream.reset();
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
    if (failDream()) return;
    const options = [];
    if (checkpoint) {
      options.push({
        text: `回到${checkpointName()}`,
        hint: '回到最近的圆环，倒计时继续',
        primary: true,
        onSelect: () => {
          if (updateCountdown()) return;
          const restore = onRestoreCheckpoint ?? (snapshot => reloadClassroomCheckpoint(window, location, snapshot));
          const backwallRecoveryHintPending = source === 'backwall-teacher' && !backwallRecoveryHintSeen;
          if (!restore({ ...checkpoint, classDeadline, recoveries: recoveries + 1, questions, hidingVisits,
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
    isHidden: () => hidden,
    // 抓捕判定：进 1.3m 就当场拎回座位，不留那半秒的干等。
    // 这两个数是留给后续微调的旋钮 —— 想让老师更好抓就把 catchRange 调大，
    // 想给玩家留一点反应时间就把 catchDelay 调成正数。
    catchRange: 1.3,
    catchDelay: 0,
    // 抓到之后不判输，直接把学生拎回座位。
    onEscort: () => {
      player.teleport(level.seat, -Math.PI / 2);
      player.sitAt(level.seat, -Math.PI / 2);
      notify('老师：坐好，别再让我看见你乱跑。');
      notify('老师把你按回了座位。坐好别动，等他转身再起身。');
    },
  });
  const directorBehavior = createDirectorBehavior({ world, level, player, director, inventory, random: worldRandom, hallwayOpening: !legacyDebug, showDialogue, endGame: caught, onCue: notify, onFade: fadeText, onPursuit: directorPursuit, isHidden: () => hidden });
  const backwallRoute = createBackwallRoute({
    scene: R.scene, campus, player, inventory, notify, random: worldRandom,
    onWin: (route) => win(route),
    onCaught(reason, source) {
      if (inBin && !player.hiddenIn) { inBin = null; hidden = false; }
      caught(reason, source);
    },
    onFade: fadeText,
    onNoise: () => sound.cue('gate'), onStep: () => sound.cue('patrol'),
    isHidden: () => hidden,
    isNpcFrozen: id => encounters?.isFrozen(id),
    onRacket: (label) => {
      sound.cue('alert');
      notify(`${label}里的东西被你撞响了。`);
    },
  });
  interactables.push(...backwallRoute.interactables);
  const map = createMap({ document, getPlayer: () => ({ x: player.body.pos.x, y: player.body.pos.y, z: player.body.pos.z, yaw: player.yaw }) });
  const stallDoors = level.interactables.filter(item => item.id?.startsWith('toilet-stall-'));
  const office = createOfficeBehavior({
    world, level, officeTeachers, player, camera: R.camera, inventory, worldRandom,
    sound, notify, showDialogue, fadeText,
    hasMetZhangsan: () => zhangsanMet,
    isDeskBlocked: () => pendingRecovery || dialogue,
    onDeskBump: text => flashText(bumpEl, text),
  });

  const encounters = createCampusEncounters({
    scene: R.scene, world, player, camera: R.camera, inventory, canteenLady,
    doors: [...level.interactables, ...(campus.interactables || [])].filter(item => item.type === 'door'),
    targets: interactables,
    showDialogue, closeDialogue, fadeText, later,
    onBreakDread() {
      if (dream.broken) return; // A restored dream must not replay the impact.
      sound.cue('ink');
      dream.breakMeter();
      dreadWrap.hidden = false;
      dreadWrap.classList.add('dread-broken');
      later(() => { dreadWrap.hidden = true; }, 500);
    },
  });
  interactables.push(...encounters.interactables);
  const frozenPerson = (prefix = '') => namedPeople.some(person => person.id.startsWith(prefix) && encounters.isFrozen(person.id));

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
    if (exam || outsideTransition || ended || updateCountdown()) return;
    clearInput();
    pendingRecovery = null;
    map.close();
    if (!examPreview && route === '后墙 · 翻墙') {
      outsideTransition = createOutsideTransition({ document, window, sound, onDone: () => {
        outsideTransition = null;
        clearInput();
        beginExam(route);
      }});
      return;
    }
    beginExam(route);
  }

  function beginExam(route) {
    exam = createFinalExam({
      document, renderer: R, sound, inventory, route, student: peClass.students[peClass.friendIndex],
      previewChapter: examPreview && examPreviewMode === '2' ? 2 : 1,
      previewFinisher: examPreview && examPreviewMode === 'finish',
      directFight: directExam,
      onRevivePrompt,
      onPass() {
        exam = null;
        sound.cue('success');
        finishEscape(route);
      },
    });
  }

  function finishEscape(route) {
    // The school clock includes map time and failed attempts, but not the final exam.
    const seconds = Math.floor((classDuration - countdownRemaining) / 1000);
    const time = `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, '0')} 秒`;
    const memory = ({
      '正门': '门卫没问我明天还来不来。',
      '后墙 · 翻墙': '翻过墙的时候，风把袖口吹得鼓了起来。',
      '后墙 · 狗洞': '身后那声铃，隔着一层铁网。',
    })[route] ?? '';
    playEnding(`成功逃离 · ${route}\n${time}　主任盘问 ${questions} 次　藏身 ${hidingVisits} 次\n回档 ${recoveries} 次\n${memory}`, {
      route, time, recoveries, questions, hidingVisits, memory,
    });
  }

  function gateUnderPursuit() {
    const nearby = (x, y, z) => Math.abs(y - gateEntrance.y) < 1.5 &&
      Math.hypot(x - guard.position.x, z - guard.position.z) <= 12;
    const directorState = directorBehavior.getState();
    const { x, y, z } = directorState.director;
    const teacher = routeState.teacher;
    return (['alerting', 'chasing', 'searching'].includes(directorState.mode) && nearby(x, y, z)) ||
      (routeState.warning && teacher && nearby(teacher.x, teacher.y, teacher.z));
  }

  function guardDialogue() {
    return showDialogue({ speaker: '门卫大爷', text: '上课时间出校？把请假条给我看看。', options: [
      { text: '出示请假条', onSelect() {
        if (gateUnderPursuit()) { speak('门卫', '等那边的老师把话问清楚了再过来。'); return; }
        if (!inventory.has('leave-slip') && !inventory.has('leave-slip-blank')) { speak('门卫', '你身上没有请假条。'); return; }
        if (!inventory.has('leave-slip')) {
          notify('门卫把请假条退回来：“没有教师签字，这张不算数。”');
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
    if (outsideTransition) {
      if (!e.repeat && e.code === 'Enter') outsideTransition.skip();
      e.preventDefault();
      return;
    }
    if (exam) {
      if (revivePromptOpen) {
        if (e.code === 'Enter' || e.code === 'KeyR') {
          if (!e.repeat) exam.press(e.code);
          e.preventDefault();
        }
        return;
      }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        if (!e.repeat) exam.press(e.code, input);
      } else if (keys[e.code]) input[keys[e.code]] = true;
      else if (e.code === 'KeyF') examKeyFire = true;
      else if (!e.repeat) exam.press(e.code, input);
      e.preventDefault();
      return;
    }
    if (map.isOpen()) {
      if (e.code === 'KeyM' && !e.repeat) { map.close(); lockPointer(); e.preventDefault(); }
      return;
    }
    if (!started || dialogue || ended || wakeSequence.active) return;
    if (dormSequence?.active) {
      if (keys[e.code]) input[keys[e.code]] = true;
      else if (e.code === 'KeyC' && !e.repeat) input.crouch = !input.crouch;
      else if (e.code === 'Space' && !e.repeat) input.jump = true;
      else if (e.code === 'KeyF' && !e.repeat) input.interact = true;
      else return;
      e.preventDefault();
      return;
    }
    if (e.code === 'KeyM' && !e.repeat) {
      updateIntelMarkers();
      toyAimHeld = false;
      campusToy.hide();
      map.toggle();
      e.preventDefault();
      return;
    }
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
    // 12 格背包：1–9、0、-、= 依次对应格位 0–11。
    const slotIndex = INVENTORY_KEYS.indexOf(e.code);
    if (slotIndex >= 0 && !e.repeat) { inventory.select(slotIndex); e.preventDefault(); }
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
    if (e.code === 'KeyF') { examKeyFire = false; input.holdInteract = false; e.preventDefault(); }
  });
  window.addEventListener('blur', () => {
    flightKeys.clear();
    clearInput();
  });
  document.addEventListener('mousemove', e => {
    const locked = document.pointerLockElement === canvas;
    // Embedded browsers can forbid pointer lock. Keep relative-looking working
    // over the canvas there too; the pointer is bounded by the viewport.
    const overActiveExam = exam && e.target === canvas;
    if (!outsideTransition && !revivePromptOpen && pausedAt === null && (locked || overActiveExam)) {
      input.mouseDX += e.movementX || 0;
      input.mouseDY += e.movementY || 0;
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
    const goal = document.getElementById('map-goal');
    const { routeChoice, stage } = peClassBehavior.getState();
    const pin = (id, point, label, text) => {
      goal.textContent = text;
      map.setMarkers([{ id, x: point.x, z: point.z, label, color: '#a01c28' }]);
    };
    // Recompute on M, including after a restore or a route change. Static geography stays on the sheet.
    if (routeChoice === 'hole' || (!routeChoice && !inventory.has('leave-slip') &&
        (routeState.wireOpened || inventory.has('pliers')))) {
      if (routeState.wireOpened) return pin('dog-hole', campus.holeSpot, '狗洞', '狗洞 · 铁网已开，按 C 蹲下通过');
      if (inventory.has('pliers')) return pin('dog-hole', campus.holeSpot, '狗洞', '狗洞 · 靠近铁网，按住 F 使用钳子');
      const room = campus.equipmentRoom;
      return pin('equipment', { x: (room.x1 + room.x2) / 2, z: room.z1 }, '找钳子', '狗洞 · 先去运动场南边的器材室找钳子');
    }
    if (routeChoice === 'wall') {
      const chair = campus.pickups.find(item => item.name === '椅子' && !item.taken);
      if (!inventory.has('chair') && !routeState.placed && chair) {
        return pin('chair', chair.pos, '找椅子', '后墙 · 去食堂找一把椅子垫脚');
      }
      return pin('back-wall', campus.lowWallSpot, '翻墙点',
        routeState.placed ? '后墙 · 踩上椅子，跳过矮墙' : '后墙 · 到矮墙边按 G 放下椅子');
    }
    if (inventory.has('leave-slip')) return pin('gate', campus.gateSpot, '交请假条', '正门 · 把签好的请假条交给门卫');
    if (stage === 'offer' || stage === 'cola') {
      if (inventory.has('cola')) return pin('zhangsan', peClassBehavior.getFriendPosition(), '张三', '去运动场把可乐交给张三');
      return pin('shop', campusCheckpoints.find(spot => spot.id === 'shop').position, '买可乐', '去小卖部给张三买瓶可乐');
    }
    if (routeChoice === 'office' && !inventory.has('leave-slip-blank') && !office.sealed) {
      const room = level.officeBounds;
      return pin('office', { x: (room.x1 + room.x2) / 2, z: (room.z1 + room.z2) / 2 }, '教师办公室', '正门 · 先去办公室找请假条');
    }
    if (zhangsanKnown && (inventory.has('leave-slip-blank') || office.sealed)) {
      return pin('zhangsan', peClassBehavior.getFriendPosition(), '张三', '去运动场找张三帮忙');
    }
    goal.textContent = objectiveText();
    if (friendIntel === 'front') markers.push({
      id: 'office', x: (level.officeBounds.x1 + level.officeBounds.x2) / 2,
      z: (level.officeBounds.z1 + level.officeBounds.z2) / 2, label: '教师办公室', color: '#a01c28',
    });
    if (rearWallKnown) {
      markers.push({
        id: 'back-wall', x: campus.lowWallSpot.x, z: campus.lowWallSpot.z, label: '翻墙点', color: '#d89e25',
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
      notify('踩橙色圆环存档 · 本局被抓可回到这里');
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
  const interactionRange = 2.5;
  const hoopRange = interactionRange * 10;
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
      // The selected hoop extends NPC targeting, not doors, pickups or other F interactions.
      const hoopSelected = inventory.selectedItem()?.id === 'golden-hoop';
      raycaster.far = hoopSelected ? hoopRange : heldTargets.length ? 10 : interactionRange;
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
        if (!item || (hit.distance > interactionRange &&
            !heldTargets.includes(item) && !(hoopSelected && encounters.canAimHoop(item)))) continue;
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
    if (highlight.visible) highlight.setFromObject(target.mesh);
    const heldHint = legacyDebug ? '' : opening.heldHint(target);
    let interactionText = encounters.hoopHint(target) || heldHint || (target ? (target.type === 'person' ? target.label : `F  ${target.label}`) : '');
    if (player.hiddenIn) interactionText += '\n按下w a s d来带着垃圾桶移动';
    if (interaction.textContent !== interactionText) interaction.textContent = interactionText;
    const held = inventory.selectedItem();
    noteReminder.hidden = !inOpening() || held?.id !== 'opening-note' || !!ended;
    const itemHint = held && {
      'math-paper': '考得还不错的试卷，上面有笔记。',
      'opening-draft-paper': '按 F 写入东西',
      'opening-note': inOpening() ? '瞄准后门边的朋友，按 F 投递' : '瞄准空处，按 F 投掷以转移注意',
      'golden-hoop': '对准目标，按 F 束缚',
      rifle: '友人送你的一份礼物。按住右键瞄准',
      'monkey-hair': '大圣赠予的三根毫毛',
    }[held.id];
    const hintEl = document.getElementById('held-item');
    const hint = inventory.has('chair') && held?.id !== 'rifle' ? '椅子 · 按 G 放下' : itemHint ? `${held.name} · ${itemHint}` : '';
    if (hintEl && hintEl.textContent !== hint) hintEl.textContent = hint;
  }

  function updateCoordinates() {
    const p = player.body.pos;
    coordinates.textContent = performance.now() < copyStatusUntil ? copyStatus : `世界坐标  X ${p.x.toFixed(2)}  Y ${p.y.toFixed(2)}  Z ${p.z.toFixed(2)}`;
  }
  const endingPreview = isEndingPath(location.pathname);
  const autoStart = qs.has('test') || qs.has('autostart');
  const showWakeUp = !examPreview && !spectator && !endingPreview && !autoStart && !resumeCheckpoint && !skipWake;
  const wakeSequence = createWakeSequence({
    document, camera: R.camera, player, scene: R.scene, teacher: classroomTeacher, friend: level.opening.friend,
    onFinish() {
      clearInput();
      countdownEl.hidden = false;
      updateObjective();
      startCountdown();
      sound.cue('bell');
    },
  });
  const dormSequence = showWakeUp ? createDormSequence({
    document, renderer: R,
    onDoorSound: () => sound.cue('gate'),
    onFinish() {
      clearInput();
      input.crouch = false;
      objectiveEl.textContent = '';
      wakeSequence.start();
    },
  }) : null;
  const coverCamera = R.camera.clone();
  const coverCenterX = (campus.wall.x1 + campus.wall.x2) / 2;
  const coverCenterZ = (campus.wall.z1 + campus.wall.z2) / 2;
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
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

  function startPlay(playIntro = false) {
    if (ended) return;
    started = true;
    last = performance.now();
    clearInput();
    start.classList.add('hide');
    if (playIntro) {
      countdownEl.hidden = true;
      dormSequence.start();
    }
    if (resumeCheckpoint?.backwallRecoveryHintPending && !backwallRecoveryHintSeen) {
      backwallRecoveryHintSeen = true;
      fadeText('先在食堂找把椅子，趁老师转开再去翻矮墙。');
    }
  }

  function beginPlay() {
    if (started || ended) return;
    sound.resume();
    if (examPreview) {
      startPlay();
      lockPointer();
      for (const [id, name] of [['rifle', '玩具枪'], ['golden-hoop', '金箍'], ['monkey-hair', '三根毫毛']]) inventory.add(id, name);
      const kit = inventory.getState();
      kit.shop.snacks = { chips: 1, cookies: 1, 'spicy-snack': 1 };
      inventory.restore(kit);
      win('试演');
      return;
    }
    if (!showWakeUp) {
      sound.cue('bell');
      if (!spectator && !endingPreview) startCountdown();
    }
    lockPointer();
    startPlay(showWakeUp);
  }

  startButton.addEventListener('click', beginPlay);
  // Campus gift controls are intentionally separate from exam.fire and exam.aim.
  function canUseCampusToy() {
    return started && !spectator && !exam && !outsideTransition && !endingSequence && !ended &&
      !dormSequence?.active && !wakeSequence.active && pausedAt === null && !dialogue && !map.isOpen() &&
      !pendingRecovery && !player.hiddenIn && !player.climbing && inventory.selectedItem()?.id === 'rifle';
  }
  window.addEventListener('mouseup', e => {
    if (e.button === 2) toyAimHeld = false;
    if (e.button === 0) examMouseFire = false;
    if (e.button === 2) input.aim = false;
  });
  canvas.addEventListener('contextmenu', e => { if (exam || canUseCampusToy()) e.preventDefault(); });
  canvas.addEventListener('mouseleave', () => {
    if (document.pointerLockElement !== canvas) toyAimHeld = false;
    if (exam && document.pointerLockElement !== canvas) {
      examMouseFire = input.aim = false;
    }
  });
  canvas.addEventListener('mousedown', e => {
    if (revivePromptOpen || pausedAt !== null) return;
    if (started && !ended && !endingSequence && document.pointerLockElement !== canvas && e.button === 0) lockPointer();
    if (!exam) {
      if (!canUseCampusToy()) return;
      if (e.button === 2) { toyAimHeld = true; e.preventDefault(); }
      if (e.button === 0) notify('这是一把玩具枪。');
      return;
    }
    if (e.button === 0) examMouseFire = true;
    if (e.button === 2) input.aim = true;
  });
  if (spectator) {
    spectator.position.copy(player.eye);
    spectator.rotation.set(0, player.yaw, 0, 'YXZ');
    if (qs.get('focus') === 'stranger') {
      strangerPreviewScene = new THREE.Scene();
      const model = canteenLady.clone(true);
      model.position.set(0, 0, 0);
      model.rotation.set(0, 0, 0);
      const giftProp = model.getObjectByName('canteen-stranger-gift-prop');
      if (giftProp) giftProp.visible = false;
      strangerPreviewScene.add(model);
      for (const id of ['objective', 'class-countdown', 'dread-wrap', 'inventory', 'crosshair', 'coordinates', 'snack-stock'])
        document.getElementById(id).style.display = 'none';
      const floor = new THREE.Mesh(new THREE.BoxGeometry(14, .08, 14),
        makeInkMaterial({ ink: INK.BLACK, shadeScale: 0, shadeBias: .98 }));
      floor.position.y = -.049;
      strangerPreviewScene.add(floor);
      spectator.position.set(-.88, 1.15, -2.94);
      spectator.lookAt(0, .93, 0);
      spectator.rotation.reorder('YXZ');
      spectator.fov = 46;
      spectator.updateProjectionMatrix();
    } else document.getElementById('spectator-hud').classList.add('open');
    startPlay();
  } else if (examPreview) {
    document.getElementById('start-title').textContent = '最后一道题';
    start.classList.add('exam-preview');
    startButton.textContent = examPreviewMode === 'finish' ? '播放终结演出' : '挑战张三';
  } else if (waitingToResume) {
    document.getElementById('start-title').textContent = `已回到${checkpointName()}`;
    startButton.textContent = '点击继续';
    start.classList.add('resume');
  } else if (autoStart || resumeCheckpoint) {
    startPlay();
  }
  function updateHiding() {
    const p = player.body.pos;
    // 躲进垃圾桶：桶身是实心的，人完全在桶里，谁看都看不见。
    if (player.hiddenIn) {
      inBin = player.hiddenIn;
      if (!hidden) { hidingVisits++; notify('桶盖合上了。从这条缝往外看，别出声。'); }
      hidden = true;
      return;
    }
    inBin = null;
    if (player.crouching && bedAt(p)) {
      if (!hidden) { hidingVisits++; notify('蹲在花坛里，砖沿挡住了外面的视线。'); }
      hidden = true;
      return;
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
    inBin = bin;
    hidden = true;
    hidingVisits++;
    sound.cue('paper');
    notify(`躲进${bin.name}的垃圾桶。WASD 可以慢慢移动，按 F 爬出来。`);
    return true;
  }

  function objectiveText() {
    if (inOpening()) {
      const { rearAuthorized, friendPhase } = opening.getState();
      if (friendPhase === 'reading') return '先坐着等老八看完纸条';
      return rearAuthorized ? '趁老师没注意，从教室后门溜出去' : '在课桌上找到草稿纸，折成字条传给后门处绿色衣服的朋友，请他打开后门';
    }
    const { stage, routeChoice } = peClassBehavior.getState();
    const hasBlankSlip = inventory.has('leave-slip-blank');
    const exit = stage === 'hole-answer' ? 'hole' : stage === 'wall-details' || stage === 'wall-answer' ? 'wall' : routeChoice;
    if (exit === 'wall') {
      if (routeState.placed) return '踩上椅子，跳过矮墙';
      if (inventory.has('chair')) return '把椅子搬到矮墙边，按 G 放下';
      return '去食堂西边找椅子垫脚，避开后墙老师翻过矮墙';
    }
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

  function captureCheckpoint(checkpointId, position = player.body.pos) {
    visitedCheckpoints.add(checkpointId);
    for (const spot of campusCheckpoints) if (spot.id === checkpointId) spot.marker.visible = false;
    checkpoint = {
      version: 1, checkpointId, seed, elapsedPlay, classDeadline, opening: opening.getState(), inventory: inventory.getState(),
      duty: duty.snapshot(), encounters: encounters.serialize(),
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
    encounters.restore(resumeCheckpoint.encounters);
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

  function updateOpeningActors(dt, before) {
    opening.update(dt, before);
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
    if (!pendingRecovery && !encounters.isFrozen('director')) directorBehavior.update(dt);
  }

  function updateHallwayEntryFrame(dt, elapsed) {
    elapsedPlay += elapsed;
    previousPosition.copy(player.body.pos);
    opening.preparePlayerMovement(previousPosition);
    player.update(dt, input);
    updateOpeningActors(dt, previousPosition);
    updateFootsteps(dt, player.body.onGround);
    updateHallway();
    if (!pendingRecovery && !encounters.isFrozen('director')) directorBehavior.update(dt);
  }

  function updateFreePlayFrame(dt, elapsed) {
    if (encounters.cinematic) {
      encounters.update(dt);
      R.camera.position.copy(player.eye);
      R.camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
      return true;
    }
    elapsedPlay += elapsed;
    previousPosition.copy(player.body.pos);
    // 身上扛着废椅子 → 移速降低（player.js 的 CARRY_SLOW）。
    // 必须在 player.update 之前同步，否则这一帧的降速会晚一帧生效。
    player.carrying = inventory.has('chair');
    if (office.escorting) office.updateOfficeEscort(dt);
    else player.update(dt, input);
    if (!legacyDebug) updateOpeningActors(dt, previousPosition);
    updateFootsteps(dt, player.body.onGround && !player.sitting && !player.climbing);
    inventory.update(dt);
    sports.update(dt);
    updateHiding();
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
    const p = player.body.pos;
    const wall = campus.lowWallSpot;
    if (rearHelpReady && Math.abs(p.y - wall.y) < 1.4 &&
        Math.hypot(p.x - wall.x, p.z - wall.z) < 8 &&
        backwallRoute.openObservationWindow()) {
      rearHelpReady = false;
      rearHelpUsed = true;
      fadeText('后墙老师转开了，趁现在过去。');
    }
    routeState = backwallRoute.update(dt, input.holdInteract && !office.escorting && player.stunT <= 0);
    if (exam || outsideTransition || endingSequence) return false;
    if (!pendingRecovery && !office.escorting && !frozenPerson('office-teacher-')) office.updateOffice(dt, elapsedPlay);
    office.updateDeskSearch(dt);
    if (!pendingRecovery && legacyDebug && !dialogue && !frozenPerson('teacher-')) classroom.update(dt);
    if (!pendingRecovery && !dialogue && !office.escorting && !encounters.isFrozen('director')) directorBehavior.update(dt);
    if (!pendingRecovery && !office.escorting && !encounters.isFrozen('pe-class-friend')) peClassBehavior.update(dt);
    if (!pendingRecovery && !dialogue && !encounters.isFrozen('gate-guard')) updateGuard(dt);
    encounters.update(dt);
    if (exam || outsideTransition || endingSequence) return false;
    updateSearchHud(routeState, office.deskSearching, office.deskProgress, office.deskWindow);
    if (!pendingRecovery && !dialogue && !ended) updateHallway();
    maybeStairFallback();
    return true;
  }

  function step(dt, t, elapsed = dt) {
    fpsFrames++;
    fpsElapsed += elapsed;
    if (fpsElapsed >= 0.5) {
      const label = Math.round(fpsFrames / fpsElapsed) + ' FPS';
      fpsEl.textContent = R.showPerformance && R.rt
        ? label + ' · ' + R.rt.width + '×' + R.rt.height + ' · ' + (R.sceneDrawCalls ?? 0) + ' draws'
        : label;
      fpsFrames = 0;
      fpsElapsed = 0;
    }
    if (!canUseCampusToy()) { toyAimHeld = false; campusToy.hide(); }
    if (pausedAt !== null) return;
    if (outsideTransition) {
      outsideTransition.update(dt);
      return;
    }
    if (exam) {
      input.fire = examKeyFire || examMouseFire;
      exam.update(dt, t, input);
      input.mouseDX = input.mouseDY = 0;
      return;
    }
    if (dormSequence?.active) {
      dormSequence.update(dt, t, input);
      input.interact = input.jump = false;
      input.mouseDX = input.mouseDY = 0;
      return;
    }
    if (wakeSequence.active) {
      wakeSequence.update(dt);
      R.render(t);
      input.mouseDX = input.mouseDY = 0;
      return;
    }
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
      if (!strangerPreviewScene) dutyArea.update(dt);
      R.render(t, {}, spectator, strangerPreviewScene ?? R.scene);
      return;
    }
    if (!started) {
      renderCover(t);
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
    const openingFrame = inOpening();
    if (started && !dialogue && !ended && openingFrame) updateClassroomFrame(dt, elapsed);
    const atHallwayEntry = !openingFrame && hallwayPhase === 'waiting';
    if (started && !dialogue && !ended && atHallwayEntry) updateHallwayEntryFrame(dt, elapsed);
    if (started && !dialogue && !ended && !openingFrame && !atHallwayEntry) {
      if (!updateFreePlayFrame(dt, elapsed)) return;
    }
    updateTarget();
    if (started && !dialogue && !ended && !pendingRecovery && !office.escorting && !player.climbing && player.stunT <= 0 && input.interact) {
      if (encounters.useHoop(target)) {
        // 金箍只处理束缚与回收，不触发目标原本的交谈。
      } else if (openingFrame) {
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
      } else sports.action();
      updateTarget();
    }
    input.interact = false;
    if (pendingRecovery && !ended) die(pendingRecovery);
    if (!ended) updateObjective();
    duty.updatePresentation(ended || dialogue ? 0 : dt);
    if (canUseCampusToy()) campusToy.update(dt, toyAimHeld);
    else { toyAimHeld = false; campusToy.hide(); }
    updateCoordinates();
    R.render(t, { hurt: 0, flash: 0, lowHp: 0 });
    input.mouseDX = 0;
    input.mouseDY = 0;
  }
  updateCoordinates();
  if (endingPreview) playEnding('成功逃离 · 预览');
  last = performance.now();
  coverStartTime = last / 1000;
  let renderedLastTick = false;
  function tick() {
    requestAnimationFrame(tick);
    const now = performance.now();
    const elapsed = (now - last) / 1000;
    last = now;
    const before = R.frameSerial;
    step(Math.min(0.05, elapsed), now / 1000, elapsed);
    const rendered = before !== R.frameSerial && !document.hidden;
    R.sampleFrame?.(rendered && renderedLastTick ? elapsed : 0);
    renderedLastTick = rendered;
  }

  return {
    start: beginPlay, step, input, choose: chooseDialogue, select: inventory.select,
    getState: () => ({
      started, ended, outsideTransition: outsideTransition?.state() ?? null, exam: exam?.state() ?? null, inventory: inventory.getState(), dread: { value: dream.value, broken: dream.broken }, classroom: classroom.getState(), director: directorBehavior.getState(),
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
      peClass: peClassBehavior.getState(), encounters: encounters.serialize(),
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
    // 测试钩子：直接塞一件道具进背包。请假条现在要"翻抽屉 → 买辣条 → 混队报数 → 代签"
    // 四步才能拿到，跑一个探针要把这套流程走完太慢。
    give: (id, name) => inventory.add(id, name),
    // 探针专用：碰撞体世界。合并几何反查不到"哪块盒子在挡人"时（用户报
    // "这里有个莫名其妙的立方体"），只能靠碰撞体 AABB 精确定位。
    world,
    getCheckpoint: () => structuredClone(checkpoint),
    } : {}),
  };
}
