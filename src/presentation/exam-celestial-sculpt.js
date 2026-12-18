// Original celestial Wukong sculpt, shared only by the two exam manifestations.
// Metres in the standing rig; facing -Z. Decorative faces are batched by finish:
// a head with dozens of relief planes still uses at most six draw calls.
import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from './render.js';

const TAU=Math.PI*2, V=(x,y,z)=>new THREE.Vector3(x,y,z);
const mix=THREE.MathUtils.lerp;
export const joint=(p,x=0,y=0,z=0,name='')=>{
  const g=new THREE.Group(); g.name=name; g.position.set(x,y,z); p.add(g); return g;
};
const tones=['shadow','umber','ivory','metal','gold','light'];
export function examFinishes(ghost=false){
  if(!ghost){
    const recipe=[[INK.OBSIDIAN,.64,.07],[INK.SAND,.71,.095],[INK.SAND,.35,.48],[INK.ORANGE,.67,.12],[INK.ORANGE,.54,.25],[INK.ORANGE,.14,.79]];
    return Object.fromEntries(tones.map((k,i)=>{
      const [ink,shadeScale,shadeBias]=recipe[i];
      return [k,makeInkMaterial({ink,shadeScale,shadeBias,side:THREE.DoubleSide})];
    }));
  }
  // These are independent of the main game's G-buffer. Value hierarchy matters
  // more than bloom: dark eye sockets retain the monkey's expression on paper.
  const recipe=[
    [0x442d31,.78],[0x866249,.90],[0xf7dcac,.86],
    [0xb38954,.86],[0xfbd584,.91],[0xfff7cc,.97]
  ];
  return Object.fromEntries(tones.map((k,i)=>{
    const [color,alpha]=recipe[i];
    const m=new THREE.MeshBasicMaterial({color,transparent:true,opacity:alpha,side:THREE.DoubleSide,
      vertexColors:true,depthWrite:false,forceSinglePass:true});
    m.userData.alpha=alpha;
    return [k,m];
  }));
}
function atelier(parent,mats,label){
  const slots={};
  function tri(k,a,b,c){
    const slot=slots[k]??=( {p:[],n:[],c:[]} );
    const n=new THREE.Vector3().subVectors(b,a).cross(new THREE.Vector3().subVectors(c,a)).normalize();
    // Broad, engraved gold lit from top-left-front. Same geometry feeds both
    // the unlit overlay and the normal-aware pen renderer without another pass.
    const lamp=.55+.45*Math.abs(n.x*-.43+n.y*.66+n.z*-.62);
    for(const v of [a,b,c]){slot.p.push(v.x,v.y,v.z);slot.n.push(n.x,n.y,n.z);slot.c.push(lamp,lamp,lamp);}
  }
  // Horizontal sections, specified as [y, width, depth, centerZ, centerX].
  function hull(k,rows,count=12){
    const rings=rows.map(([y,w,d,z=0,x=0])=>Array.from({length:count},(_,i)=>{
      const a=TAU*i/count; return V(x+w*Math.sin(a),y,z-d*Math.cos(a));
    }));
    for(let l=0;l<rings.length-1;l++)for(let i=0;i<count;i++){
      const a=rings[l][i],b=rings[l][(i+1)%count],c=rings[l+1][i],d=rings[l+1][(i+1)%count];
      tri(k,a,c,b);tri(k,c,d,b);
    }
    for(const [j,sgn] of [[0,-1],[rows.length-1,1]]){
      const row=rows[j],o=V(row[4]??0,row[0],row[3]??0);
      for(let i=0;i<count;i++){const a=rings[j][i],b=rings[j][(i+1)%count];if(sgn>0)tri(k,o,b,a);else tri(k,o,a,b);}
    }
  }
  // A tapered flame/feather with two chased planes meeting on a raised spine.
  // Rail points [x,y,z,halfWidth]; a negative ridge can engrave the surface.
  function blade(k,rail,ridge=.008){
    const spine=rail.map(([x,y,z])=>V(x,y,z));
    const rows=spine.map((p,i)=>{
      const d=spine[Math.min(spine.length-1,i+1)].clone().sub(spine[Math.max(0,i-1)]);
      const len=Math.hypot(d.x,d.y)||1,n=V(-d.y/len,d.x/len,0).multiplyScalar(rail[i][3]);
      const s=p.clone();s.z-=Math.min(1,rail[i][3]/.024)*ridge;
      return [p.clone().add(n),s,p.clone().sub(n)];
    });
    for(let i=0;i<rows.length-1;i++)for(let j=0;j<2;j++){
      const [a,b]=rows[i].slice(j,j+2),[c,d]=rows[i+1].slice(j,j+2);
      tri(k,a,b,c);tri(k,b,d,c);
    }
  }
  function thread(k,points,width=.006){
    const p=points.map(([x,y,z])=>V(x,y,z)); if(p.length<2)return;
    const curve=new THREE.CatmullRomCurve3(p),seg=Math.max(6,Math.min(32,p.length*3));
    const geo=new THREE.TubeGeometry(curve,seg,width,5,false),pos=geo.attributes.position,idx=geo.index;
    const aa=V(),bb=V(),cc=V();
    for(let i=0;i<idx.count;i+=3)tri(k,aa.fromBufferAttribute(pos,idx.getX(i)),bb.fromBufferAttribute(pos,idx.getX(i+1)),cc.fromBufferAttribute(pos,idx.getX(i+2)));
    geo.dispose();
  }
  function finish(order=0){
    const group=joint(parent,0,0,0,label);
    for(const [i,k] of tones.entries()){
      if(!slots[k])continue; const b=slots[k],g=new THREE.BufferGeometry();
      g.setAttribute('position',new THREE.Float32BufferAttribute(b.p,3));
      g.setAttribute('normal',new THREE.Float32BufferAttribute(b.n,3));
      if(mats[k].vertexColors)g.setAttribute('color',new THREE.Float32BufferAttribute(b.c,3));
      g.computeBoundingSphere();
      const mesh=new THREE.Mesh(g,mats[k]);mesh.name=label+'-'+k;mesh.renderOrder=order+i*.005;group.add(mesh);
    }
    return group;
  }
  return {hull,blade,thread,finish};
}
const mirror=(path,s)=>path.map(([x,y,z,...rest])=>[s*x,y,z,...rest]);
export function sculptMask(parent,mats){
  const a=atelier(parent,mats,'exam-wukong-celestial-mask'),{hull,blade,thread}=a;
  // Tapered mandible, long zygomatic ridges, projecting flat muzzle; avoid the
  // circular cheeks and button eyes of the old campus figurine.
  hull('shadow',[[-.216,.046,.066,.014],[-.15,.133,.121],[-.055,.182,.143],[.067,.194,.163],[.167,.165,.128,.010],[.218,.078,.079,.028]],14);
  hull('umber',[[-.161,.049,.037,-.120],[-.109,.116,.065,-.132],[-.047,.131,.060,-.137],[.012,.110,.053,-.137],[.103,.108,.035,-.118]],12);
  hull('ivory',[[-.130,.046,.018,-.182],[-.096,.086,.035,-.196],[-.062,.071,.049,-.193],[-.037,.046,.036,-.183]],12);
  hull('shadow',[[-.072,.021,.015,-.234],[-.052,.046,.021,-.234],[-.034,.036,.017,-.226],[-.025,.019,.012,-.221]],10);
  blade('umber',[[0,.086,-.188,.010],[0,.027,-.193,.020],[0,-.028,-.223,.026],[0,-.045,-.229,.012]],.009);
  thread('shadow',[[-.066,-.092,-.216],[-.034,-.104,-.229],[0,-.105,-.233],[.037,-.102,-.228],[.065,-.09,-.215]],.0036);
  for(const s of [-1,1]){
    const b=(k,path,r)=>blade(k,mirror(path,s),r);
    const t=(k,path,r)=>thread(k,mirror(path,s),r);
    b('umber',[[.149,.073,-.091,.032],[.201,.085,-.036,.045],[.238,.043,-.025,.022],[.214,-.015,-.040,.025],[.171,-.028,-.088,.024]],.016);
    b('shadow',[[.18,.062,-.077,.008],[.210,.068,-.062,.016],[.218,.036,-.054,.010],[.193,.007,-.066,.005]]);
    for(let i=0;i<5;i++){
      const z=.046-i*.025;
      b(i%2?'ivory':'umber',[[.118,.117-i*.021,z-.105,.027],[.185,.095-i*.034,z-.028,.033],[.201+i*.005,.027-i*.043,z-.004,.024],[.189+i*.006,-.044-i*.043,z+.026,.002]],.016);
    }
    b('shadow',[[.021,.040,-.189,.014],[.074,.054,-.191,.027],[.130,.079,-.163,.021],[.154,.087,-.138,.001]],.009);
    b('light',[[.029,.039,-.203,.001],[.061,.045,-.204,.0047],[.092,.053,-.198,.006],[.122,.067,-.182,.001]],.004);
    b('ivory',[[.015,.045,-.190,.012],[.051,.075,-.190,.016],[.104,.088,-.167,.018],[.161,.105,-.133,.003]],.014);
    b('metal',[[.138,.037,-.153,.003],[.116,.014,-.172,.013],[.089,-.027,-.187,.017],[.073,-.066,-.181,.003]],.011);
    b('ivory',[[.181,.023,-.106,.006],[.169,-.018,-.127,.013],[.139,-.070,-.157,.026],[.092,-.127,-.154,.015],[.067,-.16,-.136,.001]],.011);
    // Scroll brows and central crescent form a recognisable crown, with reversed
    // flame tips and a folded metal back, not a pair of floating horns.
    b('metal',[[.004,.126,-.165,.007],[.057,.157,-.160,.020],[.13,.172,-.119,.031],[.187,.150,-.072,.018],[.207,.124,-.024,.004]],.015);
    t('light',[[.006,.126,-.181],[.060,.159,-.179],[.123,.170,-.151],[.176,.154,-.103],[.20,.138,-.057]],.0045);
    b('gold',[[.073,.164,-.146,.008],[.111,.216,-.102,.026],[.160,.244,-.085,.021],[.186,.294,-.066,.004],[.182,.311,-.060,.0004]],.022);
    b('metal',[[.039,.163,-.146,.013],[.105,.238,-.101,.035],[.133,.296,-.084,.029],[.121,.352,-.082,.012],[.106,.372,-.087,.001]],.016);
    b('ivory',[[.026,.137,-.162,.002],[.064,.179,-.160,.009],[.079,.224,-.151,.014],[.065,.267,-.137,.009],[.044,.293,-.124,.001]],.008);
    // Long tapered pheasant feathers lean backwards, keeping the face legible.
    b('shadow',[[.099,.166,.040,.020],[.179,.266,.066,.027],[.265,.310,.103,.022],[.342,.326,.180,.017],[.404,.301,.255,.001]],.016);
    b('gold',[[.102,.179,.021,.005],[.174,.264,.054,.006],[.26,.313,.091,.005],[.35,.328,.178,.003],[.404,.301,.251,.001]],.006);
  }
  blade('gold',[[0,.108,-.180,.001],[0,.154,-.177,.028],[0,.190,-.155,.019],[0,.231,-.139,.003]],.016);
  blade('light',[[0,.125,-.194,.001],[0,.154,-.196,.008],[0,.180,-.174,.001]],.003);
  return a.finish(4);
}

