import * as THREE from '../../vendor/three/three.module.js';
import { mergeGeometries } from '../../vendor/three/addons/utils/BufferGeometryUtils.js';
import { makeInkMaterial, INK } from '../presentation/render.js';
import { counterWindows, examCinematicBoss } from '../sequences/exam-cinematic-timeline.js';

// Both costumes face -Z. Rig measurements are in metres and their roots stay
// at shoe level so the campus slots, encounter camera and aim regions can stay put.
const profile = [[-.62,-1],[.62,-1],[1,-.52],[1,.50],[.57,1],[-.57,1],[-1,.50],[-1,-.52]];
const clamp = value => THREE.MathUtils.clamp(value, 0, 1);
const ease = (value, a, b) => THREE.MathUtils.smoothstep(value, a, b);

function palette() {
  return {
    graphite: makeInkMaterial({ ink: INK.BLACK, fill: true }),
    blue: makeInkMaterial({ ink: INK.BLUE, fill: true }),
    red: makeInkMaterial({ ink: INK.RED, fill: true }),
    cloth: makeInkMaterial({ ink: INK.BLUE, shadeScale: .89, shadeBias: .18 }),
    skin: makeInkMaterial({ ink: INK.ORANGE, shadeScale: .68, shadeBias: .31 }),
    paper: makeInkMaterial({ ink: INK.BLUE, shadeScale: .48, shadeBias: .59, side: THREE.DoubleSide }),
    reverse: makeInkMaterial({ ink: INK.BLUE, shadeScale: .66, shadeBias: .17, side: THREE.DoubleSide }),
    score: makeInkMaterial({ ink: INK.RED, fill: true, side: THREE.DoubleSide }),
  };
}

function joint(parent, name, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.name = name;
  node.position.set(x, y, z);
  parent?.add(node);
  return node;
}

function mesh(parent, material, geometry) {
  const node = new THREE.Mesh(geometry, material);
  parent.add(node);
  return node;
}

function modelGeometry(positions, indices, hard = false) {
  let geometry = new THREE.BufferGeometry().setAttribute(
    'position', new THREE.Float32BufferAttribute(positions, 3),
  ).setIndex(indices);
  if (hard) {
    const smooth = geometry;
    geometry = smooth.toNonIndexed();
    smooth.dispose();
  }
  geometry.computeVertexNormals();
  return geometry;
}

// Sculpt rounded bevels or knife creases using successive offset octagonal
// sections [y, centreX, centreZ, halfWidth, halfDepth] ordered up the body.
function volume(parent, material, rings, hard = false) {
  const positions = rings.flatMap(([y, cx, cz, rx, rz]) =>
    profile.flatMap(([x, z]) => [cx + rx*x, y, cz + rz*z]));
  const indices = [];
  const sides = profile.length;
  for (let row=1; row<rings.length; row++) {
    for (let n=0; n<sides; n++) {
      const a = (row-1)*sides+n, b = (row-1)*sides+(n+1)%sides;
      indices.push(a, a+sides, b, b, a+sides, b+sides);
    }
  }
  const top = (rings.length-1)*sides;
  for (let n=1; n<sides-1; n++) indices.push(0,n,n+1,top,top+n+1,top+n);
  return mesh(parent, material, modelGeometry(positions, indices, hard));
}

function cut(parent, material, contour) {
  const outline = contour.map(([x,y]) => new THREE.Vector2(x,y));
  const indices = THREE.ShapeUtils.triangulateShape(outline, []).flatMap(([a,b,c]) => {
    const [p,q,r] = [outline[a],outline[b],outline[c]];
    return (q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x) > 0 ? [a,c,b] : [a,b,c];
  });
  return mesh(parent, material, modelGeometry(contour.flat(), indices));
}

function stroke(parent, material, from, to, width, taper = .65) {
  const dx = to[0]-from[0], dy = to[1]-from[1];
  const unit = width*.5 / (Math.hypot(dx,dy) || 1);
  const x = -dy*unit, y = dx*unit;
  cut(parent, material, [
    [from[0]+x,from[1]+y,from[2]], [to[0]+x*taper,to[1]+y*taper,to[2]],
    [to[0]-x*taper,to[1]-y*taper,to[2]], [from[0]-x,from[1]-y,from[2]],
  ]);
}

function threads(parent, material, x, y, z, size = 1) {
  // Three slightly slanted brush marks recur on the cuff and on the mask.
  for (let i=0; i<3; i++) {
    stroke(parent, material, [x+(i*.024-.025)*size,y-i*.016*size,z],
      [x+(.033-i*.005)*size,y-i*.016*size+.011*size,z], .009*size, .41);
  }
}

function bake(rig) {
  const nodes = [];
  rig.traverse(node => { if (node.isGroup) nodes.push(node); });
  for (const parent of nodes) {
    const batches = new Map();
    for (const node of parent.children) {
      if (!node.isMesh) continue;
      if (!batches.has(node.material)) batches.set(node.material, []);
      batches.get(node.material).push(node);
    }
    for (const [material, parts] of batches) {
      if (parts.length < 2) continue;
      const geometries = parts.map(part => {
        const geo = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
        part.updateMatrix();
        return geo.applyMatrix4(part.matrix);
      });
      const fused = mergeGeometries(geometries);
      for (const geo of geometries) geo.dispose();
      if (!fused) continue;
      for (const part of parts) { parent.remove(part); part.geometry.dispose(); }
      mesh(parent, material, fused);
    }
  }
}

