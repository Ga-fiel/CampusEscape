import test from 'node:test';
import assert from 'node:assert/strict';
import { examEliteThreatContains, updateExamElite } from '../src/sequences/exam-elite.js';

test('an elite alternates a fixed stamp, two separate sweeps, and one traversing charge', () => {
  const p={x:0,y:0,z:8}, e={x:0,z:5,eliteSkill:null,cooldown:0};
  const impacts=[];
  let oldest=null, lockedCenter;
  for(let i=0;i<500;i++) {
    const x=e.x, z=e.z;
    const hit=updateExamElite(e,p,.02);
    const h=e.eliteSkill;
    if(h?.kind==='stamp' && h.time>h.lockAt && h.phase==='telegraph'){
      lockedCenter ??= [h.x,h.z];
      assert.deepEqual([h.x,h.z],lockedCenter);
    }
    if(hit) impacts.push([h.kind,h.pulse,hit.damage,hit.groundOnly]);
    if(h?.kind==='charge'&&Math.hypot(e.x-x,e.z-z)>.15) oldest=h;
    if(impacts.length===4) break;
  }
  assert.deepEqual(impacts,[['stamp',0,20,true],['rake',0,15,true],['rake',1,15,true],['charge',0,24,false]]);
  assert.ok(oldest);
  assert.equal(examEliteThreatContains(oldest,4,8),false);
  assert.equal(examEliteThreatContains(oldest,0,8),true);
});

