import * as THREE from '../vendor/three/three.module.js';
import { mergeGeometries } from '../vendor/three/addons/utils/BufferGeometryUtils.js';
import { makeInkMaterial, INK } from './render.js';

const teacherRigs = new WeakMap();

// 按列给不同 theta 上限的球冠 —— 用来做"前额高、太阳穴低"的发际线。
// SphereGeometry 的 thetaLength 是常数，截出来只能是水平圈；分段拼又会出
// 扇形台阶，所以直接生成网格。
// 参数化与 three.js 一致：x = -r·cos(phi)·sin(theta)，
// y = r·cos(theta)，z = r·sin(phi)·sin(theta)。
// phi = 1.5π 是正前方（-Z），0.5π 是后脑（+Z），0 / π 是两侧。
// frontTheta / sideTheta / backTheta 分别是正前、正侧、正后的收口角度
// （越小 = 头发越短、露出的额头越多）。
function hairCapGeometry(r, frontTheta, sideTheta, backTheta) {
  const COLS = 48;
  const ROWS = 8;
  const positions = [];
  const indices = [];
  const HALF = Math.PI * 0.5;
  for (let j = 0; j <= COLS; j += 1) {
    const phi = (j / COLS) * Math.PI * 2;
    // 与正前方的夹角：0 = 正前，π/2 = 正侧，π = 正后
    let d = Math.abs(phi - Math.PI * 1.5);
    if (d > Math.PI) d = Math.PI * 2 - d;
    const line = d <= HALF
      ? frontTheta + (sideTheta - frontTheta) * (d / HALF)
      : sideTheta + (backTheta - sideTheta) * ((d - HALF) / HALF);
    for (let i = 0; i <= ROWS; i += 1) {
      const theta = (i / ROWS) * line;
      const st = Math.sin(theta);
      const ct = Math.cos(theta);
      positions.push(-r * Math.cos(phi) * st, r * ct, r * Math.sin(phi) * st);
    }
  }
  for (let j = 0; j < COLS; j += 1) {
    for (let i = 0; i < ROWS; i += 1) {
      const a = j * (ROWS + 1) + i;
      const b = (j + 1) * (ROWS + 1) + i;
      // 绕序要让法线朝外（FrontSide 会剔除背面）。phi 增大的方向在正前方
      // 是 (-x, +z)，theta 增大是往下 —— 所以 (a, a+1, b) 才是逆时针。
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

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
    // 这两撮是"默认头发"。半径 0.22、y 轴只压到 0.57，整个埋进脸球
    // （半径 0.24、y 半轴 0.269）里面 —— 远看就是一颗光溜溜的脑袋。
    // 需要自己做头发的角色（体育老师）按 name 把它们关掉，见 buildSportsTeacher。
    ball(head, 0.22, 0, 0.105, 0.035, 1, 0.57, 0.86, dark).name = 'defaultHair';
    ball(head, 0.105, 0, 0.02, 0.205, 1, 0.95, 1, dark).name = 'defaultHair';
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
// 两个必须处理的坑：
//   1) yaw - group.rotation.y 不做归一化，差值会落在 (-2π, 2π) 任意位置，
//      于是"朝正前方"也可能算出 -350°，头直接拧过去。
//   2) 没有任何限幅。真人的颈子左右各转约 70°，超出去就该靠身体转。
//      实测正侧方 156°、斜后方 -177° —— 这就是"脑袋扭过一整个头"。
// 现在：先归一到 (-π, π]，再夹到 ±HEAD_LIMIT；超出的部分交给调用方的身体转向。
const HEAD_LIMIT = 1.22;      // ≈ 70°
const HEAD_SMOOTH = 10;       // 每秒插值速度，避免瞬间跳过去

export function setTeacherLookAt(group, worldPos, dt = 0.016) {
  const rig = teacherRigs.get(group);
  if (!rig) return;
  const target = (() => {
    if (!worldPos) return 0;
    const yaw = Math.atan2(group.position.x - worldPos.x, group.position.z - worldPos.z);
    let rel = yaw - group.rotation.y;
    // 归一化到 (-π, π]
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel <= -Math.PI) rel += Math.PI * 2;
    return Math.max(-HEAD_LIMIT, Math.min(HEAD_LIMIT, rel));
  })();
  // 指数插值：帧率无关，dt 越大走得越多。
  const k = 1 - Math.exp(-HEAD_SMOOTH * dt);
  rig.head.rotation.y += (target - rig.head.rotation.y) * k;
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
// 照参考图做：墨绿运动外套（实色）+ 米白大翻领和拉链 + 胸前"中""国"两块白字 +
// 袖子外侧白条纹 + 内搭白 T + 脖子上的细链吊坠 + 短黑发不戴眼镜。
// 外套必须 fill（实色），否则深绿排线会读成一层浅色纸片。
//
// 【为什么要单独做头发】buildTeacher 的默认头发是两撮半径 0.22 的扁球，
// 而脸球半径 0.24、y 半轴 0.269 —— 默认头发整个埋在脸里面，远看就是一颗
// 光溜溜的橙色球（用户原话"好丑还没头发"）。这里按名字关掉默认头发，
// 换成罩在头顶后脑上的寸头壳。
export function buildSportsTeacher(scene, { position, rotationY = 0 } = {}) {
  const group = buildTeacher(scene, {
    ink: INK.GREEN, fill: true, skin: INK.ORANGE,
    glasses: false, pants: false, bald: false,
    position, rotationY,
  });
  const rig = teacherRigs.get(group);
  rig.book.visible = false;
  rig.chalk.visible = false;
  rig.head.traverse(child => { if (child.name === 'defaultHair') child.visible = false; });
  // 纸白 = 只用黑描边、不 fill。这套渲染里"白色"就是这么画的。
  const white = makeInkMaterial({ ink: INK.BLACK });
  const cream = makeInkMaterial({ ink: INK.ORANGE, shadeBias: 0.2 });
  const chain = makeInkMaterial({ ink: INK.ORANGE, shadeBias: 0.1 });
  const hairMat = makeInkMaterial({ ink: INK.BLACK, fill: true });

  // ---- 头发：寸头 ----
  // 【为什么要自己造几何】SphereGeometry 的 thetaLength 是常数，截出来的
  // 边缘必然是一整圈水平线；按方位角切成多段再给不同上限，段与段之间就是
  // 扇形台阶（24 段仍有可见锯齿）。真实的寸头发际线是"前额最高、太阳穴最
  // 低"的一条连续曲线，所以这里按列给不同的 theta 上限，直接生成网格。
  //
  // 【试错记录，别重复】
  //   ① 球壳从顶点罩到 0.45π 并在正面留 phi 缺口 —— 缺口是从顶点极点往下劈
  //      的竖缝，正面看是"头顶正中露出一大块浅色"。
  //   ② "顶盖 + 正面开缺口的环带" —— 竖缝依旧，环带包到脸两侧，像中分长发。
  //   ③ 单个完整球冠（theta 恒定）—— 边缘是一整圈水平线，读成帽子。
  //   ④ 12/24 段拼接 —— 扇形台阶，锯齿明显。
  //   ⑤ 顶盖 + 侧后片 —— 侧后片的 phi 边界是直的子午线，切出方块角，像蘑菇头。
  // 球体参数化（three.js 源码）：x = -r·cos(phi)·sin(theta)，
  // y = r·cos(theta)，z = r·sin(phi)·sin(theta)。
  // phi = 1.5π 是脸的正前方（-Z），0.5π 是后脑（+Z），0 / π 是两侧。
  const hairGeo = hairCapGeometry(
    0.266,            // 比脸球(0.24)大一圈 —— 寸头是"头发撑起来的头"，不是贴头皮的一层皮
    Math.PI * 0.33,   // 正前：发际线
    Math.PI * 0.36,   // 两侧：鬓角短，只到耳上沿（再往下就成头盔了）
    Math.PI * 0.40    // 正后：后脑略长一点点
  );
  const cap = new THREE.Mesh(hairGeo, hairMat);
  cap.scale.set(1, 1.1, 0.9);
  rig.head.add(cap);
  // 两侧鬓角：贴着脸的侧面往下压一小段，让寸头有"边"而不是一个光壳。
  for (const dir of [-1, 1]) {
    const sideburn = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.07, 0.09), hairMat);
    sideburn.position.set(dir * 0.222, 0.008, 0.018);
    rig.head.add(sideburn);
  }

  // ---- 外套细节 ----
  // 肩垫：两块略方的肩头，把"纸片人"撑成有肩线的运动外套。
  for (const side of [-1, 1]) {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.095, 0.205), makeInkMaterial({ ink: INK.GREEN, fill: true }));
    pad.position.set(side * 0.178, 0.525, 0);
    pad.rotation.z = side * -0.14;
    rig.torso.add(pad);
  }
  // 内搭白 T：领口露出的一小块 V。
  const tee = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.075, 0.02), white);
  tee.position.set(0, 0.515, -0.168);
  rig.torso.add(tee);
  // 立领：脖子后面那一圈米白，参考图里领子立起来贴着脖子。
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.092, 0.072, 10), white);
  collar.position.set(0, 0.572, 0.012);
  rig.torso.add(collar);
  // 米白大翻领：两片从领口向外下方摊开的窄三角。
  // 第一版 0.085×0.19 立在胸口，像两块糊上去的白纸；第二版放大到 0.105×0.27
  // 又太夸张 —— 远看整个胸口都是白的，参考图里胸口主体是墨绿。
  // 现在是 0.072×0.155，只盖住锁骨到上胸那一段。
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.155, 0.024), white);
    lapel.position.set(side * 0.088, 0.505, -0.158);
    lapel.rotation.z = side * 0.46;
    lapel.rotation.y = side * -0.20;
    rig.torso.add(lapel);
  }
  // 拉链：从领口一路拉到下摆，一条细米白竖条。
  const zip = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.40, 0.02), cream);
  zip.position.set(0, 0.29, -0.176);
  rig.torso.add(zip);
  // 胸前"中""国"：两块白方块，模型右手边（+X）是"中"，玩家正面看在左侧。
  // 尺寸比第一版小一圈（0.11×0.115 → 0.072×0.078）并下移 —— 原来紧贴翻领，
  // 三块白连成一片，远看整个上胸都是白的。
  for (const [side, width] of [[1, 0.072], [-1, 0.075]]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(width, 0.078, 0.016), white);
    plate.position.set(side * 0.105, 0.285, -0.172);
    rig.torso.add(plate);
    // 字用两条黑笔画示意：竖 + 横框。
    const v = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.048, 0.008), makeInkMaterial({ ink: INK.BLACK }));
    v.position.set(side * 0.105, 0.285, -0.181);
    rig.torso.add(v);
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.010, 0.008), makeInkMaterial({ ink: INK.BLACK }));
    h.position.set(side * 0.105, 0.285, -0.181);
    rig.torso.add(h);
  }
  // 下摆罗纹：外套最下面那道米白收口。
  const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.297, 0.302, 0.058, 14), white);
  hem.position.set(0, -0.052, 0);
  rig.torso.add(hem);
  // 袖子外侧白条纹：两条沿臂向下的细条，挂在肩关节上跟着手臂摆。
  for (const arm of rig.arms) {
    for (const [ox, w] of [[0.052, 0.016], [0.03, 0.009]]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(w, 0.27, w), white);
      stripe.position.set(ox, -0.14, 0);
      arm.add(stripe);
    }
  }
  // 袖口罗纹：小臂末端那道米白收口，参考图里袖口是收紧的。
  for (const fore of rig.forearms) {
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.052, 10), white);
    cuff.position.set(0, -0.238, 0);
    fore.add(cuff);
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

