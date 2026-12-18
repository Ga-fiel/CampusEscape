
import * as THREE from '../../vendor/three/three.module.js';

// A few bounded world-space cards rather than full-screen ray marching.
// The far bank sits behind the ghost; two low banks drift across the torso.
const vertex = `
  varying vec2 vUv;
  void main() {
    vUv=uv;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
  }
`;
const fragment = `
  varying vec2 vUv;
  uniform float life, beat, mode, seed, density;
  float hash(vec2 p){
    vec3 q=fract(vec3(p.xyx)*.1031);
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float valueNoise(vec2 p){
    vec2 i=floor(p),x=fract(p);x=x*x*(3.-2.*x);
    return mix(mix(hash(i),hash(i+vec2(1,0)),x.x),
      mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),x.x),x.y);
  }
  float fbm(vec2 p){
    mat2 turn=mat2(.82,-.57,.57,.82);
    float n=.52*valueNoise(p);
    p=turn*p*2.05+9.4;n+=.26*valueNoise(p);
    p=turn*p*2.03+5.2;n+=.135*valueNoise(p);
    p=turn*p*2.07-6.1;n+=.07*valueNoise(p);
    return n;
  }
  void main(){
    vec2 uv=vUv;
    vec2 p=uv*2.-1.;
    float xFade=1.-smoothstep(.71,1.,abs(p.x));
    float fade=xFade*(1.-smoothstep(.75,1.,abs(p.y)));
    if(fade*life<.002)discard;
    vec3 color; float a;
    if(mode<.5){
      // Distant pearl-grey atmosphere. A warm opening near the crown.
      vec2 field=p*vec2(5.9,3.2)+vec2(beat*.013,23.0);
      float n=fbm(field+vec2(.27*valueNoise(field*1.9),0.));
      float nearCorona=exp(-2.25*dot((uv-vec2(.50,.69))*vec2(2.7,2.2),
                                      (uv-vec2(.50,.69))*vec2(2.7,2.2)));
      color=mix(vec3(.092,.103,.123),vec3(.59,.47,.28),
        smoothstep(.2,.88,n)*.60+nearCorona*.27);
      a=fade*(.39+.51*n)*(1.-nearCorona*.65);
      // Tiny distant ridge silhouettes emerge beneath the sea of cloud.
      float r=.075+.049*valueNoise(vec2(uv.x*12.4,127.))+
        .096*pow(valueNoise(vec2(uv.x*34.6,23.)),2.5);
      float ridge=(1.-smoothstep(r-.008,r+.008,uv.y))*
        smoothstep(.016,.09,uv.y);
      color=mix(color,vec3(.065,.095,.121),ridge*.81);
      a+=fade*ridge*.16;
    }else if(mode<1.5){
      // Layered shafts from the bright opening; bands break up in the mist.
      vec2 ray=vec2(p.x*1.55, p.y-.54);
      float angle=atan(ray.x,max(.018,-ray.y));
      float r=length(ray);
      float shaft=pow(.5+.5*sin(31.*angle+.9),5.)*.63+
        pow(.5+.5*sin(59.*angle+1.9),11.)*.25;
      float cloudGap=.48+.46*valueNoise(vec2(angle*8.2,2.7-beat*.036));
      float mask=smoothstep(.0,.25,-ray.y)*(1.-smoothstep(.63,1.77,r));
      float glow=exp(-8.4*dot(ray,ray));
      color=mix(vec3(.98,.56,.18),vec3(1.,.92,.66),glow*.79+.20);
      a=fade*(shaft*mask*cloudGap*.39+glow*.20);
    }else{
      float v=beat*.025;
      vec2 field=uv*vec2(12.7,2.75)+vec2(seed-v,seed*.61);
      float envelope=sin(3.14159*uv.y);
      float roll=.12*valueNoise(vec2(uv.x*8.8-v+seed,5.9+seed))-.05;
      float low=fbm(field);
      float high=valueNoise(field*vec2(2.8,2.5)+vec2(4.2,-6.4))*.11;
      float bank=low+high+.21*envelope+roll;
      float wrap=pow(max(0.,envelope),1.65);
      float mass=smoothstep(.52,.79,bank)*wrap;
      float edge=exp(-39.*abs(bank-.60))*wrap;
      float fringe=exp(-45.*abs(bank-.663))*wrap;
      float shine=smoothstep(.23,.81,uv.y)*(.32+low*.72);
      float ember=smoothstep(.57,.80,low)*.31;
      color=mix(vec3(.19,.21,.26),vec3(.87,.68,.40),min(.91,shine+ember));
      color=mix(color,vec3(1.,.91,.66),min(.96,edge*.61+fringe*.42+ember));
      a=fade*max(mass,edge*.21+fringe*.11)*density;
    }
    gl_FragColor=vec4(color,min(a,.80)*life);
    #include <colorspace_fragment>
  }
`;

