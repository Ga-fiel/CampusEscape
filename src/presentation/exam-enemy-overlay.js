import { isEngagedElite } from '../ui/exam-notebook.js';
// The rifts, warnings and elite plate present combat state; they never resolve damage.
import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from './render.js';

const clamp01 = n => Math.max(0,Math.min(1,n));
const ease = (n,a,b) => THREE.MathUtils.smoothstep(n,a,b);
const TAU = Math.PI*2;
const rand = n => {
  const s = Math.sin(n*12.9898+13.719)*43758.5453;
  return s-Math.floor(s);
};

function sheet(points) {
  const s=new THREE.Shape();
  s.moveTo(...points[0]);
  for(let i=1;i<points.length;i++) s.lineTo(...points[i]);
  s.closePath();
  return new THREE.ShapeGeometry(s);
}
const riftPoints=[
  [-.10,0],[-.56,.17],[-.84,.65],[-.71,1.02],[-.87,1.33],[-.66,1.94],
  [-.25,2.29],[.12,2.68],[.44,2.37],[.59,2.00],[.78,1.73],
  [.70,1.31],[.83,.95],[.64,.51],[.42,.23],[.26,-.05],
];

export function createExamEnemyEffects(scene,quiet) {
  const charcoal=makeInkMaterial({ink:INK.BLACK,fill:true,side:THREE.DoubleSide});
  const umber=makeInkMaterial({ink:INK.BLUE,shadeScale:0,shadeBias:.11,side:THREE.DoubleSide});
  const vermilion=makeInkMaterial({ink:INK.RED,fill:true,side:THREE.DoubleSide});
  const gilt=makeInkMaterial({ink:INK.ORANGE,fill:true,side:THREE.DoubleSide});
  const margin=makeInkMaterial({ink:INK.ORANGE,shadeScale:0,shadeBias:.26,side:THREE.DoubleSide});
  let riftKit, skillKit;
  const warnings=new Map();
  const add=(parent,g,m,x=0,y=0,z=0)=>{
    const q=new THREE.Mesh(g,m);
    q.position.set(x,y,z);
    parent.add(q);
    return q;
  };
  function createRift(parent,elite) {
    riftKit??={
      tear:sheet(riftPoints),
      splinter:sheet([[-.26,0],[-.10,-.33],[.17,-.20],[.26,.30],[.01,.36]]),
      lip:new THREE.TorusGeometry(1,.043,5,52).rotateX(-Math.PI/2),
      stain:new THREE.CircleGeometry(1,31).rotateX(-Math.PI/2),
    };
    const portal=new THREE.Group();
    portal.name='exam-void-breach';
    parent.add(portal);
    const fold=new THREE.Group();
    fold.position.z=.40;
    portal.add(fold);
    add(fold,riftKit.tear,elite?gilt:umber,0,.027,.04).scale.set(1.14,1.04,1);
    add(fold,riftKit.tear,charcoal,0,0,.02);
    add(fold,riftKit.tear,umber,.15,.05,.015).scale.set(.86,1.01,1);
    const plate=add(portal,riftKit.stain,charcoal,0,.015,0);
    const lip=add(portal,riftKit.lip,elite?gilt:umber,0,.035,0);
    const shards=Array.from({length:quiet ? 4 : 8},(_,i)=>add(portal,riftKit.splinter,i%3===0 ? (elite ? gilt : umber) : charcoal));
    portal.visible=false;
    return {
      draw(progress) {
        const p=clamp01(progress);
        portal.visible=p<1;
        if(!portal.visible) return;
        const opening=ease(p,0,.27), closing=1-ease(p,.61,1);
        const aperture=Math.max(.019,opening*closing);
        fold.scale.set(aperture*(elite?1.42:1.0),Math.max(.09,opening)*(elite?1.12:1),1);
        fold.rotation.z=quiet ? 0 : .09*(1-closing) - .08;
        const mouth=aperture*(elite?1.32:1.0);
        plate.scale.set(.95*mouth,1,.68*mouth);
        lip.scale.set((.96+.10*p)*mouth,1,(.71+.12*p)*mouth);
        plate.position.z=lip.position.z=.29;
        for(let i=0;i<shards.length;i++) {
          const q=shards[i], angle=i*2.39996;
          const k=(.7+rand(i+7))*.38*opening*(1-ease(p,.63,1));
          q.position.set(Math.cos(angle)*(.45+p*1.72),.23+rand(i+12)*1.31+p*.82,Math.sin(angle)*(.22+p*.87)+.5);
          q.rotation.set(quiet ? .1:angle+p*2.4,angle+p*3,quiet ? .18:angle-p*2);
          q.scale.set(k,k*(1+rand(i+3)*.53),1);
        }
      },
    };
  }

  function makeWarning(kind) {
    skillKit??={
      ring:new THREE.TorusGeometry(1,.022,5,72).rotateX(-Math.PI/2),
      block:new THREE.BoxGeometry(),
      wedge:sheet([[-.50,-.12],[0,.29],[.50,-.12],[.31,-.12],[0,.10],[-.31,-.12]]).rotateX(-Math.PI/2),
      stroke:sheet([[-.35,-.12],[-.31,-.47],[.25,-.48],[.49,-.14],[.39,.22],[.15,.38],[-.26,.42]]).rotateX(-Math.PI/2),
    };
    const g=new THREE.Group();
    g.name='exam-elite-'+kind;
    scene.add(g);
    const line=(m,w,h,d,x,y,z)=>{const j=add(g,skillKit.block,m,x,y,z);j.scale.set(w,h,d);return j;};
    const rim=add(g,skillKit.ring,vermilion,0,.078,0);
    const count=add(g,skillKit.ring,gilt,0,.082,0);
    const stamp=add(g,skillKit.stroke,gilt,0,.085,0);
    const grid=new THREE.Group();
    grid.name='exam-elite-strip';
    g.add(grid);
    const edge=[-1,1].map(sign=>line(kind==='charge'?gilt:vermilion,.10,.035,1, sign,.065,.50));
    const caps=[0,1].map(z=>line(vermilion,2,.035,.075,0,.066,z));
    const bars=Array.from({length:7},(_,i)=>{
      const j=add(grid,skillKit.wedge,i%3===0 ? gilt : vermilion,0,.083,0);
      j.rotation.y=Math.PI;
      return j;
    });
    const ridge=line(kind==='charge'?gilt:vermilion,2,.061,.17,0,.074,0);
    function stampPose(a,p,time){
      const R=a.radius??2;
      g.position.set(a.x,0,a.z);
      g.rotation.y=0;
      rim.scale.set(R,.95,R);
      count.scale.set(Math.max(.028,R*(1-p)),1,Math.max(.028,R*(1-p)));
      const press=(a.phase==='impact' ? .65 : .31)*R;
      stamp.scale.set(press,1,press);
      stamp.rotation.y=quiet ? 0 : time*.27;
    }
    function stripPose(a,p) {
      const dx=a.toX-a.fromX,dz=a.toZ-a.fromZ,len=Math.max(.05,Math.hypot(dx,dz));
      const width=a.width??1;
      g.position.set(a.fromX,0,a.fromZ);
      g.rotation.y=Math.atan2(dx,dz);
      edge.forEach((j,i)=>{
        j.position.set((2*i-1)*width,.065,len*.5);
        j.scale.set(.085,.037,len);
      });
      caps.forEach((j,i)=>{
        j.scale.set(width*2,.029,.070);
        j.position.z=i*len;
      });
      const activeCount=Math.max(2,Math.min(bars.length,Math.ceil(len/2.1)));
      for(let i=0;i<bars.length;i++){
        const n=(i+.5)/activeCount, j=bars[i];
        j.visible=i<activeCount;
        // Spacing is based on world length, never zoom or viewport pixels.
        j.scale.set(width*(a.kind==='rake'?1.82:1.32),1,Math.min(1.5,len/activeCount));
        j.position.z=n*len;
      }
      const laid=a.kind==='rake' && (a.pulse??0)>1 ? 1-p : p;
      ridge.position.z=len*(a.phase==='impact' ? laid : .11+.78*p);
      ridge.scale.x=width*2;
    }
    g.visible=false;
    return {
      root:g,
      draw(a,time) {
        const stampKind=a.kind==='stamp';
        const p=clamp01(a.progress??0);
        const warning=a.phase==='telegraph', impact=a.phase==='impact';
        g.visible=warning||impact;
        if(!g.visible) return;
        rim.visible=stamp.visible=stampKind;
        count.visible=stampKind&&warning;
        grid.visible=!stampKind;
        for(const j of edge)j.visible=!stampKind;
        for(const j of caps)j.visible=!stampKind;
        ridge.visible=!stampKind&&(impact||(!quiet&&p>.55));
        if(stampKind) stampPose(a,p,time);
        else stripPose(a,p);
        // Charcoal edge behind the red ink is simulated by contrasting gold,
        // not by full-screen flashes over the player's readable telegraphs.
        rim.material=impact ? gilt : vermilion;
        stamp.material=impact ? vermilion : margin;
      },
    };
  }
  return {
    createRift,
    draw(enemies,time) {
      for(const item of warnings.values())item.root.visible=false;
      for(const e of enemies){
        const a=e.eliteSkill;
        if(e.kind!=='backwall'||!a||a.phase==='recover'||e.hp<=0)continue;
        if(a.kind==='stamp' ? ![a.x,a.z].every(Number.isFinite)
          : ![a.fromX,a.fromZ,a.toX,a.toZ].every(Number.isFinite)) continue;
        const key=e.id+':'+a.kind;
        if(!warnings.has(key))warnings.set(key,makeWarning(a.kind));
        warnings.get(key).draw(a,time);
      }
    },
    dispose(alreadyOwned) {
      warnings.clear();
      // These materials may not be attached to any mesh if an elite was never
      // summoned. Stage releases any regular meshes/geometries after this call.
      for(const m of [charcoal,umber,vermilion,gilt,margin]) if(!alreadyOwned.has(m))m.dispose();
    },
  };
}

