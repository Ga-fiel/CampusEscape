import * as THREE from '../../vendor/three/three.module.js';
import { mergeGeometries } from '../../vendor/three/addons/utils/BufferGeometryUtils.js';
import { INK, makeInkMaterial } from '../presentation/render.js';

const SIDES = [-1, 1];
const ease = (value, lo = 0, hi = 1) => THREE.MathUtils.smoothstep(value, lo, hi);
const dimensions = {
  teacher:  { hip:.79, shoulder:.556, head:.60, width:.165, upper:.28, reach:.253, leg:.068 },
  director: { hip:.86, shoulder:.56,  head:.64, width:.221, upper:.29, reach:.229, leg:.076 },
  guard:    { hip:.65, shoulder:.54,  head:.66, width:.256, upper:.252,reach:.223, leg:.103 },
  backwall: { hip:.99, shoulder:.606, head:.704,width:.232, upper:.337,reach:.318, leg:.087 },
};

function colors() {
  const fill = ink => makeInkMaterial({ink,fill:true});
  return {
    coal:fill(INK.BLACK), blue:fill(INK.BLUE), red:fill(INK.RED), gold:fill(INK.ORANGE),
    white:makeInkMaterial({ink:INK.BLUE,shadeScale:.44,shadeBias:.61}),
    grey:makeInkMaterial({ink:INK.BLACK,shadeScale:.72,shadeBias:.11}),
    soft:makeInkMaterial({ink:INK.BLUE,shadeScale:.78,shadeBias:.13}),
  };
}
function group(parent,name,x=0,y=0,z=0) {
  const item=new THREE.Group();
  item.name=name; item.position.set(x,y,z);
  parent.add(item); return item;
}
function mesh(parent,m,g,x=0,y=0,z=0) {
  const item=new THREE.Mesh(g,m);
  item.position.set(x,y,z); parent.add(item); return item;
}
function box(parent,m,x,y,z,w,h,d) {
  return mesh(parent,m,new THREE.BoxGeometry(w,h,d),x,y,z);
}
function stem(parent,m,x,y,z,upper,lower,length,depth=1) {
  const item=mesh(parent,m,new THREE.CylinderGeometry(upper,lower,length,8),x,y,z);
  item.scale.z=depth;
  return item;
}
function disc(parent,m,x,y,z,r,depth,num=14) {
  const item=mesh(parent,m,new THREE.CylinderGeometry(r,r,depth,num),x,y,z);
  item.rotation.x=Math.PI*.5;
  return item;
}
function page(parent,m,points,z,depth=.016) {
  const shape = new THREE.Shape(points.map(([x,y])=>new THREE.Vector2(x,y)));
  return mesh(parent,m,new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false}),0,0,z);
}
function stroke(parent,m,x,y,z,dx,dy,w=.012) {
  const item=box(parent,m,x+dx*.5,y+dy*.5,z,w,Math.hypot(dx,dy),.008);
  item.rotation.z=-Math.atan2(dx,dy);
  return item;
}
function bake(root) {
  const frames=[];
  root.traverse(item=>{ if (item.isGroup) frames.push(item); });
  for (const frame of frames) {
    const byColor=new Map();
    for(const item of frame.children) {
      if(!item.isMesh) continue;
      if(!byColor.has(item.material)) byColor.set(item.material,[]);
      byColor.get(item.material).push(item);
    }
    for(const [material,parts] of byColor) {
      if(parts.length<2) continue;
      const geometries=parts.map(part=>{
        const geo=part.geometry.index?part.geometry.toNonIndexed():part.geometry.clone();
        part.updateMatrix();
        return geo.applyMatrix4(part.matrix);
      });
      const combined=mergeGeometries(geometries);
      for(const g of geometries) g.dispose();
      if(!combined) continue;
      for(const part of parts) { frame.remove(part); part.geometry.dispose(); }
      mesh(frame,material,combined);
    }
  }
}

