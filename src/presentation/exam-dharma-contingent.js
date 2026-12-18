
import * as T from '../../vendor/three/three.module.js';
const C=(...a)=>new T.Vector3(...a), TAU=Math.PI*2;
const vtx=`
varying vec3 P,N,V;
void main(){vec4 p=vec4(position,1.);vec3 n=normal;
#ifdef USE_INSTANCING
p=instanceMatrix*p;n=normalize(mat3(instanceMatrix)*n);
#endif
vec4 m=modelViewMatrix*p;P=p.xyz;N=normalize(normalMatrix*n);V=normalize(-m.xyz);gl_Position=projectionMatrix*m;}`;
const ftx=`
uniform float life,strength,clock,veil;
uniform vec3 tone;
varying vec3 P,N,V;
void main(){
 float rim=pow(1.-abs(dot(normalize(N),normalize(V))),2.05);
 float facet=.38+.60*max(0.,dot(normalize(N),normalize(vec3(-.28,.61,.73))));
 float pulse=.86+.14*sin(clock*1.12+P.y*12.+P.x*3.);
 float striation=.94+.06*sin(P.y*97.+P.x*35.);
 vec3 color=mix(tone*.46,tone,min(1.,facet*.88+rim*.71));
 color=mix(color,vec3(1.,.94,.69),rim*.79);
 float lower=mix(1.,smoothstep(-.31,.14,P.y),veil);
 gl_FragColor=vec4(color*striation,life*strength*(.60+rim*.38)*pulse*lower);
 #include <colorspace_fragment>
}`;
export function createGoldGhost(parent){
 const root=new T.Group();root.name='exam-dharma-gold-ghost';parent.add(root);
 const materials=[], geos=new Set(),m=(rgb,strength,add=false)=>{
  const q=new T.ShaderMaterial({transparent:true,depthWrite:false,toneMapped:false,side:T.FrontSide,
   blending:add?T.AdditiveBlending:T.NormalBlending,vertexShader:vtx,fragmentShader:ftx,
   uniforms:{life:{value:0},strength:{value:strength},clock:{value:0},veil:{value:0},tone:{value:new T.Color(rgb)}}});
  materials.push(q);return q;
 };
 const body=m(0xffbb68,.34), fur=m(0xf4a14a,.50), faceTone=m(0xffc674,.69), dark=m(0x663819,.86),
  glint=m(0xffcc51,.80), blaze=m(0xffeea6,.74,true), purple=m(0x9b4ba9,.69), garnet=m(0xf06e4a,.70);
 const su=new T.SphereGeometry(1,28,18);geos.add(su);
 const mesh=(n,g,mat,pos=[0,0,0],s=[1,1,1],o=3)=>{
  const x=new T.Mesh(g,mat);x.name=n;x.position.set(...pos);x.scale.set(...s);x.renderOrder=o;root.add(x);geos.add(g);return x;
 };
 const orb=(n,p,s,mat=body,o=3)=>mesh(n,su,mat,p,s,o);
 const path=(n,points,r,mat=glint,o=8)=>mesh(n,new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>C(...p))),14,r,5,false),mat,[0,0,0],[1,1,1],o);
 const pivot=(name,x,y,z)=>{const q=new T.Object3D();q.name=name;q.position.set(x,y,z);root.add(q);return q;};
 const face=pivot('exam-dharma-wukong-face',0,.71,-.207);
 const farShoulder=pivot('exam-dharma-right-shoulder',.67,.35,-.015);
 const nearShoulder=pivot('exam-dharma-left-shoulder',-.67,.35,-.015);
 const shoulder=farShoulder;
 // Sculpt coherent, non-spherical facial topology with regional displacements.
 const skin=su.clone(), pp=skin.attributes.position;
 const bell=(x,y,z,px,py,pz,w)=>Math.exp(-((x-px)**2+(y-py)**2+(z-pz)**2)/w);
 for(let i=0;i<pp.count;i++){
   const x=pp.getX(i),y=pp.getY(i),z=pp.getZ(i);
   const muzzle=.30*bell(x,y,z,0,-.40,-.85,.18);
   const cheeks=.11*bell(Math.abs(x),y,z,.67,-.12,-.68,.10);
   const sockets=.14*bell(Math.abs(x),y,z,.43,.24,-.91,.061);
   const ridge=.31*bell(x,y,z,0,.03,-1.,.066);
   pp.setXYZ(i,x*(1.-.24*Math.max(0.,-y)),y,z-muzzle-cheeks+sockets-ridge);
 }
 skin.computeVertexNormals();
 mesh('exam-dharma-simian-cranium',skin,faceTone,[0,.71,.008],[.23,.278,.225],5);
 orb('exam-dharma-neck',[0,.438,.023],[.178,.220,.142],body);
 orb('exam-dharma-simian-chin',[0,.545,-.150],[.110,.076,.101],faceTone,6);
 orb('exam-dharma-simian-nose-bridge',[0,.707,-.210],[.044,.066,.039],fur,8);
 orb('exam-dharma-simian-nose-tip',[0,.676,-.246],[.056,.026,.029],faceTone,8);
 path('exam-dharma-silent-mouth',[[-.080,.582,-.225],[-.043,.589,-.253],[0,.596,-.263],[.043,.589,-.253],[.08,.582,-.225]],.0032,dark,11);
 for(const s of [-1,1]){
  const d=(x,y,z)=>[s*x,y,z];
  orb('exam-dharma-ear',d(.218,.692,.014),[.044,.063,.033],fur);
  orb('exam-dharma-nostril',d(.032,.672,-.263),[.012,.005,.005],dark,11);
  path('exam-dharma-closed-lid',[d(.030,.741,-.252),d(.060,.732,-.267),d(.099,.733,-.263),d(.139,.750,-.233)],.006,dark,11);
  path('exam-dharma-upper-lid-rim',[d(.027,.753,-.248),d(.063,.743,-.265),d(.097,.746,-.259),d(.138,.759,-.231)],.0035,glint,12);
  path('exam-dharma-heavy-brow',[d(.027,.779,-.227),d(.059,.797,-.244),d(.108,.801,-.230),d(.159,.789,-.194)],.014,fur,8);
  for(let j=0;j<16;j++){
   const q=j/15;
   path('exam-dharma-tapered-cheek-fur',[d(.132+.040*q,.801-.202*q,-.197+.039*q),d(.195+.060*q,.779-.223*q,-.157+.015*q),
    d(.232+.034*q,.748-.255*q,-.103-.040*q)],.0035+(j%3)*.0012,j%4===0?blaze:fur,7);
  }
  for(let j=0;j<11;j++){
   const q=j/10;
   path('exam-dharma-long-mane',[d(.070+.105*q,.614-.030*q,-.206+.066*q),d(.060+.153*q,.529-.038*q,-.19+.077*q),
    d(.040+.147*q,.455-.068*q,-.153+.081*q)],.0037+(j%4)*.0011,j%3===0?glint:fur,8);
  }
  path('exam-dharma-winged-crown',[d(.034,.894,-.178),d(.138,.918,-.156),d(.212,.930,-.100),d(.270,.984,-.054),d(.311,1.073,-.024)],.018,glint);
  for(let j=0;j<4;j++){
   const q=j*.032;
   path('exam-dharma-crown-feather',[d(.176+q,.901+.14*q,-.138),d(.238+q,.935+.51*q,-.102),d(.286+q,1.013+.61*q,-.057)],.005,blaze,10);
  }
  orb('exam-dharma-shoulder-carapace',d(.609,.325,.040),[.329,.245,.222],body);
  for(let j=0;j<5;j++){
   const a=j*.032;
   path('exam-dharma-shoulder-gold-relief',[d(.32+a,.345-a,-.127),d(.48+a,.53-a*.7,-.154),d(.675+a,.49-a*.38,-.148),
    d(.79+a,.37-a*.95,-.125),d(.89+a*.62,.23-a*.68,-.065)],.009,j%2?glint:blaze,8);
  }
  path('exam-dharma-collar-relief',[d(.035,.291,-.280),d(.182,.342,-.260),d(.29,.445,-.168),d(.46,.472,-.151)],.012,glint,8);
 }
 orb('exam-dharma-crown-purple-front',[0,.908,-.135],[.199,.060,.092],purple,7);
 orb('exam-dharma-crown-ruby',[0,.935,-.218],[.048,.054,.022],garnet,10);
 orb('exam-dharma-shoulders-chest',[0,.084,.007],[.646,.428,.278],body,2);
 orb('exam-dharma-cloudward-torso',[0,-.26,.054],[.57,.479,.197],m(0xffaf56,.16),1);
 orb('exam-dharma-armor-keystone',[0,.259,-.280],[.089,.096,.047],glint,8);
 const rows=22,cols=31;
 const links=new T.TorusGeometry(.014,.00245,4,9);geos.add(links);
 const mail=m(0xffd37c,.80,true);mail.uniforms.veil.value=.88;
 const q=new T.Object3D(), chain=new T.InstancedMesh(links,mail,rows*cols);
 chain.name='exam-dharma-gold-chainmail';let count=0;
 for(let a=0;a<rows;a++)for(let b=0;b<cols;b++){
   const y=.217-a*.023,x=(b-cols/2+(a%2)*.5)*.032;
   if((x/.51)**2+((y+.045)/.40)**2>1||Math.hypot(x*1.18,y-.262)<.10)continue;
   q.position.set(x,y,-.281*Math.sqrt(Math.max(.04,1-(x/.67)**2-((y-.069)/.507)**2))-.012);
   const wet=Math.min(1,Math.max(.20,(y+.31)/.23));
   q.rotation.set((a%2?-.30:.31)+y*.23,-x*.99,(b%2?1:-1)*.48);
   q.scale.set(1,wet,1);q.updateMatrix();chain.setMatrixAt(count++,q.matrix);
 }
 chain.count=count;chain.renderOrder=9;root.add(chain);
 for(const [r,w,o] of [[.630,.012,-7],[.662,.004,-6],[.723,.0039,-7]]){
   const ring=mesh('exam-dharma-solar-halo',new T.TorusGeometry(r,w,6,126),blaze,[0,.708,.28],[1,1,1],o);
   ring.rotation.y=0;
 }
 return {root,face,shoulder,nearShoulder,farShoulder,leftShoulder:nearShoulder,rightShoulder:farShoulder,
  update(time,opacity){const u=T.MathUtils.clamp(opacity,0,1);for(const mat of materials){mat.uniforms.life.value=u;mat.uniforms.clock.value=time;}},
  dispose(){for(const g of geos)g.dispose();for(const mat of materials)mat.dispose();root.removeFromParent();}
 };
}
