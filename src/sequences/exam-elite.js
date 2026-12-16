import { EXAM_ARENA as A } from './exam-arena.js';

const clamp = (x,lo,hi) => Math.min(hi,Math.max(lo,x));
const MOVES = [
  {kind:'stamp', duration:1.05, damage:20, groundOnly:true, recover:.88},
  {kind:'rake', duration:.74, damage:15, groundOnly:true, recover:1.02},
  {kind:'charge', duration:1.08, damage:24, groundOnly:false, recover:1.38},
];
const moveOf = kind => MOVES.find(m=>m.kind===kind);
const easeOut = t => 1 - (1-t)**2;

function lineTarget(skill,e,p) {
  const dx=p.x-e.x, dz=p.z-e.z, d=Math.hypot(dx,dz);
  const ux = d > .001 ? dx/d : Math.sin(e.facing||0);
  const uz = d > .001 ? dz/d : Math.cos(e.facing||0);
  e.facing=Math.atan2(ux,uz);
  const max=skill.kind==='charge'?9.2:6.8;
  const reach=skill.kind==='charge'?Math.min(max,Math.max(2,d+1.55)):max;
  const x=e.x+ux*reach, z=e.z+uz*reach;
  skill.fromX=e.x; skill.fromZ=e.z;
  // Phase-one paper shades can start in front of the player's walkable strip.
  skill.toX=clamp(x,A.minX+.25,A.maxX-.25);
  skill.toZ=clamp(z,Math.min(2,A.minZ),A.maxZ-.25);
  skill.x=skill.toX; skill.z=skill.toZ;
}

function start(e,p,m,pulse=0) {
  e.eliteSkill={kind:m.kind,phase:'telegraph',progress:0,time:0,pulse,
    x:p.x,z:p.z,radius:2.35,fromX:e.x,fromZ:e.z,toX:p.x,toZ:p.z,width:m.kind==='charge'?1.3:1.42,
    lockAt:m.kind==='stamp'?.31:m.kind==='charge'?.39:.18, didHit:false};
  e.move=0; e.windup=0;
  if(m.kind!=='stamp') lineTarget(e.eliteSkill,e,p);
}

export function examEliteThreatContains(h,x,z,fromT=0,toT=1) {
  if(h.kind==='stamp') return Math.hypot(x-h.x,z-h.z)<=h.radius;
  const vx=h.toX-h.fromX, vz=h.toZ-h.fromZ;
  const d2=vx*vx+vz*vz;
  if(d2<1e-7) return Math.hypot(x-h.fromX,z-h.fromZ)<=h.width;
  const t=((x-h.fromX)*vx+(z-h.fromZ)*vz)/d2;
  if(t<fromT || t>toT) return false;
  const dist=Math.abs((x-h.fromX)*vz-(z-h.fromZ)*vx)/Math.sqrt(d2);
  return dist<=h.width;
}

export function updateExamElite(e,p,dt) {
  const skill=e.eliteSkill;
  const range=Math.hypot(p.x-e.x,p.z-e.z);
  if(!skill) {
    e.cooldown=Math.max(0,(e.cooldown||0)-dt);
    e.windup=0;
    if(range>.001) e.facing=Math.atan2(p.x-e.x,p.z-e.z);
    if(range>2.25) {
      const pace=Math.min(range-2.1,(range>7?3.25:1.75)*dt);
      e.x+=(p.x-e.x)*pace/range; e.z+=(p.z-e.z)*pace/range;
      e.move=1;
    } else e.move=0;
    if(!e.cooldown && range<=7.3) {
      const ordinal=e.eliteSequence||0;
      e.eliteSequence=ordinal+1;
      start(e,p,MOVES[ordinal%MOVES.length]);
    }
    return null;
  }
  const m=moveOf(skill.kind);
  e.move=0;
  if(skill.phase==='telegraph') {
    skill.time+=dt;
    if(skill.time<=skill.lockAt) {
      if(skill.kind==='stamp') {
        const d=Math.hypot(p.x-e.x,p.z-e.z)||1, r=Math.min(4.1,d)/d;
        skill.x=e.x+(p.x-e.x)*r; skill.z=e.z+(p.z-e.z)*r;
        e.facing=Math.atan2(p.x-e.x,p.z-e.z);
      } else lineTarget(skill,e,p);
    }
    skill.progress=clamp(skill.time/(m.duration-(skill.pulse?.09:0)),0,1);
    e.windup=skill.progress;
    if(skill.progress<1) return null;
    skill.phase='impact'; skill.time=0; skill.progress=0; e.windup=1;
    if(skill.kind==='charge') return null;
    return examEliteThreatContains(skill,p.x,p.z) ? {damage:m.damage,groundOnly:m.groundOnly,x:skill.x,z:skill.z} : null;
  }
  if(skill.phase==='impact') {
    const travel=skill.kind==='charge'?.29:.18;
    const old=skill.progress;
    skill.time+=dt;
    skill.progress=clamp(skill.time/travel,0,1);
    let hit=null;
    if(skill.kind==='charge') {
      const before=easeOut(old), after=easeOut(skill.progress);
      const dx=skill.toX-skill.fromX,dz=skill.toZ-skill.fromZ;
      e.x=skill.fromX+dx*after; e.z=skill.fromZ+dz*after;
      e.move=1.35;
      if(!skill.didHit && examEliteThreatContains(skill,p.x,p.z,Math.max(0,before-.08),Math.min(1,after+.08))){
        skill.didHit=true; hit={damage:m.damage,groundOnly:false,x:e.x,z:e.z};
      }
    }
    if(skill.progress>=1){
      skill.phase='recover'; skill.progress=0; skill.time=0; e.windup=0; e.move=0;
    }
    return hit;
  }
  e.windup=0;
  skill.time+=dt;
  const pause=skill.kind==='rake'&&!skill.pulse?.37:m.recover;
  skill.progress=clamp(skill.time/pause,0,1);
  if(skill.progress>=1){
    if(skill.kind==='rake'&&!skill.pulse) start(e,p,m,1);
    else { e.eliteSkill=null; e.cooldown=skill.kind==='charge'?.72:.62; }
  }
  return null;
}

