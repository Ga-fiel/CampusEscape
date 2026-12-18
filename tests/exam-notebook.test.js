import test from 'node:test';
import assert from 'node:assert/strict';
import { combatMessage, ammoLabel, isEngagedElite, updateMessageLane } from '../src/ui/exam-notebook.js';
import { createHeadlessGame } from '../src/app/headless.js';

test('the central lane shows one highest-priority message and never fades an active danger', () => {
  const all={danger:'离开红圈',notice:'护盾',thought:'先击退',banter:'梦魇：来迟了'};
  const node={style:{},setAttribute(name,value){this[name]=value;}};
  updateMessageLane(node,combatMessage(all),0.01);
  assert.equal(node.textContent,'离开红圈');
  assert.equal(node.style.opacity,'1');
  assert.equal(node['data-tone'],'danger');
  assert.equal(combatMessage({...all,danger:'',notice:''}).text,'先击退');
  assert.equal(combatMessage({banter:all.banter}).text,all.banter);
  updateMessageLane(node,combatMessage({thought:'心声'}),0.1);
  assert.equal(node.style.opacity,'0.2');
  updateMessageLane(node,combatMessage({}));
  assert.equal(node.textContent,'');
});

test('the weapon slot distinguishes a pen, a loaded magazine and a reload without counting down the reserve',()=>{
  assert.equal(ammoLabel(null,0),'');
  assert.equal(ammoLabel(24,0),'24 / ∞ · R 换弹');
  assert.equal(ammoLabel(0,1.2),'0 / ∞ · 换弹中');
});
test('elite plate appears only while seen nearby, aimed at, recently hit, or telegraphing',()=>{
  const e={id:'e5',kind:'backwall',hp:30,x:5,z:20,eliteSkill:null};
  const s={x:0,z:0};
  assert.equal(isEngagedElite(e,s,true),false);
  assert.equal(isEngagedElite(e,{...s,aimTarget:{id:'e5'}},true),true);
  assert.equal(isEngagedElite({...e,z:0},s,false),false);
  assert.equal(isEngagedElite({...e,z:0},s,true),true);
  assert.equal(isEngagedElite(e,s,false,true),true);
  assert.equal(isEngagedElite({...e,eliteSkill:{phase:'telegraph'}},s,false),true);
  assert.equal(isEngagedElite({...e,spawnProtected:true},s,true,true),false);
});
test('first fight leaves the center quiet until the first shadow finishes appearing',()=>{
  const game=createHeadlessGame({search:'?boss',seed:42});game.start();
  let sawRift=false, sawThought=false;
  for(let i=0;i<240;i++){
    const s=game.step(.05,{}).exam;
    if(s?.phase!=='fight') continue;
    const msg=game.document.getElementById('exam-warn').textContent;
    if(!s.enemies.length || s.enemies[0].spawnProtected){
      assert.equal(msg,'');
      if(s.enemies.length)sawRift=true;
    } else {assert.match(msg,/击退/);sawThought=true;break;}
  }
  assert.ok(sawRift && sawThought);
});

