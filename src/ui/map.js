// 全局地图：按 M 打开/关闭，上北下南，标注校园各区域、情报标记与玩家朝向。
const SVG_NS = 'http://www.w3.org/2000/svg';

export function createMap({ document, getPlayer }) {
  const overlay = document.getElementById('map-overlay');
  const marker = document.getElementById('map-player');
  const arrow = document.getElementById('map-player-arrow');
  const intelLayer = document.getElementById('map-intel-markers');
  let open = false;

  function update() {
    const p = getPlayer();
    if (!p || !marker) return;
    const angle = (-p.yaw * 180) / Math.PI;
    marker.setAttribute('transform', `translate(${p.x} ${p.z})`);
    arrow.setAttribute('transform', `rotate(${angle})`);
  }

  // 情报标记由游戏状态一次性替换；update 只移动玩家，不清除这些标记。
  function setMarkers(markers = []) {
    if (!intelLayer) return;
    intelLayer.replaceChildren();
    if (!Array.isArray(markers)) return;

    markers.forEach((item, index) => {
      if (!item || !Number.isFinite(item.x) || !Number.isFinite(item.z)) return;
      const group = document.createElementNS(SVG_NS, 'g');
      group.id = `map-intel-marker-${index}`;
      group.setAttribute('class', 'intel-marker');
      group.setAttribute('data-id', String(item.id ?? ''));
      group.setAttribute('transform', `translate(${item.x} ${item.z})`);

      const circle = document.createElementNS(SVG_NS, 'circle');
      circle.setAttribute('r', '2');
      circle.setAttribute('fill', item.color || '#a01c28');

      const text = document.createElementNS(SVG_NS, 'text');
      text.setAttribute('y', item.z <= -18 ? '5.9' : '-3.4');
      text.textContent = String(item.label ?? '');

      group.append(circle, text);
      intelLayer.append(group);
    });
  }

  function setOpen(next) {
    open = next;
    overlay.classList.toggle('open', open);
    if (open) {
      update();
      document.exitPointerLock?.();
    }
  }

  function toggle() { setOpen(!open); }

  return {
    setMarkers,
    toggle,
    update,
    close: () => setOpen(false),
    isOpen: () => open,
  };
}
