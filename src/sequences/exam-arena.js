// Shared world-space limits used by the final exam rules and its 3D stage.
export const EXAM_ARENA = Object.freeze({
  minX: -14, maxX: 14, minZ: 5.7, maxZ: 20,
  bossMinX: -8, bossMaxX: 8, bossMaxZ: 12, bossStandOff: 4.35, bossRadius: 3.15,
  foldStartZ: 3.1, foldEndZ: 21.4, foldGapWidth: 6.1,
  foldGapCenters: Object.freeze([0, -9, 9]),
  sweepHalfWidth: 14.3,
});

// Durations and cooldowns are seconds; lengths are in arena units.
export const EXAM_DODGE = Object.freeze({
  duration: 0.26, protection: 0.19, cooldown: 1.12, distance: 3.05,
});
export const EXAM_JUMP = Object.freeze({ duration: 0.82, height: 1.11, clearance: 0.48 });