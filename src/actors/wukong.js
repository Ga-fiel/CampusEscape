import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from '../presentation/render.js';

export const WUKONG_IMPACT_TIME = 0.46;
const TAU = Math.PI * 2;
const ease = (from, to, value) => THREE.MathUtils.smoothstep(value, from, to);
const joint = (parent, x = 0, y = 0, z = 0) => {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
};
function part(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
const orb = new THREE.SphereGeometry(1, 12, 8);
function ellipse(parent, material, x, y, z, sx, sy, sz) {
  const mesh = part(parent, orb, material, x, y, z);
  mesh.scale.set(sx, sy, sz);
  return mesh;
}
function stroke(parent, material, points, width) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  return part(parent, new THREE.TubeGeometry(curve, 24, width, 6), material);
}

export function buildWukong(scene, position, yaw, { standing = false } = {}) {
  const group = joint(scene, position.x, position.y, position.z);
  group.name = 'wukong';
  group.rotation.y = yaw;
  const cloud = joint(group, 0, 0.10, 0);
  const rider = joint(group, 0, 0.30, -0.035);
  const fur = makeInkMaterial({ ink: INK.BLACK, shadeScale: 0.67, shadeBias: 0.01 });
  const ink = makeInkMaterial({ ink: INK.BLACK, fill: true });
  const gold = makeInkMaterial({ ink: INK.ORANGE, fill: true });
  const bronze = makeInkMaterial({ ink: INK.ORANGE, shadeScale: 0.80, shadeBias: 0.05 });
  const skin = makeInkMaterial({ ink: INK.ORANGE, shadeScale: 0.68, shadeBias: 0.29 });
  const rouge = makeInkMaterial({ ink: INK.RED, shadeScale: 0.78, shadeBias: 0.19 });
  const sash = makeInkMaterial({ ink: INK.RED, fill: true });
  const trouser = makeInkMaterial({ ink: INK.BLUE, shadeScale: 0.76, shadeBias: 0.12 });
  const mist = makeInkMaterial({ ink: INK.BLUE, shadeScale: 0.36, shadeBias: 0.59 });
  const pale = makeInkMaterial({ ink: INK.ORANGE, shadeScale: 0.18, shadeBias: 0.76 });

  // Thin, asymmetrical cloud silhouette, with ink curls instead of a solid platform.
  const wisps = [
    [-0.62, -0.04, 0.10, 0.40, 0.11, 0.22],
    [-0.32, 0.01, 0.06, 0.45, 0.17, 0.30],
    [0.13, -0.03, 0.03, 0.49, 0.14, 0.34],
    [0.58, -0.07, 0.13, 0.38, 0.08, 0.20],
  ].map(dim => ellipse(cloud, mist, ...dim));
  for (const [x, y, z, r] of [[-0.50, 0.02, -0.16, 0.18], [-0.04, 0.01, -0.31, 0.26], [0.40, -0.06, -0.23, 0.18]]) {
    const curls = Array.from({ length: 15 }, (_, i) => {
      const t = i / 14, a = t * TAU * 1.18;
      return [x + Math.cos(a) * r * (1 - t * 0.8), y + Math.sin(a) * r * 0.52 * (1 - t * 0.8), z];
    });
    stroke(cloud, mist, curls, 0.014);
  }

  const torso = joint(rider, 0, 0.14, 0);
  ellipse(torso, bronze, 0, 0.26, 0, 0.255, 0.30, 0.155);
  ellipse(torso, sash, 0, 0.045, 0, 0.265, 0.068, 0.16);
  stroke(torso, sash, [[-0.19, 0.49, -0.07], [-0.10, 0.39, -0.145], [0.07, 0.27, -0.165], [0.20, 0.19, -0.10]], 0.039);
  stroke(torso, gold, [[-0.18, 0.39, -0.11], [-0.04, 0.28, -0.16], [0.15, 0.20, -0.13]], 0.018);
  ellipse(torso, gold, 0, 0.045, -0.172, 0.070, 0.067, 0.025);
  ellipse(torso, ink, 0, 0.045, -0.195, 0.041, 0.035, 0.009);
  const ribbons = [-1, 1].map(side => {
    const knot = joint(torso, side * 0.16, 0.43, 0.11);
    stroke(knot, sash, [[0, 0, 0], [side * 0.15, 0.06, 0.10], [side * 0.31, -0.018, 0.15], [side * 0.46, -0.085, 0.29]], 0.032);
    return knot;
  });
  const legs = [];
  for (const side of [-1, 1]) {
    if (standing) {
      const hip = joint(rider, side * 0.125, -0.045, 0.025);
      hip.name = side < 0 ? 'wukong-left-hip' : 'wukong-right-hip';
      ellipse(hip, trouser, 0, -0.139, 0, 0.102, 0.177, 0.109);
      const knee = joint(hip, 0, -0.315, 0);
      ellipse(knee, trouser, 0, -0.126, 0.012, 0.084, 0.167, 0.086);
      ellipse(knee, bronze, 0, -0.077, -0.056, 0.08, 0.09, 0.04);
      ellipse(knee, gold, 0, -0.232, 0.016, 0.088, 0.021, 0.088);
      ellipse(knee, ink, 0, -0.287, -0.044, 0.092, 0.074, 0.140);
      legs.push({ hip, knee, side });
    } else {
      const leg = ellipse(rider, trouser, side * 0.165, 0.04, -0.10, 0.233, 0.109, 0.145);
      leg.rotation.y = side * 0.65;
      ellipse(rider, ink, side * 0.105, 0.018, -0.23, 0.127, 0.081, 0.094).rotation.y = -side * 0.40;
    }
    ellipse(torso, bronze, side * 0.244, 0.41, 0.004, 0.132, 0.088, 0.145).rotation.z = -side * 0.25;
    stroke(torso, gold, [[side * 0.20, 0.44, -0.132], [side * 0.30, 0.43, -0.120], [side * 0.349, 0.39, -0.065]], 0.020);
  }
  const tail = joint(rider, 0.19, 0.02, 0.09);
  stroke(tail, fur, [[0, 0, 0], [0.24, 0.08, 0.07], [0.39, 0.27, 0.09], [0.29, 0.43, 0.11], [0.17, 0.37, 0.13]], 0.033);

  const head = joint(torso, 0, 0.62, -0.01);
  head.name = 'wukong-head';
  ellipse(head, fur, 0, 0.018, 0.016, 0.225, 0.229, 0.163);
  for (const s of [-1, 1]) {
    ellipse(head, fur, s * 0.218, -0.02, 0.018, 0.071, 0.092, 0.052);
    ellipse(head, skin, s * 0.231, -0.02, -0.024, 0.042, 0.063, 0.019);
    ellipse(head, rouge, s * 0.084, 0.014, -0.138, 0.096, 0.111, 0.044).rotation.z = s * 0.27;
    ellipse(head, skin, s * 0.076, 0.005, -0.172, 0.072, 0.066, 0.021).rotation.z = s * 0.21;
    ellipse(head, ink, s * 0.071, 0.006, -0.193, 0.024, 0.019, 0.010);
    stroke(head, ink, [[s * 0.031, 0.027, -0.198], [s * 0.076, 0.050, -0.194], [s * 0.125, 0.057, -0.172]], 0.013);
    ellipse(head, fur, s * 0.167, -0.094, -0.022, 0.071, 0.111, 0.100).rotation.z = s * -0.25;
    // Matching curved prows on the circlet are the key silhouette at a distance.
    stroke(head, gold, [[s * 0.185, 0.117, -0.086], [s * 0.102, 0.142, -0.152], [s * 0.039, 0.179, -0.167], [s * 0.026, 0.135, -0.181]], 0.021);
  }
  ellipse(head, skin, 0, -0.084, -0.142, 0.117, 0.080, 0.062);
  ellipse(head, fur, 0, -0.046, -0.204, 0.043, 0.024, 0.017);
  stroke(head, ink, [[-0.057, -0.102, -0.194], [0.003, -0.110, -0.204], [0.057, -0.096, -0.194]], 0.007);
  const circlet = part(head, new THREE.TorusGeometry(0.189, 0.025, 8, 30), gold, 0, 0.119, 0.009);
  circlet.name = 'golden-circlet';
  circlet.rotation.x = Math.PI / 2;
  circlet.scale.y = 0.79;
  const crest = ellipse(head, fur, 0.032, 0.205, 0.042, 0.116, 0.082, 0.091);
  crest.rotation.z = -0.24;

  const brace = joint(torso, -0.255, 0.34, 0);
  ellipse(brace, bronze, -0.010, -0.116, -0.028, 0.086, 0.153, 0.078).rotation.x = 0.22;
  ellipse(brace, skin, -0.040, -0.235, -0.095, 0.065, 0.065, 0.067);
  const arm = joint(torso, 0.251, 0.35, 0);
  ellipse(arm, bronze, 0, -0.11, 0, 0.084, 0.153, 0.088);
  const fore = joint(arm, 0, -0.24, 0);
  ellipse(fore, sash, 0, -0.085, 0, 0.075, 0.119, 0.075);
  part(fore, new THREE.CylinderGeometry(0.077, 0.075, 0.055, 10), gold, 0, -0.144, 0);
  ellipse(fore, skin, 0, -0.184, -0.01, 0.068, 0.065, 0.070);
  const staff = joint(fore, 0, -0.184, -0.055);
  staff.name = 'ruyi-staff';
  part(staff, new THREE.CylinderGeometry(0.036, 0.036, 1.66, 10), sash);
  const staffCap = new THREE.CylinderGeometry(0.061, 0.061, 0.22, 10);
  const staffRing = new THREE.TorusGeometry(0.059, 0.010, 6, 14);
  for (const side of [-1, 1]) {
    part(staff, staffCap, gold, 0, side * 0.88, 0);
    for (const y of [0.81, 0.95]) part(staff, staffRing, pale, 0, side * y, 0).rotation.x = Math.PI / 2;
  }

  const halo = joint(group, 0, 0.93, 0.22);
  halo.name = 'wukong-ink-halo';
  for (const [radius, start, length, color] of [[0.83, 0.21, 2.46, gold], [0.94, 0.32, 2.70, sash], [1.06, 0.52, 2.48, mist]]) {
    const points = Array.from({ length: 16 }, (_, i) => {
      const a = start + length * i / 15;
      return [radius * Math.cos(a), radius * Math.sin(a), 0];
    });
    stroke(halo, color, points, 0.020);
  }
  const burst = joint(group, 0, 0.85, 0);
  burst.name = 'wukong-impact';
  const shards = Array.from({ length: 12 }, (_, i) => {
    const ray = part(burst, new THREE.OctahedronGeometry(1, 0), i % 3 === 0 ? sash : gold);
    ray.rotation.z = i * TAU / 12 - Math.PI / 2;
    return ray;
  });

  function update(time, action = 'idle', amount = 0) {
    const reveal = action === 'reveal';
    const striking = action === 'strike';
    const leaving = action === 'leave';
    const p = THREE.MathUtils.clamp(amount, 0, 1);
    const aim = striking ? ease(0, 0.31, p) : 0;
    const swipe = striking ? ease(0.31, WUKONG_IMPACT_TIME + 0.11, p) : 0;
    const release = striking ? ease(0.58, 0.80, p) : 0;
    const rise = reveal ? 0.13 * Math.sin(Math.PI * p) : 0;
    const bob = 0.029 * Math.sin(time * 2.1);
    rider.position.y = 0.30 + bob + rise + (leaving ? p * 0.42 : 0);
    rider.scale.setScalar(leaving ? Math.max(0.001, 1 - ease(0.20, 0.97, p)) : 1);
    cloud.position.y = 0.10 + bob * 0.65 + rise;
    cloud.scale.setScalar(leaving ? Math.max(0.001, 1 - ease(0.38, 1, p)) : 1);
    for (const [i, wisp] of wisps.entries()) wisp.position.y = [ -0.04, 0.01, -0.03, -0.07 ][i] + 0.020 * Math.sin(time * 2.2 + i);
    torso.rotation.set(-0.045 - 0.18 * aim + 0.34 * swipe * (1 - release), 0.24 * aim - 0.48 * swipe * (1 - release), 0);
    head.rotation.set(-0.030 - 0.10 * aim, reveal ? 0.58 * (1 - ease(0.05, 0.67, p)) : 0.055 * Math.sin(time * 0.9), 0.025 * Math.sin(time * 1.7));
    for (const [i, ribbon] of ribbons.entries()) ribbon.rotation.set(0.13 * Math.sin(time * 3.3 + i), (i * 2 - 1) * 0.12 * Math.sin(time * 2.6), 0.15 * swipe);
    tail.rotation.y = Math.sin(time * 1.8) * 0.15;
    arm.rotation.set(-0.63 - 1.36 * aim + 0.12 * swipe + 1.24 * release, 0, 0.25 + 0.29 * aim - 0.44 * swipe);
    fore.rotation.x = -0.79 - 0.19 * aim + 0.71 * swipe - 0.52 * release;
    staff.rotation.set(-0.95 + 1.05 * aim - 1.14 * swipe * (1 - release), 0.06, -0.38 - 0.74 * swipe * (1 - release));

    halo.visible = reveal || (striking && !release) || (leaving && p < 0.8);
    halo.scale.setScalar(reveal ? 0.72 + 0.42 * ease(0, 1, p) : leaving ? 1 + p * 0.40 : 1.03);
    halo.rotation.z = (reveal ? p : 0.40) * 0.16;
    const wave = (p - WUKONG_IMPACT_TIME) / 0.33;
    burst.visible = striking && wave >= 0 && wave < 1;
    if (burst.visible) {
      for (const [i, ray] of shards.entries()) {
        const a = i * TAU / shards.length;
        const radius = 0.14 + ease(0, 1, wave) * (0.72 + 0.08 * (i % 3));
        ray.position.set(Math.cos(a) * radius, Math.sin(a) * radius * 0.65, -0.54 - wave * 1.70);
        const fade = 1 - ease(0.15, 1, wave);
        ray.scale.set(0.040 * fade, (0.14 + (i % 3) * 0.04) * fade, 0.034 * fade);
      }
    }
  }
  update(0);
  if (!standing) return { group, update };

  // The exam can pose the original ink figure without using its campus idle.
  group.name = 'exam-standing-wukong';
  cloud.name = 'wukong-cloud';
  cloud.visible = false;
  function dispose() {
    const assets = new Set();
    group.traverse(o => {
      if (o.geometry && o.geometry !== orb) assets.add(o.geometry);
      if (o.material) assets.add(o.material);
    });
    for (const asset of assets) asset.dispose();
    group.removeFromParent();
  }
  return { group, update, joints: { rider, torso, head, arm, fore, brace, staff, legs }, dispose };
}
