import * as THREE from '../../vendor/three/three.module.js';
import { createGame } from './game.js';

// A presentation sink: the shared game rules can update HUD elements without a browser.
// children 要真的收下来：结局面板的按钮是 JS 动态建出来的，
// 探针必须能读到"到底给了哪几个选项"并触发它们的 click。
function element() {
  const classes = new Set();
  let html = '';
  let text = '';
  const listeners = new Map();
  const node = {
    style: {
      setProperty(name, value) { this[name] = String(value); },
      removeProperty(name) { delete this[name]; },
    },
    children: [],
    get textContent() { return text; },
    set textContent(value) { text = String(value); html = text; },
    get innerHTML() { return html; },
    set innerHTML(value) {
      html = String(value);
      text = html.replace(/<[^>]*>/g, '');
      // 浏览器里 innerHTML = '' 会把子节点全清掉；假元素必须照做，
      // 否则 showEnding 每次重绘都会在 children 里堆一份旧按钮。
      if (html === '') node.children.length = 0;
    },
    firstChild: { style: {} },
    classList: {
      add: (...names) => names.forEach(n => classes.add(n)),
      remove: (...names) => names.forEach(n => classes.delete(n)),
      contains: name => classes.has(name),
      toggle: (name, force) => {
        const on = force === undefined ? !classes.has(name) : force;
        if (on) classes.add(name); else classes.delete(name);
        return on;
      },
    },
    appendChild(child) { node.children.push(child); return child; },
    append(...children) { children.forEach(child => node.children.push(child)); },
    replaceChildren(...children) { node.children.length = 0; children.forEach(child => node.children.push(child)); },
    setAttribute() {},
    addEventListener(type, fn) { listeners.set(type, fn); },
    // 探针专用：模拟点击。
    click() { listeners.get('click')?.(); },
    dispatchEvent(event) { listeners.get(event.type)?.(event); },
    requestPointerLock() {},
  };
  return node;
}

export function createHeadlessGame({ search = '', pathname = '/', resumeCheckpoint, onRestoreCheckpoint, seed, sessionStorage } = {}) {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element());
      return elements.get(id);
    },
    createElement: element,
    createElementNS: (_ns, _tag) => element(),
    createTextNode: text => ({ nodeType: 3, textContent: String(text) }),
    addEventListener() {}, exitPointerLock() {},
  };
  // 键盘监听要真的收下来：G 扔道具、F 交互、数字键选背包都挂在 keydown 上，
  // 探针没法用 input 对象模拟（那些是"按下瞬间"的边沿事件，不是持续状态）。
  const keyListeners = new Map();
  const window = {
    sessionStorage,
    addEventListener(type, fn) {
      if (!keyListeners.has(type)) keyListeners.set(type, []);
      keyListeners.get(type).push(fn);
    },
    innerWidth: 1280,
    innerHeight: 720,
  };
  let now = 0;
  let timerId = 0;
  const timers = [];
  const schedule = (fn, delay, repeat = false) => {
    const timer = { id: ++timerId, fn, due: now + delay, repeat: repeat ? delay : 0 };
    timers.push(timer);
    return timer.id;
  };
  // 和 setTimeout 配套：game.js 里的提示卡定时器会 clearTimeout 上一支，
  // 不实现的话每次拿道具都会在 timers 里堆一支永不取消的定时器。
  const unschedule = id => {
    const index = timers.findIndex(timer => timer.id === id);
    if (index >= 0) timers.splice(index, 1);
  };
  const renderer = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(74, 1280 / 720, 0.1, 1000),
    post: { uniforms: { uHatch: { value: 1 }, uDebug: { value: 0 } } }, render() {},
  };
  const game = createGame({ document, window, location: { search, pathname, reload() {} }, resumeCheckpoint, onRestoreCheckpoint, seed,
    performance: { now: () => now }, requestAnimationFrame() {},
    setTimeout: (fn, ms) => schedule(fn, ms), clearTimeout: unschedule,
    setInterval: (fn, ms) => schedule(fn, ms, true), renderer });
  const dispatchKey = (type, code, repeat = false) => {
    const event = { code, repeat, preventDefault() {} };
    for (const fn of keyListeners.get(type) || []) fn(event);
  };
  return {
    start: game.start,
    choose: game.choose,
    select: game.select,
    getState: game.getState,
    getCheckpoint: game.getCheckpoint,
    teleport: game.teleport,
    give: game.give,
    // 把假 document 暴露出去，探针可以直接读 HUD 元素（进度条宽度、class 等）。
    // 只给测试用，游戏本身不依赖它。
    document,
    // 探针专用：暴露渲染器里的 scene，方便检查动态物体（比如搜捕时那条黄线）。
    scene: renderer.scene,
    camera: renderer.camera,
    mouseUp(button) { for (const fn of keyListeners.get('mouseup') || []) fn({ button }); },
    // 探针专用：碰撞体世界。合并几何反查不到"哪块盒子在挡人"时，
    // 只能靠碰撞体列表定位（用户报"这里有个莫名其妙的立方体"就是这么查的）。
    world: game.world,
    step(seconds, input = {}) {
      if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('seconds must be a non-negative finite number');
      Object.assign(game.input, input);
      const end = now + seconds * 1000;
      while (now < end) {
        const dt = Math.min(50, end - now);
        now += dt;
        const due = timers.filter(timer => timer.due <= now).sort((a, b) => a.due - b.due || a.id - b.id);
        for (const timer of due) {
          if (timer.repeat) timer.due += timer.repeat; else timers.splice(timers.indexOf(timer), 1);
          timer.fn();
        }
        game.step(dt / 1000, now / 1000);
      }
      return game.getState();
    },
    // 探针专用：模拟按一次键（keydown + keyup）。
    // 和 input 对象不同，这条路径会走真正的 keydown 处理 —— 边沿事件只能这么测。
    keyDown: (code, repeat = false) => dispatchKey('keydown', code, repeat),
    keyUp: code => dispatchKey('keyup', code),
    press(code, repeat = false) {
      dispatchKey('keydown', code, repeat);
      dispatchKey('keyup', code);
      return game.getState();
    },
  };
}
