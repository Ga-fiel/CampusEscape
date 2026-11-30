import * as THREE from '../vendor/three/three.module.js';
import { makeInkMaterial, INK } from './render.js';

const teacherRigs = new WeakMap();

// 教师模型的正面朝向 -Z。
// fill：把外套画成实色（默认不 fill = 纸白 + 该色排线）。深色运动服要用实色，
//       否则整件衣服会读成"浅色纸片"，见 buildSportsTeacher。
// skin：单独给脸一个肤色。不传时脸和外套同色（原来所有老师都是这样）。
export function buildTeacher(scene, { position, ink = INK.RED, rotationY = 0, bald = false, glasses = true, pants = false, fill = false, skin = null } = {}) {
  const mat = makeInkMaterial({ ink, fill });
  const dark = makeInkMaterial({ ink: INK.BLACK });
  const solidDark = pants || bald ? makeInkMaterial({ ink: INK.BLACK, fill: true }) : dark;
  const face = skin === null ? mat : makeInkMaterial({ ink: skin, shadeBias: 0.12 });
  const group = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.90;
  group.add(hips);
  const ball = (parent, r, x, y, z, sx = 1, sy = 1, sz = 1, material = mat) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    parent.add(mesh);
    return mesh;
  };
  const limb = (parent, x, y, z, length, radius, material = mat, endRadius) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    parent.add(pivot);
    if (endRadius !== undefined) {
      // 裤管在膝关节处略微重叠，弯腿时也能相接。
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(radius, endRadius, length + 0.05, 8), material);
      leg.position.y = -length / 2;
      pivot.add(leg);
    } else {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(), new THREE.Vector3(0.012, -length * 0.5, 0.018), new THREE.Vector3(0, -length, 0)
      );
      pivot.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 6, radius, 6, false), material));
    }
    return pivot;
  };
  const box = (parent, w, h, d, x, y, z, material = mat) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  const torso = new THREE.Group();
  hips.add(torso);
  ball(torso, 1, 0, 0.28, 0, 0.27, 0.34, 0.18);
  if (pants) {
    box(hips, 0.45, 0.16, 0.29, 0, 0.01, 0, solidDark);
  } else {
    const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.29, 0.2, 10), mat);
    coat.position.y = 0.02;
    torso.add(coat);
  }
  for (const side of [-1, 1]) {
    const lapel = box(torso, 0.025, 0.2, 0.018, side * 0.055, 0.45, -0.163, dark);
    lapel.rotation.z = side * 0.36;
  }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 0.11, 8), face);
  neck.position.y = 0.59;
  torso.add(neck);

  const head = new THREE.Group();
  head.position.y = 0.72;
  torso.add(head);
  ball(head, 0.24, 0, 0, 0, 1, 1.12, 0.86, face);
  if (bald) {
    // 地中海发带沿头部椭球包住后脑和两侧，露出头顶与额头。
    const hair = new THREE.Mesh(new THREE.SphereGeometry(
      0.248, 8, 3, -Math.PI / 6, Math.PI * 4 / 3, Math.PI * 3 / 8, Math.PI * 3 / 8
    ), solidDark);
    hair.scale.set(1, 1.12, 0.86);
    head.add(hair);
  } else {
    ball(head, 0.22, 0, 0.105, 0.035, 1, 0.57, 0.86, dark);
    ball(head, 0.105, 0, 0.02, 0.205, 1, 0.95, 1, dark);
  }
  for (const side of [-1, 1]) {
    ball(head, 0.013, side * 0.083, 0.035, -0.229, 1, 1, 0.55, dark);
    if (glasses) {
      const lens = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.008, 5, 16), dark);
      lens.position.set(side * 0.083, 0.035, -0.232);
      head.add(lens);
      box(head, 0.09, 0.008, 0.008, side * 0.15, 0.045, -0.192, dark).rotation.y = side * -0.45;
    }
  }
  if (glasses) box(head, 0.05, 0.008, 0.008, 0, 0.04, -0.233, dark);
  ball(head, 0.025, 0, -0.025, -0.235, 1, 1.3, 0.6, face);
  const mouth = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.052, -0.088, -0.218),
    new THREE.Vector3(0, -0.108, -0.228),
    new THREE.Vector3(0.052, -0.088, -0.218)
  ), 5, 0.007, 5, false), dark);
  head.add(mouth);

  const arms = [];
  const forearms = [];
  for (const side of [-1, 1]) {
    const arm = limb(torso, side * 0.265, 0.50, 0, 0.30, 0.045);
    arms.push(arm);
    const fore = limb(arm, 0, -0.30, 0, 0.28, 0.040);
    ball(fore, 0.042, 0, -0.29, 0, 1, 1.1, 0.8);
    forearms.push(fore);
  }
  const book = box(forearms[0], 0.28, 0.36, 0.065, -0.015, -0.25, -0.055, dark);
  book.rotation.set(-0.18, 0.08, -0.12);
  const finger = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 6), mat);
  finger.position.set(0, -0.37, -0.015);
  finger.visible = false;
  forearms[1].add(finger);
  const chalk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.11, 6), dark);
  chalk.position.set(0, -0.315, -0.015);
  forearms[1].add(chalk);

  const thighs = [];
  const shins = [];
  const legMat = pants ? solidDark : mat;
  for (const side of [-1, 1]) {
    const thigh = limb(hips, side * 0.13, 0, 0, 0.44, pants ? 0.105 : 0.058, legMat, pants ? 0.085 : undefined);
    const shin = limb(thigh, 0, -0.44, 0, 0.40, pants ? 0.088 : 0.050, legMat, pants ? 0.075 : undefined);
    ball(shin, 0.09, 0, -0.40, -0.05, 1, 0.55, 1.75, dark);
    thighs.push(thigh);
    shins.push(shin);
  }
  teacherRigs.set(group, { hips, torso, head, arms, forearms, thighs, shins, book, chalk, finger });
  if (position) group.position.copy(position);
  group.rotation.y = rotationY;
  scene.add(group);
  return group;
}

