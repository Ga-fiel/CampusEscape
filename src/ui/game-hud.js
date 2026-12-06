export function flashText(element, text) {
  element.textContent = text;
  element.classList.remove('bump-anim');
  void element.offsetWidth;
  element.classList.add('bump-anim');
}

export function appendOptionHint(document, button, text) {
  if (!text) return;
  const hint = document.createElement('i');
  hint.textContent = text;
  button.appendChild(hint);
}

export function createGameHud({ document, later, cancel }) {
  const centerFadeEl = document.getElementById('center-fade');
  const searchEl = document.getElementById('search');
  const searchLab = document.getElementById('search-lab');
  const searchFill = document.getElementById('search-fill');
  const searchDangerEl = document.getElementById('search-danger');
  const searchCursorEl = document.getElementById('search-cursor');
  const speechEl = document.getElementById('speech');
  const speechWho = document.getElementById('speech-who');
  const speechSay = document.getElementById('speech-say');
  const pickupToast = document.getElementById('pickup-toast');
  const pickupWho = document.getElementById('pickup-who');
  const pickupSay = document.getElementById('pickup-say');
  const routeProgressEl = document.getElementById('route-progress');

  function speak(who, say) {
    centerFadeEl.classList.remove('bump-anim', 'turn-warning');
    speechWho.textContent = who;
    speechSay.textContent = say;
    speechEl.classList.remove('bump-anim');
    void speechEl.offsetWidth;
    speechEl.classList.add('bump-anim');
  }

  function fadeText(text) {
    speechEl.classList.remove('bump-anim');
    centerFadeEl.classList.remove('turn-warning');
    flashText(centerFadeEl, text);
  }

  // 拾取道具的提示卡：外观和对话卡片一样（用户要求），但不带选项、自己淡出。
  // 和中央台词区（#speech）分开，是因为台词区一屏只有两行、3.4 秒就没了，
  // 拿东西这种"确认型"信息挤进去会和老师的喊话互相覆盖。
  let pickupToastTimer = null;
  function showPickup(who, say) {
    pickupWho.textContent = who;
    pickupSay.textContent = say;
    pickupToast.classList.remove('open');
    void pickupToast.offsetWidth;
    pickupToast.classList.add('open');
    if (pickupToastTimer) cancel(pickupToastTimer);
    pickupToastTimer = later(() => {
      pickupToast.classList.remove('open');
      pickupToastTimer = null;
    }, 2600);
  }

  function updateSearchHud(routeState, deskSearching, deskProgress, deskWindow) {
    routeProgressEl.textContent = routeState.label || '';
    searchEl.classList.toggle('desk-timing', deskSearching);
    const searching = deskSearching || !!routeState.searching;
    searchEl.classList.toggle('on', searching);
    if (searching) {
      const progress = deskSearching ? deskProgress : (routeState.searchProgress || 0);
      const danger = deskSearching ? deskWindow : routeState.searchDanger;
      const inDangerNow = !deskSearching && !!routeState.searchInDanger;
      const pct = Math.round(progress * 100);
      searchLab.textContent = deskSearching
        ? '指针进入黄区时按空格'
        : `翻找${routeState.searchSpot} ${pct}%`;
      searchFill.style.width = deskSearching ? '0%' : `${pct}%`;
      // 游标：一条黑竖线跟着白条前沿走，标出"现在搜到哪儿了"。
      // 白条只给长度，游标给刻度 —— 在黄区里判断"还能按多久"要看这条线。
      searchCursorEl.style.left = `${pct}%`;
      searchCursorEl.style.opacity = '1';
      // 黄色危险区：画在条子底层，白条压在上面推进。
      // 踩进黄区还没松手 → 整条闪一下并提示"松手"，这是这个机制唯一的提示。
      if (danger) {
        searchDangerEl.style.left = `${Math.round(danger.start * 100)}%`;
        searchDangerEl.style.width = `${Math.round((danger.end - danger.start) * 100)}%`;
      }
      searchEl.classList.toggle('warn', inDangerNow);
      if (inDangerNow) {
        searchLab.textContent = `松手！${routeState.searchSpot} ${pct}%`;
      }
    } else {
      searchEl.classList.remove('warn');
      searchCursorEl.style.opacity = '0';
    }
  }

  return { speak, fadeText, showPickup, updateSearchHud };
}
