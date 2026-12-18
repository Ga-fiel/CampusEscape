const clamp = x => Math.min(1, Math.max(0, x));
const smooth = (a, b, t) => { const q = clamp((t - a)/(b - a)); return q*q*(3-2*q); };

export const EXAM_FINISHER_LIFT_DURATION = 1.86;
export const EXAM_RESCUE_DURATION = 25.70;
export const EXAM_DHARMA_SCALE = 10;
export const EXAM_RESCUE_BEATS = Object.freeze({
  reveal: 1.25, releaseHit: 2.78,
  combo: Object.freeze([4.38, 5.67, 7.24, 8.78, 10.03, 11.87]),
  dharmaStart: 13.45, finalLineStart: 14.50, finalLineEnd: 23.85, palmImpact: 23.45,
});
export const counterWindows = Object.freeze([
  { direction:'front', side:1, angle:0,   ready:4.48, slashStart:4.65, slash:4.94,  follow:5.03,stop:5.14,searchEnd:5.28, travel:.133, turn:0, power:1 },
  { direction:'back',  side:1, angle:Math.PI, ready:5.78,slashStart:6.13,slash:6.35,follow:6.48,stop:6.55,searchEnd:6.86,travel:.170,turn:-Math.PI+.83,power:1 },
  { direction:'left',  side:-1,angle:-Math.PI/2,ready:7.33,slashStart:7.53,slash:7.76,follow:7.88,stop:8.01,searchEnd:8.30,travel:.126,turn:.24,power:1 },
  { direction:'top',   side:-1,angle:0,   ready:8.87,slashStart:9.07,slash:9.30,follow:9.40,stop:9.49,searchEnd:9.61,travel:-.080,turn:0,power:1 },
  { direction:'right', side:1,angle:Math.PI/2,ready:10.13,slashStart:10.35,slash:10.57,follow:10.71,stop:10.87,searchEnd:11.34,travel:.132,turn:-.24,power:1 },
  { direction:'front', side:1,angle:0,   ready:11.96,slashStart:12.12,slash:12.28,follow:12.34,stop:12.43,searchEnd:12.66,travel:.068,turn:0,power:.53 },
].map(Object.freeze));

export const nightmareMonologue = Object.freeze([
  { start:EXAM_RESCUE_BEATS.finalLineStart, end:17.48, text:'是你....' },
  { start:17.48, end:20.50, text:'哈哈，好啊' },
  { start:20.50, end:EXAM_RESCUE_BEATS.finalLineEnd, text:'那恭喜你了' },
].map(Object.freeze));

export const strikes = Object.freeze([3.85,5.32,6.91,8.40,9.64,11.43].map((start,i)=>{
  const w=counterWindows[i];
  return Object.freeze({ direction:w.direction, side:w.direction==='left'||w.direction==='right'?w.side:0,
    angle:w.angle, start, hit:EXAM_RESCUE_BEATS.combo[i], end:w.searchEnd,
    counter:true,counterAt:w.slash,counterEnd:w.searchEnd });
}));

// One path for the entire exchange: a cut's final weight and heading do not reset
// between edits. Values are forward/lateral arena offsets in units of boss height.
const travelingPoses = [
  [4.40,0,0,0],
  [4.93,.13,-.085,.12],[5.32,.115,-.12,.33],[5.67,.09,-.15,.58],
  [6.13,-.07,-.11,-2.19],[6.35,-.13,-.03,-2.31],[6.75,-.12,.035,-1.91],
  [7.24,-.11,.008,-1.34],[7.76,-.061,-.12,.31],[8.26,-.065,-.16,.49],
  [8.78,-.043,-.14,.34],[9.30,-.131,-.10,.22],[9.61,-.151,-.081,.13],
  [10.03,-.125,-.035,-.16],[10.57,-.086,.114,-.48],[11.2,-.083,.146,-.46],
  [11.87,-.036,.124,-.24],[12.28,.045,.128,-.12],[12.65,.079,.093,-.31],
  [13.22,.048,.063,-.29],
];
function rootAt(t) {
  const i=travelingPoses.findIndex(p=>t<p[0]);
  if(i===0) return { rootLong:0,rootLat:0,turn:0 };
  if(i<0) { const [,rootLong,rootLat,turn]=travelingPoses.at(-1);return {rootLong,rootLat,turn}; }
  const [t0,x0,z0,y0]=travelingPoses[i-1], [t1,x1,z1,y1]=travelingPoses[i];
  const u=smooth(t0,t1,t);
  const da=Math.atan2(Math.sin(y1-y0),Math.cos(y1-y0));
  // Avoid crossing the 0-angle seam the long way when reversing into a backhand.
  return {rootLong:x0+(x1-x0)*u,rootLat:z0+(z1-z0)*u,turn:y0+da*u};
}