function campusFigure(scene, color) {
  const group = joint(scene, 'zhang-san');
  const base = joint(group, 'school-uniform');
  const torso = joint(base, 'jacket', 0, .80);
  volume(torso,color.cloth,[
    [0,-.009,0,.142,.096],[.061,-.009,0,.154,.112],[.195,.005,.004,.143,.104],
    [.34,.012,.014,.171,.116],[.415,.009,.019,.179,.107],[.473,.008,.01,.061,.064],
  ]);
  cut(torso,color.blue,[
    [-.079,.462,-.076],[-.171,.352,-.091],[-.096,.087,-.120],[.073,.016,-.101],
    [.09,.070,-.116],[-.035,.208,-.122],[-.026,.387,-.099],
  ]);
  stroke(torso,color.graphite,[.082,.080,-.116],[-.034,.237,-.117],.012);
  stroke(torso,color.graphite,[-.034,.237,-.117],[-.017,.413,-.098],.012);
  stroke(torso,color.graphite,[.086,.284,-.118],[.145,.30,-.092],.011);
  const tag = joint(torso, 'three-stroke-patch', .088, .349, -.108);
  tag.rotation.y = -.24;
  cut(tag,color.paper,[[-.038,-.037,0],[.036,-.036,0],[.042,.035,0],[-.035,.038,0]]);
  threads(tag,color.red,0,.012,-.006);
  const back = joint(torso, 'back-stitch', 0, 0, .117);
  back.rotation.y = Math.PI;
  stroke(back,color.blue,[-.142,.330,0],[0,.266,-.008],.021);
  stroke(back,color.blue,[0,.266,-.008],[.119,.327,0],.021);

  volume(torso,color.skin,[[.449,.004,.007,.045,.043],[.548,.005,0,.044,.045]]);
  volume(torso,color.red,[[.442,-.004,.003,.075,.069],[.483,-.007,.002,.09,.074],[.518,.005,-.007,.066,.061]]);
  const scarf = joint(torso, 'three-scarlet-folds', -.051,.455,-.065);
  cut(scarf,color.score,[[-.03,.031,.002],[.061,.026,0],[.054,-.029,-.023],[-.045,-.044,-.008]]);
  cut(scarf,color.score,[
    [-.052,-.014,0],[.042,-.02,-.020],[.034,-.085,-.040],[-.008,-.158,-.063],
    [-.057,-.220,-.075],[-.059,-.163,-.068],[-.104,-.207,-.043],[-.064,-.072,-.024],
  ]);
  const loose = joint(torso, 'short-scarf-tail', -.071,.461,.037);
  cut(loose,color.score,[[-.005,.019,-.049],[-.092,-.037,.010],[-.106,-.122,.054],
    [-.073,-.104,.066],[-.065,-.146,.075],[-.049,-.076,.061],[.019,-.014,-.057]]);

  const head = joint(torso, 'side-swept-portrait', .004,.604,.004);
  volume(head,color.skin,[
    [-.132,.009,-.034,.048,.047],[-.103,.009,-.005,.082,.079],
    [-.040,.002,.006,.113,.097],[.034,0,.014,.110,.101],
    [.105,-.009,.02,.099,.093],[.147,-.023,.03,.067,.067],
  ]);
  for (const side of [-1, 1]) {
    volume(head,color.skin,[[-.061,side*.106,.006,.019,.023],[-.021,side*.117,.008,.019,.028],
      [.014,side*.107,.010,.016,.024]]);
    stroke(head,color.graphite,[side*.110,-.012,-.017],[side*.119,-.037,-.021],.006);
  }
  volume(head,color.graphite,[
    [-.03,-.021,.056,.107,.071],[.048,-.015,.052,.119,.085],
    [.124,-.024,.028,.112,.114],[.168,-.047,.040,.079,.081],
  ]);
  cut(head,color.graphite,[
    [-.144,.036,-.011],[-.134,.117,-.051],[-.103,.155,-.052],[-.045,.167,-.053],
    [.060,.136,-.067],[.109,.080,-.065],[.057,.084,-.098],[.013,.034,-.100],
    [-.065,.045,-.101],[-.104,-.004,-.070],[-.111,.053,-.060],
  ]);
  cut(head,color.graphite,[[.055,.101,-.071],[.109,.092,-.043],[.108,.044,-.052],[.088,.009,-.077]]);
  stroke(head,color.blue,[-.105,.105,-.062],[.043,.117,-.086],.009,.28);
  stroke(head,color.graphite,[-.072,.014,-.090],[-.026,.005,-.095],.010);
  stroke(head,color.graphite,[.023,.016,-.091],[.073,.023,-.091],.011,.82);
  stroke(head,color.graphite,[-.068,-.009,-.095],[-.025,-.017,-.099],.011);
  stroke(head,color.graphite,[.024,-.013,-.100],[.069,-.009,-.095],.012);
  stroke(head,color.graphite,[.045,-.010,-.100],[.045,-.026,-.100],.012, .5);
  cut(head,color.skin,[[-.020,-.043,-.091],[.002,-.012,-.093],[.017,-.051,-.130],[-.016,-.052,-.102]]);
  stroke(head,color.graphite,[-.027,-.079,-.087],[.027,-.074,-.096],.008);

  const legs = joint(base, 'school-trousers', 0,.776);
  volume(legs,color.graphite,[[-.055,0,0,.145,.080],[.020,0,.009,.145,.093],[.045,0,0,.137,.088]]);
  const limbs = [-1,1].map(side => {
    const arm = joint(torso, 'school-shoulder',side*.158,.386,.007);
    const fore = joint(arm, 'school-elbow',side*.011,-.245);
    const shell = side === -1 ? color.blue : color.cloth;
    volume(arm,shell,[[-.264,0,0,.050,.047],[-.143,side*.005,0,.054,.052],
      [-.026,0,.001,.067,.066],[.043,-side*.013,0,.057,.053]]);
    volume(fore,shell,[[-.242,0,0,.036,.036],[-.080,0,0,.046,.044],[.021,0,0,.046,.043]]);
    volume(fore,color.paper,[[-.234,0,0,.038,.041],[-.195,0,0,.039,.042]]);
    volume(fore,color.skin,[[-.323,0,-.013,.023,.023],[-.295,-side*.006,-.012,.033,.030],[-.227,0,0,.027,.027]]);
    if (side === -1) threads(fore,color.red,0,-.204,-.045,.52);
    else stroke(arm,color.blue,[side*.032,.019,-.048],[side*.046,-.178,-.043],.016);

    const thigh = joint(legs, 'school-hip', side*.086);
    const shin = joint(thigh, 'school-knee', side*.006,-.348);
    volume(thigh,color.graphite,[[-.361,0,.003,.055,.055],[-.190,0,.007,.062,.062],[.021,0,0,.070,.072]]);
    volume(shin,color.graphite,[[-.367,0,.002,.045,.047],[-.176,0,.012,.054,.055],[.010,0,0,.056,.058]]);
    volume(shin,color.paper,[[-.425,0,-.029,.066,.109],[-.403,0,-.030,.067,.111]]);
    volume(shin,color.graphite,[[-.405,0,-.028,.065,.107],[-.367,0,-.022,.064,.100],[-.336,0,.004,.046,.050]]);
    stroke(shin,color.paper,[-.028,-.368,-.113],[.028,-.368,-.113],.012);
    return { side, arm, fore, thigh, shin };
  });
  bake(group);
  const figure = { group, base, torso, head, scarf, loose, limbs };
  poseCampus(figure, {}, 0);
  return figure;
}

function poseCampus(model, s, time) {
  const { base, torso, head, loose, limbs } = model;
  const h = s.hazard;
  const turn = s.phase === 'transition' ? ease(s.clock || 0, .24, 1) : 0;
  const note = h && ['ring', 'orb', 'fold'].includes(h.kind) ? ease(h.progress || 0, .02, .73) : 0;
  base.rotation.set(0, 0, -.035 + turn*.13);
  torso.rotation.x = -.037 + note*.05;
  head.rotation.set(-.048+turn*.2+(s.hit||0)*.11, -.08+note*.16, .045-turn*.14);
  loose.rotation.x = -.10 + .10*Math.sin(time*2.7);
  for (const {side, arm, fore, thigh, shin} of limbs) {
    arm.rotation.set((side === -1 ? .10 : -.09)+note*(side === -1 ? .85 : .26), 0, side*.09);
    fore.rotation.set((side === -1 ? .67 : .15)+note*.42,0,-side*.075);
    thigh.rotation.set(side*.03,0,side*.052);
    shin.rotation.x = -.048;
  }
}

export function buildZhangSan(scene, { position, rotationY = 0 } = {}) {
  const { group } = campusFigure(scene, palette());
  if (position) group.position.copy(position);
  group.rotation.y = rotationY;
  return group;
}

