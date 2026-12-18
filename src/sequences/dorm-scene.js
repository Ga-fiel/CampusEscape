import * as THREE from '../../vendor/three/three.module.js';
import { buildWukong } from '../actors/wukong.js';
import { World } from '../core/physics.js';
import { INK, makeInkMaterial } from '../presentation/render.js';
import { createBuilder } from '../world/builder.js';

export const DORM_HEIGHT = 3.4;
export const ROOM_Y = 3 * DORM_HEIGHT;
export const ROOM_DOOR = { x: 3.75, z: 5, width: 1.3 };
export const LADDER_X = 1.57;
export const LADDER_Z = 2.47;

const STAIR_Z = 8;
const EAST_FLIGHT = -6;
const WEST_FLIGHT = -8;
const FLIGHT_WIDTH = 1.9;
const RUN = 0.42;
const RISE = DORM_HEIGHT / 20;
const TURN_Z = STAIR_Z + 10 * RUN;
const END_Z = TURN_Z + 1.65;
const LOWEST_STAIR_Y = -2 * DORM_HEIGHT;
const DOOR_FRAME_WIDTH = 0.09;
const DOOR_HEIGHT = 2.16;
const DOOR_FRAME_HEIGHT = 0.08;

const wall = { ink: INK.BLACK };
const steel = { ink: INK.BLUE, fill: true };
const wood = { ink: INK.ORANGE };
const deco = { noCollide: true };

function meshAt(parent, geometry, material, x, y, z) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function textPlate(document, parent, text, x, y, z, width, height, angle = 0, { screen = false } = {}) {
  const material = makeInkMaterial({ ink: screen ? INK.BLUE : INK.BLACK, shadeScale: 0, shadeBias: 1 });
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext?.('2d');
  const plate = meshAt(parent, new THREE.PlaneGeometry(width, height), material, x, y, z);
  plate.rotation.y = angle;
  function setText(value) {
    if (plate.userData.text === value) return;
    plate.userData.text = value;
    if (!ctx) return;
    ctx.fillStyle = screen ? '#111' : '#fff';
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = screen ? '#fff' : '#111';
    ctx.lineWidth = 5;
    ctx.strokeRect(10, 10, 492, 172);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 133px sans-serif';
    ctx.fillText(value, 256, 101, 453);
    if (material.uniforms.uLabel) material.uniforms.uLabel.value.needsUpdate = true;
  }
  setText(text);
  if (ctx) {
    material.uniforms.uLabel = { value: new THREE.CanvasTexture(canvas) };
    material.vertexShader = `varying vec2 vLabelUv;\n${material.vertexShader}`
      .replace('void main() {', 'void main() {\n  vLabelUv = uv;');
    material.fragmentShader = `uniform sampler2D uLabel;\nvarying vec2 vLabelUv;\n${material.fragmentShader}`
      .replace('gl_FragColor = vec4(shade, ink, n.x, n.y);',
        'gl_FragColor = vec4(mix(-1.0, shade, smoothstep(0.15, 0.85, texture2D(uLabel, vLabelUv).r)), ink, n.x, n.y);');
  }
  return { plate, setText };
}

function buildFigurine(scene, x, y, z) {
  const base = makeInkMaterial({ ink: INK.BLACK, fill: true });
  meshAt(scene, new THREE.CylinderGeometry(0.146, 0.16, 0.028, 18), base, x, y + 0.014, z);
  // Freeze the same pose the player will see a beat before the meter breaks.
  const figure = buildWukong(scene, new THREE.Vector3(x, y + 0.05, z), -1.39);
  figure.update(0, 'strike', 0.26);
  figure.group.name = 'dorm-monkey-figurine';
  figure.group.scale.setScalar(0.245);
}

