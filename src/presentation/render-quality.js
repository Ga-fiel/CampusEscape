// Keep the canvas CSS size and game logic independent of internal render resolution.
export const QUALITY_MODES = ['auto', 'fast', 'high'];
export const AUTO_SCALES = [1, .85, .72, .60];
const PIXEL_BUDGET = 1920 * 1080;

export function qualityRatio(mode, width, height, tier = 0) {
  if (mode === 'high') return 1.5;
  const base = Math.min(1, Math.sqrt(PIXEL_BUDGET / Math.max(1, width * height)));
  return base * (mode === 'fast' ? .72 : AUTO_SCALES[tier] ?? 1);
}

export function createAutoQuality() {
  let tier = 0, elapsed = 0, frames = 0, slow = 0, fast = 0;
  function resetWindow() { elapsed = frames = slow = fast = 0; }
  return {
    get tier() { return tier; },
    reset() { tier = 0; resetWindow(); },
    sample(seconds) {
      if (!(seconds > 0) || seconds > .75) { resetWindow(); return false; }
      elapsed += seconds;
      frames++;
      if (elapsed < 1.25) return false;
      const fps = frames / elapsed;
      frames = elapsed = 0;
      slow = fps < 49 ? slow + 1 : 0;
      fast = fps > 58 ? fast + 1 : 0;
      const next = slow >= 2 ? Math.min(tier + 1, AUTO_SCALES.length - 1)
                 : fast >= 10 ? Math.max(tier - 1, 0) : tier;
      if (next === tier) return false;
      tier = next;
      resetWindow();
      return true;
    },
  };
}
