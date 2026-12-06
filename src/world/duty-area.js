import * as THREE from '../../vendor/three/three.module.js';
import { mergeGeometries } from '../../vendor/three/addons/utils/BufferGeometryUtils.js';
import { buildDutyStudent, buildDutyTeacher } from '../actors/npc.js';
import { makeInkMaterial, INK } from '../presentation/render.js';

function addMesh(parent, geometry, material, x, y, z) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function buildBroom(straw, binding) {
  const broom = new THREE.Group();
  const bristles = [];
  for (let i = 0; i < 21; i += 1) {
    const spread = (i - 10) / 10;
    const root = new THREE.Vector3(spread * 0.018, 0.40, (i % 3 - 1) * 0.013);
    const tip = new THREE.Vector3(spread * 0.145, 0.012 + (i % 4) * 0.005, root.z * 2);
    const curve = new THREE.QuadraticBezierCurve3(root, root.clone().lerp(tip, 0.5).multiply(new THREE.Vector3(0.74, 1, 1)), tip);
    bristles.push(new THREE.TubeGeometry(curve, 4, 0.009, 4, false));
  }
  const fan = mergeGeometries(bristles);
  for (const bristle of bristles) bristle.dispose();
  fan.scale(2, 2, 2);
  addMesh(broom, fan, straw, 0, 0, 0);
  const shaftBase = 0.70;
  const shaftLength = 0.80 * 1.2;
  addMesh(broom, new THREE.CylinderGeometry(0.020, 0.030, shaftLength, 10), straw, 0, shaftBase + shaftLength / 2, 0);
  for (const [y, radius] of [[0.70, 0.082], [0.80, 0.038], [0.96, 0.032], [1.18, 0.029], [1.40, 0.026], [1.60, 0.023]]) {
    addMesh(broom, new THREE.CylinderGeometry(radius, radius, 0.015, 10), binding, 0, y, 0);
  }
  broom.userData.gripHeight = 1.25;
  return broom;
}

function buildSign(root) {
  const lines = ['值日班级', '高二（2）班'];
  const paper = makeInkMaterial({ ink: INK.BLACK, shadeScale: 0, shadeBias: 1 });
  // 公告也要输出墨线后处理所需的亮度、墨色和法线，而不是直接输出 RGB。
  const canvas = globalThis.document?.createElement?.('canvas');
  if (canvas) {
    canvas.width = 768;
    canvas.height = 384;
    let context;
    try {
      context = canvas.getContext?.('2d');
    } catch {
      context = null;
    }
    if (context) {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#000';
      context.strokeStyle = '#000';
      context.lineWidth = 8;
      context.strokeRect(12, 12, 744, 360);
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.font = 'bold 90px "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
      context.fillText(lines[0], 384, 115);
      context.fillText(lines[1], 384, 268);
      paper.uniforms.uNotice = { value: new THREE.CanvasTexture(canvas) };
      paper.vertexShader = `varying vec2 vNoticeUv;\n${paper.vertexShader}`
        .replace('void main() {', 'void main() {\n  vNoticeUv = uv;');
      paper.fragmentShader = paper.fragmentShader
        .replace('uniform float uInk;', 'uniform float uInk;\nuniform sampler2D uNotice;\nvarying vec2 vNoticeUv;')
        .replace('gl_FragColor = vec4(shade, ink, n.x, n.y);', 'gl_FragColor = vec4(mix(-1.0, shade, step(0.5, texture2D(uNotice, vNoticeUv).r)), ink, n.x, n.y);');
    }
  }
  const sign = addMesh(root, new THREE.PlaneGeometry(1.34, 0.67), paper, 27.57, 1.52, 3.18);
  sign.name = 'duty-class-notice';
  sign.rotation.y = Math.PI;
  sign.userData.text = lines.join('\n');
  addMesh(root, new THREE.BoxGeometry(1.38, 0.71, 0.022), makeInkMaterial({ ink: INK.BLACK }), 27.57, 1.52, 3.195);
  return sign;
}

