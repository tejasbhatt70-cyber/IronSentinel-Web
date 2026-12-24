// Open world: a large natural landscape (hills, forests, lakes, mountains) with the city at its
// center. City buildings and vehicles are downloaded CC0 models; the sky, terrain, water, Stark
// Tower, landing pad, park, rings and forests are generated in code.
import * as THREE from 'three';
import { makeModel, makeGlowSprite, getGlowTexture } from './assets.js';

export const CITY = {
  xRoads: [-300, -200, -100, 0, 100, 200, 300],
  zRoads: [-750, -650, -550, -450, -350, -250, -150, -50, 50, 150, 250, 350, 450, 550, 650, 750],
  xBlocks: [-250, -150, -50, 50, 150, 250],
  zBlocks: [-700, -600, -500, -400, -300, -200, -100, 0, 100, 200, 300, 400, 500, 600, 700],
  islandX: 311,
  islandZ: 761,
  waterY: -0.9,
  tower: { x: 50, z: 500, top: 287, padRadius: 16 },
  park: { x: 0, z: 0, half: 100 },
  truckLoopLength: 4200,
  // Open-world limits (soft border the suit cannot pass).
  worldHalf: 4000,
  maxAltitude: 900,
};

export const CORE_BLOCKS = [
  { x: -250, z: 300, key: 'core0' },
  { x: 250, z: -300, key: 'core1' },
  { x: -150, z: -600, key: 'core2' },
];

const RING_DEFS = [
  { pos: [0, 74, 450], axis: [1, 0, 0] },
  { pos: [-100, 86, 450], axis: [1, 0, 0] },
  { pos: [-200, 96, 450], axis: [1, 0, 0] },
  { pos: [-200, 108, 350], axis: [0, 0, 1] },
  { pos: [-200, 120, 250], axis: [0, 0, 1] },
];

// ---------- Deterministic noise ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x, y, oct = 4) {
  let sum = 0, amp = 0.5, fx = x, fy = y, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += vnoise(fx, fy) * amp;
    norm += amp;
    fx = fx * 2.03 + 17.1;
    fy = fy * 2.03 - 9.7;
    amp *= 0.5;
  }
  return sum / norm;
}

