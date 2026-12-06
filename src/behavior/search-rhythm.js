export const SEARCH_SWEEP_SECONDS = 1.45;

export function createSearchRhythm(random = Math.random) {
  const start = 0.22 + random() * 0.44;
  return {
    progress: 0,
    direction: 1,
    danger: { start, end: start + 0.23 },
  };
}

export function advance(rhythm, dt) {
  const phase = rhythm.direction > 0 ? rhythm.progress : 2 - rhythm.progress;
  const next = (phase + dt / SEARCH_SWEEP_SECONDS) % 2;
  rhythm.direction = next < 1 ? 1 : -1;
  rhythm.progress = next < 1 ? next : 2 - next;
}

export function inDanger(rhythm) {
  return rhythm.progress >= rhythm.danger.start && rhythm.progress <= rhythm.danger.end;
}
