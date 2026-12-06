import * as THREE from '../../vendor/three/three.module.js';

const BROOM_ID = 'broom';
const LANDING = { x1: 26, x2: 32, z1: -4.6, z2: -2.8, y: 2 };
const LOWER_FLIGHT = { x1: 26, x2: 29, z1: -2.8, z2: 0.8 };
const STUDENTS_CENTER = new THREE.Vector3(5.29, 0.06, 9.86);
const TEACHER_VIEW = { x1: 21.5, x2: 26, z1: 1.1, z2: 13, range: 8.5 };
const FALL_INTERVAL = 0.09;
const FALL_DURATION = 0.36;
const FALL_ANGLE = Math.PI / 2 - 0.035;
const FALL_CLEARANCE = 0.06;
const LIFT_INTERVAL = 5;
const LIFT_DURATION = 2.4;
const HOLD_OFFSET = new THREE.Vector3(0.43, -1.05, -0.9);
const HOLD_ROTATION = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.28, 0, -0.24));

export function createDuty({ area, player, world, inventory, showDialogue, fadeText, caught,
  isHidden = () => false, isHandsBusy = () => false }) {
  const { brooms, sign, teacherEye, heldBroom, helper } = area;
  const upright = brooms.map(broom => broom.rotation.x);
  const parentRotation = new THREE.Quaternion();
  let elapsed = null;
  let nextLift = LIFT_INTERVAL;
  let lifting = -1;
  let lifted = brooms.map(() => false);
  let helped = false;
  let taken = -1;
  let studentTalked = false;
  let learnedDisguise = false;
  let leftDutyArea = false;
  let teacherState = 1;
  let studentsNoticed = false;
  let dialogueVersion = 0;

  function holdingBroom() {
    return inventory.selectedItem()?.id === BROOM_ID && !isHandsBusy();
  }

  function syncBrooms() {
    brooms.forEach((broom, index) => {
      if (index !== lifting) {
        const progress = elapsed === null || lifted[index] ? 0 :
          THREE.MathUtils.clamp((elapsed - index * FALL_INTERVAL) / FALL_DURATION, 0, 1);
        broom.rotation.x = THREE.MathUtils.lerp(upright[index], FALL_ANGLE, progress ** 2);
        broom.position.y = FALL_CLEARANCE * progress ** 2;
      }
      broom.visible = index !== taken;
    });
  }

  function canUseBroom(index) {
    if (elapsed === null || elapsed < index * FALL_INTERVAL + FALL_DURATION || index === taken || index === lifting) return false;
    return !lifted[index] || (taken === -1 && !inventory.has(BROOM_ID));
  }

  function useBroom(index) {
    if (!canUseBroom(index)) return false;
    if (!lifted[index]) {
      lifted[index] = true;
      helped = true;
    } else {
      if (!inventory.add(BROOM_ID, '扫帚')) {
        fadeText('背包满了，腾出一个格子再拿扫帚。');
        return false;
      }
      taken = index;
    }
    syncBrooms();
    syncHeldBroom();
    return true;
  }

  function talk(speaker, text, options) {
    const version = dialogueVersion;
    return showDialogue({ speaker, text, options: options.map(([answer, select]) => ({
      text: answer,
      onSelect() {
        if (version === dialogueVersion) select?.();
      },
    })) });
  }

  const interactables = brooms.map((mesh, index) => ({
    id: `duty-broom-${index}`, type: 'duty', mesh,
    get label() { return lifted[index] ? '拿取扫帚' : '扶起扫帚'; },
    canInteract: () => canUseBroom(index),
    interact: () => useBroom(index),
  }));
  interactables.push({
    id: 'duty-sign', type: 'duty', label: '查看值日公告', mesh: sign,
    interact: () => talk('值日公告', '今天的值日班级是高二（2）班。请带上扫帚，打扫连廊和校园的落叶。', [['关闭']]),
  });

  for (const { group, style, name, line } of area.students) {
    interactables.push({
      id: `duty-student-${style}`, type: 'duty', label: `和${name}对话`, mesh: group,
      interact: () => talk(name, line, [['结束对话']]),
    });
  }

  interactables.push({
    id: 'duty-helper', type: 'duty', label: '和值日生对话', mesh: helper,
    canInteract: () => elapsed !== null && !studentTalked,
    interact: () => {
      if (lifted.every(Boolean)) return startStudentTalk();
      return talk('值日生', '同学帮我一块扶一下好吗', [
        ['好的'],
        ['你自己弄去', () => fadeText('真无情')],
      ]);
    },
  });

  function startStudentTalk() {
    const speaker = '值日生';
    const finish = () => { studentTalked = true; };
    return talk(speaker, '谢谢你哈同学，额....你这是要溜出去吗？', [
      ['是的（告诉他实情）', () => talk(speaker,
        '那你拿一把扫把先，那老师就在外面看着，直接出去不好，假装是值日生吧', [['好诶，谢谢', () => {
          learnedDisguise = true;
          finish();
        }]])],
      ['没有，我就路过（不和他说实话）', () => talk(speaker, '哦哦好的', [['结束对话', finish]])],
    ]);
  }

  function startTeacherTalk() {
    const speaker = '值日老师';
    const fail = (text, reason) => talk(speaker, text, [['继续', () => {
      teacherState = 0;
      caught(reason);
    }]]);
    if (!holdingBroom()) {
      return fail('站住，你是哪个班级的上课时间瞎晃，过来站好！', '被值日老师抓住了');
    }

    function askClass(gradeIndex) {
      const options = ['一班', '二班', '三班'].map((className, classIndex) => [className, () => {
        if (gradeIndex !== 1 || classIndex !== 1) {
          fail('等下？？几班的？诶？你不是值日生？拿着个扫把打算干什么！？过来！', '被拆穿伪装了');
          return;
        }
        talk(speaker, '哦对对，二班哈，你们班的卫生打扫完了就赶紧回教室不要瞎晃哈',
          [['好的老师', () => { teacherState = 2; }]]);
      }]);
      talk(speaker, '几班？', options);
    }

    const grades = ['我是高一...', '我是高二...', '我是高三...'];
    return talk(speaker, '同学你拿着扫把是还没扫完地吗，你们哪个班的来着',
      grades.map((grade, index) => [grade, () => askClass(index)]));
  }

  function teacherSeesPlayer(p) {
    if (p.y < -0.2 || p.y > 2.1 || p.x < TEACHER_VIEW.x1 || p.x > TEACHER_VIEW.x2 ||
        p.z < TEACHER_VIEW.z1 || p.z > TEACHER_VIEW.z2) return false;
    const eye = player.eye;
    const forward = teacherEye.z - eye.z;
    const distance = Math.hypot(eye.x - teacherEye.x, forward);
    if (distance > TEACHER_VIEW.range || forward <= 0 || forward < distance * 0.5 ||
        Math.abs(eye.y - teacherEye.y) > forward * 0.5) return false;
    return world.hasLineOfSight(teacherEye, eye);
  }

  function syncHeldBroom() {
    heldBroom.visible = holdingBroom();
    if (!heldBroom.visible) return;
    const { camera } = player;
    camera.localToWorld(heldBroom.position.copy(HOLD_OFFSET));
    camera.getWorldQuaternion(heldBroom.quaternion);
    if (heldBroom.parent) {
      heldBroom.parent.worldToLocal(heldBroom.position);
      heldBroom.parent.getWorldQuaternion(parentRotation);
      heldBroom.quaternion.premultiply(parentRotation.invert());
    }
    heldBroom.quaternion.multiply(HOLD_ROTATION);
  }

  function update(dt) {
    const p = player.body.pos;
    const onLanding = Math.abs(p.y - LANDING.y) <= 0.04 &&
      p.x >= LANDING.x1 && p.x <= LANDING.x2 && p.z >= LANDING.z1 && p.z <= LANDING.z2;
    const onLowerFlight = p.y > 0.08 && p.y <= LANDING.y + 0.04 &&
      p.x >= LOWER_FLIGHT.x1 && p.x <= LOWER_FLIGHT.x2 && p.z >= LOWER_FLIGHT.z1 && p.z <= LOWER_FLIGHT.z2;
    if (elapsed === null && player.body.onGround && (onLanding || onLowerFlight)) {
      elapsed = 0;
      area.animateHelper('stumble');
      fadeText('哎呀我靠 扫把全倒了');
    } else if (elapsed !== null && lifted.includes(false)) {
      elapsed += dt;
      if (lifting === -1 && elapsed >= nextLift) lifting = lifted.indexOf(false);
      if (lifting !== -1) {
        const progress = THREE.MathUtils.clamp((elapsed - nextLift) / LIFT_DURATION, 0, 1);
        if (progress < 1) {
          const broom = brooms[lifting];
          const raise = THREE.MathUtils.smoothstep(progress, 0.28, 0.72);
          broom.rotation.x = THREE.MathUtils.lerp(FALL_ANGLE, upright[lifting], raise);
          broom.position.y = FALL_CLEARANCE * (1 - raise) + 0.17 * Math.sin(Math.PI * raise);
          area.animateHelper('lift', broom, progress);
        } else {
          lifted[lifting] = true;
          lifting = -1;
          nextLift += LIFT_INTERVAL;
          area.animateHelper(null);
        }
      }
      syncBrooms();
    }

    if (learnedDisguise && p.y < 2.1 && (p.x < TEACHER_VIEW.x1 || p.z > TEACHER_VIEW.z2)) leftDutyArea = true;
    if (isHidden()) return;
    if (teacherState === 1 && teacherSeesPlayer(p)) {
      startTeacherTalk();
      return;
    }
    if (!studentsNoticed && Math.abs(p.y - STUDENTS_CENTER.y) <= 1.2 &&
        Math.hypot(p.x - STUDENTS_CENTER.x, p.z - STUDENTS_CENTER.z) <= 13) {
      studentsNoticed = true;
      fadeText('这是什么啊，我真是在做梦吧...？');
    }
    if (helped && !studentTalked && lifted.every(Boolean) && Math.abs(p.y - helper.position.y) <= 0.7 &&
        Math.hypot(p.x - helper.position.x, p.z - helper.position.z) <= 5.5) startStudentTalk();
  }

  return {
    interactables,
    update,
    updatePresentation(dt) {
      area.update(dt);
      syncHeldBroom();
    },
    get objective() {
      if (leftDutyArea) return '打开地图去找张三打听一点情报吧';
      if (learnedDisguise) return '手上拿着扫把再出去吧';
      if (elapsed !== null && !studentTalked) return '要不要帮值日生扶一下扫把';
      return '';
    },
    get leftAreaWithIntel() { return leftDutyArea; },
    snapshot() {
      return { elapsed, nextLift, lifted: [...lifted], helped, taken, studentTalked, learnedDisguise, leftDutyArea, teacherState, studentsNoticed };
    },
    restore(state) {
      dialogueVersion++;
      elapsed = state?.elapsed ?? null;
      nextLift = state?.nextLift ?? LIFT_INTERVAL;
      lifted = brooms.map((_, index) => state?.lifted?.[index] === true);
      helped = state?.helped ?? false;
      taken = state?.taken ?? -1;
      studentTalked = state?.studentTalked ?? false;
      learnedDisguise = state?.learnedDisguise ?? false;
      leftDutyArea = state?.leftDutyArea ?? false;
      teacherState = state?.teacherState ?? 1;
      studentsNoticed = state?.studentsNoticed ?? false;
      lifting = -1;
      area.animateHelper(null);
      syncBrooms();
      syncHeldBroom();
    },
  };
}
