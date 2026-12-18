import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { buildWukong } from '../src/actors/wukong.js';
import { createStandingWukong } from '../src/presentation/exam-cinematic-art.js';

function signature(root) {
  const parts = [];
  root.traverse(o => {
    if (o.isMesh) parts.push([
      o.geometry.type, o.geometry.getAttribute('position').count,
      o.position.toArray(), o.scale.toArray(), o.material.type,
    ]);
  });
  return parts;
}

test('the rescue uses the original ink face, circlet and staff without changing the campus model', () => {
  const scene = new THREE.Scene();
  const campus = buildWukong(scene, new THREE.Vector3(), 0);
  const exam = createStandingWukong(scene);
  try {
    for (const part of ['wukong-head', 'golden-circlet', 'ruyi-staff']) {
      const original = campus.group.getObjectByName(part);
      const recovered = exam.root.getObjectByName(part);
      assert.ok(original && recovered, part);
      assert.deepEqual(signature(recovered), signature(original), part);
    }
    assert.equal(exam.root.getObjectByName('wukong-cloud').visible, false);
    assert.ok(exam.root.getObjectByName('wukong-left-hip'));
    assert.ok(exam.root.getObjectByName('wukong-right-hip'));
    assert.equal(campus.group.name, 'wukong');
    assert.equal(campus.group.getObjectByName('wukong-left-hip'), undefined);
  } finally {
    exam.dispose();
  }
});
