import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from '../presentation/render.js';

const CAMPUS_END = 1.2;
const TEAR_END = 4.15;
const DORM_START = 4.55;
const TYPE_TIME = 2.3;
const FINAL_LINE = '兰博，战争结束了';
const BREATH_START = 0.80;
const WAKE_SETTLED = BREATH_START + 0.5;
const BREATH_END = BREATH_START + 1.8;
const DORM_END = BREATH_END + 3;
const CARD_START = DORM_START + DORM_END;
const smooth = THREE.MathUtils.smoothstep;

function buildDorm() {
  const scene = new THREE.Scene();
  const cube = new THREE.BoxGeometry(1, 1, 1);
  const materials = new Map();
  function box(x, y, z, width, height, depth, ink = INK.BLUE, fill = false) {
    const key = `${ink}:${fill}`;
    if (!materials.has(key)) materials.set(key, makeInkMaterial({ ink, fill }));
    const mesh = new THREE.Mesh(cube, materials.get(key));
    mesh.position.set(x, y, z);
    mesh.scale.set(width, height, depth);
    scene.add(mesh);
    return mesh;
  }

  box(0.7, -0.07, 1.15, 5, 0.14, 4.2);
  box(0.7, 1.5, -0.93, 5, 3, 0.12);
  box(-1.8, 1.5, 1.15, 0.12, 3, 4.2);
  box(3.2, 1.5, 1.15, 0.12, 3, 4.2);
  box(0.7, 3.04, 1.15, 5, 0.12, 4.2);

  for (const x of [0, 2.05]) {
    for (const dx of [-0.84, 0.84]) {
      for (const z of [-0.75, 0.50]) box(x + dx, 1.18, z, 0.07, 2.36, 0.07, INK.BLACK);
    }
    box(x, 1.98, -0.13, 1.78, 0.12, 1.38, INK.BLACK);
    box(x, 2.11, -0.13, 1.62, 0.16, 1.20, INK.BLUE);
    box(x - 0.55, 2.24, -0.18, 0.40, 0.12, 0.77, INK.PINK);
    box(x + 0.22, 2.21, -0.13, 1.13, 0.08, 1.16, INK.GREEN);
    box(x, 2.32, 0.52, 1.72, 0.05, 0.06, INK.BLACK);
    box(x, 0.77, -0.13, 1.64, 0.09, 1.16, INK.ORANGE);
    box(x + 0.63, 0.42, -0.27, 0.32, 0.65, 0.62, INK.ORANGE);
    for (const dx of [-0.84, -0.58]) box(x + dx, 1.12, 0.66, 0.045, 2.24, 0.06, INK.BLACK);
    for (let i = 1; i <= 6; i++) box(x - 0.71, i * 0.32, 0.66, 0.25, 0.045, 0.11, INK.BLACK);
  }

  box(0.10, 0.833, -0.21, 0.66, 0.035, 0.45, INK.BLACK);
  box(0.10, 0.851, -0.29, 0.58, 0.008, 0.20, INK.BLACK, true);
  for (let row = 0; row < 4; row++) {
    box(0.10, 0.855, -0.365 + row * 0.045, 0.54, 0.004, 0.007, INK.BLUE);
  }
  box(0.10, 0.853, -0.075, 0.19, 0.006, 0.12, INK.BLUE);
  const lid = new THREE.Group();
  lid.position.set(0.10, 0.85, -0.43);
  lid.rotation.x = -0.31;
  lid.add(box(0, 0.21, 0, 0.66, 0.43, 0.026, INK.BLACK, true));
  lid.add(box(0, 0.22, 0.015, 0.61, 0.365, 0.008, INK.BLUE, true));
  for (let i = 0; i < 5; i++) {
    const width = 0.24 - i * 0.028;
    lid.add(box(-0.22 + width / 2, 0.33 - i * 0.044, 0.020, width, 0.007, 0.003, INK.GREEN, true));
  }
  scene.add(lid);
  box(-0.37, 0.83, 0.23, 0.29, 0.035, 0.32, INK.RED);
  box(-0.36, 0.859, 0.23, 0.275, 0.025, 0.30, INK.BLUE);
  box(1.53, 0.97, -0.53, 0.032, 0.31, 0.21, INK.RED);
  box(1.59, 0.91, -0.50, 0.047, 0.20, 0.25, INK.GREEN);

  return scene;
}

