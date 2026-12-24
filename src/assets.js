// Model loading and processing. All 3D models are free CC0 assets (see public/models/CREDITS.md).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const MODEL_FILES = {
  // Hero suit (processed in Blender: smooth normals + glossy clear coat)
  hero: 'models/hd/hero.glb',
  // Boss and enemies
  boss: 'models/battle-robot.glb',
  droneQuad: 'models/quadcopter-drone.glb',
  droneHover: 'models/sci-fi-hover-drone.glb',
  droneWing: 'models/military-surveillance-drone.glb',
  // Vehicles
  truck: 'models/army-cargo-truck.glb',
  car0: 'models/cyberpunk-sports-car.glb',
  car1: 'models/futuristic-concept-car.glb',
  car2: 'models/autonomous-robotaxi-pod.glb',
  car3: 'models/futuristic-flying-car.glb',
  // City buildings (realistic CC0 set)
  bld0: 'models/cyberpunk-city-building.glb',
  bld1: 'models/art-deco-skyscraper.glb',
  bld2: 'models/hotel-building.glb',
  bld3: 'models/modern-office-building.glb',
  bld4: 'models/mid-rise-office-building.glb',
  bld5: 'models/glass-office-building.glb',
  bld6: 'models/glass-skyscraper-tower.glb',
  bld7: 'models/modern-office-skyscraper.glb',
  bld8: 'models/office-tower.glb',
  bld9: 'models/galata-tower.glb',
};

export async function loadModels(onProgress) {
  const loader = new GLTFLoader();
  const keys = Object.keys(MODEL_FILES);
  const out = {};
  let done = 0;
  await Promise.all(
    keys.map(async (key) => {
      const gltf = await loader.loadAsync(MODEL_FILES[key]);
      const root = gltf.scene;
      root.updateMatrixWorld(true);
      let meshes = 0;
      root.traverse((o) => {
        if (o.isMesh) meshes++;
      });
      if (!meshes) throw new Error('No mesh in ' + MODEL_FILES[key]);
      // World-space bounds of the whole model (works for single and multi-mesh models).
      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      // Put the root at the origin so local == world space for the bounds above.
      out[key] = { root, size, center, min: box.min.clone(), max: box.max.clone(), meshes };
      done++;
      onProgress?.(done / keys.length, key);
    })
  );
  return out;
}

// ---------- Color helpers ----------

function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

function rgbToHsl(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d < 1e-4) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return [h, s, l];
}

// Per-pixel palette pass over an RGBA buffer. fn(h, s, l, r, g, b) returns [h, s, l] or null to keep the pixel.
function remapPixels(buf, fn) {
  for (let i = 0; i < buf.length; i += 4) {
    const r = buf[i] / 255, g = buf[i + 1] / 255, b = buf[i + 2] / 255;
    const [h, s, l] = rgbToHsl(r, g, b);
    const res = fn(h, s, l, r, g, b);
    if (!res) continue;
    const [nr, ng, nb] = hslToRgb(res[0], Math.max(0, Math.min(1, res[1])), Math.max(0, Math.min(1, res[2])));
    buf[i] = nr;
    buf[i + 1] = ng;
    buf[i + 2] = nb;
  }
}

// A pixel counts as "blue paint" when blue clearly beats red and the color is saturated enough.
function blueAmount(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return { diff: b - r, chroma: mx > 0.02 ? (mx - mn) / mx : 0, blue: b >= g };
}

// White + blue armor becomes gold + hot red, like the classic red-gold exo-suit.
export function heroPalette(h, s, l, r, g, b) {
  const bl = blueAmount(r, g, b);
  if (bl.diff > 0.13 && bl.chroma > 0.26 && bl.blue && l > 0.14) {
    // Blue panels and glow lines become hot red.
    return [2 + (h - 200) * 0.03, 0.86, Math.min(0.55, 0.22 + l * 0.3)];
  }
  if (l > 0.52) {
    // White armor plates become polished gold.
    const depth = Math.max(0, 1 - l);
    return [41, 0.74, Math.max(0.34, 0.56 - depth * 0.95)];
  }
  if (l > 0.24) {
    // Mid grays become dark bronze.
    return [36, 0.42, l * 0.52];
  }
  return null;
}

