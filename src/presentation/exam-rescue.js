import { EXAM_ARENA } from '../sequences/exam-arena.js';
import * as THREE from '../../vendor/three/three.module.js';
import { buildWukong, WUKONG_IMPACT_TIME } from '../actors/wukong.js';

const ease = (a, b, t) => THREE.MathUtils.smoothstep(t, a, b);
const TAU = Math.PI * 2;
const line = (ctx, x1, y1, x2, y2, ink, width) => {
  ctx.strokeStyle = ink;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
};

// Keep north fixed on the paper: the pointer beside the player shows where
// the first-person camera is looking, and the red shapes match world-space danger.
export function drawExamField(ctx, state) {
  if (!ctx || state.phase !== 'fight') return;
  const { x, z, hazard: h, enemies = [] } = state;
  ctx.clearRect(0, 0, 256, 216);
  ctx.save();
  const A = EXAM_ARENA;
  const mapScale = Math.min(238/(A.maxX-A.minX+1), 189/(A.foldEndZ+.25));
  ctx.translate(128, (216 - mapScale*A.foldEndZ)*.5);
  ctx.scale(mapScale, mapScale);
  const blue = '#1e439a', red = '#ae1729';
  for (let n = 0; n <= Math.floor(A.foldEndZ); n++) line(ctx, A.minX-.5, n, A.maxX+.5, n, '#849ec14f', 0.055);
  ctx.strokeStyle = '#65718b';
  ctx.lineWidth = 0.057;
  ctx.strokeRect(A.minX, A.minZ, A.maxX-A.minX, A.maxZ-A.minZ);
  const spot = (px, pz, radius, fill, color, edge = 0.1) => {
    ctx.beginPath();
    ctx.arc(px, pz, radius, 0, TAU);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = edge;
    ctx.stroke();
  };
  if (h) {
    const tint = '#e83c4c45';
    ctx.fillStyle = tint;
    if (h.kind === 'sweep') {
      ctx.fillRect(h.side > 0 ? 0 : -A.sweepHalfWidth, A.minZ, A.sweepHalfWidth, A.maxZ-A.minZ);
      line(ctx, 0, A.minZ, 0, A.maxZ, red, 0.1);
    } else if (h.kind === 'fold') {
      const l = h.gapX - h.gapWidth/2, r = h.gapX + h.gapWidth/2;
      ctx.fillStyle = '#50895d2b';
      ctx.fillRect(l, A.foldStartZ, h.gapWidth, A.foldEndZ-A.foldStartZ);
      line(ctx, A.minX-.45, h.z, l, h.z, red, .27);
      line(ctx, r, h.z, A.maxX+.45, h.z, red, .27);
      line(ctx, l, h.z, r, h.z, '#23804d', .09);
    } else if (h.kind === 'orb') {
      spot(h.x, h.z, .48, '#ffae3c', red);
    } else {
      const radius = h.radius ?? 1.9;
      spot(h.x, h.z, radius, tint, red);
      if (h.kind === 'ring') spot(h.x,h.z, radius*(1-h.progress), '#ffffff00', red, .065);
      if (h.kind === 'stomp' && h.waveRadius) spot(h.x,h.z,h.waveRadius,'#ffffff00','#a84122',.17);
    }
  }
  const bx = state.bossX ?? state.bx ?? 0, bz = state.bossZ ?? 0;
  ctx.fillStyle = '#86172d';
  ctx.fillRect(bx-.29, bz-.29, .58, .58);
  for (const enemy of enemies) {
    const elite = enemy.kind === 'backwall';
    const move = enemy.eliteSkill;
    if (move && move.phase !== 'recover') {
      if (move.kind === 'stamp') spot(move.x,move.z,move.radius,'#d72b4038',red,.13);
      else line(ctx,move.fromX,move.fromZ,move.toX,move.toZ,'#c029444e',move.width*2);
    }
    const r = elite ? .60 : .32;
    spot(enemy.x,enemy.z,r,elite?'#77284a':red,'#fff9e8',.09);
    if (enemy.spawnProgress < 1) spot(enemy.x,enemy.z,r+.34,'#ffffff00','#241729',.13);
  }
  const yaw = state.yaw || 0;
  const ux = -Math.sin(yaw), uz = -Math.cos(yaw);
  line(ctx, x, z, x+ux*1.43, z+uz*1.43, '#17396e', .17);
  line(ctx, x+ux*1.42, z+uz*1.42, x+ux*.95+uz*.25, z+uz*.95-ux*.25, '#17396e', .13);
  line(ctx, x+ux*1.42, z+uz*1.42, x+ux*.95-uz*.25, z+uz*.95+ux*.25, '#17396e', .13);
  spot(x, z, .42, state.perfectDodge > 0 ? '#966014' : blue, '#ffffff', .13);
  spot(x, z, .10, '#fff9ee', '#fff9ee', .03);
  ctx.restore();
}