export function setTeacherPointing(group, pointing) {
  const rig = teacherRigs.get(group);
  if (!rig) return;
  rig.arms[1].rotation.x = pointing ? -Math.PI / 2 : 0;
  rig.forearms[1].rotation.x = 0;
  rig.chalk.visible = !pointing;
  rig.finger.visible = pointing;
  group.userData.pointing = pointing;
}

// 行走动画：迈腿（thighs/shins 交替摆动）。不触碰手臂，避免与指人/板书姿态冲突。
export function setTeacherWalking(group, moving, speed = 2, dt = 0.016) {
  const rig = teacherRigs.get(group);
  if (!rig) return;
  const w = rig.walk = rig.walk || { phase: 0 };
  if (moving) w.phase += dt * speed * 3.2;
  const s = moving ? Math.sin(w.phase) : 0;
  const amp = moving ? 0.55 : 0;
  rig.thighs[0].rotation.x = s * amp;
  rig.thighs[1].rotation.x = -s * amp;
  rig.shins[0].rotation.x = Math.max(0, s) * amp * 0.7;
  rig.shins[1].rotation.x = Math.max(0, -s) * amp * 0.7;
}

// 让头看向世界坐标点；传 null 复位。
export function setTeacherLookAt(group, worldPos) {
  const rig = teacherRigs.get(group);
  if (!rig) return;
  if (!worldPos) { rig.head.rotation.y = 0; return; }
  const yaw = Math.atan2(group.position.x - worldPos.x, group.position.z - worldPos.z);
  rig.head.rotation.y = yaw - group.rotation.y;
}

// 返回模型组；用 setOfficeTeacherPose(group, 'writing' | 'standing') 切换姿态。
// 位置是脚下的世界坐标，正面朝 -Z；桌椅由场景另行布置。
export function buildOfficeTeacher(scene, options = {}) {
  const group = buildTeacher(scene, options);
  const rig = teacherRigs.get(group);
  rig.book.visible = false;
  rig.chalk.visible = false;
  const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6), makeInkMaterial({ ink: INK.BLACK }));
  pen.position.set(0, -0.32, -0.025);
  pen.rotation.x = -0.35;
  rig.forearms[1].add(pen);
  rig.pen = pen;
  setOfficeTeacherPose(group, 'writing');
  return group;
}

export function setOfficeTeacherPose(group, pose) {
  if (pose !== 'writing' && pose !== 'standing') throw new Error(`Unknown office teacher pose: ${pose}`);
  const rig = teacherRigs.get(group);
  if (!rig || !rig.pen) throw new Error('Expected an office teacher group');
  const writing = pose === 'writing';
  rig.hips.position.y = writing ? 0.48 : 0.90;
  rig.torso.rotation.x = writing ? -0.32 : 0;
  rig.head.rotation.x = writing ? -0.20 : 0;
  rig.arms[0].rotation.x = writing ? 0.9 : 0;
  rig.arms[1].rotation.x = writing ? 0.9 : 0;
  rig.forearms[0].rotation.x = writing ? 0.65 : 0;
  rig.forearms[1].rotation.x = writing ? 0.65 : 0;
  rig.forearms[0].rotation.z = writing ? 0.3 : 0;
  rig.forearms[1].rotation.z = writing ? -0.3 : 0;
  for (let i = 0; i < 2; i++) {
    rig.thighs[i].rotation.x = writing ? Math.PI / 2 : 0;
    rig.shins[i].rotation.x = writing ? -Math.PI / 2 : 0;
    rig.shins[i].scale.y = writing ? 1.07 : 1;
  }
  rig.pen.visible = writing;
  group.userData.pose = pose;
}