function makeRig(root, m, type) {
  const { hip, shoulder, head, width, upper, reach, leg }=dimensions[type];
  const core = group(root,'walking-silhouette');
  const torso = group(core,'torso',0,hip);
  const face = group(torso,'exam-mask',0,head);
  const hips = group(core,'trouser-root',0,hip);
  box(hips,m.coal,0,-.01,0,width*1.47,.16,.202);
  const uniform=type==='teacher'?m.soft:type==='director'?m.blue:type==='guard'?m.grey:m.coal;
  const jointLen=(hip-.081)*.5;
  const arms = SIDES.map(side=>{
    const arm=group(torso,'shoulder',width*side,shoulder);
    const fore=group(arm,'elbow',0,-upper);
    const hand=group(fore,'wrist',0,-reach+.047,-.017);
    stem(arm,uniform,0,-upper*.45,0,leg*.96,leg*.72,upper*1.14,1);
    stem(fore,uniform,0,-reach*.42,.009,leg*.74,leg*.58,reach*1.01,1);
    stem(fore,m.white,0,-reach+.06,0,leg*.63,leg*.65,.041,1);
    box(hand,m.coal,0,-.03,-.004,leg*1.11,.101,.091);
    return {side,arm,fore,hand};
  });
  const legs=SIDES.map(side=>{
    const thigh=group(hips,'hip',side*(width*.46+.012));
    const shin=group(thigh,'knee',0,-jointLen);
    stem(thigh,m.coal,0,-jointLen*.49,.006,leg,leg*.80,jointLen*1.075,1.08);
    stem(shin,m.coal,0,-jointLen*.41,0,leg*.82,leg*.69,jointLen*1.05,1);
    box(shin,m.coal,0,-jointLen-.028,-.039,leg*1.87,.103,.227);
    box(shin,m.white,0,-jointLen-.065,-.042,leg*1.88,.022,.231);
    return {side,thigh,shin};
  });
  return { core, torso, face, arms, legs };
}

function invigilator(r, m) {
  const {torso,face,arms}=r;
  stem(torso,m.soft,0,.28,.022,.151,.162,.574,.78);
  page(torso,m.white,[[-.164,.502],[-.063,.579],[.033,.474],[.132,.566],[.155,.501],
    [.116,.055],[.030,.037],[-.091,.094],[-.159,.070]],-.121,.032);
  stroke(torso,m.blue,-.091,.108,-.13,.012,.247);
  stroke(torso,m.blue,.108,.167,-.13,-.013,.244);
  stem(torso,m.coal,0,.591,0,.050,.050,.103,.96);
  page(face,m.coal,[[-.137,.181],[-.096,.311],[-.033,.344],[.100,.287],[.119,.168],[.067,.047],[-.095,.050]],-.071,.136);
  page(face,m.white,[[-.087,.258],[.050,.240],[.087,.176],[.058,.087],[.001,.045],[-.056,.074],[-.105,.145]],-.103,.043);
  stroke(face,m.coal,-.072,.161,-.108,.044,-.011,.022);
  stroke(face,m.coal,.021,.153,-.108,.043,.015,.018);
  stroke(face,m.red,-.027,.090,-.108,.056,.005,.011);
  const bundle=group(arms[0].hand,'stack-of-exam-papers',-.039,-.037,-.048);
  bundle.rotation.set(.28,-.17,.31);
  for(let i=0;i<3;i++) {
    box(bundle,i===1?m.soft:m.white,.034*i,.033*i,.016*i,.277,.332,.029);
  }
  for(let i=0;i<4;i++) stroke(bundle,m.blue,-.08,.026-i*.041,-.023,.166,0,.010);
  stroke(bundle,m.red,.041,.087,-.024,-.025,-.099,.015);
}