// Deterministic shards, drawn in screen space so they break the darkness, not a world prop.
const shards = Array.from({ length: 19 }, (_, i) => {
  const a = TAU * i / 19;
  return { a, b: a + TAU/19, speed: .65 + .06*(i*7%11), cut: .13+.08*(i*3%4) };
});
function splitScreen(ctx, w, h, p, quiet) {
  const radius = Math.hypot(w,h) * .73;
  ctx.save();
  ctx.translate(w*.53,h*.45);
  for (const {a,b,speed,cut} of shards) {
    const cx = Math.cos(a), cy = Math.sin(a);
    const progress = p*speed;
    ctx.save();
    ctx.globalAlpha = 1 - ease(.21, .95, progress);
    const dist = quiet ? 0 : radius*progress*.64;
    ctx.translate(cx*dist, cy*dist + (quiet ? 0 : h*.97*progress*progress));
    ctx.rotate(quiet ? 0 : cy*p*.55);
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.lineTo(cx*radius*cut, cy*radius*cut);
    ctx.lineTo(Math.cos(a+.046)*radius*.43, Math.sin(a+.046)*radius*.43);
    ctx.lineTo(cx*radius,cy*radius);
    ctx.lineTo(Math.cos(b)*radius,Math.sin(b)*radius);
    ctx.lineTo(Math.cos(b+.046)*radius*.43,Math.sin(b+.046)*radius*.43);
    ctx.lineTo(Math.cos(b)*radius*cut,Math.sin(b)*radius*cut);
    ctx.closePath();
    ctx.fillStyle = '#100f18';
    ctx.fill();
    ctx.strokeStyle = '#ffdd88';
    ctx.lineWidth = Math.max(1,w/800);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}
function drawVeil(ctx, w, h, t, quiet) {
  ctx.clearRect(0,0,w,h);
  if (t < 2) {
    const k = 1-ease(.03,1.93,t);
    const r = k*.68*Math.hypot(w,h);
    const shade = ctx.createRadialGradient(w*.5,h*.48,r*.7,w*.5,h*.48,r+1);
    shade.addColorStop(0, 'rgba(9,8,15,' + ease(1.45,1.95,t) + ')');
    shade.addColorStop(1, '#0a0910');
    ctx.fillStyle = shade;
    ctx.fillRect(0,0,w,h);
    if (t > 1.72) {
      const q = ease(1.72,2,t);
      line(ctx,w*.97,-.08*h,w*(.97-.44*q),h*(-.08+.53*q),'#ac5c18',w*.034);
      line(ctx,w*.97,-.08*h,w*(.97-.44*q),h*(-.08+.53*q),'#ffe4a0',w*.016);
    }
  } else if (t < 3.28) {
    splitScreen(ctx,w,h,(t-2)/1.28,quiet);
    const shut = (1-ease(2.15,3.08,t)) * h*.41;
    ctx.fillStyle = '#100f18';
    ctx.fillRect(0,0,w,shut);
    ctx.fillRect(0,h-shut,w,shut);
  } else if (t >= 7) {
    const p = ease(7,8.12,t), radius = Math.max(1, Math.hypot(w,h) * (.03+.88*p));
    const glow = ctx.createRadialGradient(w*.50,h*.47,0,w*.50,h*.47,radius);
    glow.addColorStop(0,'#fffced');
    glow.addColorStop(.63,'#ffefac');
    glow.addColorStop(1,'rgba(250,180,32,'+p+')');
    ctx.fillStyle = glow;
    ctx.fillRect(0,0,w,h);
  }
}

export function createExamRescue(scene, renderer, quiet) {
  const doc = renderer.renderer?.domElement?.ownerDocument ?? globalThis.document;
  const veil = doc?.getElementById('exam-veil');
  const ctx = veil?.getContext?.('2d');
  const field = doc?.getElementById('exam-field')?.getContext?.('2d');
  let actor, staff;
  const lift = new THREE.Vector3(1.1, 3.1, -.68);
  const aim = new THREE.Vector3();
  const axis = new THREE.Vector3(0, 1, 0);
  const strike = new THREE.Quaternion();
  const crown = new THREE.Vector3(.34, 2.04, -.22);
  function pose(s, camera, boss) {
    drawExamField(field, s);
    const active = s.phase === 'rescue';
    if (veil) veil.hidden = !active;
    if (!active) {
      if (actor) actor.group.visible = false;
      return;
    }
    const t = Math.max(0, s.clock || 0);
    const nightmareScale = Math.max(1.5, s.bossScale ?? s.zoom ?? 1.5);
    const giant = Math.min(1, Math.max(0, (nightmareScale-1.65)/3.45));
    if (!actor) {
      actor = buildWukong(scene, new THREE.Vector3(), 0);
      staff = actor.group.getObjectByName('ruyi-staff');
    }
    if (ctx) {
      const w = Math.max(1, Math.round(veil.clientWidth)), h = Math.max(1, Math.round(veil.clientHeight));
      if (veil.width !== w || veil.height !== h) { veil.width=w; veil.height=h; }
      drawVeil(ctx,w,h,t,quiet);
    }
    actor.group.visible = t >= 1.95;
    if (t < 1.95) {
      const fall = ease(0,1.65,t);
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, .25, fall);
      camera.lookAt(boss.position.x,1.18+1.55*giant,boss.position.z);
      if (!quiet) camera.rotateZ(-.13*fall);
      return;
    }
    // The old encounter asset faces -Z. We see it from behind, roughly
    // one third along the line between the prone player and the nightmare.
    const rise = ease(4.6,5.97,t), down = ease(5.97,7,t);
    const release = ease(7,7.55,t);
    const move = ease(4.65,7,t);
    const height = (rise-down) * (quiet ? 1.37 : 2.38);
    const squeeze = Math.sin(Math.PI * ease(4.28,4.78,t));
    const impact = Math.max(0,Math.min(1, (t < 7 ? WUKONG_IMPACT_TIME * ease(4.6,7,t)
      : WUKONG_IMPACT_TIME + (1-WUKONG_IMPACT_TIME)*ease(7,7.76,t))));
    actor.group.position.set(-.86-.88*move,.035+height*(1+giant*.40),4.58-3.01*move+giant*1.65*(1-move));
    actor.group.rotation.y = -.18-.50*move;
    actor.group.scale.set(1.37,1.37-.19*squeeze,1.37);
    actor.update(t, t < 4.6 ? 'idle' : 'strike', impact);
    if (staff) {
      const scale = rise*(1-release);
      staff.scale.set(1+1.14*scale,1+1.485*scale,1+1.14*scale);
      crown.set(.34,2.04+giant*4.33,-.22);
      // The original animation swings at the HUD. Keep its grip, but turn the
      // staff from overhead to the nightmare so the gold cue lands on contact.
      staff.parent.updateWorldMatrix(true, false);
      aim.copy(staff.position).applyMatrix4(staff.parent.matrixWorld).add(lift);
      aim.lerp(crown, ease(6.13, 7, t));
      staff.parent.worldToLocal(aim);
      aim.sub(staff.position);
      const reach = aim.length();
      if (giant && t >= 6.05) {
        const contact = ease(6.05,7,t)*(1-release);
        staff.scale.y = THREE.MathUtils.lerp(staff.scale.y,reach/.955,contact);
      }
      aim.normalize();
      strike.setFromUnitVectors(axis, aim);
      staff.quaternion.slerp(strike, ease(4.65, 5.79, t) * (1-release));
    }
    boss.position.set(.34,.01,-.22);
    boss.rotation.set(0,Math.PI, release*.67);
    boss.scale.setScalar(Math.max(.001,nightmareScale*(1-release)));
    camera.position.set(.28, .26+.32*move, 7.45+.55*move+giant*5.4);
    camera.lookAt(-.11,1.47+height*.78+giant*2.1,1.12);
    if (!quiet) camera.rotateZ(-.08*(1-ease(2.2,4,t)));
  }
  return {
    pose,
    dispose() {
      if (veil) {
        veil.hidden = true;
        veil.width = veil.height = 1;
      }
    }
  };
}
