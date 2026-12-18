import * as THREE from '../../vendor/three/three.module.js';

const V=()=>new THREE.Vector3(), Q=()=>new THREE.Quaternion();
const HALF_TURN=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI);
const BLENDER_TO_STAGE=.22;

// Fit the new torso to the animated effect's established sightline, while
// shoulder, forearm and wrist remain one connected authored object.
export function installDharmaRig(asset,aura,neutralFigure,neutralPalm) {
  const {model,shoulder,elbow,wrist,contact}=asset;
  const marker=neutralPalm.getObjectByName('exam-dharma-palm-contact');
  if(!marker)throw new Error('Dharma preview: missing old palm trajectory anchor');
  const qShoulder=Q(),qElbow=Q(),restWristWorld=Q(),restWristScale=V();
  const sShoulder=V(),sElbow=V();
  const offset=V(),restElbow=V(),restWrist=V();
  for(const part of [shoulder,elbow,wrist]){
    if(!part.matrixAutoUpdate){
      part.matrix.decompose(part.position,part.quaternion,part.scale);
      part.matrixAutoUpdate=true;
    }
  }
  model.updateMatrixWorld(true);
  shoulder.getWorldQuaternion(qShoulder);elbow.getWorldQuaternion(qElbow);
  shoulder.getWorldScale(sShoulder);elbow.getWorldScale(sElbow);
  restElbow.copy(elbow.position);restWrist.copy(wrist.position);
  if(restElbow.lengthSq()<=1e-8||restWrist.lengthSq()<=1e-8)throw new Error('Dharma preview: arm joint nodes need distinct offsets');
  wrist.getWorldQuaternion(restWristWorld);wrist.getWorldScale(restWristScale);
  contact.getWorldPosition(offset);wrist.worldToLocal(offset);
  const normalizer=new THREE.Group();
  normalizer.name='exam-blender-dharma-rig';
  normalizer.scale.setScalar(BLENDER_TO_STAGE);
  normalizer.position.copy(neutralFigure.position);
  // A deeper heaven plane fits the authored tall diadem without reducing its size.
  normalizer.position.x-=.26;
  normalizer.position.z+=.34;
  normalizer.position.y-=.015;
  normalizer.quaternion.copy(HALF_TURN);
  normalizer.add(model);
  // These affect only the new PBR mesh. The procedural paper, sparks, and
  // standard standing Wukong still use their original materials and light.
  const blueGold=new THREE.HemisphereLight(0xffe5b8,0x604250,1.05);
  const key=new THREE.DirectionalLight(0xffedc8,2.45);key.position.set(1.5,5,6);
  const rim=new THREE.DirectionalLight(0xffab4a,1.40);rim.position.set(-5,4,-2.5);
  const fill=new THREE.DirectionalLight(0xffd49d,1.48);fill.position.set(-2.6,2.6,7.1);
  normalizer.add(blueGold,key,key.target,rim,rim.target,fill,fill.target);
  aura.add(normalizer);
  const head=asset.figure.getObjectByName('DharmaFace')??asset.figure;
  const rigOrigin=V(), rootScale=V(), handTarget=V(), worldWrist=V(), shoulderWorld=V(), elbowWorld=V();
  const desired=V(),restDirection=V(),outward=V(),axis=V(),shift=V(),neutralDirection=V(),scale=V();
  const aim=Q(),targetWristQ=Q(),rigTurn=Q(),boneTurn=Q();
  const worldMatrix=new THREE.Matrix4(),stretch=new THREE.Matrix4(),parentInv=new THREE.Matrix4();
  const bias=new THREE.Vector3(.80,-.45,-.12);
  function writeWorld(node,world){
    node.parent.updateWorldMatrix(true,false);
    parentInv.copy(node.parent.matrixWorld).invert();
    node.matrixAutoUpdate=false;
    node.matrix.multiplyMatrices(parentInv,world);
    node.matrixWorldNeedsUpdate=true;
    node.updateWorldMatrix(false,true);
  }
  function bendNode(node,restChild,restQ,restScale,start,goal) {
    desired.copy(goal).sub(start);
    const len=desired.length();
    if(len<.0001)return;
    restDirection.copy(restChild).normalize();
    const x=restDirection.x,y=restDirection.y,z=restDirection.z;
    const axial=len/(restChild.length()*rootScale.x*restScale.x)-1;
    // Stretch along the authored arm axis only. Compensating the child's
    // matrix keeps sleeves and wrist dimensions from inflating with reach.
    stretch.set(1+axial*x*x,axial*x*y,axial*x*z,0,
      axial*y*x,1+axial*y*y,axial*y*z,0,
      axial*z*x,axial*z*y,1+axial*z*z,0,0,0,0,1);
    boneTurn.copy(rigTurn).multiply(restQ);
    restDirection.applyQuaternion(boneTurn);
    aim.setFromUnitVectors(restDirection,desired.multiplyScalar(1/len));
    boneTurn.premultiply(aim);
    scale.copy(restScale).multiplyScalar(rootScale.x);
    worldMatrix.compose(start,boneTurn,scale).multiply(stretch);
    writeWorld(node,worldMatrix);
  }
  function update(opacity) {
    for(const m of asset.materials)m.opacity=m.userData.authoredOpacity*opacity*.88;
    if(opacity<=.001)return;
    marker.getWorldPosition(handTarget);
    neutralPalm.getWorldQuaternion(targetWristQ);
    targetWristQ.multiply(HALF_TURN).multiply(restWristWorld);
    normalizer.getWorldScale(rootScale);
    normalizer.getWorldQuaternion(rigTurn);
    shoulder.getWorldPosition(shoulderWorld);
    worldWrist.copy(handTarget).sub(shift.copy(offset).multiply(restWristScale).multiplyScalar(rootScale.x).applyQuaternion(targetWristQ));
    axis.copy(worldWrist).sub(shoulderWorld);
    const reach=axis.length();
    if(reach<.01)return;
    axis.divideScalar(reach);
    rigOrigin.setFromMatrixPosition(aura.matrixWorld);
    outward.copy(bias).applyMatrix4(aura.matrixWorld).sub(rigOrigin);
    outward.addScaledVector(axis,-outward.dot(axis));
    if(outward.lengthSq()<.00001)outward.copy(neutralDirection.set(0,1,0).addScaledVector(axis,-axis.y));
    outward.normalize();
    // Keep a readably articulated elbow as the hand traverses the full ten-second path.
    elbowWorld.copy(shoulderWorld).lerp(worldWrist,.49)
      .addScaledVector(outward,Math.max(reach*.30,rootScale.x*.52));
    bendNode(shoulder,restElbow,qShoulder,sShoulder,shoulderWorld,elbowWorld);
    bendNode(elbow,restWrist,qElbow,sElbow,elbowWorld,worldWrist);
    scale.copy(restWristScale).multiplyScalar(rootScale.x);
    worldMatrix.compose(worldWrist,targetWristQ,scale);
    writeWorld(wrist,worldMatrix);
  }
  function dispose(){
    normalizer.removeFromParent();
    asset.dispose();
  }
  return {root:normalizer,head,contact,update,dispose};
}
