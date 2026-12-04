import * as THREE from '../vendor/three/three.module.js';
import { InkRenderer, INK, makeInkMaterial } from './render.js';
import { World } from './physics.js';
import { buildSchool } from './school.js';
import { buildCampus } from './campus.js';
import { Player } from './player.js';
import { buildTeacher, buildOfficeTeacher, buildDirector, buildFloorDirector, buildGateGuard, buildSportsTeacher, buildCanteenLady, buildPeClass, setOfficeTeacherPose, setTeacherLookAt } from './npc.js';
import { createInventory } from './inventory.js';
import { createClassroomBehavior } from './classroom-behavior.js';
import { createClassroomOpening } from './classroom-opening.js';
import { createFriendToilet } from './friend-toilet.js';
import { createWorldRandom, takeClassroomCheckpoint, reloadClassroomCheckpoint } from './checkpoint.js';
import { createDirectorBehavior } from './director-behavior.js';
import { createNpcNavigation, beginNavigationFrame } from './npc-navigation.js';
import { createSports } from './sports.js';
import { createSportsTeacher } from './sports-teacher.js';
import { createPeClass } from './pe-class.js';
import { createCanteenLady } from './canteen-lady.js';
import { createBackwallRoute } from './backwall-route.js';
import { createSound } from './sound.js';
import { createMap } from './map.js';

