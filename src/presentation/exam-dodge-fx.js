import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from './render.js';
import { EXAM_DODGE } from '../sequences/exam-arena.js';

const tau=Math.PI*2;
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const fit=(a,b,x)=>a+(b-a)*x;

export function createExamDodgeFX(scene,camera) {
  const quiet=!!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const inkBlue=makeInkMaterial({ink:INK.BLUE,fill:true,side:THREE.DoubleSide});
  const inkDark=makeInkMaterial({ink:INK.BLACK,fill:true,side:THREE.DoubleSide});
  const inkGold=makeInkMaterial({ink:INK.ORANGE,fill:true,side:THREE.DoubleSide});
  const streak=new THREE.BufferGeometry();
  streak.setAttribute('position',new THREE.Float32BufferAttribute([-.13,0,0,0,-.5,0,.13,0,0,  -.13,0,0,.13,0,0,0,.5,.035],3));
  streak.computeVertexNormals();
  const edge=new THREE.Group(), world=new THREE.Group();
  edge.name='exam-air-slashed'; world.name='exam-dodge-wake';
  camera.add(edge); scene.add(world);
  const trails=Array.from({length:quiet?0:20},(_,i)=>{
    const m=new THREE.Mesh(streak,i%5===0?inkGold:i%2===0?inkDark:inkBlue);
    edge.add(m); return m;
  });
  const scraps=Array.from({length:quiet?0:27},(_,i)=>{
    const m=new THREE.Mesh(streak,i%6===0?inkGold:i%3===0?inkDark:inkBlue);
    world.add(m); return m;
  });
  const rings=Array.from({length:quiet?1:2},()=> {
    const m=new THREE.Mesh(new THREE.TorusGeometry(1,.033,5,34,1.28),inkGold);
    world.add(m); return m;
  });
  let x0=0,z0=0,dy=0,dx=0,dz=0, age=1, wasDodging=false, lastTime=NaN;
  const life=.46;
  function draw(s,t) {
    const dt=Number.isFinite(lastTime)?clamp(t-lastTime,0,.05):1/60;
    lastTime=t;
    const dodging=s.phase==='fight'&&s.dodgeTime>0;
    if(dodging&&!wasDodging){
      x0=s.x; z0=s.z; dy=s.y||0; dx=s.dodgeX||0; dz=s.dodgeZ||-1;
      if(s.dodgeZ===0) dz=0;
      age=0;
    } else age+=dt;
    wasDodging=dodging;
    edge.visible=s.phase==='fight'&&!quiet&&age<.33;
    world.visible=s.phase==='fight'&&age<life;
    if (s.phase!=='fight') age=1;
    if(!world.visible)return;
    const wave=clamp(age/life,0,1), fade=Math.sin(Math.PI*wave)*(1-wave*.43);
    const viewW=Math.tan(camera.fov*Math.PI/360)*camera.aspect;
    const viewH=Math.tan(camera.fov*Math.PI/360);
    const across=dx*Math.cos(s.yaw||0)-dz*Math.sin(s.yaw||0);
    if (edge.visible) for(let i=0;i<trails.length;i++) {
      const m=trails[i];
      const a=(i*2.39996)%tau;
      const band=.73+((i*19)%11)*.037;
      const k=clamp(age/.33,0,1), fadeOut=Math.sin(k*Math.PI)*(1-k*.35);
      const depth=.75+i%4*.075,z=-depth;
      const x=(Math.cos(a)*band*fit(.88,1.24,k)+across*.11*(1-k))*viewW*depth;
      const y=Math.sin(a)*band*fit(.88,1.25,k)*viewH*depth;
      m.position.set(x,y,z);
      m.rotation.set(.22,0,-Math.atan2(x,y));
      m.scale.set(.056+fadeOut*.076,fadeOut*(.22+(i%5)*.047),.09);
    }
    for(let i=0;i<scraps.length;i++){
      const m=scraps[i], ratio=(i%12)/11;
      const sign=i%2?1:-1;
      const q=ratio * EXAM_DODGE.distance*.79*wave;
      const side=sign*(.18+(i%7)*.098+wave*.45);
      m.position.set(x0+dx*q+dz*side,dy*.56+.16+(i%4)*.13+wave*.44,z0+dz*q-dx*side);
      m.rotation.set(dz * 1.46,ratio*tau,-dx*1.24+sign*.25);
      m.scale.setScalar(fade*(.34+(i%6)*.15));
    }
    for(let i=0;i<rings.length;i++) {
      const m=rings[i], a=Math.atan2(dx,dz), r=.48+wave*(1.87+i*.19);
      m.position.set(x0+dx*(.75+i*.69)*wave,.09+dy*.41,z0+dz*(.75+i*.69)*wave);
      m.rotation.set(-Math.PI/2,0,-a+i*Math.PI);
      m.scale.set(r,r,Math.max(.04,(1-wave)*.55));
      m.visible=quiet?wave<.35:wave<.8;
    }
  }
  return {draw,dispose(){
    edge.removeFromParent();world.removeFromParent();
    streak.dispose(); for(const m of rings)m.geometry.dispose();
    inkBlue.dispose();inkDark.dispose();inkGold.dispose();
  }};
}

