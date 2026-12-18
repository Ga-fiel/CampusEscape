import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three/three.module.js';
import { createExamStage } from '../src/presentation/exam-stage.js';
import { EXAM_RESCUE_BEATS as B, EXAM_DHARMA_SCALE, EXAM_RESCUE_DURATION, counterWindows, examCinematicBoss, strikes } from '../src/sequences/exam-cinematic-timeline.js';

function capture(aspect, playerX = -1, playerZ = 9.75, bossX = 0, bossZ = 4.7) {
  let scene, camera, overlay, overlayCamera;
  const webgl = { autoClear: true, clearDepth() {}, render(current, observer) { overlay=current;overlayCamera=observer; } };
  const stage = createExamStage({ camera:new THREE.PerspectiveCamera(74,aspect,.08,420),
    scene:new THREE.Scene(), renderer:webgl,
    render(t, fx, c, s) { camera=c;scene=s; },
  },null,false);
  const state={x:playerX,z:playerZ,y:0,phase:'finisher',chapter:2,bossScale:5.1,bossX,bossZ,
    boss:24,maxBoss:240,enemies:[],hp:100,rescueReason:'finisher',hit:0};
  return {
    sample(phase,clock) {
      overlay=null;overlayCamera=null;stage.draw({...state,phase,clock},clock);
      camera.updateMatrixWorld(true);scene.updateMatrixWorld(true);
      assert.equal(webgl.autoClear,true,'overlay should not leak renderer state');
      return {camera,scene,overlay,overlayCamera};
    },
    dispose:stage.dispose,
  };
}

function actualBossTop(boss) {
  let max=-Infinity; const v=new THREE.Vector3();
  boss.traverseVisible(o=>{
    const p=o.isMesh&&o.geometry?.getAttribute('position');
    if(!p)return;
    for(let i=0;i<p.count;i++) max=Math.max(max,v.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld).y);
  });
  return max;
}
function targetVisible(camera,boss,node) {
  const origin=camera.getWorldPosition(new THREE.Vector3());
  const p=node.getWorldPosition(new THREE.Vector3());
  const v=p.clone().project(camera);
  if(Math.abs(v.x)>1 || Math.abs(v.y)>1 || Math.abs(v.z)>1)return false;
  const ray=new THREE.Raycaster(origin,p.clone().sub(origin).normalize(),0,origin.distanceTo(p)-.02);
  const opaque=[]; boss.traverseVisible(o=>{if(o.isMesh)opaque.push(o);});
  return ray.intersectObjects(opaque,false).length===0;
}

test('cinematic beats preserve exactly six ordered hits and directional counter windows',()=>{
  assert.deepEqual(strikes.map(s=>s.direction), ['front','back','left','top','right','front']);
  assert.deepEqual(strikes.map(s=>s.hit), [...B.combo]);
  assert.ok(B.finalLineStart<B.palmImpact && B.finalLineEnd>B.palmImpact);
  assert.deepEqual(strikes.filter(e=>e.counter).map(e=>e.counterAt),counterWindows.map(e=>e.slash));
  for(const {slash,side,power,direction} of counterWindows){
    const state=examCinematicBoss({phase:'rescue',clock:slash,rescueReason:'finisher'});
    assert.ok(Math.abs(state.counter-power)<.02);
    assert.equal(state.counterSide,side);
    assert.equal(state.counterDirection,direction);
  }
  assert.equal(B.palmImpact-B.dharmaStart,10);
  assert.equal(EXAM_DHARMA_SCALE,10);
  assert.ok(EXAM_RESCUE_DURATION>=B.palmImpact+2);
});

test('boss lift and first strike are framed; standing hero remains visible across all hit beats',()=>{
  for(const args of [[16/9], [.62,-22,18,-27,18]]){
    const report=capture(...args);
    try {
      const originalY=report.sample('finisher',0).camera.position.y;
      const lifted=report.sample('finisher',1.84);
      assert.ok(lifted.camera.position.y>originalY+4);
      const beats=[1.60,2.22,B.releaseHit,...B.combo];
      for(const t of beats){
        const {camera,scene}=report.sample('rescue',t);
        const wukong=scene.getObjectByName('exam-standing-wukong');
        const boss=scene.getObjectByName('exam-nightmare');
        const cloud=wukong.getObjectByName('wukong-cloud');
        assert.ok(!cloud||!cloud.visible,'the old cloud must remain hidden');
        assert.ok(wukong.visible && targetVisible(camera,boss,wukong.getObjectByName('wukong-head')),'unobstructed hero head at '+t);
      }
    }finally {report.dispose();}
  }
});

