import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { aimExamAt, examCameraPose, examCombatFov, examLookSensitivity, projectExamTarget, stampExamShot, updateExamLook } from '../src/sequences/exam-look.js';
import { createExamShotFX } from '../src/presentation/exam-shot-fx.js';

function player() {
  const s={x:2.3,y:.11,z:11.6,phase:'fight'};
  updateExamLook(s,1/60,{});
  return s;
}
test('locked mouse turns view; projected aim matches the rendered screen on wide and tall viewports',()=>{
  const s=player(), initial={...s};
  updateExamLook(s,1/60,{mouseDX:180,mouseDY:-90});
  assert.ok(s.yaw<initial.yaw && s.pitch>initial.pitch);
  const target={x:6.23,y:3.1,z:2.1};
  for(const aspect of [.6,1,16/9,2.8]){
    const pose=examCameraPose(s), cam=new THREE.PerspectiveCamera(examCombatFov(s),aspect,.025,100);
    cam.position.set(s.x,1.58+s.y,s.z);
    cam.rotation.set(pose.pitch,pose.yaw,0,'YXZ');
    cam.updateMatrixWorld();
    const q=new THREE.Vector3(target.x,target.y,target.z).project(cam);
    const hit=projectExamTarget(s,aspect,target,.43,.8);
    assert.ok(Math.abs(hit.aimX-q.x*aspect)<1e-10 && Math.abs(hit.aimY-q.y)<1e-10);
  }
});
test('aiming eases in, slows look and narrows the rendered field without moving the centre',()=>{
  const s=player(), before=examCombatFov(s);
  for(let i=0;i<40;i++)updateExamLook(s,1/60,{aim:true});
  assert.ok(s.ads>.98 && examCombatFov(s)<before-16);
  assert.ok(examLookSensitivity(s.ads)<examLookSensitivity(0)*.56);
  const t={x:4,y:2.7,z:.15}; Object.assign(s,aimExamAt(s,t));
  const h=projectExamTarget(s,16/9,t,.5,1);
  assert.ok(Math.hypot(h.aimX,h.aimY)<1e-10);
  assert.equal(projectExamTarget(s,1,{x:0,y:2,z:22},1,1),null);
  for(let i=0;i<40;i++)updateExamLook(s,1/60,{});
  assert.ok(s.ads<.01);
});
test('shot stamps the current visible ray before cosmetic recoil; pen and ink launcher animate and clean up',()=>{
  for(const rifle of [false,true]){
    const s=player(), t={x:0,y:1,z:2};
    Object.assign(s,aimExamAt(s,t)); const base=s.pitch;
    stampExamShot(s,projectExamTarget(s,1,t,.5,1),rifle);
    assert.equal(s.shotFX.id,1);
    assert.ok(Math.hypot(s.shotFX.x-t.x,s.shotFX.y-t.y,s.shotFX.z-t.z)<1e-10);
    assert.equal(s.pitch,base);
    assert.ok(examCameraPose(s).pitch>base);
    const view=new THREE.PerspectiveCamera(70,16/9,.025,100), scene=new THREE.Scene(); scene.add(view);
    view.position.set(s.x,1.58+s.y,s.z);
    const fx=createExamShotFX(scene,view,rifle);
    fx.draw(s,0);
    assert.ok(view.getObjectByName('exam-ink-viewmodel').visible);
    assert.ok(scene.getObjectByName('exam-shot-particles').children.some(n=>n.visible));
    for(let i=1;i<100;i++)fx.draw(s,i/60);
    assert.ok(scene.getObjectByName('exam-shot-particles').children.every(n=>!n.visible));
    fx.draw({...s,phase:'failed'},1.7);
    assert.equal(view.getObjectByName('exam-ink-viewmodel').visible,false);
    fx.dispose();
    assert.equal(view.children.length,0);
    assert.equal(scene.children.length,1);
  }
});


test('dodge has directional lean and air-cut geometry while preserving centre aim and reduced motion',()=>{
  const s=player();
  const base=examCameraPose(s), fov=examCombatFov(s);
  Object.assign(s,{dodgeTime:.13,dodgeX:1,dodgeZ:0});
  const pose=examCameraPose(s);
  assert.ok(pose.roll<-.03 && examCombatFov(s)>fov+3);
  const target={x:6,y:2.4,z:3};
  const cam=new THREE.PerspectiveCamera(examCombatFov(s),1.4,.025,100);
  cam.position.set(s.x,1.58+s.y,s.z);
  cam.rotation.set(pose.pitch,pose.yaw,pose.roll,'YXZ');
  cam.updateMatrixWorld();
  const screen=new THREE.Vector3(target.x,target.y,target.z).project(cam);
  const proj=projectExamTarget(s,1.4,target,1,1);
  assert.ok(Math.abs(screen.x*1.4-proj.aimX)<1e-10 && Math.abs(screen.y-proj.aimY)<1e-10);
  const scene=new THREE.Scene(); scene.add(cam);
  const fx=createExamShotFX(scene,cam,true);
  fx.draw(s,1); fx.draw(s,1.12);
  const slash=cam.getObjectByName('exam-air-slashed');
  assert.ok(slash.visible && slash.children.some(n=>n.scale.y>0));
  const old=globalThis.matchMedia;
  try {
    globalThis.matchMedia=()=>({matches:true});
    assert.equal(examCameraPose(s).roll,0);
    assert.equal(examCombatFov(s),fov);
  } finally {
    if(old) globalThis.matchMedia=old; else delete globalThis.matchMedia;
  }
  s.dodgeTime=0;
  assert.deepEqual(examCameraPose(s),base);
  fx.dispose();
});
