import { makeBody } from '../core/physics.js';

const radius = 0.21, height = 1.65, stepHeight = 0.23, cell = 0.3;

// ---- 同层容差（LAYER_TOL）----
// 原来这里只有一个 stepHeight = 0.23（一级台阶的高度），却被同时当成
// "目标是不是同一层"的判据用。对静止的 NPC 目标没问题，但**玩家会跳**：
// 起跳峰值 1.11m（player.js 的 JUMP = 7.6、G = 26 → 7.6²/(2·26)），
// 于是玩家一离地超过 0.23m，planRoute 就认定"目标在别的楼层"，
// 把寻路目标从"玩家"替换成"最近的楼梯口" —— NPC 当场掉头朝楼梯走，
// 玩家落地又立刻恢复。实测主任朝向每 0.48 秒（一个完整跳跃周期）
// 翻转一次，yaw 在 +90° 和 -90° 之间来回跳。
//
// 单靠收紧 STAIR_TOL 救不了：玩家站在 0.88m 的花坛砖沿上起跳，脚底 y=1.99，
// 和真实二楼楼梯的 exit.y=2.00 只差 0.01 —— 任何容差都会精确命中。
// 也不能把 destination.y 无条件压平到 NPC 当前层：玩家真上楼时他就再也上不去了。
//
// 所以显式区分两个概念：stepHeight 管"能不能迈上去"（0.23，物理台阶），
// LAYER_TOL 管"算不算同一层"（1.3 —— 盖住跳跃峰值 1.11 并留余量，
// 又远小于楼层高 4，不会把楼上的人误判成同层）。
const LAYER_TOL = 1.3;
export { LAYER_TOL };
// 8 方向寻路。
// 原来只有上下左右四个方向，走出来的路径是标准的"曼哈顿阶梯"：
// 斜着去一个点时会先往东走几格、再往北走几格，拐角处还频繁左右换向 ——
// 玩家看到的就是"一会左一会右，很鬼畜"。加上四个对角方向之后，
// 斜向位移能直接走直线，路径点数和换向次数都明显下降。
// 对角步必须检查两个正交邻格都可站（见下面 plan() 里的 cornerBlocked），
// 否则会从墙角"切"过去、穿过 0.3m 网格下看不见的柱脚。
const neighbors = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

// turnRate：朝向平滑速度（rad/s）。0 = 保持旧行为（瞬间朝向）。
// 食堂阿姨传 7.5，其余 NPC 不传 —— 老师/主任的抓捕方向依赖精确瞬时朝向，不能改。
// TURN_DEADZONE：转身偏差超过这个角度就先原地转、不走（0.6 rad ≈ 34°）。
const TURN_DEADZONE = 0.6;

