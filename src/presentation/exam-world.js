// Original "Broken Answer Sheet" scenery. These layers never participate in combat.
import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from './render.js';
import { buildExamFloorDetail } from './exam-floor-detail.js';

const TAU = Math.PI * 2;
const ramp = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
const random = n => {
  const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
};

const stageVert = /* glsl */`
varying vec3 vPos;
varying vec3 vNormalV;
void main() {
  vPos = position;
  vNormalV = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const scorePaper = /* glsl */`
varying vec3 vPos;
varying vec3 vNormalV;
uniform vec4 uPlay; // x half-width, z near and far borders, sheet margin
uniform vec4 uFloorBounds; // min x/z followed by reciprocal world width/depth
uniform sampler2D uInkDetail;
float stroke(float v, float width) {
  return 1.0 - smoothstep(width, width + clamp(fwidth(v), 0.001, 0.065), abs(v));
}
void main() {
  vec2 p = vPos.xz;
  float dx = abs(p.x);
  float margin = step(uPlay.x + 0.25, dx);
  float run = abs(fract((p.y + 0.66) / 1.66) - 0.5) * 1.66;
  float rule = stroke(run, 0.012) * (0.27 + 0.35 * margin);
  vec2 q = vec2(dx - uPlay.x - 0.79, (fract(p.y / 1.66) - 0.5) * 1.66);
  float option = stroke(length(q / vec2(1.0, 0.94)) - 0.145, 0.022) * margin;
  // A dark notebook rule marks each of the four actual movement limits.
  float sideBoundary = stroke(dx - uPlay.x, 0.034)
    * step(uPlay.y - 0.09, p.y) * step(p.y, uPlay.z + 0.09);
  float endBoundary = max(stroke(p.y - uPlay.y, 0.034), stroke(p.y - uPlay.z, 0.034))
    * step(dx, uPlay.x + 0.09);
  float boundary = max(sideBoundary, endBoundary);
  vec2 tile = fract((p + vec2(0.0, 0.1)) * 0.5) - 0.5;
  float farGrid = max(stroke(tile.x, 0.003), stroke(tile.y, 0.004))
    * (1.0 - smoothstep(-3.2, 4.3, p.y));
  float rim = stroke(dx - uPlay.w, 0.028);
  vec3 detail = texture2D(uInkDetail, (p - uFloorBounds.xy) * uFloorBounds.zw).rgb;
  float etched = max(detail.r * 0.96, detail.g * 0.94);
  float pigment = max(max(rule * 0.65, option * 0.57), max(farGrid * 0.57, etched));
  float shade = mix(0.97 - detail.b * 0.18, 0.05, pigment);
  if (boundary > 0.5) shade = 0.05;
  if (rim > 0.58) shade = -1.0;
  float ink = max(rim, detail.r) > 0.48 ? 2.0 : 0.0;
  gl_FragColor = vec4(shade, ink, vNormalV.xy);
}`;

const stormSky = /* glsl */`
varying vec3 vPos;
uniform float uWind;
uniform float uStorm;
float hash(vec3 a) {
  a=fract(a*vec3(0.1031,0.11369,0.13787));
  a+=dot(a,a.yxz+19.19);
  return fract((a.x+a.y)*a.z);
}
float wash(vec3 x) {
  vec3 i=floor(x), z=fract(x);
  vec3 f=z*z*(3.0-2.0*z);
  float a=mix(hash(i),hash(i+vec3(1,0,0)),f.x);
  float b=mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x);
  float c=mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x);
  float d=mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x);
  return mix(mix(a,b,f.y),mix(c,d,f.y),f.z);
}
void main() {
  vec3 d=normalize(vPos);
  vec3 q=d*vec3(4.5,8.0,4.5)+vec3(uWind,0.0,-uWind*0.39);
  float swale=wash(q)+0.36*wash(q*2.31+9.1)+0.14*wash(q*4.64-3.9);
  float overhang=smoothstep(-0.12,0.39,d.y);
  float pigment=smoothstep(0.68,1.17,swale+0.19*uStorm)
                *(0.41+0.59*overhang) + 0.16*overhang;
  float shade=clamp(1.0 - pigment * 1.56, 0.0, 1.0);
  if (pigment > 0.62 && d.y>0.05) shade=-1.0;
  float ink=mix(0.0, 2.0, step(0.60,swale));
  gl_FragColor=vec4(shade,ink,0.0,0.0);
}`;

function polygon(points) {
  const shape = new THREE.Shape();
  shape.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) shape.lineTo(...points[i]);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

// A tapered, faceted brush stroke. Unit widths are world units, not CSS pixels.
function strokeMesh(points, widths) {
  const positions = [], indices = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i], before = points[Math.max(0, i - 1)], after = points[Math.min(i + 1, points.length - 1)];
    const dx = after[0] - before[0], dy = after[1] - before[1];
    const k = widths[i] / Math.max(.001, Math.hypot(dx, dy));
    positions.push(p[0] - dy * k, p[1] + dx * k, 0, p[0] + dy * k, p[1] - dx * k, 0);
    if (i > 0) indices.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function arch(radius, start, end, width, seed) {
  const points = [], weights = [];
  const n = Math.max(8, Math.ceil(Math.abs(end - start) * 22));
  for (let i = 0; i <= n; i++) {
    const q = i / n, a = start + (end - start) * q;
    const r = radius * (1 + (random(i * 2.11 + seed) - .5) * .014);
    points.push([r * Math.cos(a), r * Math.sin(a)]);
    weights.push(width * (0.05 + Math.sin(Math.PI * q) * (.62 + .38 * random(i + seed))));
  }
  return strokeMesh(points, weights);
}

function instanced(root, geometry, material, count) {
  const object = new THREE.InstancedMesh(geometry, material, count);
  object.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  object.frustumCulled = false; // Dynamic instances share the same draw call.
  root.add(object);
  return object;
}

export function createExamWorld(scene, arena, quiet) {
  const root = new THREE.Group();
  root.name = 'exam-broken-answer-sheet';
  scene.add(root);
  const add = (owner, g, m, x = 0, y = 0, z = 0) => {
    const node = new THREE.Mesh(g, m);
    node.position.set(x, y, z);
    owner.add(node);
    return node;
  };
  const group = (owner, name, x = 0, y = 0, z = 0) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(x, y, z);
    owner.add(g);
    return g;
  };
  const ink = (tone, bias, fill = false) => makeInkMaterial({ ink: tone, side: THREE.DoubleSide,
    shadeScale: .18, shadeBias: bias, fill });
  const slate = ink(INK.BLACK, .19), white = ink(INK.BLUE, .97);
  const soot = ink(INK.BLACK, .30, true), cobalt = ink(INK.BLUE, .06);
  const amber = ink(INK.ORANGE, .18, true), red = ink(INK.RED, .18, true);
  const box = new THREE.BoxGeometry();
  const dummy = new THREE.Object3D();
  function place(w, i, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
    dummy.position.set(x, y, z);
    dummy.scale.set(sx, sy, sz);
    dummy.rotation.set(rx, ry, rz);
    dummy.updateMatrix();
    w.setMatrixAt(i, dummy.matrix);
  }

  // Near layer: the playable leaf is bright; score bubbles and binding stay on
  // the margin. A free-look camera can turn right around without exposing a void.
  const leaf = group(root, 'exam-scored-paper');
  const wingspan = Math.max(1,arena.maxX/8);
  const horizon = Math.sqrt(wingspan);
  const W = arena.maxX + 2.48 + (wingspan-1)*.71;
  const nearZ = arena.maxZ + 3.5*horizon, farZ = -24*horizon;
  const rim = [];
  for (let i = 0; i <= 28; i++) rim.push([W + .57 * (random(i) - .5), farZ + (nearZ - farZ) * i / 28]);
  for (let i = 28; i >= 0; i--) rim.push([-W + .61 * (random(i + 31) - .5), farZ + (nearZ - farZ) * i / 28]);
  const top = polygon(rim.map(([x,z]) => [x,-z])).rotateX(-Math.PI / 2);
  const floorBounds = { left: -W - .35, right: W + .35, back: farZ, front: nearZ };
  const detail = buildExamFloorDetail(arena, floorBounds);
  const mPaper = new THREE.ShaderMaterial({ vertexShader: stageVert, fragmentShader: scorePaper,
    side: THREE.DoubleSide, uniforms: {
      uPlay: { value: new THREE.Vector4(arena.maxX,arena.minZ,arena.maxZ,W-.64) },
      uInkDetail: { value: detail },
      uFloorBounds: { value: new THREE.Vector4(floorBounds.left, floorBounds.back,
        1 / (floorBounds.right - floorBounds.left), 1 / (floorBounds.front - floorBounds.back)) },
    } });
  mPaper.addEventListener('dispose', () => detail.dispose());
  add(leaf, top, mPaper, 0, -.008, 0);
  add(leaf, top, slate, .23,-.18,-.16).scale.set(1.038,1,1.012);
  add(leaf, top, white, -.36,-.23,.8).scale.set(1.075,1,1.026);
  add(leaf, top, soot, .60,-.44,-.54).scale.set(1.12,1,1.05);

  const bindings = instanced(leaf,new THREE.TorusGeometry(.85,.078,6,16),soot,22);
  const saddle = instanced(leaf,box,cobalt,22);
  for (let i = 0; i < 22; i++) {
    const s = i < 11 ? -1 : 1, k = i % 11, z = farZ+3.4 + k*(nearZ-farZ-6.7)/10;
    place(bindings,i,s*(W+.24),.03,z,1,1.0,1,-1.13,0,s*.19);
    place(saddle,i,s*(W-.28),.024,z,.73,.041,.19,0,s*.15,0);
  }
  bindings.instanceMatrix.needsUpdate = saddle.instanceMatrix.needsUpdate = true;

  // Middle layer: giant tabs of folded paper arranged like a shattered school
  // gate. There is no scenery inside the combat envelope above the paper.
  const towers = [];
  const outlines = [
    [-.48,-.42],[-.48,.24],[-.42,.50],[-.14,.41],[.02,.52],[.49,.40],
    [.46,.09],[.58,-.16],[.41,-.48],[.18,-.40],[-.06,-.49],[-.35,-.51],
  ];
  const tabGeom = polygon(outlines);
  const foldGeom = polygon([[-.48,.24],[-.42,.50],[-.14,.41],[.02,.52],[.08,.05],[-.06,-.49],[-.34,-.47],[-.31,.11]]);
  function warp(g, power) {
    const v=g.attributes.position;
    for (let n = 0; n < v.count; n++) {
      const x = v.getX(n), y = v.getY(n);
      v.setZ(n, Math.abs(x) * power + .12 * y);
    }
    g.computeVertexNormals();
    return g;
  }
  warp(tabGeom, 1.16);
  warp(foldGeom, 1.16);
  const flourishes = [
    [-.02,.32,.33,.006],[.04,.24,.26,.008],[.12,.094,.26,.004],
    [.10,.013,.23,.005],[.09,-.06,.28,.005],[.15,-.16,.20,.006],
    [.19,-.28,.17,.008],
  ];
  function decorateTab(p, shaded) {
    add(p, tabGeom, shaded ? slate : white);
    add(p, foldGeom, shaded ? cobalt : slate, 0,0,.018);
    const rules=instanced(p,box,shaded ? white : cobalt,flourishes.length);
    for (let i=0;i<flourishes.length;i++) {
      const [x,y,d,h]=flourishes[i];
      place(rules,i,x,y,.18+x*1.16+y*.12,d,h,.01,0,-.86);
    }
    rules.instanceMatrix.needsUpdate=true;
    rules.computeBoundingSphere();
    rules.frustumCulled=true;
  }
  const architect = group(root,'exam-folded-school-gate');
  for (const side of [-1,1]) {
    for (let i = 0; i < 3; i++) {
      const height = [8.3,15.1,20.4][i]*horizon, z = [6,-9,-23][i]*horizon;
      const tab = group(architect,'exam-torn-register',side*(W+3.2*horizon+i*3.7),height*.57,z);
      tab.scale.set((5.1+i*1.9)*horizon,height,4.8+i*.72);
      tab.rotation.set(.21-i*.2,-side*(.38+i*.17),side*(.13+i*.06));
      decorateTab(tab,i===2);
      towers.push({ tab, side, i, y:tab.position.y, rz:tab.rotation.z, x:tab.position.x });
    }
    // Suspended reverse leaf and graphite cliff, seen when turning away.
    for (let i = 0; i < 2; i++) {
      const p=group(architect,'exam-torn-archive',side*(W+7.6+6*i),5.7+i*5,arena.maxZ+9+i*8);
      p.rotation.set(.24,side*(2.31+i*.53),side*(-.18-i*.19));
      p.scale.set(11+i*2,14+i*4,6);
      decorateTab(p, i===1);
    }
  }

  // Far layer: a huge fractured clock held in graphite wash. The ring is
  // intentionally open through the centre so the nightmare reads as a silhouette.
  const skyMat = new THREE.ShaderMaterial({ vertexShader: stageVert, fragmentShader: stormSky,
    side: THREE.BackSide, uniforms: { uWind: { value: 0 }, uStorm: { value: 0 } } });
  const vault=add(root, new THREE.SphereGeometry(66*horizon, 32, 20), skyMat, 0,0,-5);
  vault.name='exam-ink-cloud-vault';
  vault.renderOrder=64; // Fill empty sky after opaque scenery has drawn.
  const clock=group(root,'exam-split-clock',0,10.47*horizon,-31*horizon);
  clock.scale.setScalar(horizon);
  const rings = [];
  for (let i = 0; i < 4; i++) {
    const a = i * TAU / 4 + .09, b = a + 1.33 - random(i + 58) * .07;
    const fragment = group(clock,'exam-clock-fracture');
    add(fragment, arch(9.55, a, b, .32, i + 27),soot);
    add(fragment, arch(8.92, a + .016, b - .078, .09, i + 11),cobalt,.05,0,.07);
    add(fragment, arch(9.90, a + .68, b - .05, .115, i + 17),amber,.18,.15,.10);
    rings.push(fragment);
  }
  const marks = instanced(clock,box,soot,36);
  for(let i=0;i<36;i++){
    const a = i * TAU / 36 + .11, big = i % 3 === 0;
    place(marks,i,Math.sin(a)*8.1,Math.cos(a)*8.1,.1,big? .18:.072,big? .6:.35,.065,0,0,-a);
  }
  marks.instanceMatrix.needsUpdate=true;
  const hands=group(clock,'exam-clock-needle',0,0,.36);
  add(hands,polygon([[0,6.8],[-.35,3.34],[-.14,-1.06],[.26,-.77],[.21,2.26]]),soot);
  const short=add(clock,polygon([[0,4.54],[-.18,3.65],[-.23,-.4],[.14,-.51],[.27,3.24]]),cobalt,0,0,.34);
  short.rotation.z=-2.28;
  add(clock, new THREE.CircleGeometry(.44,18),amber,0,0,.56);

  // Detached slabs on the horizon use lower contrast, leaving two clean axes
  // through the centre at eye level. The upper arcs carry most of the motion.
  const cloudCurls = [];
  for(const sign of [-1,1]) {
    for(let i=0;i<3;i++) {
      const curl=add(root,arch(15+i*2.2,.42,2.8,.62+i*.45,42+i),i===0 ? soot : slate,
        sign*(15.3+i*8.4)*horizon,(4.9+i*3.99)*horizon,(-37-i*5)*horizon);
      curl.scale.x=1.18+i*.33;
      curl.scale.y=.61+i*.17;
      curl.rotation.z=sign*(i*.155-.32);
      cloudCurls.push({curl, y:curl.position.y, i, sign});
    }
  }

  const bits = instanced(root,tabGeom,white,24);
  const tipsGeom = polygon([[-.60,0],[-.2,-.079],[.84,-.075],[1.0,0],[.55,.04],[-.09,.116]]);
  const vermilion = instanced(root,tipsGeom,red,14);
  const goldStreaks = instanced(root,tipsGeom,amber,16);
  const crack = group(root,'exam-gilt-tear');
  crack.scale.x = W/10.4;
  for(const sign of [-1,1]) {
    const points = [[sign*.20,-1.4],[sign*1.2,-1.2],[sign*2.04,-.85],
      [sign*2.75,-1.05],[sign*3.42,-.55],[sign*4.42,-.78],[sign*6.35,-.12],[sign*11.0,-.49]];
    const g=strokeMesh(points,[.027,.045,.028,.05,.044,.029,.045,.009]).rotateX(-Math.PI/2);
    add(crack,g,slate,0,.017,0);
    const glint=add(crack,g,amber,0,.027,0);
    glint.scale.x=.71;
    glint.name='exam-gilt-seam';
  }

  const echo = group(root,'exam-impact-strokes');
  const echoes = Array.from({length:4},(_,i)=>{
    const a=i*TAU/4+.055;
    return add(echo,arch(1,a,a+1.17,.032,21+i).rotateX(-Math.PI/2),amber,0,.048,0);
  });

  let prevPhase = null, prevHazard = null, effect = null;
  return {
    draw(state, time) {
      const t = quiet ? 0 : time;
      const { phase, clock = 0, hazard: h, chapter = 1 } = state;
      const finale = phase === 'finisher'
        ? ramp(clock, .10, 1.4)
        : phase === 'rescue' ? .8 * (1 - ramp(clock, 6.9, 7.9)) : 0;
      const tearing = phase === 'transition'
        ? ramp(clock,.08,.67) * (1-ramp(clock,1.45,2.5)) : 0;
      const scar = Math.max(tearing, finale);
      const storm = phase === 'pass' ? .05 : chapter === 2 ? .67 + .33 * scar : .21 + .24*scar;
      const p = phase === 'rescue' ? ramp(clock,7,7.63) : -1;
      const arriving = phase === 'rescue' && clock >= 7;
      const blaze = arriving ? 1 - p : 0;
      skyMat.uniforms.uWind.value= (t*.014)%300;
      skyMat.uniforms.uStorm.value=storm;
      for(const {tab,side,i,y,rz,x} of towers) {
        tab.position.x=x+side*scar*(quiet? .28:1.48+i*.35);
        tab.position.y=y+Math.sin(t*.21+i*1.6)*.50+scar*(quiet? .15:1.3);
        tab.rotation.z=rz+side*scar*.15;
      }
      hands.rotation.z=quiet ? -1.22 : (-t*.24 - storm*.83)%TAU;
      clockRotation(rings, t, scar, quiet);
      for (const {curl,y,i,sign} of cloudCurls) {
        curl.position.y=y+drift(t*.28+i, quiet)*(.42+i*.23)+scar*1.7;
        curl.rotation.z=sign*(i*.155-.32)+scar*.19*sign;
      }
      for(let i=0;i<bits.count;i++){
        const a=i*2.4+t*(.06+.09*storm), big = i > 15;
        const r=arena.maxX+2.75+random(i+6)*13.2*horizon+scar*6;
        const y=2.6*horizon+random(i+18)*9.1*horizon+(big?4.5:0)+scar*3.4 + Math.cos(a+i)*.52;
        place(bits,i,Math.cos(a)*r,y,Math.sin(a)*r-6*horizon,(.66+random(i+23)*1.4)*horizon,(.83+random(i*2.11)*1.8)*horizon,1,Math.sin(a)*.64,a*1.33,Math.cos(a)*.34);
      }
      bits.instanceMatrix.needsUpdate=true;
      crack.visible=chapter===2 || phase==='transition' || phase==='rescue';
      crack.position.z=phase==='rescue' ? -.22 : -1.17;
      for(const ch of crack.children) if(ch.name==='exam-gilt-seam') ch.visible=scar>.34 || blaze>0;
      const surge = Math.max(scar, blaze);
      vermilion.visible = !quiet && scar > .18 && !arriving;
      goldStreaks.visible = surge > .15;
      const sparksTime = arriving ? p : scar;
      for(const mesh of [vermilion,goldStreaks]) if(mesh.visible) {
        for(let i=0;i<mesh.count;i++){
          const a= i*2.4+t*.13, r=(5+random(i+9)*12)*horizon+sparksTime*6.2;
          const y=(arriving ? 1.5 : 4.8)+random(i+12)*5+sparksTime*5;
          const w=(arriving ? 1.2 : 2.5)+random(i+38)*5;
          place(mesh,i, Math.cos(a)*r,y,Math.sin(a)*r-8,w,.7,1,.13,-a*.61,Math.sin(a+i)*.4+.22);
        }
        mesh.instanceMatrix.needsUpdate=true;
      }
      // Ground snap remains subordinate to the actual coloured warning area.
      const resolved = h && ((h.resolved || h.phase==='impact') && !(h.kind==='stomp' && h.outerRadius));
      if (phase!=='fight' || prevPhase !== phase) effect=null;
      if (phase==='fight' && resolved && h !== prevHazard && ['stomp','ring','grab'].includes(h.kind)) {
        effect={x:h.x,z:h.z,r:h.radius??2.0,at:time};
      }
      prevHazard=resolved ? h : null;
      prevPhase=phase;
      const snap = effect ? Math.max(0,(time-effect.at)/.26) : 1;
      echo.visible = (!!effect && snap<1) || (arriving && clock<7.67);
      if (echo.visible) {
        const radius = arriving ? (quiet ? 3.4 : 1.20 + p*(arena.maxX+7.7))
          : effect.r * (quiet ? 1.02 : .79 + .49*snap);
        echo.position.set(arriving ? .34 : effect.x,0,arriving ? -.22 : effect.z);
        echo.scale.set(radius,1,radius);
        for(const m of echoes) m.rotation.y=quiet ? 0 : (arriving ? p*.29 : .095*snap);
      }
    },
  };
}

function clockRotation(rings, time, force, quiet) {
  for(let i=0;i<rings.length;i++) {
    const g=rings[i], a=(i+.5)*TAU/4;
    g.position.set(Math.cos(a)*force*1.32,Math.sin(a)*force*.76,
      force*(i%2 ? .27 : -.34));
    g.rotation.z=Math.sin(time*.28+i)*.025+force*.16*(i%2?1:-1)*(quiet? .32:1);
  }
}
function drift(t, quiet) { return quiet ? 0 : Math.sin(t); }
