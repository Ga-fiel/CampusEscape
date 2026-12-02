// ============================================================
//  搜索节奏（翻器材室 / 翻办公桌共用）
// ============================================================
// 需求原文：「正常搜索不会发出动静，进度条是白色的，中间有部分黄色区块，
// 进度条到黄色区块的时候必须松开一次然后重新按，不然就会发出响声，
// 触发老师的盘问」。
//
// 实现方式：
//   · 每处容器第一次开始翻时，随机掷一段「黄色危险区」[start, end]（0~1 的进度）。
//   · 进度落在危险区里、手还按着 —— 什么都不用做，就是"该松手了"的提示。
//   · 在危险区里松一次手 → released = true，之后接着按到翻完都不会响。
//   · 一路按着穿过 end → 响声（racket），进度清零、危险区重掷，玩家得重来。
//
// 危险区为什么随机：固定位置玩家背下来就成了无脑按两段，
// 随机之后每次都得盯着那条黄块。
// ============================================================

// 危险区起点：0.32 ~ 0.54。留出前 1/3 让玩家先看见条子在动，
// 又不至于快到翻完才出现（那样松手没意义）。
const START_MIN = 0.32;
const START_SPAN = 0.22;
// 危险区宽度：0.16 ~ 0.30。太窄来不及反应，太宽等于全程都要松手。
const WIDTH_MIN = 0.16;
const WIDTH_SPAN = 0.14;
// 危险区最晚收到 0.94，保证它后面还留一小段"松手之后的安心区"。
const END_MAX = 0.94;
// 响过一声之后重掷的危险区，起点至少要比当前进度再往后这么多，
// 否则重掷出来的黄区在玩家已经走过去的位置上，下一帧立刻又响一次。
const RETRY_GAP = 0.06;

export function rollDanger(random = Math.random, minStart = START_MIN) {
  const floor = Math.min(END_MAX - WIDTH_MIN, Math.max(START_MIN, minStart));
  const start = floor + random() * Math.max(0, END_MAX - WIDTH_MIN - floor);
  const end = Math.min(END_MAX, start + WIDTH_MIN + random() * WIDTH_SPAN);
  return { start, end };
}

// 一次搜索的完整状态。progress 是 0~1 的相对进度（不是秒）。
export function createSearchRhythm(random = Math.random) {
  return {
    progress: 0,
    danger: rollDanger(random),
    released: false,   // 这一处是否已经在危险区里松过手
  };
}

// 推进一次搜索。返回 'racket' | null。
//   holding  : 这一帧是否按着 F
//   progress : 本帧推进后的相对进度 0~1
// 松手时调用方也要调一次（holding=false），这是"记录已松手"的唯一时机。
export function advance(rhythm, { holding, progress, random = Math.random }) {
  if (!holding) {
    if (progress >= rhythm.danger.start) rhythm.released = true;
    rhythm.progress = progress;
    return null;
  }
  rhythm.progress = progress;
  // 还按着，且进度已经越过危险区末端，但中途没松过手 → 响。
  // progress 已经到 1 的不算响：那说明这一处已经翻完了，该走"完成"分支。
  // 少了这个条件就会死循环 —— 进度满格后每帧都越过 danger.end，重掷的黄区
  // 又只能落在满格之前，于是每帧响一次、可疑度无限上涨（实测一处刷到 45%）。
  if (!rhythm.released && progress >= rhythm.danger.end && progress < 1) {
    rhythm.progress = progress;
    rhythm.released = false;
    // 重掷的危险区必须落在当前进度之后，否则下一帧就在黄区里、立刻再响。
    rhythm.danger = rollDanger(random, progress + RETRY_GAP);
    return 'racket';
  }
  return null;
}

// 供 UI 用：现在是不是"正在危险区里、还没松手"——这时候要提示玩家松手。
export function inDanger(rhythm, progress) {
  return !rhythm.released && progress >= rhythm.danger.start && progress < rhythm.danger.end;
}
