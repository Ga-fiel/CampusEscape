import { EXAM_ARENA } from '../sequences/exam-arena.js';
import * as THREE from '../../vendor/three/three.module.js';
import { createStandingWukong, createExamSpectralFX, lerp, clamp } from './exam-cinematic-art.js';
import { EXAM_RESCUE_BEATS as B, EXAM_RESCUE_DURATION, EXAM_DHARMA_SCALE, strikes, examCinematicBoss } from '../sequences/exam-cinematic-timeline.js';
import { fetchDharmaGLB } from './exam-dharma-glb.js';

const ease = (a, b, t) => THREE.MathUtils.smoothstep(t, a, b);
const TAU = Math.PI * 2;
const line = (ctx, x1, y1, x2, y2, ink, width) => {
  ctx.strokeStyle = ink;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
};

// Keep north fixed on the paper: the pointer beside the player shows where
// the first-person camera is looking, and the red shapes match world-space danger.
export function drawExamField(ctx, state) {
  if (!ctx || state.phase !== 'fight') return;
  const { x, z, hazard: h, enemies = [] } = state;
  ctx.clearRect(0, 0, 256, 216);
  ctx.save();
  const A = EXAM_ARENA;
  const mapScale = Math.min(238/(A.maxX-A.minX+1), 189/(A.foldEndZ+.25));
  ctx.translate(128, (216 - mapScale*A.foldEndZ)*.5);
  ctx.scale(mapScale, mapScale);
  const blue = '#1e439a', red = '#ae1729';
  for (let n = 0; n <= Math.floor(A.foldEndZ); n++) line(ctx, A.minX-.5, n, A.maxX+.5, n, '#849ec14f', 0.055);
  ctx.strokeStyle = '#65718b';
  ctx.lineWidth = 0.057;
  ctx.strokeRect(A.minX, A.minZ, A.maxX-A.minX, A.maxZ-A.minZ);
  const spot = (px, pz, radius, fill, color, edge = 0.1) => {
    ctx.beginPath();
    ctx.arc(px, pz, radius, 0, TAU);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = edge;
    ctx.stroke();
  };
  if (h) {
    const tint = '#e83c4c45';
    ctx.fillStyle = tint;
    if (h.kind === 'sweep') {
      ctx.fillRect(h.side > 0 ? 0 : -A.sweepHalfWidth, A.minZ, A.sweepHalfWidth, A.maxZ-A.minZ);
      line(ctx, 0, A.minZ, 0, A.maxZ, red, 0.1);
    } else if (h.kind === 'fold') {
      const l = h.gapX - h.gapWidth/2, r = h.gapX + h.gapWidth/2;
      ctx.fillStyle = '#50895d2b';
      ctx.fillRect(l, A.foldStartZ, h.gapWidth, A.foldEndZ-A.foldStartZ);
      line(ctx, A.minX-.45, h.z, l, h.z, red, .27);
      line(ctx, r, h.z, A.maxX+.45, h.z, red, .27);
      line(ctx, l, h.z, r, h.z, '#23804d', .09);
    } else if (h.kind === 'orb') {
      spot(h.x, h.z, .48, '#ffae3c', red);
    } else {
      const radius = h.radius ?? 1.9;
      if (h.kind === 'stomp' && h.phase === 'telegraph' && h.outerRadius) spot(h.x,h.z,h.outerRadius,'#ffffff00','#a841225c',.11);
      spot(h.x, h.z, radius, tint, red);
      if (h.kind === 'ring') spot(h.x,h.z, radius*(1-h.progress), '#ffffff00', red, .065);
      if (h.kind === 'stomp' && h.waveRadius) spot(h.x,h.z,h.waveRadius,'#ffffff00','#a84122',.17);
    }
  }
  const bx = state.bossX ?? state.bx ?? 0, bz = state.bossZ ?? 0;
  ctx.fillStyle = '#86172d';
  ctx.fillRect(bx-.29, bz-.29, .58, .58);
  for (const enemy of enemies) {
    const elite = enemy.kind === 'backwall';
    const move = enemy.eliteSkill;
    if (move && move.phase !== 'recover') {
      if (move.kind === 'stamp') spot(move.x,move.z,move.radius,'#d72b4038',red,.13);
      else line(ctx,move.fromX,move.fromZ,move.toX,move.toZ,'#c029444e',move.width*2);
    }
    const r = elite ? .60 : .32;
    spot(enemy.x,enemy.z,r,elite?'#77284a':red,'#fff9e8',.09);
    if (enemy.spawnProgress < 1) spot(enemy.x,enemy.z,r+.34,'#ffffff00','#241729',.13);
  }
  const yaw = state.yaw || 0;
  const ux = -Math.sin(yaw), uz = -Math.cos(yaw);
  line(ctx, x, z, x+ux*1.43, z+uz*1.43, '#17396e', .17);
  line(ctx, x+ux*1.42, z+uz*1.42, x+ux*.95+uz*.25, z+uz*.95-ux*.25, '#17396e', .13);
  line(ctx, x+ux*1.42, z+uz*1.42, x+ux*.95-uz*.25, z+uz*.95+ux*.25, '#17396e', .13);
  spot(x, z, .42, state.perfectDodge > 0 ? '#966014' : blue, '#ffffff', .13);
  spot(x, z, .10, '#fff9ee', '#fff9ee', .03);
  ctx.restore();
}