export function buildGateGuard(scene, { position, rotationY = 0 }) {
  const group = new THREE.Group();
  const uniform = makeInkMaterial({ ink: INK.BLUE, fill: true });
  const dark = makeInkMaterial({ ink: INK.BLACK, fill: true });
  const wood = makeInkMaterial({ ink: INK.ORANGE });
  const skin = makeInkMaterial({ ink: INK.ORANGE, shadeBias: 0.12 });
  const hair = makeInkMaterial({ ink: INK.BLACK, shadeBias: 0.3 });
  const add = (geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const box = (w, h, d, mat, x, y, z) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z);

  // 椅背在 +Z，人物正面朝 -Z，两者随同一组旋转。
  box(0.57, 0.08, 0.51, wood, 0, 0.46, 0);
  box(0.55, 0.48, 0.08, wood, 0, 0.72, 0.27);
  for (const x of [-0.23, 0.23]) {
    for (const z of [-0.2, 0.2]) box(0.05, 0.42, 0.05, dark, x, 0.21, z);
    box(0.05, 0.46, 0.05, dark, x, 0.63, 0.27);
  }
  for (const x of [-0.13, 0.13]) {
    box(0.18, 0.14, 0.38, uniform, x, 0.57, -0.14);
    box(0.15, 0.49, 0.15, uniform, x, 0.325, -0.31);
    box(0.16, 0.09, 0.24, dark, x, 0.045, -0.36);
  }

  const torso = add(new THREE.SphereGeometry(1, 12, 8), uniform, 0, 0.76, 0.01);
  torso.scale.set(0.28, 0.3, 0.2);
  add(new THREE.SphereGeometry(0.2, 12, 8), skin, 0, 1.16, 0);
  for (const x of [-0.21, 0.21]) {
    box(0.14, 0.29, 0.15, uniform, x, 0.77, -0.04);
    box(0.13, 0.13, 0.26, uniform, x, 0.66, -0.17);
    box(0.12, 0.09, 0.12, skin, x, 0.65, -0.31);
    box(0.07, 0.12, 0.13, hair, x * 0.87, 1.19, -0.02);
    add(new THREE.TorusGeometry(0.052, 0.006, 5, 12), dark, x * 0.36, 1.19, -0.19);
  }
  box(0.05, 0.01, 0.01, dark, 0, 1.19, -0.197);
  box(0.07, 0.07, 0.11, skin, 0, 1.15, -0.19);
  box(0.14, 0.032, 0.032, hair, 0, 1.095, -0.182);
  add(new THREE.CylinderGeometry(0.17, 0.205, 0.12, 12), uniform, 0, 1.34, 0.01);
  box(0.34, 0.035, 0.18, dark, 0, 1.29, -0.17);
  box(0.08, 0.07, 0.025, wood, 0, 1.34, -0.182);

  group.position.copy(position);
  group.rotation.y = rotationY;
  scene.add(group);
  return group;
}

// 返回可用 raycaster.intersectObject(group, true) 检测的教导主任模型组。
export function buildDirector(scene, options = {}) {
  const group = buildTeacher(scene, { ink: INK.BLUE, bald: true, glasses: false, pants: true, ...options });
  const rig = teacherRigs.get(group);
  rig.book.visible = false;
  rig.chalk.visible = false;
  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.055, 0.012), makeInkMaterial({ ink: INK.RED }));
  badge.position.set(-0.14, 0.34, -0.172);
  rig.torso.add(badge);
  return group;
}

