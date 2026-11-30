// 全局地图：按 M 打开/关闭，上北下南，标注校园各区域与玩家朝向。
export function createMap({ document, getPlayer }) {
  const overlay = document.getElementById('map-overlay');
  const marker = document.getElementById('map-player');
  const arrow = document.getElementById('map-player-arrow');
  let open = false;

  function update() {
    const p = getPlayer();
    if (!p || !marker) return;
    const angle = (-p.yaw * 180) / Math.PI;
    marker.setAttribute('transform', `translate(${p.x} ${p.z})`);
    arrow.setAttribute('transform', `rotate(${angle})`);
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
    toggle,
    update,
    close: () => setOpen(false),
    isOpen: () => open,
  };
}
