import * as THREE from '../../vendor/three/three.module.js';
import { INK, makeInkMaterial } from './render.js';

// A crayon-blue wind-up toy: the same solid orange cap, paper band and key
// identify the gift before and after the hand-off. One box batch per view.
export function makeGiftToy(held = false) {
  const { BLUE, ORANGE, RED, BLACK, PINK } = INK;
  const rows = [
    // ink, width, height, length, x, y, z (front is -Z)
    [BLUE,.105,.09,.29,0,0,0], [BLUE,.077,.068,.105,0,-.006,.179],
    [ORANGE,.110,.095,.026,0,0,.090], [ORANGE,.098,.061,.073,0,.005,-.169],
    [RED,.108,.068,.021,0,.005,-.208], [ORANGE,.078,.096,.064,0,-.082,.069],
    // Paper gift tag and doubled ribbon tails on the outer side.
    [ORANGE,.009,.048,.057,.055,-.002,.018], [RED,.012,.013,.034,.061,.004,.018],
    [RED,.012,.033,.010,.061,.004,.018], [BLUE,.031,.043,.029,-.060,.009,.065],
    [ORANGE,.016,.056,.018,-.077,.025,.065], [ORANGE,.016,.018,.063,-.077,.046,.065],
    // Open toy peep (not a solid block in front of the reticle).
    [BLUE,.012,.050,.024,-.030,.065,.070],[BLUE,.012,.050,.024,.030,.065,.070],
    [ORANGE,.071,.012,.024,0,.091,.070],[ORANGE,.010,.029,.018,0,.056,-.160],
  ];
  if (held) rows.push(
    [BLACK,.084,.068,.12,.065,-.099,.143], [PINK,.073,.057,.072,.039,-.066,.081],
    [PINK,.032,.031,.067,.033,-.037,.054],
    [BLUE,.084,.065,.123,-.066,-.104,-.005], [PINK,.069,.055,.087,-.043,-.067,-.067]
  );
  const mat = makeInkMaterial({ fill:true });
  if (held) {
    // Same ink pass, no second scene render. Only the held toy occupies a
    // small near-depth slice; walls can't swallow it and its parts still occlude.
    mat.vertexShader = mat.vertexShader.replace('gl_Position = projectionMatrix * mvPosition;',
      'gl_Position = projectionMatrix * mvPosition; gl_Position.z = mix(-gl_Position.w, gl_Position.z, 0.025);');
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1), mat, rows.length);
  const temp = new THREE.Object3D(), color = new THREE.Color();
  rows.forEach(([ink,w,h,l,x,y,z],i) => {
    temp.position.set(x,y,z); temp.scale.set(w,h,l); temp.updateMatrix();
    mesh.setMatrixAt(i,temp.matrix); mesh.setColorAt(i,color.setRGB(ink,1,0));
  });
  mesh.name = held ? 'campus-gift-toy-held' : 'canteen-stranger-gift-prop';
  mesh.computeBoundingSphere();
  return mesh;
}

export function createCampusToyView(scene, camera) {
  let toy, aim = 0, baseFov = camera.fov, changedFov;
  const offset = new THREE.Vector3();
  function fov(value) {
    if (Math.abs(camera.fov - value) < .001) return;
    camera.fov = value;
    camera.updateProjectionMatrix();
  }
  function hide() {
    if (!toy?.visible) return;
    toy.visible = false;
    if (changedFov !== undefined && Math.abs(camera.fov-changedFov) < .002) fov(baseFov);
    changedFov = undefined;
    aim = 0;
  }
  function update(dt, aiming) {
    if (!toy) { toy = makeGiftToy(true); toy.visible = false; scene.add(toy); }
    if (!toy.visible) { baseFov = camera.fov; toy.visible = true; }
    aim = THREE.MathUtils.damp(aim, aiming ? 1 : 0, 15, dt);
    if (aim < .001) aim = 0;
    if (aim > .999) aim = 1;
    const x = Math.min(.225, .135 * Math.max(.4, camera.aspect));
    offset.set(x*(1-aim), -.160 + .088*aim, -.41 - .09*aim);
    toy.position.copy(offset.applyQuaternion(camera.quaternion)).add(camera.position);
    toy.quaternion.copy(camera.quaternion);
    toy.rotateY(.10*(1-aim));
    const nextFov = baseFov - 15*aim;
    fov(nextFov);
    changedFov = camera.fov;
  }
  return { update, hide };
}
