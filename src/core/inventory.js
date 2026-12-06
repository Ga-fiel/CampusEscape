import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from '../presentation/render.js';

// 请假条拆成两张（用户要求）：
//   leave-slip-blank：办公室抽屉里搜出来的空白条，谁也没签
//   leave-slip      ：找朋友代签之后的正式请假条，只有它能给门卫看
const ITEM_IDS = {
  数学试卷: 'math-paper',
  请假条: 'leave-slip',
  辣条: 'spicy-snack',
};
// 旧场景拾取物按名称映射，货架商品直接提供背包道具 ID。

// onPickup(name)：拿到东西时回调一次。
// 原来拾取道具只有左下角背包格多一个格子、屏幕没有任何提示，
// 玩家常常不知道"刚才那下到底捡到没有"（用户要求：每拿个道具跳一个提示）。
// 统一放在 add() 里做，这样拾取物、钳子、废椅子、请假条四条来源都覆盖到。
export function createInventory({ scene, document, level, campus, onPickup = null }) {
  const slots = Array(8).fill(null);
  const particleGeometry = new THREE.OctahedronGeometry(0.025, 0);
  const particleMaterial = makeInkMaterial({ ink: INK.ORANGE, fill: true });
  let selected = 0;
  let time = 0;

  function renderUI() {
    const elements = document.getElementById('inventory')?.querySelectorAll?.('.inventory-slot');
    elements?.forEach((element, index) => {
      element.classList.toggle('selected', index === selected);
      const item = element.querySelector('.item');
      if (item) item.textContent = slots[index]?.name || '';
    });
  }

  function add(id, name) {
    const index = slots.indexOf(null);
    if (index === -1) return false;
    slots[index] = { id, name };
    renderUI();
    // 同一件东西不重复提示：请假条可以被反复搜出来（抽屉每开一次都 add），
    // 提示只在"这一格从空变成有"的时候弹。
    onPickup?.(name);
    return true;
  }

  const pickups = [...level.pickups, ...(campus?.pickups ?? [])];
  const items = pickups.filter(pickup => pickup.itemId || Object.hasOwn(ITEM_IDS, pickup.name)).map(pickup => {
    const { mesh, name } = pickup;
    const id = pickup.itemId || ITEM_IDS[name];
    if (id === 'math-paper') {
      mesh.position.set(-9.14, 8.815, -4.02);
      pickup.pos.set(-9.14, 8.79, -4.02);
    }
    const originalRaycast = mesh.raycast;
    const particles = pickup.itemId ? null : new THREE.Group();
    if (particles) {
      particles.position.copy(mesh.position);
      particles.position.y += 0.025;
      for (let i = 0; i < 14; i++) particles.add(new THREE.Mesh(particleGeometry, particleMaterial));
      scene.add(particles);
    }

    const interactable = { id, type: 'item', label: `拾取${name}`, mesh, canInteract: () => !pickup.taken, interact() {
      if (pickup.taken || !add(id, name)) return false;
      pickup.taken = true;
      mesh.visible = false;
      mesh.raycast = () => {};
      if (particles) particles.visible = false;
      return true;
    } };
    return { pickup, particles, originalRaycast, interactable };
  });

  function update(dt) {
    time += dt;
    for (const { particles } of items) {
      if (!particles?.visible) continue;
      particles.children.forEach((particle, i) => {
        const angle = i * Math.PI * 2 / particles.children.length + time * 0.7;
        const radius = 0.19 + 0.05 * Math.sin(time * 2 + i);
        particle.position.set(Math.cos(angle) * radius, (time * 0.16 + i * 0.047) % 0.65, Math.sin(angle) * radius);
        particle.scale.setScalar(0.7 + 0.3 * Math.sin(time * 4 + i));
      });
    }
  }

  function remove(id) {
    const index = slots.findIndex(item => item?.id === id);
    if (index === -1) return false;
    slots[index] = null;
    renderUI();
    return true;
  }

  function select(index) {
    if (!Number.isInteger(index) || index < 0 || index >= slots.length) return false;
    selected = index;
    renderUI();
    return true;
  }

  function getState() {
    return { selected, slots: slots.map(item => item ? { ...item } : null) };
  }

  function replaceSelected(id, name) {
    if (!slots[selected]) return false;
    slots[selected] = id === null ? null : { id, name };
    renderUI();
    return true;
  }

  function restore({ selected: index, slots: savedSlots }) {
    for (let i = 0; i < slots.length; i++) {
      slots[i] = savedSlots[i] ? { ...savedSlots[i] } : null;
    }
    select(index);
  }

  function reset() {
    slots.fill(null);
    selected = 0;
    time = 0;
    for (const { pickup, particles, originalRaycast } of items) {
      pickup.taken = false;
      pickup.mesh.visible = true;
      pickup.mesh.raycast = originalRaycast;
      if (particles) particles.visible = true;
    }
    update(0);
    renderUI();
  }

  reset();
  return {
    interactables: items.map(item => item.interactable), add, remove,
    has: id => slots.some(item => item?.id === id),
    selectedItem: () => slots[selected], replaceSelected, update, select, getState, restore, reset,
  };
}
