// Shared world-space limits used by the final exam rules and its 3D stage.
export const EXAM_ARENA = Object.freeze({
  minX: -31.3, maxX: 31.3, minZ: -3.15, maxZ: 28.85,
  bossMinX: -27.6, bossMaxX: 27.6, bossMinZ: 0.3, bossMaxZ: 25.4, bossStandOff: 4.35, bossRadius: 3.15,
  foldStartZ: -4.45, foldEndZ: 30.0, foldGapWidth: 6.1,
  foldGapCenters: Object.freeze([0, -10, 10, -20, 20, -27.5, 27.5]),
  sweepHalfWidth: 31.6,
});

// Durations and cooldowns are seconds; lengths are in arena units.
export const EXAM_DODGE = Object.freeze({
  duration: 0.26, protection: 0.19, cooldown: 1.12, distance: 3.8,
});
export const EXAM_JUMP = Object.freeze({ duration: 0.82, height: 1.11, clearance: 0.48 });