export function sculptCuirass(parent,mats){
  const a=atelier(parent,mats,'exam-wukong-sacred-armour'),{hull,blade,thread}=a;
  hull('shadow',[[-.13,.144,.097],[.042,.166,.109],[.213,.211,.130],[.385,.248,.135],[.477,.165,.092],[.49,.075,.072]],14);
  for(const s of [-1,1]){
    const b=(k,p,r)=>blade(k,mirror(p,s),r);
    // Ivory cowl spiralling across an antique-gold breastplate; articulated
    // pauldrons terminate in flared leaf tips, not spherical shoulder pads.
    b('ivory',[[.096,.484,.000,.021],[.136,.437,-.083,.046],[.118,.372,-.152,.051],[.068,.313,-.164,.041],[.004,.249,-.170,.020]],.019);
    b('metal',[[.010,.286,-.159,.004],[.083,.289,-.157,.045],[.173,.329,-.131,.058],[.232,.356,-.088,.037],[.264,.391,-.030,.001]],.026);
    for(let i=0;i<3;i++){
      const y=.254-i*.071;
      b(i%2?'umber':'metal',[[.005,y-.030,-.132,.014],[.071,y-.014,-.141,.025],[.133,y+.018,-.111,.025],[.187,y+.051,-.072,.001]],.018);
      b('gold',[[.014,y-.056,-.139,.003],[.081,y-.031,-.151,.005],[.155,y+.006,-.114,.004],[.184,y+.042,-.080,.001]],.005);
    }
    for(let i=0;i<3;i++){
      const ox=.018*i,oy=.025*i,oz=.043*i;
      b(i===1?'gold':'metal',[[.13+ox,.385+oy,.042-oz,.024],[.197+ox,.43+oy,.025-oz,.065],[.27+ox,.444+oy,.006-oz,.055],[.320+ox,.49+oy,.014-oz,.029],[.342+ox,.552+oy,.033-oz,.001]],.031);
    }
    // Split battle skirt, engraved centre line.
    for(let i=0;i<3;i++){
      const x=.07*i,z=.042*i;
      b(i%2?'umber':'metal',[[.051+x,.055,-.135+z,.026],[.084+x,-.052,-.151+z,.038],[.100+x,-.139,-.111+z,.038],[.105+x,-.215,-.060+z,.002]],.016);
      b('gold',[[.046+x,.040,-.156+z,.003],[.084+x,-.06,-.169+z,.004],[.105+x,-.199,-.078+z,.001]],.004);
    }
    thread('gold',mirror([[.098,.463,-.087],[.111,.411,-.143],[.082,.339,-.180],[.015,.255,-.187]],s),.005);
  }
  hull('gold',[[-.008,.162,.116],[.026,.182,.125],[.052,.177,.119]],14);
  blade('gold',[[0,.381,-.147,.002],[0,.307,-.178,.039],[0,.235,-.171,.026],[0,.192,-.150,.001]],.024);
  blade('light',[[0,.35,-.165,.001],[0,.301,-.206,.011],[0,.262,-.190,.001]],.0035);
  return a.finish(3);
}
export function limbSleeve(parent,mats,thigh=false){
  const a=atelier(parent,mats,'exam-wukong-brocade');
  const r=thigh?.098:.072,h=thigh?.29:.20;
  a.hull('umber',[[-h,r*.69,r*.78],[-h*.64,r*.82,r*.82],[-h*.37,r*1.14,r],[-.015,r*.88,r*.88]],10);
  a.hull('metal',[[-h,r*.76,r*.81],[-h+.016,r*.87,r*.88],[-h+.035,r*.84,r*.85]],10);
  a.blade('gold',[[0,-.018,-r*.89,.002],[0,-h*.31,-r*1.06,r*.27],[0,-h*.63,-r*.88,r*.18],[0,-h*.88,-r*.8,.001]],.009);
  return a.finish();
}

