import { installDharmaRig } from './exam-dharma-preview-rig.js';
import { createExamDharmaSky } from './exam-dharma-sky.js';
import { createGoldGhost } from './exam-dharma-contingent.js';
import * as THREE from '../../vendor/three/three.module.js';
import { buildWukong, WUKONG_IMPACT_TIME } from '../actors/wukong.js';
import { joint, examFinishes, sculptHeavenPalm } from './exam-celestial-sculpt.js';
import { EXAM_RESCUE_BEATS as B, EXAM_DHARMA_SCALE } from '../sequences/exam-cinematic-timeline.js';

export const ease = (a, b, t) => THREE.MathUtils.smoothstep(t, a, b);
export const lerp = THREE.MathUtils.lerp;
export const clamp = x => THREE.MathUtils.clamp(x,0,1);
const UP = new THREE.Vector3(0,1,0);
const V = (x=0,y=0,z=0) => new THREE.Vector3(x,y,z);
const node = (parent, x=0,y=0,z=0) => {
  const o = new THREE.Group();
  o.position.set(x,y,z); parent.add(o);
  return o;
};
const put = (parent, geometry, material, x,y,z, sx=1,sy=1,sz=1) => {
  const mesh = new THREE.Mesh(geometry,material);
  mesh.position.set(x,y,z); mesh.scale.set(sx,sy,sz); parent.add(mesh);
  return mesh;
};