function buildDeskProps(document, scene, B) {
  const { box } = B;
  const y = ROOM_Y + 0.82;
  const laptop = new THREE.Group();
  laptop.name = 'dorm-laptop';
  laptop.position.set(0.86, y, 1.26);
  laptop.rotation.y = Math.PI / 2;
  scene.add(laptop);
  const caseInk = makeInkMaterial({ ink: INK.BLACK, fill: true });
  const keysInk = makeInkMaterial({ ink: INK.BLACK });
  const laptopBox = (parent, material, x, y, z, w, h, d) =>
    meshAt(parent, new THREE.BoxGeometry(w, h, d), material, x, y, z);
  laptopBox(laptop, caseInk, 0, 0.019, 0.015, 0.56, 0.036, 0.39);
  laptopBox(laptop, keysInk, 0, 0.04, -0.035, 0.48, 0.016, 0.14);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 9; col++) {
      laptopBox(laptop, caseInk, (col - 4) * 0.048, 0.05, -0.081 + row * 0.041, 0.038, 0.006, 0.028);
    }
  }
  laptopBox(laptop, keysInk, 0, 0.039, 0.111, 0.15, 0.007, 0.08);
  const lid = new THREE.Group();
  laptopBox(laptop, caseInk, 0, 0.049, -0.169, 0.505, 0.045, 0.04);
  lid.name = 'dorm-laptop-lid';
  lid.position.set(0, 0.073, -0.174);
  lid.rotation.x = -0.2;
  laptop.add(lid);
  laptopBox(lid, caseInk, 0, 0.172, 0, 0.56, 0.344, 0.033);
  const clock = textPlate(document, lid, '2:30', 0, 0.171, 0.018, 0.507, 0.284, 0, { screen: true });
  clock.plate.name = 'dorm-clock';
  buildFigurine(scene, 0.86, y, 1.87);
  box(0.79, y, 0.77, 0.32, 0.052, 0.22, { ...deco, ink: INK.RED });
  box(0.79, y + 0.053, 0.76, 0.28, 0.033, 0.19, { ...deco, ink: INK.BLUE });
  return { laptop, lid, clock };
}

function buildRoom(document, scene, B) {
  const { box, slab, tiledFloor, cyl } = B;
  const y = ROOM_Y;
  slab(0, 0, 5, 5, y, 0.2, wall);
  tiledFloor(0, 0, 5, 5, y, { step: 0.8 });
  slab(0, 0, 5, 5, y + 3.2, 0.16, wall);
  for (const x of [0, 5]) box(x, y, 2.5, 0.2, 3.2, 5, wall);
  box(2.5, y, 0, 5, 1.08, 0.22, wall);
  box(2.5, y + 2.43, 0, 5, 0.77, 0.22, wall);
  for (const x of [0.62, 4.38]) box(x, y + 1.08, 0, 1.24, 1.35, 0.22, wall);
  box(2.5, y + 1.04, 0.03, 2.55, 0.08, 0.35, steel);
  for (const x of [1.24, 2.5, 3.76]) box(x, y + 1.12, 0, 0.065, 1.31, 0.1, steel);
  box(2.5, y + 1.79, 0, 2.52, 0.045, 0.09, steel);
  box(2.5, y + 1.12, -0.08, 2.52, 1.31, 0.07, { ink: INK.BLUE });
  box(2.5, y + 3.14, 2.65, 0.15, 0.045, 1.34, { ...deco, ink: INK.ORANGE });

  for (const x of [1.02, 4.22]) {
    const side = x < 2.5 ? 1 : -1;
    for (const postX of [x - 0.53, x + 0.53]) {
      for (const postZ of [0.54, 2.79]) box(postX, y, postZ, 0.075, 2.53, 0.078, steel);
    }
    box(x, y + 1.96, 1.665, 1.13, 0.13, 2.32, steel);
    box(x, y + 2.09, 1.665, 1.045, 0.14, 2.18, { ink: INK.BLUE });
    box(x, y + 2.22, 0.83, 0.67, 0.09, 0.42, { ...deco, ink: INK.BLACK });
    box(x, y + 2.22, 1.92, 0.99, x < 2.5 ? 0.045 : 0.14, 1.56, { ...deco, ink: x < 2.5 ? INK.BLUE : INK.GREEN });
    box(x, y + 2.24, 2.78, 1.1, 0.06, 0.067, steel);
    box(x + side * 0.56, y + 2.38, x < 2.5 ? 1.32 : 1.69, 0.058, 0.068, x < 2.5 ? 1.52 : 2.23, steel);
    box(x - side * 0.53, y + 2.38, 1.69, 0.058, 0.068, 2.23, steel);
    box(x - side * 0.11, y + 0.75, 1.46, 0.86, 0.07, 1.81, wood);
    box(x - side * 0.29, y, 2.14, 0.43, 0.75, 0.44, wood);
    box(x - side * 0.4, y + 0.15, 1.34, 0.035, 0.59, 1.39, wood);
    box(x + side * 0.07, y, 1.42, 0.36, 0.43, 0.39, { ink: INK.BLACK });
    for (const s of [-1, 1]) box(x + side * 0.55, y, LADDER_Z + s * 0.205, 0.063, 2.4, 0.065, steel);
    for (let i = 1; i <= 7; i++) box(x + side * 0.55, y + i * 0.295, LADDER_Z, 0.073, 0.045, 0.41, steel);
    if (x < 2.5) {
      // From the pillow the lower rungs sit behind the mattress. Aim at a real handhold, not the door beyond.
      const grip = meshAt(scene, new THREE.BoxGeometry(0.077, 0.064, 0.38),
        makeInkMaterial({ ink: INK.ORANGE, fill: true }), LADDER_X, y + 2.36, LADDER_Z);
      grip.name = 'dorm-ladder-grip';
    }
  }
  cyl(4.22, y + 2.302, 0.87, 0.155, 0.14, { ...deco, ink: INK.BLACK, fill: true, seg: 12 });
  box(4.22, y + 2.32, 1, 0.21, 0.092, 0.16, { ...deco, ink: INK.ORANGE });
  box(2.2, y, 0.49, 0.62, 1.93, 0.6, wood);
  box(2.88, y, 0.49, 0.65, 1.93, 0.6, wood);
  for (const x of [2.2, 2.88]) box(x, y + 1.07, 0.802, 0.04, 0.21, 0.045, { ...deco, ink: INK.BLACK });
  const desk = buildDeskProps(document, scene, B);
  const ladderTarget = new THREE.Box3(
    new THREE.Vector3(LADDER_X - 0.07, y + 1.76, LADDER_Z - 0.245),
    new THREE.Vector3(LADDER_X + 0.07, y + 2.45, LADDER_Z + 0.245),
  );
  return { desk, ladderTarget };
}