const moteVertex=`
  attribute float phase;
  varying float light;
  uniform float beat, viewPx;
  void main(){
    vec3 p=position;
    p.y+=mod(phase*2.67+beat*(.043+.029*phase),1.31)-.27;
    p.x+=.10*sin(phase*34.+beat*.49);
    p.z+=.034*cos(phase*43.+beat*.46);
    light=(.40+.60*sin(phase*328.+beat*1.49)*sin(phase*328.+beat*1.49))*
      smoothstep(-.40,.06,p.y)*(1.-smoothstep(1.30,1.85,p.y));
    vec4 mv=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=clamp(viewPx*projectionMatrix[1][1]*(.24+phase*.47)/max(1.0,-mv.z),1.0,5.4);
  }
`;
const moteFragment=`
  uniform float life;
  varying float light;
  void main(){
    float r=length(gl_PointCoord-.5);
    float core=1.-smoothstep(.025,.29,r);
    float glow=1.-smoothstep(.10,.50,r);
    if(r>.50)discard;
    gl_FragColor=vec4(mix(vec3(1.,.53,.12),vec3(1.,.96,.78),core),
      life*light*(core*.83+glow*.20));
    #include <colorspace_fragment>
  }
`;

export function createExamDharmaSky(parent,{quiet=false}={}) {
  const root=new THREE.Group();
  root.name='exam-dharma-cloud-sea';
  parent.add(root);
  const mats=[];
  const layers=[];
  const add=(name,w,h,y,z,order,mode,seed,density,additive=false)=>{
    const material=new THREE.ShaderMaterial({
      vertexShader:vertex,fragmentShader:fragment,transparent:true,
      depthWrite:false,side:THREE.DoubleSide,toneMapped:false,
      blending:additive?THREE.AdditiveBlending:THREE.NormalBlending,
      uniforms:{life:{value:0},beat:{value:0},mode:{value:mode},seed:{value:seed},density:{value:density}},
    });
    const layer=new THREE.Mesh(new THREE.PlaneGeometry(w,h),material);
    layer.position.set(0,y,z);
    layer.renderOrder=order;layer.name=name;root.add(layer);
    mats.push(material);layers.push(layer);
    return layer;
  };
  add('exam-dharma-distant-cloud-horizon',6.5,4.15,.63,1.02,-32,0,0,1);
  add('exam-dharma-cloud-shafts',5.85,3.02,.38,.87,-25,1,0,1,true);
  add('exam-dharma-high-drift',5.9,1.32,.89,.75,-18,2,44.9,.75);
  add('exam-dharma-mid-sea',6.1,1.08,-.15,.49,-10,2,17.2,.94);
  add('exam-dharma-cloud-crossing',5.6,.81,-.27,-.50,13,2,85.5,.97);
  if(!quiet)add('exam-dharma-near-cloud-bank',5.9,.63,-.61,-.74,15,2,29.3,.79);

  const count=quiet?80:176;
  const data=new Float32Array(count*3), values=new Float32Array(count);
  let bits=620194942;
  const random=()=>{ bits=(Math.imul(bits,1664525)+1013904223)>>>0;return bits/4294967296; };
  for(let i=0;i<count;i++){
    const span=random();
    data[i*3]=(random()-.5)*(1.0+3.55*span);
    data[i*3+1]=random()*.83-.58;
    data[i*3+2]=.13-random()*.92;
    values[i]=random();
  }
  const moteGeo=new THREE.BufferGeometry();
  moteGeo.setAttribute('position',new THREE.BufferAttribute(data,3));
  moteGeo.setAttribute('phase',new THREE.BufferAttribute(values,1));
  const moteMat=new THREE.ShaderMaterial({
    vertexShader:moteVertex,fragmentShader:moteFragment,transparent:true,
    toneMapped:false,depthWrite:false,blending:THREE.AdditiveBlending,
    uniforms:{life:{value:0},beat:{value:0},viewPx:{value:quiet?220:310}},
  });
  const motes=new THREE.Points(moteGeo,moteMat);
  motes.renderOrder=20;motes.frustumCulled=false;motes.name='exam-dharma-gold-motes';
  root.add(motes);mats.push(moteMat);
  root.visible=false;
  return {
    root,
    update(time,life) {
      const u=THREE.MathUtils.clamp(life,0,1);
      root.visible=u>.001;
      if(!root.visible)return;
      for(const m of mats){m.uniforms.beat.value=time;m.uniforms.life.value=u;}
    },
    dispose(){
      for(const layer of layers)layer.geometry.dispose();
      moteGeo.dispose();
      for(const material of mats)material.dispose();
      root.removeFromParent();
    },
  };
}