// Mandorla: nested engraved gold wheels, wind-torn spokes and two echo arms
// on either side. All leaves and fingers share batches; no individual meshes.
export function sculptMandorla(parent,mats){
  const a=atelier(parent,mats,'exam-wukong-wheel-of-flame'),{blade,hull}=a;
  const arc=(k,r,z,start,end,w,n=32)=>blade(k,Array.from({length:n+1},(_,j)=>{
    const f=j/n,b=mix(start,end,f);
    return [Math.cos(b)*r,.62+Math.sin(b)*r,z,w*(.22+.78*Math.sin(Math.PI*f)**.55)];
  }),.006);
  arc('metal',.51,.175,-Math.PI*.64,Math.PI*1.34,.020,60);
  arc('light',.505,.152,-Math.PI*.62,Math.PI*1.32,.0045,60);
  arc('gold',.562,.225,-Math.PI*.58,Math.PI*1.38,.010,60);
  for(let i=0;i<28;i++){
    const ang=TAU*(i+.17)/28;
    arc(i%4===0?'light':'gold',.60,.265,ang,ang+.12,.006,5);
    const len=.104+.12*((i*13%23)/23);
    const p=[[.571,-.038,.013],[.62,-.016,.030],[.68,.020,.027],[.67+len*.37,.041,.017],[.65+len,.028,.001]];
    blade(i%4<2?'metal':'gold',p.map(([r,b,w],j)=>[Math.cos(ang+b)*r,.62+Math.sin(ang+b)*r,.295+.012*j,w]),.015);
  }
  for(const s of [-1,1])for(let j=0;j<2;j++){
    const x=s*(.65+j*.18),y=.36+j*.20,z=.19+j*.10;
    const k=j?'metal':'umber';
    blade(k,[[s*.22,.32,.18,.067],[s*(.34+j*.04),.22+j*.06,.24,.059],[s*(.47+j*.09),.21+j*.12,.22,.051],[x,y-.090,z,.041]],.032);
    hull(k,[[y-.10,.046,.034,z,x],[y-.037,.068,.040,z,x],[y+.034,.079,.037,z,x],[y+.071,.054,.022,z,x]],9);
    // Curled mudra silhouette: two raised fingers, two gathered; open thumb.
    for(let f=0;f<4;f++){
      const u=(f-1.5)*.030, h=[.10,.145,.116,.066][f],fy=y+.046;
      blade(j?'gold':'ivory',[[x+s*u,fy,z-.014,.017],[x+s*u*.98,fy+h*.35,z-.026,.013],[x+s*u*1.28,fy+h*.70,z-.044,.009],[x+s*u*1.53,fy+h,z-.057,.003]],.007);
    }
    blade('gold',[[x-s*.045,y-.018,z-.014,.012],[x-s*.084,y+.012,z-.026,.013],[x-s*.108,y+.050,z-.040,.005]],.008);
  }
  return a.finish(-3);
}
export function sculptHeavenPalm(parent,mats){
  const g=joint(parent,0,0,0,'exam-dharma-open-palm');
  const a=atelier(g,mats,'exam-dharma-palm-relief');
  const bins={}; const rg=(k,p)=>{const x=bins[k]??=[];x.push(...p);};
  // Actual lower envelope has a real, triangulated vertex directly over the
  // nightmare's crown. Texture/engraving must not change this contact plane.
  const bottom=(x,z)=>-.0895+.078*Math.min(1,Math.hypot(x/.242,z/.268))**1.45;
  const pos=(r,b)=>[.242*r*Math.cos(b),.268*r*Math.sin(b)];
  const vc=(k,a,b,c)=>rg(k,[a,b,c]);
  const levels=[0,.035,.12,.24,.42,.60,.80,1], N=32;
  for(let i=1;i<levels.length;i++)for(let j=0;j<N;j++){
    const pt=(r,k)=>{const [x,z]=pos(r,TAU*k/N);return [x,bottom(x,z),z];};
    const v=pt(levels[i-1],j),w=pt(levels[i],j),u=pt(levels[i],j+1),d=pt(levels[i-1],j+1);
    vc('ivory',v,w,u); if(i>1)vc('ivory',v,u,d);
    if(i===levels.length-1){
      const t=[w[0],.047,w[2]],q=[u[0],.047,u[2]];
      vc('metal',w,t,u);vc('metal',t,q,u);vc('umber',[0,.075,.014],q,t);
    }
  }
  // Engraved annuli on the hand, including two small enough to cross the arena.
  const rings=[[.029,.0034,'light'],[.064,.0022,'gold'],[.205,.007,'gold'],[.225,.0028,'light'],[.40,.005,'gold'],[.624,.013,'metal'],[.644,.004,'light']];
  for(const [r,w,k] of rings)for(let j=0;j<N;j++){
    const q=(u,v)=>{const [x,z]=pos(u,TAU*v/N);return [x,bottom(x,z)-Math.min(.00020,.008*u),z];};
    const o=q(r-w,j),p=q(r+w,j),s=q(r+w,j+1),t=q(r-w,j+1);vc(k,o,p,s);vc(k,o,s,t);
  }
  for(let j=0;j<12;j++){
    const b=j*TAU/12;
    const q=(r,theta)=>{const [x,z]=pos(r,theta);return [x,bottom(x,z)-.00022,z];};
    vc('gold',q(.245,b),q(.338,b+.09),q(.535,b));vc('metal',q(.245,b),q(.535,b),q(.338,b-.09));
  }
  // Tapered fingers sweep toward the deep stage. Actual knuckles / nail planes
  // catch the light instead of five identical sausage-shaped meshes.
  const fingers=[[-.164,.045,.223,.034],[-.056,.015,.302,.041],[.059,-.033,.321,.043],[.162,-.059,.243,.035]];
  for(const [x,dx,len,r] of fingers){
    const sections=[[.0,.94],[.22,1.04],[.48,.84],[.58,.91],[.77,.73],[.88,.70],[1,.31]];
    const ring=(u,rad)=>Array.from({length:9},(_,j)=>{
      const b=TAU*j/9;return [x+dx*u+Math.cos(b)*r*rad,.032+.025*Math.sin(u*Math.PI)+r*rad*Math.sin(b),.18+len*u];
    });
    for(let l=1;l<sections.length;l++){
      const left=ring(...sections[l-1]),right=ring(...sections[l]);
      for(let i=0;i<9;i++){const j=(i+1)%9;const k=l===6?'gold':i<5?'metal':'ivory';vc(k,left[i],left[j],right[i]);vc(k,right[i],left[j],right[j]);}
      if(l===6)for(let i=1;i<8;i++)vc('light',right[0],right[i],right[i+1]);
    }
  }
  a.blade('metal',[[-.17,.017,-.03,.048],[-.243,.010,.06,.047],[-.31,.028,.15,.032],[-.335,.064,.19,.013]],.018);
  const relief=a.finish(8);
  for(const [i,k] of tones.entries()){
    if(!bins[k])continue;
    const geo=new THREE.BufferGeometry(),p=bins[k].flat();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3)); geo.computeVertexNormals();
    const norms=geo.attributes.normal,colors=[];
    for(let n=0;n<norms.count;n++){const v=.74+.26*Math.abs(norms.getY(n));colors.push(v,v,v);}
    geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.computeBoundingSphere();
    const m=new THREE.Mesh(geo,mats[k]);m.name='exam-palm-'+k;m.renderOrder=7+i*.006;relief.add(m);
  }
  joint(g,0,-.0895,0,'exam-dharma-palm-contact');
  return g;
}

