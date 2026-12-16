// 三层教学楼 —— 按用户手绘《第三层》平面图 + 3 张实拍参考图重建。
// 本轮只建模，不放敌对生物（npcs 为空数组）。
//
// 俯视（-z = 教室一侧，+z = 外廊护栏一侧）：
//
//                            ┌──────── 另一栋楼：老师办公室 ────────┐
//                            │              ↑ 连廊（两面护栏）      │
//   ─────────────────────────┴──────────────┼──────────────────────┴──  z=+13
//        外廊护栏（可以看到校内楼下）
//   ┌──────────┬───────────────────────────┴────────────────┬────────┐
//   │ 楼梯间 W │  走廊                                    │ 楼梯间 E│ z 0..3.4
//   ├──────────┼─────────┬─────────┬─────────┬───────────────┴────────┤ z=0
//   │          │ 教室(伪) │ 教室(真) │ 教室(伪) │      厕所               │
//   │  梯井    │         │ ← 黑板  │         │ （更深，最里面高处开窗）  │
//   └──────────┴─────────┴─────────┴─────────┴───────────────────────┘  z=-10 / -14
//
// 楼梯：双跑（半跑 12 级 → 休息平台 → 折返 12 级），东西两端各一部，贯通三层。
import * as THREE from '../../vendor/three/three.module.js';
import { mergeGeometries } from '../../vendor/three/addons/utils/BufferGeometryUtils.js';
import { INK, makeInkMaterial } from '../presentation/render.js';
import { createBuilder } from './builder.js';

const FH = 4;                  // 层高
const FLOORS = 3;

const X0 = -34, X1 = 32;       // 主楼东西端
const Z0 = -10, Z1 = 3.4;      // 教室北墙 / 外廊护栏
const TZ0 = -14;               // 厕所比教室再深 4m
const TOI = { x1: 14, x2: 26 };

const SW = { x1: X0, x2: -28 };   // 西楼梯间
const SE = { x1: 26, x2: X1 };    // 东楼梯间
const HZ = 0.8;                   // 梯井北边界 = 走廊楼板起点
const STZ0 = -5.2;                // 楼梯间北墙（比教室浅，双跑只需要这么深）
const LAND = { z1: -4.6, z2: -2.8 };  // 双跑楼梯的休息平台
const FLIGHT = 12;                // 半跑级数
const RUN = 0.3, RISE = FH / 2 / FLIGHT;

// 3F 连廊（两面护栏）+ 另一栋楼的老师办公室：紧挨东端楼梯间西侧，从外廊护栏向北伸出
const LINK = { x1: 21.5, x2: 26, z2: 13 };
// 办公室按用户图五放大：24 × 10（原来 14 × 9），给后面的博弈留空间
// z1 = 13 是南墙（连廊接进来那面），z2 = 23 是北墙
const OFF = { x1: 12, x2: 32, z1: 13, z2: 23 };

// 每层房间：x 范围 / 门（前门靠讲台黑板侧，后门靠后排）/ 北墙窗数 / 是否封死 / 是否厕所
// 教室两个门：后门在 x1 端，前门在 x2 端（x2 侧是黑板 + 讲台那一头）
const ROOMS = [
  [
    { x1: -28, x2: -14, doors: [-27.1, -15.0], win: 4, locked: true },
    { x1: -14, x2: 0, doors: [-13.1, -1.0], win: 4, locked: true },
    { x1: 0, x2: 14, doors: [0.9, 13.0], win: 4, locked: true },
    { x1: TOI.x1, x2: TOI.x2, door: 20, win: 1, toilet: true },
  ],
  [
    { x1: -28, x2: -14, doors: [-27.1, -15.0], win: 4, locked: true },
    { x1: -14, x2: 0, doors: [-13.1, -1.0], win: 4, locked: true },
    { x1: 0, x2: 14, doors: [0.9, 13.0], win: 4, locked: true },
    { x1: TOI.x1, x2: TOI.x2, door: 20, win: 1, toilet: true },
  ],
  [
    { x1: -28, x2: -14, doors: [-27.1, -15.0], win: 4, locked: true },   // 教室（伪）
    { x1: -14, x2: 0, doors: [-13.1, -1.0], win: 4 },                    // 教室（真）= 主教室
    { x1: 0, x2: 14, doors: [0.9, 13.0], win: 4, locked: true },         // 教室（伪）
    { x1: TOI.x1, x2: TOI.x2, door: 20, win: 1, toilet: true },
  ],
];

const CLASSROOM = { x1: -14, x2: 0, z1: Z0, z2: 0, floor: 2 };  // 主教室平面矩形 + 所在层
const SEAT = new THREE.Vector3(-6.98, 2 * FH + 0.05, -8.4);

// 同学模型面向 -z，调用方转向教室的 +x 黑板方向。
function studentPose(ink, pose) {
  const g = new THREE.Group();
  const mat = makeInkMaterial({ ink });
  const dark = makeInkMaterial({ ink: INK.BLACK });
  const joints = [];
  const joint = (x, y) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    joints.push(pivot);
    return pivot;
  };
  const limb = (a, b, radius, material = mat, parent = g) => {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const curve = new THREE.QuadraticBezierCurve3(
      start, start.clone().add(end).multiplyScalar(0.5).add(new THREE.Vector3(0, -0.012, 0)), end
    );
    parent.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 4, radius, 5, false), material));
  };
  const ball = (x, y, z, sx, sy, sz, material = mat, parent = g) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    parent.add(mesh);
    return mesh;
  };
  if (pose === 'stand') {
    ball(0, 1.12, 0, 0.19, 0.28, 0.15);
    ball(0, 1.37, -0.02, 0.085, 0.09, 0.075);
    ball(0, 1.52, -0.05, 0.16, 0.17, 0.15);
    ball(0, 1.62, -0.035, 0.165, 0.09, 0.15, dark);
    ball(0, 1.51, -0.185, 0.045, 0.05, 0.055);
    for (const side of [-1, 1]) {
      const leg = joint(side * 0.12, 0.92);
      limb([side * 0.12, 0.92, 0], [side * 0.15, 0.51, -0.01], 0.065, mat, leg);
      limb([side * 0.15, 0.51, -0.01], [side * 0.15, 0.12, 0.02], 0.05, mat, leg);
      ball(side * 0.15, 0.07, -0.07, 0.10, 0.06, 0.15, dark, leg);
      const arm = joint(side * 0.17, 1.27);
      limb([side * 0.17, 1.27, 0], [side * 0.23, 1.06, 0.01], 0.045, mat, arm);
      limb([side * 0.23, 1.06, 0.01], [side * 0.23, 0.88, -0.08], 0.04, mat, arm);
    }
  } else if (pose === 'squat') {
    ball(0, 0.58, -0.09, 0.19, 0.25, 0.15);
    ball(0, 0.79, -0.16, 0.085, 0.09, 0.075);
    ball(0, 0.91, -0.18, 0.16, 0.17, 0.15);
    ball(0, 1.01, -0.165, 0.165, 0.09, 0.15, dark);
    ball(0, 0.90, -0.315, 0.045, 0.05, 0.055);
    for (const side of [-1, 1]) {
      limb([side * 0.12, 0.39, 0.04], [side * 0.20, 0.38, -0.26], 0.065);
      limb([side * 0.20, 0.38, -0.26], [side * 0.18, 0.10, -0.17], 0.05);
      ball(side * 0.18, 0.06, -0.23, 0.10, 0.06, 0.15, dark);
      limb([side * 0.16, 0.70, -0.11], [side * 0.21, 0.48, -0.23], 0.045);
      limb([side * 0.21, 0.48, -0.23], [side * 0.16, 0.48, -0.39], 0.04);
    }
  } else {
    for (const side of [-1, 1]) {
      limb([side * 0.12, 0.53, 0], [side * 0.15, 0.59, -0.29], 0.055);
      limb([side * 0.15, 0.59, -0.29], [side * 0.15, 0.12, -0.38], 0.045);
      ball(side * 0.15, 0.07, -0.46, 0.10, 0.055, 0.17, dark);
    }
    ball(0, 0.78, -0.06, 0.19, 0.28, 0.15);
    ball(0, 1.03, -0.09, 0.085, 0.09, 0.075);
    ball(0, 1.18, -0.12, 0.16, 0.17, 0.15);
    ball(0, 1.28, -0.105, 0.165, 0.09, 0.15, dark);
    ball(0, 1.17, -0.255, 0.045, 0.05, 0.055);
    for (const side of [-1, 1]) {
      limb([side * 0.17, 0.91, -0.08], [side * 0.21, 0.79, -0.28], 0.04);
      limb([side * 0.21, 0.79, -0.28], [side * 0.17, 0.80, -0.54], 0.035);
      ball(side * 0.17, 0.80, -0.56, 0.045, 0.025, 0.055);
    }
  }
  for (const group of [g, ...joints]) {
    const geometries = new Map();
    for (const mesh of group.children) {
      mesh.updateMatrix();
      mesh.geometry.applyMatrix4(mesh.matrix);
      if (!geometries.has(mesh.material)) geometries.set(mesh.material, []);
      geometries.get(mesh.material).push(mesh.geometry);
    }
    group.clear();
    for (const [material, parts] of geometries) {
      const geometry = mergeGeometries(parts);
      for (const part of parts) part.dispose();
      geometry.translate(-group.position.x, -group.position.y, 0);
      geometry.computeBoundingSphere();
      group.add(new THREE.Mesh(geometry, material));
    }
  }
  if (joints.length) {
    g.add(...joints);
    const cycle = 2 * Math.PI;
    let phase = 0;
    function applyPhase(next) {
      phase = Number.isFinite(next) ? THREE.MathUtils.euclideanModulo(next, cycle) : 0;
      const swing = Math.sin(phase) * 0.42;
      for (const [index, pivot] of joints.entries()) {
        pivot.rotation.x = (index === 0 || index === 3) ? swing : -swing;
      }
    }
    g.userData.setWalking = (moving, speed, dt) => applyPhase(moving ? phase + speed * dt * 5.5 : 0);
    g.userData.getWalkingState = () => ({ phase });
    g.userData.setWalkingState = state => applyPhase(state?.phase);
  }
  return g;
}