// Nightmare form: a lean, forward-pitched ink hound, not the old paper mask.
// Body coordinates and chest location preserve the scale and combat conventions.
function judgeFigure(scene, color) {
  const form = joint(scene, 'nightmare-ink-hound');
  const tones = {
    hide: makeInkMaterial({ink: INK.OBSIDIAN ?? INK.BLACK,fill:true,side:THREE.DoubleSide}),
    planes: makeInkMaterial({ink: INK.VIOLET ?? INK.BLUE,fill:true,side:THREE.DoubleSide}),
    edge: makeInkMaterial({ink: INK.VIOLET ?? INK.BLUE,shadeScale:.62,shadeBias:.06,side:THREE.DoubleSide}),
    glow: makeInkMaterial({ink: INK.MAGENTA ?? INK.PINK,fill:true,side:THREE.DoubleSide}),
    pale: makeInkMaterial({ink: INK.PINK,fill:true,side:THREE.DoubleSide}),
    metal: makeInkMaterial({ink: INK.VIOLET ?? INK.BLUE,shadeScale:.66,shadeBias:.01,side:THREE.DoubleSide}),
  };
  const {hide,planes,edge,glow,pale,metal} = tones;
  const body = joint(form, 'hound-spine', 0,.782);
  function plate(parent,material,points,triangles) {
    return mesh(parent,material,modelGeometry(points.flat(),triangles));
  }
  // A tapered, faceted 3D blade through sampled cross-sections. Rings remain
  // approximately perpendicular to the curve, even for the turned-back horns.
  function blade(parent,material,rings,sides=5,flat=true){
    const path=rings.map(([x,y,z])=>new THREE.Vector3(x,y,z));
    const n=new THREE.Vector3(), u=new THREE.Vector3(), v=new THREE.Vector3();
    const up=new THREE.Vector3(0,1,0), right=new THREE.Vector3(1,0,0);
    const verts=[], indices=[];
    for(let i=0;i<path.length;i++){
      const p=path[i], [,,,rx,ry=rx]=rings[i];
      n.subVectors(path[Math.min(i+1,path.length-1)],path[Math.max(0,i-1)]).normalize();
      u.crossVectors(Math.abs(n.dot(up))>.92?right:up,n).normalize();
      v.crossVectors(n,u).normalize();
      for(let j=0;j<sides;j++){
        const angle=j/sides*Math.PI*2+Math.PI/4;
        const a=Math.cos(angle)*rx,b=Math.sin(angle)*ry;
        verts.push(p.x+u.x*a+v.x*b,p.y+u.y*a+v.y*b,p.z+u.z*a+v.z*b);
        if(i>0){
          const lower=(i-1)*sides+j,next=(i-1)*sides+(j+1)%sides;
          indices.push(lower,next,lower+sides,next,next+sides,lower+sides);
        }
      }
    }
    for(let j=1;j<sides-1;j++){
      const end=(path.length-1)*sides;
      indices.push(0,j+1,j,end,end+j,end+j+1);
    }
    return mesh(parent,material,modelGeometry(verts,indices,flat));
  }
  function crack(parent,path,width=.011,material=glow){
    blade(parent,material,path.map(([x,y,z],i)=>[x,y,z,width*(i? .7:1)]),4);
  }
  function fittedBand(parent,radius,y,h,rotation=.03){
    const band=joint(parent,'violet-binding-ring',0,y);
    band.rotation.z=rotation;
    mesh(band,planes,new THREE.CylinderGeometry(radius*1.04,radius,h,10,1,true));
    for(const dy of [-h*.5,h*.5]){
      // Uses rings around the limb, rather than another bulky hand silhouette.
      const edgeRing=mesh(band,metal,new THREE.TorusGeometry(radius*1.025,.008,4,10));
      edgeRing.position.y=dy;
      edgeRing.rotation.x=Math.PI*.5;
    }
    volume(band,hide,[[-h*.33,0,-radius,.037,.010],[h*.33,0,-radius,.037,.010]],true);
    crack(band,[[-.025,-h*.20,-radius-.016],[.008,.002,-radius-.019],[.024,h*.18,-radius-.015]],.006,glow);
    return band;
  }

  volume(body,hide,[
    [-.088,0,.036,.109,.088],[.024,0,.050,.12,.124],[.152,0,.034,.139,.128],
    [.304,0,.007,.214,.147],[.414,0,-.023,.192,.123],[.524,0,-.047,.096,.095],
  ],true);
  // A narrow, layered ribcage. A cut-out seam traces the recessed chest, so
  // the weak point remains readable instead of being swallowed by the mane.
  const breast=joint(body,'examiner-score-seal',0,.192,-.151);
  volume(breast,hide,[[-.088,0,.036,.063,.041],[.02,0,.03,.073,.04],[.082,0,.04,.055,.041]],true);
  plate(breast,planes,[[0,.118,.007],[-.069,.028,.002],[-.047,-.053,-.002],[0,-.096,-.006],[.06,-.012,.001],[.069,.038,.004]],[0,1,2,0,2,3,0,3,4,0,4,5]);
  plate(breast,glow,[[0,.080,-.014],[-.042,.018,-.016],[-.022,-.031,-.019],[0,-.067,-.022],[.034,-.007,-.023],[.043,.027,-.016]],[0,1,2,0,2,3,0,3,4,0,4,5]);
  crack(breast,[[-.058,.015,-.02],[-.007,.035,-.026],[.014,-.022,-.029],[.056,.004,-.022]],.008,pale);
  for(const side of [-1,1]){
    plate(body,planes,[[side*.068,.516,-.107],[side*.173,.424,-.130],[side*.206,.35,-.111],
      [side*.149,.262,-.149],[side*.087,.173,-.127],[side*.072,.275,-.124]], [0,1,5,1,2,3,1,3,5,3,4,5]);
    for(let i=0;i<3;i++){
      const y=.278-i*.066;
      plate(body,edge,[[side*(.084+i*.006),y+.038,-.132],[side*(.166-i*.006),y+.089,-.112],
        [side*(.154-i*.004),y,-.125],[side*.077,y-.028,-.122]],[0,1,2,0,2,3]);
    }
    crack(body,[[side*.173,.398,-.135],[side*.149,.365,-.153],[side*.119,.349,-.150],[side*.125,.312,-.154],[side*.09,.289,-.143]],.016);
    crack(body,[[side*.104,.182,-.138],[side*.132,.113,-.105],[side*.101,.054,-.103]],.009,planes);
  }
  const scarf=joint(body,'three-mark-ribbon',-.065,.461,-.131);
  const streamer=joint(scarf,'ragged-tail',-.075,-.046,.012);
  volume(scarf,hide,[[-.044,0,0,.051,.027],[.034,0,.007,.047,.038]],true);
  plate(streamer,planes,[[0,.017,0],[-.062,.021,.016],[-.152,-.076,.072],[-.108,-.103,.069],[-.182,-.167,.097],
    [-.085,-.138,.073],[-.041,-.079,.028],[.016,-.024,.001]],[0,1,2,0,2,3,0,3,7,3,4,5,3,5,6,3,6,7]);
  for(let i=0;i<3;i++)stroke(scarf,color.red,[-.034+i*.023,.030,-.031],[-.043+i*.023,-.016,-.036],.010);

  const wing=[-1,1].map(side=>{
    const fold=joint(body,'fur-and-obsidian-shoulder',side*.159,.352,.040);
    for(let i=0;i<4;i++){
      const d=i*.041;
      blade(fold,hide,[[side*(.017+d*.42),.080-d,.004,.093-d*.24,.069],
        [side*(.107+d*.81),.135-d,.080+d,.065-d*.13,.050],
        [side*(.184+d*.47),.209-d*1.04,.205+d,.028,.023],
        [side*(.201+d*.48),.292-d*1.14,.306+d,.002,.003]]);
      blade(fold,planes,[[side*(.050+d*.53),.145-d,.078+d,.017,.015],
        [side*(.135+d*.45),.176-d,.157+d,.015],
        [side*(.192+d*.44),.231-d,.261+d,.002]],4);
    }
    return fold;
  });

  const head=joint(body,'wolf-dragon-skull',0,.578,-.056);
  // Three-quarter profile deliberately leads with the raised brow and long
  // sloping muzzle. The jaw is separately rigged at the rear of the mouth.
  blade(head,hide,[[0,.055,.112,.111,.111],[0,.048,.004,.125,.122],[0,.024,-.109,.098,.091],
    [0,-.012,-.188,.072,.064],[0,-.038,-.281,.061,.043],[0,-.048,-.340,.038,.024]],8);
  blade(head,planes,[[0,.122,.065,.021,.026],[0,.121,-.052,.044,.031],[0,.064,-.156,.046,.024],[0,.021,-.242,.031,.018],[0,-.020,-.308,.014,.009]],5);
  const jaw=joint(head,'hinged-lower-jaw',0,-.073,-.014);
  blade(jaw,hide,[[0,-.032,.032,.070,.045],[0,-.045,-.062,.082,.029],[0,-.066,-.172,.061,.018],
    [0,-.064,-.247,.049,.015],[0,-.052,-.309,.023,.013]],7);
  const teeth=(owner,mat,s,x,y,z,len,up)=>blade(owner,mat,[[s*x,y,z,.012,.012],[s*(x-.006),y+len*up,z-.009,.0015,.002]],4);
  for(const side of [-1,1]){
    const s=side;
    const cheek=[[s*.012,.142,-.085],[s*.104,.102,-.084],[s*.131,.065,-.058],[s*.123,.025,-.114],
      [s*.080,-.003,-.177],[s*.062,-.049,-.281],[s*.052,-.019,-.225],[s*.067,.038,-.142]];
    plate(head,hide,cheek,[0,1,7,1,2,7,2,3,7,3,4,7,4,5,6,4,6,7]);
    plate(head,glow,[[s*.042,.079,-.125],[s*.060,.052,-.151],[s*.097,.062,-.110],[s*.123,.095,-.072],[s*.086,.075,-.113]],
      [0,1,4,1,2,4,2,3,4]);
    plate(head,pale,[[s*.059,.071,-.142],[s*.067,.058,-.151],[s*.093,.073,-.129]],[0,1,2]);
    crack(head,[[s*.072,.139,-.094],[s*.066,.113,-.111],[s*.078,.099,-.121],[s*.061,.079,-.149]],.010);
    crack(head,[[s*.099,.043,-.122],[s*.081,.018,-.173],[s*.071,.012,-.195],[s*.064,-.018,-.232],[s*.067,-.029,-.270]],.012);
    for(let i=0;i<6;i++){
      const z=-.302+i*.031,x=.037+i*.0077;
      teeth(head,i%3===0?pale:planes,s,x,-.070+i*.002,z,i===1?.052:.024+i*.001,-1);
      teeth(jaw,i%3===0?pale:planes,s,x-.003,-.052-i*.0005,z+.017,i===3?.039:.024,1);
    }
    // Primary ram-like blades sweep backwards; secondary barbs form the mane
    // along the cheek and neck, unmistakable from front, side and back.
    const bias=s===-1?.014:-.007;
    blade(head,hide,[[s*.075,.096,.036,.071,.068],[s*.151,.170,.045,.059,.049],[s*.191,.235,.096,.046,.040],
      [s*.194,.264+bias,.179,.032,.027],[s*.148,.291+bias,.234,.021,.021],[s*.127,.343+bias,.282,.002,.003]],7);
    blade(head,planes,[[s*.084,.104,.004,.023,.016],[s*.139,.165,.013,.026,.018],[s*.178,.224,.071,.019,.012],
      [s*.181,.259+bias,.147,.013,.009],[s*.148,.289+bias,.228,.002,.002]],5);
    for(let i=0;i<4;i++){
      const y=.069-i*.070;
      blade(head,hide,[[s*.069,y,.046,.062,.059],[s*(.149+.015*i),y+.025,.105,.046,.039],
        [s*(.214+.017*i),y+.058,.191+i*.033,.024,.021],[s*(.246+.013*i),y+.133,.245+i*.047,.002,.003]],5);
      plate(head,edge,[[s*.114,y+.030,.077],[s*(.176+.015*i),y+.032,.117],[s*(.229+.014*i),y+.076,.202+i*.030],
        [s*(.158+.010*i),y+.049,.155+i*.014]],[0,1,2,0,2,3]);
    }
  }
  for(let i=0;i<5;i++){
    const y=.399-i*.056;
    blade(body,hide,[[0,y,.093,.068,.040],[.012,y+.028,.202,.053,.041],[.039,y+.075,.273,.031,.024],[.024,y+.135,.334,.002,.003]],5);
  }

  const lower=joint(form,'hound-hips',0,.774);
  volume(lower,hide,[[-.083,0,.063,.108,.100],[0,0,.035,.145,.132],[.056,0,.030,.124,.091]],true);
  const skirts=[-1,1].map(side=>{
    const tail=joint(body,'ink-tatters',side*.09,-.017,.075);
    plate(tail,hide,[[0,.046,-.028],[side*.080,.019,-.071],[side*.172,-.16,.018],[side*.125,-.141,.024],
     [side*.188,-.281,.098],[side*.101,-.253,.044],[side*.095,-.317,.069],[side*.057,-.179,.024]], [0,1,7,1,2,3,1,3,7,3,4,5,3,5,7,5,6,7]);
    plate(tail,planes,[[side*.077,.014,-.073],[side*.111,-.077,-.019],[side*.095,-.098,-.013],[side*.058,-.050,-.038]],[0,1,2,0,2,3]);
    return tail;
  });
  const limbs=[-1,1].map(side=>{
    const su=joint(body,'hound-shoulder',side*.182,.333,.019);
    const fore=joint(su,'hound-elbow',side*.014,-.309);
    const hand=joint(fore,'hound-wrist',0,-.326,-.016);
    volume(su,hide,[[-.315,0,0,.053,.049],[-.224,side*.012,.011,.065,.062],
      [-.072,side*.005,0,.081,.078],[.061,-side*.017,.023,.088,.081]],true);
    plate(su,planes,[[-side*.047,.045,-.059],[side*.068,.058,-.076],[side*.084,-.067,-.079],[side*.039,-.205,-.061],[-side*.037,-.123,-.066]],[0,1,2,0,2,4,2,3,4]);
    crack(su,[[side*.050,-.017,-.076],[side*.012,-.070,-.088],[side*.029,-.150,-.070],[side*.018,-.219,-.055]],.010);
    volume(fore,hide,[[-.328,0,0,.038,.040],[-.250,0,.006,.046,.051],
      [-.125,side*.012,.019,.072,.065],[-.051,side*.007,.015,.068,.064],[.036,0,.011,.051,.048]],true);
    blade(fore,hide,[[side*.018,-.210,.03,.052,.039],[side*.075,-.105,.078,.047,.030],
      [side*.111,.003,.121,.021,.012],[side*.125,.108,.215,.002,.002]],5);
    plate(fore,planes,[[side*.027,.018,-.040],[side*.065,-.010,-.059],[side*.074,-.105,-.051],[side*.05,-.226,-.045],[-side*.035,-.175,-.057],[-side*.022,-.035,-.060]],[0,1,2,0,2,5,2,3,4,2,4,5]);
    crack(fore,[[side*.042,-.059,-.060],[side*.021,-.117,-.063],[side*.033,-.159,-.063],[side*.010,-.222,-.049],[side*.019,-.270,-.041]],.011);
    fittedBand(fore,.058,-.272,.054,side*.130);
    volume(hand,hide,[[-.102,0,-.016,.073,.033],[-.060,0,-.011,.073,.045],[.021,0,0,.040,.041]],true);
    const fingers=[];
    for(let i=0;i<4;i++){
      const off=(i-1.5)*.037, extent=[.139,.182,.173,.134][i];
      const f=joint(hand,'hound-claw-finger',off,-.077,-.010);
      blade(f,hide,[[0,0,0,.021,.020],[off*.31,-extent*.53,.016,.017,.015],
        [off*.71,-extent*.79,-.019,.014,.012],[off*.64,-extent*.98,-.051,.005,.007]],5);
      blade(f,planes,[[off*.61,-extent*.76,-.019,.014,.012],[off*.61,-extent*.95,-.050,.008,.007],
       [off*.47,-extent*1.07,-.084,.0015,.002]],5);
      fingers.push(f);
    }
    const thumb=joint(hand,'hooked-thumb',-side*.053,-.033,-.020);
    blade(thumb,hide,[[0,0,0,.025,.024],[-side*.056,-.026,-.014,.019,.018],[-side*.064,-.069,-.055,.014,.015],[-side*.057,-.104,-.082,.003,.004]],5);
    crack(hand,[[side*.028,.005,-.038],[0,-.027,-.054],[-side*.017,-.071,-.053]],.009);
    const grip=joint(hand,'cinematic-grip-anchor',0,-.115,-.056);
    const thigh=joint(lower,'hound-hip',side*.109);
    const shin=joint(thigh,'hound-knee',side*.016,-.336,-.021);
    blade(thigh,hide,[[0,.056,.039,.085,.081],[side*.012,-.088,.008,.079,.079],
      [side*.012,-.217,-.043,.064,.064],[0,-.342,-.021,.051,.045]],7);
    blade(shin,hide,[[0,.020,0,.056,.066],[side*.014,-.115,.063,.069,.059],
      [side*.008,-.240,.081,.040,.044],[0,-.351,.030,.040,.045]],7);
    plate(shin,planes,[[0,.031,-.066],[side*.065,.004,-.050],[side*.079,-.089,.016],[side*.024,-.229,.026],[-side*.031,-.137,.015],[-side*.041,-.028,-.053]],[0,1,5,1,2,4,1,4,5,2,3,4]);
    crack(shin,[[side*.041,-.003,-.059],[side*.022,-.065,-.044],[side*.036,-.115,-.001],[side*.018,-.168,.019]],.009);
    // A real ankle lets the right boot stay planted while the left knee drops.
    // Neutral joint transforms preserve the original boot and talon positions.
    const foot=joint(shin,'hound-ankle',0,-.36,.012);
    volume(foot,hide,[[-.075,0,-.040,.063,.115],[-.038,0,-.045,.061,.107],[.014,0,.006,.046,.051]],true);
    for(let k=0;k<3;k++)blade(foot,planes,[[(k-1)*.032,-.043,-.120,.013,.010],[(k-1)*.038,-.065,-.182,.002,.003]],4);
    return {side,arm:su,fore,hand,fingers,thumb,grip,thigh,shin,foot};
  });
  const scraps=[-1,1].map(side=>{
    const piece=joint(form,'unbound-ink-shards',side*.414,1.026,.123);
    plate(piece,planes,[[0,-.086,.013],[-side*.053,-.035,.028],[-side*.031,.062,0],
      [side*.034,.123,.011],[side*.007,.027,.016],[side*.061,-.009,.02],[side*.036,-.066,.001]],
      [0,1,4,1,2,4,2,3,4,0,4,6,4,5,6]);
    return piece;
  });
  bake(form);
  return { form, lower, body, breast, head, jaw, scarf, streamer, wing, skirts, limbs, scraps, grip:limbs[0].grip };
}