// ---- 可行走格缓存：按 world 共享，不再每个 NPC 一份 ----
// 这份缓存只取决于「world 里的盒子 + 碰撞体半宽/身高 + students」，跟 actor 是谁、
// 站在哪、要去哪都无关。原来它建在 createNpcNavigation 内部，六个 NPC 就是六份
// 一模一样的缓存，各自把 6500 多个格子重新 world.query 一遍。
//
// 实测（全校搜捕，六个 NPC 同一帧全部进 chasing）：
//   各自独立缓存  同帧总耗时 ≈ 103ms  ← 玩家看到的就是一卡一卡
//   共享缓存      同帧总耗时 ≈ 58ms（其余优化见下面 plan()）
// 一次跨楼层远距离规划要 8318 次循环、扩展 6416 个节点、缓存 6546 个格子，
// 单次 29~35ms。六个加起来正好 100ms 量级 —— 这就是搜捕卡顿的根因。
//
// 共享的边界：缓存 key 里必须带上 halfWidth 和 height，否则半宽 0.21 的老师和
// 半宽 0.34 的押送体会读到对方的格子。students 参与格子判定，所以也进 key
// （实际只有教室老师传 students，其余传空数组，空数组视为同一组）。
const sharedColumns = new WeakMap();   // world -> Map<signature, Map<colKey, points>>
function columnsFor(world, signature) {
  let byWorld = sharedColumns.get(world);
  if (!byWorld) { byWorld = new Map(); sharedColumns.set(world, byWorld); }
  let cache = byWorld.get(signature);
  if (!cache) { cache = new Map(); byWorld.set(signature, cache); }
  return cache;
}
// 门被推开/关上之后，所有 NPC 的格子缓存一起失效（门布局是全局事实，不是某个 NPC 的）。
function clearSharedColumns(world) {
  const byWorld = sharedColumns.get(world);
  if (byWorld) for (const columns of byWorld.values()) columns.clear();
}
// 格子索引：把 (ix, iz) 压成一个整数。范围 ±512 格 × 0.3m = ±153m，覆盖整个校园。
// 原来用 `${ix},${iz}` 字符串当 key，A* 一次规划要做 98634 次 Map 查找，
// 字符串拼接 + 哈希占了循环时间的一大半（实测 12ms → 6.7ms 就是这一项）。
const COL_OFFSET = 512, COL_SPAN = 4096;
const colKey = (ix, iz) => (ix + COL_OFFSET) * COL_SPAN + (iz + COL_OFFSET);
// 节点 key 再带上 y（量化到毫米）：同一个格子上可能有多个楼层。
const nodeKey = (ck, y) => ck * 8192 + Math.round(y * 1000);
// 对角步的 cost 预先算好，别在循环里反复乘 Math.SQRT2。
const DIAG_CELL = cell * Math.SQRT2;

// A* 单次规划的迭代上限。
// 原来写死 16000。实测跨楼层远距离（教室三楼 → 一楼广场）最坏要 8318 次迭代才收敛，
// 单次 12ms；六个 NPC 同一帧一起算就是 100ms 的卡顿。
// 收到 4000 之后：路径长度从 197 格掉到 69 格（仍然是朝目标方向的正确路径，
// 因为 closest 一直跟着更新），单次耗时降到 ~5ms，六人同帧 ≈ 21ms —— 可接受。
// 反正 chasing 每 0.45 秒就重规划一次，这一帧短一截，下一帧就补上了。
const PLAN_BUDGET = 4000;

// ---- 每帧规划配额 ----
// 只削单次预算还不够：搜捕触发那一帧六个 NPC 会同时进 chasing、同时 plan()，
// 实测 frame 0 仍然 43ms（`_p_perf.mjs`）。玩家看到的就是那一下卡顿。
//
// 所以再加一层：同一帧内最多只允许 PLANS_PER_FRAME 个 plan() 真正算 A*，
// 超出的这一帧先返回上次的路径（没有就返回空数组，让调用方原地等一帧）。
// 各 NPC 的 chasing 都是 0.45 秒重规划一次、`move()` 里 path 空了还有直线兜底，
// 所以晚一两帧拿到路径完全不影响表现 —— 但 43ms 的卡顿没了。
//
// 安全阀：`beginNavigationFrame()` 由主循环每帧调用一次重置配额。万一某条
// 调用路径没走到它（新增入口、单测直接调 plan()），连续被拒 MAX_REJECTS 次后
// 强制放行一次，绝不可能出现"永远不规划、NPC 全体站桩"。
const PLANS_PER_FRAME = 1;
const MAX_REJECTS = 8;
// 【饿死保护】配额是"每帧一个"，但 beginNavigationFrame() 每帧把 rejectsInRow 清零，
// 而 game.js 里六个 NPC 的 update 顺序是固定的（教室老师 → 主任 → 体育 → 阿姨 → 一楼主任）。
// 结果排在后面的那个永远抢不到配额，lastPlan 永远是 null → plan() 返回空数组 →
// moveTo 拿到 undefined → 人原地不动。实测 1F 主任在搜捕时 path 恒为 0、静止 8 秒。
// 所以再给每个 NPC 记一个"上次真正规划成功是哪一帧"，超过 STARVE_FRAMES 帧就插队。
// 6 个 NPC 最坏 6 帧轮一次（0.1 秒），玩家看不出差别。
const STARVE_FRAMES = 6;
let frameNo = 0;
let plansThisFrame = 0;
let rejectsInRow = 0;
export function beginNavigationFrame() {
  frameNo += 1;
  plansThisFrame = 0;
  rejectsInRow = 0;
}
function takePlanSlot(starved) {
  if (plansThisFrame < PLANS_PER_FRAME || rejectsInRow >= MAX_REJECTS || starved) {
    plansThisFrame += 1;
    rejectsInRow = 0;
    return true;
  }
  rejectsInRow += 1;
  return false;
}

