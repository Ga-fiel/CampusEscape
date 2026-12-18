import { existsSync, readFileSync } from 'node:fs';
import { createExamStage } from '../src/presentation/exam-stage.js';
import { EXAM_RESCUE_BEATS as B, nightmareMonologue } from '../src/sequences/exam-cinematic-timeline.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three/three.module.js';
import { parseDharmaGLB } from '../src/presentation/exam-dharma-glb.js';
import { installDharmaRig } from '../src/presentation/exam-dharma-preview-rig.js';

function fixture(change=()=>{}){
  const coords=new Float32Array([-1,0,0,1,0,0,0,1,0]);
  const json={
    asset:{version:'2.0'},
    scenes:[{nodes:[0]}],scene:0,
    nodes:[
      {name:'DharmaRoot',children:[1],mesh:0},
      {name:'RightShoulder',translation:[-1,4,0],children:[2],mesh:0},
      {name:'RightElbow',translation:[-.92,-.55,1],children:[3],mesh:0},
      {name:'RightWrist',translation:[-.70,-.35,1],children:[4],mesh:0},
      {name:'PalmContact',translation:[-.18,-.1,.65]},
    ],
    meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[.87,.65,.33,.77]}}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3'}],
    bufferViews:[{buffer:0,byteLength:coords.byteLength}],
    buffers:[{byteLength:coords.byteLength}],
  };
  change(json);
  const text=new TextEncoder().encode(JSON.stringify(json)),len=Math.ceil(text.length/4)*4;
  const glb=new ArrayBuffer(28+len+coords.byteLength),v=new DataView(glb),b=new Uint8Array(glb);
  for(const [i,value] of [[0,0x46546c67],[4,2],[8,glb.byteLength],[12,len],[16,0x4e4f534a],[20+len,coords.byteLength],[24+len,0x004e4942]])v.setUint32(i,value,true);
  b.fill(32,20,20+len);b.set(text,20);b.set(new Uint8Array(coords.buffer),28+len);
  return glb;
}

test('preview parser accepts a continuous static Blender arm and alpha palette',()=>{
  const art=parseDharmaGLB(fixture());
  try {
    assert.equal(art.wrist.parent,art.elbow);
    assert.equal(art.elbow.parent,art.shoulder);
    assert.equal(art.contact.parent,art.wrist);
    assert.equal(art.materials[0].userData.authoredOpacity,.77);
    assert.equal(art.materials[0].depthWrite,false);
  }finally{art.dispose();}
});
test('preview rejects external URI or missing contact and malformed index data',()=>{
  assert.throws(()=>parseDharmaGLB(fixture(j=>{j.buffers[0].uri='https://example.invalid/no';})),/external/);
  assert.throws(()=>parseDharmaGLB(fixture(j=>{j.nodes.pop();})),/node tree/);
  assert.throws(()=>parseDharmaGLB(fixture(j=>{j.meshes[0].primitives[0].indices=0;})),/triangle indices/);
});

test('Blender wrist follows the exact scaled pad without detaching the shoulder or stretching the hand',()=>{
  const art=parseDharmaGLB(fixture());
  const scene=new THREE.Scene(),aura=new THREE.Group(),figure=new THREE.Group(),palm=new THREE.Group();
  const marker=new THREE.Group();marker.name='exam-dharma-palm-contact';marker.position.y=-.0895;
  figure.position.set(-.23,.10,1.3);
  scene.add(aura);aura.add(figure,palm);palm.add(marker);aura.rotation.y=.92;aura.scale.setScalar(1745.526);
  const rig=installDharmaRig(art,aura,figure,palm);
  try {
    const shoulder=art.shoulder.getWorldPosition(new THREE.Vector3());
    for(const [position,rotation] of [
      [[.2,.69,.78],[.14,.29,-.1]], [[.15,.39,.43],[.04,.21,-.03]], [[0,.092,0],[0,-.16,0]],
    ]){
      palm.position.fromArray(position);palm.rotation.set(...rotation);scene.updateMatrixWorld(true);
      rig.update(1);
      const world=art.contact.getWorldPosition(new THREE.Vector3());
      assert.ok(world.distanceTo(marker.getWorldPosition(new THREE.Vector3()))<.0001);
      assert.ok(art.shoulder.getWorldPosition(new THREE.Vector3()).distanceTo(shoulder)<.0001);
      assert.ok(Math.abs(art.wrist.getWorldScale(new THREE.Vector3()).x-1745.526*.22)<.0001);
    }
  }finally{
    rig.dispose();
    assert.equal(rig.root.parent,null);
  }
});

