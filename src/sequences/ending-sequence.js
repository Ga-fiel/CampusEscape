import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from '../presentation/render.js';
import { createDormScene, ROOM_Y } from './dorm-scene.js';

const CAMPUS_END = 1.2;
const TEAR_END = 4.15;
const DORM_START = 4.55;
const TYPE_TIME = 2.3;
const FINAL_LINE = '兰博，战争结束了';
const BREATH_START = 0.80;
const WAKE_SETTLED = BREATH_START + 0.5;
const BREATH_END = BREATH_START + 1.8;
const CLOCK_TICK = 2.25;
const REACH = 3.40;
const CLOSE = 4.02;
const CLOSED = 4.85;
const DORM_END = 6.25;
const CARD_START = DORM_START + DORM_END;
const smooth = THREE.MathUtils.smoothstep;

// A simple first-person sleeve and curled fingers follow the lid's *actual* top edge.
function buildClosingHand({ laptop, lid }) {
  const hand = new THREE.Group();
  hand.name = 'dorm-closing-hand';
  laptop.add(hand);
  const skin = makeInkMaterial({ ink: INK.ORANGE, shadeScale: 0.58, shadeBias: 0.42 });
  const blue = makeInkMaterial({ ink: INK.BLUE, fill: true });
  const paper = makeInkMaterial({ ink: INK.BLUE, shadeBias: 0.72 });
  const part = (material, x, y, z, w, h, d) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    hand.add(mesh);
    return mesh;
  };
  part(skin, 0, 0, 0.06, 0.105, 0.049, 0.122);
  for (let i = 0; i < 4; i++) {
    part(skin, (i - 1.5) * 0.026, -0.009, -0.015, 0.024, 0.034, i === 3 ? 0.048 : 0.062).rotation.x = -0.31;
  }
  part(skin, -0.056, -0.021, 0.032, 0.032, 0.043, 0.073).rotation.y = 0.30;
  part(paper, 0.009, -0.014, 0.137, 0.130, 0.089, 0.063);
  part(blue, 0.095, -0.098, 0.42, 0.152, 0.138, 0.57).rotation.set(0.30, 0.29, 0);
  const reach = new THREE.Vector3();
  const away = new THREE.Vector3(0.45, -0.18, 0.61);
  return seconds => {
    const shut = smooth(seconds, CLOSE, CLOSED);
    lid.rotation.x = THREE.MathUtils.lerp(-0.2, Math.PI / 2, shut);
    const grip = smooth(seconds, REACH, CLOSE) * (1 - smooth(seconds, CLOSED, CLOSED + 0.64));
    hand.visible = grip > 0;
    if (!hand.visible) return;
    reach.set(0.164, 0.374, -0.048).applyQuaternion(lid.quaternion).add(lid.position);
    hand.position.lerpVectors(away, reach, grip);
    hand.rotation.set(0.15 * (1 - shut), 0.24, -0.08);
  };
}

function lastThought(route) {
  if (route === '正门') return '掌心里，还攥着那张请假条。';
  if (route?.includes('翻墙')) return '手心还蹭着白灰。';
  if (route?.includes('狗洞')) return '袖口里有根草。';
  return '这次，睡个好觉。';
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

export function createEndingSequence({ document, canvas, renderer, campus, summary = null }) {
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
  const memory = lastThought(summary?.route);
  let dorm, closeLaptop;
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
    camera.fov = 58 - settle * 10;
    camera.updateProjectionMatrix();
    camera.position.set(1.48 + wake * 0.48 + shake * 0.09, ROOM_Y + 1.20 + wake * 0.22 - settle * 0.04,
      1.63 + settle * 0.01);
    camera.rotation.set(-0.63 * (1 - wake) - 0.25 * settle + shake * 0.38,
      1.38 + 0.11 * settle + shake * 0.25, 0.13 * (1 - wake) - shake * 0.5, 'YXZ');
    dorm.desk.clock.setText(seconds < CLOCK_TICK ? '2:30' : '2:31');
    closeLaptop(seconds);

    const breath = seconds >= BREATH_START && seconds < BREATH_END;
    const text = breath ? '呼……' : seconds >= BREATH_END && seconds < DORM_END ? memory : '';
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
          dorm = createDormScene(document, { roomOnly: true });
          closeLaptop = buildClosingHand(dorm.desk);
        }
        if (!card.classList.contains('open') || canvas.width !== lastWidth || canvas.height !== lastHeight) {
          dormView(Math.min(elapsed - DORM_START, DORM_END));
          renderer.render(time, {}, camera, dorm.scene);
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
