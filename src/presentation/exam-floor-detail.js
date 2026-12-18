import * as THREE from '../../vendor/three/three.module.js';

const TAU = Math.PI * 2;

// Baked once per arena. R = fractures, G = registration lines, B = paper wear.
// No Canvas dependency, no new quads and no work in the animation loop.
export function buildExamFloorDetail(arena, bounds) {
  const width = 768, height = 640;
  const { left, right, back, front } = bounds;
  const data = new Uint8Array(width * height * 4);
  const sx = (width - 1) / (right - left), sz = (height - 1) / (front - back);
  const pixelWorld = Math.max(1 / sx, 1 / sz);
  let seed = 0xe7540432;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  // Work in world space so the paper texture has no stretch across aspect ratios.
  function line(ax, az, bx, bz, radius, power, channel) {
    const r = radius + pixelWorld;
    const minX = Math.max(0, Math.floor((Math.min(ax, bx) - r - left) * sx));
    const maxX = Math.min(width - 1, Math.ceil((Math.max(ax, bx) + r - left) * sx));
    const minZ = Math.max(0, Math.floor((Math.min(az, bz) - r - back) * sz));
    const maxZ = Math.min(height - 1, Math.ceil((Math.max(az, bz) + r - back) * sz));
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
    for (let j = minZ; j <= maxZ; j++) {
      const z = j / sz + back;
      for (let i = minX; i <= maxX; i++) {
        const x = i / sx + left;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
        const distance = Math.hypot(x - ax - dx * t, z - az - dz * t);
        if (distance > r) continue;
        const opacity = Math.max(0, Math.min(1, (r - distance) / pixelWorld));
        const index = (j * width + i) * 4 + channel;
        data[index] = Math.max(data[index], Math.round(255 * power * opacity));
      }
    }
  }
  const centerZ = arena.minZ * .60 + arena.maxZ * .40;
  const span = arena.maxZ - arena.minZ;
  const seal = Math.min(arena.maxX * .36, span * .279);
  const turn = Math.PI * .125;
  function arc(radius, a0, a1, weight, power, stretch = 1) {
    const step = Math.max(3, Math.ceil(Math.abs(a1 - a0) * radius * 5));
    for (let i = 0; i < step; i++) {
      const a = a0 + (a1 - a0) * i / step, b = a0 + (a1 - a0) * (i + 1) / step;
      line(Math.cos(a) * radius, centerZ + Math.sin(a) * radius * stretch,
        Math.cos(b) * radius, centerZ + Math.sin(b) * radius * stretch, weight, power, 1);
    }
  }
  // Half-lifted ink of a school seal: broad interrupted rings and registration ticks.
  // No solid hazard-sized disc and no fire-red cues.
  for (let k = 0; k < 8; k++) {
    const a = turn + k * TAU / 8;
    arc(seal, a + .032, a + .70, .055, .52);
    arc(seal * .84, a + .14, a + .58, .034, .35);
    for (let m = 0; m < 5; m++) {
      const b = a + .12 + m * .127, r0 = seal + .09, r1 = seal + (m === 2 ? .51 : .31);
      line(Math.cos(b) * r0, centerZ + Math.sin(b) * r0,
        Math.cos(b) * r1, centerZ + Math.sin(b) * r1, .036, .48, 1);
    }
    const u = Math.cos(a + .38), v = Math.sin(a + .38), r = seal * .66, aW = .20;
    for (let b = -1; b <= 1; b++) {
      const offset = b * .15;
      line(u * r - v * offset, centerZ + v * r + u * offset,
        u * (r + aW + (.12 * (b === 0))) - v * offset,
        centerZ + v * (r + aW + (.12 * (b === 0))) + u * offset, .026, .43, 1);
    }
  }
  // Creases beneath the rules, offset from one another like layers of an answer sheet.
  for (const [ax,az,bx,bz] of [
    [left, centerZ - 4.2, right, centerZ - 2.7],
    [left, centerZ + 10.7, right, centerZ + 8.8],
    [-11.8, back, -10.6, front], [12.4, back, 12.1, front],
  ]) {
    line(ax,az,bx,bz,.10,.28,2);
    line(ax + .14,az + .11,bx + .14,bz + .11,.05,.18,2);
  }
  for (const s of [-1, 1]) {
    const x = s * (arena.maxX - .77);
    for (let z = arena.minZ + .85; z < arena.maxZ - .55; z += 1.06) {
      const w = rand() < .22 ? .39 : .19;
      line(x - s * w, z, x, z, .05, .50, 1);
    }
    const z = arena.maxZ - .60;
    for (let i = 0; i < 14; i++) {
      const x = s * (.6 + i * arena.maxX / 15);
      line(x, z, x + s * (.19 + .12 * rand()), z, .052, .47, 1);
    }
  }
  // Fractures taper inwards from border seams; side branches end on separate folds.
  // Strongest strokes stay at the paper edges, not underneath the combat markers.
  for (let k = 0; k < 13; k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const baseZ = k < 10 ? arena.minZ + span * (.06 + Math.floor(k / 2) * .196)
      : arena.maxZ - .30;
    let x = side * (arena.maxX + rand() * 2.05), z = baseZ + (rand() - .5) * 2.45;
    const n = 6 + Math.floor(rand() * 4), f = 1.15 + rand() * .95;
    for (let i = 0; i < n; i++) {
      const t = i / n, nextX = x - side * f * (.65 + rand() * .95);
      const nextZ = z + (rand() - .49) * (2.30 - t * .86);
      line(x, z, nextX, nextZ, .13 * (1 - t) + .018, .88 - t * .51, 0);
      line(x + .11, z + .11, nextX + .11, nextZ + .11, .16 * (1 - t) + .04, .32 - t * .17, 2);
      if (i > 0 && i < n - 2 && rand() > .52) {
        const branchX = nextX - side * (.76 + rand() * 1.4), branchZ = nextZ + (rand() < .5 ? -1 : 1) * (1.05 + rand() * 1.45);
        line(nextX, nextZ, branchX, branchZ, .042 - t * .025, .48 - t * .15, 0);
      }
      x = nextX; z = nextZ;
    }
  }
  // Dry-brush fibres are baked too. The middle has less wear and more clean paper.
  for (let k = 0; k < 1100; k++) {
    const x = left + (right - left) * rand(), z = back + (front - back) * rand();
    const edge = Math.min(1, Math.abs(x) / arena.maxX), n = rand();
    const p = (n * n * .44 + .08) * (.63 + edge * .37);
    line(x, z, x + .04 + rand() * .39, z + (rand() - .5) * .18, .018 + p * .11, p, 2);
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  texture.name = 'exam-floor-ink-fractures-seal-fibres';
  return texture;
}