const HUD_CSS=`
#exam-elite-overlay { position:absolute; top:clamp(73px,15.7vh,154px); right:clamp(10px,2.46vw,45px);
  width:clamp(184px,22vw,304px); padding:8px 10px 8px 43px; z-index:2; box-sizing:border-box;
  pointer-events:none; color:#fcf0d5; background:linear-gradient(104deg,#322741,#170f26 72%);
  box-shadow:0 3px 16px #24152476; font-family:"Microsoft YaHei","PingFang SC",sans-serif;
  border:1px solid #b89159; border-left:1px solid #f6cd83; border-right:3px double #e2bd7b;
  border-radius:0 2px 10px 0; }
#exam-elite-overlay[hidden] { display:none }
#exam-elite-overlay::before { content:""; position:absolute; left:0; right:12%; top:-3px;
  height:2px; background:linear-gradient(90deg,#f5d696,#c48346 45%,transparent) }
#exam-elite-overlay .elite-sigil { position:absolute; left:8px; top:50%; width:23px; height:23px;
  transform:translateY(-50%) rotate(45deg); border:1px solid #d6ad6a; background:#413349;
  box-shadow:0 0 0 2px #211428,inset 0 0 0 2px #25172b; display:grid; place-items:center; }
#exam-elite-overlay .elite-sigil span { transform:rotate(-45deg); color:#f8dca0; font-size:13px; }
#exam-elite-overlay .elite-line { display:flex; align-items:baseline; justify-content:space-between; gap:6px; }
#exam-elite-overlay .elite-name { display:flex; align-items:baseline; gap:6px; min-width:0;
  font:700 14px/1.1 "Microsoft YaHei","PingFang SC",sans-serif; white-space:nowrap; }
#exam-elite-overlay .elite-rank { color:#e7bd7a; font-size:10px; letter-spacing:.08em; font-weight:500 }
#exam-elite-overlay .elite-count { color:#d6cbda; font:10px/1.1 "Microsoft YaHei",sans-serif; white-space:nowrap }
#exam-elite-overlay .elite-health { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); gap:2px;
  height:9px; padding:2px; border:1px solid #aa8b61; margin-top:5px; background:#26162f; }
#exam-elite-overlay .elite-part { position:relative; display:block; overflow:hidden; background:#4c384b; max-width:100%;
  clip-path:polygon(0 0,100% 0,88% 100%,0 100%); }
#exam-elite-overlay .elite-part span { position:absolute; inset:0; height:100%; transform-origin:left center }
#exam-elite-overlay .elite-debt { background:#e5b76e }
#exam-elite-overlay .elite-fill { background:linear-gradient(#e26868,#ae3147 70%); border-top:1px solid #ff9b8c }
#exam-elite-overlay .elite-readout { display:flex; justify-content:space-between; align-items:baseline; gap:5px;
  min-height:12px; margin-top:4px; color:#eee2dc; font-size:11px; font-variant-numeric:tabular-nums; line-height:1.05; }
#exam-elite-overlay .elite-action { color:#e9ce9f; white-space:nowrap }
#exam-elite-overlay.is-danger .elite-action { color:#ffb29c; font-weight:650; }
#exam-elite-overlay.is-danger .elite-sigil { border-color:#ffc383; box-shadow:0 0 9px #db574baa; background:#6a3041; }
@media (max-width:620px) {
  #exam-elite-overlay { right:2%; width:min(56vw,228px); top:20%; padding:6px 7px 6px 28px; }
  #exam-elite-overlay .elite-sigil { width:15px; height:15px; left:6px; }
  #exam-elite-overlay .elite-sigil span { font-size:10px; }
  #exam-elite-overlay .elite-rank { font-size:9px; }
  #exam-elite-overlay .elite-name { font-size:12px; gap:4px; }
  #exam-elite-overlay .elite-readout { font-size:10px; }
}
@media (max-height:540px) and (orientation:landscape) {
  #exam-elite-overlay { top:20%; }
}
`;
const SKILLS={
  stamp:['墨印蓄势！','墨印落下','提印收势'],
  rake:['两道墨波将至','墨波展开','收回卷页'],
  charge:['折卷将冲出！','冲过墨道','卷页散开'],
};
const isElite=e=>e.kind==='backwall'&&e.hp>0;

