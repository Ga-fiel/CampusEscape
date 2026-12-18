import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from '../presentation/render.js';

// Canteen stranger: every visible surface is a rigid rectangular brick.
// Keep this separate from the teacher rig: the canteen trigger and all of its
// movement/look-at animation continue to use the original actor and joints.
export function applyCanteenStrangerVisual(rig) {
  const { hips, torso, head, arms, forearms, thighs, shins } = rig;
  const joints = [hips, torso, head, ...arms, ...forearms, ...thighs, ...shins];
  const teacherProps = new Set([rig.book, rig.chalk, rig.finger]);
  for (const joint of joints) {
    for (const child of [...joint.children]) {
      if (!child.isMesh) continue;
      joint.remove(child);
      if (teacherProps.has(child)) child.visible = false; // keep rig handles, never draw the chalk
      else child.geometry.dispose();
    }
  }

  const { OLIVE: olive, SAND: sand, SLATE: slate, BLACK: steel } = INK;
  const batches = new Map(joints.map(joint => [joint, []]));
  const put = (joint, name, ink, xyz, size, rotation = [0, 0, 0], fill = 1) =>
    batches.get(joint).push({ name, ink, xyz, size, rotation, fill });

  // Faces -Z. Four terraces make the helmet crown readable from every angle;
  // the brow overhang and forward black glass are separate from the lower jaw.
  put(head, 'head-block', sand, [0,-.020,.008],[.39,.30,.33]);
  put(head, 'helmet-wrap', olive, [0,.017,.012],[.50,.22,.41]);
  put(head, 'helmet-rim', olive, [0,.094,-.007],[.544,.079,.463]);
  put(head, 'helmet-crown-low', olive, [0,.157,.011],[.512,.070,.426]);
  put(head, 'helmet-crown-mid', olive, [0,.210,.018],[.444,.045,.368]);
  put(head, 'helmet-crown-high', olive, [0,.244,.022],[.346,.027,.287]);
  put(head, 'nape-guard', olive, [0,-.066,.165],[.386,.137,.100]);
  put(head, 'goggle-frame', slate, [0,.022,-.218],[.457,.153,.058]);
  put(head, 'visor-glass', slate, [0,.022,-.252],[.411,.114,.022]);
  put(head, 'visor-top-glint', steel, [-.072,.069,-.266],[.223,.014,.010]);
  put(head, 'visor-small-glint', steel, [.129,.069,-.266],[.042,.014,.010]);
  put(head, 'chin-block', olive, [0,-.144,-.147],[.345,.086,.142]);
  put(head, 'chin-bridge', olive, [0,-.076,-.202],[.129,.079,.080]);
  put(head, 'under-chin-shadow', slate, [0,-.192,-.094],[.265,.027,.160]);
  put(head, 'chin-centre-ridge', olive, [0,-.106,-.246],[.101,.052,.020]);
  for (const s of [-1,1]) {
    put(head, 'ear-housing', olive, [s*.254,-.019,.018],[.066,.160,.153]);
    put(head, 'ear-inset', slate, [s*.290,-.022,.013],[.016,.103,.091]);
    put(head, 'ear-face', olive, [s*.301,-.022,.013],[.012,.066,.060]);
    put(head, 'visor-temple', slate, [s*.230,.017,-.135],[.055,.105,.144],[0,s*.055,0]);
    put(head, 'mask-cheek', olive, [s*.158,-.097,-.192],[.121,.112,.094],[0,s*.18,s*.16]);
    put(head, 'mask-diagonal', slate, [s*.102,-.111,-.240],[.125,.026,.013],[0,0,s*.41]);
  }

  put(hips, 'hip-girdle', sand, [0,.009,0],[.494,.154,.313]);
  put(hips, 'belt', olive, [0,.069,0],[.512,.079,.327]);
  put(hips, 'buckle', slate, [0,.070,-.174],[.124,.065,.022]);
  put(hips, 'buckle-inset', sand, [0,.070,-.188],[.070,.030,.015]);
  put(torso, 'tunic-waist', sand, [0,.176,.004],[.464,.221,.325]);
  put(torso, 'tunic-chest', sand, [0,.367,.007],[.504,.209,.336]);
  put(torso, 'tunic-yoke', sand, [0,.476,.006],[.537,.113,.316]);
  put(torso, 'neck-post', sand, [0,.571,0],[.208,.125,.196]);
  put(torso, 'collar', slate, [0,.527,-.006],[.330,.073,.263]);
  put(torso, 'vest-back', olive, [0,.315,.168],[.449,.367,.078]);
  put(torso, 'vest-front', slate, [0,.315,-.169],[.440,.362,.060]);
  put(torso, 'chest-panel', olive, [0,.327,-.203],[.306,.236,.031]);
  for (const s of [-1,1]) {
    put(torso, 'shoulder-webbing', slate, [s*.165,.463,.004],[.073,.125,.353]);
    put(torso, 'back-panel', olive, [s*.110,.326,.215],[.184,.260,.040]);
    put(torso, 'back-panel-top', sand, [s*.110,.438,.239],[.165,.022,.014]);
    put(torso, 'flank-panel', olive, [s*.242,.274,.017],[.037,.145,.222]);
    put(torso, 'vest-seam', olive, [s*.178,.402,-.201],[.047,.154,.028]);
    put(torso, 'harness-clasp', sand, [s*.176,.439,-.221],[.060,.041,.013]);
    put(torso, 'belt-loop', sand, [s*.157,.070,-.170],[.030,.062,.022]);
  }
  // Raised, offset layers instead of texture decals: silhouette and pattern
  // stay legible through the notebook outline pass, also from behind.
  for (let i=0;i<3;i++) {
    put(torso, 'carrier-rib', slate, [.015,.264+i*.046,-.225],[.243,.015,.018]);
    put(torso, 'back-rib', slate, [0,.225+i*.053,.239],[.335,.017,.013]);
  }
  put(torso, 'cross-strap', slate, [-.067,.377,-.241],[.055,.290,.020],[0,0,-.69]);
  put(torso, 'strap-tab', sand, [-.078,.372,-.255],[.057,.028,.012],[0,0,-.69]);
  put(torso, 'chest-badge', olive, [.122,.393,-.244],[.085,.072,.030]);
  put(torso, 'badge-mark', sand, [.122,.394,-.263],[.039,.023,.012]);
  for (let i=0;i<3;i++) {
    const x=(i-1)*.130;
    put(torso, 'pouch-welt', slate, [x,.173,-.194],[.121,.145,.075]);
    put(torso, 'pouch-body', olive, [x,.162,-.210],[.099,.101,.076]);
    put(torso, 'pouch-flap', sand, [x,.205,-.238],[.106,.040,.034]);
    put(torso, 'pouch-tab', slate, [x,.182,-.254],[.020,.036,.012]);
  }
  // A blocky carry loop peeks over one shoulder, as in the reference.
  // This is a closed, decorative handle on the pack, not an equipped item.
  put(torso, 'pack', olive, [.064,.339,.250],[.210,.285,.070]);
  for (const s of [-1,1])
    put(torso, 'carry-loop-post', slate, [.201+s*.034,.533,.234],[.022,.175,.037],[0,0,-.37]);
  put(torso, 'carry-loop-cap', slate, [.233,.614,.234],[.089,.032,.041],[0,0,-.37]);

  for (let i=0;i<2;i++) {
    const s=i===0?-1:1, off=s*.076, arm=arms[i], wrist=forearms[i], leg=thighs[i], shin=shins[i];
    put(arm,'shoulder-cap',sand,[off,-.045,0],[.173,.150,.200]);
    put(arm,'upper-sleeve',sand,[off,-.177,0],[.160,.208,.173]);
    put(arm,'shoulder-patch',olive,[off+s*.087,-.111,-.004],[.022,.089,.098]);
    put(arm,'patch-stripe',sand,[off+s*.100,-.109,-.004],[.012,.019,.061]);
    put(wrist,'elbow-block',olive,[off,.008,.006],[.149,.072,.165]);
    put(wrist,'lower-sleeve',sand,[off,-.090,0],[.159,.152,.157]);
    put(wrist,'gauntlet-cuff',slate,[off,-.188,0],[.153,.075,.154]);
    put(wrist,'claw-bridge',slate,[off,-.249,-.018],[.157,.070,.116]);
    // Square C-grip: daylight is visible between the two toes of the hand.
    for (const t of [-1,1]) {
      put(wrist,'claw-prong',slate,[off+t*.061,-.296,-.026],[.038,.077,.107]);
      put(wrist,'claw-tip',slate,[off+t*.054,-.328,-.039],[.041,.032,.079]);
    }
    put(leg,'thigh',sand,[0,-.211,0],[.229,.432,.279]);
    put(leg,'hip-strap',olive,[0,-.120,0],[.233,.048,.285]);
    put(leg,'thigh-seam',olive,[s*.066,-.270,-.144],[.019,.160,.015]);
    put(leg,'cargo-pocket',olive,[s*.110,-.236,.023],[.057,.157,.148]);
    put(leg,'cargo-flap',sand,[s*.139,-.191,.023],[.017,.045,.143]);
    put(shin,'lower-leg',sand,[0,-.168,0],[.220,.364,.254]);
    put(shin,'knee-pad',olive,[0,-.035,-.117],[.163,.146,.065]);
    put(shin,'knee-face',sand,[0,-.035,-.153],[.115,.091,.014]);
    put(shin,'knee-strap',olive,[0,-.042,.073],[.224,.036,.135]);
    put(shin,'ankle-seam',olive,[0,-.255,-.110],[.206,.025,.050]);
    put(shin,'boot',sand,[0,-.355,-.037],[.232,.157,.324]);
    put(shin,'boot-toe',sand,[0,-.384,-.149],[.234,.099,.147]);
    put(shin,'boot-sole',olive,[0,-.435,-.060],[.238,.040,.327]);
    if (i===0) put(leg,'thigh-inset',olive,[-.007,-.226,-.147],[.113,.039,.020]);
    else for (let j=0;j<2;j++) put(shin,'shin-stitch',olive,[.043,-.164-j*.038,-.132],[.086,.017,.012]);
  }

  // One shared unit box and material. Shader consumes (ink index, filled) as
  // raw instance channels rather than RGB; at most one draw per animated pivot.
  const cube=new THREE.BoxGeometry(1,1,1), material=makeInkMaterial({ink:slate,fill:true});
  const transform=new THREE.Object3D(), packed=new THREE.Color();
  const labels=['hips','torso','head','left-arm','right-arm','left-hand','right-hand',
    'left-thigh','right-thigh','left-shin','right-shin'];
  let index=0;
  for (const [joint,bricks] of batches) {
    const mesh=new THREE.InstancedMesh(cube,material,bricks.length);
    mesh.name='stranger-bricks-'+labels[index++];
    mesh.userData.brickNames=bricks.map(b=>b.name);
    bricks.forEach(({ink,xyz,size,rotation,fill},i)=>{
      transform.position.fromArray(xyz);
      transform.rotation.set(...rotation);
      transform.scale.fromArray(size);
      transform.updateMatrix();
      mesh.setMatrixAt(i,transform.matrix);
      mesh.setColorAt(i,packed.setRGB(ink,fill,0));
    });
    mesh.instanceMatrix.needsUpdate=true;
    mesh.instanceColor.needsUpdate=true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    joint.add(mesh);
  }
}
