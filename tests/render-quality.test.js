import test from 'node:test';
import assert from 'node:assert/strict';
import { createAutoQuality, qualityRatio } from '../src/presentation/render-quality.js';

const sample = (controller, fps, seconds) => {
  for (let i=0; i<Math.ceil(fps * seconds); i++) controller.sample(1/fps);
};
test('balanced mode caps base resolution at 1080p pixel count and preserves manual choices', () => {
  assert.equal(qualityRatio('auto', 1920, 1080), 1);
  assert.equal(qualityRatio('auto', 3840, 2160), .5);
  assert.equal(qualityRatio('auto', 3840, 2160, 3), .3);
  assert.equal(qualityRatio('fast', 1920, 1080), .72);
  assert.equal(qualityRatio('high', 3840, 2160), 1.5);
});
test('very slow foreground rendering still lowers resolution', () => {
  const q = createAutoQuality();
  sample(q, 3, 3);
  assert.equal(q.tier, 1);
});
test('sustained drops lower resolution gradually; single hitches and brief recoveries do not', () => {
  const q = createAutoQuality();
  sample(q, 25, 1.5);
  q.sample(5); // hidden tab or transition gap
  sample(q, 60, 2);
  assert.equal(q.tier, 0);
  sample(q, 25, 2.8);
  assert.equal(q.tier, 1);
  sample(q, 60, 4);
  assert.equal(q.tier, 1);
  sample(q, 25, 12);
  assert.equal(q.tier, 3);
  sample(q, 60, 15);
  assert.equal(q.tier, 2);
  q.reset();
  assert.equal(q.tier, 0);
});