// Solve the lead leg in the sagittal plane. Accounting for the rig's small
// fore/aft joint offsets keeps the sole stationary, not just near the floor.
const kneelDrop=.3783; // rear kneecap just touches the floor at full flexion
const soleMatrix=new THREE.Matrix4(), soleVertex=new THREE.Vector3();
const thighLength=Math.hypot(.336,.021), shinLength=Math.hypot(.36,.012);
const thighRest=Math.atan2(.021,.336), shinRest=Math.atan2(-.012,.36);
const mix=THREE.MathUtils.lerp;
function soleClearance(thigh,shin,foot,lower) {
  thigh.updateMatrix(); shin.updateMatrix(); foot.updateMatrix();
  soleMatrix.multiplyMatrices(thigh.matrix,shin.matrix).multiply(foot.matrix);
  let lowest=Infinity;
  for(const [x,z] of profile) lowest=Math.min(lowest,
    soleVertex.set(.063*x,-.075,-.040+.115*z).applyMatrix4(soleMatrix).y+lower.position.y);
  return lowest;
}
function kneelingLeg(limb, lower, k) {
  const {side,thigh,shin,foot}=limb;
  const blend=ease(k,0,.29);
  let hipAngle, ankleLine;
  if(side>0) {
    const down=lower.position.y-.075, forward=lower.position.z+.009;
    const range=THREE.MathUtils.clamp(Math.hypot(down,forward),Math.abs(thighLength-shinLength)+.0001,thighLength+shinLength-.0001);
    const aim=Math.atan2(forward,down);
    const lawCos=(a,b,c)=>Math.acos(THREE.MathUtils.clamp((a*a+b*b-c*c)/(2*a*b),-1,1));
    hipAngle=aim+lawCos(thighLength,range,shinLength)-thighRest;
    ankleLine=aim-lawCos(shinLength,range,thighLength)-shinRest;
  } else {
    hipAngle=.15*k;
    const kneeY=lower.position.y-.336*Math.cos(hipAngle)+.021*Math.sin(hipAngle);
    const ankleY=.075+.018*Math.sin(k*Math.PI);
    ankleLine=-Math.acos(THREE.MathUtils.clamp((kneeY-ankleY)/shinLength,-1,1))-shinRest;
  }
  thigh.rotation.x=mix(thigh.rotation.x,hipAngle,blend);
  thigh.rotation.y*=1-blend;
  thigh.rotation.z*=1-blend;
  shin.rotation.x=mix(shin.rotation.x,ankleLine-hipAngle,blend);
  shin.rotation.y*=1-blend;
  shin.rotation.z*=1-blend;
  foot.rotation.x=mix(foot.rotation.x,-(thigh.rotation.x+shin.rotation.x),blend);
  foot.rotation.y*=1-blend;
  foot.rotation.z*=1-blend;
  thigh.position.y*=1-blend;
  // Blend the step out without dragging the boot through the floor.
  if(blend<1)
    thigh.position.y+=Math.max(0,-soleClearance(thigh,shin,foot,lower))*ease(k,0,.004);
}

