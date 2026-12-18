import test from 'node:test';
import assert from 'node:assert/strict';
import { createHeadlessGame } from '../src/app/headless.js';
import { createInventory } from '../src/core/inventory.js';
import * as THREE from '../vendor/three/three.module.js';

const options = { search:'?test&x=-44.3&y=0&z=7.05', seed:42 };
function acceptGift(g) {
  assert.equal(g.step(2).dialogue?.speaker,'食堂怪客');
  g.choose(0);
  assert.match(g.getState().dialogue.text,/玩具枪送你/);
  g.choose(0);
  return g.step(.05);
}
test('canteen hand-off equips the same capped toy; school clicks only show toy feedback', () => {
  const g = createHeadlessGame(options);
  const canvas = g.document.getElementById('c');
  const pointer = (type,button) => {
    let prevented = false;
    canvas.dispatchEvent({type,button,preventDefault(){prevented=true;}});
    return prevented;
  };
  g.give('cola','可乐');
  const npcToy = g.scene.getObjectByName('canteen-stranger-gift-prop');
  assert.equal(npcToy.visible,true);
  assert.equal(g.scene.getObjectByName('campus-gift-toy-held'),undefined);
  const state = acceptGift(g), {slots,selected} = state.inventory;
  assert.deepEqual(slots[selected],{id:'rifle',name:'玩具枪'});
  assert.equal(slots[0].id,'cola');
  assert.equal(g.document.getElementById('pickup-say').textContent,'友人送你的一份礼物。');
  assert.equal(npcToy.visible,false);
  const held=g.scene.getObjectByName('campus-gift-toy-held');
  assert.ok(held.visible && held.isInstancedMesh);
  const originalFov=g.camera.fov, childCount=g.scene.children.length;
  assert.ok(pointer('mousedown',2)); assert.ok(pointer('contextmenu',2));
  g.step(.4);
  assert.ok(g.camera.fov < originalFov-13);
  const v=held.position.clone().sub(g.camera.position).applyQuaternion(g.camera.quaternion.clone().invert());
  assert.ok(Math.abs(v.x)<.003, 'ADS centers the toy in camera space');
  for(let i=0;i<4;i++) pointer('mousedown',0);
  assert.equal(g.document.getElementById('suspicion-notice').textContent,'这是一把玩具枪。');
  assert.equal(g.getState().exam,null);
  assert.equal(g.scene.children.length,childCount);
  assert.deepEqual(g.getState().inventory,state.inventory);
  g.mouseUp(2); g.step(.55);
  assert.equal(g.camera.fov,originalFov);
  pointer('mousedown',2); g.step(.4); g.press('Digit1'); g.step(.05);
  assert.equal(g.camera.fov,originalFov); assert.equal(held.visible,false);
  assert.equal(pointer('contextmenu',2),false);
  g.press('Digit2'); g.step(.05);
  assert.equal(held.visible,true); assert.equal(g.camera.fov,originalFov);
  g.press('KeyM'); g.step(.05); assert.equal(held.visible,false);
  g.press('KeyM'); g.step(.05); assert.equal(held.visible,true);
});

test('full bag does not swallow the prop or overwrite a slot; the gift can be collected after freeing space',()=>{
  const g=createHeadlessGame(options);
  g.give('tongs','老虎钳');
  for(let i=1;i<12;i++) g.give('other-'+i,'作业'+i);
  assert.equal(acceptGift(g).encounters.canteenStage,'await-space');
  assert.equal(g.scene.getObjectByName('canteen-stranger-gift-prop').visible,true);
  assert.equal(g.getState().inventory.slots.filter(Boolean).length,12);
  g.press('KeyG');
  const s=g.step(.1);
  assert.equal(s.inventory.slots[s.inventory.selected].id,'rifle');
  assert.equal(s.encounters.rifleGiven,true);
});

test('legacy school checkpoints keep rifle identity and selection with the gift label',()=>{
  const inv=createInventory({ scene:new THREE.Scene(), document:{getElementById:()=>null}, level:{pickups:[]} });
  inv.restore({selected:1,slots:[null,{id:'rifle',name:'突击步枪'}]});
  assert.deepEqual(inv.selectedItem(),{id:'rifle',name:'玩具枪'});
});