// Keep the original ink head, armour and staff; only the exam needs standing legs.
export function createStandingWukong(scene) {
  const old = buildWukong(scene,V(),0,{standing:true});
  const root = old.group;
  const {rider,torso,head,arm,fore,brace,staff,legs} = old.joints;
  const axis=V(), q=new THREE.Quaternion(), tip=V();
  function pose(time,{position,yaw,scale,ready=0,swing=0,land=0,downward=false,target=null,follow=0,showStaff=true}) {
    root.position.copy(position); root.rotation.y=yaw; root.scale.setScalar(scale);
    staff.visible=showStaff;
    rider.position.y=.722 - .077*land + (1-land)*.009*Math.sin(time*4.2);
    const windup=ready*(1-ease(.23,WUKONG_IMPACT_TIME,swing));
    const snap=ease(.24,WUKONG_IMPACT_TIME,swing)*(1-ease(.58,1,swing));
    torso.rotation.x=.06+land*.13-.17*windup+(downward?.40:.22)*snap;
    torso.rotation.y=-.28*windup+.48*snap-.20*follow;
    head.rotation.set(-.04-.1*windup+.09*snap,-torso.rotation.y*.43,.02*Math.sin(time*2.1));
    arm.rotation.set(-.54-1.35*windup+(downward?-.52:-.18)*snap,0,.22+.29*windup-.16*snap);
    fore.rotation.x=-.43-.84*windup+.21*snap;
    brace.rotation.set(-.21-.48*windup+.70*snap,.34*snap,-.42-.16*windup);
    for(const {hip,knee,side} of legs){
      hip.rotation.set(.13*side-.28*land+side*.20*snap,0,side*(.13+.10*land));
      knee.rotation.x=.12+.47*land+(side===1?.16:.01)*snap;
    }
    staff.scale.set(1,1+ready*.12,1);
    if(target&&showStaff){
      tip.copy(target);staff.parent.worldToLocal(tip);axis.copy(tip).sub(staff.position);
      const reach=axis.length();
      if(reach>.0001){q.setFromUnitVectors(UP,axis.divideScalar(reach));staff.quaternion.copy(q);staff.scale.y=Math.min(7.5,Math.max(1,reach/.990));}
    } else staff.rotation.set(-.88,0,-.55);
  }
  return {root,pose,dispose:old.dispose};
}
const mat = (c, opacity, extra={}) => new THREE.MeshBasicMaterial({
  color:c, transparent:true, opacity, depthWrite:false, depthTest:true, ...extra,
});
export function createExamSpectralFX(quiet) {
  let blender=null;
  const scene=new THREE.Scene();
  const aura=node(scene), fx=node(scene);
  aura.name='exam-golden-dharma-form';
  const shell=mat(0xffcd86,.19),contour=mat(0xffda9a,.23);
  const ringMat=mat(0xffd980,.40,{blending:THREE.AdditiveBlending});
  const pulseMat=mat(0xfff6c9,.62,{blending:THREE.AdditiveBlending,side:THREE.DoubleSide});
  const skin=new THREE.SphereGeometry(1,12,8),torus=new THREE.TorusGeometry(1,.024,7,40);
  const braid=new THREE.TorusGeometry(1,.016,5,48,Math.PI*1.48);
  const handGold=examFinishes(true);
  const paperHand={
    ivory:[0xffe8ad,.20],metal:[0xffc477,.22],umber:[0xffb96b,.095],
    gold:[0xffdb85,.36],light:[0xfff4cc,.53],shadow:[0xffbc69,.13],
  };
  for(const [k,g] of Object.entries(handGold)){
    const [color,alpha]=paperHand[k];
    g.color.setHex(color);g.userData.alpha=alpha;
  }
  const cloudStage=joint(aura,0,0,0,'exam-dharma-void-axis');
  const figure=joint(cloudStage,0,0,0,'exam-dharma-figure');
  const cloudSky=createExamDharmaSky(cloudStage,{quiet});
  const blenderOrigin=joint(aura,-.23,.10,1.30);
  const ghost=createGoldGhost(figure);
  // Also retains a stable projected landmark for animation and framing tests.
  if(ghost.face?.isObject3D){
    if(!figure.getObjectByName('exam-dharma-wukong-face'))
      joint(ghost.face,0,0,0,'exam-dharma-wukong-face');
  }else if(!figure.getObjectByName('exam-dharma-wukong-face')){
    joint(figure,0,.67,-.20,'exam-dharma-wukong-face');
  }
  const palm=sculptHeavenPalm(aura,handGold);
  const arm1=put(aura,skin,shell,0,0,0),arm2=put(aura,skin,contour,0,0,0);
  arm1.renderOrder=arm2.renderOrder=1;
  const rune=put(fx,torus,ringMat,0,0,0);
  const exit=put(fx,torus,pulseMat,0,0,0);
  const shock=put(fx,torus,ringMat,0,0,0);
  shock.rotation.x = -Math.PI*.5;
  const slash=put(fx,braid,pulseMat,0,0,0);
  const auraMats=[shell,contour,...Object.values(handGold)];
  const opacities=auraMats.map(m=>m.userData.alpha??m.opacity);
  const ashN=quiet?68:164;
  const seeds=Array.from({length:ashN},(_,i)=>{
    const rand=j=>((Math.imul(i+11,1597334677)^Math.imul(j+31,3812015801))>>>0)/4294967296;
    const a=rand(3)*Math.PI*2;
    const r=.08+rand(5)*.33;
    return [Math.sin(a),Math.cos(a),r,rand(8),rand(11),.5+rand(16)*1.5];
  });
  const pAttr=new THREE.BufferAttribute(new Float32Array(ashN*3),3).setUsage(THREE.DynamicDrawUsage);
  const seedsAttr=new THREE.BufferAttribute(Float32Array.from(seeds.map(x=>x[5])),1);
  const ashGeo=new THREE.BufferGeometry();
  ashGeo.setAttribute('position',pAttr); ashGeo.setAttribute('shape',seedsAttr);
  const ashMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.NormalBlending,
    uniforms:{uFade:{value:0},uSize:{value:1}},
    vertexShader:`attribute float shape; uniform float uSize; varying float colorSeed;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv;
      gl_PointSize=clamp(shape*uSize*32.0/max(1.0,-mv.z),1.0,16.0); colorSeed=shape; }`,
    fragmentShader:`uniform float uFade; varying float colorSeed;
      void main(){ vec2 q=gl_PointCoord-vec2(.5); float m=1.0-smoothstep(.17,.65,abs(q.x)+abs(q.y));
      vec3 c=mix(vec3(.13,.045,.17),vec3(1.,.64,.14),smoothstep(.85,1.82,colorSeed)); gl_FragColor=vec4(c,m*uFade); }`,
  });
  const ash=new THREE.Points(ashGeo,ashMat);
  ash.name='exam-zhang-san-ash';
  ash.frustumCulled=false;
  scene.add(ash);
  const a=V(),d=V(),q=V(),elbow=V(), shoulder=V();
  const horizon=V();
  const camQ=new THREE.Quaternion();
  function link(mesh,from,to,thick){
    const distance=d.copy(to).sub(from).length();
    mesh.position.copy(from).lerp(to,.5); mesh.scale.set(thick,distance*.59,thick);
    if(distance>.001)mesh.quaternion.setFromUnitVectors(UP,d.divideScalar(distance));
  }
  function hide(){aura.visible=fx.visible=ash.visible=false;}
  hide();
  function draw(t,{center,front,right,yaw,H,event,performer,camera,palmTop,celestialGround}) {
    hide();
    const hit=event?.hit ?? B.releaseHit;
    const pop=event?.start ?? B.reveal;
    const impact=ease(hit-.03,hit+.06,t)*(1-ease(hit+.07,hit+.38,t));
    const blink=ease(pop-.02,pop+.05,t)*(1-ease(pop+.06,pop+.26,t));
    const evade=event?.counterAt??hit+.32;
    const dodge=event?.counter ? ease(evade-.15,evade-.08,t)*(1-ease(evade-.005,evade+.22,t)) : 0;
    const palmCrash=ease(B.palmImpact-.03,B.palmImpact+.14,t)*(1-ease(B.palmImpact+.40,B.palmImpact+1.00,t));
    if(Math.max(impact,blink,dodge,palmCrash)>.003){
      fx.visible=true;
      camera.getWorldQuaternion(camQ);
      ringMat.opacity=(quiet ? .54:.78)*Math.max(blink*.6,palmCrash,impact*.52,dodge*.40);
      pulseMat.opacity=(quiet ?.43:.81)*Math.max(impact,palmCrash*.67,dodge*.81);
      rune.visible=blink>.005; exit.visible=dodge>.005; slash.visible=impact>.005; shock.visible=palmCrash>.005;
      if(rune.visible){
        rune.position.copy(performer).addScaledVector(UP,H*.13);
        rune.quaternion.copy(camQ); rune.scale.setScalar(H*(.16+.26*ease(pop,pop+.25,t)));
      }
      if(exit.visible){
        exit.position.copy(performer).addScaledVector(UP,H*.14);
        exit.quaternion.copy(camQ); exit.scale.setScalar(H*(.14+.28*ease(evade-.14,evade+.22,t)));
      }
      if(slash.visible){
        slash.position.copy(center); slash.position.y=H*(event?.direction==='top'?.85:.63);
        slash.quaternion.copy(camQ); slash.rotateZ(event?.direction==='top' ? -1.18 : (event?.side||1)*.59);
        slash.scale.set(H*(.38+.42*ease(hit,hit+.30,t)),H*.085,H*.17);
      }
      if(shock.visible){
        shock.position.copy(center);shock.position.y=.27;
        shock.scale.setScalar(H*(.2+3.1*ease(B.palmImpact,B.palmImpact+.9,t)));
      }
    }
    if(t>=B.dharmaStart && t< B.palmImpact+1.13){
      const opacity=ease(B.dharmaStart,B.dharmaStart+.77,t)*(1-ease(B.palmImpact+.42,B.palmImpact+1.13,t));
      const u=clamp((t-B.dharmaStart)/(B.palmImpact-B.dharmaStart));
      const descend=u*u*(3-2*u),past=ease(B.palmImpact,B.palmImpact+.63,t);
      aura.visible=true;
      // Default: ten times the original golden paper apparition. Old Blender
      // trials keep their authored staging, but neither is selected for play.
      const size=H*2.18*(blender ? 100 : EXAM_DHARMA_SCALE);
      aura.scale.setScalar(size);aura.position.copy(center);aura.position.y=0;aura.rotation.y=yaw;
      for(let i=0;i<auraMats.length;i++)auraMats[i].opacity=opacities[i]*opacity;
      // Begin beyond the arena, then pass overhead. Shape the last 15% into
      // a horizontal stop before the final vertical drop: the seal stays aimed.
      const travel=1-ease(0,.89,u),height=1-descend;
      const contact=(palmTop??H*.93);
      const drift=blender?0:1-ease(.49,.85,u);
      if(blender) {
        a.copy(center).addScaledVector(front,-size*.78*travel).addScaledVector(right,size*.21*travel);
      } else {
        horizon.copy(celestialGround??center);
        aura.worldToLocal(horizon);
        cloudStage.position.copy(horizon);
        cloudStage.rotation.y=Math.PI-yaw;
        figure.position.y=lerp(-.53,.10,ease(B.dharmaStart+.08,B.dharmaStart+1.85,t));
        cloudSky.update(t,opacity);
        ghost.update(t,opacity);
        // Leave the sea of clouds along an arc toward the target, then finish
        // vertically over whatever point Zhang San actually knelt on.
        a.copy(center).lerp(celestialGround??center,.72*travel);
        // Keep the silhouette of the hand on the left of the crowned face.
        // It arcs onto the target only as the last line begins.
        const narrow=clamp((1-(camera.aspect??1.77))/.43);
        a.x-=size*lerp(.32,.24,narrow)*drift;
      }
      a.y=(t<=B.palmImpact ? contact+size*(.57*height+.205*drift) : lerp(contact,.008,past)) + size*.0895;
      aura.worldToLocal(a);
      palm.position.copy(a);
      // No world-axis tilt near contact; the palm relief's physical lower apex
      // and its named contact vertex coincide at the land frame (not an AABB).
      palm.rotation.set(-.24*travel,-.38+.22*descend,-.18*travel);
      if(blender)blender.update(opacity);
      else {
        const armAnchor=ghost.leftShoulder??ghost.shoulder;
        if(armAnchor?.getWorldPosition){
          armAnchor.getWorldPosition(shoulder);
          // The actor's screen-left shoulder drives the screen-left press.
          // Reflect the authored symmetric shoulder mark if it is on the right.
          figure.worldToLocal(shoulder);
          shoulder.x=Math.abs(shoulder.x);
          figure.localToWorld(shoulder);
        }else figure.localToWorld(shoulder.set(.42,.51,0));
        aura.worldToLocal(shoulder);
        elbow.copy(shoulder).lerp(a,.49);elbow.x-=.15;elbow.y+=.09;elbow.z+=.125;
        link(arm1,shoulder,elbow,.095);
        q.set(a.x+.033,a.y+.042,a.z+.13);link(arm2,elbow,q,.085);
      }
    }
    if(t>=B.palmImpact && t< B.palmImpact+1.59){
      ash.visible=true;
      const u=clamp((t-B.palmImpact)/1.59);
      ashMat.uniforms.uFade.value=ease(0,.10,u)*(1-ease(.58,1,u));
      ashMat.uniforms.uSize.value=clamp(1-u*.72)*H*.8;
      for(let i=0;i<ashN;i++){
        const [sx,sz,r,y,j]=seeds[i];
        const rr=H*(r+u*(quiet ?.68:1.7)*(.25+j));
        pAttr.setXYZ(i,center.x+sx*rr, H*(.12+y*.77+u*(.25+.96*j)-u*u*.43),center.z+sz*rr);
      }
      pAttr.needsUpdate=true;
    }
  }
  function useBlender(asset){
    if(blender)return;
    blender=installDharmaRig(asset,aura,blenderOrigin,palm);
    cloudStage.visible=figure.visible=palm.visible=arm1.visible=arm2.visible=false;
  }
  function dispose(){
    blender?.dispose();
    blender=null;
    cloudSky.dispose();
    ghost.dispose?.();
    const resources=new Set();
    scene.traverse(n=>{if(n.geometry)resources.add(n.geometry);if(n.material)resources.add(n.material);});
    for(const x of resources)x.dispose();
    scene.clear();
  }
  return {scene,draw,hide,useBlender,dispose};
}
