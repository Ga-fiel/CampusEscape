import * as THREE from '../../vendor/three/three.module.js';
import { getTeacherRig, setTeacherWalking } from '../actors/npc.js';
import { buildWukong, WUKONG_IMPACT_TIME } from '../actors/wukong.js';
import { createNpcNavigation } from '../actors/npc-navigation.js';
import { INK, makeInkMaterial } from '../presentation/render.js';

const CANTEEN = { x1: -66, x2: -38, z1: 2, z2: 34 };
const TERRORIST_HOME = new THREE.Vector3(-44.32, 0, 6.95);
const MONKEY_HOME = new THREE.Vector3(50.38, 3.57, 13.54);
const RUN_SPEED = 4.2;

function buildRifle(parent) {
  const rifle = new THREE.Group();
  const dark = makeInkMaterial({ ink: INK.BLACK, fill: true });
  const metal = makeInkMaterial({ ink: INK.BLUE, fill: true });
  const part = (geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    rifle.add(mesh);
    return mesh;
  };
  part(new THREE.BoxGeometry(0.64, 0.13, 0.10), metal, 0, 0, 0);
  part(new THREE.BoxGeometry(0.32, 0.15, 0.09), dark, -0.43, -0.015, 0);
  part(new THREE.CylinderGeometry(0.027, 0.027, 0.48, 8), dark, 0.54, 0.02, 0).rotation.z = Math.PI / 2;
  part(new THREE.BoxGeometry(0.11, 0.30, 0.08), dark, 0.08, -0.19, 0).rotation.z = -0.20;
  part(new THREE.BoxGeometry(0.09, 0.20, 0.08), dark, -0.18, -0.13, 0);
  parent.add(rifle);
  return rifle;
}