function timeSupervisor(r,m) {
  const {torso,face}=r;
  stem(torso,m.blue,0,.264,.008,.222,.146,.56,.75);
  page(torso,m.coal,[[-.302,.475],[-.216,.577],[-.138,.576],[-.04,.421],[.056,.413],
    [.148,.576],[.240,.550],[.312,.469],[.180,.353],[.113,.101],[-.143,.105],[-.186,.326]],-.087,.095);
  page(torso,m.white,[[-.115,.323],[.099,.339],[.104,.111],[-.107,.111]],-.128);
  for(let i=0;i<4;i++) stroke(torso,m.blue,-.083,.159+i*.039,-.134,.161,.008);
  stroke(torso,m.red,-.041,.126,-.134,0,.189,.017);
  stem(torso,m.coal,0,.602,0,.063,.063,.139,.99);
  disc(face,m.blue,0,.181,.032,.223,.124,18);
  disc(face,m.white,0,.181,-.055,.185,.049,18);
  disc(face,m.coal,0,.181,-.088,.011,.014,8);
  for(let i=0;i<12;i++) {
    const a=i*Math.PI/6, l=i%3===0?.14:.157;
    stroke(face,i%3===0?m.coal:m.blue,Math.cos(a)*l,.181+Math.sin(a)*l,-.085,
      Math.cos(a)*(.177-l),Math.sin(a)*(.177-l),i%3===0?.015:.009);
  }
  const minute = group(face,'time-limit-hand',0,.181,-.098);
  stroke(minute,m.red,0,-.021,0,0,.158,.018);
  stroke(face,m.coal,0,.181,-.096,-.081,.060,.015);
  const flag=group(face,'crimped-time-label',.145,.324,.019);
  flag.rotation.z=-.31;
  page(flag,m.red,[[-.068,-.058],[.057,-.059],[.082,.030],[.008,.081],[-.069,.040]],-.061,.037);
  page(flag,m.white,[[-.037,-.025],[.044,-.036],[.059,.022],[.009,.050],[-.039,.020]],-.074);
  return { minute };
}