// ---- 上体育课的站立学生 ----
// 站姿人形，身高约 1.6m（头顶 y≈1.6）。只给远景队形用 —— 三十个学生，
// 不需要 buildTeacher 那套带 rig 的关节（那套一个模型几百个 mesh，三十个直接爆）。
// 所以这里照 school.js 的 seatedStudent 思路：球 + 管拼完，按材质合并成一个 mesh。
// palette：给"五彩斑斓"那位朋友用。渲染器只有 6 种 ink、材质不透明，
// 做不了花布纹理，只能把躯干 / 两袖 / 两裤腿拆成 5 种不同颜色拼出来。
// spiky：刺头。头顶插一圈朝外斜的黑色圆锥 —— 和普通学生的圆盖头区分开。
function standingStudent(ink, { palette = null, spiky = false } = {}) {
  const g = new THREE.Group();
  const mats = palette ? palette.map(color => makeInkMaterial({ ink: color, fill: true })) : null;
  const cloth = mats ? mats[0] : makeInkMaterial({ ink, fill: true });
  const sleeveL = mats ? mats[1] : cloth;
  const sleeveR = mats ? mats[2] : cloth;
  const legL = mats ? mats[3] : cloth;
  const legR = mats ? mats[4] : cloth;
  const skin = makeInkMaterial({ ink: INK.ORANGE, shadeBias: 0.12 });
  const dark = makeInkMaterial({ ink: INK.BLACK, fill: true });
  const limb = (a, b, radius, material = cloth) => {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const curve = new THREE.QuadraticBezierCurve3(
      start, start.clone().add(end).multiplyScalar(0.5).add(new THREE.Vector3(0, -0.01, 0)), end
    );
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 4, radius, 5, false), material));
  };
  const ball = (x, y, z, sx, sy, sz, material = cloth) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    g.add(mesh);
    return mesh;
  };
  // 两条腿：髋 0.82 → 膝 0.44 → 踝 0.06，鞋是一块压扁的黑球
  for (const side of [-1, 1]) {
    const leg = side < 0 ? legL : legR;
    limb([side * 0.10, 0.82, 0], [side * 0.11, 0.44, 0.01], 0.058, leg);
    limb([side * 0.11, 0.44, 0.01], [side * 0.12, 0.06, 0], 0.048, leg);
    ball(side * 0.12, 0.045, -0.055, 0.095, 0.05, 0.16, dark);
  }
  // 躯干（校服）
  ball(0, 1.02, 0, 0.19, 0.28, 0.145);
  // 脖子 + 头
  ball(0, 1.27, 0, 0.072, 0.075, 0.068, skin);
  ball(0, 1.42, -0.01, 0.155, 0.17, 0.145, skin);
  // 头发：盖住上半颗头
  ball(0, 1.525, 0.005, 0.158, 0.085, 0.148, dark);
  if (spiky) {
    // 刺头：头顶插一圈朝外斜的黑色圆锥。和那顶圆盖头并存 —— 圆盖当发根，
    // 圆锥是立起来的那几撮，远看就是一颗刺猬头。
    for (let i = 0; i < 9; i += 1) {
      const angle = (i / 9) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.15, 5), dark);
      spike.position.set(Math.cos(angle) * 0.085, 1.585, Math.sin(angle) * 0.078);
      // 朝外斜：绕 z/x 各偏一点，别全竖直插着（那样像生日蛋糕）。
      spike.rotation.z = -Math.cos(angle) * 0.55;
      spike.rotation.x = Math.sin(angle) * 0.55;
      g.add(spike);
    }
    const crown = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.17, 6), dark);
    crown.position.set(0, 1.615, 0.005);
    g.add(crown);
  }
  // 两臂自然下垂，袖子同校服色，手是肤色小球
  for (const side of [-1, 1]) {
    const sleeve = side < 0 ? sleeveL : sleeveR;
    limb([side * 0.19, 1.18, 0], [side * 0.215, 0.90, 0.01], 0.045, sleeve);
    limb([side * 0.215, 0.90, 0.01], [side * 0.22, 0.66, 0.02], 0.038, sleeve);
    ball(side * 0.22, 0.62, 0.02, 0.045, 0.055, 0.04, skin);
  }
  // 按材质合并（和 seatedStudent 一样的收尾，避免一个学生十几个 draw call）
  const byMaterial = new Map();
  for (const mesh of g.children) {
    mesh.updateMatrix();
    mesh.geometry.applyMatrix4(mesh.matrix);
    if (!byMaterial.has(mesh.material)) byMaterial.set(mesh.material, []);
    byMaterial.get(mesh.material).push(mesh.geometry);
  }
  g.clear();
  for (const [material, parts] of byMaterial) {
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    geometry.computeBoundingSphere();
    g.add(new THREE.Mesh(geometry, material));
  }
  return g;
}

