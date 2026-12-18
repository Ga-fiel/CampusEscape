import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.js';
import { createDormScene, ROOM_DOOR, ROOM_Y } from '../src/sequences/dorm-scene.js';

const document = { createElement: () => ({ getContext: () => null }) };

test('only the left prologue door remains; the half-door is a full-height solid wall', () => {
  const { scene, world, door } = createDormScene(document);
  const nearRoom = new THREE.Vector3(0.25, ROOM_Y + 1.5, 4.2);
  const towardHall = new THREE.Vector3(0, 0, 1);
  const wall = world.raycast(nearRoom, towardHall, 1.2).box;
  assert.ok(wall.min.x < 0 && wall.max.x > 0.6);
  assert.ok(wall.max.y >= ROOM_Y + 3.19);
  assert.equal(world.raycast(new THREE.Vector3(0.25, ROOM_Y + 2.65, 4.2), towardHall, 1.2).box, wall);
  const originalDoor = scene.getObjectByName('dorm-room-door');
  assert.ok(originalDoor);
  assert.equal(world.boxes.filter(box => box.data.door).length, 1);

  const passage = () => world.raycast(new THREE.Vector3(ROOM_DOOR.x, ROOM_Y + 1.5, 4.2), towardHall, 1.6);
  assert.equal(passage().box, door.collider);
  door.opening = true;
  for (let i = 0; i < 30; i++) door.update(1 / 30);
  assert.equal(door.isOpen, true);
  assert.equal(passage(), null);
  const body = { pos: new THREE.Vector3(ROOM_DOOR.x, ROOM_Y, 4.5),
    vel: new THREE.Vector3(0, 0, 2), halfW: 0.25, height: 1.6,
    wallNormal: new THREE.Vector3(), onGround: true, stepHeight: 0.38 };
  for (let i = 0; i < 22; i++) world.moveBody(body, 1 / 30);
  assert.ok(body.pos.z > ROOM_DOOR.z + 0.8);
});

test('the approval stamp is removed from its markup and style', () => {
  for (const relative of ['../index.html', '../src/ui/game.css']) {
    assert.doesNotMatch(readFileSync(new URL(relative, import.meta.url), 'utf8'), /exam-stamp/);
  }
});
