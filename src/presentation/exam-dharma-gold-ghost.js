import * as T from '../../vendor/three/three.module.js';

const TAU=Math.PI*2, V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const vs='varying vec3 W,N,Vd;void main(){vec4 p=modelViewMatrix*vec4(position,1.);W=position;N=normalize(normalMatrix*normal);Vd=normalize(-p.xyz);gl_Position=projectionMatrix*p;}';
const fs='uniform vec3 color;uniform float life,time,base,halo;varying vec3 W,N,Vd;void main(){vec3 n=normalize(N);float rim=pow(1.-abs(dot(n,normalize(Vd))),2.2);float light=.69+.31*max(0.,dot(n,normalize(vec3(-.34,.65,.65))));float mist=smoothstep(.005,.29,W.y);float bands=.91+.09*sin(time*.77+W.y*45.+sin(W.x*50.0));vec3 tint=mix(color*(light),vec3(1.,.92,.68),rim*.45);gl_FragColor=vec4(tint,life*base*mix(mist,1.,halo)*(.78+rim*.20)*bands);\\n#include <colorspace_fragment>\\n}';
export function createGoldGhost(parent){
 const root=new T.Group();root.name='gold-ghost-simian-sculpt';parent.add(root);
 const face=new T.Object3D();face.name='DharmaFace';face.position.set(0,.665,-.187);root.add(face);
 const right=new T.Object3D(),left=new T.Object3D();right.name='RightShoulder';left.name='LeftShoulder';right.position.set(.42,.51,0);left.position.set(-.42,.51,0);root.add(right,left);
 const maps=new Map();
 const mat=(hex,base,layer=3,bloom=false)=>{
   const m=new T.ShaderMaterial({vertexShader:vs,fragmentShader:fs.replaceAll('\\\\n','\n').replaceAll('\\n','\n'),transparent:true,depthWrite:false,side:T.DoubleSide,toneMapped:false,blending:bloom?T.AdditiveBlending:T.NormalBlending,uniforms:{color:{value:new T.Color(hex)},life:{value:0},time:{value:0},base:{value:base},halo:{value:bloom?1:0}}});
   maps.set(m,{p:[],i:[],layer});return m;
 };
 const flesh=mat(0xffb966,.86,4), brow=mat(0xc77b3f,.80,5), shade=mat(0x83502a,.84,5), chest=mat(0xd79048,.59), fur=mat(0xe6a050,.64,4), pale=mat(0xffcf87,.73,5), gold=mat(0xf6bd62,.83,5), purple=mat(0x895491,.61,5), pearl=mat(0xffeea5,.53,6,true), veil=mat(0xffbd59,.32,1,true);
 function add(m,p,f){const a=maps.get(m),off=a.p.length/3;for(const q of p)a.p.push(q.x,q.y,q.z);for(const j of f)a.i.push(j+off);}
 function loft(m,rings,count=36,pattern=0) {
   const p=[], f=[];
   for(let r=0;r<rings.length;r++){const [yy,w,d,zc,xoff=0]=rings[r];
     for(let j=0;j<count;j++){const a=j/count*TAU, s=Math.sin(a), c=Math.cos(a), b=pattern*Math.sin(2*a+.7)*Math.sin(Math.PI*r/(rings.length-1));
       p.push(V(xoff+w*s*(1+b), yy+b*.018, zc-d*c*(1+b)));}
   }
   for(let i=0;i<rings.length-1;i++)for(let j=0;j<count;j++){const a=i*count+j,b=i*count+(j+1)%count,c=(i+1)*count+j,d=(i+1)*count+(j+1)%count;f.push(a,c,b,b,c,d);}
   add(m,p,f);
 }
 function sweep(m,ps,rs,flat=.7,sides=7,samples=3){
   const c=new T.CatmullRomCurve3(ps.map(q=>V(...q)));const p=[],idx=[],n=(rs.length-1)*samples;
   for(let i=0;i<=n;i++){const t=i/n,o=c.getPoint(t), tangent=c.getTangent(t),a=V(0,0,1).cross(tangent);if(a.lengthSq()<.00001)a.set(1,0,0);a.normalize();const b=tangent.clone().cross(a);
    const q=t*(rs.length-1),j=Math.min(rs.length-2,Math.floor(q)),r=T.MathUtils.lerp(rs[j],rs[j+1],q-j);
    for(let k=0;k<sides;k++){const s=k*TAU/sides;p.push(o.clone().addScaledVector(a,Math.cos(s)*r).addScaledVector(b,Math.sin(s)*r*flat));}
   }
   for(let i=0;i<n;i++)for(let j=0;j<sides;j++){const a=i*sides+j,b=i*sides+(j+1)%sides,d=(i+1)*sides+j,e=(i+1)*sides+(j+1)%sides;idx.push(a,b,d,b,e,d);}
   add(m,p,idx);
 }
 const mir=(s,p)=>p.map(([x,y,z])=>[s*x,y,z]);
 function band(m,cx,cy,z,a,b,from,to,d,segments=54){
   const ps=[],r=[];for(let i=0;i<=segments;i++){const t=T.MathUtils.lerp(from,to,i/segments);ps.push([cx+a*Math.cos(t),cy+b*Math.sin(t),z]);r.push(d);}sweep(m,ps,r,.85,6,1);
 }
 // Broad contiguous shoulder mantle: layered spectral folds, not opaque plates.
 loft(chest,[[.012,.20,.07,.07],[.11,.32,.10,.025],[.23,.421,.123,.014],[.354,.525,.153,.01],[.462,.603,.146,.015],[.52,.562,.127,.018],[.57,.389,.104,.035],[.60,.261,.059,.035]],50,.1);
 loft(fur,[[.47,.16,.076,.022],[.54,.14,.092,.017],[.605,.105,.10,-.008],[.66,.090,.094,-.013],[.70,.072,.074,-.007]],36,.11);
 // Closed simian cranium, orbital shelf, broad muzzle and lower jaw lofts.
 loft(fur,[[.499,.042,.055,-.006],[.527,.102,.062,-.028],[.566,.133,.09,-.017],[.62,.164,.108,-.018],[.691,.174,.126,-.002],[.76,.169,.136,.009],[.832,.144,.117,.014],[.874,.091,.084,.011],[.89,.013,.020,.005]],50,.060);
 loft(flesh,[[.529,.010,.012,-.078],[.545,.056,.035,-.079],[.579,.094,.051,-.072],[.618,.106,.061,-.078],[.654,.125,.067,-.072],[.696,.127,.064,-.075],[.743,.119,.062,-.079],[.782,.097,.051,-.079],[.817,.058,.041,-.082],[.837,.008,.010,-.078]],48,.035);
 loft(flesh,[[.533,.013,.009,-.123],[.545,.045,.026,-.129],[.565,.071,.029,-.146],[.590,.080,.038,-.16],[.615,.087,.040,-.158],[.643,.062,.037,-.157],[.657,.028,.021,-.147]],42,.030);
 loft(brow,[[.634,.010,.009,-.174],[.646,.040,.028,-.176],[.670,.048,.028,-.167],[.694,.028,.022,-.151],[.721,.013,.013,-.147]],36,.02);
 for(const s of [-1,1]){
  sweep(shade,mir(s,[[.009,.653,-.196],[.023,.650,-.204],[.035,.654,-.198]]),[.001,.0045,.001],.65,7,4);
  sweep(shade,mir(s,[[.014,.686,-.139],[.037,.675,-.152],[.062,.668,-.148],[.084,.677,-.137],[.108,.692,-.111]]),[.001,.007,.008,.006,.001],.55,7,4);
  sweep(flesh,mir(s,[[.014,.688,-.132],[.037,.677,-.146],[.062,.673,-.143],[.088,.685,-.133],[.114,.694,-.111]]),[.002,.009,.010,.008,.001],.68,7,4);
  sweep(fur,mir(s,[[.017,.711,-.144],[.051,.709,-.148],[.078,.715,-.139],[.115,.73,-.100]]),[.0035,.013,.014,.002],.54,7,4);
  sweep(brow,mir(s,[[.021,.596,-.195],[.047,.596,-.190],[.077,.602,-.174]]),[.002,.0033,.001],.5,7,4);
  sweep(flesh,mir(s,[[.118,.638,-.114],[.138,.659,-.118],[.145,.680,-.104]]),[.001,.019,.003],.66,8,4);
  for(let j=0;j<31;j++){
   let u=j/30,k=.011*Math.sin(j*3.67+s*.39),x=.104+.049*Math.sin(u*2.33),y=.571+.247*u;
   for(let f=0;f<3;f++){
    const d=(f-1)*.003, m=(j+f)%4===0?pale:fur;
    sweep(m,mir(s,[[x+d,y+.012,-.084+k],[x+.016+d,y+.016,-.11+k],[x+.042+d+k,y-.008,-.078+k],[x+.069+d+k,y-(.022+.043*(1-u)),-.050+k]]),[.001,.005+.001*Math.sin(j),.003,.0002],.45,5,2);
   }
  }
  for(let j=0;j<9;j++){
   const x=.018+j*.009,y=.535+.021*j/8;
   sweep(j%3?pale:fur,mir(s,[[x,y,-.143],[x+.009,y-.016,-.138],[x+.017,y-.037,-.113]]),[.0045,.007,.0003],.57,6,3);
  }
  // Plum lacquer and chased gilt with tall outward coronet flame wings.
  sweep(purple,mir(s,[[.018,.831,-.12],[.090,.821,-.124],[.139,.831,-.110],[.174,.86,-.068],[.194,.883,-.032]]),[.011,.025,.021,.017,.002],.47,9,4);
  sweep(gold,mir(s,[[.003,.818,-.132],[.044,.808,-.136],[.076,.82,-.134],[.123,.826,-.11],[.159,.848,-.074],[.188,.881,-.031]]),[.002,.010,.011,.010,.009,.001],.8,7,4);
  for(let j=0;j<7;j++){
   const i=j/6; const ps=[[.101+i*.071,.83+i*.023,-.111+i*.073],[.112+i*.087,.874+i*.026,-.108+i*.075],[.171+i*.081,.930+i*.034,-.057+i*.085],[.220+i*.088,.972-i*.050,.003+i*.065]];
   sweep(j%2?purple:gold,mir(s,ps),[.002,.015,.01,.0005],.52,7,4);
   sweep(pale,mir(s,ps.map(([x,y,z])=>[x,y+.004,z-.005])),[.001,.0035,.003,.0003],.64,6,3);
  }
  // Individual interlocked gold mail beneath curved shoulder embroidery.
  for(let row=0;row<13;row++)for(let j=0;j<15;j++){
   const u=j/14,y=.246+row*.018;const x=.104+u*(.403+.085*Math.sin((row/12)*Math.PI));
   const z=-.145*Math.sqrt(Math.max(.03,1-(x/.61)**2))-.009;
   band((j+row)%7===0?pale:gold,s*(x+(row%2)*.008),y,z,.0099,.0067,0,TAU,.00189,8);
  }
  for(let j=0;j<6;j++){const x=.277+j*.036;const y=.549-j*.009;
   const points=[[x-.049,y-.027,-.103],[x,y+.009,-.095],[x+.052,y+.019,-.076],[x+.089,y+.001,-.055],[x+.105,y-.025,-.025]];
   sweep(j%2?gold:pale,mir(s,points),[.0008,.013,.010,.005,.0004],.38,7,4);
  }
 }
 sweep(shade,[[-.054,.596,-.186],[-.023,.595,-.194],[0,.594,-.199],[.023,.595,-.194],[.054,.596,-.186]],[.0005,.0035,.0034,.0035,.0005],.5,7,4);
 sweep(gold,[[0,.803,-.139],[0,.854,-.132],[0,.91,-.066],[0,.954,-.016]],[.003,.027,.017,.001],.66,9,4);
 sweep(purple,[[0,.825,-.150],[0,.865,-.149],[0,.899,-.097]],[.002,.015,.001],.65,8,4);
 // Layered halo geometry with gaps, not a plate; artistic glow belongs behind face.
 for(const [r,d,z,m] of [[.398,.005,.172,veil],[.451,.003,.178,gold],[.478,.006,.20,veil],[.504,.0028,.207,pearl]])for(let j=0;j<4;j++){
  const a=(j+.088)*TAU/4;band(m,0,.671,z,r,r,a,a+1.42,d);
 }
 for(let j=0;j<20;j++){const a=j/20*TAU,inr=.482,outr=.515;
  sweep(veil,[[inr*Math.cos(a),.671+inr*Math.sin(a),.206],[outr*Math.cos(a),.671+outr*Math.sin(a),.208]],[.002,.0007],.78,5,2);
 }
 const bound=[];
 for(const [m,a] of maps){
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(a.p,3));g.setIndex(a.i);g.computeVertexNormals();g.computeBoundingSphere();const obj=new T.Mesh(g,m);obj.renderOrder=a.layer;root.add(obj);bound.push(g);
 }
 return {root,face,shoulder:right,rightShoulder:right,leftShoulder:left,update(time,opacity=1){root.visible=opacity>.002;for(const mat of maps.keys()){mat.uniforms.time.value=time;mat.uniforms.life.value=Math.max(0,Math.min(1,opacity));}},dispose(){root.removeFromParent();for(const g of bound)g.dispose();for(const m of maps.keys())m.dispose();}};
}