test('all six counter cuts have a turn or step and a readable Wukong teleport',()=>{
  for(const aspect of [16/9,.62]){
  const report=capture(aspect);
  try {
    report.sample('finisher',0);
    for(const [index,{slash,direction}] of counterWindows.entries()){
      let boss=report.sample('rescue',strikes[index].hit-.02).scene.getObjectByName('exam-nightmare');
      const beforeFeet=boss.position.clone(), beforeTurn=boss.rotation.y;
      const before=report.sample('rescue',slash-.20).scene.getObjectByName('exam-standing-wukong');
      const oldPosition=before.position.clone();
      assert.ok(before.visible,'readable wind-up before teleport');
      const blink=report.sample('rescue',slash-.09).scene.getObjectByName('exam-standing-wukong');
      assert.equal(blink.visible,false,'empty destination before the nightmare can connect');
      const safe=report.sample('rescue',slash+.02);
      const after=safe.scene.getObjectByName('exam-standing-wukong');
      assert.ok(after.visible && oldPosition.distanceTo(after.position)>2.8);
      const framed=o=>{
        const v=o.getWorldPosition(new THREE.Vector3()).project(safe.camera);
        return Math.abs(v.x)<1&&Math.abs(v.y)<1&&Math.abs(v.z)<1;
      };
      assert.ok(targetVisible(safe.camera,safe.scene.getObjectByName('exam-nightmare'),after.getObjectByName('wukong-head')),'evading Wukong is unobstructed and in frame after '+direction);
      assert.ok(framed(safe.scene.getObjectByName('wolf-dragon-skull')),'the counter is in frame after '+direction);
      boss=report.sample('rescue',slash).scene.getObjectByName('exam-nightmare');
      assert.ok(boss.position.distanceTo(beforeFeet)>.23,'actual step in '+direction);
      if(direction==='back')assert.ok(Math.cos(boss.rotation.y-beforeTurn)<-.62,'turns toward the actual diagonal rear staging mark');
    }
  }finally{report.dispose();}
  }
});

test('follow-through holds hip travel and a non-neutral pose between every counter',()=>{
  const report=capture(16/9);
  try {
    report.sample('finisher',0);
    const s={phase:'rescue',rescueReason:'finisher'};
    for(let i=0;i<counterWindows.length-1;i++){
      const a=counterWindows[i], b=counterWindows[i+1];
      const t=(a.stop+b.ready)/2;
      const pose=examCinematicBoss({...s,clock:t});
      assert.equal(pose.carryDirection,a.direction);
      assert.ok(pose.carry>.28,'prior striking pose carried into exchange '+i);
      assert.ok(Math.hypot(pose.rootLong,pose.rootLat)>.055,'not returned to initial floor mark '+i);
      const boss=report.sample('rescue',t).scene.getObjectByName('exam-nightmare');
      const p0=boss.position.clone(), a0=boss.rotation.y;
      const next=report.sample('rescue',t+.016).scene.getObjectByName('exam-nightmare');
      assert.ok(p0.distanceTo(next.position)<.25,'no footwork teleport '+i);
      assert.ok(Math.abs(Math.atan2(Math.sin(next.rotation.y-a0),Math.cos(next.rotation.y-a0)))<.30,'no heading snap '+i);
    }
  }finally{report.dispose();}
});
test('a finish by the folded sheet edges lands the spectator back inside the arena view',()=>{
  for(const args of [[16/9,31,15,26,15],[.62,-31,18,-27,18],[16/9,0,28.7,0,24.5],[.62,0,-2.8,0,.7]]){
    const report=capture(...args);
    try{
      report.sample('finisher',0);
      const mid=B.dharmaStart+5;
      for(const t of [4.03,mid,B.palmImpact-.4]){
        const {camera,scene}=report.sample('rescue',t);
        const {x,y,z}=camera.position;
        assert.ok(x>-31.8&&x<31.8&&z>-11.1&&z<31.9&&y>.4,'camera still on the viewable paper');
        const head=scene.getObjectByName('wolf-dragon-skull');
        const skull=head.getWorldPosition(new THREE.Vector3()).project(camera);
        assert.ok(Math.abs(skull.x)<1&&Math.abs(skull.y)<1,'the nightmare remains in frame by edge '+t);
      }
    }finally{report.dispose();}
  }
});