// Blue robot becomes a dark crimson war machine.
export function titanPalette(h, s, l, r, g, b) {
  const bl = blueAmount(r, g, b);
  if (bl.diff > 0.12 && bl.chroma > 0.25 && bl.blue && l > 0.12) return [356, 0.68, Math.min(0.5, 0.14 + l * 0.26)];
  if (l > 0.45) return [350, 0.06, l * 0.72];
  return null;
}

// Warm red-orange recolor for rogue drones.
export function roguePalette(h, s, l, r, g, b) {
  const bl = blueAmount(r, g, b);
  if (bl.diff > 0.1 && bl.chroma > 0.22 && bl.blue && l > 0.1) return [8, 0.82, Math.min(0.5, 0.18 + l * 0.3)];
  if (l > 0.3) return [12, 0.2, l * 0.5];
  return null;
}

function recolorTexture(map, fn) {
  const img = map.image;
  const w = img.width || 512, h = img.height || 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  remapPixels(data.data, fn);
  ctx.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.flipY = map.flipY;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = map.wrapS;
  tex.wrapT = map.wrapT;
  tex.anisotropy = map.anisotropy;
  tex.needsUpdate = true;
  return tex;
}

const recolorCache = new Map();

function applyRecolor(material, fn) {
  const key = fn.name || 'fn';
  const src = material.map;
  if (!src) return material;
  const m = material.clone();
  const cached = recolorCache.get(src);
  if (cached && cached[key]) {
    m.map = cached[key];
  } else {
    const tex = recolorTexture(src, fn);
    const entry = cached || {};
    entry[key] = tex;
    recolorCache.set(src, entry);
    m.map = tex;
  }
  m.color.set(0xffffff);
  m.needsUpdate = true;
  return m;
}

// One-time material polish: sharper textures at glancing angles, outdoor reflections.
function prepareMaterial(m) {
  if (m.userData.__prepared) return;
  m.userData.__prepared = true;
  for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
    if (m[k]) m[k].anisotropy = 8;
  }
  m.envMapIntensity = 1.15;
}

/**
 * Build a normalized model group: centered on X/Z, base at y=0, scaled to `height` meters.
 * The model's front is +Z unless `faceBack` is set (then the front faces -Z).
 * Supports single-mesh and multi-mesh models, and keeps shared geometry between clones.
 */
export function makeModel(asset, { height = 2, recolor = null, faceBack = false, shadow = true } = {}) {
  const s = height / asset.size.y;
  const g = new THREE.Group();
  const wrap = new THREE.Group();
  const clone = asset.root.clone(true);
  clone.position.set(-asset.center.x, -asset.min.y, -asset.center.z);

  clone.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    o.castShadow = shadow;
    o.receiveShadow = true;
    if (Array.isArray(o.material)) {
      o.material = o.material.map((m) => {
        if (recolor) return applyRecolor(m, recolor);
        prepareMaterial(m);
        return m;
      });
    } else if (recolor) {
      o.material = applyRecolor(o.material, recolor);
    } else {
      prepareMaterial(o.material);
    }
  });

  wrap.add(clone);
  wrap.scale.setScalar(s);
  if (faceBack) wrap.rotation.y = Math.PI;
  g.add(wrap);
  g.userData.width = asset.size.x * s;
  g.userData.depth = asset.size.z * s;
  g.userData.height = height;
  return g;
}

// Soft radial glow texture used by sprites and effects.
let glowTex = null;
export function getGlowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const grd = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0.28)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

export function makeGlowSprite(color, size = 2, opacity = 1) {
  const mat = new THREE.SpriteMaterial({
    map: getGlowTexture(),
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sp = new THREE.Sprite(mat);
  sp.scale.setScalar(size);
  return sp;
}
