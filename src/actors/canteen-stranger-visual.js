import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from '../presentation/render.js';

function addMesh(parent, name, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function ellipsoid(parent, name, material, x, y, z, rx, ry, rz) {
  const mesh = addMesh(parent, name, new THREE.SphereGeometry(1, 14, 9), material, x, y, z);
  mesh.scale.set(rx, ry, rz);
  return mesh;
}

function seam(parent, name, material, points, radius = 0.008) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  return addMesh(parent, name, new THREE.TubeGeometry(curve, 12, radius, 6), material);
}

// Closed, gently angular tailoring: each horizontal ring specifies height, width and depth.
function coatGeometry(rings) {
  const profile = [[0,-1],[0.7,-0.86],[1,-0.36],[1,0.36],[0.68,0.85],[0,1],
    [-0.68,0.85],[-1,0.36],[-1,-0.36],[-0.7,-0.86]];
  const positions = [], indices = [];
  const n = profile.length;
  for (const [y, w, d, center = 0] of rings) {
    for (const [x, z] of profile) positions.push(x * w, y, z * d + center);
  }
  for (let r = 1; r < rings.length; r += 1) {
    for (let i = 0; i < n; i += 1) {
      const a = (r - 1) * n + i, b = (r - 1) * n + (i + 1) % n;
      const c = a + n, d = b + n;
      indices.push(a, c, b, b, c, d);
    }
  }
  const top = (rings.length - 1) * n;
  for (let i = 1; i < n - 1; i += 1) indices.push(0, i, i + 1, top, top + i + 1, top + i);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function applyCanteenStrangerVisual(rig) {
  const { hips, torso, head, arms, forearms, thighs, shins, book, chalk, finger } = rig;
  const props = new Set([book, chalk, finger]);
  for (const pivot of [hips, torso, head, ...arms, ...forearms, ...thighs, ...shins]) {
    for (const child of [...pivot.children]) {
      if (!child.isMesh) continue;
      if (props.has(child)) child.visible = false;
      else {
        pivot.remove(child);
        child.geometry.dispose();
      }
    }
  }

  const graphite = makeInkMaterial({ ink: INK.BLACK, fill: true, shadeBias: 0.15 });
  const violetHatch = makeInkMaterial({ ink: INK.BLUE, fill: true, shadeScale: 0.72, shadeBias: 0.22 });
  const oxblood = makeInkMaterial({ ink: INK.RED, fill: true, shadeBias: 0.34 });
  const paper = makeInkMaterial({ ink: INK.BLACK, shadeScale: 0.45 });
  // An unfinished sketch: a blank paper face under a soft pencil shadow.
  const mask = makeInkMaterial({ ink: INK.BLACK, shadeScale: 0.12, shadeBias: 0.76 });
  const shadow = makeInkMaterial({ ink: INK.BLACK, shadeScale: 0.22, shadeBias: 0.12 });
  const skin = makeInkMaterial({ ink: INK.ORANGE, shadeScale: 0.63, shadeBias: 0.17 });

  addMesh(torso, 'stranger-coat', coatGeometry([
    [-0.097, 0.254, 0.171], [0.024, 0.253, 0.175], [0.209, 0.199, 0.160],
    [0.432, 0.221, 0.156], [0.500, 0.273, 0.132, 0.006], [0.552, 0.146, 0.105],
  ]), graphite);
  addMesh(torso, 'stranger-scarf-collar', new THREE.CylinderGeometry(0.113, 0.148, 0.104, 12), oxblood, 0, 0.567, 0.003);
  const scarf = addMesh(torso, 'stranger-scarf-tail', coatGeometry([
    [0, 0.039, 0.013], [0.12, 0.047, 0.014], [0.28, 0.061, 0.019],
  ]), oxblood, 0.045, 0.242, -0.152);
  scarf.rotation.z = 0.27;
  seam(torso, 'stranger-coat-fold', violetHatch, [[-0.100, 0.481, -0.132],[-0.062, 0.393, -0.161],[-0.094, 0.192, -0.156],[-0.144, 0.038, -0.150]], 0.015);
  seam(torso, 'stranger-pocket-welt', paper, [[0.101,0.126,-0.151],[0.121,0.112,-0.149],[0.168,0.100,-0.125]], 0.006);
  ellipsoid(torso, 'stranger-neck', skin, 0, 0.609, 0, 0.066, 0.100, 0.059);
  ellipsoid(hips, 'stranger-trousers', graphite, 0, 0.008, 0, 0.207, 0.123, 0.130);

  const hood = addMesh(head, 'stranger-hood', new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, 2.13), graphite, -0.009, 0.021, 0.011);
  hood.rotation.x = Math.PI / 2;
  hood.rotation.z = -0.045;
  hood.scale.set(0.227, 0.192, 0.244);
  ellipsoid(head, 'stranger-face', mask, 0.003, -0.022, -0.051, 0.156, 0.183, 0.135);
  ellipsoid(head, 'stranger-hood-shadow', shadow, -0.012, 0.058, -0.144, 0.148, 0.074, 0.056).rotation.z = -0.16;
  seam(head, 'stranger-hood-rim', violetHatch, [
    [-0.139,-0.134,-0.103],[-0.188,-0.020,-0.105],[-0.168,0.109,-0.108],[-0.077,0.202,-0.103],
    [0.033,0.215,-0.100],[0.123,0.162,-0.097],[0.172,0.049,-0.094],[0.162,-0.083,-0.095],
  ], 0.015);
  seam(head, 'stranger-pencil-mark', graphite,
    [[-0.066,-0.032,-0.176],[-0.018,-0.018,-0.188],[0.047,0.013,-0.184]], 0.005);
  seam(head, 'stranger-expression', graphite,
    [[-0.036,-0.082,-0.176],[0,-0.087,-0.179],[0.032,-0.080,-0.173]], 0.004);

  for (let i = 0; i < 2; i += 1) {
    const arm = arms[i], forearm = forearms[i];
    ellipsoid(arm, 'stranger-shoulder', graphite, 0, -0.036, 0, 0.096, 0.109, 0.102);
    addMesh(arm, 'stranger-upper-sleeve', new THREE.CylinderGeometry(0.080, 0.066, 0.29, 10), graphite, 0, -0.151);
    addMesh(forearm, 'stranger-lower-sleeve', new THREE.CylinderGeometry(0.069, 0.048, 0.25, 10), graphite, 0, -0.117);
    addMesh(forearm, 'stranger-cuff', new THREE.CylinderGeometry(0.054, 0.048, 0.049, 10), violetHatch, 0, -0.241);
    ellipsoid(forearm, 'stranger-hand', skin, 0, -0.290, 0, 0.038, 0.050, 0.032);
    addMesh(thighs[i], 'stranger-trouser-upper', new THREE.CylinderGeometry(0.100, 0.079, 0.47, 10), violetHatch, 0, -0.217);
    addMesh(shins[i], 'stranger-trouser-lower', new THREE.CylinderGeometry(0.082, 0.060, 0.418, 10), violetHatch, 0, -0.198);
    ellipsoid(shins[i], 'stranger-shoe', graphite, 0, -0.396, -0.058, 0.081, 0.058, 0.151);
    ellipsoid(shins[i], 'stranger-shoe-sole', paper, 0, -0.433, -0.062, 0.082, 0.022, 0.152);
  }
}
