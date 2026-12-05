import * as THREE from '../../vendor/three/three.module.js';

export function createWakeSequence({ document, camera, player, onFinish }) {
  const wakeOverlay = document.getElementById('wake-overlay');
  const wakeLine = document.getElementById('wake-line');
  let active = false;
  let wakeTime = 0;

  function update(dt) {
    wakeTime = Math.min(wakeTime + dt, 4.5);
    const lift = THREE.MathUtils.smoothstep(wakeTime, 0.65, 2.65);
    const lean = (1 - lift) * 0.51;
    const pitch = player.pitch - (1 - lift) * 1.05;
    const sway = Math.sin(wakeTime * 4) * (1 - lift) * 0.013;
    camera.position.copy(player.eye);
    camera.position.x -= Math.sin(player.yaw) * lean;
    camera.position.y -= (1 - lift) * 0.17;
    camera.position.z -= Math.cos(player.yaw) * lean;
    camera.rotation.set(pitch, player.yaw, (1 - lift) * 0.22 + sway, 'YXZ');

    const blink = Math.max(0, 1 - Math.abs(wakeTime - 0.78) / 0.16) * 0.86;
    const eyelids = Math.max(1 - THREE.MathUtils.smoothstep(wakeTime, 0.12, 0.65), blink);
    wakeOverlay.style.setProperty('--eyelids', `${eyelids}`);
    const line = wakeTime < 2.35 ? '唔，做了一个好长的梦，梦到自己高考结束了' : '我好想离开这里';
    if (wakeLine.textContent !== line) wakeLine.textContent = line;
    const fadeIn = THREE.MathUtils.smoothstep(wakeTime, 1.05, 1.4);
    const fadeOut = 1 - THREE.MathUtils.smoothstep(wakeTime, 4.15, 4.5);
    wakeLine.style.opacity = fadeIn * fadeOut;

    if (wakeTime >= 4.5) {
      active = false;
      wakeOverlay.classList.remove('open');
      onFinish();
    }
  }

  function start() {
    active = true;
    wakeOverlay.classList.add('open');
    update(0);
  }

  return { start, update, get active() { return active; } };
}
