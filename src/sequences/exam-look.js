import { EXAM_DODGE } from './exam-arena.js';

// One first-person pose drives rendering and makes the screen centre the aim point.
// These kicks belong to the ink-game camera only; never let them alter base yaw/pitch.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = x => Math.atan2(Math.sin(x), Math.cos(x));
export const EXAM_LOOK_SENS = 0.00255;
export const EXAM_EYE = 1.58;
export function examLookSensitivity(ads) {
  return EXAM_LOOK_SENS * (1 - 0.48 * (ads || 0));
}
export function aimExamAt(s, target) {
  const dx = target.x - s.x, dz = target.z - s.z;
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(target.y - (EXAM_EYE + (s.y || 0)), Math.hypot(dx, dz)),
  };
}
function initialExamLook(s) {
  const giant = s.chapter === 2;
  return aimExamAt(s, { x: giant ? (s.bossX || 0) : 0,
    y: giant ? 3.8 : 1.47, z: giant ? (s.bossZ || 0) : 0 });
}
export function updateExamLook(s, dt, input = {}) {
  if (!s.lookActive) {
    const pose = initialExamLook(s);
    s.yaw = pose.yaw; s.pitch = pose.pitch;
    s.ads = s.recoilPitch = s.recoilYaw = s.swayX = s.swayY = 0;
    s.lookActive = true;
  }
  const step = clamp(dt, 0, 0.1);
  const dx = Number.isFinite(input.mouseDX) ? input.mouseDX : 0;
  const dy = Number.isFinite(input.mouseDY) ? input.mouseDY : 0;
  s.ads += ((input.aim && !s.dodgeTime ? 1 : 0) - s.ads) * (1 - Math.exp(-17 * step));
  const sens = examLookSensitivity(s.ads);
  s.yaw = wrap(s.yaw - dx * sens);
  s.pitch = clamp(s.pitch - dy * sens, -1.36, 1.36);
  s.recoilPitch *= Math.exp(-22 * step);
  s.recoilYaw *= Math.exp(-25 * step);
  s.swayX = s.swayX * Math.exp(-14 * step) + clamp(dx * 0.0015, -0.07, 0.07);
  s.swayY = s.swayY * Math.exp(-14 * step) + clamp(dy * 0.0015, -0.07, 0.07);
  s.swayX = clamp(s.swayX,-0.15,0.15); s.swayY = clamp(s.swayY,-0.15,0.15);
}
function dodgeCamera(s, yaw) {
  if (!(s.dodgeTime > 0) || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
    return { roll: 0, pitch: 0, fov: 0 };
  }
  const t = clamp(1 - s.dodgeTime / EXAM_DODGE.duration, 0, 1);
  const envelope = Math.sin(Math.PI * t) * (1 - .32*t);
  const along = -(s.dodgeX || 0)*Math.sin(yaw) - (s.dodgeZ || 0)*Math.cos(yaw);
  const across = (s.dodgeX || 0)*Math.cos(yaw) - (s.dodgeZ || 0)*Math.sin(yaw);
  return { roll: -across * .061 * envelope,
    pitch: -along * .026 * envelope + Math.sin(t*Math.PI*3)*.012*envelope,
    fov: 5.4 * envelope };
}
export function examCameraPose(s) {
  const base = s.lookActive ? s : initialExamLook(s);
  const dash = dodgeCamera(s, base.yaw);
  return {
    yaw: base.yaw + (s.recoilYaw || 0),
    pitch: clamp(base.pitch + (s.recoilPitch || 0) + dash.pitch, -1.46, 1.46),
    roll: dash.roll,
  };
}
export function examCombatFov(s) {
  return 70 - (s.ads || 0) * 18 + Math.min(2, (s.recoilPitch || 0) * 43) + dodgeCamera(s,s.yaw || 0).fov;
}
export function projectExamTarget(s, aspect, target, rx, ry) {
  const { yaw, pitch, roll } = examCameraPose(s);
  const dx = target.x - s.x, dy = target.y - (EXAM_EYE + s.y), dz = target.z - s.z;
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const straight = -sy * dx - cy * dz;
  const depth = straight * cp + dy * sp;
  if (depth < 0.16) return null;
  const scale = 1 / (depth * Math.tan(examCombatFov(s) * Math.PI / 360));
  const right = cy*dx - sy*dz, up = dy*cp - straight*sp;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  return { ...target, depth, aimX: (right*cr + up*sr) * scale,
    aimY: (up*cr - right*sr) * scale,
    aimRadiusX: rx * scale, aimRadiusY: ry * scale };
}
export function stampExamShot(s, target, rifle = false) {
  const { yaw, pitch } = examCameraPose(s);
  const dirX = -Math.sin(yaw) * Math.cos(pitch);
  const dirY = Math.sin(pitch);
  const dirZ = -Math.cos(yaw) * Math.cos(pitch);
  const eye = EXAM_EYE + s.y;
  const floor = dirY < -0.012 ? (0.025 - eye) / dirY : 46;
  const distance = target ? target.depth : Math.min(46, floor);
  const id = s.shotSerial = (s.shotSerial || 0) + 1;
  s.shotFX = { id, x: s.x + dirX * distance, y: eye + dirY * distance, z: s.z + dirZ * distance,
    hit: !!target && !target.protected, blocked: !!target?.protected, ground: !target && floor < 46 };
  const quiet = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const k = (rifle ? 0.023 : 0.034) * (1 - (s.ads || 0) * 0.52) * (quiet ? 0.27 : 1);
  const lift = rifle ? 0.4 : 1;
  s.recoilPitch = Math.min(0.082 * lift, (s.recoilPitch || 0) + k * lift);
  s.recoilYaw = clamp((s.recoilYaw || 0) + k * (id % 2 ? 0.23 : -0.2), -0.017, 0.017);
}