test('Blender load is opt-in and chooses one actor before the descent starts',async()=>{
  const original=globalThis.fetch;
  const seen=[];
  globalThis.fetch=async path=>{
    seen.push(String(path));
    return new Response(fixture(),{status:200,headers:{'Content-Type':'model/gltf-binary'}});
  };
  function make(search){
    const panel={dataset:{}};
    let overlay=null;
    const gl={autoClear:true, clearDepth(){}, render(s){overlay=s;},
      domElement:{ownerDocument:{defaultView:{location:{search}},getElementById(id){return id==='exam'?panel:null;}}}};
    const cap=createExamStage({camera:new THREE.PerspectiveCamera(74,16/9,.08,420),scene:new THREE.Scene(),renderer:gl,render(){}},null,false);
    const state={x:-1,z:9.75,y:0,phase:'rescue',chapter:2,bossScale:5.1,bossX:0,bossZ:4.7,boss:24,maxBoss:240,enemies:[],hp:100,rescueReason:'finisher',hit:0};
    return {
      panel,dispose:cap.dispose,
      draw(clock){cap.draw({...state,clock},clock);return overlay;},
    };
  }
  let standard,preview,preview2;
  try{
    standard=make('?phase=finish');
    const old=standard.draw(B.dharmaStart+.03);
    assert.equal(seen.length,0);
    assert.equal(old.getObjectByName('exam-blender-dharma-rig'),undefined);
    preview=make('?phase=finish&dharma=blender');
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(seen.length,1);
    assert.match(seen[0],/assets\/dharma\/wukong-dharma\.glb$/);
    assert.equal(preview.panel.dataset.dharmaPreview,'ready');
    const newScene=preview.draw(B.dharmaStart+.03);
    assert.equal(preview.panel.dataset.dharmaPreview,'using-blender');
    assert.ok(newScene.getObjectByName('exam-blender-dharma-rig'));
    assert.equal(newScene.getObjectByName('exam-dharma-figure').visible,false);
    preview2=make('?phase=finish&dharma=blender-v2');
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(preview2.panel.dataset.dharmaVersion,'blender-v2');
    assert.match(seen[1],/assets\/dharma\/wukong-dharma-v2\.glb$/);
    preview2.draw(B.dharmaStart+.03);
    assert.equal(preview2.panel.dataset.dharmaPreview,'using-blender');
  }finally{
    preview2?.dispose();preview?.dispose();standard?.dispose();
    globalThis.fetch=original;
  }
});


for(const [revision,name] of [['blender','wukong-dharma.glb'],['blender-v2','wukong-dharma-v2.glb']]){
const shipped=new URL('../assets/dharma/'+name,import.meta.url);
test('the '+revision+' authored preview keeps its face free of arm meshes through the first two lines, then hits the exact pad',
  {skip:!existsSync(shipped)},async()=>{
  const source=readFileSync(shipped);
  const bytes=source.buffer.slice(source.byteOffset,source.byteOffset+source.byteLength);
  if(revision==='blender-v2'){
    const art=parseDharmaGLB(bytes,{authoredMaterials:true});
    try{
      const glow=art.materials.filter(m=>m.emissiveIntensity===1);
      assert.equal(glow.length,2,'both artist-authored gold seal and amber iris emission are retained');
      assert.ok(glow.some(m=>m.emissive.r>.75));
      assert.ok(art.materials.some(m=>m.roughness<.31&&m.metalness>.50));
    }finally{art.dispose();}
  }
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async url=>{
    assert.ok(String(url).endsWith('/'+name),'preview fetched the pinned revision, not other variant');
    return new Response(bytes,{status:200,headers:{'Content-Type':'model/gltf-binary'}});
  };
  const frames=[B.dharmaStart+.55,nightmareMonologue[0].start+.05,
    (nightmareMonologue[0].start+nightmareMonologue[0].end)/2,
    nightmareMonologue[1].start+.05,(nightmareMonologue[1].start+nightmareMonologue[1].end)/2,
    nightmareMonologue[1].end-.19,nightmareMonologue[2].start+.10];
  const origin=new THREE.Vector3(),point=new THREE.Vector3(),offset=new THREE.Vector3(),dir=new THREE.Vector3();
  try{
    for(const aspect of [16/9,.62]){
      const panel={dataset:{}};
      let overlay,celestial;
      const gl={autoClear:true, clearDepth(){}, render(s,c){overlay=s;celestial=c;},
        domElement:{ownerDocument:{defaultView:{location:{search:'?dharma='+revision}},
          getElementById(id){return id==='exam'?panel:null;}}}};
      const e=createExamStage({camera:new THREE.PerspectiveCamera(74,aspect,.08,420),scene:new THREE.Scene(),renderer:gl,render(){}},null,false);
      const s={x:-1,z:9.75,y:0,phase:'finisher',chapter:2,bossScale:5.1,bossX:0,bossZ:4.7,
        boss:24,maxBoss:240,enemies:[],hp:100,rescueReason:'finisher',hit:0};
      try{
        await new Promise(resolve=>setImmediate(resolve));
        e.draw({...s,clock:0},0);e.draw({...s,clock:1.84},1.84);
        for(const t of frames){
          e.draw({...s,phase:'rescue',clock:t},t);
          assert.equal(panel.dataset.dharmaPreview,'using-blender');
          const shape=overlay.getObjectByName('DharmaFace');
          const arm=[];overlay.getObjectByName('RightShoulder').traverseVisible(o=>{if(o.isMesh)arm.push(o);});
          celestial.getWorldPosition(origin);
          const eye=shape.getWorldPosition(new THREE.Vector3());
          const screen=eye.clone().project(celestial);
          assert.ok(Math.abs(screen.x)<.89&&Math.abs(screen.y)<.84,'eyes fit in the shot at '+t);
          offset.set(1,0,0).transformDirection(shape.matrixWorld).multiplyScalar(61);
          for(const side of [-1,0,1]){
            point.copy(eye).addScaledVector(offset,side);
            const ray=new THREE.Raycaster(origin,dir.copy(point).sub(origin).normalize(),.09,origin.distanceTo(point)-2);
            assert.ok(ray.intersectObjects(arm,false).length===0,'no lower-sleeve obstruction at '+t);
          }
        }
        const t=B.palmImpact;
        e.draw({...s,phase:'rescue',clock:t},t);
        const imported=overlay.getObjectByName('PalmContact'), target=overlay.getObjectByName('exam-dharma-palm-contact');
        assert.ok(imported.getWorldPosition(point).distanceTo(target.getWorldPosition(offset))<.001);
      }finally{e.dispose();}
    }
  }finally{globalThis.fetch=oldFetch;}
});
}