// ---- 体育老师 ----
// 照参考图做：墨绿运动外套（实色）+ 米白翻领和拉链 + 胸前"中""国"两块白字 +
// 袖子外侧白条纹 + 内搭白 T + 脖子上的细链吊坠 + 短黑发不戴眼镜。
// 外套必须 fill（实色），否则深绿排线会读成一层浅色纸片。
export function buildSportsTeacher(scene, { position, rotationY = 0 } = {}) {
  const group = buildTeacher(scene, {
    ink: INK.GREEN, fill: true, skin: INK.ORANGE,
    glasses: false, pants: false, bald: false,
    position, rotationY,
  });
  const rig = teacherRigs.get(group);
  rig.book.visible = false;
  rig.chalk.visible = false;
  // 纸白 = 只用黑描边、不 fill。这套渲染里"白色"就是这么画的。
  const white = makeInkMaterial({ ink: INK.BLACK });
  const cream = makeInkMaterial({ ink: INK.ORANGE, shadeBias: 0.2 });
  const chain = makeInkMaterial({ ink: INK.ORANGE, shadeBias: 0.1 });

  // 内搭白 T：领口露出的一小块 V。
  const tee = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.13, 0.02), white);
  tee.position.set(0, 0.50, -0.168);
  rig.torso.add(tee);
  // 米白大翻领：两片压在肩上向外翻。
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.19, 0.022), white);
    lapel.position.set(side * 0.105, 0.47, -0.158);
    lapel.rotation.z = side * 0.42;
    rig.torso.add(lapel);
  }
  // 拉链：从领口一路拉到下摆，一条细米白竖条。
  const zip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.42, 0.02), cream);
  zip.position.set(0, 0.28, -0.176);
  rig.torso.add(zip);
  // 胸前"中""国"：两块白方块，模型右手边（+X）是"中"，玩家正面看在左侧。
  for (const [side, width] of [[1, 0.11], [-1, 0.115]]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(width, 0.115, 0.016), white);
    plate.position.set(side * 0.115, 0.335, -0.172);
    rig.torso.add(plate);
    // 字用两条黑笔画示意：竖 + 横框。
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.072, 0.008), makeInkMaterial({ ink: INK.BLACK }));
    v.position.set(side * 0.115, 0.335, -0.181);
    rig.torso.add(v);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.014, 0.008), makeInkMaterial({ ink: INK.BLACK }));
    h.position.set(side * 0.115, 0.335, -0.181);
    rig.torso.add(h);
  }
  // 袖子外侧白条纹：两条沿臂向下的细条，挂在肩关节上跟着手臂摆。
  for (const arm of rig.arms) {
    for (const [ox, w] of [[0.052, 0.016], [0.03, 0.009]]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(w, 0.27, w), white);
      stripe.position.set(ox, -0.14, 0);
      arm.add(stripe);
    }
  }
  // 细链吊坠：两根斜链 + 一个小坠子，垂在胸口。
  for (const side of [-1, 1]) {
    const link = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.15, 0.008), chain);
    link.position.set(side * 0.028, 0.455, -0.185);
    link.rotation.z = side * 0.2;
    rig.torso.add(link);
  }
  const pendant = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), chain);
  pendant.position.set(0, 0.378, -0.19);
  rig.torso.add(pendant);
  return group;
}

// ---- 食堂阿姨 ----
// 白围裙 + 白头巾 + 粉色上衣（这套渲染只有 6 个墨色，粉色最接近浅色工作服）。
export function buildCanteenLady(scene, { position, rotationY = 0 } = {}) {
  const group = buildTeacher(scene, {
    ink: INK.PINK, skin: INK.ORANGE,
    glasses: false, pants: true, bald: false,
    position, rotationY,
  });
  const rig = teacherRigs.get(group);
  rig.book.visible = false;
  rig.chalk.visible = false;
  const white = makeInkMaterial({ ink: INK.BLACK });
  // 围裙：前襟一大块，从胸口一直到膝上。
  const apron = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.46, 0.02), white);
  apron.position.set(0, 0.20, -0.178);
  rig.torso.add(apron);
  // 围裙带子：两条肩带绕过肩膀。
  for (const side of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.20, 0.02), white);
    strap.position.set(side * 0.085, 0.52, -0.155);
    strap.rotation.z = side * 0.28;
    rig.torso.add(strap);
  }
  // 头巾：一顶白色布帽盖住头顶和两侧，只露出脸。
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.252, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52), white);
  cap.scale.set(1, 1.12, 0.92);
  cap.position.y = 0.005;
  rig.head.add(cap);
  // 头巾后脑那一截打结处。
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), white);
  knot.position.set(0, 0.06, 0.215);
  rig.head.add(knot);
  return group;
}

// ---- 一楼教导主任 ----
// 和三楼那位（秃顶、蓝制服、胸前红徽章）区分开：这位有头发、戴眼镜、左臂红袖章。
export function buildFloorDirector(scene, options = {}) {
  const group = buildDirector(scene, { bald: false, glasses: true, ...options });
  const rig = teacherRigs.get(group);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.05, 0.075, 10), makeInkMaterial({ ink: INK.RED, fill: true }));
  band.position.set(0, -0.12, 0);
  rig.arms[0].add(band);
  return group;
}
