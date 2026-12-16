// The campus stays paused until the classroom exit. Rebuilding its seeded
// starting state and restoring classroom/player changes recreates that moment.
const KEY = 'campus-escape:resume-classroom-v1';
const DREAM_KEY = 'campus-escape:dream-v1';

export function createDreamState(window) {
  let value = 0;
  let broken = false;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(DREAM_KEY));
    value = Math.max(0, Math.min(100, Number(saved?.value) || 0));
    broken = saved?.broken === true;
  } catch { /* 无会话存储时仍可在当前页面游玩。 */ }

  function save() {
    try { window.sessionStorage.setItem(DREAM_KEY, JSON.stringify({ value, broken })); }
    catch { /* 当前页面仍保留沉沦度。 */ }
  }

  return {
    get value() { return value; },
    get broken() { return broken; },
    fail() { if (!broken) { value = Math.min(100, value + 10); save(); } return value; },
    breakMeter() { broken = true; value = 0; save(); },
    reset() { value = 0; broken = false; save(); },
  };
}

export function createWorldRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function takeClassroomCheckpoint(window) {
  try {
    const storage = window.sessionStorage;
    const value = storage.getItem(KEY);
    storage.removeItem(KEY);
    const checkpoint = JSON.parse(value);
    return checkpoint?.version === 1 ? checkpoint : null;
  } catch {
    return null;
  }
}

export function reloadClassroomCheckpoint(window, location, checkpoint) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(checkpoint));
  } catch {
    return false;
  }
  location.reload();
  return true;
}
