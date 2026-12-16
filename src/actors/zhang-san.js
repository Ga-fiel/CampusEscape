import * as THREE from '../../vendor/three/three.module.js';
import { mergeGeometries } from '../../vendor/three/addons/utils/BufferGeometryUtils.js';
import { makeInkMaterial, INK } from '../presentation/render.js';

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

// Nightmare: torn answer sheets wrap a graphite void, with the same left
// scarf knot and three uneven brush marks as Zhang San's school uniform.
function judgeFigure(scene, color) {
  const form = joint(scene, 'torn-paper-examiner');
  const body = joint(form, 'folded-torso', 0,.782);
  volume(body,color.graphite,[
    [-.072,0,.022,.148,.127],[.018,0,.016,.165,.130],[.151,-.012,.006,.147,.123],
    [.325,.01,.018,.237,.158],[.402,.027,.010,.211,.128],[.463,.003,.016,.071,.067],
  ],true);
  // Large dark spines and pale torn leaf edges read at arena scale. Leave
  // the attackable seal unobstructed between them, including from below.
  const binding = joint(body, 'answer-book-binding');
  for (const side of [-1,1]) {
    cut(binding,color.reverse,[
      [side*.149,.433,-.093],[side*.241,.383,-.103],[side*.211,.258,-.113],
      [side*.176,.134,-.128],[side*.138,.086,-.138],[side*.133,.174,-.150],
      [side*.192,.332,-.148],
    ]);
    cut(binding,color.paper,[
      [side*.155,.394,-.118],[side*.216,.373,-.139],[side*.185,.274,-.151],
      [side*.167,.262,-.157],[side*.184,.321,-.160],[side*.148,.358,-.145],
    ]);
    for (let i=0;i<4;i++) {
      stroke(binding,i===1?color.red:color.blue,[side*(.150+i*.012),.111+i*.036,-.159],
        [side*(.181+i*.012),.157+i*.039,-.151],i===1?.017:.011);
    }
  }
  const breast = joint(body, 'examiner-score-seal', 0,.192,-.151);
  volume(breast,color.graphite,[[-.096,0,.041,.078,.055],[.043,0,.047,.103,.059],[.08,0,.034,.085,.043]],true);
  cut(breast,color.paper,[[-.123,-.123,.013],[-.108,.055,-.018],[-.053,.119,-.016],
    [.078,.073,-.018],[.120,.028,-.009],[.095,-.128,.017],[.027,-.112,.001],[-.002,-.163,.010]]);
  cut(breast,color.reverse,[[-.105,.056,-.022],[-.055,.119,-.02],[-.048,.060,-.023]]);
  cut(breast,color.reverse,[[.095,-.119,.013],[.064,-.076,-.003],[.005,-.109,.008],[.027,-.092,-.008]]);
  const seal = [[-.071,.005,-.025],[-.057,.062,-.033],[-.012,.079,-.035],[.046,.060,-.036],
    [.073,.020,-.028],[.056,-.029,-.019],[.003,-.059,-.015],[-.056,-.051,-.017],[-.078,-.012,-.023]];
  seal.slice(1).forEach((p,i) => stroke(breast,color.red,seal[i],p,.014-i*.0006));
  stroke(breast,color.red,[-.037,.039,-.044],[.032,-.024,-.026],.023);
  stroke(breast,color.red,[-.041,-.032,-.029],[.049,.048,-.042],.020,.44);

  volume(body,color.red,[[.403,-.028,0,.074,.093],[.465,-.020,-.005,.115,.094],
    [.532,-.004,.013,.069,.076]],true);
  const scarf = joint(body, 'nightmare-red-ribbon', -.075,.462,-.077);
  cut(scarf,color.score,[[-.115,.033,.045],[.021,.087,-.017],[.050,.034,-.040],
    [.091,-.013,-.060],[.013,-.081,-.096],[-.043,-.059,-.077],[-.106,-.137,-.080],[-.083,-.048,-.052]]);
  const streamer = joint(scarf, 'torn-red-tail', -.076,-.098,-.073);
  cut(streamer,color.score,[
    [-.018,.083,.028],[.043,.027,-.015],[.033,-.051,-.039],[.079,-.124,-.021],
    [.129,-.149,.036],[.083,-.185,.014],[.073,-.223,.026],[.020,-.169,-.020],[-.019,-.080,-.016],
  ]);
  // Narrow fold faces accent the papers without creating a solid ring or a second
  // target in front of the score seal.
  const wing = [-1,1].map(side => {
    const fold = joint(body, 'unfolding-shoulder',side*.165,.344,.098);
    const tips = side === -1
      ? [[0,-.185,-.025],[-.126,-.106,-.045],[-.242,-.132,-.013],[-.199,.007,-.039],
        [-.339,.152,.021],[-.239,.126,-.013],[-.168,.282,.019],[-.106,.248,-.028],[.020,.050,-.079]]
      : [[-.025,-.15,-.029],[.121,-.174,-.012],[.181,-.091,-.035],[.320,-.080,.028],
        [.251,.066,-.035],[.322,.094,.041],[.247,.191,.038],[.095,.132,-.063],[.008,.037,-.083]];
    cut(fold,color.paper,tips);
    const backing = joint(fold, 'offset-shoulder-pages', side*.046,.014,.042);
    cut(backing,color.reverse,[
      [side*.041,-.132,-.031],[side*.179,-.207,.029],[side*.245,-.113,.019],
      [side*.301,-.137,.096],[side*.277,-.027,.044],[side*.352,.094,.051],
      [side*.182,.098,-.025],[side*.079,.171,-.015],
    ]);
    cut(backing,color.paper,[
      [side*.301,-.137,.094],[side*.266,-.105,.054],[side*.251,-.077,.038],
      [side*.332,.062,.049],[side*.352,.094,.049],[side*.277,-.027,.042],
    ]);
    cut(fold,color.reverse,[tips[1],tips[2],tips[3],[side*.093,.068,-.064]]);
    cut(fold,color.reverse,[tips[5],tips[6],tips[7],[side*.121,.084,-.071]]);
    for (const [y,i] of [[-.076,0],[-.018,1],[.053,2],[.105,3]]) {
      const from = [side*(.095+i*.015),y,-.083], to = [side*(.165+i*.026),y+.021,-.052];
      stroke(fold, i===2 ? color.red : color.blue, from,to,i===2?.015:.009);
    }
    return fold;
  });

  const head = joint(body, 'split-paper-mask',.005,.593,-.004);
  volume(head,color.graphite,[
    [-.147,.006,.022,.051,.071],[-.103,.010,.010,.106,.097],
    [.035,.009,.024,.117,.111],[.125,-.009,.019,.107,.087],[.162,-.018,.033,.070,.061],
  ],true);
  const left = joint(head, 'torn-mask-leaf');
  cut(left,color.paper,[
    [-.139,-.027,-.049],[-.121,.123,-.046],[-.060,.142,-.092],[.014,.121,-.106],
    [-.008,.049,-.138],[.016,-.010,-.148],[-.024,-.055,-.131],[-.003,-.094,-.118],[-.045,-.142,-.075],
  ]);
  cut(left,color.reverse,[[-.139,-.027,-.051],[-.121,.123,-.049],[-.101,.050,-.114],
    [-.076,-.045,-.119],[-.045,-.142,-.077]]);
  stroke(left,color.graphite,[-.092,.027,-.123],[-.032,.006,-.151],.024,.65);
  stroke(left,color.red,[-.10,.049,-.127],[-.043,.031,-.153],.008,.52);

  const cheekLining = joint(head, 'creased-cheek-pages');
  for (const side of [-1,1]) {
    cut(cheekLining,color.paper,[
      [side*.107,.094,.006],[side*.160,.087,-.004],[side*.167,.021,-.023],
      [side*.131,-.088,-.049],[side*.102,-.105,-.030],[side*.117,-.022,-.046],
    ]);
    stroke(cheekLining,color.red,[side*.144,.052,-.022],[side*.151,-.004,-.037],.013);
  }
  const right = joint(head, 'graded-mask-leaf');
  cut(right,color.paper,[
    [.041,.141,-.078],[.122,.116,-.056],[.139,.024,-.068],[.115,-.066,-.091],
    [.061,-.129,-.104],[.014,-.147,-.081],[.034,-.101,-.133],[.011,-.054,-.144],
    [.040,-.018,-.152],[.022,.038,-.148],[.039,.059,-.145],
  ]);
  cut(right,color.reverse,[[.139,.024,-.070],[.126,.102,-.068],[.107,.042,-.120],
    [.096,-.031,-.134],[.061,-.129,-.106],[.115,-.066,-.093]]);
  stroke(right,color.graphite,[.053,.006,-.160],[.110,.031,-.125],.025,.71);
  stroke(right,color.red,[.052,.011,-.163],[.082,.022,-.146],.009,.55);
  threads(right,color.red,.074,-.042,-.148,.77);

  // A broken page header crowns the mask, with a different silhouette on each side.
  const title = joint(head, 'torn-page-header',0,.107,.019);
  cut(title,color.paper,[
    [-.137,-.038,-.007],[-.123,.079,-.022],[-.090,.048,-.050],[-.057,.176,-.016],
    [-.038,.111,-.071],[-.018,.134,-.064],[.036,.067,-.094],[.079,.081,-.068],
    [.124,.026,-.029],[.109,-.027,-.006],[.018,-.001,-.071],
  ]);
  cut(title,color.reverse,[[-.123,.079,-.024],[-.098,-.021,-.055],[-.057,.176,-.018],[-.090,.048,-.052]]);
  stroke(title,color.red,[-.074,.075,-.078],[-.041,.091,-.092],.010);
  stroke(title,color.blue,[-.062,.044,-.085],[.076,.027,-.086],.011);

  const skirts = [-1,1].map(side => {
    const leaf = joint(body, 'hanging-exam-leaf', side*.072,-.012,-.066);
    cut(leaf,color.paper,[[0,.056,-.048],[side*.110,.023,-.046],[side*.159,-.269,.003],
      [side*.103,-.244,-.026],[side*.043,-.326,-.011],[side*.012,-.248,-.043],[-side*.022,-.230,-.093]]);
    cut(leaf,color.reverse,[[side*.110,.023,-.048],[side*.159,-.269,.001],[side*.103,-.244,-.028],
      [side*.060,-.123,-.062]]);
    for(let i=0;i<4;i++) stroke(leaf,color.blue,[0,-.069-.043*i,-.083],
      [side*(.078+.008*i),-.058-.043*i,-.059],.009);
    stroke(leaf,color.red,[side*.044,-.016,-.074],[side*.052,-.230,-.073],.012);
    cut(leaf,color.reverse,[[side*.095,-.119,-.043],[side*.156,-.134,-.013],
      [side*.207,-.349,.024],[side*.147,-.333,.009],[side*.129,-.375,.015],[side*.107,-.254,-.031]]);
    return leaf;
  });

  const lower = joint(form, 'examiner-hips',0,.774);
  volume(lower,color.graphite,[[-.084,0,.018,.137,.103],[.031,0,.017,.167,.135],[.068,0,.009,.160,.126]],true);
  const limbs = [-1,1].map(side => {
    const arm = joint(body, 'examiner-shoulder',side*.212,.333,.013);
    const fore = joint(arm, 'examiner-elbow',side*.02,-.285);
    const hand = joint(fore, 'paper-hand',0,-.28,-.009);
    volume(arm,color.graphite,[[-.302,0,0,.067,.062],[-.169,side*.013,.007,.088,.082],
      [.083,-side*.014,.021,.105,.093]],true);
    cut(arm,color.reverse,[[-side*.071,.066,-.071],[side*.081,.051,-.069],
      [side*.111,-.089,-.083],[side*.028,-.202,-.086],[-side*.031,-.054,-.099]]);
    volume(fore,color.graphite,[[-.275,0,.004,.044,.045],[-.157,0,.021,.083,.073],
      [-.041,side*.019,.025,.078,.075],[.030,0,.008,.063,.067]],true);
    cut(fore,color.paper,[[side*.052,.032,-.058],[side*.087,-.132,-.059],
      [side*.063,-.279,-.040],[.004,-.249,-.055],[-side*.037,-.190,-.078],[-side*.047,-.093,-.070]]);
    stroke(fore,color.red,[side*.014,-.071,-.083],[side*.031,-.224,-.070],.014);
    cut(fore,color.reverse,[
      [-side*.048,-.079,-.069],[-side*.090,-.143,-.041],[-side*.069,-.255,-.015],
      [-side*.036,-.215,-.082],[0,-.161,-.092],[-side*.032,-.151,-.086],
    ]);
    threads(fore,color.red,side*.021,-.163,-.094,.73);
    cut(hand,color.graphite,[[-.077,.041,-.031],[.075,.023,-.040],[.119,-.139,-.035],[.047,-.115,-.091],
      [.017,-.184,-.080],[-.028,-.112,-.101],[-.091,-.161,-.060],[-.058,-.058,-.099],[-.108,-.072,-.054]]);
    stroke(hand,color.red,[-.018,.026,-.045],[.013,-.107,-.110],.013);
    const thigh = joint(lower, 'examiner-hip',side*.105);
    const shin = joint(thigh, 'examiner-knee',side*.014,-.348);
    volume(thigh,color.graphite,[[-.363,0,.004,.065,.063],[-.034,side*.007,0,.089,.092],[.049,0,.012,.078,.097]],true);
    volume(shin,color.graphite,[[-.358,0,.019,.050,.050],[-.103,side*.006,.022,.076,.074],[.016,0,.004,.067,.066]],true);
    volume(shin,color.graphite,[[-.421,0,-.040,.082,.113],[-.357,0,-.061,.081,.12],[-.316,-side*.018,.002,.072,.065]],true);
    cut(shin,color.paper,[[-.054,-.005,-.064],[.070,-.028,-.053],[.035,-.205,-.062],[-.020,-.175,-.061]]);
    stroke(shin,color.red,[-.017,-.055,-.072],[.012,-.133,-.073],.010);
    return { side, arm, fore, hand, thigh, shin };
  });

  const scraps = [-1,1].map(side => {
    const piece = joint(form, 'released-page-scrap',side*.43,.989,.12);
    cut(piece,color.paper,[[-.061,-.089,.008],[.017,-.081,0],[.066,-.114,.026],
      [.043,.058,.011],[.001,.130,.023],[-.022,.068,-.023],[-.066,.077,0]]);
    stroke(piece,color.blue,[-.045,-.033,-.019],[.038,-.018,-.010],.011);
    stroke(piece,color.red,[-.017,-.063,-.023],[.002,.072,-.027],.008);
    return piece;
  });
  bake(form);
  return { form, body, breast, head, left, right, scarf, streamer, wing, skirts, limbs, scraps };
}

