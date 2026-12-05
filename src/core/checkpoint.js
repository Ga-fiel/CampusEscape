// The campus stays paused until the classroom exit. Rebuilding its seeded
// starting state and restoring classroom/player changes recreates that moment.
const KEY = 'campus-escape:resume-classroom-v1';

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