function buildTeaSetting(root, world, dark, wood, paper) {
  const x = 23.62, y = 0.90, z = 8.90;
  const table = new THREE.Group();
  table.position.set(x, y, z);
  root.add(table);
  addMesh(table, new THREE.CylinderGeometry(0.54, 0.54, 0.08, 20), dark, 0, 0.88, 0);
  addMesh(table, new THREE.CylinderGeometry(0.25, 0.33, 0.84, 9), wood, 0, 0.42, 0);
  world.addBox({ x: x - 0.50, y, z: z - 0.50 }, { x: x + 0.50, y: y + 0.92, z: z + 0.50 });

  for (const side of [-1, 1]) {
    const seatZ = z + side * 0.88;
    addMesh(root, new THREE.CylinderGeometry(0.26, 0.29, 0.46, 9), wood, x, y + 0.23, seatZ);
    addMesh(root, new THREE.CylinderGeometry(0.267, 0.267, 0.035, 12), dark, x, y + 0.462, seatZ);
    world.addBox({ x: x - 0.26, y, z: seatZ - 0.26 }, { x: x + 0.26, y: y + 0.48, z: seatZ + 0.26 });
  }

  for (const side of [-1, 1]) {
    const page = new THREE.Group();
    page.position.set(-0.075 + side * 0.103, 0.941, 0.24);
    page.rotation.z = side * 0.10;
    table.add(page);
    addMesh(page, new THREE.BoxGeometry(0.214, 0.018, 0.252), dark, 0, 0, 0);
    addMesh(page, new THREE.BoxGeometry(0.193, 0.018, 0.232), paper, 0, 0.014, 0);
    for (let i = 0; i < 5; i += 1) {
      addMesh(page, new THREE.BoxGeometry(0.126 - (i % 3) * 0.016, 0.002, 0.005), dark, 0, 0.024, 0.076 - i * 0.032);
    }
  }

  const ceramic = makeInkMaterial({ ink: INK.BLUE, shadeBias: 0.12 });
  const cup = addMesh(table, new THREE.LatheGeometry([
    new THREE.Vector2(0, 0), new THREE.Vector2(0.035, 0), new THREE.Vector2(0.056, 0.065),
    new THREE.Vector2(0.050, 0.065), new THREE.Vector2(0.030, 0.010), new THREE.Vector2(0, 0.010),
  ], 12), ceramic, 0.23, 0.922, 0.23);
  addMesh(cup, new THREE.TorusGeometry(0.019, 0.005, 6, 12), ceramic, 0.057, 0.036, 0);

  const pot = addMesh(table, new THREE.SphereGeometry(0.117, 12, 8), ceramic, 0.05, 1.015, -0.23);
  pot.scale.y = 0.79;
  addMesh(table, new THREE.CylinderGeometry(0.063, 0.075, 0.019, 12), ceramic, 0.05, 1.101, -0.23);
  addMesh(table, new THREE.SphereGeometry(0.019, 8, 6), ceramic, 0.05, 1.119, -0.23);
  addMesh(table, new THREE.TorusGeometry(0.059, 0.012, 6, 12), ceramic, 0.157, 1.035, -0.23);
  const spout = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.048, 1.00, -0.23), new THREE.Vector3(-0.14, 1.00, -0.23), new THREE.Vector3(-0.17, 1.086, -0.23)
  );
  addMesh(table, new THREE.TubeGeometry(spout, 8, 0.022, 8, false), ceramic, 0, 0, 0);
  return new THREE.Vector3(x, y, z + 0.88);
}

function addLeafPile(root, x, y, z, index, colors) {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.065);
  shape.quadraticCurveTo(0.059, -0.01, 0.006, 0.061);
  shape.quadraticCurveTo(-0.066, 0.008, 0, -0.065);
  const geometry = new THREE.ShapeGeometry(shape, 4);
  geometry.rotateX(-Math.PI / 2);
  for (let i = 0; i < 15; i += 1) {
    const angle = i * 2.4 + index;
    const radius = 0.065 * Math.sqrt(i);
    const leaf = addMesh(root, geometry, colors[(i + index) % colors.length],
      x + Math.cos(angle) * radius, y + 0.008 + (i % 4) * 0.005, z + Math.sin(angle) * radius * 0.67);
    leaf.rotation.y = angle * 1.7;
  }
}

