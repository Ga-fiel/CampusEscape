import * as THREE from '../../vendor/three/three.module.js';
import { makeBody } from '../core/physics.js';
import { INK, makeInkMaterial } from '../presentation/render.js';

const GRAVITY = 9.81;
const STEP = 1 / 120;
const HOLD_POSITION = new THREE.Vector3(0, -0.21, -0.64);
const UP = new THREE.Vector3(0, 1, 0);

function inBounds(p, bounds, margin = 0) {
  return p.x >= bounds.x1 - margin && p.x <= bounds.x2 + margin &&
    p.z >= bounds.z1 - margin && p.z <= bounds.z2 + margin;
}

function ballMesh(radius, basketball) {
  const mat = makeInkMaterial({ ink: basketball ? INK.ORANGE : INK.BLACK, fill: basketball });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 16), mat);
  const dark = makeInkMaterial({ ink: INK.BLACK, fill: true });
  if (basketball) {
    const seam = new THREE.TorusGeometry(radius, 0.0028, 5, 32);
    for (const [x, y] of [[0, 0], [Math.PI / 2, 0], [0, Math.PI / 2]]) {
      const stripe = new THREE.Mesh(seam, dark);
      stripe.rotation.set(x, y, 0);
      stripe.raycast = () => {};
      mesh.add(stripe);
    }
  } else {
    const panel = new THREE.CircleGeometry(radius * 0.27, 5);
    panel.translate(0, 0, radius * 0.983);
    const vertices = new THREE.IcosahedronGeometry(1, 0);
    const normals = new Set();
    const positions = vertices.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const direction = new THREE.Vector3().fromBufferAttribute(positions, i).normalize();
      const key = direction.toArray().join(',');
      if (normals.has(key)) continue;
      normals.add(key);
      const patch = new THREE.Mesh(panel, dark);
      patch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction);
      patch.raycast = () => {};
      mesh.add(patch);
    }
    vertices.dispose();
  }
  return mesh;
}

function makeBall(scene, config, radius, basketball) {
  const mesh = ballMesh(radius, basketball);
  const body = makeBody(config.spawn, radius, radius * 2, 0);
  scene.add(mesh);
  // shots：这个球一共被投/踢出去几次。体育老师的测验要按"每个球 4 次机会"记数，
  // 光看 score 分不出"没投"和"投了没进"，所以这里单独记出手次数。
  return { config, radius, mesh, body, score: 0, shots: 0, live: false, scored: false, resetIn: 0 };
}

function makeHands(heldBall) {
  const hands = new THREE.Group();
  const sleeve = makeInkMaterial({ ink: INK.BLUE });
  const skin = makeInkMaterial({ ink: INK.ORANGE });
  const shape = new THREE.SphereGeometry(1, 12, 10);
  const limb = (start, end, width, depth, material) => {
    const axis = end.clone().sub(start);
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.copy(start).lerp(end, 0.5);
    mesh.scale.set(width, axis.length() / 2 + 0.045, depth);
    mesh.quaternion.setFromUnitVectors(UP, axis.normalize());
    hands.add(mesh);
  };
  for (const side of [-1, 1]) {
    const cuff = new THREE.Vector3(side * 0.24, -0.34, -0.47);
    const wrist = new THREE.Vector3(side * 0.14, -0.34, -0.58);
    limb(new THREE.Vector3(side * 0.45, -0.52, -0.25), cuff, 0.075, 0.068, sleeve);
    limb(cuff, wrist, 0.051, 0.043, skin);
    limb(wrist, new THREE.Vector3(side * 0.115, -0.29, -0.69), 0.049, 0.038, skin);
  }
  for (const arm of hands.children) arm.position.y += 0.11;
  heldBall.position.copy(HOLD_POSITION);
  hands.add(heldBall);
  hands.visible = false;
  hands.matrixAutoUpdate = false;
  return hands;
}