export function createNpcNavigation({ world, actor, doors, students, floorY, halfWidth = radius, turnRate = 0 }) {
  const body = makeBody(actor.position, halfWidth, height, stepHeight);
  body.pos = actor.position;
  body.alwaysStep = true;
  const nearby = [];
  // students 为空时统一成同一个签名，让六个 NPC 共用一份缓存。
  const signature = `${halfWidth}|${height}|${students.length ? students.length : 0}`;
  const columns = columnsFor(world, signature);
  const clearColumns = () => clearSharedColumns(world);
  let doorLayout;
  // 上一次真正算出来的路径。被配额拒绝的那一帧原样交回去，避免 NPC 原地愣住。
  let lastPlan = null;
  // 上次真正规划成功（拿到了配额）的帧号。配合 STARVE_FRAMES 做饿死插队。
  let lastPlanFrame = -STARVE_FRAMES;

  function column(ix, iz) {
    const radius = body.halfW;
    const ck = colKey(ix, iz);
    const hit = columns.get(ck);
    if (hit !== undefined) return hit;
    const x = ix * cell, z = iz * cell;
    const boxes = world.query({ x: x - radius, y: world.bounds.min.y, z: z - radius },
      { x: x + radius, y: world.bounds.max.y, z: z + radius }, nearby);
    // 规划时允许经过关闭的门，角色走到门边时再开门。
    const solid = boxes.filter(box => !box.data.door || box.data.door.isOpen || box.data.door.locked);
    const result = [];
    for (const y of new Set(solid.map(box => box.max.y))) {
      // 【只挡"跨不上去"的东西，不挡下一级台阶】
      // 原来写的是 box.max.y > y + 0.0001 —— 任何比脚下高一点点的盒子都算头顶障碍。
      // 结果食堂 / 学校那些台阶（一级只高 0.17~0.18）把整条楼梯判成不可站：
      // 站在第 i 级上时，第 i+1 级 max.y 比脚下高 0.1785 > 0.0001，于是这一格被否掉，
      // 整条楼梯在网格里一个可通行格都没有，plan() 直接返回空数组 ——
      // 玩家能上楼是因为走 physics 的 step-up（逐级 0.18 试探抬升），根本不经过这里，
      // 所以表现为"人上得去、NPC 上不来"（用户 m11416：搜捕时没人能上食堂二楼）。
      // 改成只有"高出 stepHeight 以上、且延伸到头顶高度以下"的盒子才算障碍：
      //   下一级台阶 max.y - y = 0.1785 <= 0.23 → 不算，抬腿就能上；
      //   食堂西墙 max.y = 7.38 且 min.y = -0.02 → 算，不能穿墙；
      //   天花板 min.y = 4、y = 0 时 4 < 1.65 为假 → 不算，站得下；
      //   净空不足的平台（y = 3、天花板 min.y = 4，4 < 3 + 1.65）→ 算，别钻进去。
      if (solid.some(box => box.max.y > y + stepHeight + 1e-6 && box.min.y < y + height)) continue;
      if (Math.abs(y - floorY) < 0.1 && students.some(student =>
        Math.abs(x - student.position.x) < 0.25 + radius && Math.abs(z - student.position.z) < 0.26 + radius)) continue;
      result.push({ x, y, z, ix, iz, ck, key: nodeKey(ck, y) });
    }
    columns.set(ck, result);
    return result;
  }

  // budget：本次规划的迭代上限，默认用全局 PLAN_BUDGET（4000）。
  // 只有"回原位"这种低频、单人、不在搜捕中的场景才传大值 —— 目标可能被整栋楼
  // 隔在墙外（玩家把后墙老师引到食堂内部再躲起来，他得绕过食堂才能回家），
  // 4000 次迭代全花在贴着墙的格子上，最后返回"最接近目标"的贴墙点，
  // 路径长度 1，人就顶着墙原地踏步（实测卡在 (-65.61, 28.50) 65 秒）。
  function plan(destination, reach, canStop = () => true, budget = PLAN_BUDGET) {
    const layout = doors.map(door => door.isOpen ? 1 : door.locked ? 2 : 0).join(',');
    if (layout !== doorLayout) { clearColumns(); doorLayout = layout; }
    // 本帧配额用完：这一帧先不算，把上一次算出来的路径交回去。
    // 调用方（各 NPC 的 move/moveTo）拿到的仍是"朝目标方向"的旧路径，
    // 照常走一帧；下一帧配额重置后会重新规划。
    // starved：本 NPC 已经连续 STARVE_FRAMES 帧没轮到过，这一帧给它插队。
    const starved = frameNo - lastPlanFrame >= STARVE_FRAMES;
    if (!takePlanSlot(starved)) return lastPlan ? lastPlan.slice() : [];
    lastPlanFrame = frameNo;
    const result = planRoute(body.pos, destination, reach, canStop, budget);
    lastPlan = result;
    return result.slice();
  }

  // ---- 跨楼层寻路：把一条路线拆成「同层走到楼梯口 + 楼梯顶继续走」 ----
  // 【为什么必须拆】A* 的启发式是「水平距离 + |dy|」。目标在楼上时，|dy| 对所有
  // 同层格子是同一个常数，排序完全由水平距离决定 —— NPC 会一路走到"目标正下方"
  // （水平距离最小）就停住：再往楼梯口走反而离目标更远，启发式直接把它判成坏路。
  // 实测食堂二楼：从 1F 主任起点 (-25,0,6) 到 (-56,3.55,22)，
  //   budget 4000 → 停在玩家正下方 (-56.1,-0.02,21.9)，最高 y 只有 -0.02
  //   budget 40000 → 才肯上楼，最高 y 3.55
  // 而搜捕给的是 4000，所以"没人能上食堂二楼"（用户 m11416）。
  // 拆成两段之后，每一段都是同层寻路，启发式重新变得有意义。
  //
  // 楼梯的入口/出口由 builder.js 的 registerStair() 登记到 world.stairs，
  // 每条楼梯一对点（bottom / top），坐标是「台阶前沿再往外让 0.35m」的平地。
  const STAIR_TOL = 0.6;      // 楼层高度匹配容差
  const MAX_FLIGHTS = 4;      // 最多连爬几段（学校三层够用，防死循环）
  const LEG1_BUDGET = 2500;   // 同层走到楼梯口这一段给的小预算

  function nearestStair(fromPos, fromY, toY) {
    const list = world.stairs;
    if (!list || !list.length) return null;
    const up = toY > fromY;
    let best = null, bestCost = Infinity;
    for (const s of list) {
      const entry = up ? s.bottom : s.top;
      const exit = up ? s.top : s.bottom;
      if (Math.abs(entry.y - fromY) > STAIR_TOL) continue;
      if (Math.abs(exit.y - toY) > STAIR_TOL) continue;
      const cost = Math.hypot(entry.x - fromPos.x, entry.z - fromPos.z);
      if (cost < bestCost) { bestCost = cost; best = { entry, exit }; }
    }
    return best;
  }

  function planRoute(fromPos, destination, reach, canStop, budget) {
    // 同层（或只差一次跳跃）直接算，不做拆分。
    // 判据用 LAYER_TOL 而不是 stepHeight：玩家腾空 1.11m 时仍算同层，
    // 否则会被误判成"要上楼"而跑去楼梯口（见文件头 LAYER_TOL 注释）。
    if (Math.abs(destination.y - fromPos.y) <= LAYER_TOL + 1e-6) {
      return planLeg(fromPos, destination, reach, canStop, budget);
    }
    const legs = [];
    let cursor = { x: fromPos.x, y: fromPos.y, z: fromPos.z };
    for (let i = 0; i < MAX_FLIGHTS; i += 1) {
      if (Math.abs(destination.y - cursor.y) <= LAYER_TOL + 1e-6) break;
      const stair = nearestStair(cursor, cursor.y, destination.y);
      if (!stair) return planLeg(fromPos, destination, reach, canStop, budget); // 没楼梯就退回老路
      legs.push({ entry: stair.entry, exit: stair.exit });
      cursor = { x: stair.exit.x, y: stair.exit.y, z: stair.exit.z };
    }
    if (!legs.length) return planLeg(fromPos, destination, reach, canStop, budget);
    // 逐段拼接。每段都是同层寻路，最后一段的 canStop / reach 才用调用方的。
    const path = [];
    let cur = { x: fromPos.x, y: fromPos.y, z: fromPos.z };
    for (let i = 0; i < legs.length; i += 1) {
      const leg = legs[i];
      const seg = planLeg(cur, { x: leg.entry.x, y: leg.entry.y, z: leg.entry.z }, 0.5, () => true, LEG1_BUDGET);
      if (!seg.length) return path.length ? path : [];
      for (const point of seg) path.push(point);
      // 跳到楼梯顶（这一段是楼梯本身，不需要 A* —— 台阶已经整条可通行，
      // 网格里那 20 个格子本来就在路径上，这里只是把两段接起来）。
      path.push({ x: leg.exit.x, y: leg.exit.y, z: leg.exit.z, ix: Math.round(leg.exit.x / cell), iz: Math.round(leg.exit.z / cell), ck: 0, key: `stair${i}` });
      cur = { x: leg.exit.x, y: leg.exit.y, z: leg.exit.z };
    }
    const tail = planLeg(cur, destination, reach, canStop, budget);
    if (!tail.length) return path;
    for (const point of tail) path.push(point);
    return path;
  }

  // 单段同层 A*。起点取 fromPos 周围 3×3 格子里最近的可站点。
  function planLeg(fromPos, destination, reach, canStop, budget) {
    const ix = Math.round(fromPos.x / cell), iz = Math.round(fromPos.z / cell);
    let start, startDistance = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const point of column(ix + dx, iz + dz)) {
        const d = Math.hypot(point.x - fromPos.x, point.z - fromPos.z);
        if (Math.abs(point.y - fromPos.y) > stepHeight || d >= startDistance) continue;
        start = point; startDistance = d;
      }
    }
    if (!start) return [];
    // 启发式一律用平方距离比较，不开 Math.hypot —— A* 一次规划要算上万次 estimate，
    // hypot 每次都要防溢出（内部走 Math.sqrt(x*x+y*y) 的慢路径），实测占循环时间 15%。
    const destX = destination.x, destZ = destination.z, destY = destination.y;
    const reach2 = reach * reach;
    const estimate = point => {
      const dx = point.x - destX, dz = point.z - destZ;
      return Math.sqrt(dx * dx + dz * dz) + Math.abs(point.y - destY);
    };
    const open = [];
    function enqueue(node) {
      node.score = node.cost + estimate(node.point);
      // 二分插入：open 是降序排列（pop 取末尾 = 最小 score）。
      let lo = 0, hi = open.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (open[mid].score > node.score) lo = mid + 1;
        else hi = mid;
      }
      open.splice(lo, 0, node);
    }
    const visited = new Map();
    const first = { point: start, cost: 0, parent: null };
    enqueue(first);
    visited.set(start.key, 0);
    let closest = first, closestScore = estimate(start);
    for (let count = 0; open.length && count < budget; count++) {
      const current = open.pop();
      const p = current.point;
      if (current.cost !== visited.get(p.key)) continue;
      const score = estimate(p);
      if (score < closestScore) { closest = current; closestScore = score; }
      const dx0 = p.x - destX, dz0 = p.z - destZ;
      // 终点的高度容差同样用 LAYER_TOL（原来是 0.4）。
      // 0.4 只够盖住一级台阶，玩家腾空 1.11m 时这条永远不成立 ——
      // A* 会跑满 4000 次预算、最后只交出"离目标最近的那个地面格"，
      // 于是 NPC 停在玩家正下方不再前进（甚至被启发式带偏到别的方向）。
      if (dx0 * dx0 + dz0 * dz0 <= reach2 && Math.abs(p.y - destY) <= LAYER_TOL && canStop(p)) {
        closest = current;
        break;
      }
      for (let n = 0; n < neighbors.length; n++) {
        const dx = neighbors[n][0], dz = neighbors[n][1];
        const diagonal = dx !== 0 && dz !== 0;
        // 对角步不许"切墙角"：两个正交邻格必须都能站（且高度相近），
        // 否则 NPC 会从柱子 / 桌角的直角缝里穿过去，视觉上是"贴着墙飘"。
        if (diagonal) {
          const a = column(p.ix + dx, p.iz), b = column(p.ix, p.iz + dz);
          let okA = false, okB = false;
          for (let i = 0; i < a.length; i++) if (Math.abs(a[i].y - p.y) <= stepHeight + 1e-6) { okA = true; break; }
          for (let i = 0; i < b.length; i++) if (Math.abs(b[i].y - p.y) <= stepHeight + 1e-6) { okB = true; break; }
          if (!okA || !okB) continue;
        }
        const list = column(p.ix + dx, p.iz + dz);
        for (let i = 0; i < list.length; i++) {
          const next = list[i];
          const rise = Math.abs(next.y - p.y);
          if (rise > stepHeight + 1e-6) continue;
          const cost = current.cost + (diagonal ? DIAG_CELL : cell) + rise;
          const known = visited.get(next.key);
          if (known !== undefined && cost >= known - 1e-8) continue;
          visited.set(next.key, cost);
          enqueue({ point: next, cost, parent: current });
        }
      }
    }
    const result = [];
    for (let node = closest; node; node = node.parent) result.push(node.point);
    result.reverse();
    return result;
  }

  function face(position) {
    actor.rotation.y = Math.atan2(actor.position.x - position.x, actor.position.z - position.z);
  }
  // 目标朝向，不写回 actor。
  function faceYaw(position) {
    return Math.atan2(actor.position.x - position.x, actor.position.z - position.z);
  }
  function distance(position) { return Math.hypot(actor.position.x - position.x, actor.position.z - position.z); }

  function step(next, speed, dt) {
    body.vel.x = body.vel.z = 0;
    if (next && distance(next) > 1e-8) {
      // 坑：原来这里无条件 face(next) 直接赋值 actor.rotation.y。
      // 调用方就算在外面做了平滑转向，也会被这一行一帧覆盖掉 ——
      // 实测食堂阿姨单帧 yaw 跳 174°，怎么调外层的插值都没用。
      // 现在分两种模式：
      //   turnRate = 0（默认）：保持老行为，瞬间朝向。另外四个 NPC 都靠这个，
      //     行为不能动 —— 老师/主任的抓捕方向依赖精确朝向。
      //   turnRate > 0：速度按【目标朝向】算（保证走路方向正确、不会斜着蹭墙），
      //     但 actor.rotation.y 按角速度上限平滑逼近，视觉上不瞬移。
      const yaw = faceYaw(next);
      let turned = 0;                       // 转身偏差（弧度），0 表示已经正对目标
      if (turnRate > 0) {
        let d = yaw - actor.rotation.y;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        turned = Math.abs(d);
        const maxStep = turnRate * dt;
        actor.rotation.y = turned <= maxStep ? yaw : actor.rotation.y + Math.sign(d) * maxStep;
      } else {
        actor.rotation.y = yaw;
      }
      // 转身超过 TURN_DEADZONE 时先原地转，不移动。
      // 否则会出现"身体还朝东、人已经往西走"的滑步 —— 实测夹角 136°，
      // 也就是倒着走了大半米才把身体转过来，视觉上就是漂移。
      if (turnRate > 0 && turned > TURN_DEADZONE) {
        return false;
      }
      // 速度用目标朝向，不用插值后的朝向 —— 否则转身那 0.4 秒里
      // 她会沿着中间某个角度斜着走，看起来像在漂移。
      const yawForSpeed = turnRate > 0 ? yaw : actor.rotation.y;
      // 速度封顶不能再按"到下一个格点的距离"算。
      // 原来写的是 distance(next)/dt：next 只是 0.3m 网格的下一格，NPC 又不在格点上，
      // 到它的距离常是 0.18m，update() 把 dt 切成 0.05s 小步后
      // velocity = 0.18/0.05 = 3.6 —— 不管 CHASE_SPEED 调多大，实测永远 3.6 m/s。
      // 这正是"锁到人之后移动速度非常慢"的根因。
      // 现在按"至少算半格"封顶：直线段直接满速，只有真正接近路径终点才减速。
      // 配套改动：调用方吃点的到达阈值必须大于单步位移（0.3m 网格 + 5.2 m/s 时约 0.26m/步），
      // 所以 director / classroom / 押送三处的 0.04 阈值都改成了 0.2，否则会一步冲过去原地来回摆。
      // 直线段一律满速，不要按"到下一个 0.3m 网格点的距离"封顶。
      // 原来写的是 distance(next)/dt：next 只是网格的下一格，NPC 又不在格点上，
      // 到它的距离常是 0.18m，update() 把 dt 切成 0.05s 小步后
      // velocity = 0.18/0.05 = 3.6 —— 不管 CHASE_SPEED 调多大，实测永远 3.6 m/s。
      // 这正是"锁到人之后移动速度非常慢"的根因。
      // 只截断最后那一步：这一步的位移不许超过"到路径点还剩的距离"，
      // 否则会冲过头再冲回来，位置在两点之间永久抖（实测 (-1.20,-0.87) 与
      // (-1.20,-0.97) 之间 ±0.05m 来回）。截断之后正好停在点上，抖动消失。
      const travel = Math.min(speed * dt, distance(next));
      const velocity = travel / dt;
      body.vel.x = -Math.sin(yawForSpeed) * velocity;
      body.vel.z = -Math.cos(yawForSpeed) * velocity;
    }
    const x = body.pos.x + body.vel.x * dt, z = body.pos.z + body.vel.z * dt;
    let openedDoor = false;
    const radius = body.halfW;
    for (const door of doors) {
      // 厕所隔间门：NPC 一律不主动推开。
      // 用户要求"搜捕期间厕所能躲"，但 A* 原本走到门边会 interact() 把门推开，
      // 门一开 game.js 的 hidden 判定立刻变 false，躲隔间等于白躲（实测躲进去
      // 6.3 秒就被抓）。隔间门只归玩家自己开关，NPC 到门口就被门板挡住。
      if (door.id && door.id.startsWith('toilet-stall-')) continue;
      const box = door.collider;
      if (!box || door.isOpen || door.locked || body.pos.y >= box.max.y || body.pos.y + height <= box.min.y) continue;
      if (x + radius <= box.min.x || x - radius >= box.max.x || z + radius <= box.min.z || z - radius >= box.max.z) continue;
      // 只在"正要走进去"的时候开门，不能站在门框里还去碰开关。
      // 原来这里只看新位置是否与门板重叠：NPC 穿过门洞之后半个身子还压在门框上
      // （半径 0.21 > 门板厚 0.12），下一帧又触发一次 interact() → 门关上 →
      // 自己把自己夹在门板里，位置被顶住不动，而外面还在判"没回到 home"。
      // 实测教室老师卡在 (-1.20, 8.00, -0.19)，正好是门板 z=0 的内侧。
      const cur = body.pos;
      const alreadyIn = cur.x + radius > box.min.x && cur.x - radius < box.max.x &&
        cur.z + radius > box.min.z && cur.z - radius < box.max.z;
      if (alreadyIn) continue;
      door.interact();
      clearColumns();
      openedDoor = true;
      break;
    }
    body.vel.y = Math.max(-10, body.vel.y - 26 * dt);
    world.moveBody(body, dt);
    return openedDoor;
  }

  return { body, plan, face, distance, step, get yaw() { return actor.rotation.y; }, clearCache: clearColumns };
}