// Reconstruct the cinematic stride from a ground-plane target, so turning
// the root does not send the front foot through the floor. The knee is
// solved in the plane that points towards the toes, not towards the camera.
const ankle=new THREE.Vector3(), ankleDir=new THREE.Vector3(), kneeDir=new THREE.Vector3();
const bend=new THREE.Vector3(), restThigh=new THREE.Vector3(), restShin=new THREE.Vector3(0,-.36,.012).normalize();
const turnThigh=new THREE.Quaternion(), turnShin=new THREE.Quaternion(), plantBoot=new THREE.Quaternion(), ankleFoot=new THREE.Quaternion();
const toeEuler=new THREE.Euler();
const ankleReach=Math.hypot(.016,.336,.021);
const liveFoot=new THREE.Vector4(), priorFoot=new THREE.Vector4();
function stepTarget(target,legSide,direction,side,travel) {
  const lead=legSide===side;
  const lateral=direction==='left'||direction==='right';
  const top=direction==='top', back=direction==='back';
  const move=lead ? ease(travel,.05,.57) : ease(travel,.57,.97);
  // The lead foot lifts while the rear foot bears weight; the rear foot
  // catches up only after the first foot lands.
  const phase=lead ? THREE.MathUtils.clamp((travel-.05)/.52,0,1)
    : THREE.MathUtils.clamp((travel-.57)/.40,0,1);
  const lift=Math.sin(phase*Math.PI)**2;
  const width=lead ? .07+.17*move : .028+.10*move;
  const advance=lateral ? (lead?-.12*move:.074*(1-move)) :
    top ? (lead?-.14*move:.026*(1-move)) :
    back ? (lead?-.26*move:.27*(1-move)+.075) :
      lead?-.34*move:.13*(1-move)+.08;
  return target.set(legSide*width,lift*(top?.10:.12),advance,legSide*(lateral?.40:.13));
}

function steppingLeg(limb,lower,direction,side,drive,travel,carryDir,carrySide,carryDrive,carryTravel,energy,pivot,extraLift=0) {
  const {thigh,shin,foot,side:legSide}=limb;
  const activeWeight=drive/Math.max(.0001,drive+carryDrive);
  const weight=Math.min(1,drive+carryDrive);
  stepTarget(priorFoot,legSide,carryDir,carrySide,carryTravel);
  stepTarget(liveFoot,legSide,direction,side,travel);
  liveFoot.multiplyScalar(activeWeight);
  priorFoot.multiplyScalar(1-activeWeight);
  liveFoot.add(priorFoot).multiplyScalar(weight);
  let lift=liveFoot.y+extraLift;
  const lateral=direction==='left'||direction==='right'||carryDir==='left'||carryDir==='right';
  ankle.set(legSide*.205+liveFoot.x,.075+lift,-.012+liveFoot.z);
  let toeYaw=liveFoot.w;
  if(pivot?.w>0) {
    ankle.x=mix(ankle.x,pivot.x,pivot.w);
    ankle.z=mix(ankle.z,pivot.z,pivot.w);
    lift*=1-pivot.w;
    ankle.y=.075+lift;
    toeYaw=mix(toeYaw,pivot.y,pivot.w);
  }
  const toePitch=lift*(legSide===side?-3.4:2.1);
  return solveFoot(limb,lower,ankle,legSide*(lateral?.48:.24),toeYaw,toePitch,lift,energy);
}