function resetBall(ball) {
  ball.body.pos.copy(ball.config.spawn);
  ball.body.vel.set(0, 0, 0);
  ball.mesh.rotation.set(0, 0, 0);
  ball.live = false;
  ball.scored = false;
  ball.resetIn = 0;
}

export function createSports({ scene, camera, world, player, campus, document }) {
  const basketball = makeBall(scene, campus.sports.basketball, 0.12, true);
  const football = makeBall(scene, campus.sports.football, 0.11, false);
  const hands = makeHands(basketball.mesh.clone());
  scene.add(hands);
  const hud = document?.getElementById('sports-hud');
  const eye = new THREE.Vector3(), aim = new THREE.Vector3(), offset = new THREE.Vector3();
  const center = new THREE.Vector3(), previous = new THREE.Vector3(), normal = new THREE.Vector3();
  let held = false;
  let footballHeld = false;
  let active = null;

  function syncBall(ball) {
    ball.mesh.position.copy(ball.body.pos);
    ball.mesh.position.y += ball.radius;
  }

  function updatePresentation() {
    const p = player.body.pos;
    const onCourt = p.y < 2.8 && inBounds(p, basketball.config.bounds, 0.15);
    const onPitch = p.y < 2.8 && inBounds(p, football.config.bounds);
    active = held ? 'basketball' : footballHeld ? 'football' : onCourt ? 'basketball' : onPitch ? 'football' : null;
    basketball.mesh.visible = !held;
    hands.visible = held;
    if (held) {
      camera.updateWorldMatrix(true, false);
      hands.matrix.copy(camera.matrixWorld);
      hands.matrixWorldNeedsUpdate = true;
    }
    if (footballHeld) {
      football.body.pos.set(
        p.x - Math.sin(player.yaw) * 0.46,
        p.y + 0.035,
        p.z - Math.cos(player.yaw) * 0.46
      );
      football.body.vel.set(0, 0, 0);
    }
    syncBall(basketball);
    syncBall(football);
    if (!hud) return;
    hud.hidden = active === null;
    let text = '';
    if (active === 'basketball') {
      text = `篮球得分：${basketball.score}　${held ? '按 F 投篮 · 可以带离球场' : '靠近篮球，按 F 捡球'}`;
    } else if (active === 'football') {
      text = `足球得分：${football.score}　${footballHeld ? '按 F 踢出 · 足球吸附在脚边' : '靠近足球，按 F 带球'}`;
    }
    if (hud.textContent !== text) hud.textContent = text;
  }

  function rimContact(ball, hoop) {
    const dx = center.x - hoop.x, dz = center.z - hoop.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-6) return;
    const scale = 1 - hoop.radius / distance;
    normal.set(dx * scale, center.y - hoop.y, dz * scale);
    const clearance = ball.radius + hoop.tube;
    const separation = normal.length();
    if (separation >= clearance) return;
    if (separation < 1e-6) normal.set(0, previous.y >= hoop.y ? 1 : -1, 0);
    else normal.divideScalar(separation);
    ball.body.pos.addScaledVector(normal, clearance - separation);
    const speed = ball.body.vel.dot(normal);
    if (speed < 0) ball.body.vel.addScaledVector(normal, -speed * 1.55);
    center.copy(ball.body.pos).y += ball.radius;
  }

  function checkBasket(ball) {
    for (const hoop of ball.config.hoops) {
      rimContact(ball, hoop);
      if (!ball.live || ball.scored || previous.y <= hoop.y || center.y > hoop.y) continue;
      const fraction = (previous.y - hoop.y) / (previous.y - center.y);
      const x = THREE.MathUtils.lerp(previous.x, center.x, fraction);
      const z = THREE.MathUtils.lerp(previous.z, center.z, fraction);
      if (Math.hypot(x - hoop.x, z - hoop.z) > hoop.radius - hoop.tube - ball.radius) continue;
      ball.score++;
      ball.scored = true;
    }
  }

  function checkGoal(ball) {
    if (!ball.live || ball.scored) return;
    for (const goal of ball.config.goals) {
      const before = (previous.x - goal.x) * goal.outward;
      const after = (center.x - goal.x) * goal.outward;
      if (before >= ball.radius || after < ball.radius) continue;
      const fraction = (ball.radius - before) / (after - before);
      const z = THREE.MathUtils.lerp(previous.z, center.z, fraction);
      const y = THREE.MathUtils.lerp(previous.y, center.y, fraction);
      if (Math.abs(z - goal.z) + ball.radius > goal.halfWidth ||
          y + ball.radius > goal.y + goal.height || y < goal.y + ball.radius - 0.06) continue;
      ball.score++;
      ball.scored = true;
      ball.resetIn = 0.9;
      ball.body.vel.multiplyScalar(0.07);
      break;
    }
  }

  function stepBall(ball, dt, isBasketball) {
    const { body, radius } = ball;
    previous.copy(body.pos).y += radius;
    body.vel.y -= GRAVITY * dt / 2;
    const vx = body.vel.x, vz = body.vel.z, vy = body.vel.y;
    world.moveBody(body, dt);
    if (body._bx) body.vel.x = -vx * 0.58;
    if (body._bz) body.vel.z = -vz * 0.58;
    if (body.hitCeiling) body.vel.y = -vy * 0.5;
    else if (!body.onGround) body.vel.y -= GRAVITY * dt / 2;
    if (body.onGround) {
      const impact = Math.abs(body.landVel);
      body.vel.y = impact > 0.75 ? impact * (isBasketball ? 0.68 : 0.39) : 0;
      const friction = Math.exp(-dt * (isBasketball ? 2.5 : 1.3));
      body.vel.x *= friction;
      body.vel.z *= friction;
    }
    center.copy(body.pos).y += radius;
    if (isBasketball) checkBasket(ball);
    else checkGoal(ball);
    offset.subVectors(center, previous).y = 0;
    if (offset.lengthSq() > 1e-8) {
      normal.crossVectors(UP, offset).normalize();
      ball.mesh.rotateOnWorldAxis(normal, offset.length() / radius * (body.onGround ? 1 : 0.35));
    }
    if (ball.resetIn > 0) {
      ball.resetIn -= dt;
      if (ball.resetIn <= 0) resetBall(ball);
    } else if (body.pos.y < -15) {
      resetBall(ball);
    }
  }

  function pickUp() {
    if (held || footballHeld || player.body.pos.distanceTo(basketball.body.pos) > 1.6) return false;
    held = true;
    basketball.body.vel.set(0, 0, 0);
    updatePresentation();
    return true;
  }

  function shoot() {
    const { body, config, radius } = basketball;
    camera.localToWorld(center.copy(HOLD_POSITION));
    body.pos.copy(center).y -= radius;
    body.vel.copy(aim).multiplyScalar(8.5);
    body.vel.y += 4.2;
    let best = Math.cos(14 * Math.PI / 180);
    for (const hoop of config.hoops) {
      offset.set(hoop.x - eye.x, hoop.y - eye.y, hoop.z - eye.z);
      const distance = Math.hypot(offset.x, offset.z);
      if (distance > 13 || distance < 0.7) continue;
      const alignment = aim.dot(offset.normalize());
      if (alignment < best) continue;
      best = alignment;
      const flight = THREE.MathUtils.clamp(0.75 + distance * 0.085, 0.95, 1.85);
      body.vel.set((hoop.x - center.x) / flight,
        (hoop.y - center.y) / flight + GRAVITY * flight / 2,
        (hoop.z - center.z) / flight);
    }
    // Keep the release in front of the player even when they stand against a wall.
    offset.subVectors(center, eye);
    const clearance = offset.length();
    const hit = world.raycast(eye, offset.normalize(), clearance + radius);
    if (hit) body.pos.copy(eye).addScaledVector(offset, Math.max(0, hit.dist - radius)).y -= radius;
    body.onGround = false;
    basketball.live = true;
    basketball.scored = false;
    basketball.shots++;
    held = false;
    updatePresentation();
    return true;
  }

  function pickFootball() {
    if (footballHeld || held || football.resetIn > 0 || player.body.pos.distanceTo(football.body.pos) > 1.9) return false;
    footballHeld = true;
    football.live = false;
    football.scored = false;
    football.body.vel.set(0, 0, 0);
    updatePresentation();
    return true;
  }

  function kick() {
    const { body } = football;
    if (!footballHeld) return false;
    camera.getWorldDirection(aim);
    const lift = Math.max(0, aim.y);
    aim.y = 0;
    if (aim.lengthSq() < 1e-6) aim.setFromMatrixColumn(camera.matrixWorld, 0).crossVectors(UP, aim);
    aim.normalize();
    body.vel.copy(aim).multiplyScalar(15);
    body.vel.y = 1.7 + lift * 5;
    body.onGround = false;
    football.live = true;
    football.scored = false;
    football.shots++;
    footballHeld = false;
    updatePresentation();
    return true;
  }

  const raycastBasketball = basketball.mesh.raycast;
  basketball.mesh.raycast = function (raycaster, hits) {
    if (!held) raycastBasketball.call(this, raycaster, hits);
  };
  const raycastFootball = football.mesh.raycast;
  football.mesh.raycast = function (raycaster, hits) {
    if (!footballHeld && football.resetIn <= 0) raycastFootball.call(this, raycaster, hits);
  };
  const interactables = [
    { id: 'basketball', type: 'sport', label: '捡篮球', mesh: basketball.mesh, interact: pickUp },
    { id: 'football', type: 'sport', get label() { return footballHeld ? '踢出足球' : '带起足球'; }, mesh: football.mesh,
      interact() { return footballHeld ? kick() : pickFootball(); } },
  ];

  updatePresentation();
  return {
    interactables,
    get holdingBall() { return held || footballHeld; },
    action() {
      updatePresentation();
      camera.getWorldPosition(eye);
      camera.getWorldDirection(aim);
      if (held) return shoot();
      if (footballHeld) return kick();
      const basketballDistance = player.body.pos.distanceTo(basketball.body.pos);
      const footballDistance = player.body.pos.distanceTo(football.body.pos);
      const useBasketball = basketballDistance <= 1.6 && basketballDistance <= footballDistance;
      const ball = useBasketball ? basketball : football;
      if (!useBasketball && footballDistance > 1.9) return false;
      offset.subVectors(ball.mesh.position, eye);
      if (!world.hasLineOfSight(eye, ball.mesh.position)) return false;
      return useBasketball ? pickUp() : pickFootball();
    },
    update(dt) {
      const steps = Math.ceil(dt / STEP);
      for (let i = 0; i < steps; i++) {
        if (!held) stepBall(basketball, dt / steps, true);
        if (!footballHeld) stepBall(football, dt / steps, false);
      }
      updatePresentation();
    },
    getState() {
      return {
        active,
        basketball: { score: basketball.score, shots: basketball.shots, held, position: basketball.mesh.position.toArray() },
        football: { score: football.score, shots: football.shots, held: footballHeld, position: football.mesh.position.toArray() },
      };
    },
    // 把球收回玩家脚边。体育老师的测验要"每个球 4 次机会"，
    // 球投出去之后得能马上接着投下一次，不然玩家每次都要跑半个球场去捡。
    // 只归位、不自动持有 —— 仍然要按 F 才能捡起来。
    recycleBall(kind = 'basketball') {
      const ball = kind === 'football' ? football : basketball;
      resetBall(ball);
      ball.body.pos.set(
        player.body.pos.x - Math.sin(player.yaw) * 0.95,
        player.body.pos.y + 0.45,
        player.body.pos.z - Math.cos(player.yaw) * 0.95
      );
      ball.body.vel.set(0, 0, 0);
      ball.live = false;
      ball.scored = false;
      updatePresentation();
    },
  };
}