export function examCinematicBoss(s) {
  const t = s.clock ?? 0;
  if (s.phase === 'finisher') return {
    lift: smooth(.08,1.2,t), release: 0, stagger: 0, staggerSide: 0, counter: 0, counterSide: 0, collapse: 0,
  };
  if (s.phase !== 'rescue') return null;
  const hold = s.rescueReason === 'finisher' || s.rescueReason === 'last-stand';
  const release = smooth(EXAM_RESCUE_BEATS.releaseHit,3.42,t);
  let stagger = smooth(2.76,2.87,t)*(1-smooth(2.89,3.35,t)), staggerSide = -1;
  const last = strikes.findLast(event => t >= event.hit);
  if (last && t < last.hit+.49) {
    stagger = smooth(last.hit,last.hit+.075,t)*(1-smooth(last.hit+.12,last.hit+.28,t));
    staggerSide = last.side || (last.direction === 'back' ? 1 : -1);
  }
  const active = counterWindows.find(beat => t >= beat.ready && t < beat.searchEnd);
  const counterSide = active?.side ?? 0;
  const counter = active ? active.power*smooth(active.ready,active.slashStart,t)*(1-smooth(active.follow,active.stop,t)) : 0;
  const counterWindup = active ? active.power*smooth(active.ready,active.slashStart,t)*(1-smooth(active.slashStart,active.slash,t)) : 0;
  const counterProgress = active ? smooth(active.slashStart,active.follow,t) : 0;
  const search = active ? active.power*smooth(active.follow,active.stop+.035,t)*(1-smooth(active.searchEnd-.09,active.searchEnd,t)) : 0;
  const checkOtherSide = active ? smooth(active.stop,active.searchEnd-.11,t) : 0;
  const stepTravel = active ? smooth(active.ready,active.follow,t) : 0;
  const returnWeight = active ? 1-smooth(active.follow,active.searchEnd,t) : 0;
  const carryIndex=counterWindows.findLastIndex(beat=>t>=beat.follow);
  const priorCut=counterWindows[carryIndex], upcoming=counterWindows[carryIndex+1];
  const carry=priorCut ? priorCut.power*.58*smooth(priorCut.follow,priorCut.stop+.06,t)
    *(1-(upcoming ? smooth(upcoming.ready-.05,upcoming.slashStart+.065,t) : smooth(12.42,13.02,t))) : 0;
  const speaking = nightmareMonologue.find(cue => t >= cue.start && t < cue.end);
  const headTurn = active ? active.side*((active.direction==='back'||active.direction==='front'?.32:.72)*counter
     + search*(1-2*checkOtherSide)*.86) : 0;
  return {
    lift: hold ? 1-release : 0, release, stagger, staggerSide, counter, counterSide,
    counterWindup,counterProgress,counterDirection:active?.direction,search,searchSide:counterSide,headTurn,
    ...rootAt(t),step:active ? active.power*smooth(active.ready,active.slashStart,t)*returnWeight : 0,
    carry,carrySide:priorCut?.side??0,carryProgress:priorCut?.direction==='top'?.95:1,carryDirection:priorCut?.direction,
    stepTravel,stepSide:counterSide,stepOffset:(active?.travel??0)*stepTravel*returnWeight,
    stepAngle:active?.angle??0,
    kneel:smooth(12.39,13.18,t),lookUp:smooth(13.52,15.04,t),
    lineTime:speaking?t-speaking.start:undefined,
    collapse:smooth(EXAM_RESCUE_BEATS.palmImpact,EXAM_RESCUE_BEATS.palmImpact+.37,t),
  };
}