function solveFoot(limb,lower,target,outward,toeYaw,toePitch,lift,energy) {
  const {thigh,shin,foot}=limb;
  ankle.copy(target).sub(thigh.position).sub(lower.position);
  const maxReach=ankleReach+shinLength-.00001;
  const radial=Math.hypot(ankle.x,ankle.z);
  const radialLimit=Math.sqrt(Math.max(0,maxReach*maxReach-ankle.y*ankle.y));
  // Truncate an overextended stride horizontally, not vertically.
  if(radial>radialLimit) { ankle.x*=radialLimit/radial; ankle.z*=radialLimit/radial; }
  const reach=THREE.MathUtils.clamp(ankle.length(),.04,maxReach);
  ankleDir.copy(ankle).normalize();
  bend.set(outward,0,-1);
  bend.addScaledVector(ankleDir,-bend.dot(ankleDir)).normalize();
  const along=(ankleReach*ankleReach+reach*reach-shinLength*shinLength)/(2*reach);
  const height=Math.sqrt(Math.max(0,ankleReach*ankleReach-along*along));
  kneeDir.copy(ankleDir).multiplyScalar(along).addScaledVector(bend,height);
  restThigh.copy(shin.position).normalize();
  turnThigh.setFromUnitVectors(restThigh,bend.copy(kneeDir).normalize());
  bend.copy(ankleDir).multiplyScalar(reach).sub(kneeDir).normalize();
  turnShin.setFromUnitVectors(restShin,bend).premultiply(plantBoot.copy(turnThigh).invert());
  plantBoot.setFromEuler(toeEuler.set(toePitch,toeYaw,0));
  plantBoot.premultiply(ankleFoot.copy(turnThigh).multiply(turnShin).invert());
  thigh.quaternion.slerp(turnThigh,energy);
  shin.quaternion.slerp(turnShin,energy);
  foot.quaternion.slerp(plantBoot,energy);
  // Retain floor contact while blending to and from the original idle.
  const low=soleClearance(thigh,shin,foot,lower);
  thigh.position.y+=(low<0 ? -low : -low*(1-ease(lift,0,.026)))*ease(energy,0,.22);
}

// Rescue-stage root movement is expressed relative to its initial front/right
// axes. Rotate the deterministic planted targets back into the moving rig;
// no previous-frame state is needed when scrubbing or replaying the shot.
const stageHeightInRigUnits=1.57, verticalAxis=new THREE.Vector3(0,1,0);
const leftPivot=new THREE.Vector4(), rightPivot=new THREE.Vector4(), savedTarget=new THREE.Vector3(), landingTarget=new THREE.Vector3();
const backCue=counterWindows.find(beat=>beat.direction==='back');
const lastCue=counterWindows.at(-1);
const backPivotTime=backCue.ready+.08,backLandTime=backCue.ready+.268;
const fallStart=lastCue.follow+.07,fallLanding=lastCue.follow+.34,fallSettle=lastCue.follow+.88;
function captureAnchor(t,x,z,yaw=0) {
  const c=examCinematicBoss({phase:'rescue',clock:t});
  const position=new THREE.Vector3(x,.075,z).applyAxisAngle(verticalAxis,c.turn);
  position.x+=stageHeightInRigUnits*c.rootLat;
  position.z-=stageHeightInRigUnits*(c.rootLong-.065*c.stagger);
  return {position,yaw:c.turn+yaw};
}
const pivotAnchor=captureAnchor(backPivotTime,-.268,.092,-.14);
const backLandAnchor=captureAnchor(backLandTime,.442,-.278,.13);
const trailAnchor=captureAnchor(fallStart,-.284,.036,-.13);
const catchAnchor=captureAnchor(fallStart,.305,-.164,.13);
const settleAnchor=captureAnchor(fallSettle,.091,-.009);
function fromAnchor(target,point,c) {
  target.copy(point);
  target.x-=stageHeightInRigUnits*c.rootLat;
  target.z+=stageHeightInRigUnits*(c.rootLong-.065*c.stagger);
  return target.applyAxisAngle(verticalAxis,-c.turn);
}
function fallStep(limb,lower,c,t,ground) {
  const progress=ease(t,fallStart,fallLanding);
  const lift=.082*Math.sin(Math.PI*progress);
  fromAnchor(savedTarget,catchAnchor.position,c);
  fromAnchor(landingTarget,settleAnchor.position,c);
  landingTarget.lerp(savedTarget,1-progress);
  landingTarget.y+=lift;
  const yaw=mix(catchAnchor.yaw,settleAnchor.yaw,progress)-c.turn;
  // Undo the ordinary posture correction before solving for this new target.
  limb.thigh.position.y*=1-ground;
  solveFoot(limb,lower,landingTarget,.03,yaw,-2.5*lift,lift,ground);
}

function trailFloor(limb,lower,c,t,ground) {
  const pull=ease(t,fallLanding,fallLanding+.22);
  const lift=.063*Math.sin(pull*Math.PI);
  fromAnchor(landingTarget,trailAnchor.position,c);
  landingTarget.y+=lift;
  limb.thigh.position.y*=1-ground;
  solveFoot(limb,lower,landingTarget,-.23,trailAnchor.yaw-c.turn,1.8*lift,lift,ground);
}

function counterAngles(direction,path,wind) {
  const side=direction==='left'||direction==='right',top=direction==='top';
  return [
    top ? .77+.13*wind+2.04*path : side ? 1.18+.15*wind-.46*path : 1.18+.14*wind-.51*path,
    top ? -.31+.26*path : side ? .79-2.14*path : (direction==='back'?-1.25:-1.02)+1.24*path,
    top ? .23-.10*path : side ? -.05+.34*path : .35-.40*path,
    .19+.62*wind+(top?-.20:.06)*path,
    .13+.14*wind,
    side?-.17-.26*path:.26+.31*path,
    .24*wind-.24*path,
  ];
}

// Late support on the left palm. Aim the wrist at a fixed ground-space
// point so the shoulder can shudder and breathe over a hand that stays planted.
const braceAim=new THREE.Vector3(), braceAxis=new THREE.Vector3(), braceKnee=new THREE.Vector3();
const braceBend=new THREE.Vector3(), braceUpperRest=new THREE.Vector3(), braceLowerRest=new THREE.Vector3();
const braceShoulder=new THREE.Quaternion(), braceElbow=new THREE.Quaternion(), braceHand=new THREE.Quaternion();
const braceLocal=new THREE.Quaternion(), braceTilt=new THREE.Euler(.66,-.20,.07);
function bracePalm(limb,body,weight,settled) {
  const {arm,fore,hand}=limb;
  braceLocal.copy(body.quaternion).invert();
  braceAim.set(-.37,.165-.0192*settled,-.49).sub(body.position).applyQuaternion(braceLocal).sub(arm.position);
  const a=fore.position.length(),b=hand.position.length();
  const reach=THREE.MathUtils.clamp(braceAim.length(),.05,a+b-.00001);
  braceAxis.copy(braceAim).normalize();
  braceBend.set(-.46,-.10,.75).addScaledVector(braceAxis,-(-.46*braceAxis.x-.10*braceAxis.y+.75*braceAxis.z)).normalize();
  const along=(a*a+reach*reach-b*b)/(2*reach);
  braceKnee.copy(braceAxis).multiplyScalar(along).addScaledVector(braceBend,Math.sqrt(Math.max(0,a*a-along*along)));
  braceUpperRest.copy(fore.position).normalize();
  braceLowerRest.copy(hand.position).normalize();
  braceShoulder.setFromUnitVectors(braceUpperRest,braceBend.copy(braceKnee).normalize());
  braceBend.copy(braceAxis).multiplyScalar(reach).sub(braceKnee).normalize();
  braceElbow.setFromUnitVectors(braceLowerRest,braceBend).premultiply(braceLocal.copy(braceShoulder).invert());
  braceHand.setFromEuler(braceTilt).premultiply(braceLocal.copy(body.quaternion).multiply(braceShoulder).multiply(braceElbow).invert());
  arm.quaternion.slerp(braceShoulder,weight);
  fore.quaternion.slerp(braceElbow,weight);
  hand.quaternion.slerp(braceHand,weight);
}

