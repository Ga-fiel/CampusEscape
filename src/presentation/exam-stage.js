import { createExamMinion } from '../actors/exam-minions.js';
import { createExamEnemyEffects, createExamEliteHud } from './exam-enemy-overlay.js';
import { createExamRescue } from './exam-rescue.js';
import { createExamWorld } from './exam-world.js';
import { createExamShotFX } from './exam-shot-fx.js';
import { createExamNightmare } from '../actors/zhang-san.js';
import { EXAM_ARENA } from '../sequences/exam-arena.js';
import { examCinematicBoss } from '../sequences/exam-cinematic-timeline.js';
import { examCameraPose, examCombatFov } from '../sequences/exam-look.js';
import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from './render.js';

export function createExamStage(renderer, student, rifle) {
  const scene = new THREE.Scene();
  const camera = renderer.camera.clone();
  scene.add(camera);
  const red = makeInkMaterial({ ink: INK.RED, fill: true });
  const dark = makeInkMaterial({ ink: INK.BLACK, fill: true });
  const paper = makeInkMaterial({ ink: INK.BLUE, shadeScale: 0, shadeBias: 1 });
  const cube = new THREE.BoxGeometry();
  function mesh(parent, geometry, material, x, y, z) {
    const obj = new THREE.Mesh(geometry, material);
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  }
  function box(parent, material, x, y, z, w, h, d) {
    const m = mesh(parent, cube, material, x, y, z);
    m.scale.set(w, h, d);
    return m;
  }
  function ring(parent, mat, x, y, z, radius, thickness) {
    return mesh(parent, new THREE.TorusGeometry(radius, thickness, 6, 80), mat, x, y, z);
  }

  const quiet = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const world = createExamWorld(scene, EXAM_ARENA, quiet);
  const rescue = createExamRescue(scene, renderer, quiet);
  const shotFX = createExamShotFX(scene, camera, rifle);
  const enemyFX = createExamEnemyEffects(scene,quiet);
  const eliteHud = createExamEliteHud(renderer,camera,quiet);
  const oldAim = new THREE.Quaternion();
  let hadCombatCamera = false, lastFightFov = renderer.camera.fov;
  const gold = makeInkMaterial({ ink: INK.ORANGE, fill:true });
  const green = makeInkMaterial({ ink: INK.GREEN, fill:true });
  const group = (parent, x=0, y=0, z=0) => {
    const g = new THREE.Group();
    g.position.set(x,y,z);
    parent.add(g);
    return g;
  };
  const nightmare = createExamNightmare({ scene, quiet });
  const {group:boss, pose:poseBoss} = nightmare;
  // The rendered markers use exactly the same world bounds as the hazards.
  const scorch = ring(scene,red,0,.047,0,1,.03);
  const shrink = ring(scene,gold,0,.052,0,1,.018);
  const rimWave=ring(scene,gold,0,.118,0,1,.016);
  const outerWave=ring(scene,red,0,.094,0,1,.024);
  rimWave.name='exam-stomp-wave-rim';
  outerWave.name='exam-stomp-wave';
  for (const o of [scorch,shrink,rimWave,outerWave]) o.rotation.x=-Math.PI/2;
  const dotted = new THREE.Group();
  dotted.name='exam-stomp-wave-limit';
  scene.add(dotted);
  const arc = new THREE.TorusGeometry(1,.011,5,7,Math.PI/12).rotateX(-Math.PI/2);
  for(let i=0;i<14;i++) mesh(dotted,arc,gold,0,0,0).rotation.y=i*2*Math.PI/14;
  const cross=group(scene);
  for (const sign of [-1,1]) box(cross,red,0,0,0,.112,2.5,.07).rotation.z=sign*.74;
  cross.rotation.x=-Math.PI/2;
  const orb = group(scene);
  orb.name='exam-orb';
  const ember = mesh(orb,new THREE.IcosahedronGeometry(.38,1),gold,0,0,0);
  const sparks = [-1,1].map(sign => {
    const a=ring(orb,red,0,0,0,.48,.027);
    a.rotation.x=sign*.83;
    return a;
  });
  const comet = Array.from({length:6},(_,i) => {
    const ray=mesh(orb,new THREE.OctahedronGeometry(.105),i%2?red:gold,0,0,0);
    ray.scale.set(.74,.7,1.8);
    return ray;
  });
  const orbHealth=box(orb,red,0,.66,0,.91,.066,.04);
  box(orb,paper,0,.66,-.045,.94,.10,.035);
  const folded = group(scene);
  folded.name='exam-fold';
  const panels = [-1,1].map(sign => {
    const panel=group(folded);
    // Keep the upper field readable: the barrier is a zig-zag folded paper strip.
    box(panel,paper,0,.47,0,1,.90,.042);
    box(panel,red,0,.92,0,1,.06,.08);
    for (let i=0;i<3;i++) box(panel,red,0,.22+i*.195,.035,.96,.023,.023);
    for (const end of [-1,1]) box(panel,red,end*.49,.47,.043,.015,.94,.037);
    const flag=box(folded,green,0,.50,0,.06,1,.06);
    return {sign,panel,flag};
  });
  const clearance = box(scene,green,0,.036,0,1,.015,1);
  const margin = group(scene);
  const half = EXAM_ARENA.sweepHalfWidth;
  const stripeStart = EXAM_ARENA.minZ - 2, stripeSpan = EXAM_ARENA.maxZ + .3 - stripeStart;
  for (let i = 0; i < 17; i++) {
    box(margin,red,0,.034,stripeStart+i*stripeSpan/16,half,.019,.062).rotation.y = -.025;
  }
  const divider = box(scene,red,0,.043,stripeStart+stripeSpan*.5,.105,.022,stripeSpan);
  function paintHazard(h,t,s) {
    const kind=h?.kind;
    const area=kind==='ring' || kind==='grab' || kind==='stomp';
    const p=THREE.MathUtils.clamp(h?.progress??0,0,1);
    const impact=h?.phase==='impact' || h?.resolved;
    scorch.visible=shrink.visible=area;
    cross.visible=area && (p>.57 || impact);
    const stomp=kind==='stomp';
    const wave=stomp && impact && Number.isFinite(h.waveRadius) && h.waveRadius>0;
    outerWave.visible=rimWave.visible=wave;
    dotted.visible=stomp && !impact && Number.isFinite(h.outerRadius);
    if(dotted.visible) {
      dotted.position.set(h.x,.055,h.z);
      dotted.scale.setScalar(h.outerRadius);
    }
    if(wave) {
      outerWave.position.set(h.x,.094,h.z);
      rimWave.position.set(h.x,.118,h.z);
      outerWave.scale.setScalar(h.waveRadius);
      rimWave.scale.setScalar(Math.max(.01,h.waveRadius-.11));
    }
    orb.visible=kind==='orb';
    folded.visible=clearance.visible=kind==='fold';
    margin.visible=divider.visible=kind==='sweep';
    if (!h) return;
    if (area) {
      const r=h.radius??1.9;
      scorch.position.set(h.x,.047,h.z);
      shrink.position.set(h.x,.052,h.z);
      scorch.scale.setScalar(r);
      shrink.scale.setScalar(Math.max(.03,r*(1-p)));
      cross.position.set(h.x,.07,h.z);
      cross.scale.setScalar(r*.55*THREE.MathUtils.smoothstep(p,.57,1));
    } else if (kind==='orb') {
      orb.position.set(h.x,h.y??1.25,h.z);
      orb.rotation.y=Math.atan2(s.x-h.x,s.z-h.z);
      ember.rotation.set(t*1.8,t*2.1,t);
      sparks.forEach((spark,i)=>{spark.rotation.y=t*(i?3:-3);});
      comet.forEach((part,i)=>{
        const a=t*3.15+i*1.8;
        part.position.set(Math.sin(a)*.24,Math.cos(a)*.23,-.32-i*.155);
      });
      const ratio=THREE.MathUtils.clamp(h.hp/(h.maxHp||Math.max(h.hp,1)),0,1);
      orbHealth.scale.x=.91*ratio;
      orbHealth.position.x=-.455*(1-ratio);
    } else if (kind==='fold') {
      folded.position.z=h.z;
      for(const {sign,panel,flag} of panels) {
        const edge=h.gapX+sign*h.gapWidth*.5;
        panel.position.x=(edge+sign*half)*.5;
        panel.scale.x=Math.max(.001,Math.abs(sign*half-edge));
        panel.rotation.x=.22*Math.sin(p*Math.PI);
        flag.position.x=edge;
      }
      clearance.position.set(h.gapX,.036,h.z+.12);
      clearance.scale.set(h.gapWidth,.014,.10);
    } else if (kind==='sweep') {
      margin.position.x=half*.5*(h.side??1);
    }
  }
  // Pool by encounter id: a run has a finite cast, with no frame-by-frame allocations of NPCs.
  const crowd = new Map();
  function enemyVisual(e) {
    const root=group(scene);
    root.name='exam-echo-'+e.kind;
    const {group:model,pose}=createExamMinion(root,e.kind,{quiet});
    const elite=e.kind==='backwall';
    const rift=enemyFX.createRift(root,elite);
    let marker=null,meter=null;
    if(!elite) {
      const height=e.kind==='director'?2.08:e.kind==='guard'?1.85:1.96;
      marker=group(root,0,height,0);
      marker.name='exam-echo-health';
      box(marker,paper,0,0,-.012,.77,.105,.034);
      meter=box(marker,red,0,0,-.029,.722,.061,.035);
      for(const side of [-1,1]) box(marker,dark,side*.374,0,0,.025,.124,.047);
    }
    return {root,model,pose,rift,marker,meter};
  }
  function drawCrowd(s,t) {
    for(const item of crowd.values()) item.root.visible=false;
    const enemies=s.phase==='fight'?(s.enemies??[]):[];
    for (const e of enemies) {
      if(!crowd.has(e.id))crowd.set(e.id,enemyVisual(e));
      const {root,model,pose,rift,marker,meter}=crowd.get(e.id);
      const r=THREE.MathUtils.clamp(e.hp/Math.max(1,e.maxHp??e.hp),0,1);
      const p=THREE.MathUtils.clamp(e.spawnProgress??1,0,1);
      root.visible=e.hp>0;
      root.position.set(e.x,0,e.z);
      const a=e.eliteSkill;
      let dx=s.x-e.x,dz=s.z-e.z;
      if(a?.kind==='stamp' && a.phase!=='recover' && Number.isFinite(a.x) && Number.isFinite(a.z)) {
        dx=a.x-e.x; dz=a.z-e.z;
      } else if(a?.phase && a.phase!=='recover' && Number.isFinite(a.fromX) && Number.isFinite(a.fromZ)
         && Number.isFinite(a.toX) && Number.isFinite(a.toZ)) {
        dx=a.toX-a.fromX; dz=a.toZ-a.fromZ;
      }
      if(Math.abs(dx)+Math.abs(dz)>.001) root.rotation.y=Math.PI+Math.atan2(dx,dz);
      pose(e,t);
      const rise=THREE.MathUtils.smoothstep(p,.21,.88);
      model.visible=p>.21;
      model.position.y=quiet?0:(rise-1)*(e.kind==='backwall'?1.12:.91);
      model.scale.set(quiet?1:.78+.22*rise,quiet?1:.52+.48*rise,quiet?1:.79+.21*rise);
      rift.draw(p);
      if(marker) {
        marker.visible=p>=1;
        meter.scale.x=Math.max(.001,.722*r);
        meter.position.x=-.361*(1-r);
      }
    }
    enemyFX.draw(enemies,t);
  }
  const borrowed=new Set();
  function remember(node) {
    if (node.geometry) borrowed.add(node.geometry);
    if (Array.isArray(node.material)) for (const mat of node.material) borrowed.add(mat);
    else if (node.material) borrowed.add(node.material);
  }
  student?.traverse(remember);
  // Several supplied models share geometry with the campus scene.
  renderer.scene?.traverse(remember);
  return {
    draw(s,time) {
      // When the last hair runs out in chapter one, the blackout hides a visual-only nightmare reveal.
      // The underlying health, route and completion state still belong to the actual fight.
      if (s.phase === 'rescue' && s.rescueReason === 'exhausted' && s.chapter === 1) {
        s = { ...s, chapter: 2, bossScale: 5.1 };
      }
      const {x,z,y,phase}=s;
      const bx=s.bossX??s.bx??0, bz=s.bossZ??0;
      const t=quiet?0:time;
      const turning=phase==='transition', clock=s.clock??0;
      const scale=s.bossScale??s.zoom??1.55;
      const bossGrowth=THREE.MathUtils.clamp((scale-1.55)/(5.1-1.55),0,1);
      const beat=THREE.MathUtils.smoothstep(clock,.21,1.1)*(1-THREE.MathUtils.smoothstep(clock,1.66,2.15));
      const entryFov=examCombatFov({ chapter:2 });
      const fov = phase==='fight' ? examCombatFov(s) : turning
        ? THREE.MathUtils.lerp(lastFightFov,entryFov,THREE.MathUtils.smoothstep(clock,0,2.15)) + (quiet?0:5*beat)
        : renderer.camera.fov;
      if (camera.aspect !== renderer.camera.aspect || camera.fov !== fov) {
        camera.aspect=renderer.camera.aspect;
        camera.fov=fov;
        camera.updateProjectionMatrix();
      }
      camera.position.set(x,1.58+y,z);
      if (phase==='fight') {
        const pose=examCameraPose(s);
        camera.rotation.set(pose.pitch,pose.yaw,pose.roll||0,'YXZ');
        oldAim.copy(camera.quaternion);
        hadCombatCamera = true;
        lastFightFov = camera.fov;
      } else {
        if(turning) {
          const distance=Math.max(.001,Math.hypot(x-bx,z-bz));
          const dolly=quiet?0:1.2*beat;
          camera.position.x+=(x-bx)/distance*dolly;
          camera.position.z+=(z-bz)/distance*dolly;
        }
        const showGrowth=turning || (s.chapter===2 && (phase==='finisher' || phase==='failed'));
        camera.lookAt(showGrowth?bx:0,1.47+(showGrowth?(3.80-1.47)*bossGrowth:0),showGrowth?bz:0);
        if (hadCombatCamera && (phase==='transition' || phase==='finisher' || phase==='failed')) {
          const settle = THREE.MathUtils.smoothstep(s.clock??0,0,phase==='finisher' ? .73 : .45);
          camera.quaternion.slerp(oldAim, 1 - settle);
        }
      }
      boss.position.set(bx,s.by||0,bz);
      boss.rotation.set(0,Math.PI+Math.atan2(x-bx,z-bz),quiet ? 0 : (s.hit??0)*.044);
      boss.scale.setScalar(scale);
      boss.visible=phase!=='pass';
      const cinematicBoss = examCinematicBoss(s);
      const cinematicState = cinematicBoss ? { ...s, cinematicBoss } : s;
      poseBoss(cinematicState, t);
      drawCrowd(s,t);
      paintHazard(phase==='fight'?s.hazard:null,t,s);
      rescue.pose(cinematicState,camera,boss,nightmare);
      world.draw(s,time);
      shotFX.draw(s,time);
      eliteHud.draw(s,time);
      // Preserve coloured danger and safe lanes instead of tinting the full sheet red.
      const blot=phase==='intro' ? s.blot : 0;
      renderer.render(time,{blot,hurt:phase==='fight'?s.hurt:0,lowHp:s.hp<=25 && phase==='fight' ? 1 : 0},camera,scene);
      rescue.drawPost?.(camera);
    },
    dispose() {
      rescue.dispose();
      shotFX.dispose();
      eliteHud.dispose();
      const owned=new Set();
      scene.traverse(obj => {
        if(obj.geometry) owned.add(obj.geometry);
        if (Array.isArray(obj.material)) for (const mat of obj.material) owned.add(mat);
        else if (obj.material) owned.add(obj.material);
        if (obj.isInstancedMesh) obj.dispose();
      });
      enemyFX.dispose(owned);
      for (const resource of owned) if (!borrowed.has(resource)) resource.dispose?.();
      crowd.clear();
      scene.clear();
    },
  };
}
