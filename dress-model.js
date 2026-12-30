const sharp = require('sharp');
const { Document, NodeIO } = require('@gltf-transform/core');

class PhotoError extends Error {}

// Keep the largest connected foreground region. A transparent cutout can
// preserve white lace and other details that have little background contrast.
function silhouette(pixels, width, height) {
  const count = width * height;
  const corners = [0, width - 1, count - width, count - 1];
  const transparent = corners.filter(i => pixels[i * 4 + 3] < 64).length >= 3;
  const background = [0, 1, 2].map(c =>
    corners.map(i => pixels[i * 4 + c]).sort((a, b) => a - b)[1]);
  const labels = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    if (pixels[p + 3] < 128) continue;
    const distance = (pixels[p] - background[0]) ** 2 +
      (pixels[p + 1] - background[1]) ** 2 + (pixels[p + 2] - background[2]) ** 2;
    if (transparent || distance > 48 ** 2) labels[i] = -1;
  }

  const queue = new Int32Array(count);
  let largest = 0, best = 0;
  for (let i = 0; i < count; i++) {
    if (labels[i] !== -1) continue;
    let size = 0;
    function visit(j) {
      if (labels[j] !== -1) return;
      labels[j] = i + 1;
      queue[size++] = j;
    }
    visit(i);
    for (let k = 0; k < size; k++) {
      const j = queue[k];
      if (j % width) visit(j - 1);
      if (j % width !== width - 1) visit(j + 1);
      visit(j - width);
      visit(j + width);
    }
    if (size > largest) {
      best = i + 1;
      largest = size;
    }
  }
  const invalid = () => new PhotoError('Use a full dress on a contrasting plain background or a transparent PNG, with space around every edge.');
  if (largest < count * 0.025 || largest > count * 0.85) throw invalid();
  const rows = [];
  for (let y = 0; y < height; y++) {
    let left = width, right = -1;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (labels[i] !== best) pixels[i * 4 + 3] = 0;
      else {
        left = Math.min(left, x);
        right = x;
      }
    }
    if (right >= left) rows.push({ left, right, y });
  }
  if (rows.length < 60 || rows[0].y === 0 || rows.at(-1).y === height - 1 ||
      rows.some(r => r.left === 0 || r.right === width - 1)) throw invalid();
  return rows;
}

async function photo(input) {
  let raster;
  try {
    const image = sharp(input, { limitInputPixels: 32_000_000 });
    if (!['jpeg', 'png', 'webp', 'heif', 'gif'].includes((await image.metadata()).format)) throw Error();
    raster = await image.rotate().resize(768, 1024, { fit: 'inside', withoutEnlargement: true })
      .toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  } catch {
    throw new PhotoError('Use a readable JPEG, PNG or WebP photo up to 32 megapixels.');
  }
  const { width, height } = raster.info;
  const rows = silhouette(raster.data, width, height);
  const texture = await sharp(raster.data, { raw: { width, height, channels: 4 } })
    .png({ palette: true }).toBuffer();
  return { width, height, rows, texture };
}

// Median-filter the measured span to suppress isolated spikes in the outline.
function radius(view, t) {
  const rows = view.rows;
  const i = Math.round(t * (rows.length - 1));
  const window = rows.slice(Math.max(0, i - 3), i + 4)
    .map(r => r.right - r.left + 1).sort((a, b) => a - b);
  return window[Math.floor(window.length / 2)] / (2 * rows.length);
}

async function generateDress({ front, back, side }) {
  const face = await photo(front);
  const rear = back ? await photo(back) : face;
  const profile = side && await photo(side);
  const doc = new Document();
  const buffer = doc.createBuffer();
  const mesh = doc.createMesh('Dress');
  doc.createScene().addChild(doc.createNode().setMesh(mesh));
  const segments = 48, levels = 128;
  const rings = [];
  for (let i = 0; i <= levels; i++) {
    const t = i / levels;
    const width = (radius(face, t) + radius(rear, t)) / 2;
    const depth = profile ? radius(profile, t) : width * (0.58 + 0.22 * t);
    rings.push({ width, depth });
  }

  const materials = new Map();
  for (const sign of [1, -1]) {
    const view = sign === 1 ? face : rear;
    if (!materials.has(view)) {
      const texture = doc.createTexture().setImage(view.texture).setMimeType('image/png');
      materials.set(view, doc.createMaterial().setBaseColorTexture(texture)
        .setMetallicFactor(0).setRoughnessFactor(1).setDoubleSided(true).setAlphaMode('MASK'));
    }
    const positions = [], normals = [], uv = [], indices = [];
    for (let i = 0; i <= levels; i++) {
      const t = i / levels;
      const { width, depth } = rings[i];
      const row = view.rows[Math.round(t * (view.rows.length - 1))];
      const prev = rings[Math.max(0, i - 1)], next = rings[Math.min(levels, i + 1)];
      const slope = levels / (i === 0 || i === levels ? 1 : 2);
      for (let j = 0; j <= segments; j++) {
        const angle = Math.PI * (j / segments - 0.5);
        const x = Math.sin(angle), z = Math.cos(angle);
        positions.push(sign * width * x, 0.5 - t, sign * depth * z);
        // Cross product of the vertical and circumferential tangents.
        const nx = sign * x / width, nz = sign * z / depth;
        const ny = slope * (x*x * (next.width - prev.width) / width +
                            z*z * (next.depth - prev.depth) / depth);
        const length = Math.hypot(nx, ny, nz);
        normals.push(nx / length, ny / length, nz / length);
        uv.push((row.left + 0.5 + (x + 1) * (row.right - row.left) / 2) / view.width,
                (row.y + 0.5) / view.height);
        if (i < levels && j < segments) {
          const a = i * (segments + 1) + j, b = a + segments + 1;
          indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    const attr = (type, data) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(data);
    mesh.addPrimitive(doc.createPrimitive().setMaterial(materials.get(view))
      .setAttribute('POSITION', attr('VEC3', new Float32Array(positions)))
      .setAttribute('NORMAL', attr('VEC3', new Float32Array(normals)))
      .setAttribute('TEXCOORD_0', attr('VEC2', new Float32Array(uv)))
      .setIndices(attr('SCALAR', new Uint16Array(indices))));
  }
  return Buffer.from(await new NodeIO().writeBinary(doc));
}

module.exports = { generateDress, PhotoError };
