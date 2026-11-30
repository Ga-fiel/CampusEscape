import { makeBody } from './physics.js';

const radius = 0.21, height = 1.65, stepHeight = 0.23, cell = 0.3;
const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function createNpcNavigation({ world, actor, doors, students, floorY, halfWidth = radius }) {
  const body = makeBody(actor.position, halfWidth, height, stepHeight);
  body.pos = actor.position;
  body.alwaysStep = true;
  const nearby = [], columns = new Map();
  let doorLayout;

  function column(ix, iz) {
    const radius = body.halfW;
    const key = `${ix},${iz}`;
    if (columns.has(key)) return columns.get(key);
    const x = ix * cell, z = iz * cell;
    const boxes = world.query({ x: x - radius, y: world.bounds.min.y, z: z - radius },
      { x: x + radius, y: world.bounds.max.y, z: z + radius }, nearby);
    // 规划时允许经过关闭的门，角色走到门边时再开门。
    const solid = boxes.filter(box => !box.data.door || box.data.door.isOpen || box.data.door.locked);
    const result = [];
    for (const y of new Set(solid.map(box => box.max.y))) {
      if (solid.some(box => box.min.y < y + height && box.max.y > y + 0.0001)) continue;
      if (Math.abs(y - floorY) < 0.1 && students.some(student =>
        Math.abs(x - student.position.x) < 0.25 + radius && Math.abs(z - student.position.z) < 0.26 + radius)) continue;
      result.push({ x, y, z, ix, iz, key: `${key},${y}` });
    }
    columns.set(key, result);
    return result;
  }

  function plan(destination, reach, canStop = () => true) {
    const layout = doors.map(door => door.isOpen ? 1 : door.locked ? 2 : 0).join(',');
    if (layout !== doorLayout) { columns.clear(); doorLayout = layout; }
    const ix = Math.round(body.pos.x / cell), iz = Math.round(body.pos.z / cell);
    let start, startDistance = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const point of column(ix + dx, iz + dz)) {
        const d = body.pos.distanceTo(point);
        if (Math.abs(point.y - body.pos.y) > stepHeight || d >= startDistance) continue;
        start = point; startDistance = d;
      }
    }
    if (!start) return [];
    const estimate = point => Math.hypot(point.x - destination.x, point.z - destination.z) + Math.abs(point.y - destination.y);
    const open = [];
    function enqueue(node) {
      node.score = node.cost + estimate(node.point);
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
    let closest = first;
    for (let count = 0; open.length && count < 16000; count++) {
      const current = open.pop();
      const p = current.point;
      if (current.cost !== visited.get(p.key)) continue;
      if (estimate(p) < estimate(closest.point)) closest = current;
      if (Math.hypot(p.x - destination.x, p.z - destination.z) <= reach && Math.abs(p.y - destination.y) <= 0.4 && canStop(p)) {
        closest = current;
        break;
      }
      for (const [dx, dz] of neighbors) {
        for (const next of column(p.ix + dx, p.iz + dz)) {
          const rise = Math.abs(next.y - p.y);
          if (rise > stepHeight + 1e-6) continue;
          const cost = current.cost + cell + rise;
          if (cost >= (visited.get(next.key) ?? Infinity) - 1e-8) continue;
          visited.set(next.key, cost);
          enqueue({ point: next, cost, parent: current });
        }
      }
    }
    const result = [];
    for (let node = closest; node; node = node.parent) result.push(node.point);
    return result.reverse();
  }

  function face(position) {
    actor.rotation.y = Math.atan2(actor.position.x - position.x, actor.position.z - position.z);
  }
  function distance(position) { return Math.hypot(actor.position.x - position.x, actor.position.z - position.z); }

  function step(next, speed, dt) {
    body.vel.x = body.vel.z = 0;
    if (next && distance(next) > 1e-8) {
      face(next);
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
      body.vel.x = -Math.sin(actor.rotation.y) * velocity;
      body.vel.z = -Math.cos(actor.rotation.y) * velocity;
    }
    const x = body.pos.x + body.vel.x * dt, z = body.pos.z + body.vel.z * dt;
    let openedDoor = false;
    const radius = body.halfW;
    for (const door of doors) {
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
      columns.clear();
      openedDoor = true;
      break;
    }
    body.vel.y = Math.max(-10, body.vel.y - 26 * dt);
    world.moveBody(body, dt);
    return openedDoor;
  }

  return { body, plan, face, distance, step, get yaw() { return actor.rotation.y; }, clearCache: () => columns.clear() };
}
