// Guarded, local-only reader for the static Blender Dharma preview.
// It deliberately rejects external URIs, custom shaders, animation, and compression.
import * as THREE from '../../vendor/three/three.module.js';

const COMPONENT = new Map([
  [5120,Int8Array],[5121,Uint8Array],[5122,Int16Array],[5123,Uint16Array],
  [5125,Uint32Array],[5126,Float32Array],
]);
const ITEMS={SCALAR:1,VEC2:2,VEC3:3,VEC4:4};
const ATTR={POSITION:'position',NORMAL:'normal',TEXCOORD_0:'uv',COLOR_0:'color'};
const MEMORY_LIMIT=32*1024*1024;

const requireValue=(condition,msg)=>{if(!condition)throw new Error('Dharma GLB: '+msg);};
const list=(value,size)=>Array.isArray(value)&&value.length===size&&value.every(Number.isFinite);
const at=(arr,i)=>Number.isSafeInteger(i)&&i>=0&&i<(arr?.length??0)?arr[i]:undefined;

export function parseDharmaGLB(file, { authoredMaterials = false } = {}) {
  requireValue(file instanceof ArrayBuffer && file.byteLength>=24 && file.byteLength<=MEMORY_LIMIT,'invalid file size');
  const header=new DataView(file);
  requireValue(header.getUint32(0,true)===0x46546c67 && header.getUint32(4,true)===2,'expected GLB v2');
  requireValue(header.getUint32(8,true)===file.byteLength,'file size does not match header');
  let json=null, bin=null;
  for(let ptr=12;ptr<file.byteLength;){
    requireValue(ptr+8<=file.byteLength,'truncated chunk');
    const size=header.getUint32(ptr,true), type=header.getUint32(ptr+4,true);
    requireValue(ptr+8+size<=file.byteLength,'chunk exceeds file');
    if(type===0x4e4f534a){
      requireValue(!json,'duplicate JSON');
      json=JSON.parse(new TextDecoder().decode(new Uint8Array(file,ptr+8,size)));
    }else if(type===0x004e4942){
      requireValue(!bin,'duplicate BIN');
      bin=new Uint8Array(file,ptr+8,size);
    }
    ptr+=8+size;
  }
  requireValue(json?.asset?.version==='2.0' && bin,'missing asset or static model');
  requireValue(json.buffers?.length===1 && json.buffers[0].uri===undefined,'external data is not allowed');
  requireValue(!json.animations?.length && !json.skins?.length,'use static mesh groups for the preview');
  requireValue(!json.extensionsRequired?.some(x=>x!=='KHR_materials_unlit'),'required extension is not supported');
  requireValue(!json.materials?.some(m=>m.pbrMetallicRoughness?.baseColorTexture),'bake surface color into materials or vertex colors, not textures');
  requireValue((json.nodes?.length??0)<=500,'too many scene nodes');
  const assets=new Set();
  const attribs=new Map();
  function attribute(i) {
    if(attribs.has(i))return attribs.get(i);
    const a=at(json.accessors,i), Ct=COMPONENT.get(a?.componentType), width=ITEMS[a?.type];
    const b=at(json.bufferViews,a?.bufferView);
    requireValue(Ct&&width&&b&&!a.sparse&&b.buffer===0,'unsupported mesh accessor');
    requireValue(Number.isSafeInteger(a.count)&&a.count>0&&a.count<=300000,'mesh accessor count exceeds limit');
    const off=b.byteOffset??0,start=a.byteOffset??0, bytes=Ct.BYTES_PER_ELEMENT,row=width*bytes;
    const step=b.byteStride??row;
    requireValue([off,start,step,b.byteLength].every(n=>Number.isSafeInteger(n)&&n>=0)
      && step>=row && step<=256 && (off+start)%bytes===0 && step%bytes===0
      && start+(a.count-1)*step+row<=b.byteLength && off+b.byteLength<=bin.byteLength,'mesh accessor out of range');
    const pos=bin.byteOffset+off+start;
    let data;
    if(step===row)data=new Ct(file,pos,a.count*width);
    else{
      data=new Ct(a.count*width);
      for(let k=0;k<a.count;k++)data.set(new Ct(file,pos+k*step,width),k*width);
    }
    const object=new THREE.BufferAttribute(data,width,!!a.normalized);
    attribs.set(i,object);
    return object;
  }
  let drawables=0,vertices=0;
  const materials=new Map();
  function material(i,hasColors){
    const key=String(i)+':'+hasColors;
    if(materials.has(key))return materials.get(key);
    const authored=at(json.materials,i), p=authored?.pbrMetallicRoughness;
    const [r,g,b,alpha]=list(p?.baseColorFactor,4)?p.baseColorFactor:[.83,.66,.36,1];
    // Independent lights in the opt-in rig pick out the actual Blender relief.
    // Keep some diffuse reflectance because our runtime has no Blender HDRI.
    const opacity=THREE.MathUtils.clamp(alpha,0,1);
    const color=new THREE.Color().setRGB(r,g,b);
    const nativeGlow=authoredMaterials&&list(authored?.emissiveFactor,3);
    const emissive=nativeGlow?new THREE.Color().fromArray(authored.emissiveFactor):color;
    const m=new THREE.MeshStandardMaterial({
      color,vertexColors:hasColors,
      roughness:THREE.MathUtils.clamp(p?.roughnessFactor??.62,authoredMaterials?.22:.35,.95),
      metalness:THREE.MathUtils.clamp(p?.metallicFactor??0,0,authoredMaterials?.56:.32),
      emissive,emissiveIntensity:nativeGlow?1:.09,
      transparent:true,depthWrite:false,side:authored?.doubleSided?THREE.DoubleSide:THREE.FrontSide,
      opacity,toneMapped:false,
    });
    m.userData.authoredOpacity=opacity;
    materials.set(key,m);assets.add(m);
    return m;
  }
  function loadPrimitive(p) {
    requireValue((++drawables)<=180,'too many mesh pieces for local preview');
    requireValue((p.mode??4)===4&&!p.targets?.length&&!p.extensions?.KHR_draco_mesh_compression,'expected ordinary static triangles');
    const geo=new THREE.BufferGeometry();assets.add(geo);
    for(const [semantic,key] of Object.entries(ATTR)){
      if(p.attributes?.[semantic]!==undefined)geo.setAttribute(key,attribute(p.attributes[semantic]));
    }
    const v=geo.attributes.position;
    requireValue(v?.itemSize===3 && v.array instanceof Float32Array,'positions must be Float32 xyz');
    vertices+=v.count;
    requireValue(vertices<=350000,'too many vertices for cinematic');
    requireValue(v.array.every(Number.isFinite),'invalid vertex positions');
    if(p.indices!==undefined){
      const ix=attribute(p.indices);
      requireValue(ix.itemSize===1 && [Uint8Array,Uint16Array,Uint32Array].some(Ct=>ix.array instanceof Ct)
        && !ix.normalized && ix.count%3===0 && ix.array.every(n=>n<v.count),'invalid triangle indices');
      geo.setIndex(ix);
    }else requireValue(v.count%3===0,'triangle vertex count must be divisible by three');
    const mesh=new THREE.Mesh(geo,material(p.material,!!geo.attributes.color));
    mesh.renderOrder=3;
    return mesh;
  }
  const used=new Set(),model=new THREE.Group();model.name='exam-blender-dharma-source';
  function loadNode(id,level=0){
    const spec=at(json.nodes,id);
    requireValue(spec&&level<24&&!used.has(id),'node tree is invalid');
    used.add(id);
    const node=new THREE.Group();node.name=String(spec.name??'');
    if(list(spec.matrix,16)){
      node.matrix.fromArray(spec.matrix);node.matrixAutoUpdate=false;
    }else{
      if(list(spec.translation,3))node.position.fromArray(spec.translation);
      if(list(spec.rotation,4))node.quaternion.fromArray(spec.rotation).normalize();
      if(list(spec.scale,3))node.scale.fromArray(spec.scale);
    }
    if(spec.mesh!==undefined){
      const defs=at(json.meshes,spec.mesh)?.primitives;
      requireValue(defs?.length,'missing mesh primitives');
      for(const p of defs)node.add(loadPrimitive(p));
    }
    for(const child of spec.children??[])node.add(loadNode(child,level+1));
    return node;
  }
  function dispose(){
    for(const x of assets)x.dispose();
    assets.clear();
    model.clear();
  }
  try{
    const selected=at(json.scenes,json.scene??0);
    requireValue(selected?.nodes?.length,'no entry scene');
    for(const id of selected.nodes)model.add(loadNode(id));
    model.updateMatrixWorld(true);
    const figure=model.getObjectByName('DharmaRoot'),shoulder=figure?.getObjectByName('RightShoulder');
    const elbow=shoulder?.getObjectByName('RightElbow'), wrist=elbow?.getObjectByName('RightWrist');
    const contact=wrist?.getObjectByName('PalmContact');
    requireValue(figure&&shoulder&&elbow&&wrist&&contact&&elbow.parent===shoulder&&wrist.parent===elbow,'missing the Blender shoulder/elbow/wrist/contact chain');
    const count=n=>{let meshes=0;n?.traverse(o=>{if(o.isMesh)meshes++;});return meshes;};
    requireValue(count(figure)>0&&count(wrist)>0,'Dharma figures need mesh geometry');
    return {model,figure,shoulder,elbow,wrist,contact,materials:[...materials.values()],dispose};
  }catch(e){
    dispose();
    throw e;
  }
}

export function fetchDharmaGLB(signal, revision='blender') {
  const file=revision==='blender-v2'?'wukong-dharma-v2.glb':'wukong-dharma.glb';
  const asset=new URL('../../assets/dharma/'+file,import.meta.url);
  return fetch(asset,{signal}).then(resp=>{
    requireValue(resp.ok,'preview asset not served ('+resp.status+')');
    const size=Number(resp.headers.get('content-length')??0);
    requireValue(size<=MEMORY_LIMIT,'preview asset is too large');
    return resp.arrayBuffer();
  }).then(buffer=>parseDharmaGLB(buffer,{authoredMaterials:revision==='blender-v2'}));
}
