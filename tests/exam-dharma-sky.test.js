
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three/three.module.js';
import {createExamDharmaSky} from '../src/presentation/exam-dharma-sky.js';

test('dharma cloud banks bracket the apparition in depth instead of painting a screen overlay',()=>{
  const stage=new THREE.Group();
  stage.position.set(0,-45,-206);
  stage.scale.setScalar(162);
  const sky=createExamDharmaSky(stage);
  assert.equal(sky.root.visible,false);
  sky.update(13.8,.64);
  const horizon=sky.root.getObjectByName('exam-dharma-distant-cloud-horizon');
  const crossing=sky.root.getObjectByName('exam-dharma-cloud-crossing');
  const shafts=sky.root.getObjectByName('exam-dharma-cloud-shafts');
  assert.ok(horizon.position.z>0 && crossing.position.z<0);
  assert.ok(horizon.renderOrder<shafts.renderOrder && shafts.renderOrder<crossing.renderOrder);
  assert.equal(crossing.material.uniforms.life.value,.64);
  assert.equal(horizon.material.depthWrite,false);
  assert.equal(shafts.material.blending,THREE.AdditiveBlending);
  const motes=sky.root.getObjectByName('exam-dharma-gold-motes');
  assert.equal(motes.geometry.getAttribute('phase').count,176);
  sky.update(25,0);
  assert.equal(sky.root.visible,false);
  sky.dispose();
  assert.equal(stage.children.length,0);
});

test('reduced-effects mode keeps the cloud silhouette with a lower particle and overdraw budget',()=>{
  const stage=new THREE.Group(),sky=createExamDharmaSky(stage,{quiet:true});
  try{
    assert.equal(sky.root.getObjectByName('exam-dharma-near-cloud-bank'),undefined);
    assert.equal(sky.root.getObjectByName('exam-dharma-gold-motes').geometry.getAttribute('phase').count,80);
    assert.ok(sky.root.getObjectByName('exam-dharma-cloud-crossing'));
  }finally{sky.dispose();}
});