export function buildDutyArea(scene, world) {
  const root = new THREE.Group();
  root.name = 'duty-area';
  scene.add(root);
  const straw = makeInkMaterial({ ink: INK.ORANGE, shadeBias: 0.12 });
  const binding = makeInkMaterial({ ink: INK.RED, fill: true });
  const dark = makeInkMaterial({ ink: INK.BLACK, fill: true });
  const paper = makeInkMaterial({ ink: INK.BLACK, shadeScale: 0, shadeBias: 1 });
  const broomModel = buildBroom(straw, binding);
  const corner = new THREE.Vector3(31.4, 0, 2.2);
  const broomPlacements = [
    [-0.55, 0.43, -1.38, 0.10], [-0.10, 0.66, -1.76, -0.09],
    [0.22, 0.40, -2.08, 0.03], [-0.32, 0.11, -1.58, -0.13],
    [0.04, 0.04, -2.41, 0.11], [0.23, -0.28, -2.75, -0.07],
    [-0.20, -0.48, -2.44, 0.16], [-0.49, -0.28, -2.06, 0.05],
  ];
  const brooms = broomPlacements.map(([x, z, yaw, tilt], i) => {
    const broom = broomModel.clone();
    broom.name = `duty-broom-${i + 1}`;
    broom.position.copy(corner);
    broom.position.x += x;
    broom.position.z += z;
    broom.rotation.set(tilt, yaw, 0, 'YXZ');
    root.add(broom);
    return broom;
  });

  const sign = buildSign(root);
  const teacherPosition = buildTeaSetting(root, world, dark, straw, paper);
  const { eye: teacherEye, update: updateTeacher } = buildDutyTeacher(root, teacherPosition);
  world.finalize();

  const helperPosition = new THREE.Vector3(29.9, 0, 1.55);
  const helperYaw = Math.atan2(helperPosition.x - corner.x, helperPosition.z - corner.z);
  const helper = buildDutyStudent(root, helperPosition, helperYaw);
  const students = [
    { style: 'giant', name: '绿巨人', line: '吼吼！！', x: 2.10, z: 9.55, yaw: -1.05 },
    { style: 'monkey', name: '悟空', line: '俺老孙累也', x: 5.10, z: 8.80, yaw: 0.72 },
    { style: 'masked', name: '恐怖分子', line: '...', x: 6.35, z: 11.85, yaw: -0.55 },
  ].map(({ style, name, line, x, z, yaw }, index) => {
    const floorY = 0.06;
    addLeafPile(root, x - Math.sin(yaw) * 0.75, floorY, z - Math.cos(yaw) * 0.75, index, [straw, binding]);
    const actor = buildDutyStudent(root, new THREE.Vector3(x, floorY, z), yaw, broomModel.clone(), style);
    actor.group.name = `duty-student-${style}`;
    return { ...actor, style, name, line };
  });

  const heldBroom = broomModel.clone();
  heldBroom.name = 'held-duty-broom';
  heldBroom.visible = false;
  scene.add(heldBroom);
  let time = 0;
  let helperAction = null;
  let actionTime = 0;
  let liftBroom;
  function animateHelper(action, broom, progress = 0) {
    helperAction = action;
    actionTime = progress;
    liftBroom = broom;
  }
  function update(dt) {
    time += dt;
    if (helperAction === 'stumble') {
      actionTime += dt;
      if (actionTime >= 1.05) helperAction = null;
    }
    updateTeacher(time);
    helper.update(time, helperAction, actionTime, liftBroom);
    for (const [index, student] of students.entries()) student.update(time * (0.95 + index * 0.06) + index * 0.72, 'sweep');
  }
  update(0);
  root.updateWorldMatrix(true, true);
  return { brooms, sign, teacherEye, update, heldBroom, students, helper: helper.group, animateHelper };
}
