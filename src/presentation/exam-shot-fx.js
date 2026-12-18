import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from './render.js';

import { EXAM_DODGE } from '../sequences/exam-arena.js';
import { createExamDodgeFX } from './exam-dodge-fx.js';

const TAU = Math.PI * 2;
const Z = new THREE.Vector3(0,0,1);
const clampDash = t => t > 0 ? Math.sin(Math.PI * Math.max(0,Math.min(1,t/EXAM_DODGE.duration))) : 0;
const unit = n => { const x = Math.sin(n*127.1+311.7)*43758.5453; return x-Math.floor(x); };

export function createExamShotFX(scene, camera, rifle) {
  const quiet = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const dodgeFX = createExamDodgeFX(scene, camera);
  const geometries = new Set(), inks = new Map();
  const ink = (id, filled=true) => {
    const key=id+':'+filled;
    if (!inks.has(key)) inks.set(key, makeInkMaterial({ink:id,fill:filled,side:THREE.DoubleSide}));
    return inks.get(key);
  };
  const make = g => (geometries.add(g),g);
  const cube=make(new THREE.BoxGeometry()), soft=make(new THREE.SphereGeometry(1,12,8));
  const cylinder=make(new THREE.CylinderGeometry(1,1,1,9));
  const slice=make(new THREE.OctahedronGeometry(1));
  const thinRing=make(new THREE.TorusGeometry(1,.04,6,36));
  const lineGeo=make(new THREE.CylinderGeometry(0.3,0.64,1,6).rotateX(Math.PI/2));
  const mounted = new THREE.Group(), particles=new THREE.Group();
  mounted.name='exam-ink-viewmodel'; particles.name='exam-shot-particles';
  camera.add(mounted); scene.add(particles);
  const shape=(parent,g,id,x=0,y=0,z=0,w=1,h=1,d=1,filled=true)=>{
    const m=new THREE.Mesh(g,ink(id,filled)); parent.add(m); m.position.set(x,y,z); m.scale.set(w,h,d); return m;
  };
  const box=(id,x,y,z,w,h,d,f=true)=>shape(mounted,cube,id,x,y,z,w,h,d,f);
  const doc=INK.BLACK, blue=INK.BLUE, gold=INK.ORANGE, red=INK.RED;
  const axisCylinder=(id,x,y,z,r,length)=> {
    const m=shape(mounted,cylinder,id,x,y,z,r,length,r);
    m.rotation.x=Math.PI/2; return m;
  };
  if (rifle) {
    box(doc,0,0,-.23,.116,.107,.41);
    box(blue,0,0,-.27,.126,.076,.29,false);
    box(doc,0,.008,-.56,.081,.086,.27);
    axisCylinder(gold,0,.013,-.65,.044,.128);
    axisCylinder(doc,0,.013,-.76,.023,.22);
    axisCylinder(blue,0,.013,-.86,.037,.068);
    box(doc,0,-.085,-.15,.052,.16,.1).rotation.x=-.20;
    box(blue,0,-.1,-.34,.077,.162,.13).rotation.x=.17;
    for (let i=0; i<5; i++) {
      for (const side of [-1,1]) box(gold,side*.041,.018,-.492-i*.032,.006,.037,.009);
      box(doc,0,.06,-.39-i*.033,.062,.015,.017);
    }
    shape(mounted,thinRing,gold,0,.103,-.42,.031,.028,.023);
    box(gold,0,.077,-.72,.009,.06,.018);
    box(red,.064,.004,-.29,.003,.013,.10);
  } else {
    axisCylinder(blue,0,0,-.32,.045,.60);
    axisCylinder(doc,0,0,-.08,.055,.13);
    axisCylinder(gold,0,0,-.58,.051,.055);
    for(let i=0;i<4;i++) axisCylinder(doc,0,0,-.39-i*.04,.048,.015);
    const nib=shape(mounted,slice,gold,0,0,-.674,.049,.021,.128);
    nib.rotation.y=.08;
    axisCylinder(blue,0,0,-.74,.014,.052);
    box(gold,0,.047,-.19,.015,.019,.19);
  }
  const hands = new THREE.Group(); mounted.add(hands);
  const arm = (x,y,z,handX,handY,handZ) => {
    const w=new THREE.Vector3(x,y,z), h=new THREE.Vector3(handX,handY,handZ), a=h.clone().sub(w);
    const coat=shape(hands,cylinder,doc,...w.clone().lerp(h,.35).toArray(),.075,a.length()*.73,.065,false);
    coat.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),a.clone().normalize());
    const cuff=shape(hands,cylinder,blue,...w.clone().lerp(h,.75).toArray(),.059,.067,.055);
    cuff.quaternion.copy(coat.quaternion);
    shape(hands,soft,gold,handX,handY,handZ,.058,.043,.086,false);
    for(let i=0;i<3;i++) shape(hands,soft,doc,handX-.032+i*.026,handY+.027,handZ-.031,.01,.012,.041);
  };
  arm(.18,-.31,-.02,.030,-.067,-.156);
  arm(-.24,-.3,-.10,-.042,-.054,rifle?-.53:-.34);

  const bolt = shape(mounted,cube,blue,.065,.018,-.16,.014,.027,.10);
  const flash = new THREE.Group(); mounted.add(flash); flash.position.set(0,rifle?.013:0,rifle?-.9:-.77);
  shape(flash,slice,gold,0,0,-.075,.083,.086,.185);
  shape(flash,slice,red,0,0,-.18,.042,.039,.16);
  const star = shape(flash,thinRing,gold,0,0,-.035,.11,.11,.09); star.rotation.z=.52;
  for (let i=0;i<7;i++) {
    const a=i*TAU/7, m=shape(flash,slice,i%3?gold:red,Math.cos(a)*.095,Math.sin(a)*.095,-.063,.019,.106,.031);
    m.rotation.z=a-Math.PI/2;
  }

  const slots = Array.from({length:quiet?3:6},()=> {
    const trace=shape(particles,lineGeo,gold);
    const edge=shape(particles,lineGeo,blue);
    const ripple=shape(particles,thinRing,gold);
    const core=shape(particles,slice,red);
    const casing=shape(particles,cylinder,gold);
    const chips=Array.from({length:quiet?5:12},(_,i)=>shape(particles,slice,i%3===0?doc:i%2?gold:red));
    const start=new THREE.Vector3(), end=new THREE.Vector3(), eject=new THREE.Vector3();
    return {trace,edge,ripple,core,chips,casing,start,end,eject,age:4,id:0,impact:false,ground:false};
  });
  const h=new THREE.Vector3(), way=new THREE.Vector3(), spin=new THREE.Vector3(), viewer=new THREE.Quaternion();
  let priorTime=NaN,last=0,phase,slot=0,poseClock=0,kickAge=9;
  const invisible = p => { p.trace.visible=p.edge.visible=p.ripple.visible=p.core.visible=p.casing.visible=false; for (const m of p.chips) m.visible=false; };
  slots.forEach(invisible);
  const fromCamera=(v,x,y,z)=>v.set(x,y,z).applyMatrix4(camera.matrixWorld);
  function draw(s,time) {
    dodgeFX.draw(s,time);
    const dt=Number.isFinite(priorTime)?Math.min(.05,Math.max(0,time-priorTime)):1/60;
    priorTime=time; poseClock+=dt;
    const fighting=s.phase==='fight';
    particles.visible=fighting;
    mounted.visible=fighting;
    if (!fighting) {
      if(phase==='fight') { slots.forEach(p=>{p.age=4;invisible(p);}); kickAge=9; }
      // Briefly lift the now-heavy prop into view before the controlled fight begins.
      // No firing effects or ammo logic run during this first-person story beat.
      if (rifle && s.phase==='intro' && s.arrivalAge>.27 && s.arrivalAge<4.35) {
        const p=THREE.MathUtils.smoothstep(s.arrivalAge,.27,1.29)*(1-THREE.MathUtils.smoothstep(s.arrivalAge,3.5,4.35));
        const zoom=Math.tan(camera.fov*Math.PI/360)/Math.tan(70*Math.PI/360);
        mounted.visible=true;
        mounted.position.set(Math.min(camera.aspect*.23,.267)*zoom,(-.61+.35*p)*zoom,-.59);
        mounted.rotation.set(-.25+.38*p,-.14,-.16+.074*p);
        flash.visible=false;
      }
      phase=s.phase; return;
    }
    phase=s.phase;
    const fx=s.shotFX;
    kickAge=(fx&&fx.id!==last)?0:kickAge+dt;
    const ads=s.ads||0, drive=s.walkAmount||0;
    const sway=(quiet?.28:1)*(1-ads*.81);
    const pulse=Math.exp(-16*kickAge)*Math.min(1,.75+kickAge*29);
    const bob=Math.sin(poseClock*(s.dodgeTime?16:10));
    const dash = clampDash(s.dodgeTime);
    const dashSide = (s.dodgeX||0)*Math.cos(s.yaw||0) - (s.dodgeZ||0)*Math.sin(s.yaw||0);
    const dashMotion = dash * (quiet?.34:1);
    const zoom=Math.tan(camera.fov*Math.PI/360)/Math.tan(70*Math.PI/360);
    mounted.position.set((Math.min(camera.aspect*.23,.27)*(1-ads)+ads*(rifle?0:.022)+(s.swayX||0)*.45*sway)*zoom,
      (-.245+ads*.139+drive*bob*.019*sway+(s.swayY||0)*.22*sway-dashMotion*.121)*zoom,
      -.55+pulse*(rifle?.12:.175)+dashMotion*.07);
    mounted.rotation.set(.01+pulse*(rifle?.056:.23)+(s.swayY||0)*.64*sway,-.105*(1-ads)+(s.swayX||0)*.8*sway,
      -.082*(1-ads)+pulse*.13-drive*bob*.02*sway+dashSide*.24*dashMotion);
    mounted.position.x -= dashSide * dashMotion*.095;
    hands.rotation.z = dashSide * dashMotion*.14;
    const reload = rifle && s.reloadTime > 0 ? Math.sin(Math.PI * (1 - s.reloadTime / s.reloadDuration)) : 0;
    mounted.position.y -= reload * .20;
    mounted.rotation.x -= reload * .36;
    bolt.position.z=-.16+pulse*.071+reload*.04;
    flash.visible=kickAge<(quiet?.040:.074);
    const size=Math.max(.1,1-kickAge*11)*(quiet?.52:1);
    flash.scale.setScalar(size);
    camera.updateMatrixWorld(true);
    if (fx&&fx.id!==last) {
      last=fx.id;
      const p=slots[slot++%slots.length];
      flash.getWorldPosition(p.start);
      fromCamera(p.eject,.18,-.18,-.78);
      p.end.set(fx.x,fx.y,fx.z);
      p.age=0; p.id=last; p.impact=fx.hit||fx.blocked||fx.ground; p.ground=fx.ground;
      camera.getWorldQuaternion(viewer);
      way.set(1,.08,.14).applyQuaternion(viewer);
      p.vx=way.x*(1.55+unit(last)*.8);
      p.vz=way.z*(1.55+unit(last)*.8);
    }
    for(const p of slots) {
      p.age+=dt;
      const a=p.age;
      if(a>1.27){invisible(p); continue;}
      h.subVectors(p.end,p.start); const length=h.length();
      p.trace.visible=a<.093 && length>.12;
      p.edge.visible=p.trace.visible&&!quiet;
      if(p.trace.visible) {
        h.normalize(); const trail=Math.min(length,7+a*38);
        p.trace.position.copy(p.end).addScaledVector(h,-trail*.50);
        p.trace.quaternion.setFromUnitVectors(Z,h);
        p.trace.scale.setScalar(Math.max(.003,.025-a*.16)); p.trace.scale.z=trail;
        p.edge.position.copy(p.trace.position).add(new THREE.Vector3(0,.035,0));
        p.edge.quaternion.copy(p.trace.quaternion); p.edge.scale.set(.01,.01,trail*.84);
      }
      p.ripple.visible=p.impact&&a<.27&&!quiet;
      p.core.visible=p.impact&&a<.10;
      if(p.impact && a<.27) {
        p.ripple.position.copy(p.end); p.ripple.scale.setScalar(.16+a*2.65);
        p.ripple.quaternion.copy(camera.quaternion);
        if(p.ground) p.ripple.rotation.x=-Math.PI/2;
        p.core.position.copy(p.end); p.core.scale.setScalar(.13*(1-a/.27));
      }
      for(let i=0;i<p.chips.length;i++) {
        const m=p.chips[i], seed=p.id*19+i*13, lifetime=.15+unit(seed+9)*.32;
        m.visible=p.impact&&a<lifetime; if(!m.visible)continue;
        const angle=unit(seed)*TAU, drift=(.7+unit(seed+1)*3.9)*a;
        m.position.set(p.end.x+Math.cos(angle)*drift,Math.max(.015,p.end.y+(1.2+unit(seed+2)*2)*a-5.3*a*a),p.end.z+Math.sin(angle)*drift);
        m.rotation.set(seed+a*9,angle+a*11,seed*.1-a*12);
        const k=1-a/lifetime; m.scale.set(.023*k,.15*k,.02*k);
      }
      p.casing.visible=rifle&&!quiet&&a<1.25;
      if(p.casing.visible) {
        const vy=1.9, fall=12.4, floor=.042;
        const t1=(vy+Math.sqrt(vy*vy+2*fall*Math.max(0,p.eject.y-floor)))/fall;
        const bounce=a-t1, kick=(fall*t1-vy)*.31;
        const floorY=bounce>0?floor+Math.max(0,kick*bounce-fall*.5*bounce*bounce):p.eject.y+vy*a-fall*.5*a*a;
        const travel=a<=t1?a:t1+.24*Math.min(.3,bounce);
        p.casing.position.set(p.eject.x+p.vx*travel,floorY,p.eject.z+p.vz*travel);
        const tumble=Math.min(a,t1+.24);
        spin.set(p.id+tumble*17,p.id+tumble*11,tumble*19);
        p.casing.rotation.set(spin.x,spin.y,spin.z); p.casing.scale.set(.021,.092,.021);
      }
    }
  }
  return { draw, dispose() {
    dodgeFX.dispose();
    mounted.removeFromParent(); particles.removeFromParent();
    for (const g of geometries) g.dispose(); for (const m of inks.values()) m.dispose();
  } };
}