// 相邻纸片共用锯齿边界，在撕开前能拼回完整画面。
function paperPieces() {
  const splits = [0, 0.17, 0.38, 0.61, 0.82, 1];
  const edges = splits.map((x, edge) => Array.from({ length: 25 }, (_, row) => {
    const y = row / 24;
    const jag = edge === 0 || edge === splits.length - 1 ? 0 :
      Math.sin(y * 8 + edge) * 0.045 + Math.sin(row * 9.3 + edge * 4) * 0.017;
    return [x + jag, y];
  }));
  return edges.slice(0, -1).map((edge, i) => edge.concat([...edges[i + 1]].reverse()));
}

export function createEndingSequence({ document, canvas, renderer, campus }) {
  const overlay = document.getElementById('victory');
  const tear = document.getElementById('victory-tear');
  const veil = document.getElementById('victory-veil');
  const card = document.getElementById('victory-card');
  const line = document.getElementById('victory-line');
  const thought = document.getElementById('victory-thought');
  const camera = renderer.camera.clone();
  const centerX = (campus.wall.x1 + campus.wall.x2) / 2;
  const centerZ = (campus.wall.z1 + campus.wall.z2) / 2;
  const pieces = paperPieces();
  const photo = document.createElement('canvas');
  let dorm;
  let tearContext;
  let photoContext;
  let photographed = false;
  let elapsed = 0;
  let lastWidth = 0, lastHeight = 0;

  function campusView() {
    camera.position.set(centerX - 89, 126 + elapsed * 3, centerZ + 107 - elapsed * 2);
    camera.lookAt(centerX - 7, 0, centerZ - 8);
    const aspect = renderer.camera.aspect;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(27)) / Math.min(1, aspect / 1.37)));
    camera.updateProjectionMatrix();
  }

  function paintTear(progress) {
    const width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight);
    const scale = Math.min(1, 960 / Math.max(width, height));
    const w = Math.round(width * scale), h = Math.round(height * scale);
    if (tear.width !== w || tear.height !== h) { tear.width = w; tear.height = h; }
    tearContext.clearRect(0, 0, w, h);
    pieces.forEach((piece, i) => {
      const p = smooth(progress, i * 0.045, 0.86 + i * 0.034);
      const cx = (piece[0][0] + piece.at(-1)[0]) * w / 2;
      const skew = (i - 2) * p;
      tearContext.save();
      tearContext.translate(cx + skew * w * 0.245, h * (0.5 + p * p * (0.48 + (i % 2) * 0.45)));
      tearContext.rotate(skew * 0.25 + (i % 2 ? -0.10 : 0.14) * p);
      tearContext.translate(-cx, -h / 2);
      tearContext.beginPath();
      piece.forEach(([x, y], n) => n ? tearContext.lineTo(x * w, y * h) : tearContext.moveTo(x * w, y * h));
      tearContext.closePath();
      tearContext.save();
      tearContext.clip();
      tearContext.drawImage(photo, 0, 0, w, h);
      tearContext.restore();
      tearContext.strokeStyle = `rgba(244,241,230,${0.82 * Math.min(1, p * 10)})`;
      tearContext.lineWidth = Math.max(1.4, w * 0.003);
      tearContext.stroke();
      tearContext.restore();
    });
  }

  function dormView(seconds) {
    const wake = smooth(seconds, 0.46, 0.83);
    const settle = smooth(seconds, 0.83, WAKE_SETTLED);
    const shockTime = Math.max(0, seconds - 0.46);
    const breathShake = smooth(seconds, BREATH_START - 0.10, BREATH_START + 0.06) *
      (1 - smooth(seconds, WAKE_SETTLED - 0.15, WAKE_SETTLED));
    const shake = Math.sin(shockTime * 29) * Math.exp(-shockTime * 5) * wake * (1 - settle) +
      Math.sin(shockTime * 23) * breathShake * 0.15;
    camera.fov = 74;
    camera.updateProjectionMatrix();
    camera.position.set(-0.18 + settle * 0.13 + shake * 0.12, 0.96 + wake * 0.56 - settle * 0.08, 0.30 + wake * 0.64 + settle * 0.18);
    camera.rotation.set(-0.64 * (1 - wake) + 0.23 * wake - settle * 0.25 + shake * 0.49,
      0.19 * (1 - wake) - settle * 0.28 + shake * 0.34, 0.24 * (1 - wake) - shake * 0.7, 'YXZ');

    const breath = seconds >= BREATH_START && seconds < BREATH_END;
    const text = breath ? '呼....' : seconds >= BREATH_END && seconds < DORM_END ? '原来是梦啊' : '';
    if (thought.textContent !== text) thought.textContent = text;
    thought.style.opacity = breath
      ? smooth(seconds, BREATH_START, BREATH_START + 0.14) * (1 - smooth(seconds, BREATH_END - 0.13, BREATH_END))
      : smooth(seconds, BREATH_END, BREATH_END + 0.28) * (1 - smooth(seconds, DORM_END - 0.3, DORM_END));
  }

  return {
    start() {
      overlay.classList.add('open');
      tearContext = tear.getContext?.('2d');
      photoContext = photo.getContext?.('2d');
    },
    update(dt, time) {
      elapsed += dt;
      if (elapsed < CAMPUS_END) {
        campusView();
        renderer.render(time, {}, camera);
        veil.style.opacity = `${1 - smooth(elapsed, 0, 0.35)}`;
      } else if (elapsed < DORM_START) {
        if (!photographed && photoContext && tearContext) {
          campusView();
          renderer.render(time, {}, camera);
          const scale = Math.min(1, 960 / Math.max(canvas.width, canvas.height));
          photo.width = Math.max(1, Math.round(canvas.width * scale));
          photo.height = Math.max(1, Math.round(canvas.height * scale));
          photoContext.drawImage(canvas, 0, 0, photo.width, photo.height);
          photographed = true;
          tear.classList.add('open');
        }
        const progress = (elapsed - CAMPUS_END) / (TEAR_END - CAMPUS_END);
        if (photographed) paintTear(progress);
        veil.style.opacity = `${smooth(elapsed, TEAR_END - 0.42, TEAR_END)}`;
      } else {
        if (!dorm) {
          tear.classList.remove('open');
          tear.width = tear.height = photo.width = photo.height = 1;
          dorm = buildDorm();
        }
        if (!card.classList.contains('open') || canvas.width !== lastWidth || canvas.height !== lastHeight) {
          dormView(Math.min(elapsed - DORM_START, DORM_END));
          renderer.render(time, {}, camera, dorm);
          lastWidth = canvas.width;
          lastHeight = canvas.height;
        }
        const seconds = elapsed - DORM_START;
        const blink = Math.max(0, 1 - Math.abs(seconds - 0.92) / 0.12) * 0.74;
        veil.style.opacity = `${Math.max(1 - smooth(seconds, 0.07, 0.55), blink)}`;
        if (elapsed >= CARD_START) {
          card.classList.add('open');
          const progress = THREE.MathUtils.clamp((elapsed - CARD_START) / TYPE_TIME, 0, 1);
          const letters = 1 + Math.floor(progress * (FINAL_LINE.length - 1));
          if (line.textContent.length < letters) line.textContent = FINAL_LINE.slice(0, letters);
          if (letters === FINAL_LINE.length) card.classList.add('complete');
        }
      }
    },
  };
}