function permitKeeper(r,m) {
  const {torso,face}=r;
  stem(torso,m.grey,0,.30,.018,.242,.225,.60,.77);
  stem(torso,m.coal,0,.079,.011,.226,.249,.153,.82);
  page(torso,m.gold,[[-.326,.489],[-.257,.546],[-.143,.517],[-.114,.428],[-.285,.414]],-.132,.086);
  page(torso,m.gold,[[.326,.481],[.268,.556],[.139,.505],[.123,.433],[.281,.401]],-.132,.086);
  const badge=group(torso,'double-permit-gate',0,.256,-.168);
  page(badge,m.coal,[[-.225,-.176],[-.213,.216],[.201,.216],[.216,-.176]],0,.061);
  page(badge,m.white,[[-.192,-.147],[-.184,.180],[.164,.180],[.180,-.147]],-.018,.022);
  stroke(badge,m.coal,-.14,-.104,-.027,.01,.24,.017);
  stroke(badge,m.coal,.119,-.104,-.027,-.01,.24,.017);
  stroke(badge,m.coal,-.126,.085,-.028,.233,0,.014);
  stroke(badge,m.blue,-.073,-.024,-.032,.051,-.066,.035);
  stroke(badge,m.blue,-.023,-.089,-.033,.109,.128,.038);
  stem(torso,m.coal,0,.591,.003,.066,.066,.116,1);
  page(face,m.coal,[[-.177,.109],[-.147,.303],[-.084,.357],[.102,.357],[.172,.304],[.183,.100],[.109,.068],[-.102,.068]],-.085,.177);
  page(face,m.white,[[-.141,.215],[.126,.217],[.135,.156],[.083,.093],[-.082,.097],[-.152,.158]],-.138,.068);
  stroke(face,m.coal,-.122,.190,-.144,.083,-.007,.019);
  stroke(face,m.coal,.043,.181,-.144,.067,.009,.019);
  box(face,m.gold,0,.247,-.108,.356,.067,.214).rotation.z=-.062;
  for(let i=0;i<3;i++) stroke(face,m.coal,-.074+i*.073,.245,-.220,.040,.015,.012);
}
function sealExaminer(r,m) {
  const {torso,face,arms}=r;
  stem(torso,m.coal,0,.304,.021,.240,.159,.622,.78);
  page(torso,m.coal,[[-.276,.394],[.249,.407],[.205,-.237],[.106,-.447],[.077,-.184],
    [-.069,-.302],[-.107,-.195],[-.232,-.432],[-.227,-.124]],-.075,.109);
  page(torso,m.blue,[[-.217,.460],[-.045,.361],[-.060,-.272],[-.226,-.391]],-.120,.068);
  page(torso,m.white,[[-.122,.556],[.137,.555],[.127,.263],[.071,.123],[-.081,.122],[-.168,.288]],-.164,.044);
  const form=group(torso,'readable-warning-stamp',.001,.356,-.180);
  disc(form,m.red,0,0,0,.082,.022,8);
  disc(form,m.white,0,0,-.015,.060,.018,8);
  stroke(form,m.red,-.039,-.035,-.028,.077,.069,.015);
  stroke(form,m.red,.036,-.032,-.028,-.067,.065,.017);
  stem(torso,m.coal,0,.627,0,.063,.075,.164,.92);
  page(face,m.coal,[[-.154,.100],[-.158,.341],[-.117,.392],[-.091,.519],[-.050,.458],
    [.012,.528],[.039,.461],[.146,.414],[.179,.338],[.148,.101],[.075,-.005],[-.063,.002]],-.068,.148);
  page(face,m.white,[[-.122,.364],[.043,.392],[.130,.327],[.124,.148],[.092,.094],[.034,.105],
    [-.013,.039],[-.051,.154],[-.095,.134],[-.121,.194]],-.123,.074);
  page(face,m.soft,[[-.123,.369],[-.014,.355],[-.014,.098],[-.052,.154],[-.096,.137],[-.128,.196]],-.128);
  stroke(face,m.coal,-.089,.279,-.137,.058,-.014,.021);
  stroke(face,m.coal,.022,.266,-.133,.072,.022,.021);
  stroke(face,m.red,-.041,.181,-.136,.094,.014,.018);
  for(let i=0;i<3;i++) stroke(face,m.red,-.035+i*.032,.352-i*.006,-.136,.024,.024,.009);

  const stamp = group(arms[0].hand,'vermilion-seal-block',0,-.034,-.033);
  stamp.rotation.x=-.14;
  stem(stamp,m.gold,0,-.037,0,.029,.048,.107,1);
  box(stamp,m.coal,0,-.132,0,.167,.123,.155);
  box(stamp,m.red,0,-.184,-.001,.182,.055,.169);
  for(const side of SIDES) {
    stroke(stamp,m.gold,side*.048,-.151,-.089,0,.054,.019);
  }
  stroke(stamp,m.gold,-.061,-.114,-.087,.123,0,.017);

  // Raked pages are the hinged edges of the costume, not a replacement actor.
  // Each can fold forward independently, so the two pulses are legible without
  // a silhouette swap mid-fight.
  const wings=SIDES.map(side=>{
    const leaf=group(torso,'hinged-warning-page',side*.213,.491,.082);
    leaf.rotation.set(.05,side*.16,-side*.25);
    page(leaf,m.coal,[[0,.094],[side*.249,.207],[side*.389,.102],[side*.329,-.251],
      [side*.198,-.431],[side*.047,-.356],[-side*.028,-.149]],-.029,.073);
    page(leaf,m.white,[[side*.039,.053],[side*.244,.164],[side*.335,.095],
      [side*.285,-.204],[side*.176,-.343],[side*.050,-.294]],-.067,.049);
    page(leaf,m.red,[[side*.078,.067],[side*.234,.128],[side*.304,.076],
      [side*.254,-.026],[side*.229,-.078],[side*.104,-.009]],-.075,.013);
    for(let i=0;i<5;i++) stroke(leaf,m.blue,side*.075,-.071-i*.046,-.078,side*(.173-.020*i),.015,.010);
    stroke(leaf,m.gold,side*.117,-.260,-.091,side*.085,.112,.016);
    return leaf;
  });
  return { stamp, wings };
}

const costume = { teacher:invigilator, director:timeSupervisor, guard:permitKeeper, backwall:sealExaminer };