function buildDoor(B, x, y, z, interactive) {
  const { box } = B;
  const width = ROOM_DOOR.width;
  const height = DOOR_HEIGHT;
  const thickness = 0.10;
  for (const side of [-1, 1]) {
    box(x + side * (width + DOOR_FRAME_WIDTH) / 2, y, z, DOOR_FRAME_WIDTH, height, 0.24, steel);
  }
  box(x, y + height, z, width + 2 * DOOR_FRAME_WIDTH, DOOR_FRAME_HEIGHT, 0.24, steel);
  if (!interactive) {
    box(x, y, z, width, height, thickness, wood);
    box(x + 0.44, y + 1.10, z, 0.15, 0.055, 0.21, { ...deco, ink: INK.BLACK });
    box(x, y + 1.54, z + 0.055, 0.85, 0.38, 0.018, { ...deco, ink: INK.ORANGE });
    return null;
  }
  const { mesh, collider } = box(x, y, z, width, height, thickness, { ...wood, dynamic: true });
  mesh.name = 'dorm-room-door';
  const hinge = x - width / 2;
  mesh.position.x = hinge;
  mesh.geometry.translate(width / 2, 0, 0);
  const dark = makeInkMaterial({ ink: INK.BLACK, fill: true });
  const trim = makeInkMaterial({ ink: INK.ORANGE });
  meshAt(mesh, new THREE.BoxGeometry(0.15, 0.055, 0.21), dark, width - 0.21, 0.045, 0);
  for (const side of [-1, 1]) meshAt(mesh, new THREE.BoxGeometry(0.87, 0.38, 0.018), trim, width / 2, 0.55, side * 0.055);
  let progress = 0;
  function setProgress(next) {
    progress = next;
    const angle = THREE.MathUtils.smoothstep(progress, 0, 1) * Math.PI / 2;
    mesh.rotation.y = -angle;
    const dx = thickness / 2 * Math.sin(angle);
    const dz = thickness / 2 * Math.cos(angle);
    collider.min.x = hinge - dx;
    collider.max.x = hinge + width * Math.cos(angle) + dx;
    collider.min.z = z - dz;
    collider.max.z = z + width * Math.sin(angle) + dz;
  }
  const door = {
    collider,
    get isOpen() { return progress === 1; },
    opening: false,
    update(dt) { if (this.opening && progress < 1) setProgress(Math.min(1, progress + dt / 0.85)); },
    reset() { this.opening = false; setProgress(0); },
  };
  collider.data.door = door;
  return door;
}

