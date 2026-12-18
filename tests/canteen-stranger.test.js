import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { INK, INK_COLORS } from '../src/presentation/render.js';
import { buildCanteenLady, getTeacherRig, setTeacherWalking, setTeacherLookAt, setTeacherPointing } from '../src/actors/npc.js';

test('canteen stranger is entirely articulated box instances, in the correct palette', () => {
  const stranger=buildCanteenLady(new THREE.Scene(),{appearance:'stranger'});
  const rig=getTeacherRig(stranger), objects=[];
  stranger.traverseVisible(n=>{ if(n.isMesh) objects.push(n); });
  const joints=[rig.hips,rig.torso,rig.head,...rig.arms,...rig.forearms,...rig.thighs,...rig.shins];
  assert.equal(objects.length,joints.length);
  assert.deepEqual(new Set(objects.map(o=>o.parent)),new Set(joints));
  assert.equal(new Set(objects.map(o=>o.geometry)).size,1);
  assert.equal(new Set(objects.map(o=>o.material)).size,1);
  const palette=new Set(), names=new Set();
  for(const mesh of objects){
    assert.ok(mesh.isInstancedMesh);
    assert.equal(mesh.geometry.type,'BoxGeometry');
    assert.equal(mesh.count,mesh.userData.brickNames.length);
    for(let i=0;i<mesh.count;i++) {
      const color=new THREE.Color();
      mesh.getColorAt(i,color);
      assert.ok(INK_COLORS[color.r]);
      assert.equal(color.g,1);
      palette.add(color.r);
      names.add(mesh.userData.brickNames[i]);
    }
  }
  assert.deepEqual(palette,new Set([INK.OLIVE,INK.SAND,INK.SLATE,INK.BLACK]));
  for (const landmark of ['helmet-crown-high','visor-glass','ear-housing','chin-block','cross-strap','pouch-body','pack','claw-prong','cargo-pocket','knee-face','boot-toe']) assert.ok(names.has(landmark),landmark);
  const bounds=new THREE.Box3().setFromObject(stranger);
  assert.ok(Math.abs(bounds.min.y)<.025 && bounds.max.y>1.72 && bounds.max.y<1.97);
  assert.ok(bounds.max.x-bounds.min.x<.93);
});

test('stranger keeps original look / walk controls, props never reappear, default staff remains unchanged',()=>{
  const scene=new THREE.Scene();
  const location=new THREE.Vector3(-48.16,0,7.24);
  const stranger=buildCanteenLady(scene,{appearance:'stranger',position:location,rotationY:Math.PI});
  const rig=getTeacherRig(stranger);
  assert.deepEqual(stranger.position,location);
  for(let i=0;i<20;i++) {
    setTeacherWalking(stranger,true,1.5,.016);
    setTeacherLookAt(stranger,new THREE.Vector3(-40,1.65,8),.016);
  }
  assert.notEqual(rig.thighs[0].rotation.x,0);
  assert.notEqual(rig.head.rotation.y,0);
  setTeacherPointing(stranger,true);
  setTeacherPointing(stranger,false);
  for(const prop of [rig.book,rig.chalk,rig.finger]) assert.equal(prop.parent,null);
  const staff=buildCanteenLady(scene);
  assert.equal(staff.getObjectByName('stranger-bricks-head'),undefined);
  assert.ok(getTeacherRig(staff).head.children.some(n=>n.isMesh&&!n.isInstancedMesh));
});