// The stage owns the group position, rotation, and emergence scale. All pose
// changes live one level down, and the stage disposes the fitted geometry.
export function createExamMinion(parent, kind, { quiet = false } = {}) {
  const type=Object.hasOwn(costume,kind)?kind:'teacher';
  const model=group(parent,'exam-minion-'+type);
  const m=colors();
  const r=makeRig(model,m,type);
  const details=costume[type](r,m) || {};
  bake(model);

  function pose(e = {}, time = 0) {
    const { core, torso, face, arms, legs } = r;
    const skill=type==='backwall'?e.eliteSkill:null;
    const rise=skill?.phase==='telegraph';
    const contact=skill?.phase==='impact';
    const reset=skill?.phase==='recover' || skill?.phase==='recovery';
    const progress=skill?.progress ?? 0;
    const hold=rise?ease(progress,0,.86):contact?1:reset?1-ease(progress):0;
    const drop=contact ? 1-.14*ease(progress) : reset ? .86*(1-ease(progress,0,.59)) : 0;
    const lead=skill?.pulse===1?1:-1;

    const stamp=skill?.kind==='stamp'?hold:0, stomp=stamp*drop;
    const rake=skill?.kind==='rake'?hold:0, rakeHit=rake*drop;
    const charge=skill?.kind==='charge'?hold:0, launch=charge*drop;
    const awake=Math.max(0,Math.min(1,e.spawnProgress ?? 1));
    const moving=quiet||skill?0:Math.sin(time*(type==='guard'?4.8:6.7)+(e.x||0)*.46)*awake;
    const sway=quiet?0:Math.sin(time*2.1+(e.z||0)*.22)*.04;
    const paperHit=e.hit ?? e.hitFlash ?? 0;

    core.position.y = Math.abs(moving)*.048 - .15*stomp - .128*charge + .05*launch;
    core.rotation.set(.06*stamp+.24*stomp+.44*launch-.17*(charge-launch),0,moving*.038);
    torso.rotation.set(.035+.082*launch-.10*stamp+.22*stomp,lead*rake*(.44-.91*drop),sway+lead*.18*rakeHit);
    face.rotation.set(-.07-.12*stamp-.07*launch+paperHit*.08,-.06*rake,-sway*.86);
    for(const {side,thigh,shin} of legs) {
      thigh.rotation.set(side*moving*.38+.27*charge-.21*launch*(side===-1?1:-1),0,side*(.091+.16*rake+.08*stomp));
      shin.rotation.x=-.04-Math.max(0,side*moving)*.32-.44*charge+.21*launch;
    }
    for(const {side,arm,fore,hand} of arms) {
      const sweep = side===lead ? rake : rake*.28;
      const marking=side===-1?stamp:stamp*.22, land=marking*drop;
      const bearing = type==='teacher' && side===-1?.47:type==='guard'?.26:0;
      arm.rotation.set(.13+bearing-side*moving*.28+2.32*marking-2.16*land+.76*sweep+.73*charge,
        -.14*side*launch,side*(.08+.37*marking-.20*land+.81*sweep-.26*sweep*drop-.04*charge));
      fore.rotation.set(.17+bearing+.43*marking-.38*land+.50*sweep-.30*sweep*drop+.36*charge,
        0,-side*(.08+.39*charge));
      hand.rotation.x = -.04 + land*.64;
    }
    if(details.minute) details.minute.rotation.z = quiet ? -.51 : -.49 - (time*.71) % (Math.PI*2);
    if(details.stamp) details.stamp.rotation.x=-.14-.44*stomp;
    for(const [i,leaf] of (details.wings ?? []).entries()) {
      const side=SIDES[i], wind=side===lead?rake:.17*rake;
      leaf.rotation.set(.07+.37*charge-.50*launch-.29*stamp+sway,side*(.16-.85*wind+1.69*wind*drop+.56*charge),
        -side*(.25+.47*wind-.25*wind*drop-.19*charge+.17*stamp));
    }
  }

  pose();
  return { group:model,pose };
}
