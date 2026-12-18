import { takeClassroomCheckpoint } from '../core/checkpoint.js';

const dialogue = document.getElementById('dialogue');
const dialogueOptions = document.getElementById('dialogue-options');
document.addEventListener('keydown', (event) => {
  if (!dialogue.classList.contains('open') || !/^(Digit|Numpad)[1-4]$/.test(event.code) ||
      event.ctrlKey || event.altKey || event.metaKey) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat) return;
  const option = dialogueOptions.children[Number(event.code.slice(-1)) - 1];
  option?.click();
}, { capture: true });

window.addEventListener('error', (e) => {
  const el = document.getElementById('err') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'err' }));
  el.textContent = 'ERROR: ' + (e.message || e.error) + '\n' + (e.filename || '') + ':' + (e.lineno || '');
});
window.addEventListener('unhandledrejection', (e) => {
  const el = document.getElementById('err') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'err' }));
  el.textContent = 'PROMISE: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason);
});

const { createGame, isSpectatorPath, isEndingPath, isBossPath } = await import('./game.js');
const preview = new URLSearchParams(location.search).has('boss') || isBossPath(location.pathname) || isSpectatorPath(location.pathname) || isEndingPath(location.pathname);
const resumeCheckpoint = preview ? null : takeClassroomCheckpoint(window);
const url = new URL(location.href);
const skipWake = url.searchParams.has('restart');
if (skipWake) {
  url.searchParams.delete('restart');
  window.history.replaceState(window.history.state, '', url.href);
}
createGame({ document, window, location, performance, requestAnimationFrame,
  resumeCheckpoint, resumeNeedsClick: true, skipWake }).run();