function buildHall(B, floor) {
  const { box, slab, tiledFloor } = B;
  const y = (floor - 1) * DORM_HEIGHT;
  slab(-12, 5, 5, STAIR_Z, y, 0.2, wall);
  tiledFloor(-12, 5, 5, STAIR_Z, y, { step: 1 });
  for (const x of [-12, 5]) box(x, y, 6.5, 0.20, 3.2, 3, wall);
  box(-10.5, y, STAIR_Z, 3, 3.2, 0.22, wall);
  box(0, y, STAIR_Z, 10, 1.03, 0.22, wall);
  box(0, y + 2.42, STAIR_Z, 10, 0.78, 0.22, wall);
  for (const x of [-10, -5.5, -1, 3.75]) box(x, y + 3.13, 6.5, 0.92, 0.045, 0.15, { ...deco, ink: INK.ORANGE });
  if (floor === 4) slab(-12, 5, 5, STAIR_Z, y + 3.2, 0.2, wall);

  let left = -12;
  let roomDoor;
  // At floor 4 the adjacent dummy door would straddle the room side wall at x=0.
  const centers = floor === 4
    ? [-10.4, -7.1, -3.65, ROOM_DOOR.x]
    : [-10.4, -7.1, -3.65, 0.25, ROOM_DOOR.x];
  const openingHalfWidth = ROOM_DOOR.width / 2 + DOOR_FRAME_WIDTH;
  const openingHeight = DOOR_HEIGHT + DOOR_FRAME_HEIGHT;
  for (const x of centers) {
    const start = x - openingHalfWidth;
    box((left + start) / 2, y, ROOM_DOOR.z, start - left, 3.2, 0.23, wall);
    box(x, y + openingHeight, ROOM_DOOR.z, 2 * openingHalfWidth, 3.2 - openingHeight, 0.23, wall);
    const door = buildDoor(B, x, y, ROOM_DOOR.z, floor === 4 && x === ROOM_DOOR.x);
    roomDoor ??= door;
    left = x + openingHalfWidth;
  }
  box((left + 5) / 2, y, ROOM_DOOR.z, 5 - left, 3.2, 0.23, wall);
  return roomDoor;
}

function buildStairwell(B) {
  const { box, slab, stairs, collider } = B;
  const depth = END_Z - STAIR_Z;
  const wallHeight = ROOM_Y + 3.2 - LOWEST_STAIR_Y;
  for (const x of [-9, -5]) box(x, LOWEST_STAIR_Y, STAIR_Z + depth / 2, 0.19, wallHeight, depth + 0.1, wall);
  box(-7, LOWEST_STAIR_Y, END_Z, 4, wallHeight, 0.22, wall);
  box(-7, LOWEST_STAIR_Y, STAIR_Z, 4, -LOWEST_STAIR_Y - 0.2, 0.22, wall);
  slab(-9, STAIR_Z, -5, END_Z, LOWEST_STAIR_Y, 0.24, wall);
  slab(-9, STAIR_Z, -5, END_Z, ROOM_Y + 3.2, 0.22, wall);
  for (let y = LOWEST_STAIR_Y; y < ROOM_Y - 0.01; y += DORM_HEIGHT) {
    stairs(EAST_FLIGHT, y, STAIR_Z, '+z', 10, FLIGHT_WIDTH, { side: 0, rise: RISE, run: RUN, handrailSide: 1 });
    stairs(WEST_FLIGHT, y + DORM_HEIGHT / 2, TURN_Z, '-z', 10, FLIGHT_WIDTH, { side: 0, rise: RISE, run: RUN, handrailSide: 1 });
    slab(-9, TURN_Z, -5, END_Z, y + DORM_HEIGHT / 2, 0.22, wall);
    box(-7, y + 2.68, END_Z - 0.15, 0.79, 0.085, 0.12, { ...deco, ink: INK.ORANGE });
  }
  // Guard the central stairwell gap without stretching the collider across either walking lane.
  collider(-7, LOWEST_STAIR_Y, (STAIR_Z + TURN_Z) / 2, 0.13, ROOM_Y + 2 - LOWEST_STAIR_Y, TURN_Z - STAIR_Z);
}

export function createDormScene(document, { roomOnly = false } = {}) {
  const scene = new THREE.Scene();
  scene.name = roomOnly ? 'dorm-awake' : 'dorm-prologue';
  const world = new World();
  const B = createBuilder(scene, world);
  const { desk, ladderTarget } = buildRoom(document, scene, B);
  if (roomOnly) {
    // The closing shot faces the desk. No need to rebuild the entire stairwell.
    B.finish();
    return { scene, desk };
  }
  let door;
  for (let floor = 1; floor <= 4; floor++) door = buildHall(B, floor) ?? door;
  buildStairwell(B);
  B.finish();
  const onEastFlight = (x) => Math.abs(x - EAST_FLIGHT) <= FLIGHT_WIDTH / 2;
  return {
    scene, world, ladderTarget, door,
    onSecondLanding({ x, y, z }) {
      return onEastFlight(x) && Math.abs(y - DORM_HEIGHT) < 0.04 && z <= STAIR_Z && z >= 5.2;
    },
    belowFirstFloor({ x, y, z }) {
      return Math.abs(x - WEST_FLIGHT) <= FLIGHT_WIDTH / 2 && z > STAIR_Z && y < -RISE;
    },
  };
}