test('the 10x golden apparition keeps the fallen player eye fixed and only tilts their head',()=>{
  for(const aspect of [16/9,.62]){
    const report=capture(aspect);
    try{
      report.sample('finisher',0);
      const before=report.sample('rescue',B.dharmaStart).camera;
      const from=before.position.clone(), lens=before.fov;
      const direction=before.getWorldDirection(new THREE.Vector3());
      let cloudCenter=null,lastRise=null;
      for(const t of [B.dharmaStart+.44,B.finalLineStart+.24,B.finalLineStart+3.7,B.finalLineStart+6.8,B.palmImpact]){
        const {camera,scene,overlay,overlayCamera}=report.sample('rescue',t);
        assert.ok(from.distanceTo(camera.position)<1e-9,'no translation from the fight viewing spot');
        assert.equal(camera.fov,lens,'no focal length change');
        const view=camera.getWorldDirection(new THREE.Vector3());
        assert.ok(direction.x*view.x+direction.z*view.z>0,'keep facing the same azimuth');
        assert.ok(Math.abs(direction.x*view.z-direction.z*view.x)<1e-9,'head motion is pitch only');
        if(t<B.palmImpact-3)assert.ok(view.y>direction.y+.10,'camera tilts up as the golden form arrives');
        assert.equal(camera.far,420,'keep ink-pass depth and outlines unchanged');
        assert.ok(overlayCamera.far>=12000,'only the spectral pass extends to horizon scale');
        const face=overlay.getObjectByName('exam-dharma-wukong-face');
        const form=overlay.getObjectByName('exam-golden-dharma-form');
        const stage=overlay.getObjectByName('exam-dharma-void-axis');
        const figure=overlay.getObjectByName('exam-dharma-figure');
        const offPaper=stage.getWorldPosition(new THREE.Vector3());
        assert.ok(Math.abs(offPaper.x)<1e-8 && offPaper.z<-47.48,'ghost aligned with the opening forward axis beyond the paper');
        if(cloudCenter)assert.ok(cloudCenter.distanceTo(offPaper)<1e-8,'cloud sea fixed in the void');
        cloudCenter=offPaper;
        const riseY=figure.getWorldPosition(new THREE.Vector3()).y;
        if(lastRise!==null)assert.ok(riseY>=lastRise-1e-8,'the apparition rises through unmoving clouds');
        lastRise=riseY;
        const palm=overlay.getObjectByName('exam-dharma-open-palm');
        overlay.updateMatrixWorld(true);
        const want=5.1*1.57*2.18*EXAM_DHARMA_SCALE;
        for(const item of [form,palm])assert.ok(Math.abs(item.getWorldScale(new THREE.Vector3()).x-want)<.05);
        const pad=overlay.getObjectByName('exam-dharma-palm-contact').getWorldPosition(new THREE.Vector3()).project(overlayCamera);
        assert.ok(Math.abs(pad.x)<.85 && Math.abs(pad.y)<.85 && pad.z<1,'the descending palm remains visible in the fixed shot '+t);
        const faceWorld=face.getWorldPosition(new THREE.Vector3());
        const a=faceWorld.clone().project(overlayCamera);
        if(t>=B.finalLineStart&&t<B.finalLineStart+4.6){
          assert.ok(pad.x<a.x-.14,'the hand leaves room for the face until the last line');
          const direction=faceWorld.clone().sub(overlayCamera.position);
          const sight=new THREE.Raycaster(overlayCamera.position,direction.clone().normalize(),0,direction.length()-.001);
          assert.equal(sight.intersectObject(palm,true).length,0,'real palm geometry clears the face');
        }
        assert.ok(Math.abs(a.x)<1 && Math.abs(a.y)<1 && a.z<1,'recognisable crowned face remains within the celestial frame '+t);
        const boss=scene.getObjectByName('exam-nightmare');
        const zhang= boss.getWorldPosition(new THREE.Vector3()).addScaledVector(new THREE.Vector3(0,1,0),2.2).project(camera);
        assert.ok(Math.abs(zhang.x)<1 && Math.abs(zhang.y)<1,'kneeling Zhang San remains legible '+t);
      }
    }finally{report.dispose();}
  }
});

test('the same scaled palm falls through ten seconds to real visible contact then ashes',()=>{
  const report=capture(16/9);
  function snapshot(t){
    const {scene,overlay}=report.sample('rescue',t);
    const boss=scene.getObjectByName('exam-nightmare');
    const contact=overlay?.getObjectByName('exam-dharma-palm-contact');
    assert.ok(contact,'named physical contact point');
    const y=contact.getWorldPosition(new THREE.Vector3()).y;
    return {y,boss};
  }
  try {
    report.sample('finisher',0);
    const first=snapshot(B.dharmaStart+.15).y;
    const rising=snapshot(B.dharmaStart+2.9).y;
    const middle=snapshot(B.palmImpact-4.4).y;
    const before=snapshot(B.palmImpact-.35);
    assert.ok(first>90 && first>rising && rising>middle && middle>before.y);
    assert.ok(before.y>actualBossTop(before.boss)+.30,'no premature touch');
    const landing=snapshot(B.palmImpact);
    assert.ok(Math.abs(landing.y-actualBossTop(landing.boss))<.27);
    const after=report.sample('rescue',B.palmImpact+.64);
    assert.ok(after.overlay.getObjectByName('exam-zhang-san-ash').visible);
    assert.equal(after.scene.getObjectByName('exam-nightmare').visible,false);
    const ground=snapshot(B.palmImpact+.95);
    assert.ok(ground.y>-.17 && ground.y<.23);
  }finally{report.dispose();}
});