function ridge(x, y, oct = 4) {
  let sum = 0, amp = 0.55, fx = x, fy = y, norm = 0;
  for (let i = 0; i < oct; i++) {
    const n = 1 - Math.abs(vnoise(fx, fy) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    fx = fx * 2.07 + 3.3;
    fy = fy * 2.07 + 7.9;
    amp *= 0.5;
  }
  return sum / norm;
}

function smoothstep(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function lakeDip(x, z, cx, cz, r, depth) {
  const q = ((x - cx) * (x - cx) + (z - cz) * (z - cz)) / (r * r);
  return q > 5 ? 0 : depth * Math.exp(-q * 2.1);
}

// Natural terrain height (meters). The city rectangle sits in a flat basin.
export function terrainHeight(x, z) {
  const ax = Math.abs(x), az = Math.abs(z);
  if (ax < CITY.islandX && az < CITY.islandZ) return -2.5;
  const dx = Math.max(ax - CITY.islandX, 0);
  const dz = Math.max(az - CITY.islandZ, 0);
  const d = Math.hypot(dx, dz);

  // Gentle coast and rolling hills around the city.
  const plain = smoothstep(10, 170, d);
  const hills = fbm(x * 0.0011 + 11.3, z * 0.0011 - 4.7, 4) * 34 + fbm(x * 0.0042, z * 0.0042, 3) * 6;
  let h = plain * (hills * 0.85 + 1.5);

  // Lakes and bays (visible water where the terrain drops below the water level).
  h -= lakeDip(x, z, 1650, 260, 600, 56);
  h -= lakeDip(x, z, -1600, -420, 460, 46);
  h -= lakeDip(x, z, 280, 2200, 420, 40);

  // Outer coast: the land drops back into the sea far from the city.
  h -= smoothstep(3150, 4250, d) * 70;

  // Mountain ring on the horizon.
  const m = smoothstep(950, 2500, d);
  const rid = ridge(x * 0.00052 + 3.1, z * 0.00052 + 8.4, 4);
  h += m * (150 + rid * 640) * (0.3 + 0.7 * smoothstep(950, 2300, d));
  return h;
}

// ---------- Sky ----------
function makeSky() {
  const sunDir = new THREE.Vector3(0.42, 0.62, 0.66).normalize();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      sunDir: { value: sunDir },
      time: { value: 0 },
      zenith: { value: new THREE.Color(0x1b52b4) },
      mid: { value: new THREE.Color(0x3f7fd4) },
      horizon: { value: new THREE.Color(0x9cc8ee) },
      sunColor: { value: new THREE.Color(0xfff3dc) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 sunDir, zenith, mid, horizon, sunColor;
      uniform float time;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { s += vnoise(p) * a; p = p * 2.04 + vec2(13.1, 7.7); a *= 0.5; }
        return s / 0.9375;
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -1.0, 1.0);
        // Blue daylight sky: pale blue at the horizon, deep blue at the zenith.
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.16, h));
        col = mix(col, zenith, smoothstep(0.1, 0.62, h));
        // Sun disc and glow.
        float sd = max(dot(d, sunDir), 0.0);
        col += sunColor * (smoothstep(0.9993, 0.9998, sd) * 6.0 + pow(sd, 380.0) * 0.9 + pow(sd, 10.0) * 0.1);
        // Scattered clouds on a virtual layer above the camera. Blue sky stays visible between them.
        if (d.y > 0.02) {
          vec2 p = d.xz / (d.y + 0.32) * 0.85 + vec2(time * 0.004, time * 0.0016);
          float c = fbm(p);
          float detail = fbm(p * 2.7 + 4.2);
          float cover = clamp(smoothstep(0.6, 0.76, c + detail * 0.07) * 0.92, 0.0, 0.92);
          vec3 cloudCol = mix(vec3(0.76, 0.82, 0.9), vec3(1.0, 0.99, 0.97), smoothstep(0.3, 0.7, detail));
          col = mix(col, cloudCol, cover * smoothstep(0.02, 0.2, d.y));
        }
        // Below the horizon: sea haze.
        if (h < 0.0) col = mix(horizon, vec3(0.36, 0.52, 0.66), smoothstep(0.0, -0.2, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 40, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, sunDir, mat };
}

// Small equirect canvas used to build the reflection environment (blue sky above, land below).
function makeEnvCanvasTexture(sunDir) {
  const W = 512, H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0.0, '#1f58b0');
  g.addColorStop(0.32, '#69a2e2');
  g.addColorStop(0.5, '#d4e6f5');
  g.addColorStop(0.53, '#7a8478');
  g.addColorStop(0.75, '#4a5a48');
  g.addColorStop(1.0, '#39433a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Bright sun lobe
  const sx = W * 0.5 + Math.atan2(sunDir.x, -sunDir.z) / (Math.PI * 2) * W;
  const sy = H * 0.5 - Math.asin(sunDir.y) / Math.PI * H;
  const rg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 70);
  rg.addColorStop(0, 'rgba(255,250,235,1)');
  rg.addColorStop(0.15, 'rgba(255,240,210,0.9)');
  rg.addColorStop(1, 'rgba(255,240,210,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);
  // Soft cloud bands
  const rng = mulberry32(5);
  for (let i = 0; i < 60; i++) {
    const x = rng() * W, y = H * (0.18 + rng() * 0.26), r = 20 + rng() * 40;
    const cg = ctx.createRadialGradient(x, y, 0, x, y, r);
    cg.addColorStop(0, 'rgba(255,255,255,0.35)');
    cg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = cg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------- Ground tile texture (100 m per tile) ----------
function makeGroundTexture() {
  const S = 1024;
  const m = S / 100;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const rng = mulberry32(1337);

  // Asphalt
  ctx.fillStyle = '#26292f';
  ctx.fillRect(0, 0, S, S);

  // Sidewalk / lot slab (78 m square in the middle of the tile)
  const r = 11 * m;
  ctx.fillStyle = '#7d8087';
  ctx.fillRect(r, r, S - 2 * r, S - 2 * r);
  ctx.fillStyle = '#72757b';
  ctx.fillRect(r + 9, r + 9, S - 2 * r - 18, S - 2 * r - 18);

  // Sidewalk expansion joints
  ctx.strokeStyle = 'rgba(0,0,0,0.2)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 10; i++) {
    const p = r + 9 + ((S - 2 * r - 18) * i) / 10;
    ctx.beginPath();
    ctx.moveTo(p, r + 9);
    ctx.lineTo(p, S - r - 9);
    ctx.moveTo(r + 9, p);
    ctx.lineTo(S - r - 9, p);
    ctx.stroke();
  }
  // Curb
  ctx.strokeStyle = '#b3b6bc';
  ctx.lineWidth = 4;
  ctx.strokeRect(r, r, S - 2 * r, S - 2 * r);
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 2;
  ctx.strokeRect(r - 2, r - 2, S - 2 * r + 4, S - 2 * r + 4);

  // Traffic grime on the asphalt
  for (let i = 0; i < 1400; i++) {
    const x = rng() * S, y = rng() * S;
    const onRoad = x < r || x > S - r || y < r || y > S - r;
    if (!onRoad) continue;
    ctx.fillStyle = `rgba(${rng() > 0.5 ? '255,255,255' : '0,0,0'},${0.02 + rng() * 0.05})`;
    ctx.fillRect(x, y, 2 + rng() * 8, 2 + rng() * 8);
  }
  // Drain covers near the curbs
  ctx.fillStyle = '#15171b';
  for (const [x, y] of [[r + 16, r - 14], [S - r - 16, r - 14], [r + 16, S - r + 14], [S - r - 16, S - r + 14]]) {
    ctx.fillRect(x - 10, y - 4, 20, 8);
  }

  // Lane dashes along each road center line (tile edges).
  ctx.strokeStyle = 'rgba(245,232,180,0.92)';
  ctx.lineWidth = 0.32 * m;
  ctx.setLineDash([3.2 * m, 3.4 * m]);
  ctx.lineCap = 'butt';
  for (const v of [0, S]) {
    ctx.beginPath();
    ctx.moveTo(v, r + 2 * m);
    ctx.lineTo(v, S - r - 2 * m);
    ctx.moveTo(r + 2 * m, v);
    ctx.lineTo(S - r - 2 * m, v);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Crosswalks at the four corners of the block.
  ctx.fillStyle = 'rgba(235,235,235,0.75)';
  for (let i = 0; i < 6; i++) {
    const off = r - 9 * m + i * 1.5 * m;
    const len = 2.4 * m;
    ctx.fillRect(off, r - 3.2 * m, len * 0.42, 3.2 * m);
    ctx.fillRect(off, S - r, len * 0.42, 3.2 * m);
    ctx.fillRect(r - 3.2 * m, off, 3.2 * m, len * 0.42);
    ctx.fillRect(S - r, off, 3.2 * m, len * 0.42);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set((CITY.islandX * 2) / 100, (CITY.islandZ * 2) / 100);
  // Tile boundaries (road centers) must land on x = ±100k and z = 350, 450, 550 … (roads between blocks).
  tex.offset.set(0.89, 0.89);
  tex.anisotropy = 8;
  return tex;
}

// ---------- Water ----------
function makeWater() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      deep: { value: new THREE.Color(0x0c3558) },
      shallow: { value: new THREE.Color(0x2f7fa6) },
      haze: { value: new THREE.Color(0xbcd6ea) },
      sunCol: { value: new THREE.Color(0xfff2d8) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vW;
      uniform float time;
      uniform vec3 deep, shallow, haze, sunCol;
      void main() {
        float w1 = sin(vW.x * 0.045 + time * 0.9) * 0.5 + sin(vW.z * 0.07 - time * 0.7) * 0.5;
        float w2 = sin((vW.x + vW.z) * 0.11 + time * 1.6) * 0.5 + 0.5;
        float w3 = sin(vW.x * 0.31 - vW.z * 0.23 + time * 2.1) * 0.5 + 0.5;
        float w4 = sin(vW.x * 0.9 + vW.z * 0.7 + time * 3.4) * 0.5 + 0.5;
        vec3 col = mix(deep, shallow, clamp(w1 * 0.3 + 0.42 + w2 * 0.15, 0.0, 1.0));
        float glint = pow(w3, 22.0) * 0.6 + pow(w3 * w4, 8.0) * 0.35;
        col += sunCol * glint * 0.5;
        float d = length(vW.xz - cameraPosition.xz);
        col = mix(col, haze, smoothstep(1200.0, 5200.0, d));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = CITY.waterY;
  mesh.renderOrder = -1;
  return { mesh, mat };
}

// ---------- Stark Tower ----------
function makeTowerTexture(cols, rows, lit = 0.55, accent = false) {
  const W = 512, H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const rng = mulberry32(cols * 131 + rows * 17);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3a4a63');
  g.addColorStop(1, '#5b6c84');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const mw = 12, mh = 16;
  const cw = W / cols, ch = H / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cw + mw * 0.5, y = r * ch + mh * 0.5;
      const w = cw - mw, h = ch - mh;
      const t = rng();
      let fill;
      // Daylight glass: mostly reflective blue, a few warmly lit rooms.
      if (t < lit * 0.34) {
        const a = 0.5 + rng() * 0.4;
        fill = rng() > 0.3 ? `rgba(255,226,170,${a})` : `rgba(214,238,255,${a})`;
      } else {
        const b = 44 + Math.floor(rng() * 46);
        fill = `rgba(${Math.floor(b * 0.55)},${Math.floor(b * 0.8)},${b + 26},0.95)`;
      }
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
      // Sky reflection gradient on the pane
      const rg = ctx.createLinearGradient(x, y, x, y + h);
      rg.addColorStop(0, 'rgba(190,220,250,0.34)');
      rg.addColorStop(0.5, 'rgba(190,220,250,0.05)');
      rg.addColorStop(1, 'rgba(10,20,35,0.25)');
      ctx.fillStyle = rg;
      ctx.fillRect(x, y, w, h);
    }
  }
  // Gold mullions
  ctx.strokeStyle = accent ? '#d9a13a' : '#8a6a2c';
  ctx.lineWidth = 3;
  for (let col = 0; col <= cols; col += 2) {
    ctx.beginPath();
    ctx.moveTo((col * W) / cols, 0);
    ctx.lineTo((col * W) / cols, H);
    ctx.stroke();
  }
  // Floor bands
  ctx.fillStyle = 'rgba(30,38,52,0.9)';
  for (let r = 0; r < rows; r++) ctx.fillRect(0, (r * H) / rows, W, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function makeTextTexture(text, w = 1024, h = 256) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.font = `900 ${Math.floor(h * 0.72)}px "Arial Black", "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#fff3c4');
  g.addColorStop(0.5, '#ffc23d');
  g.addColorStop(1, '#c2780f');
  ctx.fillStyle = g;
  ctx.fillText(text, w / 2, h / 2 + 6);
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(40,20,0,0.35)';
  ctx.strokeText(text, w / 2, h / 2 + 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makePadTexture() {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#2a2f3a';
  ctx.fillRect(0, 0, S, S);
  // deck plate seams
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo((i * S) / 8, 0);
    ctx.lineTo((i * S) / 8, S);
    ctx.moveTo(0, (i * S) / 8);
    ctx.lineTo(S, (i * S) / 8);
    ctx.stroke();
  }
  const cx = S / 2;
  ctx.strokeStyle = '#ffc23d';
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.arc(cx, cx, 214, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 10;
  for (let i = 0; i < 24; i += 2) {
    const a0 = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cx, 186, a0, a0 + (Math.PI * 2) / 24);
    ctx.stroke();
  }
  ctx.strokeStyle = '#7fe3ff';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cx, 122, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffc23d';
  ctx.beginPath();
  ctx.moveTo(cx, 150);
  ctx.lineTo(cx + 72, 290);
  ctx.lineTo(cx - 72, 290);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#141922';
  ctx.fillRect(cx - 34, 200, 16, 70);
  ctx.fillRect(cx + 18, 200, 16, 70);
  ctx.fillRect(cx - 34, 228, 68, 14);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildTower(scene, colliders) {
  const { x, z, top, padRadius } = CITY.tower;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  scene.add(g);

  const goldMat = new THREE.MeshStandardMaterial({ color: 0xe0a83a, metalness: 0.95, roughness: 0.28, envMapIntensity: 1.2 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x3a4150, metalness: 0.5, roughness: 0.6 });
  const sideMat = (cols, rows, accent) => {
    const tex = makeTowerTexture(cols, rows, 0.55, accent);
    return new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: 0xffffff,
      emissiveIntensity: 0.16,
      metalness: 0.5,
      roughness: 0.28,
      envMapIntensity: 1.1,
    });
  };

  const tiers = [
    { half: 37, y0: 0, h: 84, cols: 12, rows: 9 },
    { half: 29, y0: 84, h: 152, cols: 10, rows: 17 },
    { half: 23, y0: 236, h: 51, cols: 8, rows: 6 },
  ];
  const add = (m) => {
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  for (const t of tiers) {
    const side = sideMat(t.cols, t.rows, true);
    const box = add(new THREE.Mesh(new THREE.BoxGeometry(t.half * 2, t.h, t.half * 2), [side, side, roofMat, roofMat, side, side]));
    box.position.y = t.y0 + t.h / 2;
    const ledge = add(new THREE.Mesh(new THREE.BoxGeometry(t.half * 2 + 2.4, 1.6, t.half * 2 + 2.4), goldMat));
    ledge.position.y = t.y0 + t.h - 0.4;
    const plinth = add(new THREE.Mesh(new THREE.BoxGeometry(t.half * 2 + 3, 2.2, t.half * 2 + 3), goldMat));
    plinth.position.y = t.y0 + 1.1;
    colliders.push({
      minX: x - t.half - 1.2, maxX: x + t.half + 1.2,
      minZ: z - t.half - 1.2, maxZ: z + t.half + 1.2,
      topY: t.y0 + t.h, cx: x, cz: z, hx: t.half + 1.2, hz: t.half + 1.2, tag: 'tower',
    });
  }

  // Corner buttress fins on the mid tier for a deco silhouette.
  const finMat = sideMat(2, 17, true);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const fin = add(new THREE.Mesh(new THREE.BoxGeometry(4, 152, 4), finMat));
      fin.position.set(sx * 29, 84 + 76, sz * 29);
      const cap = add(new THREE.Mesh(new THREE.BoxGeometry(5, 2, 5), goldMat));
      cap.position.set(sx * 29, 84 + 152, sz * 29);
    }
  }

  // Landing pad on the roof.
  const padTop = top;
  const pad = add(
    new THREE.Mesh(
      new THREE.CylinderGeometry(padRadius + 1.4, padRadius + 2, 1, 48),
      new THREE.MeshStandardMaterial({ map: makePadTexture(), metalness: 0.4, roughness: 0.55 })
    )
  );
  pad.position.y = padTop - 0.5;
  const padGlow = new THREE.Mesh(
    new THREE.TorusGeometry(padRadius - 0.2, 0.22, 8, 64),
    new THREE.MeshBasicMaterial({ color: 0xffc23d, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.9 })
  );
  padGlow.rotation.x = Math.PI / 2;
  padGlow.position.y = padTop + 0.08;
  g.add(padGlow);
  const padCenterGlow = makeGlowSprite(0xffc23d, 10, 0.35);
  padCenterGlow.position.y = padTop + 0.6;
  g.add(padCenterGlow);

  // Antenna mast with beacon.
  const mast = add(new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.9, 26, 8), goldMat));
  mast.position.set(19, padTop + 13, -19);
  const beacon = makeGlowSprite(0xff4030, 5, 0.9);
  beacon.position.set(19, padTop + 27, -19);
  g.add(beacon);

  // STARK signs on the mid tier (south and north faces).
  const signMat = new THREE.MeshBasicMaterial({ map: makeTextTexture('STARK'), transparent: true, depthWrite: false });
  for (const dir of [-1, 1]) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(34, 8.5), signMat);
    sign.position.set(0, 214, dir * (29.3 + 0.4));
    if (dir < 0) sign.rotation.y = Math.PI;
    g.add(sign);
  }

  return { group: g, padCenter: new THREE.Vector3(x, padTop, z), padGlow, beacon, padRadius, colliderTag: 'tower' };
}

// ---------- Park ----------
function buildPark(scene) {
  const g = new THREE.Group();
  scene.add(g);
  const rng = mulberry32(77);
  const half = CITY.park.half;

  const lawn = new THREE.Mesh(
    new THREE.PlaneGeometry(half * 2, half * 2),
    new THREE.MeshStandardMaterial({ color: 0x3d6b3c, roughness: 1 })
  );
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.y = 0.28;
  lawn.receiveShadow = true;
  g.add(lawn);

  const pathMat = new THREE.MeshStandardMaterial({ color: 0xa59b88, roughness: 1 });
  const pathA = new THREE.Mesh(new THREE.PlaneGeometry(half * 2, 12), pathMat);
  pathA.rotation.x = -Math.PI / 2;
  pathA.position.y = 0.32;
  pathA.receiveShadow = true;
  g.add(pathA);
  const pathB = pathA.clone();
  pathB.rotation.z = Math.PI / 2;
  g.add(pathB);
  const ring = new THREE.Mesh(new THREE.RingGeometry(34, 40, 48), pathMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.34;
  ring.receiveShadow = true;
  g.add(ring);
  const arenaGlow = new THREE.Mesh(
    new THREE.RingGeometry(39.4, 40.4, 64),
    new THREE.MeshBasicMaterial({ color: 0xffc23d, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
  );
  arenaGlow.rotation.x = -Math.PI / 2;
  arenaGlow.position.y = 0.38;
  g.add(arenaGlow);

  // Pond
  const pond = new THREE.Mesh(
    new THREE.CircleGeometry(17, 32),
    new THREE.MeshStandardMaterial({ color: 0x2b6f8f, roughness: 0.12, metalness: 0.7 })
  );
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(0, 0.36, -62);
  g.add(pond);

  // Park trees (instanced)
  const TREES = 84;
  const trunkGeo = new THREE.CylinderGeometry(0.4, 0.65, 4.6, 6);
  trunkGeo.translate(0, 2.3, 0);
  const leafGeo = new THREE.IcosahedronGeometry(3.2, 1);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3423, roughness: 0.95 });
  const leafMatA = new THREE.MeshStandardMaterial({ color: 0x35703a, roughness: 0.9, flatShading: true });
  const leafMatB = new THREE.MeshStandardMaterial({ color: 0x448247, roughness: 0.9, flatShading: true });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, TREES);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMatA, TREES);
  const leaves2 = new THREE.InstancedMesh(leafGeo, leafMatB, TREES);
  for (const m of [trunks, leaves, leaves2]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  let n = 0;
  let guard = 0;
  const pylons = [[68, 68], [-68, 68], [68, -68], [-68, -68]];
  while (n < TREES && guard++ < 4000) {
    const x = (rng() * 2 - 1) * (half - 8);
    const z = (rng() * 2 - 1) * (half - 8);
    if (Math.abs(x) < 10 || Math.abs(z) < 10) continue;
    if (Math.hypot(x, z) < 46) continue;
    if (Math.hypot(x, z + 62) < 23) continue;
    if (pylons.some(([px, pz]) => Math.hypot(x - px, z - pz) < 12)) continue;
    const s = 0.8 + rng() * 0.6;
    e.set(0, rng() * Math.PI * 2, 0);
    q.setFromEuler(e);
    mtx.compose(new THREE.Vector3(x, 0.28, z), q, new THREE.Vector3(s, s, s));
    trunks.setMatrixAt(n, mtx);
    mtx.compose(new THREE.Vector3(x, 0.28 + 5.2 * s, z), q, new THREE.Vector3(s, s * 1.1, s));
    (n % 2 ? leaves2 : leaves).setMatrixAt(n, mtx);
    const zero = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
    (n % 2 ? leaves : leaves2).setMatrixAt(n, zero);
    n++;
  }
  trunks.count = n;
  leaves.count = n;
  leaves2.count = n;
  trunks.instanceMatrix.needsUpdate = true;
  leaves.instanceMatrix.needsUpdate = true;
  leaves2.instanceMatrix.needsUpdate = true;
  g.add(trunks, leaves, leaves2);

  return { group: g, pylons, arenaGlow };
}

// ---------- World ----------
export class World {
  constructor(scene, assets) {
    this.scene = scene;
    this.assets = assets;
    this.colliders = [];
    this.coreSites = [];
    this.traffic = [];
    this.rng = mulberry32(20261223);

    // Sky, sun, fog, reflections
    const sky = makeSky();
    scene.add(sky.mesh);
    this.sky = sky;
    this.sunDir = sky.sunDir;
    this.envMapTex = makeEnvCanvasTexture(sky.sunDir);
    scene.fog = new THREE.FogExp2(0xbcd3e8, 0.00023);

    const sun = new THREE.DirectionalLight(0xfff2dc, 3.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 1400;
    sun.shadow.camera.left = -240;
    sun.shadow.camera.right = 240;
    sun.shadow.camera.top = 240;
    sun.shadow.camera.bottom = -240;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.5;
    sun.position.copy(sky.sunDir).multiplyScalar(500);
    scene.add(sun);
    scene.add(sun.target);
    this.sun = sun;
    const hemi = new THREE.HemisphereLight(0xa8c8ff, 0x5c6a52, 0.85);
    scene.add(hemi);
    // Soft cool fill light so shadows are not pitch black.
    const fill = new THREE.DirectionalLight(0xb8d4ff, 0.55);
    fill.position.set(-0.5, 0.3, -0.7).normalize().multiplyScalar(300);
    scene.add(fill);
    // Warm rim light from behind the camera for a bit of depth.
    const rim = new THREE.DirectionalLight(0xffd9a8, 0.35);
    rim.position.set(0.2, 0.25, 1.0).normalize().multiplyScalar(300);
    scene.add(rim);

    // Water
    const water = makeWater();
    scene.add(water.mesh);
    this.water = water;
    this.clock = 0;

    // Natural terrain + forests
    this.buildTerrain();
    this.buildForest();

    // City ground (flat, with road texture)
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(CITY.islandX * 2, CITY.islandZ * 2),
      new THREE.MeshStandardMaterial({ map: makeGroundTexture(), roughness: 0.9, metalness: 0.05 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0.02;
    ground.receiveShadow = true;
    scene.add(ground);

    // Dark skirt around the city edge hides the seam with the terrain.
    const skirtMat = new THREE.MeshStandardMaterial({ color: 0x4b4f55, roughness: 0.95 });
    const skirtN = new THREE.Mesh(new THREE.BoxGeometry(CITY.islandX * 2 + 2, 3.4, 1.2), skirtMat);
    skirtN.position.set(0, -1.55, -CITY.islandZ);
    const skirtS = skirtN.clone();
    skirtS.position.z = CITY.islandZ;
    const skirtE = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3.4, CITY.islandZ * 2 + 2), skirtMat);
    skirtE.position.set(CITY.islandX, -1.55, 0);
    const skirtW = skirtE.clone();
    skirtW.position.x = -CITY.islandX;
    scene.add(skirtN, skirtS, skirtE, skirtW);

    // Stark Tower
    this.tower = buildTower(scene, this.colliders);
    this.towerTop = this.tower.padCenter;

    // Park
    this.park = buildPark(scene);
    this.arenaGlow = this.park.arenaGlow;

    // Rings
    this.buildRings();

    // City blocks
    this.buildCity();

    // Traffic
    this.buildTraffic();
  }

  // ---------- Terrain ----------
  buildTerrain() {
    const SIZE = 9200, SEG = 230;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, terrainHeight(pos.getX(i), pos.getZ(i)));
    }
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const cGrassA = new THREE.Color(0x4f7a3e), cGrassB = new THREE.Color(0x748f4f), cForest = new THREE.Color(0x3a5a31);
    const cSand = new THREE.Color(0xcfc19a), cRock = new THREE.Color(0x86796a), cRockDark = new THREE.Color(0x5f574f), cSnow = new THREE.Color(0xf3f6f9);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), h = pos.getY(i), ny = nrm.getY(i);
      const n = fbm(x * 0.003 + 5.3, z * 0.003 - 9.1, 3);
      c.copy(cGrassA).lerp(cGrassB, n);
      c.lerp(cForest, smoothstep(0.5, 0.72, fbm(x * 0.0017 + 2.2, z * 0.0017 + 1.4, 3)));
      if (h < 3) c.lerp(cSand, smoothstep(3, 0.5, h));
      const rock = smoothstep(0.86, 0.6, ny);
      if (rock > 0) c.lerp(n > 0.5 ? cRock : cRockDark, rock);
      if (h > 130) c.lerp(cRock, smoothstep(130, 250, h) * 0.85);
      if (h > 320) c.lerp(cSnow, smoothstep(320, 440, h + (n - 0.5) * 70));
      if (h < -1) c.multiplyScalar(0.5);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    // Subtle repeating detail texture so the ground is not flat color up close.
    const dc = document.createElement('canvas');
    dc.width = dc.height = 256;
    const dctx = dc.getContext('2d');
    const img = dctx.createImageData(256, 256);
    const rng = mulberry32(909);
    for (let i = 0; i < 256 * 256; i++) {
      const v = 196 + Math.floor(rng() * 59);
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    dctx.putImageData(img, 0, 0);
    const detail = new THREE.CanvasTexture(dc);
    detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
    detail.repeat.set(SIZE / 22, SIZE / 22);
    detail.colorSpace = THREE.SRGBColorSpace;
    detail.anisotropy = 8;

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.97, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = -0.02;
    mesh.receiveShadow = false;
    this.scene.add(mesh);
    this.terrain = mesh;
  }

  // ---------- Forests ----------
  buildForest() {
    const rng = mulberry32(4242);
    const conifers = [];
    const broad = [];
    let guard = 0;
    while (conifers.length + broad.length < 2400 && guard++ < 60000) {
      const x = (rng() * 2 - 1) * 4200, z = (rng() * 2 - 1) * 4200;
      if (Math.abs(x) < CITY.islandX + 55 && Math.abs(z) < CITY.islandZ + 55) continue;
      const h = terrainHeight(x, z);
      if (h < 2.2 || h > 240) continue;
      // forest patches
      const dens = fbm(x * 0.0009 + 31.2, z * 0.0009 - 17.6, 3);
      if (dens < 0.45) continue;
      const slope = Math.abs(terrainHeight(x + 26, z) - h) + Math.abs(terrainHeight(x, z + 26) - h);
      if (slope > 26) continue;
      const item = { x, y: h, z, s: 0.62 + rng() * 0.62, r: rng() * Math.PI * 2 };
      if (rng() < 0.6 || h > 110) conifers.push(item);
      else broad.push(item);
    }

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4d3a2a, roughness: 0.95 });
    const coniferMat = new THREE.MeshStandardMaterial({ color: 0x2c5230, roughness: 0.92, flatShading: true });
    const broadMat = new THREE.MeshStandardMaterial({ color: 0x4c7a3a, roughness: 0.92, flatShading: true });

    const makeInstanced = (geo, mat, items, yOffset = 0, extraScale = 1) => {
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        e.set(0, it.r, 0);
        q.setFromEuler(e);
        m.compose(new THREE.Vector3(it.x, it.y + yOffset * it.s, it.z), q, new THREE.Vector3(it.s * extraScale, it.s * extraScale, it.s * extraScale));
        mesh.setMatrixAt(i, m);
      }
      mesh.count = items.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return mesh;
    };

    // Conifer parts
    const trunkGeo = new THREE.CylinderGeometry(0.38, 0.62, 4.2, 5);
    trunkGeo.translate(0, 2.1, 0);
    const coneLow = new THREE.ConeGeometry(2.9, 9, 7);
    coneLow.translate(0, 8.3, 0);
    const coneHigh = new THREE.ConeGeometry(2.0, 6.8, 7);
    coneHigh.translate(0, 12.6, 0);
    this.scene.add(
      makeInstanced(trunkGeo, trunkMat, conifers),
      makeInstanced(coneLow, coniferMat, conifers),
      makeInstanced(coneHigh, coniferMat, conifers)
    );
    // Broadleaf parts
    const bTrunk = new THREE.CylinderGeometry(0.42, 0.7, 5, 5);
    bTrunk.translate(0, 2.5, 0);
    const crown = new THREE.IcosahedronGeometry(3.6, 1);
    crown.scale(1, 0.85, 1);
    crown.translate(0, 7.6, 0);
    const crown2 = new THREE.IcosahedronGeometry(2.5, 1);
    crown2.translate(1.2, 6.2, 0.6);
    this.scene.add(
      makeInstanced(bTrunk, trunkMat, broad),
      makeInstanced(crown, broadMat, broad),
      makeInstanced(crown2, broadMat, broad)
    );
    this.forestCount = conifers.length + broad.length;
  }

  // ---------- Rings ----------
  buildRings() {
    this.rings = [];
    for (const def of RING_DEFS) {
      const group = new THREE.Group();
      group.position.set(...def.pos);
      const axis = new THREE.Vector3(...def.axis);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffc23d,
        emissive: 0xffa020,
        emissiveIntensity: 1.4,
        metalness: 0.6,
        roughness: 0.3,
        transparent: true,
        opacity: 0.95,
      });
      const torus = new THREE.Mesh(new THREE.TorusGeometry(13, 0.75, 10, 56), mat);
      torus.rotation.y = Math.atan2(axis.x, axis.z);
      group.add(torus);
      const inner = new THREE.Mesh(
        new THREE.TorusGeometry(11.4, 0.16, 6, 48),
        new THREE.MeshBasicMaterial({ color: 0xffe6a8, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending })
      );
      torus.add(inner);
      const glow = makeGlowSprite(0xffb040, 24, 0.22);
      group.add(glow);
      group.visible = false;
      this.scene.add(group);
      this.rings.push({ group, torus, mat, pos: group.position.clone(), axis, radius: 13, passed: false, glow });
    }
  }

  showRings(on) {
    for (const r of this.rings) r.group.visible = on;
  }

  resetRings() {
    for (const r of this.rings) {
      r.passed = false;
      r.mat.color.set(0xffc23d);
      r.mat.emissive.set(0xffa020);
      r.mat.opacity = 0.95;
      r.glow.material.color.set(0xffb040);
    }
  }

  coreKeyFor(bx, bz) {
    const c = CORE_BLOCKS.find((b) => b.x === bx && b.z === bz);
    return c ? c.key : null;
  }

  // ---------- City ----------
  buildCity() {
    const rng = this.rng;
    const TALL = ['bld1', 'bld7', 'bld6', 'bld8', 'bld0'];
    const MID = ['bld3', 'bld5', 'bld4', 'bld2', 'bld0', 'bld9'];
    const LOW = ['bld4', 'bld5', 'bld2', 'bld3'];

    for (const bx of CITY.xBlocks) {
      for (const bz of CITY.zBlocks) {
        if (Math.abs(bx) === 50 && Math.abs(bz) === 50) continue; // park
        if (bx === CITY.tower.x && bz === CITY.tower.z) continue; // Stark Tower

        const note = this.coreKeyFor(bx, bz);
        const dist = Math.hypot(bx, bz);
        let zone = 42 + 150 * Math.max(0, 1 - dist / 820);
        // Keep the flight ring corridors open.
        const nearRingX = (bz === 400 || bz === 500) && bx >= -250 && bx <= 50;
        const nearRingZ = (bx === -250 || bx === -150) && bz >= 200 && bz <= 400;
        if (nearRingX || nearRingZ) zone = Math.min(zone, nearRingZ ? 84 : 56);

        // Main building in lot A (south-west)
        let type;
        if (note) type = 'bld1';
        else if (zone > 105) type = TALL[Math.floor(rng() * TALL.length)];
        else if (zone > 68) type = MID[Math.floor(rng() * MID.length)];
        else type = LOW[Math.floor(rng() * LOW.length)];
        const h = note ? Math.min(150, Math.max(100, zone + 30)) : zone * (0.72 + rng() * 0.5);
        const main = this.placeBuilding(type, bx - 17, bz - 17, h, 17, rng, note || 'main');

        // Second, lower building in lot B (north-east)
        if (rng() < 0.8) {
          const t2 = LOW[Math.floor(rng() * LOW.length)];
          const h2 = Math.max(18, h * (0.3 + rng() * 0.4));
          this.placeBuilding(t2, bx + 17, bz + 17, h2, 17, rng, 'solo');
        }

        if (note && main && main.collider) {
          const c = main.collider;
          this.coreSites.push({ key: note, x: c.cx, y: c.topY, z: c.cz, hx: c.hx, hz: c.hz, type: main.type });
        }
      }
    }
  }

  placeBuilding(type, lx, lz, height, lotHalf, rng = this.rng, tag = 'building') {
    const asset = this.assets[type];
    if (!asset) return null;
    const aspect = Math.max(asset.size.x, asset.size.z) / asset.size.y;
    let h = Math.min(height, (lotHalf * 2) / aspect);
    h = Math.max(10, h);
    const s = h / asset.size.y;
    let w = asset.size.x * s, d = asset.size.z * s;
    const rotQ = rng ? Math.floor(rng() * 4) : 0;
    if (rotQ % 2 === 1) [w, d] = [d, w];

    const model = makeModel(asset, { height: h });
    model.position.set(lx, 0, lz);
    model.rotation.y = (rotQ * Math.PI) / 2;
    this.scene.add(model);

    const col = {
      minX: lx - w / 2, maxX: lx + w / 2,
      minZ: lz - d / 2, maxZ: lz + d / 2,
      topY: h, cx: lx, cz: lz, hx: w / 2, hz: d / 2, tag,
    };
    this.colliders.push(col);
    return { collider: col, type, height: h };
  }

  buildTraffic() {
    const rng = mulberry32(991);
    const carTypes = ['car1', 'car2', 'car3', 'car0'];
    const addCar = (type, height, axis, road, dir, speed, s0, isTruck = false) => {
      const asset = this.assets[type];
      if (!asset) return;
      const g = makeModel(asset, { height });
      this.scene.add(g);
      this.traffic.push({ group: g, axis, road, dir, speed, s: s0, isTruck });
    };
    for (const road of CITY.xRoads) {
      for (let k = 0; k < 2; k++) {
        const dir = k === 0 ? 1 : -1;
        addCar(carTypes[Math.floor(rng() * carTypes.length)], 1.45 + rng() * 0.25, 'z', road, dir, 15 + rng() * 8, -740 + rng() * 1480);
      }
    }
    for (const road of CITY.zRoads) {
      const dir = rng() > 0.5 ? 1 : -1;
      addCar(carTypes[Math.floor(rng() * carTypes.length)], 1.45 + rng() * 0.25, 'x', road, dir, 15 + rng() * 8, -290 + rng() * 580);
    }
    for (const [axis, road] of [['z', -300], ['z', 300], ['x', -750], ['x', 750]]) {
      addCar('truck', 3.3, axis, road, rng() > 0.5 ? 1 : -1, 11, (axis === 'z' ? -700 : -270) + rng() * 500, true);
    }
  }

  // Height of the walkable surface at (x, z): city ground, terrain, or hover height over water.
  groundHeight(x, z) {
    if (Math.abs(x) <= CITY.islandX && Math.abs(z) <= CITY.islandZ) return 0;
    const h = terrainHeight(x, z);
    return h < CITY.waterY + 0.05 ? 0.4 : h;
  }

  // Raw natural terrain height at (x, z) (ignores city ground and water hover).
  terrainAt(x, z) {
    return terrainHeight(x, z);
  }

  // True when (x, z) is open water (lakes, bays, sea around the land).
  isWater(x, z) {
    if (Math.abs(x) <= CITY.islandX && Math.abs(z) <= CITY.islandZ) return false;
    return terrainHeight(x, z) < CITY.waterY + 0.05;
  }

  // Returns the building collider the player is standing on, or null for ground/terrain.
  supportAt(x, z, y) {
    let best = null;
    for (const c of this.colliders) {
      if (x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ) {
        if (Math.abs(y - c.topY) < 0.35) {
          if (!best || c.topY > best.topY) best = c;
        }
      }
    }
    return best;
  }

  update(dt, time, focus) {
    this.clock += dt;
    this.water.mat.uniforms.time.value = time;
    this.sky.mat.uniforms.time.value = time;

    // Keep the sun shadow box centered on the action.
    if (focus) {
      const fx = Math.round(focus.x), fz = Math.round(focus.z), fy = Math.round(focus.y);
      this.sun.position.set(fx + this.sunDir.x * 520, fy + this.sunDir.y * 520, fz + this.sunDir.z * 520);
      this.sun.target.position.set(fx, Math.min(fy, 60), fz);
      this.sun.target.updateMatrixWorld();
    }

    for (const r of this.rings) {
      if (!r.group.visible) continue;
      r.torus.rotation.z += dt * (r.passed ? 0.4 : 1.1);
      const pulse = 1 + Math.sin(time * 3 + r.pos.y) * 0.03;
      r.torus.scale.setScalar(pulse);
      r.glow.material.opacity = (r.passed ? 0.06 : 0.18) + Math.sin(time * 4 + r.pos.y) * 0.04;
    }
    const pg = this.tower.padGlow.material;
    pg.opacity = 0.65 + 0.3 * Math.sin(time * 3.2);
    this.tower.padGlow.scale.setScalar(1 + 0.01 * Math.sin(time * 3.2));
    this.tower.beacon.material.opacity = 0.45 + 0.5 * Math.abs(Math.sin(time * 2.4));
    this.arenaGlow.material.opacity = 0.35 + 0.25 * Math.sin(time * 2.2);

    for (const car of this.traffic) {
      const lim = car.axis === 'z' ? 752 : 302;
      car.s += car.dir * car.speed * dt;
      if (car.s > lim) car.s = -lim;
      if (car.s < -lim) car.s = lim;
      const lane = 4.2;
      let x, z, yaw;
      if (car.axis === 'z') {
        x = car.road + (car.dir > 0 ? -lane : lane);
        z = car.s;
        yaw = car.dir > 0 ? 0 : Math.PI;
      } else {
        z = car.road + (car.dir > 0 ? lane : -lane);
        x = car.s;
        yaw = car.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      }
      car.group.position.set(x, 0.02, z);
      car.group.rotation.y = yaw;
    }
  }
}

// ---------- Ray vs collider helpers ----------
export function pointInCollider(c, x, y, z, pad = 0) {
  return x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad && y < c.topY - pad;
}

// Clamp a camera position so it does not go inside a building or below the ground.
export function resolveCamera(colliders, target, desired) {
  const dir = desired.clone().sub(target);
  const len = dir.length();
  if (len < 0.001) return desired;
  dir.divideScalar(len);
  const STEPS = 14;
  let hitT = len;
  for (let i = 1; i <= STEPS; i++) {
    const t = (i / STEPS) * len;
    const p = target.clone().addScaledVector(dir, t);
    let inside = false;
    for (const c of colliders) {
      if (p.x > c.minX - 0.6 && p.x < c.maxX + 0.6 && p.z > c.minZ - 0.6 && p.z < c.maxZ + 0.6 && p.y < c.topY + 0.6) {
        inside = true;
        break;
      }
    }
    if (inside) {
      hitT = ((i - 1) / STEPS) * len;
      break;
    }
  }
  const out = target.clone().addScaledVector(dir, Math.max(1.4, hitT - 0.3));
  out.y = Math.max(0.9, out.y);
  return out;
}

export { getGlowTexture };