function poseJudge(model, s, time, reveal) {
  const {form,lower,body,breast,head,jaw,scarf,streamer,wing,skirts,limbs,scraps}=model;
  const giant=ease(s.bossScale ?? s.zoom ?? 1.7,2.3,5.1);
  const h=s.hazard,p=clamp(h?.progress ?? 0),effort=h?ease(p,0,.83):0;
  const strike=h?.phase==='impact'?1:ease(p,.77,1);
  const miss=s.grabMiss?(s.recovery ?? 1)*.52+.41:0;
  const sweep=h?.kind==='sweep'?effort:0,stomp=h?.kind==='stomp'?effort:0,grab=h?.kind==='grab'?effort:0;
  const c=s.cinematicBoss;
  const last=c?0:s.phase==='finisher'?ease(s.clock || 0,0,.94):0;
  const lift=clamp(c?.lift ?? 0),release=clamp(c?.release ?? 0);
  const raise=lift*(1-release),stagger=clamp(c?.stagger ?? 0),collapse=clamp(c?.collapse ?? 0),counter=clamp(c?.counter ?? 0);
  const ss=c?.staggerSide ?? 1;
  const reaction=c?.counterDirection;
  const sidestep=reaction==='left'||reaction==='right', overhead=reaction==='top', turnback=reaction==='back';
  const cs=c?.counterSide || (reaction==='right'?1:-1);
  const wind=clamp(c?.counterWindup ?? 0), swing=clamp(c?.counterProgress ?? 0);
  const search=clamp(c?.search ?? 0), searchingSide=c?.searchSide ?? 0, turn=c?.headTurn ?? 0;
  const k=clamp(c?.kneel ?? 0), up=clamp(c?.lookUp ?? 0);
  const breath=Math.sin(time*2.45)*.006*k;
  const brace=ease(k,.12,.73)*(1-.13*collapse);
  const give=ease(k,0,.76);
  const carryDir=c?.carryDirection, carrySide=c?.carrySide || cs;
  const carry=carryDir?clamp(c?.carry ?? 0)*(1-give):0;
  const carryPath=clamp(c?.carryProgress ?? 1),carryTravel=clamp(c?.carryTravel ?? 1);
  const steps=reaction?clamp(c?.step ?? 0)*(1-ease(k,0,.42)):0;
  const rawTravel=clamp(c?.stepTravel ?? swing);
  const canPlant=s.phase==='rescue' && Number.isFinite(c?.rootLong) && Number.isFinite(c?.rootLat) && Number.isFinite(c?.turn);
  const clock=s.clock ?? 0;
  const travel=canPlant && turnback?clamp(rawTravel*1.88):rawTravel;
  leftPivot.w=rightPivot.w=0;
  let rightLift=0;
  if(canPlant && turnback) {
    const pin=ease(clock,backPivotTime-.043,backPivotTime+.006)
      *(1-ease(clock,backPivotTime+.103,backPivotTime+.210));
    rightLift=.078*ease(clock,backPivotTime-.049,backPivotTime+.033)
      *(1-ease(clock,backPivotTime+.093,backLandTime-.024));
    const land=ease(clock,backLandTime-.034,backLandTime+.018)
      *(1-ease(clock,backLandTime+.105,backLandTime+.235));
    if(pin>0) {
      fromAnchor(savedTarget,pivotAnchor.position,c);
      leftPivot.set(savedTarget.x,pivotAnchor.yaw-c.turn,savedTarget.z,pin);
    }
    if(land>0) {
      fromAnchor(savedTarget,backLandAnchor.position,c);
      rightPivot.set(savedTarget.x,backLandAnchor.yaw-c.turn,savedTarget.z,land);
    }
  }
  const stepSide=c?.stepSide || cs;
  const settleSteps=Math.min(1,steps+carry);
  const stepEnergy=ease(settleSteps,0,.26);
  const action=counter*(1-ease(k,0,.72));
  const load=ease(travel,0,.46)*(1-ease(travel,.62,1));
  const move=clamp(s.move ?? .5);
  const stride=!h&&!miss&&s.phase==='fight'&&!s.recovery?Math.sin(time*(7.7-2.2*giant))*.29*move:0;
  const open=1-reveal,hit=s.hit || 0;
  form.scale.set(1-open*.68,.84+reveal*.16,1-open*.29);
  body.rotation.set(.16+.19*grab+.39*miss-.13*stomp-.15*last-hit*.09-.24*raise-.24*stagger+.30*collapse,
    sweep*(h?.side ?? 1)*(.53-.94*strike)+cs*action*(sidestep ? .30-.86*swing : overhead ? -.22+.47*swing : -.38+.75*swing)+.22*search*searchingSide+.32*stagger*ss,
    -.091*sweep*(h?.side ?? 1)+.24*stagger*ss-.12*counter*cs);
  const lateralLean=(sidestep?.075:.035)*stepSide*steps*load+carrySide*carry*.044;
  const pelvisDrop=settleSteps*.074+steps*(.071*load+(overhead?.035*wind:0));
  const pelvisSlide=.24*k+steps*(sidestep?.016:turnback?.038:-.067)*load+carry*.023;
  lower.position.set(lateralLean-.067*k,.774-kneelDrop*k-pelvisDrop,pelvisSlide);
  body.position.set(-.128*give+lateralLean,.782-.14*miss-.055*grab*strike-.087*collapse
    -kneelDrop*k-pelvisDrop-.092*give+breath,pelvisSlide-.145*give);
  body.rotation.x+=(-1.01-.32*collapse)*give+breath+action*(overhead ? .31*wind-.52*swing : -.32*wind+.28*swing)+(carryDir==='top'?-.54:.17)*carry;
  body.rotation.y+=carrySide*carry*(carryDir==='top'?.12:-.17)+.19*give;
  body.rotation.z+=give*.36+search*.08*searchingSide-action*cs*(sidestep?.15:.06)*swing+.12*carry*carrySide;
  breast.position.set(0,.192-.052*giant,-.155-.030*giant);
  breast.rotation.x=-.095*giant;
  head.rotation.set(-.055-.18*giant-.10*grab+.16*miss+hit*.12-.18*raise-.24*stagger+.20*collapse,
    -.049+.10*sweep*(h?.side ?? 1)+.22*stagger*ss,-.045+.12*stomp+.14*stagger*ss);
  // The claws overshoot; the eyes stay on the empty space, then check back
  // across the body. A tilted skull and a briefly slack, open jaw read as doubt.
  head.rotation.y-=1.02*turn;
  head.rotation.y+=carrySide*carry*.13-.24*give+.07*up;
  head.rotation.z+=search*.39*searchingSide-.23*give;
  head.rotation.x+=.15*search-.18*give+1.87*up+action*(overhead?.81+.31*swing:.11-.23*swing);
  // The muzzle faces -Z, so a lower-jaw opening rotates negatively about X.
  jaw.rotation.x=-(.13+.035*Math.sin(time*2.7)+.42*effort*(.7+.3*strike)+hit*.11+.28*stagger+.24*counter+.30*raise);
  const lineTime=c?.lineTime;
  const talking=Number.isFinite(lineTime)&&lineTime>=0&&lineTime<1.25
    ? Math.sin(Math.PI*lineTime/1.25)*(.48+.52*Math.abs(Math.sin(lineTime*10))) : 0;
  jaw.rotation.x-=.31*search+.22*up+.29*talking;
  scarf.rotation.z=-.05+Math.sin(time*2.4)*.065+sweep*.11;
  streamer.rotation.x=-.14+Math.sin(time*3.0)*.16+grab*.24+.43*stagger;
  for(const [i,limb] of limbs.entries()){
    const {side,arm,fore,hand,fingers,thumb,thigh,shin,foot}=limb;
    const lead=(h?.side || -1)===side?1:0,raised=side===-1?stomp*(1-strike):0;
    const hoist=side===-1?raise:raise*.08;
    const retaliate=side===cs?action:0;
    thigh.position.set(side*(.105+.037*giant),0,0);
    thigh.rotation.set(stride*side+.14*miss+.96*raised+.36*collapse,0,side*(.10+.055*giant+.11*collapse));
    shin.rotation.set(-.08-Math.abs(stride)*.57-1.17*raised-.48*collapse,0,0);
    foot.rotation.set(0,0,0);
    if(stepEnergy>0)steppingLeg(limb,lower,reaction,stepSide,steps,travel,carryDir,carrySide,carry,carryTravel,stepEnergy,side<0?leftPivot:rightPivot,side>0?rightLift:0);
    if(k>0)kneelingLeg(limb,lower,k);
    if(canPlant && clock>=fallStart-.05) {
      if(side>0) {
        const secure=ease(clock,fallStart-.05,fallStart+.025);
        fallStep(limb,lower,c,clock,secure);
      } else if(clock<fallLanding+.235) {
        // Keep the rear boot planted while the right foot repositions, then
        // raise it just clear and let the left knee take over its weight.
        const hold=ease(clock,fallStart-.022,fallStart+.040)
          *(1-ease(clock,fallLanding+.010,fallLanding+.235));
        if(hold>0)trailFloor(limb,lower,c,clock,hold);
      }
    }
    arm.rotation.set(.22-stride*side+.32*stomp+(lead ? .74 : .32)*sweep+grab*(1.42+.22*strike)+.82*miss+
      (side===-1?2.08:.68)*last+2.03*hoist+.43*stagger,0,
      side*(.155+.145*stomp+(lead ? .78 : .28)*sweep+.27*grab+.49*last-.11*hoist)+.21*stagger*ss,'XYZ');
    arm.scale.y=1+(lead ? .65 : .28)*sweep+.41*grab*strike+.44*miss+.10*hoist;
    fore.rotation.set(.21+.22*stomp+.27*sweep+.34*grab-.12*miss+.53*hoist-.17*stagger,0,-side*.09);
    fore.scale.y=1+.16*sweep+.20*grab*strike;
    hand.rotation.set(.16*stagger-.21*hoist,side*(.15+.35*sweep+.22*grab+.14*hoist),-side*.05);
    hand.scale.x=1+.21*grab*(1-strike);
    const hang=side===searchingSide?search:0;
    const trailing=side===carrySide?carry*.92:0;
    const parryGuard=side!==cs?action:0;
    const carryGuard=side!==carrySide?carry*.83:0;
    const guard=Math.min(1,parryGuard+carryGuard);
    // Keep a live guard underneath either cut. Fading the last cut should
    // uncover the new guard gradually, not switch to it on the final frame.
    arm.rotation.x+=(overhead?.61:.39)*parryGuard+(carryDir==='top'?.61:.39)*carryGuard;
    arm.rotation.z+=side*.25*guard;
    fore.rotation.x+=.44*guard;
    const activeArm=Math.min(1,retaliate+hang*(sidestep?.58:.16));
    if(activeArm>0 || trailing>0) {
      // A new cut grows out of the previous follow-through. For consecutive
      // same-hand cuts, blend the angles before mixing with the rest pose.
      const live=counterAngles(reaction,retaliate>0?swing:1,wind);
      const prior=counterAngles(carryDir,carryPath,0);
      const w=activeArm/(activeArm+trailing);
      const a=Math.min(1,activeArm+trailing);
      const jointAngle=i=>mix(prior[i],live[i],w);
      arm.rotation.reorder('YXZ');
      arm.rotation.x=mix(arm.rotation.x,jointAngle(0),a);
      arm.rotation.y=mix(arm.rotation.y,side*jointAngle(1),a);
      arm.rotation.z=mix(arm.rotation.z,side*jointAngle(2),a);
      fore.rotation.x=mix(fore.rotation.x,jointAngle(3),a);
      fore.rotation.z-=side*jointAngle(4)*a;
      hand.rotation.y-=side*jointAngle(5)*a;
      hand.rotation.x+=jointAngle(6)*a;
    }
    if(give>0) {
      if(side<0) {
        arm.rotation.x=mix(arm.rotation.x,.71,give);
        arm.rotation.z=mix(arm.rotation.z,-.37,give);
        fore.rotation.x=mix(fore.rotation.x,.24,give);
        bracePalm(limb,body,brace,ease(k,.64,.95));
      } else {
        // The spare hand protects the ribs rather than mirroring the brace.
        arm.rotation.reorder('YXZ');
        arm.rotation.x=mix(arm.rotation.x,.87,give);
        arm.rotation.y=mix(arm.rotation.y,-.39,give);
        arm.rotation.z=mix(arm.rotation.z,.45,give);
        fore.rotation.x=mix(fore.rotation.x,1.47,give);
        fore.rotation.z=mix(fore.rotation.z,.43,give);
        hand.rotation.x=mix(hand.rotation.x,-.59,give);
      }
    }
    fingers.forEach((finger,k)=>{
      finger.rotation.x=.13+.055*k+(grab*strike+.92*hoist+.10*retaliate)*.68-.43*release;
      finger.rotation.z=(k-1.5)*(.052+.085*grab*(1-strike)+.115*retaliate+.07*hang);
      if(give>0) {
        finger.rotation.x=mix(finger.rotation.x,side<0?.16+.022*k:.54,give);
        finger.rotation.z=mix(finger.rotation.z,(k-1.5)*(side<0?.21:.06),give);
      }
    });
    thumb.rotation.x=.21*hoist+.21*grab*strike-.13*release;
    wing[i].rotation.y=side*(.29*open-.10*stomp-.23*last-.12*raise+.18*stagger);
    wing[i].rotation.z=side*(.31*open+.033*Math.sin(time*3.1+i)-.09*grab-.14*sweep-.23*last-.07*giant-.09*raise+.08*stagger);
    skirts[i].rotation.x=.10+side*stride*.30+.36*miss+.30*stagger;
    skirts[i].rotation.z=side*(.06+.13*grab+.23*open);
    const scrap=scraps[i];
    scrap.visible=open<.19 && collapse<.85;
    scrap.position.set(side*(.433+.023*Math.sin(time*2.7+i)),1.021+.036*Math.cos(time*2.3+i)-kneelDrop*k,.23+lower.position.z);
    scrap.rotation.set(.21*Math.sin(time*2.3+i),side*(.48+.1*Math.sin(time*1.6)),-side*.30);
  }
}

export function createExamNightmare({ scene, quiet = false }) {
  const group = joint(scene, 'exam-nightmare');
  const color = palette();
  const human = campusFigure(group, color);
  const judge = judgeFigure(group, color);

  function pose(s, time = 0) {
    const transition = s.phase === 'transition';
    const clock = s.clock || 0;
    const awake = s.chapter === 2 || (transition && clock >= .85);
    const reveal = transition && !quiet ? ease(clock,.75,1.70) : 1;
    const t = quiet ? 0 : time;
    human.group.visible = !awake;
    judge.form.visible = awake;
    if (awake) {
      poseJudge(judge,s,t,reveal);
    } else {
      poseCampus(human,s,t);
      const fold = transition && !quiet ? ease(clock,.50,.85) : 0;
      human.group.scale.set(1-fold*.69,1-fold*.08,1-fold*.18);
    }
  }

  pose({ chapter: 1, phase: 'intro' });
  return { group, pose, rig: judge };
}