function poseJudge(model, s, time, reveal) {

  const { form, body, breast, head, left, right, scarf, streamer, wing, skirts, limbs, scraps } = model;
  const giant = ease(s.bossScale ?? s.zoom ?? 1.7, 2.3, 5.1);
  const h = s.hazard;
  const p = clamp(h?.progress ?? 0);
  const effort = h ? ease(p,0,.83) : 0;
  const strike = h?.phase === 'impact' ? 1 : ease(p,.77,1);
  const miss = s.grabMiss ? (s.recovery ?? 1)*.52+.41 : 0;
  const sweep = h?.kind === 'sweep' ? effort : 0;
  const stomp = h?.kind === 'stomp' ? effort : 0;
  const grab = h?.kind === 'grab' ? effort : 0;
  const last = s.phase === 'finisher' ? ease(s.clock || 0,0,.94) : 0;

  const move = clamp(s.move ?? .5);
  const stride = !h && !miss && s.phase === 'fight' && !s.recovery
    ? Math.sin(time*(7.7-2.2*giant))*.29*move : 0;
  const open = 1-reveal;
  const hit = s.hit || 0;
  form.scale.set(1-open*.66, .84+reveal*.16, 1-open*.24);
  body.rotation.set(.095 + .20*grab + .43*miss - .12*stomp - .17*last - hit*.07,
    sweep*(h?.side ?? 1)*(.48-.91*strike), -.083*sweep*(h?.side ?? 1));
  body.position.y = .782 - .14*miss - .055*grab*strike;
  breast.position.set(0, .192 - .055*giant, -.151 - .030*giant);
  breast.rotation.x = -.095*giant;
  head.rotation.set(-.095-.22*giant-.12*grab+.16*miss+hit*.13, -.064+.09*sweep*(h?.side ?? 1), -.066+.12*stomp);
  left.position.x = -.027*open - .010*last;
  right.position.x = .032*open + .009*last;
  right.rotation.y = -.18*open-.13*last;
  scarf.rotation.z = -.051+Math.sin(time*2.4)*.081+sweep*.12;
  streamer.rotation.x = -.14+Math.sin(time*3.0)*.184+grab*.27;
  for (const [i, limb] of limbs.entries()) {
    const { side, arm, fore, hand, thigh, shin } = limb;
    const lead = (h?.side || -1) === side ? 1 : 0;
    const raised = side===-1 ? stomp*(1-strike) : 0;
    thigh.position.x = side*(.105+.037*giant);
    thigh.rotation.set(stride*side+.14*miss+.96*raised,0,side*(.1+.055*giant));
    shin.rotation.x = -.08-Math.abs(stride)*.57-1.17*raised;
    arm.rotation.set(.20-stride*side+.27*stomp + (lead ? .69 : .31)*sweep +
      grab*(1.43 + .19*strike)+.82*miss+1.73*last,0,
      side*(.16+.15*stomp + (lead ? .78 : .28)*sweep+.28*grab+.52*last));
    arm.scale.y = 1+(lead ? .72 : .28)*sweep+.45*grab*strike+.50*miss;
    fore.rotation.set(.22+.23*stomp+.27*sweep+.36*grab-.12*miss,0,-side*.10);
    fore.scale.y = 1 + .18*sweep + .24*grab*strike;
    hand.rotation.y = side*(.13+.42*sweep+.24*grab);
    hand.scale.x = 1+.24*grab*(1-strike);
    wing[i].rotation.y = side*(.31*open-.11*stomp-.25*last);
    wing[i].rotation.z = side*(.33*open+.046*Math.sin(time*3.1+i)-.10*grab-.13*sweep-.21*last-.07*giant);
    skirts[i].rotation.x = .10 + side*stride*.30 + .36*miss;
    skirts[i].rotation.z = side*(.06+.14*grab+.24*open);
    const scrap = scraps[i];
    scrap.visible = open < .19;
    scrap.position.set(side*(.431+.025*Math.sin(time*2.7+i)),1.021+.036*Math.cos(time*2.3+i),.20);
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
  return { group, pose };
}