export function createCampusEncounters({
  scene, world, player, camera, inventory, canteenLady, doors = [], targets,
  showDialogue, closeDialogue = () => {}, fadeText,
  later = (fn, ms) => setTimeout(fn, ms), onBreakDread = () => {},
}) {
  // The stranger shares a walk rig with the canteen staff, not their appearance.
  canteenLady.position.copy(TERRORIST_HOME);
  canteenLady.rotation.y = Math.PI;
  const terroristRig = getTeacherRig(canteenLady);
  const rifle = buildRifle(terroristRig.forearms[1]);
  rifle.position.set(0, -0.32, -0.02);
  rifle.rotation.y = Math.PI / 2;
  const terroristNav = createNpcNavigation({ world, actor: canteenLady, doors, students: [], floorY: 0 });

  const monkey = buildWukong(scene, MONKEY_HOME, -Math.PI / 2);
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.035, 8, 28), makeInkMaterial({ ink: INK.ORANGE, fill: true }));
  hoop.rotation.x = Math.PI / 2;
  hoop.visible = false;
  scene.add(hoop);

  let canteenStage = 'idle';
  let monkeyStage = 'idle';
  let monkeyTime = 0;
  let departureTime = null;
  let sequenceTime = 0;
  let frozenId = null;
  let elapsed = 0;
  let path = [];
  let repath = 0;
  const interactables = [
    { id: 'canteen-stranger', type: 'person', label: '食堂怪客', mesh: canteenLady, canInteract: () => false },
    { id: 'wukong', type: 'person', label: '大圣', mesh: monkey.group,
      canInteract: () => monkeyStage === 'approach' },
  ];

  // 沿 A* 路径移动，撞到门会由 nav.step 自动推开，绝不穿墙。
  function walkTo(target, speed, dt, reach) {
    let moved = 0;
    repath -= dt;
    if (repath <= 0) {
      path = terroristNav.plan(target, reach);
      repath = 0.25;
    }
    let remaining = dt;
    while (remaining > 0.0001) {
      const next = path[0] ?? target;
      const distance = terroristNav.distance(next);
      if (!path.length && distance < reach) break;
      if (path.length && distance < 0.03) { path.shift(); continue; }
      const stepTime = Math.min(remaining, distance / speed);
      const x = canteenLady.position.x, z = canteenLady.position.z;
      terroristNav.step(next, speed, stepTime);
      moved += Math.hypot(canteenLady.position.x - x, canteenLady.position.z - z);
      remaining -= stepTime;
      if (!path.length || terroristNav.distance(next) > 0.03) break;
      path.shift();
    }
    return moved;
  }

  function beginMonkeyDialogue() {
    if (monkeyStage === 'done') return;
    monkeyStage = 'done';
    showDialogue({
      speaker: '大圣', text: '小娃娃，总算认出我了？',
      options: [{ text: '大圣？你不是……在我桌上吗？', onSelect() {
        showDialogue({
          speaker: '大圣', text: '那小小一张桌子，哪儿够俺老孙待的？拿好，往前走。',
          options: [{ text: '等下，大圣！', onSelect() {
            inventory.add('monkey-hair', '三根毫毛');
            inventory.add('golden-hoop', '金箍');
            fadeText('嘿嘿，俺老孙去也');
            later(() => fadeText('手里的金箍还热着。'), 2000);
            departureTime = 0;
          } }],
        });
      } }],
    });
  }

  function finishCanteenGift() {
    if (canteenStage !== 'offer') return;
    closeDialogue();
    inventory.add('rifle', '突击步枪');
    rifle.visible = false;
    canteenStage = 'returning';
    sequenceTime = 0;
    path = [];
    repath = 0;
    fadeText('我认得这道线……');
    later(() => fadeText('小时候，课本边上画满了他。'), 2000);
  }

  function updateCanteen(dt) {
    const p = player.body.pos;
    if (canteenStage === 'idle') {
      if (p.x > CANTEEN.x1 && p.x < CANTEEN.x2 && p.z > CANTEEN.z1 && p.z < CANTEEN.z2 && p.y < 2.5) {
        canteenStage = 'entering';
        sequenceTime = 0;
        fadeText('这人……我在哪儿见过？');
      }
      return;
    }
    sequenceTime += dt;
    if (canteenStage === 'entering' || canteenStage === 'running') {
      const dx = canteenLady.position.x - p.x;
      const dz = canteenLady.position.z - p.z;
      const angle = Math.atan2(-dx, -dz) - player.yaw;
      const follow = 1 - Math.exp(-dt * 3.4);
      player.yaw += Math.atan2(Math.sin(angle), Math.cos(angle)) * follow;
      player.pitch += (Math.atan2(1.44 - player.eye.y, Math.hypot(dx, dz)) - player.pitch) * follow;
    }
    if (canteenStage === 'entering') {
      if (sequenceTime > 1.6) {
        canteenStage = 'running';
        fadeText('同学，等会儿。');
      }
      return;
    }
    if (canteenStage === 'running') {
      const moved = walkTo(p, RUN_SPEED, dt, 1.3);
      setTeacherWalking(canteenLady, moved > 0.01, RUN_SPEED, dt);
      if (terroristNav.distance(p) < 1.6) {
        canteenStage = 'offer';
        terroristNav.face(p);
        setTeacherWalking(canteenLady, false, RUN_SPEED, dt);
        showDialogue({
          speaker: '食堂怪客', text: '同学，你落了样东西。',
          options: [{ text: '可我没来过这儿啊。', onSelect() {
            showDialogue({
              speaker: '食堂怪客', text: '画了我那么多遍，这就忘了？拿好，我炒菜去了。',
              options: [{ text: '……', onSelect: finishCanteenGift }],
            });
            later(finishCanteenGift, 3500);
          } }],
        });
      }
      return;
    }
    if (canteenStage === 'offer') {
      terroristNav.face(p);
      return;
    }
    if (canteenStage === 'returning') {
      const moved = walkTo(TERRORIST_HOME, RUN_SPEED, dt, 0.4);
      setTeacherWalking(canteenLady, moved > 0.01, RUN_SPEED, dt);
      if (terroristNav.distance(TERRORIST_HOME) < 0.5) {
        canteenStage = 'done';
        setTeacherWalking(canteenLady, false, RUN_SPEED, dt);
      }
    }
  }

  // 让模型（脸朝 -Z）正对目标：与 npc-navigation 的 face() 同一套 yaw。
  function facePlayer(actor, target) {
    actor.rotation.y = Math.atan2(actor.position.x - target.x, actor.position.z - target.z);
  }

  function updateMonkey(dt) {
    const p = player.body.pos;
    if (monkeyStage === 'done') {
      if (departureTime !== null) {
        departureTime += dt;
        monkey.update(elapsed, 'leave', departureTime / 0.65);
        if (departureTime >= 0.65) {
          monkey.group.visible = false;
          departureTime = null;
        }
      } else if (monkey.group.visible) {
        facePlayer(monkey.group, p);
        monkey.update(elapsed);
      }
      return;
    }
    if (monkeyStage === 'idle') {
      facePlayer(monkey.group, p);
      monkey.update(elapsed);
    }
    if (monkeyStage === 'idle' && p.x >= 42 && p.x < 51 && p.z > 6 && p.z < 21) {
      monkeyStage = 'approach';
      monkeyTime = 0;
      fadeText('大圣……？');
    }
    if (monkeyStage !== 'approach' && monkeyStage !== 'dialogue') return;
    const previousTime = monkeyTime;
    monkeyTime += dt;
    const dx = MONKEY_HOME.x - p.x, dz = MONKEY_HOME.z - p.z;
    const distance = Math.hypot(dx, dz);
    if (monkeyStage === 'approach' && distance > 10) {
      p.x += dx / distance * Math.min(dt * 2.4, distance - 10);
      p.z += dz / distance * Math.min(dt * 2.4, distance - 10);
    }
    facePlayer(monkey.group, p);
    const targetYaw = Math.atan2(-dx, -dz);
    const delta = Math.atan2(Math.sin(targetYaw - player.yaw), Math.cos(targetYaw - player.yaw));
    player.yaw += delta * Math.min(1, dt * 3);
    player.pitch += (Math.atan2(MONKEY_HOME.y + 0.78 - player.eye.y, Math.hypot(dx, dz)) - player.pitch) * Math.min(1, dt * 3);
    if (monkeyStage === 'approach') {
      if (monkeyTime > 1) {
        fadeText('谁给你记的分？');
        monkeyStage = 'dialogue';
        monkeyTime = 0;
      }
      monkey.update(elapsed, monkeyStage === 'dialogue' ? 'strike' : 'reveal', monkeyTime);
      return;
    }
    monkey.update(elapsed, 'strike', monkeyTime);
    if (previousTime < WUKONG_IMPACT_TIME && monkeyTime >= WUKONG_IMPACT_TIME) onBreakDread();
    // Let the paper split and settle before the first line of dialogue.
    if (monkeyTime > 0.92) beginMonkeyDialogue();
  }

  return {
    interactables,
    get cinematic() { return ['entering', 'running', 'approach', 'dialogue'].includes(canteenStage) || ['approach', 'dialogue'].includes(monkeyStage); },
    update(dt) {
      elapsed += dt;
      if (frozenId) {
        const target = targets?.find(item => item.id === frozenId) ?? interactables.find(item => item.id === frozenId);
        if (target) hoop.position.copy(target.mesh.position).y += 1;
      }
      updateCanteen(dt);
      updateMonkey(dt);
    },
    hoopHint(target) {
      if (inventory.selectedItem()?.id !== 'golden-hoop' || !['person', 'friend', 'opening-classmate'].includes(target?.type)) return '';
      return frozenId === target.id ? '按 F 回收金箍' : frozenId ? '一次只能禁锢一个目标' : '按 F 禁锢';
    },
    useHoop(target) {
      if (inventory.selectedItem()?.id !== 'golden-hoop' || !['person', 'friend', 'opening-classmate'].includes(target?.type)) return false;
      if (frozenId === target.id) {
        frozenId = null;
        hoop.visible = false;
        fadeText('金箍已回收');
      } else if (!frozenId) {
        frozenId = target.id;
        hoop.position.copy(target.mesh.position).y += 1;
        hoop.visible = true;
        fadeText('金箍束缚了这个目标');
      } else fadeText('先对被困目标按 F 回收金箍');
      return true;
    },
    isFrozen(id) { return frozenId === id; },
    serialize: () => ({ canteenStage, monkeyStage, frozenId, rifleGiven: !rifle.visible }),
    restore(saved) {
      canteenStage = saved?.canteenStage ?? 'idle';
      if (canteenStage !== 'done') canteenStage = 'idle';
      monkeyStage = saved?.monkeyStage === 'done' ? 'done' : 'idle';
      monkeyTime = 0;
      departureTime = null;
      monkey.group.visible = monkeyStage !== 'done';
      monkey.update(elapsed);
      frozenId = saved?.frozenId ?? null;
      hoop.visible = !!frozenId;
      rifle.visible = !saved?.rifleGiven;
      if (monkeyStage === 'done') onBreakDread();
    },
  };
}