// ---- 操场上的体育课 ----
// 用户要求：体育老师站在 origin，面向 -x（rotationY = PI/2），
// 他前方 5 米处排三排、每排十个、面向 +x 的站立学生。
// 老师面向 -x、学生面向 +x —— 学生正对着老师，是正常的上课队形。
//
// friendIndex：五彩刺头那位朋友坐在哪个格子上（默认第一排中间偏右）。
// 混进队伍这套玩法需要知道每个学生的 (row, col) 与站位，所以每个 group 上挂
// userData = { row, col, home, baseVisible }，并把 slots 数组一起返回。
export function buildPeClass(scene, {
  origin = new THREE.Vector3(107.59, -0.02, -8.95),
  teacherRotationY = Math.PI / 2,
  rows = 3,
  perRow = 10,
  gapToFirst = 5.0,
  rowGap = 1.7,
  colGap = 1.2,
  friendIndex = 6,
} = {}) {
  // 老师：面向 -x。前方 = (-sin(yaw), -cos(yaw))，yaw = PI/2 → (-1, 0)。
  const teacher = buildSportsTeacher(scene, {
    position: origin.clone(),
    rotationY: teacherRotationY,
  });
  // 学生队形：整队中心在老师前方 gapToFirst 米处。
  // 三排沿 x 方向往后铺（离老师最近的一排就在 gapToFirst 处）。
  const students = [];
  const slots = [];
  const cx = origin.x - gapToFirst;
  const inks = [INK.BLUE, INK.PINK, INK.GREEN, INK.BLUE, INK.PINK];
  // 五彩：躯干 / 左袖 / 右袖 / 左裤腿 / 右裤腿，五种颜色互不相同。
  const FRIEND_PALETTE = [INK.RED, INK.GREEN, INK.BLUE, INK.PINK, INK.ORANGE];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < perRow; c += 1) {
      const index = r * perRow + c;
      const isFriend = index === friendIndex;
      const model = isFriend
        ? standingStudent(INK.RED, { palette: FRIEND_PALETTE, spiky: true })
        : standingStudent(inks[index % inks.length]);
      const home = new THREE.Vector3(
        cx - r * rowGap,
        origin.y,
        origin.z + (c - (perRow - 1) / 2) * colGap
      );
      model.position.copy(home);
      // 面向 +x：yaw = -PI/2。
      model.rotation.y = -Math.PI / 2;
      model.userData = { row: r, col: c, index, home: home.clone(), friend: isFriend, baseVisible: true };
      scene.add(model);
      students.push(model);
      slots.push({ row: r, col: c, index, x: home.x, y: home.y, z: home.z, friend: isFriend });
    }
  }
  return { teacher, students, slots, origin: origin.clone(), rows, perRow, rowGap, colGap, friendIndex };
}