export function createGame({ document, window, location, performance, requestAnimationFrame, renderer, setTimeout: setTimeoutFn, clearTimeout: clearTimeoutFn,
  resumeCheckpoint = null, resumeNeedsClick = false, onRestoreCheckpoint = null, seed = Math.floor(Math.random() * 4294967296) } = {}) {
  seed = resumeCheckpoint?.seed ?? seed;
  const worldRandom = createWorldRandom(seed);
  const qs = new URLSearchParams(location.search);
  const legacyDebug = qs.has('test') && (qs.has('x') || qs.has('raid'));
  // 定时器：浏览器里就是 window 的；headless 会传自己的（跟着模拟时钟走）。
  // 不接这两个的话，headless 下 setTimeout 落到 Node 真实时间上，
  // 模拟时间跑完 2.6 秒也等不到回调，提示卡永远不关（探针里实测 open=true）。
  const later = typeof setTimeoutFn === 'function' ? setTimeoutFn : (fn, ms) => setTimeout(fn, ms);
  const cancel = typeof clearTimeoutFn === 'function' ? clearTimeoutFn : (id) => clearTimeout(id);
  const canvas = document.getElementById('c');
  const coordinates = document.getElementById('coordinates');
  const interaction = document.getElementById('interaction');
  const start = document.getElementById('start');
  const R = renderer || new InkRenderer(canvas);
  const sound = createSound(window);
  R.camera.fov = 74;
  R.camera.updateProjectionMatrix();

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
  // 操场东北角那一堂正在上的体育课：老师面向 -x 站在 (107.59, -8.95)，
  // 前方 5 米排三排 × 每排十个、面向 +x 的站立学生。
  // 返回值必须留着 —— 混进队伍那套玩法要知道每个学生的格子坐标（slots）
  // 和那位五彩刺头的朋友（friendIndex），见 src/pe-class.js。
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
        '可乐': '一瓶冰可乐。张三托你带的。',
        '钳子': '一把老虎钳，看着挺唬人。',
        '废椅子': '一把还能站人的废椅子，应该能垫脚？',
      };
      showPickup(`拿到 ${name}`, lines[name] || `背包里多了一件东西：${name}。`);
      sound.cue('paper');
    },
  });
  const sports = createSports({ scene: R.scene, camera: R.camera, world, player, campus, document });
  const interactables = [...level.interactables, ...(campus.interactables || []), ...namedPeople, ...inventory.interactables, ...sports.interactables];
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
    getOfficeFailed: () => officeFailed,
    onMapIntel: markRearExits,
    onFade: fadeText,
    onHelpRearWall: () => { if (!rearHelpUsed) rearHelpReady = true; },
  });
  interactables.push(...peClassBehavior.interactables);
  const input = {
    forward: false, back: false, left: false, right: false,
    run: false, crouch: false, jump: false, interact: false, holdInteract: false, mouseDX: 0, mouseDY: 0,
  };
  const keys = {
    KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right',
    ShiftLeft: 'run', ShiftRight: 'run', KeyC: 'crouch',
  };
  let started = false;
  let waitingToResume = !!resumeCheckpoint && resumeNeedsClick;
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
  const centerFadeEl = document.getElementById('center-fade');
  const suspicionNotice = document.getElementById('suspicion-notice');
  const objectiveEl = document.getElementById('objective');
  const routeProgressEl = document.getElementById('route-progress');
  const searchEl = document.getElementById('search');
  const searchLab = document.getElementById('search-lab');
  const searchFill = document.getElementById('search-fill');
  const searchDangerEl = document.getElementById('search-danger');
  const searchCursorEl = document.getElementById('search-cursor');
  const speechEl = document.getElementById('speech');
  const speechWho = document.getElementById('speech-who');
  const speechSay = document.getElementById('speech-say');
  const pickupToast = document.getElementById('pickup-toast');
  const pickupWho = document.getElementById('pickup-who');
  const pickupSay = document.getElementById('pickup-say');
  let bumpCooldown = 0;
  // 玩家自己那张课桌的位置（桌子在椅子右边 0.78，椅 x = SEAT.x）。
  // 撞桌判定要把它排除掉 —— 见 update 里那段注释。
  const ownDeskX = level.seat.x + 0.78;
  const ownDeskZ = level.seat.z;
  let elapsedPlay = 0;
  let recoveries = 0;
  let questions = 0;
  let hidingVisits = 0;
  // 存档：**只有玩家自己按过 F 存的才算**。
  // 原来这里是 `{ name: '座位', ... rank: 0 }` 再加两个自动检查点（教室后门 / 一楼楼梯口），
  // 等于死了必然被送回某处，玩家没有任何压力 —— 被抓只是"多跑一段路"。
  // 现在初始为 null：没存过档就死 = 这一局从头再来；存过档才给你"回到存档点"这个选项。
  // 存档点在各层厕所里（school.js 的 toilet-save-N），踩到旁边按 F 存。
  let savedCheckpoint = null;
  let classroomCheckpoint = resumeCheckpoint;
  let hidden = false;
  let recoveryGrace = 0;

  // 垃圾桶躲藏（用户 m04233 / m04328）：
  //   · 钻进桶里 = 人不能动，视角只留正面一条横缝（player.js 的 hiddenIn 分支）
  //   · 搜捕期间桶顶上浮一个橙色方块，穿墙可见 —— 这个渲染器只按 ink id 上色、
  //     没有透明通道，做不了半透明轮廓，只能用"悬空实心亮块"当路标
  //   · 每个桶只能用一次，用过就掀盖，再按 F 只给一句提示
  const hideBins = campus.hideBins || [];
  let binRaidHint = 0;      // 搜捕期间刷新提示的节流
  let inBin = null;         // 当前躲着的桶（= player.hiddenIn，单独存一份方便判断）

  // 一楼两个花坛。蹲在里面算躲藏 —— 砖沿 0.62 米高，蹲下只有 0.72 米，
  // 人整个缩在沿口下面，老师站在外面平视看不到。
  // 花坛北面留了 1.5 米豁口（src/campus.js），老师也能走进来，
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

  function speak(who, say) {
    centerFadeEl.classList.remove('bump-anim');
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

  function fadeText(text) {
    speechEl.classList.remove('bump-anim');
    flashText(centerFadeEl, text);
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

  // 拾取道具的提示卡：外观和对话卡片一样（用户要求），但不带选项、自己淡出。
  // 和中央台词区（#speech）分开，是因为台词区一屏只有两行、3.4 秒就没了，
  // 拿东西这种"确认型"信息挤进去会和老师的喊话互相覆盖。
  let pickupToastTimer = null;
  function showPickup(who, say) {
    pickupWho.textContent = who;
    pickupSay.textContent = say;
    pickupToast.classList.remove('open');
    void pickupToast.offsetWidth;
    pickupToast.classList.add('open');
    if (pickupToastTimer) cancel(pickupToastTimer);
    pickupToastTimer = later(() => {
      pickupToast.classList.remove('open');
      pickupToastTimer = null;
    }, 2600);
  }

  // 按 G 把手持道具扔在地上（用户要求「按g可以把手持物品扔在地上」）。
  // 只处理能扔的两样：废椅子、钳子。试卷和请假条是任务道具 —— 扔了就卡关，
  // 与其让玩家扔掉关键证据再回头找，不如干脆不给扔。
  // 扔出去的位置：身前 0.8 米，落到地面上（y 用玩家脚下的地面高度）。
  function dropHeldItem() {
    const p = player.body.pos;
    const drop = (id, label) => {
      if (!inventory.has(id)) return false;
      inventory.remove(id);
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
      dropToast(label, p.x + fx * 0.8, p.z + fz * 0.8);
      return true;
    };
    // 椅子要同步通知翻墙路线，否则它会一直以为玩家还扛着。
    // 落点必须传过去 —— 只清标志位的话，椅子 mesh 会留在食堂二楼原位、
    // 而且仍是隐藏状态，玩家看到的是"扔下去之后椅子回原位还隐身了"。
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    if (drop('chair', '废椅子')) {
      backwallRoute.dropChair?.(new THREE.Vector3(
        p.x + fx * 0.8,
        p.y,                 // 玩家脚下的地面高度，扔下去就落这一层
        p.z + fz * 0.8
      ));
      notify('废椅子扔在地上了。回去还能捡。');
      return true;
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

  function clearInput() {    for (const key of Object.values(keys)) input[key] = false;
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
      if (option.hint) {
        const hint = document.createElement('i');
        hint.textContent = option.hint;
        button.appendChild(hint);
      }
      button.addEventListener('click', option.onSelect);
      box.appendChild(button);
    }
    endingEl.classList.add('open');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }
  function endGame(reason) {
    if (ended) return;
    ended = reason;
    clearInput();
    dialogue = null;
    dialogueEl.classList.remove('open');
    showEnding(reason, [{
      text: '重开一局',
      hint: '从座位重新开始',
      primary: true,
      onSelect: () => location.reload(),
    }]);
  }
  // 被抓 = 真死，不是"拎回座位继续"。没存过档就只能重来，
  // 存过档才让你选回存档点还是从头开始。
  function die(reason) {
    if (ended) return;
    ended = reason;
    pendingRecovery = null;
    clearInput();
    dialogue = null;
    dialogueEl.classList.remove('open');
    const options = [];
    if (classroomCheckpoint) {
      options.push({
        text: '回到教室后门',
        hint: '恢复刚离开教室时的世界状态',
        primary: !savedCheckpoint,
        onSelect: () => {
          if (!(onRestoreCheckpoint ?? (snapshot => reloadClassroomCheckpoint(window, location, snapshot)))(classroomCheckpoint)) {
            document.getElementById('ending-text').textContent = `${reason}\n\n存档暂时读不出来。`;
          }
        },
      });
    }
    if (savedCheckpoint) {
      options.push({
        text: '回到存档点',
        hint: savedCheckpoint.name,
        primary: true,
        onSelect: () => {
          ended = null;
          endingEl.classList.remove('open');
          recover(reason);
        },
      });
      options.push({ text: '从头开始', hint: '胜败乃常事，我要重来夺回一切', onSelect: () => location.reload() });
    } else {
      options.push({ text: '从头开始', primary: !classroomCheckpoint, onSelect: () => location.reload() });
    }
    const tail = savedCheckpoint ? `存档点：${savedCheckpoint.name}` :
      classroomCheckpoint ? '存档点：教室后门' : '还没有存档。';
    showEnding(`${reason}\n\n${tail}`, options);
  }
  // 所有"被抓"统一走这里排队，下一帧进 die()。
  // 原来排队后是 recover()（拎回座位继续），现在被抓就是死 ——
  // 唯一的活路是回存档点，而且那也得玩家自己去厕所按过 F。
  let pendingRecovery = null;
  function caught(reason) {
    pendingRecovery ??= reason;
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
    onWin: (route) => win(route), onCaught: caught,
    onNoise: () => sound.cue('gate'), onStep: () => sound.cue('patrol'),
    // 搜捕期间躲好（隔间门关上 / 钻进垃圾桶）他就看不见人。
    isHidden: () => hidden,
    // 翻器材室留下的痕迹要真的进全局可疑度（以前只记在 backwall-route 自己的
    // 局部变量里，翻到 100% 也不触发搜捕 —— 用户报的就是这个 bug）。
    onHeat: (amount) => addHeatAmount(amount),
    // 搜索黄区里没松手：出声。巡查老师当场警觉 + 全局可疑度多记一点。
    // 完美搜索（黄区都松了手）只按 spots[i].heat 记；响一声才额外加 RACKET_HEAT。
    onRacket: (label, extra = 0, heard = true) => {
      sound.cue('alert');
      if (extra > 0) {
        addHeatAmount(extra);
        notify(heard
          ? `叮叮当当 —— ${label}里的东西被你撞响了。老师朝这边看过来。`
          : `叮叮当当 —— ${label}里的东西被你撞响了。这地方离老师很远，没人听见。`);
      } else {
        notify(heard
          ? `又一声 —— ${label}里的东西被你撞响了。老师朝这边看过来。`
          : `又一声 —— ${label}里的东西被你撞响了。还是没人听见。`);
      }
    },
  });
  interactables.push(...backwallRoute.interactables);
  const sportsTeacherBehavior = createSportsTeacher({
    world, teacher: sportsTeacher, player, sports, showDialogue, onCue: notify,
    onHeat: (amount) => addHeatAmount(amount),
    // 全校搜捕期间他会离岗追人，抓到即死。
    onCaught: caught,
    isHidden: () => hidden,
    inventory,
  });
  // 食堂阿姨：平时不追人，看见就喊一句 + 加一小截可疑度，每 45 秒进后厨 12 秒。
  // 传 world + kitchenDoor 是为了让她自己用 A* 走进后厨（门由导航在她走到门边时推开），
  // 而不是原来那种"到点直接传送进去、12 秒后再传送回来"。
  // onCaught：全校搜捕期间她也出食堂追人，抓到即死。
  const canteenLadyBehavior = createCanteenLady({
    world, lady: canteenLady, player, notify,
    kitchenDoor: campus.canteenKitchenDoor,
    inventory,
    showDialogue,
    dialogueOpen: () => !!dialogue,
    onHeat: (amount) => addHeatAmount(amount),
    onCaught: caught,
    isHidden: () => hidden,
  });
  // 一楼教导主任：和楼上那位共用同一份行为，但换楼层 / 换巡逻范围 / 没有观察窗。
  // classroomStarts 传空数组：一楼三间教室全锁着，玩家根本进不去，
  // 所以"你一进教室他就放弃"这条退路不存在 —— 他只在走廊里管人。
  // bandZ1/bandZ2 = 0~20：他站的是底层前廊，正前方就是整个广场。
  // 三楼那位只看得见外廊那一条（-1.0~3.9），一楼这位要看得见玩家从广场上走过，
  // 所以索敌带一路放到 z=20（广场尽头、花圃前沿）。
  // cone 传 -0.5（≈±120°）：一楼这位必须覆盖整个广场带，而广场在巡逻方向的正侧方
  // （约 90°）。原来的 -0.25（≈±104°）只有玩家正好落在侧前方时才看得见，玩家从广场
  // 西侧、或者主任刚走过他身后时就会整个隐形 —— 用户报的"一楼只认 z=3~0 走廊那一小条"。
  // -0.5 覆盖到侧后方：正侧方（90°）稳进视野，只有真正在背后（>120°）才有盲区。
  // 试过 -1（等于关掉朝向判定、360° 全向），太严、背后完全没有安全感，退回 ±120°。
  // 视距（站 22 / 蹲 6.5）仍然生效，所以"蹲着从广场远端绕过去"依旧安全。
  const floorDirectorBehavior = createDirectorBehavior({
    world, level, player, director: floorDirector, inventory, showDialogue,
    endGame: caught, onCue: notify, onFade: fadeText, onPursuit: directorPursuit, onHeat: (amount) => addHeatAmount(amount),
    isHidden: () => hidden,
    floor: 0, west: -25.23, east: 16.83, patrolZ: 0.54,
    windows: [], classroomStarts: [], random: worldRandom,
    bandZ1: 0, bandZ2: 20, cone: -0.5,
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

  // 办公桌抽屉：按 F 开始，空格把指针停在黄区。
  // deskSpots     两个抽屉的交互点（school.js 的 office-desk-0/1）
  // slipDesk      请假条藏在哪个抽屉（开局随机）
  // deskOpened    哪些抽屉已经被翻开了
  // deskTarget    当前正在翻的抽屉下标
  const deskSpots = level.interactables.filter(item => item.type === 'deskSearch');
  const slipDesk = deskSpots.length ? Math.floor(worldRandom() * deskSpots.length) : -1;
  const deskOpened = new Set();
  let deskTarget = null;
  let deskProgress = 0;
  let deskWindow = null;
  let deskDirection = 1;
  const DESK_SECONDS = 1.45;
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
      R.camera.rotation.order = 'YXZ';
      R.camera.rotation.set(player.pitch, player.yaw, 0);
      R.camera.position.set(player.body.pos.x, player.body.pos.y + player.eyeH, player.body.pos.z);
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
      if (officeFailed && !officeThoughtShown && !zhangsanMet &&
          !inventory.has('leave-slip-blank') && !inventory.has('leave-slip')) {
        officeThoughtShown = true;
        fadeText('没招了，去看看张三那边还有没有什么办法。');
      } else {
        notify(escort.line || '老师：先出去，等我批完这几份。');
      }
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
    deskProgress = 0;
    deskDirection = 1;
    const start = 0.22 + worldRandom() * 0.44;
    deskWindow = { start, end: start + 0.23 };
  }

  function deskInWindow() {
    return deskTarget !== null && deskProgress >= deskWindow.start && deskProgress <= deskWindow.end;
  }

  function stopDeskSearch() {
    const spot = deskSpots[deskTarget];
    if (!spot) return;
    const success = deskInWindow();
    deskTarget = null;
    if (!spot.isNearby(player) || officeSealed || officeEscort) return;
    if (success) openDesk(spot);
    else {
      flashText(bumpEl, '哐！');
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

  function updateDeskSearch(dt) {
    if (deskTarget === null) return;
    if (pendingRecovery || dialogue || officeEscort || officeSealed || player.climbing ||
        !deskSpots[deskTarget].isNearby(player)) {
      deskTarget = null;
      return;
    }
    const next = deskProgress + deskDirection * dt / DESK_SECONDS;
    if (next > 1 || next < 0) deskDirection *= -1;
    deskProgress = next > 1 ? 2 - next : next < 0 ? -next : next;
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
    sound.cue('success');
    const seconds = Math.floor(elapsedPlay);
    const time = `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, '0')} 秒`;
    const memory = route === '正门' ? '你拿着请假条走出去的样子，像是来办正事的。' : '鞋底沾了点草屑，教室里还没下课。';
    endGame(`成功逃离 · ${route}\n${time}　主任盘问 ${questions} 次　躲进隔间 ${hidingVisits} 次\n被抓 ${recoveries} 次\n${memory}`);
  }

  function gateUnderPursuit() {
    const pursuing = state => ['alerting', 'chasing', 'searching'].includes(state.mode);
    return raid > 0 || pursuing(directorBehavior.getState()) || pursuing(floorDirectorBehavior.getState()) ||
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

  window.addEventListener('keydown', e => {
    if (map.isOpen()) {
      if (e.code === 'KeyM' && !e.repeat) { map.close(); lockPointer(); e.preventDefault(); }
      return;
    }
    if (dialogue || ended || waitingToResume) return;
    if (e.code === 'KeyM' && !e.repeat) { map.toggle(); if (!map.isOpen()) lockPointer(); e.preventDefault(); }
    if (keys[e.code]) { input[keys[e.code]] = true; e.preventDefault(); }
    if (e.code === 'Space' && !e.repeat) {
      if (deskTarget !== null) stopDeskSearch();
      else input.jump = true;
      e.preventDefault();
    }
    if (e.code === 'KeyF') {
      input.holdInteract = true;
      if (!e.repeat) input.interact = true;
      e.preventDefault();
    }
    if (/^Digit[1-8]$/.test(e.code) && !e.repeat) { inventory.select(Number(e.code.slice(5)) - 1); e.preventDefault(); }
    // G 扔掉手持道具（用户要求「按g可以把手持物品扔在地上」）。
    // 只处理"能扔"的两样：废椅子、钳子。试卷和请假条是任务道具，扔了会卡关，
    // 所以不响应 —— 与其让玩家扔掉关键证据再找不到，不如干脆不给扔。
    if (e.code === 'KeyG' && !e.repeat) { dropHeldItem(); e.preventDefault(); }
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

  let hallwayPhase = legacyDebug ? 'complete' : 'waiting';
  let touchingDesk = false;
  const rearThreshold = new THREE.Vector3(level.opening.rearDoor.x, level.opening.rearDoor.floorY, 1.27);
  const checkpointMarker = new THREE.Mesh(
    new THREE.TorusGeometry(0.49, 0.045, 8, 28),
    makeInkMaterial({ ink: INK.ORANGE, fill: true }),
  );
  checkpointMarker.rotation.x = -Math.PI / 2;
  checkpointMarker.position.copy(rearThreshold).y += 0.06;
  checkpointMarker.visible = false;
  R.scene.add(checkpointMarker);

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
    if (rearWallKnown) markers.push({
      id: 'back-wall', x: campus.lowWallSpot.x, z: campus.lowWallSpot.z, label: '翻墙点', color: '#d89e25',
    });
    else if (friendIntel === 'back') markers.push({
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
    target = null;
    if (started) {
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
      const p = player.body.pos;
      if (!target && officeDoor.locked && Math.abs(p.y - officeExit.y) < 1 &&
          Math.abs(p.x - officeExit.x) < 0.8 && p.z >= officeExit.z - 0.8 && p.z < level.officeBounds.z1) {
        target = officeDoor;
      }
    }
    highlight.visible = !!target && target.type !== 'climb';
    if (highlight.visible) { highlight.setFromObject(target.mesh); highlight.update(); }
    const heldHint = legacyDebug ? '' : opening.heldHint(target);
    interaction.textContent = heldHint || (target ? (target.type === 'person' ? target.label : `F  ${target.label}`) : '');
    const held = inventory.selectedItem();
    const itemHint = held && {
      'math-paper': '考得还不错的试卷，上面有笔记。',
      'opening-draft-paper': '按 F 写入东西',
      'opening-note': inOpening() ? '瞄准后门边的朋友，按 F 投递' : '瞄准空处，按 F 投掷以转移注意',
    }[held.id];
    const hintEl = document.getElementById('held-item');
    const hint = inventory.has('chair') ? '废椅子 · 按 G 放下' : itemHint ? `${held.name} · ${itemHint}` : '';
    if (hintEl && hintEl.textContent !== hint) hintEl.textContent = hint;
  }

  function updateCoordinates() {
    const p = player.body.pos;
    coordinates.textContent = performance.now() < copyStatusUntil ? copyStatus : `世界坐标  X ${p.x.toFixed(2)}  Y ${p.y.toFixed(2)}  Z ${p.z.toFixed(2)}`;
  }
  function beginPlay() {
    sound.resume();
    sound.cue('bell');
    started = true;
    waitingToResume = false;
    start.classList.add('hide');
    lockPointer();
  }
  start.addEventListener('click', beginPlay);
  canvas.addEventListener('mousedown', () => {
    if (started && document.pointerLockElement !== canvas) lockPointer();
  });
  if (waitingToResume) {
    start.querySelector('h1').textContent = '已回到教室后门';
    start.querySelector('p').textContent = '点击继续';
  } else if (qs.has('test') || qs.has('autostart') || resumeCheckpoint) {
    started = true;
    start.classList.add('hide');
  }
  // 截图用：?test&raid=1 开局就进搜捕，方便拍"橙色光束指示"。
  // 注意 RAID_TIME 是 const，声明在下面（:1393 附近），这里直接调 startRaid()
  // 会抛 "Cannot access 'RAID_TIME' before initialization"。所以只置个标记，
  // 由第一次 tick 去触发。
  //
  // 【必须挂在 ?test 下面】第一版写成 `qs.get('raid') === '1'`，没限制在调试模式里，
  // 结果正常开局只要 URL 带 raid=1 就一进门全校搜捕（用户踩到了，以为是 bug）。
  let raidOnStart = qs.has('test') && qs.get('raid') === '1';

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

  // 按 F 钻桶 / 出桶。返回 true 表示这次按键被消费掉了。
  function useBin(bin) {
    if (player.hiddenIn) {
      const wasIn = player.hiddenIn;
      player.leaveBin();
      wasIn.occupied = false;
      inBin = null;
      hidden = false;
      sound.cue('paper');
      notify(`从${wasIn.name}的垃圾桶里爬出来。`);
      return true;
    }
    if (bin.used) {
      notify('这个垃圾桶已经躲过了 —— 盖子敞着，藏不住人。');
      return true;
    }
    if (!player.enterBin(bin)) return false;
    bin.used = true;
    bin.occupied = true;
    // 用过就掀盖：把盖子抬起来并歪一点，从外面一眼能看出这桶不能用了。
    bin.marker.visible = false;
    inBin = bin;
    hidden = true;
    hidingVisits++;
    sound.cue('paper');
    notify(`躲进${bin.name}的垃圾桶。按 F 爬出来。`);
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
      const usable = !bin.used && !player.hiddenIn;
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

  // 存档：只在厕所里的存档点按 F 触发。
  // 原来的 updateCheckpoint 会在"走出教室后门""走到一楼"时自动写检查点，
  // 那是"死亡必被救"的设计，玩家没有压力。现在全部删掉，改成手动存档。
  function saveHere(spot) {
    const p = player.body.pos;
    savedCheckpoint = {
      name: spot.label.replace(/^存档（|）$/g, '') || `${spot.floor + 1} 楼厕所`,
      position: new THREE.Vector3(p.x, p.y, p.z),
      yaw: player.yaw,
      floor: spot.floor,
    };
    sound.cue('bell');
    notify(`已存档：${savedCheckpoint.name}。被抓后可以回到这里，也可以选择从头开始。`);
    return true;
  }

  function updateObjective() {
    if (hallwayPhase === 'complete') {
      const { toiletSupervising, toiletSupervisionPursuit } = directorBehavior.getState();
      const title = zhangsanMet || toiletSupervising || toiletSupervisionPursuit ? '' : '短暂自由';
      if (objectiveEl.textContent !== title) objectiveEl.textContent = title;
      return;
    }
    const p = player.body.pos;
    let text;
    if (hallwayPhase === 'waiting' && !inOpening()) {
      text = '目标：踩进后门外的橙色存档圈';
    } else if (hallwayPhase === 'active') {
      text = '目标：避开主任，穿过三楼走廊\n从前门附近向东去厕所、连廊或东侧楼梯。教室能躲开主任的追问。';
    } else if (player.sitting || (p.y > 6 && p.z < 0 && p.x < 14)) {
      text = '目标：离开教室\n留意老师的朝向。自己的课桌里还有东西可以拿。';
    }
    else if (p.y > 6) text = inventory.has('leave-slip') ? '目标：带着请假条下楼\n从东西两侧楼梯到一楼，再去南墙正门。' : inventory.has('leave-slip-blank') ? '目标：把请假条签了\n操场东北角有堂体育课，队伍里有个熟人 —— 买包辣条换他签个字。' : '目标：选一条逃学路线\n正门：东侧连廊办公室拿请假条\n后墙·狗洞：器材室翻箱倒柜找钳子（11 处容器随机）\n后墙·翻墙：食堂二楼搬椅子去西墙缺口\n按 M 看地图';
    else if (inventory.has('leave-slip')) text = '目标：正门逃学\n去南墙大门，向门卫出示请假条。\n等他开门后，真正走出校园。';
    else if (inventory.has('leave-slip-blank')) text = '目标：把请假条签了\n操场东北角那堂体育课，队伍里有个熟人。\n先去小卖部买包辣条，再按 F 混进队伍。';
    else if (inventory.has('pliers') && !routeState.wireOpened) text = '目标：后墙·狗洞\n去北墙橙色标记的狗洞，按住 F 剪铁网。\n剪开后再按住 C 蹲着钻出去。';
    else if (inventory.has('chair') || routeState.carried || routeState.placed) text = '目标：后墙·翻墙\n把椅子搬到食堂西侧无栏杆缺口。\n观察实体巡查老师，F 放椅子，再按 F 翻越。';
    else text = '目标：选择出口\n正门需要办公室请假条。\n后墙·狗洞需要器材室翻出来的钳子（11 处容器随机藏）。\n后墙·翻墙需要食堂二楼废椅子。\n按 M 查看地图。';
    if (objectiveEl.textContent !== text) objectiveEl.textContent = text;
  }

  function recover(reason) {
    if (!savedCheckpoint) return;   // 没存档就没得回，只能从头开始
    recoveries++;
    ended = null;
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
    hidden = false;
    recoveryGrace = 5;
    // 回档 = 这一轮翻篇：搜捕结束，可疑度砍一半（不是清零，
    // 免得玩家靠"故意被抓"来洗白）。
    raid = 0;
    heat = Math.min(heat, HEAT_MAX * 0.5);
    lastDirectorMode = '';
    lastBackwallWarning = false;
    lastOfficeSeen = false;
    player.teleport(savedCheckpoint.position, savedCheckpoint.yaw);
    notify(`${reason}\n回到${savedCheckpoint.name}，道具和椅子状态保留。`);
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
    bumpDesk: 1.5,        // 撞课桌 peng！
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
    floorDirectorBehavior.alarm(true, RAID_TIME);
    backwallRoute.raid(true, RAID_TIME);
    sportsTeacherBehavior.raid(true, RAID_TIME);
    canteenLadyBehavior.raid(true, RAID_TIME);
    // 队伍立刻解散、玩家从格子里放出来 —— 否则玩家站在队伍里能靠搜捕白嫖安全。
    peClassBehavior.onRaidStart();
    sound.cue('alert');
    notify('广播：所有老师注意，你们的教资要飞了。');
    notify('此刻你就是全场焦点，奋力跑吧');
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
    if (legacyDebug && directorMode === 'chasing' && lastDirectorMode !== 'chasing') addHeat('directorChase');
    if (routeState.warning && !lastBackwallWarning) addHeat('backwallAlert');
    if (officeSeen && !lastOfficeSeen) addHeat('officeSeen');
    // 器材室每翻完一处的可疑度，现在由 backwall-route.js 通过 onHeat 直接记账
    // （每处 heat 不同：2~6）。这里原来还有一段 addHeat('searchSpot') 兜底，
    // 结果是每处双份（实测翻完一处涨 7 = 4 + 3）—— 已经删掉。
    const openedSpots = routeState.openedSpots || 0;
    lastOpenedSpots = openedSpots;
    lastDirectorMode = directorMode;
    lastBackwallWarning = !!routeState.warning;
    lastOfficeSeen = officeSeen;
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
        floorDirectorBehavior.goHome();
        backwallRoute.goHome();
        sportsTeacherBehavior.goHome();
        canteenLadyBehavior.goHome();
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
    if (officeAttention > 0) { status = '办公室老师起疑 · 蹲下或应答'; levelOfRisk = officeAttention / 1.75; }
    if (routeState.warning) { status = '巡查老师发现了你 · 切断视线'; levelOfRisk = 0.65; }
    if (['alerting', 'warning'].includes(classroomMode) || ['alerting'].includes(directorMode)) { status = '有人起疑 · 现在还能补救'; levelOfRisk = 0.55; }
    if (['chasing', 'searching'].includes(classroomMode) || ['chasing', 'searching'].includes(directorMode)) { status = '被盯上了！找遮挡或回教室'; levelOfRisk = 0.9; }
    // 老师正在攒注意值（还没满）：给个明确提示，玩家能看见自己快被发现了。
    if (cs.notice >= 60 && !['chasing', 'searching'].includes(classroomMode)) { status = '老师注意到你了 · 蹲下或回座位'; levelOfRisk = Math.max(levelOfRisk, 0.4); }
    if (recoveryGrace > 0 && savedCheckpoint) { status = `回到${savedCheckpoint.name} · 5 秒缓冲`; levelOfRisk = 0; }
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

  function captureClassroomCheckpoint() {
    classroomCheckpoint = {
      version: 1, seed, elapsedPlay, opening: opening.getState(), inventory: inventory.getState(),
      hallway: true, hallwayPhase, friendToilet: friendToilet.getState(), hallwayGate: level.hallwayGate?.getState(),
      intel: { friendIntel, zhangsanKnown, zhangsanMet, fallbackUsed, rearWallKnown, dogHoleKnown },
      levelFour: { zhangsan: peClassBehavior.serialize(), officeFailed, officeThoughtShown, rearHelpReady, rearHelpUsed },
      directorPursuitShown,
      player: { position: player.body.pos.toArray(), velocity: player.body.vel.toArray(),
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
    directorPursuitShown = resumeCheckpoint.directorPursuitShown ?? false;
    if (resumeCheckpoint.levelFour) {
      ({ officeFailed, officeThoughtShown, rearHelpReady, rearHelpUsed = false } = resumeCheckpoint.levelFour);
      peClassBehavior.restore(resumeCheckpoint.levelFour.zhangsan);
    }
    const saved = resumeCheckpoint.player;
    player.teleport(new THREE.Vector3().fromArray(saved.position), saved.yaw);
    player.body.vel.fromArray(saved.velocity);
    player.body.height = saved.height;
    player.body.onGround = saved.onGround;
    const { pitch, startYaw, crouching, eyeH, bobT, jumpBuf, jumpNoiseT, wasAirborne } = saved;
    Object.assign(player, { pitch, startYaw, crouching, eyeH, bobT, jumpBuf, jumpNoiseT, wasAirborne });
    R.camera.position.copy(player.eye);
    R.camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    elapsedPlay = resumeCheckpoint.elapsedPlay;
    notify('已回到教室后门 · 点击画面继续');
  }

  function updateOpeningActors(dt, before, teacherControlled = true) {
    const hitDesk = player.hitClassroomDesk;
    if (hitDesk && !touchingDesk && teacherControlled) {
      flashText(bumpEl, 'peng！');
      opening.bump();
    }
    touchingDesk = hitDesk;
    opening.update(dt, before, { teacherControlled });
    friendToilet.update(dt, opening.friendReleased);
  }

  function updateHallway() {
    const p = player.body.pos;
    if (checkpointMarker.visible && Math.abs(p.y - rearThreshold.y) < 0.7 &&
        Math.hypot(p.x - rearThreshold.x, p.z - rearThreshold.z) <= 0.6) {
      if (hallwayPhase === 'waiting') hallwayPhase = 'active';
      checkpointMarker.visible = false;
      captureClassroomCheckpoint();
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
  function step(dt, t, elapsed = dt) {
    // 重置寻路配额：这一帧最多允许两个 NPC 真正跑 A*，其余的沿用上一帧路径。
    // 不这么做的话，搜捕触发那一帧六个 NPC 同时进 chasing，实测卡 43ms。
    beginNavigationFrame();
    if (map.isOpen()) {
      map.update();
      R.render(t, { hurt: 0, flash: 0, lowHp: 0 });
      input.mouseDX = 0;
      input.mouseDY = 0;
      return;
    }
    if (waitingToResume) {
      R.render(t, { hurt: 0, flash: 0, lowHp: 0 });
      return;
    }
    const openingFrame = inOpening();
    if (started && !dialogue && !ended && openingFrame) {
      elapsedPlay += elapsed;
      previousPosition.copy(player.body.pos);
      opening.preparePlayerMovement(previousPosition);
      if (!opening.playerLocked) player.update(dt, input);
      sound.update(dt, player.body.onGround && !player.sitting ? Math.hypot(player.body.vel.x, player.body.vel.z) : 0, input.run);
      updateOpeningActors(dt, previousPosition);
      if (!pendingRecovery) directorBehavior.update(dt);
      objectiveEl.textContent = '目标：从教室后门溜出去';
      if (!inOpening()) updateObjective();
    }
    const atHallwayEntry = !openingFrame && hallwayPhase === 'waiting';
    if (started && !dialogue && !ended && atHallwayEntry) {
      elapsedPlay += elapsed;
      previousPosition.copy(player.body.pos);
      opening.preparePlayerMovement(previousPosition);
      player.update(dt, input);
      updateOpeningActors(dt, previousPosition);
      sound.update(dt, player.body.onGround ? Math.hypot(player.body.vel.x, player.body.vel.z) : 0, input.run);
      updateHallway();
      if (!pendingRecovery) directorBehavior.update(dt);
      updateObjective();
    }
    if (started && !dialogue && !ended && !openingFrame && !atHallwayEntry) {
      elapsedPlay += elapsed;
      previousPosition.copy(player.body.pos);
      // 身上扛着废椅子 → 移速降低（player.js 的 CARRY_SLOW）。
      // 必须在 player.update 之前同步，否则这一帧的降速会晚一帧生效。
      player.carrying = inventory.has('chair');
      if (officeEscort) updateOfficeEscort(dt);
      else player.update(dt, input);
      if (!legacyDebug) updateOpeningActors(dt, previousPosition, raid <= 0);
      sound.update(dt, player.body.onGround && !player.sitting && !player.climbing ? Math.hypot(player.body.vel.x, player.body.vel.z) : 0, input.run);
      inventory.update(dt);
      sports.update(dt);
      updateHiding();
      updateBinMarkers(dt);
      bumpCooldown = Math.max(0, bumpCooldown - elapsed);
      const p = player.body.pos, room = level.classroom;
      const inRoom = p.x > room.x1 && p.x < room.x2 && p.z > room.z1 && p.z < room.z2 && Math.abs(p.y - room.floor * level.fh) < 2;
      // 只要离开过教室一次，可疑值就不再享受 99 封顶的保护。
      if (!inRoom) everLeftClassroom = true;
      if (legacyDebug && inRoom && player.body.hitWall && bumpCooldown <= 0) {
        // 排除自己那张桌子：玩家一起身、稍微挪一下就会蹭到自己的桌沿，
        // 原来判定只按"离任意课桌够近"，于是自己座位上动不动就 peng！一声
        // 加可疑度 + 惊动老师。自己的桌子不该发出任何动静。
        const nearDesk = level.desks.some(d => {
          if (Math.abs(d.x - ownDeskX) < 0.3 && Math.abs(d.z - ownDeskZ) < 0.3) return false;
          return Math.abs(p.x - d.x) < 0.39 + 0.34 + 0.12 && Math.abs(p.z - d.z) < 0.62 + 0.34 + 0.12;
        });
        if (nearDesk) { bumpCooldown = 0.6; flashText(bumpEl, 'peng！'); classroom.bump(); addHeat('bumpDesk'); }
      }
      const wall = campus.lowWallSpot;
      if (rearHelpReady && raid <= 0 && Math.abs(p.y - wall.y) < 1.4 &&
          Math.hypot(p.x - wall.x, p.z - wall.z) < 8 && backwallRoute.openObservationWindow()) {
        rearHelpReady = false;
        rearHelpUsed = true;
        fadeText('巡查老师转开了，趁现在看看墙边。');
      }
      routeState = backwallRoute.update(dt, input.holdInteract && !officeEscort);
      if (!pendingRecovery && !officeEscort) updateOffice(dt);
      updateDeskSearch(dt);
      // 搜捕期间无视 dialogue：玩家在操场被体育老师拦住问话时触发搜捕，
      // 如果还按 !dialogue 卡着，六个 NPC 会全部冻在原地（实测 raidT 已经是 20
      // 但体育老师 mode 仍是 asking、位置一动不动，玩家站在操场永远抓不到）。
      const raiding = raid > 0;
      if (!pendingRecovery && (raiding || (legacyDebug && !dialogue)) && recoveryGrace <= 0) classroom.update(dt);
      if (!pendingRecovery && (raiding || !dialogue) && !officeEscort && recoveryGrace <= 0) directorBehavior.update(dt);
      if (!pendingRecovery && (raiding || !dialogue) && !officeEscort) sportsTeacherBehavior.update(dt);
      if (!pendingRecovery && (raiding || !dialogue) && !officeEscort) canteenLadyBehavior.update(dt);
      if (!pendingRecovery && (raiding || !dialogue) && !officeEscort && recoveryGrace <= 0) floorDirectorBehavior.update(dt);
      // 体育课：队伍状态机（观察 / 报数 / 解散）。
      // 搜捕时也要跑 —— 它要负责把队伍解散、把玩家从格子里放出来。
      if (!pendingRecovery && !officeEscort) peClassBehavior.update(dt);
      if (!pendingRecovery && !dialogue) updateGuard(dt);
      routeProgressEl.textContent = routeState.label || '';
      const deskSearching = deskTarget !== null;
      searchEl.classList.toggle('desk-timing', deskSearching);
      const searching = deskSearching || !!routeState.searching;
      searchEl.classList.toggle('on', searching);
      if (searching) {
        const progress = deskSearching ? deskProgress : (routeState.searchProgress || 0);
        const danger = deskSearching ? deskWindow : routeState.searchDanger;
        const inDangerNow = !deskSearching && !!routeState.searchInDanger;
        const pct = Math.round(progress * 100);
        searchLab.textContent = deskSearching
          ? '指针进入黄区时按空格'
          : `翻找${routeState.searchSpot} ${pct}%`;
        searchFill.style.width = deskSearching ? '0%' : `${pct}%`;
        // 游标：一条黑竖线跟着白条前沿走，标出"现在搜到哪儿了"。
        // 白条只给长度，游标给刻度 —— 在黄区里判断"还能按多久"要看这条线。
        searchCursorEl.style.left = `${pct}%`;
        searchCursorEl.style.opacity = '1';
        // 黄色危险区：画在条子底层，白条压在上面推进。
        // 踩进黄区还没松手 → 整条闪一下并提示"松手"，这是这个机制唯一的提示。
        if (danger) {
          searchDangerEl.style.left = `${Math.round(danger.start * 100)}%`;
          searchDangerEl.style.width = `${Math.round((danger.end - danger.start) * 100)}%`;
        }
        searchEl.classList.toggle('warn', inDangerNow);
        if (inDangerNow) {
          searchLab.textContent = `松手！${routeState.searchSpot} ${pct}%`;
        }
      } else {
        searchEl.classList.remove('warn');
        searchCursorEl.style.opacity = '0';
      }
      if (!pendingRecovery && !dialogue && !ended) updateHallway();
      maybeStairFallback();
      updateObjective();
      updateStatus(dt);
    }
    updateTarget();
    if (started && !dialogue && !ended && !pendingRecovery && !officeEscort && !player.climbing && input.interact) {
      // 存档点走单独分支：它不"改变世界"，只记下玩家站的位置。
      if (openingFrame) {
        if (opening.active && !opening.interact(target) && target?.type === 'seat') target.interact(player);
      } else if (target === level.hallwayGate && target) {
        target.interact(player, fadeText);
      } else if (!legacyDebug && (opening.prioritizesHeldInteraction(target) || target === level.opening.book || target === level.opening.desk)) {
        opening.interact(target);
      } else if (target?.type === 'save') {
        saveHere(target);
      } else if (target?.type === 'bin') {
        // 钻进 / 爬出垃圾桶（一次性，见 useBin）
        useBin(target.bin);
      } else if (target?.type === 'deskSearch') {
        startDeskSearch(target);
      } else if (target?.type === 'buy') {
        if (inventory.has('cola')) {
          speak('小卖部阿姨', '你兜里已经有一瓶了。');
        } else if (!inventory.add('cola', '可乐')) {
          speak('小卖部阿姨', '你没地方装了。');
        }
      } else if (target?.interact) {
        const changed = target.interact(player);
        if (changed && target.type === 'item') sound.cue('paper');
      } else sports.action();
      updateTarget();
    }
    input.interact = false;
    if (pendingRecovery && !ended) die(pendingRecovery);
    updateCoordinates();
    R.render(t, { hurt: 0, flash: 0, lowHp: 0 });
    input.mouseDX = 0;
    input.mouseDY = 0;
  }
  updateCoordinates();
  let last = performance.now();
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
      sports: sports.getState(), sportsTeacher: sportsTeacherBehavior.getState(),
      canteenLady: canteenLadyBehavior.getState(), floorDirector: floorDirectorBehavior.getState(),
      office: { locked: officeSealed, escorting: !!officeEscort, attention: officeAttention,
        noise: officeNoise, listening: officeListen > 0,
        visits: officeVisits, reentryPending: officeReentryPending, slipGiven: officeSlipGiven,
        bookBumps: officeBookBumps, complained: officeComplained, grace: officeGrace,
        deskRacket: officeDeskRacket, deskRetry: officeDeskRetry,
        deskTarget: deskTarget === null ? -1 : deskTarget, deskProgress,
        deskDanger: deskWindow, deskInDanger: deskInWindow(),
        deskOpened: [...deskOpened], slipDesk, deskSeconds: DESK_SECONDS },
      route: { ...routeState, checkpoint: savedCheckpoint?.name ?? (classroomCheckpoint ? '教室后门' : '未存档'), recoveries, questions, hidingVisits, gateOpen, gateChecking: gateCheck > 0, hidden, objective: objectiveEl.textContent },
      dialogue: dialogue ? { speaker: dialogue.speaker, text: dialogue.text, options: dialogue.options.map(o => o.text),
        disabledOptions: dialogue.options.flatMap((option, index) => option.disabled ? [index] : []) } : null,
      player: { position: player.body.pos.toArray(), velocity: player.body.vel.toArray(), yaw: player.yaw,
        pitch: player.pitch, crouching: player.crouching, sitting: player.sitting, pinned: !!player.pinned,
        // noiseRadius 是 NPC 听觉的唯一输入（见 src/player.js）。暴露出来才能验证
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
    },
    // 测试钩子：直接触发全校搜捕。搜捕只能由 heat 涨满触发，
    // 而 heat 又只能靠事件累积（撞桌子一次才 1.5），跑一个探针要几十秒。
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
    getCheckpoint: () => structuredClone(classroomCheckpoint),
    } : {}),
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const resumeCheckpoint = takeClassroomCheckpoint(window);
  createGame({ document, window, location, performance, requestAnimationFrame, resumeCheckpoint, resumeNeedsClick: true }).run();
}
