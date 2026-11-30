import * as THREE from '../vendor/three/three.module.js';
import { setTeacherLookAt, setTeacherWalking } from './npc.js';

// 食堂阿姨：在一楼大厅的取餐口前面来回走。
//
// 机制（照一楼关卡方案）：
//   · 视野 10 米、正面约 70° 锥角，看到玩家就喊一句"哎，还没到饭点呢"，
//     当场加一截可疑度（有冷却，不会每帧刷）。
//   · 每 45 秒进一次后厨，离开 12 秒 —— 那 12 秒是玩家穿过大厅的窗口。
//   · 不追人。食堂是她干活的地方，跑出去追学生不合理。
//
// 为什么不接 A*：大厅里四列餐桌把地面切得很碎，A* 会绕桌子绕到玩家面前，
// 观感像"她专门来找你"。沿取餐口那条通道直线来回走，反而更像在干活。

// 食堂室内地面：tiledFloor 铺在 GY + 0.05 = 0.03。
const FLOOR_Y = 0.03;
// 取餐口前的通道：后厨隔断在 z = 8.0，第一排餐桌从 z = 11.1 起，
// 所以 z = 9.6 这条线前后都是空的，走起来不会穿桌子。
const LANE_Z = 9.6;
const WEST_X = -62.0;
const EAST_X = -43.0;
const SPEED = 1.15;
const SIGHT = 10.0;
// 视野锥：cos 值。0.70 ≈ ±45°。
// 必须比下面的 VIEW_OFFSET 大 —— 第一版锥角 0.30（±17°）却把朝向偏了 0.55 rad（31°），
// 结果"正前方 8 米"反而落在锥外，只有 3 米内才看得见（实测 A1 中 A2 不中）。
const CONE = 0.70;
// 边推车边看路：朝大厅（+Z）再偏行进方向这么多弧度。
const VIEW_OFFSET = 0.30;
const HEAT_ON_SIGHT = 8;
const HEAT_COOLDOWN = 12;   // 两次喊话之间至少隔 12 秒
const KITCHEN_PERIOD = 45;  // 每 45 秒进一次后厨
const KITCHEN_STAY = 12;    // 在后厨待 12 秒
// 后厨隔断在 z = 8.0，门开在 x -42.2 ~ -40.4。
const KITCHEN_DOOR_X = -41.3;
const KITCHEN_DOOR_Z = 7.4;

export function createCanteenLady({ lady, player, notify, onHeat }) {
  let x = (WEST_X + EAST_X) / 2;
  let dir = 1;
  let kitchenT = KITCHEN_PERIOD;
  let awayT = 0;
  let heatCd = 3;
  let sayCount = 0;
  const home = new THREE.Vector3(x, FLOOR_Y, LANE_Z);

  lady.position.copy(home);
  lady.rotation.y = Math.PI;   // 模型正面朝 -Z，转 PI 之后面向 +Z（大厅）

  function withinCone(p) {
    const dx = p.x - lady.position.x;
    const dz = p.z - lady.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > SIGHT || dist < 1e-4) return false;
    // 模型正面朝 -Z 时 forward = (-sin(yaw), -cos(yaw))。
    const fx = -Math.sin(lady.rotation.y);
    const fz = -Math.cos(lady.rotation.y);
    return (dx * fx + dz * fz) / dist >= Math.cos(CONE);
  }

  function shout() {
    heatCd = HEAT_COOLDOWN;
    sayCount += 1;
    onHeat(HEAT_ON_SIGHT);
    notify('食堂阿姨：哎，还没到饭点呢，你上这儿来干什么？');
    notify(`食堂阿姨盯上你了 · 可疑度 +${HEAT_ON_SIGHT}%`);
  }

  return {
    update(dt) {
      if (heatCd > 0) heatCd -= dt;
      const p = player.body.pos;

      // ---- 进后厨：到点就往东端门口走，走到底停 KITCHEN_STAY 秒 ----
      if (awayT > 0) {
        awayT -= dt;
        lady.position.set(KITCHEN_DOOR_X, FLOOR_Y, KITCHEN_DOOR_Z);
        lady.rotation.y = -Math.PI / 2;   // 面朝后厨（-X 是门里）
        setTeacherWalking(lady, false, SPEED, dt);
        setTeacherLookAt(lady, null);
        if (awayT <= 0) kitchenT = KITCHEN_PERIOD;
        return;
      }
      kitchenT -= dt;
      if (kitchenT <= 0) {
        awayT = KITCHEN_STAY;
        notify('食堂阿姨：灶上还炖着东西，我去看一眼。');
        return;
      }

      // ---- 沿取餐口前的通道来回走 ----
      x += dir * SPEED * dt;
      if (x > EAST_X) { x = EAST_X; dir = -1; }
      if (x < WEST_X) { x = WEST_X; dir = 1; }
      lady.position.set(x, FLOOR_Y, LANE_Z);
      // 朝向：不是朝着行进方向，而是**朝着大厅**（+Z），只带一点行进方向的偏转。
      // 第一版让她朝行进方向（±X），结果她永远侧对大厅 —— 玩家站在餐桌区
      // （+Z 方向）时正好落在 70° 锥的外面，实测 6.4m 距离一次都没看见。
      // 模型正面朝 -Z，所以面朝 +Z 是 rotation.y = PI；再偏 dir*0.55 表示"边推车边看路"。
      lady.rotation.y = Math.PI - dir * VIEW_OFFSET;
      setTeacherWalking(lady, true, SPEED, dt);

      // ---- 看人 ----
      const dist = Math.hypot(p.x - lady.position.x, p.z - lady.position.z);
      setTeacherLookAt(lady, dist < SIGHT ? p : null);
      if (heatCd > 0 || player.sitting || Math.abs(p.y - FLOOR_Y) > 1.6) return;
      if (!withinCone(p)) return;
      // 隔着后厨隔断看不见：玩家在后厨（z < 8.0）里时，大厅这边的视线被墙挡住。
      if (p.z < 8.0) return;
      shout();
    },
    reset() {
      x = (WEST_X + EAST_X) / 2;
      dir = 1;
      kitchenT = KITCHEN_PERIOD;
      awayT = 0;
      heatCd = 3;
      sayCount = 0;
      lady.position.set(x, FLOOR_Y, LANE_Z);
      lady.rotation.y = Math.PI;
    },
    getState() {
      return {
        x: lady.position.x,
        z: lady.position.z,
        direction: dir,
        inKitchen: awayT > 0,
        kitchenIn: Math.max(0, kitchenT),
        awayLeft: Math.max(0, awayT),
        heatCooldown: Math.max(0, heatCd),
        sayCount,
      };
    },
  };
}
