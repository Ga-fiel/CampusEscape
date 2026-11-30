import * as THREE from '../vendor/three/three.module.js';
import { INK, makeInkMaterial } from './render.js';

const ITEM_IDS = { 数学试卷: 'math-paper', 请假条: 'leave-slip', 辣条: 'spicy-snack' };

export function createInventory({ scene, document, level, campus }) {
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
    return true;
  }

  const pickups = [...level.pickups, ...(campus?.pickups ?? [])];
  const items = pickups.filter(pickup => Object.hasOwn(ITEM_IDS, pickup.name)).map(pickup => {
    const { mesh, name } = pickup;
    const id = ITEM_IDS[name];
    if (id === 'math-paper') {
      mesh.position.set(-9.14, 8.815, -4.02);
      pickup.pos.set(-9.14, 8.79, -4.02);
    }
    const originalRaycast = mesh.raycast;
    const particles = new THREE.Group();
    particles.position.copy(mesh.position);
    particles.position.y += 0.025;
    for (let i = 0; i < 14; i++) particles.add(new THREE.Mesh(particleGeometry, particleMaterial));
    scene.add(particles);

    const interactable = { id, type: 'item', label: `拾取${name}`, mesh, interact() {
      if (pickup.taken || !add(id, name)) return false;
      pickup.taken = true;
      mesh.visible = false;
      mesh.raycast = () => {};
      particles.visible = false;
      return true;
    } };
    return { pickup, particles, originalRaycast, interactable };
  });

  function update(dt) {
    time += dt;
    for (const { particles } of items) {
      if (!particles.visible) continue;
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

  function reset() {
    slots.fill(null);
    selected = 0;
    time = 0;
    for (const { pickup, particles, originalRaycast } of items) {
      pickup.taken = false;
      pickup.mesh.visible = true;
      pickup.mesh.raycast = originalRaycast;
      particles.visible = true;
    }
    update(0);
    renderUI();
  }

  reset();
  return { interactables: items.map(item => item.interactable), add, remove, has: id => slots.some(item => item?.id === id), update, select, getState, reset };
}
