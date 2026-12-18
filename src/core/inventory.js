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
export const INVENTORY_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6',
  'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'];
const SNACK_NAMES = { chips: '薯片', cookies: '饼干', 'spicy-snack': '辣条' };
const PRICE = 2;
const STARTING_MONEY = 10;

export function createInventory({ scene, document, level, campus, onPickup = null }) {
  const slots = Array(INVENTORY_KEYS.length).fill(null);
  const snacks = Object.fromEntries(Object.keys(SNACK_NAMES).map(id => [id, 0]));
  let money = STARTING_MONEY;
  let boughtCola = false;
  const boughtProducts = new Set();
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
    for (const id of Object.keys(snacks)) {
      const element = document.getElementById(`snack-${id}`);
      if (!element) continue;
      element.hidden = snacks[id] === 0;
      element.querySelector?.('b')?.replaceChildren(String(snacks[id]));
    }
  }

  function add(id, name, { equip = false } = {}) {
    const index = slots.indexOf(null);
    if (index === -1) return false;
    if (id === 'rifle') name = '玩具枪';
    slots[index] = { id, name };
    if (equip) selected = index;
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

    const shopItem = Boolean(pickup.itemId);
    const productKey = `${id}:${pickup.pos.toArray().join(',')}`;
    function setTaken(taken) {
      pickup.taken = taken;
      mesh.visible = !taken;
      mesh.raycast = taken ? () => {} : originalRaycast;
      if (particles) particles.visible = !taken;
    }
    const interactable = {
      id, type: 'item', mesh,
      get label() { return shopItem ? `拾取${name}（${PRICE} ￥ 当前还有${money}￥）` : `拾取${name}`; },
      canInteract: () => !pickup.taken,
      interact(_player, fadeText) {
        if (pickup.taken) return false;
        if (!shopItem) {
          if (!add(id, name)) return false;
        } else {
          if (id === 'cola' && boughtCola) { fadeText?.('可乐一瓶就够了，买点其他零食好了，或许用得上呢'); return false; }
          if (id !== 'cola' && !boughtCola) { fadeText?.('还是先买可乐吧'); return false; }
          if (money < PRICE) { fadeText?.('我身上的钱好像不够了'); return false; }
          if (id === 'cola' && !add(id, name)) { fadeText?.('物品栏满了'); return false; }
          money -= PRICE;
          boughtProducts.add(productKey);
          if (id === 'cola') boughtCola = true;
          else { snacks[id]++; onPickup?.(name); renderUI(); }
        }
        setTaken(true);
        return true;
      },
    };
    return { pickup, particles, productKey, shopItem, setTaken, interactable };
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
    return { selected, slots: slots.map(item => item ? { ...item } : null),
      shop: { money, boughtCola, snacks: { ...snacks }, products: [...boughtProducts] } };
  }

  function replaceSelected(id, name) {
    if (!slots[selected]) return false;
    slots[selected] = id === null ? null : { id, name };
    renderUI();
    return true;
  }

  function restore({ selected: index, slots: savedSlots, shop }) {
    money = shop?.money ?? STARTING_MONEY;
    boughtCola = shop?.boughtCola ?? savedSlots.some(item => item?.id === 'cola');
    for (const id of Object.keys(snacks)) snacks[id] = shop?.snacks?.[id] ?? 0;
    boughtProducts.clear();
    for (const key of shop?.products ?? []) boughtProducts.add(key);
    for (let i = 0; i < slots.length; i++) {
      const item = savedSlots[i];
      if (item && Object.hasOwn(snacks, item.id)) {
        snacks[item.id]++;
        slots[i] = null;
      } else slots[i] = item ? { ...item, name: item.id === 'rifle' ? '玩具枪' : item.name } : null;
    }
    for (const { shopItem, productKey, setTaken } of items) {
      if (shopItem) setTaken(boughtProducts.has(productKey));
    }
    if (!select(index)) select(0);
  }

  function reset() {
    time = 0;
    for (const item of items) item.setTaken(false);
    restore({ selected: 0, slots: [] });
    update(0);
  }

  reset();
  return {
    consumeSnack(id) {
      if (!Object.hasOwn(snacks, id) || snacks[id] <= 0) return false;
      snacks[id]--;
      renderUI();
      return true;
    },
    interactables: items.map(item => item.interactable), add, remove,
    hasSpace: () => slots.includes(null),
    equip: id => select(slots.findIndex(item => item?.id === id)),
    has: id => slots.some(item => item?.id === id),
    selectedItem: () => slots[selected], replaceSelected, update, select, getState, restore, reset,
  };
}