export function buildSchool(scene, world, random = Math.random) {
  const B = createBuilder(scene, world);
  const { box, slab, tiledFloor, wallX, wallZ, winFrame, stairs, rail, cyl, cone, collider, finish } = B;

  const pickups = [];
  const desks = [];
  const students = [];
  const interactables = [];
  const opening = { rearDoor: null, frontDoor: null, friend: null, classmates: [], book: null, desk: null };
  const teachers = [];
  const officeTeachers = [];
  // 落地书堆的位置（{x, z, y, w, d, h}）。办公室老师的听声判定要用它算
  // "玩家离书堆多近、跑得多快"，见 game.js 的 updateOffice()。
  const officeBooks = [];

  function makeDoor(id, x, y, z, width = 1.24, height = 2.2,
    { swing = 1, ink = INK.RED, initiallyOpen = false } = {}) {
    const thickness = 0.12;
    const door = box(x, y, z, width, height, thickness, { dynamic: true, ink });
    const hingeX = x - width / 2;
    door.mesh.geometry.translate(width / 2, 0, 0);
    door.mesh.position.x = hingeX;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.12), makeInkMaterial({ ink: INK.ORANGE }));
    handle.position.set(width - 0.18, 0, 0.1);
    door.mesh.add(handle);
    const bounds = door.collider;
    const duration = 2.4;
    let progress = Number(initiallyOpen);
    let target = progress;

    function applyProgress(reindex = true) {
      const angle = THREE.MathUtils.smoothstep(progress, 0, 1) * Math.PI / 2;
      door.mesh.rotation.y = -swing * angle;
      const cos = progress === 1 ? 0 : Math.cos(angle);
      const sin = Math.sin(angle);
      const dx = thickness / 2 * sin;
      const dz = thickness / 2 * cos;
      const extentZ = swing * width * sin;
      const minX = hingeX - dx;
      const maxX = hingeX + width * cos + dx;
      const minZ = z + Math.min(0, extentZ) - dz;
      const maxZ = z + Math.max(0, extentZ) + dz;
      // A moved collider stays in the same hash buckets until a bound crosses a cell edge.
      const crossedCell = Math.floor(minX / world.cell) !== Math.floor(bounds.min.x / world.cell)
        || Math.floor(maxX / world.cell) !== Math.floor(bounds.max.x / world.cell)
        || Math.floor(minZ / world.cell) !== Math.floor(bounds.min.z / world.cell)
        || Math.floor(maxZ / world.cell) !== Math.floor(bounds.max.z / world.cell);
      bounds.min.x = minX;
      bounds.max.x = maxX;
      bounds.min.z = minZ;
      bounds.max.z = maxZ;
      if (reindex && crossedCell) world.finalize();
    }

    const entry = {
      id,
      type: 'door',
      locked: false,
      // 记下门洞本身的位置和宽度：教室老师的视线判定要判断
      // "玩家是不是正好站在某个开着的门的门洞里"（门开着就该看得见）。
      x,
      z,
      width,
      height,
      floorY: y,
      get label() { return target === 1 ? '关门' : '开门'; },
      get isOpen() { return progress === 1; },
      get collider() { return bounds; },
      mesh: door.mesh,
      interact() {
        if (this.locked) return false;
        this.setOpen(target === 0);
      },
      setOpen(open) {
        progress = target = open ? 1 : 0;
        applyProgress();
      },
      animateOpen(open = true) {
        target = open ? 1 : 0;
        return true;
      },
      update(dt) {
        if (progress === target || !Number.isFinite(dt) || dt <= 0) return;
        const remaining = target - progress;
        const step = dt / duration;
        progress = step >= Math.abs(remaining) ? target : progress + Math.sign(remaining) * step;
        applyProgress();
      },
      getState() {
        return { progress, target };
      },
      setState(state) {
        if (!Number.isFinite(state?.progress)) return;
        progress = THREE.MathUtils.clamp(state.progress, 0, 1);
        target = state.target === 0 || state.target === 1 ? state.target : Math.round(progress);
        applyProgress();
      },
    };
    bounds.data.door = entry;
    if (initiallyOpen) applyProgress(false);
    interactables.push(entry);
    return entry;
  }

  // ---------------- 地面 / 操场 ----------------
  box(0, -1.02, 0, 320, 1, 320, { ink: INK.GREEN });         // 大地（顶面 -0.02）

  // ---------------- 楼板 ----------------
  for (let f = 0; f < FLOORS; f++) {
    const y = f * FH;
    if (f === 0) {
      slab(X0, Z0, X1, Z1, y, 0.3);                          // 1F 整层
    } else {
      slab(-28, Z0, 26, HZ, y, 0.3);                         // 教室 + 走廊内带（避开两端梯井）
      slab(X0, HZ, X1, Z1, y, 0.3);                          // 外廊带（含梯井前沿）
    }
    slab(TOI.x1, TZ0, TOI.x2, Z0, y, 0.3);                   // 厕所加深段
  }

  // ---------------- 双跑楼梯（东西各一部，贯通三层） ----------------
  // stairSpots[floor] = 该层楼梯口（站在这里按 E 换层）
  const stairSpots = [];
  for (const [sx1, sx2] of [[SW.x1, SW.x2], [SE.x1, SE.x2]]) {
    const half = (sx2 - sx1) / 2;
    const base = stairSpots.length;
    for (let f = 0; f < FLOORS; f++) {
      stairSpots.push({
        x: sx1 + half / 2, z: HZ + 0.75, y: f * FH,
        floor: f, upTo: null, downTo: null, well: sx1 === SW.x1 ? 'W' : 'E',
      });
    }
    for (let f = 0; f < FLOORS; f++) {
      if (f > 0) stairSpots[base + f].downTo = base + f - 1;
      if (f < FLOORS - 1) stairSpots[base + f].upTo = base + f + 1;
    }
    for (let L = 0; L < FLOORS - 1; L++) {
      const y0 = L * FH;
      // side: 0 —— 楼梯间里那两跑不要两侧的实心侧板。
      // 侧板是从地面一路堆到该级高度的薄片，本来用来拼侧面的锯齿轮廓，
      // 但在楼梯间里它变成一整面挡在踏步旁边的板子（用户截图要求撤掉）。
      // 撤掉之后只剩悬空的踏板 + 踢面，从下面/侧面看就是干净的锯齿。
      stairs(sx1 + half / 2, y0, HZ, '-z', FLIGHT, half - 0.12, { run: RUN, rise: RISE, side: 0, handrailSide: 1 });
      slab(sx1, LAND.z1, sx2, LAND.z2, y0 + FH / 2, 0.26);
      stairs(sx2 - half / 2, y0 + FH / 2, LAND.z2, '+z', FLIGHT, half - 0.12, { run: RUN, rise: RISE, side: 0, handrailSide: 1 });
      rail(sx1, LAND.z1, sx2, LAND.z1, y0 + FH / 2, { ink: INK.BLACK });
    }
  }

  // 三楼东梯井西半边是楼板落差，东半边接下行踏步。
  const eastWellMiddle = (SE.x1 + SE.x2) / 2;
  rail(SE.x1, HZ, eastWellMiddle, HZ, (FLOORS - 1) * FH,
    { ink: INK.BLACK, bars: 0.24, mid: true, collisionHeight: FH });

  const stairDoorGap = [1.1, 2.5, 0, 2.2];
  // 西楼梯外墙上的门扇从楼梯间一侧解锁，向楼梯间贴墙打开。
  const hallwayGate = (() => {
    const [z1, z2, , height] = stairDoorGap;
    const width = z2 - z1;
    const x = SW.x2 - 0.03;
    const y = (FLOORS - 1) * FH;
    const z = (z1 + z2) / 2;
    const thickness = 0.12;
    const { mesh, collider: bounds } = box(x, y, z, thickness, height, width, { dynamic: true, ink: INK.RED });
    mesh.geometry.translate(0, 0, -width / 2);
    mesh.position.z = z2;
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.095, 0.12), makeInkMaterial({ ink: INK.ORANGE }));
    handle.position.set(0, 0, 0.18 - width);
    mesh.add(handle);
    let open = false;
    const entry = {
      id: 'hallway-gate', type: 'hallwayGate', label: '查看楼梯门', mesh, x, z, floorY: y, width, height,
      get isOpen() { return open; },
      get collider() { return bounds; },
      canOpenFrom(player) { return player?.body.pos.x < SW.x2; },
      interact(player, notify) {
        if (open) return false;
        if (!this.canOpenFrom(player)) {
          notify?.('从另一头关上了');
          return false;
        }
        this.setState({ open: true });
        return true;
      },
      getState() { return { open }; },
      setState(state) {
        const next = state?.open === true;
        if (next === open) return;
        open = next;
        mesh.rotation.y = open ? Math.PI / 2 : 0;
        bounds.min.x = open ? x - width : x - thickness / 2;
        bounds.max.x = open ? x : x + thickness / 2;
        bounds.min.z = open ? z2 - thickness / 2 : z1;
        bounds.max.z = open ? z2 + thickness / 2 : z2;
        world.finalize();
      },
    };
    bounds.data.door = entry;
    interactables.push(entry);
    return entry;
  })();

  const eastStairDoorZ = 1.66;
  const eastStairDoorWidth = stairDoorGap[1] - stairDoorGap[0];
  const eastStairDoorHeight = stairDoorGap[3];
  const eastStairDoorGap = [eastStairDoorZ - eastStairDoorWidth / 2, eastStairDoorZ + eastStairDoorWidth / 2, 0, eastStairDoorHeight];
  {
    const x = SE.x1 - 0.03;
    const { mesh, collider: bounds } = box(x, FH, eastStairDoorZ, 0.12, eastStairDoorHeight, eastStairDoorWidth,
      { dynamic: true, ink: INK.RED });
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.095, 0.12), makeInkMaterial({ ink: INK.ORANGE }));
    handle.position.z = 0.18 - eastStairDoorWidth / 2;
    mesh.add(handle);
    const entry = {
      id: 'east-stair-door-2f', type: 'door', label: '查看楼梯门', locked: true, isOpen: false,
      x, z: eastStairDoorZ, floorY: FH, width: eastStairDoorWidth, height: eastStairDoorHeight, mesh, collider: bounds,
      interact(_player, notify) {
        notify?.('门从另一边锁上了');
        return false;
      },
    };
    bounds.data.door = entry;
    interactables.push(entry);
  }

  // ---------------- 外墙 + 房间 ----------------
  for (let f = 0; f < FLOORS; f++) {
    const y = f * FH;
    const rooms = ROOMS[f];

    // 教室北墙（-z）开窗：每间 4 扇
    const northGaps = [];
    for (const r of rooms) {
      if (r.toilet) continue;
      const span = r.x2 - r.x1;
      for (let i = 0; i < r.win; i++) {
        const cx = r.x1 + span * (i + 0.5) / r.win;
        const w = Math.min(1.8, span / r.win * 0.66);
        northGaps.push([cx - w / 2, cx + w / 2, 1.15, 2.7]);
      }
    }
    wallX(-28, TOI.x1, Z0, y, FH, 0.4, northGaps);
    for (const g of northGaps) {
      winFrame((g[0] + g[1]) / 2, y + g[2], g[3] - g[2], Z0 + 0.24, g[1] - g[0], 'x');
    }

    // 楼梯间北墙比教室浅（双跑只到 -4.6），两端各留一个凹口，窗直接对外
    const stairGaps = [[-32.5, -29.5, 1.2, 2.9], [28.5, 31.5, 1.2, 2.9]];
    wallX(X0, -28, STZ0, y, FH, 0.4, stairGaps);
    wallX(26, X1, STZ0, y, FH, 0.4, stairGaps);
    winFrame(-31, y + 1.2, 1.7, STZ0 + 0.24, 3.0, 'x');
    winFrame(30, y + 1.2, 1.7, STZ0 + 0.24, 3.0, 'x');

    // 厕所北墙（更深）+ 最里面高处开窗
    wallX(TOI.x1, TOI.x2, TZ0, y, FH, 0.4, [[18.4, 21.6, 2.5, 3.4]]);
    wallZ(TZ0, Z0, TOI.x1, y, FH, 0.4);
    wallZ(TZ0, Z0, TOI.x2, y, FH, 0.4);
    winFrame(20, y + 2.5, 0.9, TZ0 + 0.24, 3.2, 'x');

    // 东西山墙
    wallZ(Z0, Z1, X0, y, FH, 0.4);
    wallZ(Z0, Z1, X1, y, FH, 0.4);

    // 楼梯间外廊侧封墙 + 大窗
    wallX(X0, -28, Z1, y, FH, 0.4, [[-32.5, -29.5, 1.2, 2.9]]);
    wallX(26, X1, Z1, y, FH, 0.4, [[28.5, 31.5, 1.2, 2.9]]);
    winFrame(-31, y + 1.2, 1.7, Z1 - 0.24, 3.0, 'x');
    winFrame(30, y + 1.2, 1.7, Z1 - 0.24, 3.0, 'x');

    // 楼梯间与走廊之间的隔墙（留 1.4m 门洞）
    wallZ(0, Z1, SW.x2, y, FH, 0.35, [stairDoorGap]);
    wallZ(0, Z1, SE.x1, y, FH, 0.35, [f === 1 ? eastStairDoorGap : stairDoorGap]);

    // 房间前墙（走廊侧 z=0）：前后两个门 + 四个观察窗（左右各两个）
    const walls = new Set();
    for (const r of rooms) {
      walls.add(r.x1); walls.add(r.x2);
      // 教室：后门贴 x1 端、前门贴 x2 端（前门那侧是黑板讲台）
      // 厕所只有中间一个门
      const doors = r.doors || [r.door];
      const gaps = [];
      for (const d of doors) gaps.push([d - 0.62, d + 0.62, 0, 2.2]);
      // 图纸：每个教室都开四个窗户，左右各两个 —— 后门那侧两个、前门那侧两个，
      // 中间留 2.4m 实墙（不然四扇窗连成一片玻璃幕墙，看不出"左右各两个"）
      const winSpans = r.toilet ? [] : [
        [r.x1 + 1.9, r.x1 + 3.6], [r.x1 + 4.1, r.x1 + 5.8],
        [r.x2 - 5.8, r.x2 - 4.1], [r.x2 - 3.6, r.x2 - 1.9],
      ];
      for (const w of winSpans) gaps.push([w[0], w[1], 1.15, 2.6]);
      wallX(r.x1, r.x2, 0, y, FH, 0.4, gaps);
      if (!r.toilet) {
        const main = f === CLASSROOM.floor && r.x1 === CLASSROOM.x1;
        for (let i = 0; i < doors.length; i++) {
          const door = makeDoor(`classroom-${f}-${r.x1}-${i}`, doors[i], y, 0, undefined, undefined,
            { initiallyOpen: main && i === 1 });
          if (main) opening[i === 0 ? 'rearDoor' : 'frontDoor'] = door;
        }
      }
      if (!r.toilet) {
        for (const w of winSpans) winFrame((w[0] + w[1]) / 2, y + 1.15, 1.45, 0.24, w[1] - w[0], 'x');
      } else {
        box(r.door, y + 2.24, 0.0, 1.5, 0.1, 0.12, { noCollide: true, ink: INK.BLACK });  // 门帘杆
        const sign = new THREE.Group();
        sign.name = 'WC';
        sign.position.set(r.door - 1, y + 2.16, 0.22);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.32, 0.045),
          makeInkMaterial({ ink: INK.BLUE, shadeBias: 1 }));
        sign.add(plate);
        const letters = [
          [[-0.23, 0.095], [-0.185, 0.095], [-0.16, -0.035], [-0.123, 0.095], [-0.083, 0.095],
            [-0.046, -0.035], [-0.021, 0.095], [0.024, 0.095], [-0.02, -0.095], [-0.065, -0.095],
            [-0.103, 0.025], [-0.141, -0.095], [-0.186, -0.095]],
          [[0.218, 0.095], [0.218, 0.055], [0.112, 0.055], [0.09, 0.034], [0.09, -0.034],
            [0.112, -0.055], [0.218, -0.055], [0.218, -0.095], [0.095, -0.095], [0.048, -0.05],
            [0.048, 0.05], [0.095, 0.095]],
        ].map(points => new THREE.Shape(points.map(([x, yy]) => new THREE.Vector2(x, yy))));
        const text = new THREE.Mesh(new THREE.ShapeGeometry(letters), makeInkMaterial({ ink: INK.BLUE, fill: true }));
        text.position.z = 0.026;
        sign.add(text);
        scene.add(sign);
      }
    }
    for (const wx of walls) wallZ(Z0, 0, wx, y, FH, 0.35);

    // 外廊护栏（1F 是地面不做；3F 在连廊口 x21.5~26 断开）
    if (f > 0) {
      const openL = f === FLOORS - 1 ? LINK.x1 : 1e9;
      const openR = f === FLOORS - 1 ? LINK.x2 : 1e9;
      if (openL > -28) rail(-28, Z1, Math.min(openL, 26), Z1, y, { ink: INK.BLACK, bars: 0.24, mid: true, collisionHeight: FH });
      if (openR < 25.9) rail(openR, Z1, 26, Z1, y, { ink: INK.BLACK, bars: 0.24, mid: true, collisionHeight: FH });
    }

    // 走廊生活道具：垃圾桶 / 灭火器箱 / 饮水机
    if (f > 0) {
      cyl(-20, y, 2.95, 0.26, 0.78, { ink: INK.BLACK, seg: 12 });          // 垃圾桶
      box(-5, y, 2.85, 0.62, 1.05, 0.42, { ink: INK.RED });                // 灭火器箱
      if (f !== 2) {
        box(8, y, 2.8, 0.7, 1.0, 0.55, { ink: INK.BLUE });                 // 饮水机
        cyl(8, y + 1.0, 2.8, 0.24, 0.5, { ink: INK.BLUE, seg: 10 });       // 水桶
      }
      box(-31, y + 1.55, Z1 - 0.22, 0.9, 0.5, 0.06, { noCollide: true, ink: INK.BLACK });  // 楼层牌
      box(29, y + 1.55, Z1 - 0.22, 0.9, 0.5, 0.06, { noCollide: true, ink: INK.BLACK });
    }
    // 3F 走廊横幅：挂在走廊天花板下沿（不挡"低头看楼下"的视线）
    if (f === FLOORS - 1) {
      box(-8, y + 2.86, Z1 - 0.42, 7.2, 0.62, 0.05, { noCollide: true, ink: INK.RED, fill: true });
      box(-8, y + 2.86, Z1 - 0.4, 7.4, 0.05, 0.05, { noCollide: true, ink: INK.BLACK });
      box(-8, y + 3.43, Z1 - 0.4, 7.4, 0.05, 0.05, { noCollide: true, ink: INK.BLACK });
      // 两条吊绳挂到天花板
      box(-11.3, y + 3.48, Z1 - 0.4, 0.04, 0.5, 0.04, { noCollide: true, ink: INK.BLACK });
      box(-4.7, y + 3.48, Z1 - 0.4, 0.04, 0.5, 0.04, { noCollide: true, ink: INK.BLACK });
    }

    // 屋顶（最上层）
    if (f === FLOORS - 1) {
      box((X0 + X1) / 2, y + FH, (TZ0 + Z1) / 2, X1 - X0, 0.3, Z1 - TZ0, { ink: INK.BLACK });
    }
  }

  // ---------------- 各层教室 ----------------
  for (let f = 0; f < FLOORS; f++) for (const room of ROOMS[f]) {
    if (room.toilet) continue;
    const y = f * FH;
    const offset = room.x2;
    const main = f === CLASSROOM.floor && room.x2 === CLASSROOM.x2;
    // 黑板贴东墙内侧：东墙在 x=0（厚 0.35，内表面 -0.175）。黑板厚 0.1，中心放到 -0.25
    // 才留出 0.025 的间隙，否则整块黑板会陷进墙里只剩 z-fighting。
    box(offset - 0.25, y + 1.35, -5, 0.1, 1.4, 6, { noCollide: true, ink: INK.BLACK, fill: true });
    box(offset - 0.22, y + 2.78, -5, 0.06, 0.42, 8.4, { noCollide: true, ink: INK.RED, fill: true });
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext && canvas.getContext('2d');
      if (ctx) {
        canvas.width = 1024; canvas.height = 256;
        ctx.fillStyle = '#ffffff'; ctx.font = '48px sans-serif';
        const lessons = [
          ['语文：劝学', '青，取之于蓝，而青于蓝'],
          ['English: The natural world', 'Protect nature, protect our future.'],
          ['历史：文明的交流', '丝绸之路 · 古代文明'],
          ['地理：地球运动', '自转与公转 · 昼夜交替'],
          ['生物：细胞的结构', '细胞膜 · 细胞质 · 细胞核'],
          ['数学：函数', 'f(x) = ax² + bx + c'],
          ['语文：诗歌鉴赏', '意象 · 情感 · 表达'],
          ['English: Our school', 'Learning is a lifelong journey.'],
          ['历史：近代中国', '探索 · 变革 · 发展'],
        ];
        const lesson = lessons[f * 3 + ROOMS[f].filter(r => !r.toilet).indexOf(room)];
        ctx.fillText(lesson[0], 50, 90);
        ctx.fillText(lesson[1], 50, 180);
        const text = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 1.2),
          new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, side: THREE.DoubleSide }));
        text.position.set(offset - 0.31, y + 2.05, -5);
        text.rotation.y = -Math.PI / 2;
        scene.add(text);
      }
    }
    box(offset - 1.25, y, -5, 2.5, 0.18, 6, { ink: INK.BLUE });
    box(offset - 2, y + 0.18, -5, 0.65, 0.68, 1.35, { ink: INK.BLUE });
    box(offset - 2, y + 0.86, -5, 0.9, 0.1, 1.65, { ink: INK.ORANGE });
    box(offset - 2.34, y + 0.25, -5, 0.08, 0.55, 1.35, { noCollide: true, ink: INK.RED });
    box(offset - 2, y + 0.18, -5, 0.85, 0.1, 1.55, { noCollide: true, ink: INK.BLACK });
    teachers.push({ position: new THREE.Vector3(offset - 1.1, y + 0.18, -5), ink: INK.RED, rotationY: -Math.PI / 2 });
    const colsX = [-9.2, -6.2, -3.72].map(x => x + offset);
    const rowsZ = [-8.4, -6.15, -3.9, -1.65];
    const chairInk = [INK.BLUE, INK.BLACK, INK.ORANGE, INK.BLACK];
    function deskAndChair(x, z) {
      const cx = x - 0.78;
      const isPlayerSeat = main && Math.abs(cx - SEAT.x) < 0.01 && Math.abs(z - SEAT.z) < 0.01;
      // 桌斗和桌面都有实体，桌斗下沿给 0.64m 的蹲姿留出通过空间。
      const tag = main ? 'classroom-desk' : undefined;
      const desktop = box(x, y + 0.70, z, 0.78, 0.09, 1.24, { dynamic: isPlayerSeat, ink: INK.ORANGE, tag });
      box(x - 0.03, y + 0.67, z, 0.62, 0.06, 1.02, { ink: INK.BLUE, tag });
      for (const dx of [-0.30, 0.30]) {
        for (const dz of [-0.52, 0.52]) {
          box(x + dx, y, z + dz, 0.055, 0.70, 0.055, { noCollide: true, ink: INK.BLACK });
        }
      }
      // 桌下横撑，让椅子与桌子在视觉上是一套家具。
      box(x - 0.30, y + 0.22, z, 0.04, 0.04, 1.04, { noCollide: true, ink: INK.BLACK });
      box(x + 0.30, y + 0.22, z, 0.04, 0.04, 1.04, { noCollide: true, ink: INK.BLACK });

      const chair = box(cx, y + 0.43, z, 0.50, 0.08, 0.52, { dynamic: isPlayerSeat, noCollide: true, ink: INK.ORANGE });
      const position = new THREE.Vector3(cx, y + 0.05, z);
      if (isPlayerSeat) {
        interactables.push({ id: 'player-seat', type: 'seat', label: '坐下', mesh: chair.mesh,
          interact(player) { player.sitAt(position, -Math.PI / 2); } });
        opening.desk = {
          id: 'opening-desk',
          type: 'desk',
          label: '翻找课桌',
          mesh: desktop.mesh,
          // The opening flow owns the paper award and inventory checks.
          interact() { return true; },
        };
        opening.book = makeOpeningBook(x, z);
        interactables.push(opening.desk, opening.book);
      }
      box(cx - 0.22, y + 0.50, z, 0.07, 0.48, 0.52, { noCollide: true, ink: INK.ORANGE });
      for (const dx of [-0.19, 0.19]) {
        for (const dz of [-0.20, 0.20]) {
          box(cx + dx, y, z + dz, 0.045, 0.43, 0.045, { noCollide: true, ink: INK.BLACK });
        }
      }
      return cx;
    }
    function booksOnDesk(x, z, index) {
      const style = index % 4;
      const book = (dx, dz, height, width, depth, ink) =>
        box(x + dx, y + 0.79 + height, z + dz, depth, 0.035, width, { noCollide: true, ink });
      if (style === 0 || style === 2) {
        // 两页略微分开，中央留出书脊线。
        book(0, -0.12, 0, 0.23, 0.31, INK.BLUE);
        book(0, 0.12, 0, 0.23, 0.31, INK.BLUE);
        box(x, y + 0.824, z, 0.31, 0.01, 0.018, { noCollide: true, ink: INK.BLACK });
      } else {
        book(0.03, 0, 0, 0.32, 0.24, INK.BLUE);
      }
      if (style === 2 || style === 3) {
        book(0.08, 0.39, 0, 0.25, 0.20, INK.RED);
        book(0.06, 0.39, 0.035, 0.24, 0.20, INK.BLACK);
        if (style === 3) book(0.04, 0.39, 0.07, 0.23, 0.19, INK.BLUE);
      }
    }
    function makeOpeningBook(x, z) {
      const mesh = new THREE.Group();
      mesh.position.set(x - 0.11, y + 0.791, z - 0.29);
      const cover = new THREE.Group();
      cover.position.y = 0.046;
      mesh.add(cover);
      const blue = makeInkMaterial({ ink: INK.BLUE, fill: true });
      const paper = makeInkMaterial({ ink: INK.BLACK });
      const rule = makeInkMaterial({ ink: INK.BLUE });
      const part = (parent, material, w, h, d, px, py, pz) => {
        const piece = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        piece.position.set(px, py, pz);
        parent.add(piece);
      };
      part(mesh, blue, 0.38, 0.01, 0.24, 0, 0.008, 0.12);
      part(mesh, paper, 0.36, 0.025, 0.224, 0, 0.024, 0.12);
      part(cover, blue, 0.38, 0.012, 0.24, 0, 0, 0.12);
      part(cover, paper, 0.34, 0.006, 0.216, 0, -0.009, 0.12);
      part(cover, paper, 0.15, 0.003, 0.10, 0.035, 0.007, 0.12);
      for (const dx of [-0.10, -0.035, 0.03, 0.095]) {
        part(mesh, rule, 0.003, 0.001, 0.14, dx, 0.037, 0.12);
        part(cover, rule, 0.003, 0.001, 0.14, dx, -0.0125, 0.12);
      }
      scene.add(mesh);
      let open = false;
      return {
        id: 'opening-book',
        type: 'book',
        get label() { return open ? '合上课本' : '翻开课本'; },
        get isOpen() { return open; },
        mesh,
        interact() {
          this.setState({ open: !open });
          return true;
        },
        getState() { return { open }; },
        setState(state) {
          open = state?.open === true;
          cover.rotation.x = open ? -Math.PI : 0;
        },
      };
    }
    let studentIndex = 0;
    for (const x of colsX) {
      for (const z of rowsZ) {
        const chairX = deskAndChair(x, z);
        if (main) desks.push({ x, z });
        const isPlayerSeat = main && Math.abs(chairX - SEAT.x) < 0.01 && Math.abs(z - SEAT.z) < 0.01;
        if (isPlayerSeat) continue;
        booksOnDesk(x, z, studentIndex);
        // The closest seat to the rear exit has a clear diagonal sightline from the player seat.
        const isFriend = main && x === colsX[0] && z === rowsZ.at(-1);
        const ink = isFriend ? INK.GREEN : chairInk[studentIndex % chairInk.length];
        let standing = false;
        let squatting = false;
        const student = new THREE.Group();
        const seatedModel = studentPose(ink, 'read');
        const standModel = isFriend ? studentPose(ink, 'stand') : null;
        const squatModel = isFriend ? studentPose(ink, 'squat') : null;
        student.add(seatedModel);
        function updatePose() {
          seatedModel.visible = !squatting && !standing;
          if (standModel) standModel.visible = !squatting && standing;
          if (squatModel) squatModel.visible = squatting;
          student.userData.pose = squatting ? 'squat' : standing ? 'stand' : 'read';
        }
        // Older classroom logic can still request sleep; students stay seated.
        student.userData.setSleeping = () => {};
        if (isFriend) {
          opening.friend = student;
          student.add(standModel, squatModel);
          student.userData.setToiletPose = value => {
            squatting = !!value;
            if (squatting) standModel.userData.setWalking(false, 0, 0);
            updatePose();
          };
          student.userData.setStanding = value => {
            standing = !!value;
            if (!standing) standModel.userData.setWalking(false, 0, 0);
            updatePose();
          };
          student.userData.setWalking = (moving, speed = 1, dt = 0) => {
            standModel.userData.setWalking(standing && moving, speed, dt);
          };
          student.userData.getWalkingState = standModel.userData.getWalkingState;
          student.userData.setWalkingState = standModel.userData.setWalkingState;
        }
        student.userData.classroom = main;
        student.position.set(chairX, y, z);
        student.rotation.y = -Math.PI / 2;
        updatePose();
        scene.add(student);
        students.push(student);
        if (main) opening.classmates.push(student);
        studentIndex++;
      }
    }
    // 西侧后墙：学习园地 + 挂钟
    box(offset - 13.7, y + 1.6, -5, 0.06, 1.6, 5, { noCollide: true, ink: INK.RED, fill: true });
    cyl(offset - 13.7, y + 3.1, -2.2, 0.26, 0.08, { ink: INK.BLACK, noCollide: true, seg: 16 });
  }

  // ---------------- 厕所内部（每层都能进） ----------------
  for (let f = 0; f < FLOORS; f++) {
    const y = f * FH;
    const partitions = [15, 17.45, 19.51, 22.35, 24.8];
    const frontZ = -11.2;
    const climbX = partitions[2], climbZ = -13.25;
    const opening = 1.1, sillHeight = 0.72;
    for (const x of partitions) {
      if (f === FLOORS - 1 && x === climbX) {
        wallZ(TZ0, climbZ - opening / 2, x, y, 2.1, 0.1);
        wallZ(climbZ + opening / 2, frontZ, x, y, 2.1, 0.1);
        const sill = box(x, y, climbZ, 0.1, sillHeight, opening, { dynamic: true, ink: INK.BLUE });
        const entry = {
          id: 'toilet-partition-climb',
          type: 'climb',
          label: '翻过隔墙',
          mesh: sill.mesh,
          isNearby(player) {
            const p = player.body.pos;
            return Math.abs(p.y - y) < 0.5 && Math.abs(p.x - x) <= 0.95 && Math.abs(p.z - climbZ) <= 0.19;
          },
          interact(player) {
            if (!this.isNearby(player)) return false;
            const side = player.body.pos.x < x ? 1 : -1;
            return player.climbTo(new THREE.Vector3(x + side * 0.68, y, climbZ), 0.88);
          },
        };
        interactables.push(entry);
      } else {
        wallZ(TZ0, frontZ, x, y, 2.1, 0.1);
      }
    }
    for (let i = 0; i < partitions.length - 1; i++) {
      const left = partitions[i], right = partitions[i + 1];
      const center = (left + right) / 2;
      const doorWidth = 1.12, halfOpening = doorWidth / 2 + 0.07;
      wallX(left, right, frontZ, y, 2.1, 0.1, [[center - halfOpening, center + halfOpening, 0, 2.1]]);
      makeDoor(`toilet-stall-${f}-${i}`, center, y + 0.14, frontZ, doorWidth, 1.9, { swing: -1, ink: INK.BLUE });

      const panX = i === 3 ? 23.64 : center;
      const panZ = -12.32;
      const porcelain = { noCollide: true, ink: INK.BLUE };
      box(panX, y + 0.012, panZ, 0.57, 0.035, 0.95, { ink: INK.BLUE });
      for (const side of [-1, 1]) {
        box(panX + side * 0.225, y + 0.047, panZ, 0.12, 0.04, 0.95, porcelain);
        for (let ridge = -2; ridge <= 2; ridge++) {
          box(panX + side * 0.225, y + 0.087, panZ + ridge * 0.12, 0.09, 0.008, 0.018, porcelain);
        }
        box(panX, y + 0.047, panZ + side * 0.38, 0.33, 0.04, 0.19, porcelain);
      }
      box(panX, y + 0.048, panZ, 0.29, 0.014, 0.56, { noCollide: true, ink: INK.BLACK, fill: true });
    }
    // 小便池靠西墙
    for (let i = 0; i < 4; i++) {
      box(TOI.x1 + 0.28, y + 0.5, -9.6 + i * 1.7, 0.3, 0.55, 0.7, { noCollide: true, ink: INK.BLUE });
    }
    // 洗手台靠门内两侧
    box(16.4, y, -1.3, 3.4, 0.82, 0.6, { ink: INK.BLUE });
    box(23.0, y, -1.3, 3.4, 0.82, 0.6, { ink: INK.BLUE });
    // 拖把池
    box(24.6, y, -8.6, 0.9, 0.6, 0.9, { ink: INK.BLUE });
  }

  // ---------------- 3F 连廊 + 另一栋楼（老师办公室） ----------------
  let officeDoor = null;          // 办公室那扇可开关的门（game.js 里交互）
  {
    const y = 2 * FH;
    const lcx = (LINK.x1 + LINK.x2) / 2;
    // 另一栋楼的楼体：从地面立到 3F 楼面
    box((OFF.x1 + OFF.x2) / 2, -0.02, (OFF.z1 + OFF.z2) / 2, OFF.x2 - OFF.x1, y + 0.02, OFF.z2 - OFF.z1, { ink: INK.BLUE });
    // 连廊地面
    slab(LINK.x1, Z1, LINK.x2, LINK.z2, y, 0.3);
    // 连廊两面护栏（实拍：混凝土柱 + 上下双横杆 + 密集竖向铁栏杆）
    rail(LINK.x1, Z1, LINK.x1, LINK.z2, y, { ink: INK.BLACK, bars: 0.22, mid: true, collisionHeight: FH });
    rail(LINK.x2, Z1, LINK.x2, LINK.z2, y, { ink: INK.BLACK, bars: 0.22, mid: true, collisionHeight: FH });
    // 顶棚 + 混凝土柱
    box(lcx, y + 3.1, (Z1 + LINK.z2) / 2, LINK.x2 - LINK.x1 + 0.5, 0.26, LINK.z2 - Z1, { ink: INK.BLACK });
    // 坑：柱子原来都放在 lcx（连廊正中），一根从地面立到 3F 的方柱正好穿过
    // 1F 那条架空连廊的走道中央 —— 一楼上楼会被一根柱子堵在路中间。
    // 现在改到连廊两侧（离护栏 0.4m），走道中线彻底让开。
    for (const z of [6.2, 10.4]) {
      for (const px of [LINK.x1 + 0.42, LINK.x2 - 0.42]) {
        box(px, -0.02, z, 0.42, y + 0.02, 0.42, { ink: INK.BLACK });
      }
    }
    // 横幅：同窗共苦战 金榜齐题名
    box(lcx, y + 2.42, LINK.z2 - 0.45, LINK.x2 - LINK.x1 - 0.2, 0.62, 0.06, { noCollide: true, ink: INK.RED, fill: true });

    // 办公室（连廊尽头）—— 按图五重做：
    //   南墙：一扇单开门（可交互开关），不是"和连廊同宽的洞"
    //   北墙：两扇窗（"窗户和原来一样放就行"）
    //   西墙：一块黑板（"左手边加块黑板"）
    //   东墙：一扇窗
    //
    // 坑：上一版把南墙开了 4.5m（=连廊宽）的洞，只拿两根门框 + 两扇贴墙的门扇撑场面，
    // 洞边和门扇之间全是大缝 —— 截图里就是"门旁边全是缝"。
    // 现在改成和教室门同规格的单门洞（1.24m），门框填满墙厚，门扇带合页能开关。
    const DOOR_W = 1.24;                              // 单开门宽（与教室门一致）
    const doorC = (LINK.x1 + LINK.x2) / 2;            // 门居中在连廊轴线上
    const dL = doorC - DOOR_W / 2, dR = doorC + DOOR_W / 2;
    const DOOR_H = 2.16;                              // 门扇净高
    // 南墙：只开一个单门洞
    wallX(OFF.x1, OFF.x2, OFF.z1, y, FH, 0.4, [[dL, dR, 0, 2.24]]);
    // 门框：两侧立柱 + 上槛，厚度顶满墙厚（0.4 → 0.46 出一点边），把洞边彻底盖住
    box(dL - 0.07, y, OFF.z1, 0.14, 2.3, 0.46, { ink: INK.BLACK });
    box(dR + 0.07, y, OFF.z1, 0.14, 2.3, 0.46, { ink: INK.BLACK });
    box(doorC, y + 2.24, OFF.z1, DOOR_W + 0.28, 0.14, 0.46, { ink: INK.BLACK });
    // 门扇：dynamic（可开关），几何原点挪到左侧合页，绕 Y 转就是开门
    const { mesh, collider: doorCollider } = makeDoor('office-door', doorC, y + 0.04, OFF.z1, DOOR_W - 0.04, DOOR_H);
    officeDoor = { mesh, collider: doorCollider };
    // 门牌（门楣上方）
    box(doorC, y + 2.42, OFF.z1 + 0.26, 1.3, 0.34, 0.06, { noCollide: true, ink: INK.BLUE });
    // 北墙两扇窗
    const nwin = [[OFF.x1 + 4.0, OFF.x1 + 7.0], [OFF.x2 - 7.0, OFF.x2 - 4.0]];
    wallX(OFF.x1, OFF.x2, OFF.z2, y, FH, 0.4, nwin.map(([a, b]) => [a, b, 1.15, 2.6]));
    for (const [a, b] of nwin) winFrame((a + b) / 2, y + 1.15, 1.45, OFF.z2 - 0.24, b - a, 'x');
    // 东墙一扇窗
    wallZ(OFF.z1, OFF.z2, OFF.x2, y, FH, 0.4, [[OFF.z1 + 4.2, OFF.z1 + 7.0, 1.15, 2.6]]);
    winFrame(OFF.z1 + 5.6, y + 1.15, 1.45, OFF.x2 - 0.24, 2.8, 'z');
    // 西墙：实墙（黑板挂在上面）
    wallZ(OFF.z1, OFF.z2, OFF.x1, y, FH, 0.4);
    // 西墙黑板（"左手边加块黑板"）—— 一整块深色板 + 银色边框 + 粉笔槽
    const bbz1 = OFF.z1 + 3.0, bbz2 = OFF.z2 - 3.0;
    const bbcz = (bbz1 + bbz2) / 2, bbW = bbz2 - bbz1;
    box(OFF.x1 + 0.25, y + 1.15, bbcz, 0.1, 1.35, bbW, { noCollide: true, ink: INK.BLACK, fill: true });
    box(OFF.x1 + 0.2, y + 1.1, bbcz, 0.06, 1.45, bbW + 0.16, { noCollide: true, ink: INK.BLACK });   // 边框（比板略大一圈，藏在后面）
    box(OFF.x1 + 0.22, y + 2.52, bbcz, 0.14, 0.12, bbW + 0.24, { noCollide: true, ink: INK.BLACK }); // 上檐
    box(OFF.x1 + 0.34, y + 1.02, bbcz, 0.22, 0.08, bbW, { noCollide: true, ink: INK.BLACK });        // 粉笔槽
    // 黑板上留几笔板书（白色细条，只是暗示）
    for (let i = 0; i < 5; i++) {
      box(OFF.x1 + 0.32, y + 1.6 + (i % 3) * 0.28, bbcz - bbW / 2 + 1.0 + i * 0.9, 0.02, 0.05, 0.7,
        { noCollide: true, ink: INK.BLACK });
    }
    // 屋顶
    box((OFF.x1 + OFF.x2) / 2, y + FH, (OFF.z1 + OFF.z2) / 2, OFF.x2 - OFF.x1 + 0.8, 0.3, OFF.z2 - OFF.z1 + 0.8, { ink: INK.BLACK });
    // 地面：水磨石质感（浅色地砖格线）
    // step 给大：这间房 20×10，2m 一格的线在透视下会变成几条粗黑斜线横穿整个地面，
    // 看着像地板上画了粗笔道；5m 一格只留几条，刚好读得出"水磨石分格"。
    tiledFloor(OFF.x1 + 0.2, OFF.z1 + 0.2, OFF.x2 - 0.2, OFF.z2 - 0.2, y + 0.01, { step: 5.0 });

    // ---- 三张正方形办公卡座（图五：每张被十字挡板分成四个工位）----
    // 排布照图五：左上、右上、右下（左下留给连廊进门那块空地）
    const DESK = 3.0;          // 正方形边长
    const PART_H = 0.62;       // 挡板高：隔断顶 = 地面往上 1.41m，比站着的人眼睛低一点
                               // （站着能探头看到对面，蹲下就完全挡住 —— 后面博弈靠这个）
    const PART_T = 0.08;       // 挡板厚
    // 房间进深 10m、卡座 3m、每张卡座外侧还要各塞一把椅子（0.5 深 + 靠背 0.07）。
    // 坑：原来两排取 z1+3.0 / z2-3.0（16 / 20），两排卡座之间只剩 1m，
    // 两把背靠背的椅子（各占 0.32m）直接叠在一起 —— 截图里就是"两张椅子交叉重叠"。
    // 现在两排各往里收到 z1+2.6 / z2-2.6（15.6 / 20.4），中间留 1.8m 走道，椅子不再打架。
    const zRow1 = OFF.z1 + 2.6;
    const zRow2 = OFF.z2 - 2.6;
    const xColL = OFF.x1 + 4.4;
    const xColR = OFF.x2 - 4.4;
    const desksAt = [
      [xColR, zRow2, [
        { x: 28.73, z: 21.26, sx: 1, sz: 1, backX: 1 },
      ]],
      [xColL, zRow1, [{ x: 14.13, z: 14.85, sx: -1, sz: -1, backX: -1 }]],
      [xColR, zRow1, []],
    ];
    const chair = (x, z, backX, backZ) => {
      const opts = { noCollide: true, ink: INK.BLACK };
      box(x, y + 0.42, z, backX ? 0.5 : 0.52, 0.08, backX ? 0.52 : 0.5, opts);
      box(x + backX * 0.285, y + 0.5, z + backZ * 0.285, backX ? 0.07 : 0.52, 0.46, backX ? 0.52 : 0.07, opts);
      for (const lx of [-1, 1]) {
        for (const lz of [-1, 1]) {
          box(x + lx * 0.2, y, z + lz * 0.2, 0.05, 0.42, 0.05, opts);
        }
      }
    };
    const desktop = (x1, z1, x2, z2) => {
      box((x1 + x2) / 2, y + 0.72, (z1 + z2) / 2, x2 - x1, 0.07, z2 - z1, { ink: INK.BLACK });
    };
    for (const [dx, dz, seats] of desksAt) {
      if (!seats.length) desktop(dx - DESK / 2, dz - DESK / 2, dx + DESK / 2, dz + DESK / 2);
      // 十字挡板：横一道、竖一道（都高 1.28，从桌面往上）
      box(dx, y + 0.79, dz, DESK, PART_H, PART_T, { ink: INK.RED });
      box(dx, y + 0.79, dz, PART_T, PART_H, DESK, { ink: INK.RED });
      // 挡板上沿的浅色压条（实拍里是灰白边）
      box(dx, y + 0.79 + PART_H, dz, DESK + 0.04, 0.06, PART_T + 0.04, { noCollide: true, ink: INK.BLACK });
      box(dx, y + 0.79 + PART_H, dz, PART_T + 0.04, 0.06, DESK + 0.04, { noCollide: true, ink: INK.BLACK });
      // 四个工位：显示器 + 文件架 + 桌上绿植 + 椅子
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const seat = seats.find((s) => s.sx === sx && s.sz === sz);
          const x1 = dx + Math.min(0, sx * DESK / 2), x2 = dx + Math.max(0, sx * DESK / 2);
          const z1 = dz + Math.min(0, sz * DESK / 2), z2 = dz + Math.max(0, sz * DESK / 2);
          if (seat) {
            // 桌沿贴近老师，座位前方仍有膝部空间。
            if (seat.backX < 0) desktop(seat.x + 0.36, z1, x2, z2);
            else desktop(x1, z1, seat.x - 0.36, z2);
            chair(seat.x, seat.z, seat.backX, 0);
            officeTeachers.push({
              position: new THREE.Vector3(seat.x, y, seat.z),
              rotationY: seat.backX * Math.PI / 2,
            });
            continue;
          }
          if (seats.length) desktop(x1, z1, x2, z2);
          box(dx + sx * DESK * 0.28, y, dz + sz * DESK * 0.28, DESK * 0.4, 0.72, DESK * 0.4,
            { noCollide: true, ink: INK.RED });
          const wx = dx + sx * DESK * 0.25, wz = dz + sz * DESK * 0.25;
          // 显示器（屏 + 底座），屏幕朝外
          box(wx - sx * 0.28, y + 0.79, wz, 0.06, 0.42, 0.62, { noCollide: true, ink: INK.BLACK });
          box(wx - sx * 0.24, y + 0.79, wz, 0.14, 0.05, 0.26, { noCollide: true, ink: INK.BLACK });
          // 文件架（斜靠在挡板边）
          box(wx + sx * 0.18, y + 0.79, wz + sz * 0.52, 0.5, 0.28, 0.1, { noCollide: true, ink: INK.BLUE });
          // 桌上小绿植
          cyl(wx + sx * 0.52, y + 0.79, wz - sz * 0.42, 0.09, 0.14, { noCollide: true, ink: INK.RED, seg: 6 });
          cone(wx + sx * 0.52, y + 0.93, wz - sz * 0.42, 0.13, 0.22, { noCollide: true, ink: INK.GREEN, seg: 6 });
          // 椅子：只放在「朝走道」的两个工位（sz 指向房间中线的那两个），
          // 四把椅子全在中间走道两侧、背对背，谁也不压谁。
          // 坑（两轮）：①原来靠背只沿 x 偏移，斜角工位上看像插进座面中间；
          //            ②改成 L 形两片靠背之后，斜着看又读成「两块板交叉重叠」。
          // 现在按用户要求，直接和食堂那把同一套参数：单靠背、四条腿内缩。
          const vacatedTeacherSeat = sx === -1 && ((dx === xColL && sz === 1) || (dz === zRow2 && sz === -1));
          if (!vacatedTeacherSeat && sz === (dz < (OFF.z1 + OFF.z2) / 2 ? 1 : -1)) {
            chair(wx, dz + sz * (DESK * 0.5 + 0.36), 0, sz);
          }
        }
      }
    }

    // ---- 生活道具（图五："盆栽、高高的作业本之类的"）----
    // 北墙下的文件柜一排
    for (let i = 0; i < 3; i++) {
      box(OFF.x1 + 3.0 + i * 2.1, y, OFF.z2 - 0.62, 1.8, 1.75, 0.55, { ink: INK.BLUE });
      // 柜门缝 + 拉手
      box(OFF.x1 + 3.0 + i * 2.1, y + 0.85, OFF.z2 - 0.9, 1.7, 0.03, 0.04, { noCollide: true, ink: INK.BLACK });
      box(OFF.x1 + 3.0 + i * 2.1, y + 0.7, OFF.z2 - 0.92, 0.28, 0.05, 0.05, { noCollide: true, ink: INK.BLACK });
    }
    // 落地书堆分布在墙边和卡座旁，给门口及两排之间的过道留空间。
    const bookStacks = [
      [13.65, 17.85, 8], [17.55, 19.65, 10], [20.65, 14.05, 7],
      [24.15, 21.55, 11], [25.15, 18.0, 8], [29.95, 15.8, 9],
    ];
    const coverInks = [INK.BLUE, INK.BLACK, INK.RED, INK.GREEN];
    for (const [index, [x, z, count]] of bookStacks.entries()) {
      const height = 0.082;
      const books = count + Math.floor(random() * 3);
      collider(x, y, z, 0.78, books * height, 0.58, { tag: 'office-books' });
      // 把书堆的位置和高度交出去：办公室老师的"听声"判定要算
      // "玩家离哪一堆书多近、走得多快"，只看碰撞标记（hitOfficeBooks）
      // 会漏掉贴着书堆擦过去、以及站在书堆边上原地踏步的情况。
      officeBooks.push({ x, z, y, w: 0.78, d: 0.58, h: books * height });
      for (let i = 0; i < books; i++) {
        const bx = x + (random() - 0.5) * 0.11;
        const bz = z + (random() - 0.5) * 0.08;
        const by = y + i * height;
        const ink = coverInks[(index + i) % coverInks.length];
        box(bx, by, bz, 0.67, 0.013, 0.5, { noCollide: true, ink, fill: true });
        box(bx, by + 0.013, bz, 0.63, 0.056, 0.46, { noCollide: true, ink: INK.BLACK });
        box(bx, by + 0.069, bz, 0.67, 0.013, 0.5, { noCollide: true, ink, fill: true });
      }
    }
    // ---- 老师办公桌的抽屉：按 F 开始，空格停针 ----
    // 原来请假条就是桌上摆着的一张小纸片，走过去按一下 F 就拿了 ——
    // 用户说"太容易拿到"。现在挪进抽屉：指针停在黄区之外会发出响声。
    // 两张坐着老师的卡座各一个抽屉，请假条随机在其中一张里。
    // 坐标都取在卡座边缘外沿一点（卡座是 3×3，中心分别在 (27.6,20.4) 和 (16.4,15.6)），
    // 玩家站在桌边就能翻，但翻出响声老师一定听得见 —— 这就是这个机制的压力来源。
    const deskSearchSpots = [
      { x: 26.6, z: 20.4, label: '靠窗那张办公桌的抽屉' },
      { x: 17.4, z: 15.6, label: '靠门那张办公桌的抽屉' },
    ];
    const arrowShape = new THREE.Shape([
      new THREE.Vector2(0, -0.31), new THREE.Vector2(0.3, 0.025), new THREE.Vector2(0.115, 0.025),
      new THREE.Vector2(0.115, 0.29), new THREE.Vector2(-0.115, 0.29),
      new THREE.Vector2(-0.115, 0.025), new THREE.Vector2(-0.3, 0.025),
    ]);
    const arrowGeometry = new THREE.ExtrudeGeometry(arrowShape, {
      depth: 0.12, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 1,
    });
    arrowGeometry.translate(0, 0, -0.06);
    const arrowMaterial = makeInkMaterial({ ink: INK.ORANGE, fill: true });
    for (const [index, spot] of deskSearchSpots.entries()) {
      // 抽屉拉手：桌沿下一条黑边，让玩家看得出"这里能翻"。
      // 必须 dynamic：交互点要有真实 mesh（updateTarget 会对每个交互物的
      // mesh 做 raycast 和高亮，mesh 为 undefined 会直接抛错）。
      const handle = box(spot.x, y + 0.58, spot.z, 0.06, 0.12, 0.5, { dynamic: true, noCollide: true, ink: INK.BLACK });
      const searchArrow = new THREE.Mesh(arrowGeometry, arrowMaterial);
      searchArrow.name = `office-desk-arrow-${index}`;
      searchArrow.position.set(spot.x, y + 1.95, spot.z);
      searchArrow.visible = false;
      scene.add(searchArrow);
      interactables.push({
        id: `office-desk-${index}`,
        type: 'deskSearch',
        label: spot.label,
        floor: 2,
        spot: new THREE.Vector3(spot.x, y, spot.z),
        mesh: handle.mesh,
        searchArrow,
        isNearby(player) {
          const p = player.body.pos;
          return Math.abs(p.y - y) < 1.2 && Math.hypot(p.x - spot.x, p.z - spot.z) < 1.6;
        },
        // 搜索和停针判定由 game.js 处理。
        interact() {
          return true;
        },
      });
    }

    // 角落的大盆栽（两个）
    for (const [px, pz] of [[OFF.x1 + 1.3, OFF.z2 - 1.3], [OFF.x2 - 1.4, OFF.z2 - 1.2]]) {
      cyl(px, y, pz, 0.32, 0.46, { ink: INK.RED, seg: 10 });                 // 花盆
      cyl(px, y + 0.46, pz, 0.09, 0.7, { ink: INK.BLACK, seg: 6 });          // 树干
      cone(px, y + 1.0, pz, 0.52, 0.9, { noCollide: true, ink: INK.GREEN, seg: 6 });
      cone(px, y + 1.62, pz, 0.34, 0.6, { noCollide: true, ink: INK.GREEN, seg: 6 });
    }
    // 饮水机 + 灭火器（原来就有，位置按新房间调整）
    box(OFF.x1 + 1.2, y, OFF.z1 + 1.4, 1.1, 1.05, 0.5, { ink: INK.BLUE });
    box(OFF.x1 + 1.2, y + 1.05, OFF.z1 + 1.4, 0.42, 0.42, 0.42, { noCollide: true, ink: INK.BLUE });
    box(OFF.x2 - 0.7, y, OFF.z1 + 0.7, 0.42, 1.1, 0.42, { ink: INK.RED });
    // 墙上贴的海报（东墙 + 北墙各一张）
    box(OFF.x2 - 0.26, y + 1.9, OFF.z1 + 2.6, 0.05, 0.7, 0.5, { noCollide: true, ink: INK.GREEN, fill: true });
    box(OFF.x1 + 9.0, y + 1.95, OFF.z2 - 0.26, 0.9, 0.6, 0.05, { noCollide: true, ink: INK.ORANGE, fill: true });
    // 窗帘（北墙两窗两侧，米色 = 纸白 + 黑描边）
    for (const [a, b] of nwin) {
      for (const s of [-1, 1]) {
        const cxp = s < 0 ? a - 0.3 : b + 0.3;
        box(cxp, y + 1.05, OFF.z2 - 0.42, 0.46, 1.7, 0.06, { noCollide: true, ink: INK.BLACK });
      }
    }
    // 吸顶灯两盏
    for (const lx of [OFF.x1 + 7.0, OFF.x2 - 7.0]) {
      box(lx, y + FH - 0.22, (OFF.z1 + OFF.z2) / 2, 2.4, 0.1, 0.5, { noCollide: true, ink: INK.BLACK });
    }
  }

  // ---------------- 校门 / 围墙 ----------------
  // 围墙、大门、门卫岗亭、旗杆、花坛全部搬到 campus.js 了（那边按校园总平面图建整个校园）。
  // 这里只留一个空占位，game.js 用 level.gate 判断能不能开；真正的大门由 campus 提供。
  const gate = null;

  const level = finish();

  return {
    playerStart: SEAT.clone(),
    seat: SEAT.clone(),
    classroom: CLASSROOM,
    opening,
    // 厕所的平面范围（x 14~26 / z -14~-10）。教导主任的"说去厕所"倒计时
    // 要靠它判断玩家到底进没进厕所 —— 不导出的话 director-behavior 只能
    // 自己猜一组魔法数，改布局就会静默失效。
    toiletBounds: { x1: TOI.x1, x2: TOI.x2, z1: TZ0, z2: -2.2 },
    students,
    desks,
    stairs: stairSpots,
    gate,
    hallwayGate,
    wire: null,
    pickups,
    bounds: level.bounds,
    floors: FLOORS,
    fh: FH,
    // 办公室那扇可交互的门（game.js 按 E 开/关）
    officeDoor,
    officeBounds: { ...OFF },
    officeDoorSpot: new THREE.Vector3((LINK.x1 + LINK.x2) / 2, 2 * FH + 0.05, OFF.z1 + 0.9),
    officeBooks,
    teachers,
    officeTeachers,
    interactables,
  };
}
