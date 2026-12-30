const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { NodeIO } = require('@gltf-transform/core');
const { generateDress, PhotoError } = require('../dress-model');

function fixture(color, scale = 1, transparent = false) {
  return sharp(Buffer.from(`<svg width="300" height="500" xmlns="http://www.w3.org/2000/svg">
    ${transparent ? '' : '<rect width="300" height="500" fill="white"/>'}
    <path transform="translate(150,0) scale(${scale},1)" fill="${color}"
      d="M-72 20 L-30 20 Q0 86 30 20 H72 L50 175 L135 470 Q0 498 -135 470 L-50 175 Z"/>
    </svg>`)).png().toBuffer();
}

test('front controls silhouette, side controls depth, back supplies its own texture', async () => {
  const front = await fixture('crimson');
  const back = await fixture('white', 1, true);
  const side = await fixture('black', 0.35);
  const io = new NodeIO();
  const model = await io.readBinary(await generateDress({ front, back, side }));
  const primitives = model.getRoot().listMeshes()[0].listPrimitives();
  assert.equal(primitives.length, 2);
  assert.equal(model.getRoot().listTextures().length, 2);
  const positions = primitives[0].getAttribute('POSITION').getArray();
  const span = (level, axis) => Math.max(...positions.slice(level * 147, (level + 1) * 147)
    .filter((_, i) => i % 3 === axis));
  assert.ok(span(120, 0) > 2 * span(43, 0));
  assert.ok(Math.abs(span(120, 2) / span(120, 0) - 0.35) < 0.02);
  const single = await io.readBinary(await generateDress({ front }));
  assert.equal(single.getRoot().listTextures().length, 1);
});

test('rejects malformed images and blank backgrounds', async () => {
  await assert.rejects(generateDress({ front: Buffer.from('bad') }), PhotoError);
  await assert.rejects(generateDress({ front: await fixture('white') }), PhotoError);
});