export function createExamEliteHud(renderer,camera,quiet) {
  const doc=renderer.renderer?.domElement?.ownerDocument??globalThis.document;
  const host=doc?.getElementById?.('exam');
  if(!doc?.createElement||typeof host?.appendChild!=='function')return {draw(){},dispose(){}};
  const css=doc.createElement('style');
  css.textContent=HUD_CSS;
  (doc.head??host).appendChild(css);
  const panel=doc.createElement('div');
  panel.id='exam-elite-overlay';
  panel.hidden=true;
  panel.setAttribute('role','group');
  panel.setAttribute('aria-label','后门老师精英状态');
  host.appendChild(panel);
  function node(tag,cls,parent,content='') {
    const el=doc.createElement(tag);
    el.className=cls;
    if(content)el.textContent=content;
    parent.appendChild(el);
    return el;
  }
  const sigil=node('div','elite-sigil',panel);
  sigil.setAttribute('aria-hidden','true');
  node('span','',sigil,'监');
  const title=node('div','elite-line',panel);
  const name=node('div','elite-name',title);
  node('span','elite-rank',name,'精英');
  node('span','',name,'后门老师');
  const count=node('span','elite-count',title);
  const health=node('div','elite-health',panel);
  health.setAttribute('role','progressbar');
  health.setAttribute('aria-label','后门老师生命值');
  const sections=Array.from({length:6},()=>{
    const box=node('span','elite-part',health);
    return {debt:node('span','elite-debt',box),fill:node('span','elite-fill',box)};
  });
  const lower=node('div','elite-readout',panel);
  const numbers=node('span','elite-number',lower);
  const action=node('span','elite-action',lower);
  action.setAttribute('aria-live','polite');
  const tracking=new Map();
  const point=new THREE.Vector3();
  let lastTime, healthLabel='', skillLabel='', countLabel='';
  function facing(e) {
    point.set(e.x,1.2,e.z).applyMatrix4(camera.matrixWorldInverse);
    if(point.z>=-.15)return false;
    point.applyMatrix4(camera.projectionMatrix);
    return Math.abs(point.x)<1.04 && Math.abs(point.y)<1.05;
  }
  function draw(s,time) {
    const dt=Number.isFinite(lastTime)?Math.max(0,Math.min(.12,time-lastTime)):0;
    lastTime=time;
    if(s.phase!=='fight') {
      panel.hidden=true;
      return;
    }
    const elites=(s.enemies??[]).filter(isElite);
    const ids=new Set(elites.map(e=>e.id));
    for(const id of tracking.keys()) if(!ids.has(id))tracking.delete(id);
    if(!elites.length) {
      panel.hidden=true;
      return;
    }
    camera.updateMatrixWorld();
    let selected=elites.find(e=>e.id===s.aimTarget?.id && isEngagedElite(e,s,true));
    let near=Infinity, nearest, latest=-Infinity, recent;
    for(const e of elites){
      const ratio=clamp01(e.hp/Math.max(1,e.maxHp??e.hp));
      let memo=tracking.get(e.id);
      if(!memo) {
        memo={hp:e.hp,lag:ratio,damageAt:-Infinity};
        tracking.set(e.id,memo);
      }
      if(memo.hp>e.hp) {
        memo.lag=Math.max(memo.lag,clamp01(memo.hp/Math.max(1,e.maxHp??memo.hp)));
        memo.damageAt=time;
      }
      memo.hp=e.hp;
      memo.lag=quiet ? ratio : time-memo.damageAt>.19
        ? ratio+(Math.max(ratio,memo.lag)-ratio)*Math.exp(-dt*5.5) : Math.max(ratio,memo.lag);
      if(time-memo.damageAt<1.3 && memo.damageAt>latest){
        latest=memo.damageAt;
        recent=e;
      }
      const dx=s.x-e.x,dz=s.z-e.z;
      const visible=facing(e);
      if(!isEngagedElite(e,s,visible,time-memo.damageAt<1.3))continue;
      const distance=dx*dx+dz*dz+(visible?0:625);
      if(distance<near){near=distance;nearest=e;}
    }
    selected??=recent??nearest;
    if(!selected){panel.hidden=true;return;}
    const value=clamp01(selected.hp/Math.max(1,selected.maxHp??selected.hp));
    const memo=tracking.get(selected.id);
    panel.hidden=false;
    sections.forEach(({fill,debt},i)=>{
      fill.style.transform='scaleX('+clamp01(value*6-i).toFixed(4)+')';
      debt.style.transform='scaleX('+clamp01(memo.lag*6-i).toFixed(4)+')';
    });
    const n=elites.length>1 ? '×'+elites.length : '';
    if(countLabel!==n){countLabel=n;count.textContent=n;}
    const hp=Math.ceil(selected.hp), maxHp=Math.ceil(selected.maxHp??selected.hp);
    const label=hp+' / '+maxHp;
    if(healthLabel!==label) {
      healthLabel=label;
      numbers.textContent=label;
      health.setAttribute('aria-valuemin','0');
      health.setAttribute('aria-valuemax',String(maxHp));
      health.setAttribute('aria-valuenow',String(hp));
    }
    const a=selected.eliteSkill;
    panel.classList.toggle('is-danger',a?.phase==='telegraph'||a?.phase==='impact');
    const words=SKILLS[a?.kind];
    const state=(selected.spawnProgress??1)<1?'正从裂口现身':words
      ? words[a.phase==='impact'?1:a.phase==='recover'?2:0]
      : selected.id===s.aimTarget?.id?'准星锁定':facing(selected)?'巡场中':'暂在视野外';
    if(skillLabel!==state){skillLabel=state;action.textContent=state;}
  }
  return {
    draw,
    dispose(){ panel.remove();css.remove();tracking.clear(); },
  };
}