// Deterministic shards, drawn in screen space so they break the darkness, not a world prop.
const shards = Array.from({ length: 19 }, (_, i) => {
  const a = TAU * i / 19;
  return { a, b: a + TAU/19, speed: .65 + .06*(i*7%11), cut: .13+.08*(i*3%4) };
});
function splitScreen(ctx, w, h, p, quiet) {
  const radius = Math.hypot(w,h) * .73;
  ctx.save();
  ctx.translate(w*.53,h*.45);
  for (const {a,b,speed,cut} of shards) {
    const cx = Math.cos(a), cy = Math.sin(a);
    const progress = p*speed;
    ctx.save();
    ctx.globalAlpha = 1 - ease(.21, .95, progress);
    const dist = quiet ? 0 : radius*progress*.64;
    ctx.translate(cx*dist, cy*dist + (quiet ? 0 : h*.97*progress*progress));
    ctx.rotate(quiet ? 0 : cy*p*.55);
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.lineTo(cx*radius*cut, cy*radius*cut);
    ctx.lineTo(Math.cos(a+.046)*radius*.43, Math.sin(a+.046)*radius*.43);
    ctx.lineTo(cx*radius,cy*radius);
    ctx.lineTo(Math.cos(b)*radius,Math.sin(b)*radius);
    ctx.lineTo(Math.cos(b+.046)*radius*.43,Math.sin(b+.046)*radius*.43);
    ctx.lineTo(Math.cos(b)*radius*cut,Math.sin(b)*radius*cut);
    ctx.closePath();
    ctx.fillStyle = '#100f18';
    ctx.fill();
    ctx.strokeStyle = '#ffdd88';
    ctx.lineWidth = Math.max(1,w/800);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}
function drawVeil(ctx, w, h, t, phase, quiet) {
  ctx.clearRect(0,0,w,h);
  if(phase==='finisher'){
    const shut=ease(.99,1.61,t);
    if(shut<=0)return;
    const r=(1-shut)*Math.hypot(w,h)*.68;
    const shade=ctx.createRadialGradient(w*.50,h*.49,Math.max(0,r*.59),w*.50,h*.49,Math.max(1,r+1));
    shade.addColorStop(0,'rgba(6,3,12,'+ease(1.40,1.64,t)+')');
    shade.addColorStop(1,'#0a0612');
    ctx.fillStyle=shade;
    ctx.fillRect(0,0,w,h);
    return;
  }
  if(t<1.00){
    ctx.fillStyle='#09070e';ctx.fillRect(0,0,w,h);
    if(t>.78) {
      const p=ease(.78,1.00,t);
      line(ctx,w*.94,-.10*h,w*(.94-.56*p),h*(-.10+.71*p),'#b67226',w*.015);
      line(ctx,w*.94,-.10*h,w*(.94-.56*p),h*(-.10+.71*p),'#ffe0a1',w*.006);
    }
    return;
  }
  if(t<1.72)splitScreen(ctx,w,h,(t-1)/.72,quiet);
  const bars=ease(1.50,3.86,t)*(1-ease(EXAM_RESCUE_DURATION-.84,EXAM_RESCUE_DURATION,t))*.045*h;
  if(bars>.1){
    ctx.fillStyle='rgba(21,12,24,.76)';
    ctx.fillRect(0,0,w,bars);
    ctx.fillRect(0,h-bars,w,bars);
  }
  if(t>=B.dharmaStart && t<B.palmImpact+.66){
    // Broad daylight occlusion travels down the sheet as the giant palm approaches.
    // A cheap composited gradient keeps the underlying Ink pass and HUD untouched.
    const occlusion=ease(B.dharmaStart,B.palmImpact-.54,t)*(1-ease(B.palmImpact,B.palmImpact+.66,t));
    const edge=ctx.createLinearGradient(w*.5,0,w*.5,Math.max(1,h));
    edge.addColorStop(0,'rgba(24,10,37,'+(occlusion*.10)+')');
    edge.addColorStop(.55,'rgba(28,16,39,'+(occlusion*.19)+')');
    edge.addColorStop(1,'rgba(25,12,32,'+(occlusion*.49)+')');
    ctx.fillStyle=edge;ctx.fillRect(0,0,w,h);
  }
  if(t>=B.palmImpact){
    const p=ease(B.palmImpact, B.palmImpact+.27,t)*(1-ease(B.palmImpact+.43,B.palmImpact+1.04,t));
    if(p>.005){
      const r=Math.max(2,Math.hypot(w,h)*(.28+.54*ease(B.palmImpact,B.palmImpact+.87,t)));
      const gold=ctx.createRadialGradient(w*.50,h*.55,0,w*.50,h*.55,r);
      gold.addColorStop(0,'rgba(255,235,162,'+p*(quiet?.28:.62)+')');
      gold.addColorStop(1,'rgba(255,180,64,0)');
      ctx.fillStyle=gold;ctx.fillRect(0,0,w,h);
    }
    const wash=ease(EXAM_RESCUE_DURATION-.94,EXAM_RESCUE_DURATION-.01,t);
    if(wash>.005){
      ctx.fillStyle='rgba(255,244,206,'+wash+')';ctx.fillRect(0,0,w,h);
    }
  }
}

const UP=new THREE.Vector3(0,1,0);
const angleFor=(from,to)=>Math.PI+Math.atan2(to.x-from.x,to.z-from.z);
const camPosition=(camera,from,aim)=>{ camera.position.copy(from); camera.lookAt(aim); };
const RELEASE={ direction:'free', side:0, angle:0, start:2.31, hit:B.releaseHit, end:3.10 };

// A transformed AABB overestimates the top of rotated horns by more than a
// metre at giant scale. Sample actual visible vertices for the short landing beat.
function visibleTop(root) {
  root.updateWorldMatrix(true,true);
  let top=-Infinity;
  root.traverseVisible(o=>{
    const p=o.isMesh&&o.geometry?.getAttribute('position');
    if(!p)return;
    const m=o.matrixWorld.elements;
    const box=o.geometry.boundingBox;
    if(box){
      const y=m[13]+m[1]*(m[1]>=0?box.max.x:box.min.x)+m[5]*(m[5]>=0?box.max.y:box.min.y)+m[9]*(m[9]>=0?box.max.z:box.min.z);
      if(y<=top)return;
    }
    for(let i=0;i<p.count;i++){
      const y=m[1]*p.getX(i)+m[5]*p.getY(i)+m[9]*p.getZ(i)+m[13];
      if(y>top)top=y;
    }
  });
  return Number.isFinite(top)?top:null;
}

export function createExamRescue(scene, renderer, quiet) {
  const doc=renderer.renderer?.domElement?.ownerDocument ?? globalThis.document;
  const veil=doc?.getElementById('exam-veil');
  const ctx=veil?.getContext?.('2d');
  const field=doc?.getElementById('exam-field')?.getContext?.('2d');
  const blenderRevision=new URLSearchParams(doc?.defaultView?.location?.search??globalThis.location?.search??'').get('dharma');
  const requestedBlender=blenderRevision==='blender'||blenderRevision==='blender-v2';
  const exam= requestedBlender ? doc?.getElementById('exam') : null;
  const setBlenderStatus=(status)=>{if(exam?.dataset){exam.dataset.dharmaPreview=status;exam.dataset.dharmaVersion=blenderRevision;}};
  const blAbort=requestedBlender?new AbortController():null;
  let loadedBlender=null, blenderLocked=false, rescueDisposed=false;
  if(blAbort){
    setBlenderStatus('loading');
    fetchDharmaGLB(blAbort.signal,blenderRevision).then(asset=>{
      if(blenderLocked||rescueDisposed){asset.dispose();return;}
      loadedBlender=asset;
      setBlenderStatus('ready');
    }).catch(()=>{if(!rescueDisposed&&!blenderLocked)setBlenderStatus('unavailable');});
  }
  const center=new THREE.Vector3(), front=new THREE.Vector3(), right=new THREE.Vector3(), dharmaGround=new THREE.Vector3();
  const celestialGround=new THREE.Vector3(), celestialSight=new THREE.Vector3(), fightSight=new THREE.Vector3();
  // Exam combat starts at (0,9), yaw=0: straight ahead is world −Z. Cross
  // the actual scored-paper horizon before putting the figure in the void.
  const voidEdgeZ=-24*Math.sqrt(Math.max(1,EXAM_ARENA.maxX/8));
  const playerEye=new THREE.Vector3(), grip=new THREE.Vector3(), face=new THREE.Vector3(), stageCenter=new THREE.Vector3();
  const performer=new THREE.Vector3(), aim=new THREE.Vector3(), swingTarget=new THREE.Vector3();
  const observer=new THREE.Vector3(), cameraPoint=new THREE.Vector3();
  const dir=new THREE.Vector3(), across=new THREE.Vector3();
  const viewFront=new THREE.Vector3(), viewRight=new THREE.Vector3(), trial=new THREE.Vector3();
  let viewTurn=0, viewYaw=0, viewReady=false;
  const heroSight=new THREE.Vector3(), bossSight=new THREE.Vector3();
  const initialCam=new THREE.Quaternion(), startCam=new THREE.Quaternion();
  const celestialCamera=new THREE.PerspectiveCamera();
  let palmTop=null;
  let hasAnchor=false, actor, spectral, renderOverlay=false, yaw=0, lastCamera;

  function capture(s,camera,boss) {
    center.copy(boss.position); center.y=0;
    // Camera directions are driven by the last gameplay positions, not the arena axes.
    const px=Number.isFinite(s.x)?s.x:camera.position.x;
    const pz=Number.isFinite(s.z)?s.z:camera.position.z;
    front.set(px-center.x,0,pz-center.z);
    if(front.lengthSq()<.01)front.set(0,0,1);
    front.normalize();
    right.set(-front.z,0,front.x);
    yaw=angleFor(center,camera.position);
    playerEye.copy(camera.position); initialCam.copy(lastCamera??camera.quaternion);
    hasAnchor=true;
  }

  function chooseObserver(H,aspect){
    const portrait=clamp((1-(aspect??1.77))/.40);
    // Artist's side is preferred, but if a finish happens by a railing,
    // swing the landing into the sheet rather than dropping over the rim.
    const offsets=requestedBlender ? [0,.52,-.52,1.04,-1.04,1.56,-1.56,2.10,-2.10,2.62,-2.62,Math.PI]
      : [0,.26,-.26,.52,-.52,.78,-.78,1.04,-1.04,1.30,-1.30,1.56,-1.56,1.83,-1.83,2.10,-2.10,2.36,-2.36,2.62,-2.62,2.87,-2.87,Math.PI];
    let best=Infinity;
    celestialGround.set(0,0,voidEdgeZ-H*2.18*EXAM_DHARMA_SCALE*.91);
    for(const a of offsets){
      viewFront.copy(front).applyAxisAngle(UP,a);
      viewRight.set(-viewFront.z,0,viewFront.x);
      const distance=requestedBlender ? 3.06 : 1.39, lateral=requestedBlender ? -.87 : -.52;
      trial.copy(stageCenter).addScaledVector(viewFront,H*(distance+portrait*.25)).addScaledVector(viewRight,H*lateral);
      if(trial.x<=EXAM_ARENA.minX-.4 || trial.x>=EXAM_ARENA.maxX+.4 || trial.z<=-11 || trial.z>=EXAM_ARENA.maxZ+2.85)continue;
      if(requestedBlender){viewTurn=a;break;}
      fightSight.copy(stageCenter).sub(trial).setY(0).normalize();
      celestialSight.copy(celestialGround).sub(trial).setY(0).normalize();
      const arc=Math.acos(THREE.MathUtils.clamp(fightSight.dot(celestialSight),-1,1));
      // Prefer the natural landing unless that would force the player to look
      // through the back of their head to see the same horizon as Zhang San.
      const allowance=lerp(.68,.48,portrait);
      const score=Math.abs(a)*.28+Math.max(0,arc-allowance)*2.5;
      if(score<best){best=score;viewTurn=a;}
    }
    viewFront.copy(front).applyAxisAngle(UP,viewTurn);
    viewRight.set(-viewFront.z,0,viewFront.x);
    viewYaw=Math.PI+Math.atan2(viewFront.x,viewFront.z);
    viewReady=true;
  }

  function paintVeil(t,phase) {
    if(!ctx)return;
    const baseW=Math.max(1,Math.round(veil.clientWidth??1));
    const baseH=Math.max(1,Math.round(veil.clientHeight??1));
    const f=Math.min(1,1000/Math.max(baseW,baseH));
    const w=Math.max(1,Math.round(baseW*f)),h=Math.max(1,Math.round(baseH*f));
    if(veil.width!==w || veil.height!==h){ veil.width=w; veil.height=h; }
    drawVeil(ctx,w,h,t,phase,quiet);
  }

  function holdingCamera(s,camera,boss,nightmare,H,t,phase) {
    const bridge=phase==='finisher'?ease(0,1.22,t):1;
    const near=phase==='finisher'?ease(.15,.95,t):1;
    if(nightmare?.rig?.grip && s.chapter===2) nightmare.rig.grip.getWorldPosition(grip);
    else grip.copy(center).addScaledVector(front,H*.22).addScaledVector(UP,H*.95);
    face.copy(center).addScaledVector(UP,H*.79).addScaledVector(front,H*.05);
    // Position the eye on the player side of the dominant gripping hand, rather than
    // inside its wrist. In the hold phase the view rises at precisely the hand's rate.
    cameraPoint.copy(playerEye).lerp(grip,near).addScaledVector(front,H*.065*near);
    cameraPoint.y+=H*.078*near;
    const ahead=Math.max(.16,H*.07);
    aim.copy(face);
    if(aim.distanceToSquared(cameraPoint)<ahead*ahead)aim.addScaledVector(front,-ahead);
    if(phase==='finisher') {
      camPosition(camera,cameraPoint,aim);
      startCam.copy(camera.quaternion);
      camera.quaternion.copy(initialCam).slerp(startCam,Math.max(.05,bridge));
      if(!quiet)camera.rotateZ(-.17*bridge);
    }
  }
  function shotDirector(s,camera,boss,nightmare,H,t) {
    const hold=s.rescueReason==='finisher'||s.rescueReason==='last-stand';
    const release=ease(B.releaseHit+.03,3.82,t);
    const wide=requestedBlender ? ease(strikes.at(-1).hit+.24,B.dharmaStart+1.44,t) : 0;
    const overhead=requestedBlender ? ease(B.dharmaStart,B.dharmaStart+2.94,t) : 0;
    const settle=requestedBlender ? ease(B.palmImpact-3.70,B.palmImpact+.20,t) : 0;
    // From the spot where the player landed, look up and then track the palm
    // toward Zhang San by pitch alone. No dolly, crane, or change of focal length.
    const lookUp=requestedBlender ? 0 : ease(B.dharmaStart-.48,B.dharmaStart+1.02,t)
      *(1-ease(B.palmImpact-2.95,B.palmImpact-.18,t));
    const portrait=clamp((1-(camera.aspect??1.77))/.40);
    const counterFrame=strikes.find(e=>e.counter && t>=e.counterAt-.21 && t<=e.counterEnd);
    const dodgeRoom=counterFrame ? ease(counterFrame.counterAt-.21,counterFrame.counterAt-.04,t)*(1-ease(counterFrame.counterAt+.09,counterFrame.counterAt+.43,t)) : 0;
    const fov=lerp(68,73,wide)+portrait*21+overhead*(1-settle)*4+dodgeRoom*8;
    if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix();}
    if(t< B.releaseHit+.05 && hold)holdingCamera(s,camera,boss,nightmare,H,t,'rescue');
    // A dropped first-person eye settles near the floor but far enough back to see the fight.
    observer.copy(stageCenter).addScaledVector(viewFront,H*(lerp(1.39,3.06,wide)+portrait*.25)).addScaledVector(viewRight,H*lerp(-.52,-.87,wide));
    observer.y=lerp(.62,H*.63,wide)-H*.27*settle;
    face.copy(stageCenter).addScaledVector(UP,H*(lerp(.55,1.51,wide)+overhead*.39-(.54*settle)));
    face.addScaledVector(viewRight,H*.02);
    if(!requestedBlender && t>=B.dharmaStart-.55){
      const horizonTurn=ease(B.dharmaStart-.55,B.dharmaStart,t);
      // Settle the horizontal glance before the ghost clears the cloud.
      // From that moment on, only pitch changes; spectator eye is anchored.
      fightSight.copy(face).sub(observer).setY(0).normalize();
      celestialSight.copy(celestialGround).sub(observer).setY(0).normalize();
      const spread=Math.acos(THREE.MathUtils.clamp(fightSight.dot(celestialSight),-1,1));
      const balance=lerp(lerp(.68,.52,portrait),.46,ease(.54,1.02,spread));
      fightSight.lerp(celestialSight,horizonTurn*balance).normalize();
      const reach=Math.hypot(face.x-observer.x,face.z-observer.z);
      face.x=observer.x+fightSight.x*reach;
      face.z=observer.z+fightSight.z*reach;
      face.y+=H*.69*lookUp;
    }
    if(dodgeRoom>.001)face.lerp(heroSight.copy(performer).addScaledVector(UP,H*.17),dodgeRoom*(.19+.13*portrait));
    if(hold&&release<1){
      if(t>=B.releaseHit+.05){
        holdingCamera(s,camera,boss,nightmare,H,t,'rescue');
      }
      // Lift and release share the same spatial anchor. As the fingers open, the
      // camera eases down and back; sharpest part is the initial fall, not the settle.
      const fall=1-Math.pow(1-release,1.6);
      cameraPoint.lerp(observer,release);
      if(Math.abs(viewTurn)>.7)cameraPoint.addScaledVector(right,Math.sign(viewTurn)*H*.49*Math.sin(Math.PI*release));
      cameraPoint.y=lerp(grip.y+H*.078,observer.y,fall);
    } else {
      const collapse=s.rescueReason!=='finisher'?ease(0,.78,t):1;
      cameraPoint.copy(observer);
      if(t<2.70 && !hold){cameraPoint.y=lerp(playerEye.y,.29,collapse);}
    }
    if(hold && t>=1 && release<1){
      const track=ease(1,1.28,t)*(1-ease(2.88,3.79,t))*(.37+.17*portrait);
      bossSight.copy(face).sub(cameraPoint).normalize();
      heroSight.copy(performer).addScaledVector(UP,H*.18).sub(cameraPoint).normalize();
      face.copy(cameraPoint).add(bossSight.lerp(heroSight,track));
    }
    camPosition(camera,cameraPoint,face);
    if(!quiet&&hold&&release<1)camera.rotateZ(-.16*(1-release));
  }

  function actorDirector(s,H,t,nightmare) {
    if(!actor)actor=createStandingWukong(scene);
    const current=strikes.findLast(e=>t>=e.start)??RELEASE;
    const appears=t>=1.11&&t<Math.min(B.dharmaStart-.14,(strikes.at(-1).end??strikes.at(-1).hit+.42)+.30);
    actor.root.visible=appears;
    if(!appears){
      performer.copy(stageCenter);
      return current;
    }
    const swing=t<current.hit ? .46*ease(current.start,current.hit,t) : .46+.54*ease(current.hit,current.hit+.27,t);
    const drive=ease(current.start,current.hit,t)*(1-ease(current.hit+.04,current.hit+.19,t));
    const counterAt=current.counterAt??current.hit+.29;
    const counterEnd=current.counterEnd??counterAt+.49;
    const sideDodge=current.counter ? ease(counterAt-.18,counterAt-.042,t)*(1-ease(counterAt+.27,counterEnd,t)) : 0;
    const follow=ease(current.hit,current.hit+.22,t);
    const ready=ease(current.start,current.hit,t)*(1-ease(current.hit+.09,current.hit+.28,t));
    const top=current.direction==='top';
    // Offset from the nightmare's live heading; all six arcs are directionally meaningful.
    dir.copy(front).multiplyScalar(Math.cos(current.angle)).addScaledVector(right,Math.sin(current.angle));
    across.copy(right).multiplyScalar(Math.cos(current.angle)).addScaledVector(front,-Math.sin(current.angle));
    if(current===RELEASE) {
      performer.copy(stageCenter).addScaledVector(front,H*lerp(-.12,.17,drive)).addScaledVector(right,H*lerp(-.76,-.63,drive));
      performer.y=.06+ease(2.39,2.72,t)*H*.34*(1-ease(2.83,3.27,t));
    } else if(top){
      performer.copy(stageCenter).addScaledVector(front,H*(.29-.18*sideDodge))
        .addScaledVector(right,H*(lerp(-.26,-.07,drive)-.40*sideDodge));
      performer.y=H*(lerp(1.18,.99,drive)-.56*sideDodge);
    } else {
      const side= current.direction==='left'||current.direction==='right';
      performer.copy(stageCenter).addScaledVector(dir,H*lerp(current.direction==='back'?.72:side?.65:.60,current.direction==='back'?.51:.40,drive)+H*(side?.29:.21)*sideDodge);
      performer.addScaledVector(across,H*((current.direction==='back'?-.66:.14)-sideDodge*(current.direction==='back'?.69:.46)));
      performer.y=.04+drive*H*(current.direction==='back'?.45:.13)+sideDodge*H*(current.direction==='back'?.23:side?.18:.13);
    }
    const flash=current!==RELEASE&&t-current.start<.053;
    const dodgeBlink=current.counter&&t>=counterAt-.14&&t<counterAt-.044;
    actor.root.visible=!(flash||dodgeBlink);
    const contactY=H*(top?.91:current===RELEASE?.76:.61);
    aim.copy(stageCenter).addScaledVector(UP,contactY);
    if(s.chapter===2 && nightmare?.rig){
      const rig=nightmare.rig;
      const point=top?rig.head:current===RELEASE?rig.limbs?.[0]?.fore:rig.breast;
      point?.getWorldPosition(aim);
      if(top)aim.y+=H*.07;
    }
    const wind=-.58*(1-ease(current.start,current.hit,t));
    const after=.72*follow;
    swingTarget.copy(aim).addScaledVector(across,H*(wind+after));
    if(top) swingTarget.y+=H*((1-ease(current.start,current.hit,t))*.66-after*.47);
    else swingTarget.y+=H*(.11*(1-ease(current.start,current.hit,t))-.18*follow);
    const attack=t>=current.start && t<=current.hit+.24;
    const standingScale=lerp(1.36,2.1,ease(2.8,5.65,H));
    actor.pose(t,{position:performer,yaw:angleFor(performer,stageCenter),scale:standingScale,
      ready,swing:attack?swing:0,land:top?0:clamp(.34+.58*drive),downward:top,
      target:attack?swingTarget:null,follow,showStaff:t>=2.13});
    return current;
  }
  function pose(s,camera,boss,nightmare) {
    drawExamField(field,s);
    const active=s.phase==='rescue'||s.phase==='finisher';
    if(veil)veil.hidden=!active;
    if(!active){
      if(actor)actor.root.visible=false;
      if(spectral)spectral.hide();
      renderOverlay=false;
      hasAnchor=viewReady=false;
      if(!lastCamera)lastCamera=new THREE.Quaternion();
      lastCamera.copy(camera.quaternion);
      palmTop=null;
      return;
    }
    if(!hasAnchor)capture(s,camera,boss);
    const t=Math.max(0,s.clock??0), scale=Math.max(1.5,s.bossScale??s.zoom??1.5);
    const H=scale*1.57;
    paintVeil(t,s.phase);
    if(s.phase==='finisher'){
      const step=ease(.02,.64,t);
      boss.position.copy(center).addScaledVector(front,Math.min(H*.18,playerEye.distanceTo(center)*.24)*step);
      boss.rotation.y=yaw;
      holdingCamera(s,camera,boss,nightmare,H,t,s.phase);
      return;
    }
    const vanish=ease(B.palmImpact,B.palmImpact+.41,t);
    const nudge=(1-ease(B.releaseHit,B.releaseHit+.58,t))*Math.min(H*.18,playerEye.distanceTo(center)*.24);
    stageCenter.copy(center).addScaledVector(front,s.rescueReason==='finisher'?nudge:0);
    boss.position.copy(stageCenter);
    const response=s.cinematicBoss??examCinematicBoss(s);
    boss.rotation.y=yaw+(response?.turn??0);
    const recoil=response?.stagger??0;
    boss.position.addScaledVector(front,H*((response?.rootLong??0)-.065*recoil))
      .addScaledVector(right,H*(response?.rootLat??0));
    boss.scale.setScalar(scale*Math.max(.001,1-vanish));
    boss.visible=vanish<.998;
    if(!viewReady)chooseObserver(H,camera.aspect);
    const event=actorDirector(s,H,t,nightmare);
    shotDirector(s,camera,boss,nightmare,H,t);
    if(!spectral) spectral=createExamSpectralFX(quiet);
    if(requestedBlender&&!blenderLocked&&t>=B.dharmaStart){
      // Choose exactly once before any celestial pixels are visible. A slow
      // or missing asset cannot swap the actor halfway through the descent.
      blenderLocked=true;
      if(loadedBlender){
        const asset=loadedBlender;loadedBlender=null;
        try{spectral.useBlender(asset);setBlenderStatus('using-blender');}
        catch{asset.dispose();setBlenderStatus('procedural-fallback');}
      }else{setBlenderStatus('procedural-fallback');}
    }
    renderOverlay=t>.95 && t<EXAM_RESCUE_DURATION-.10;
    if(t>=B.palmImpact-1.30 && t<=B.palmImpact){
      const top=visibleTop(s.chapter===2?(nightmare?.rig?.form??boss):boss);
      if(top!==null)palmTop=top;
    }
    dharmaGround.set(boss.position.x,0,boss.position.z);
    spectral.draw(t,{center:t>=B.dharmaStart ? dharmaGround : stageCenter,front:viewFront,right:viewRight,yaw:viewYaw,H,event,performer,camera,palmTop,celestialGround});
  }
  return {
    pose,
    drawPost(camera){
      const webgl=renderer.renderer;
      if(!renderOverlay||!spectral||!webgl?.clearDepth||!webgl?.render)return;
      if(!spectral.scene.children.some(o=>o.visible))return;
      const before=webgl.autoClear;
      webgl.autoClear=false;
      // Only the celestial pass needs intercontinental depth. Retain the
      // stage camera near/far so the arena preserves its fine ink outlines.
      celestialCamera.copy(camera,false);
      celestialCamera.far=Math.max(12000,camera.far);
      celestialCamera.updateProjectionMatrix();
      celestialCamera.updateMatrixWorld(true);
      try{webgl.clearDepth();webgl.render(spectral.scene,celestialCamera);}
      finally{webgl.autoClear=before;}
    },
    dispose(){
      rescueDisposed=true;
      blAbort?.abort();
      loadedBlender?.dispose();
      loadedBlender=null;
      actor?.dispose?.();
      actor=null;
      spectral?.dispose();
      spectral=null;
      if(veil){veil.hidden=true;veil.width=veil.height=1;}
    },
  };
}
