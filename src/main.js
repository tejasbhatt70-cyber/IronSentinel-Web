// Iron Sentinel — open-world armored flight combat.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { VignetteShader } from 'three/addons/shaders/VignetteShader.js';
import { loadModels } from './assets.js';
import { World, CITY, resolveCamera } from './world.js';
import { Hero } from './hero.js';
import { Combat } from './combat.js';
import { Sfx } from './audio.js';

// ---------- DOM ----------
const $ = (id) => document.getElementById(id);
const canvas = $('scene');
const fx = $('fx');
const fctx = fx.getContext('2d');
const hudEl = $('hud');
const titleEl = $('title');
const loadingEl = $('loading');
const panelEl = $('panel');
const panelBox = panelEl.querySelector('.panel-box');
const bannerEl = $('banner');
const toastsEl = $('toasts');
const vignetteEl = $('vignette');
const hintEl = $('hint');

// ---------- Globals ----------
let renderer, camera, scene, world, hero, combat, sfx, assets, composer, bloomPass;
let VW = 1, VH = 1, DPR = 1;

const game = {
  mode: 'loading', // loading | title | playing | paused | log | missionComplete | campaignComplete | dead
  missionIndex: 0,
  freeRoam: false,
  time: 0,
  missionTime: 0,
  kills: {},
  stats: { kills: 0, shots: 0, damageTaken: 0, deaths: 0, missionsDone: 0 },
  pausedFrom: 'playing',
};

const player = {
  pos: new THREE.Vector3(50, 0, 450),
  vel: new THREE.Vector3(),
  yaw: 0,
  pitch: -0.05,
  heroYaw: 0,
  hp: 100,
  maxHp: 100,
  energy: 100,
  maxEnergy: 100,
  grounded: true,
  support: null,
  shieldOn: false,
  boosting: false,
  beamOn: false,
  cooldown: { bolt: 0, missile: 0 },
  regenDelay: 0,
  hitFlash: 0,
  invuln: 0,
};

const keys = {};
const mouse = { left: false, right: false };
let pointerLocked = false;
let shotSide = 1;
const palmFire = [0, 0];
const prog = {};
let lastZoneWarn = -100;
const titleFocus = new THREE.Vector3(50, 60, 500);

// Scratch vectors
const camDir = new THREE.Vector3(0, 0, -1);
const camRight = new THREE.Vector3(1, 0, 0);
const camTarget = new THREE.Vector3();
const camDesired = new THREE.Vector3();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _f = new THREE.Vector3();
const _rt = new THREE.Vector3();
const _tv = new THREE.Vector3();
const _step = new THREE.Vector3();
const _old = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _mz = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _pv = new THREE.Vector3();
const _cv = new THREE.Vector3();
const _sc = { x: 0, y: 0, inFront: false, cx: 0, cy: 0, cz: 0 };

function rand(a, b) {
  return a + Math.random() * (b - a);
}

// ---------- Missions ----------
const missions = [
  {
    id: 'flight',
    kicker: 'MISSION 01',
    name: 'FIRST FLIGHT',
    banner: 'The suit is online. Take off, follow the gold rings west, then land on the Stark Tower pad.',
    brief: 'Learn to fly. Follow the rings along the west road, then land on the Stark Tower pad.',
    tasks: [
      { key: 'alt', text: 'Reach 80 m altitude', max: 80, display: (v) => `${Math.floor(v)} / 80 m` },
      { key: 'rings', text: 'Fly through the sky rings', max: 5, display: (v) => `${Math.floor(v)} / 5` },
      { key: 'pad', text: 'Land on the Stark Tower pad', max: 1, display: (v) => (v >= 1 ? 'DONE' : 'PENDING') },
    ],
    start() {
      world.showRings(true);
      world.resetRings();
      prog.alt = 0;
      prog.rings = 0;
      prog.pad = 0;
    },
    update(dt) {
      prog.alt = Math.max(prog.alt, player.pos.y);
      prog.rings = world.rings.filter((r) => r.passed).length;
      const s = player.support;
      const nearPad =
        player.grounded && s && s.tag === 'tower' &&
        Math.hypot(player.pos.x - world.towerTop.x, player.pos.z - world.towerTop.z) < CITY.tower.padRadius;
      if (nearPad && prog.pad < 1) {
        prog.pad = 1;
        toast('LANDED ON STARK TOWER', 'good');
        sfx.play('ring', 0.7);
      } else if (!nearPad) {
        prog.pad = 0;
      }
    },
    objective() {
      const r = world.rings.find((x) => !x.passed);
      if (r) return r.pos;
      return _v2.copy(world.towerTop).setY(world.towerTop.y + 3);
    },
    done() {
      return prog.alt >= 80 && prog.rings >= 5 && prog.pad >= 1;
    },
    end() {
      world.showRings(false);
    },
  },
  {
    id: 'drones',
    kicker: 'MISSION 02',
    name: 'DRONES OVER MANHATTAN',
    banner: 'Rogue drones are loose over the city. Track them down and shoot them out of the sky.',
    brief: 'Destroy 8 flying rogue drones. They fire back, so keep moving.',
    tasks: [{ key: 'kills', text: 'Destroy rogue drones', max: 8, display: (v) => `${Math.floor(v)} / 8` }],
    start() {
      combat.clearAll();
      combat.spawnDrones(8);
      prog.kills = 0;
    },
    update() {
      prog.kills = Math.min(8, game.kills.drone || 0);
    },
    objective() {
      return nearestKind('drone');
    },
    done() {
      return (game.kills.drone || 0) >= 8;
    },
  },
  {
    id: 'cores',
    kicker: 'MISSION 03',
    name: 'FIRELINE',
    banner: 'Three rooftop reactors are melting down. Reach each core and destroy it before the block goes up.',
    brief: 'Destroy the 3 meltdown cores on the marked rooftops. Watch for their fire bursts.',
    tasks: [{ key: 'kills', text: 'Destroy meltdown cores', max: 3, display: (v) => `${Math.floor(v)} / 3` }],
    start() {
      combat.clearAll();
      combat.spawnCores(world.coreSites);
      prog.kills = 0;
    },
    update() {
      prog.kills = Math.min(3, game.kills.core || 0);
    },
    objective() {
      return nearestKind('core');
    },
    done() {
      return (game.kills.core || 0) >= 3;
    },
  },
  {
    id: 'convoy',
    kicker: 'MISSION 04',
    name: 'CONVOY BREAKER',
    banner: 'Three armored trucks carry weapons to the Titan site. They are driving the outer ring road. Stop them all.',
    brief: 'Destroy the 3 armored trucks on the outer ring road.',
    tasks: [{ key: 'kills', text: 'Destroy armored trucks', max: 3, display: (v) => `${Math.floor(v)} / 3` }],
    start() {
      combat.clearAll();
      combat.spawnTrucks(3);
      prog.kills = 0;
    },
    update() {
      prog.kills = Math.min(3, game.kills.truck || 0);
    },
    objective() {
      return nearestKind('truck');
    },
    done() {
      return (game.kills.truck || 0) >= 3;
    },
  },
  {
    id: 'titan',
    kicker: 'MISSION 05',
    name: 'TITAN PROTOCOL',
    banner: 'The A.I.M. Titan guards the park behind a shield. Break the four pylons, then bring the Titan down.',
    brief: 'Destroy the 4 shield pylons in the park. Then defeat the A.I.M. Titan.',
    tasks: [
      { key: 'pylons', text: 'Destroy shield pylons', max: 4, display: (v) => `${Math.floor(v)} / 4` },
      { key: 'titan', text: 'Defeat the A.I.M. Titan', max: 100, display: (v) => `${Math.floor(v)}%` },
    ],
    start() {
      combat.clearAll();
      combat.spawnPylons();
      combat.spawnBoss();
      prog.pylons = 0;
      prog.titan = 0;
    },
    update() {
      prog.pylons = Math.min(4, game.kills.pylon || 0);
      const boss = combat.enemies.find((e) => e.kind === 'boss' && e.alive);
      if (boss) {
        if (prog.pylons >= 4 && boss.invulnerable) {
          boss.invulnerable = false;
          toast('TITAN SHIELD IS DOWN — ATTACK!', 'good');
          sfx.play('alarm', 0.8);
        }
        prog.titan = Math.round((1 - boss.hp / boss.maxHp) * 100);
      } else {
        prog.titan = 100;
      }
    },
    objective() {
      if ((game.kills.pylon || 0) < 4) return nearestKind('pylon');
      return nearestKind('boss');
    },
    done() {
      return (game.kills.boss || 0) >= 1;
    },
  },
];

const FREE_MISSION = {
  kicker: 'FREE ROAM',
  name: 'CITY PATROL',
  tasks: [{ key: 'kills', text: 'Rogue drones are loose — hunt them', max: 6, display: (v) => `${Math.floor(v)} / 6` }],
  objective: () => nearestKind('drone'),
};

function nearestKind(kind) {
  let best = null;
  let bd = 1e9;
  for (const e of combat.enemies) {
    if (!e.alive || e.kind !== kind) continue;
    const d = e.pos.distanceToSquared(player.pos);
    if (d < bd) {
      bd = d;
      best = e.pos;
    }
  }
  return best;
}

// ---------- UI helpers ----------
let bannerTimer = 0;
function showBanner(kicker, title, sub) {
  $('bannerKicker').textContent = kicker;
  $('bannerTitle').textContent = title;
  $('bannerSub').textContent = sub;
  bannerEl.classList.remove('hidden');
  bannerEl.style.animation = 'none';
  void bannerEl.offsetWidth;
  bannerEl.style.animation = '';
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => bannerEl.classList.add('hidden'), 4300);
}

function toast(text, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = text;
  toastsEl.appendChild(el);
  setTimeout(() => el.remove(), 2900);
  while (toastsEl.children.length > 4) toastsEl.firstChild.remove();
}

function showPanel({ kicker, title, sub, stats = [], buttons = [], danger = false, html = false }) {
  $('panelKicker').textContent = kicker;
  $('panelTitle').textContent = title;
  if (html) $('panelSub').innerHTML = sub;
  else $('panelSub').textContent = sub;
  $('panelStats').innerHTML = stats.map((s) => `<div class="stat"><b>${s.v}</b><span>${s.k}</span></div>`).join('');
  const box = $('panelButtons');
  box.innerHTML = '';
  for (const b of buttons) {
    const el = document.createElement('button');
    el.className = 'btn ' + (b.cls || '');
    el.textContent = b.label;
    el.addEventListener('click', () => {
      sfx?.play('ui');
      b.onClick();
    });
    box.appendChild(el);
  }
  panelBox.classList.toggle('danger', danger);
  panelEl.classList.remove('hidden');
}

function hidePanel() {
  panelEl.classList.add('hidden');
}

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---------- Pointer lock & sound helpers ----------
function lockPointer() {
  if (pointerLocked) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch (e) {
    /* Pointer lock can fail in embedded views. The game still runs. */
  }
}

function stopContinuousSounds() {
  sfx?.stopBeam();
  sfx?.setBoost(false);
}

// ---------- Player state ----------
function resetPlayer(mission) {
  player.hp = player.maxHp;
  player.energy = player.maxEnergy;
  player.vel.set(0, 0, 0);
  player.grounded = true;
  player.support = null;
  player.shieldOn = false;
  player.boosting = false;
  player.beamOn = false;
  player.hitFlash = 0;
  player.invuln = 0;
  player.regenDelay = 0;
  player.cooldown.bolt = 0;
  player.cooldown.missile = 0;
  palmFire[0] = palmFire[1] = 0;
  stopContinuousSounds();
  if (mission && mission.id === 'flight') {
    player.pos.set(50, 0, 450);
    player.yaw = 0;
    player.pitch = -0.05;
  } else {
    player.pos.set(0, 60, 330);
    player.yaw = 0;
    player.pitch = -0.1;
    player.grounded = false;
  }
  player.heroYaw = player.yaw;
}

function damagePlayer(dmg, fromPos) {
  if (game.mode !== 'playing' || player.invuln > 0) return;
  let d = dmg;
  if (player.shieldOn) {
    d = dmg * 0.1;
    sfx.play('shieldHit', 0.8);
    if (fromPos) combat.spark(fromPos, 0x7fe3ff, 0.5);
  } else {
    sfx.play('playerHit', 0.9);
  }
  player.hp -= d;
  game.stats.damageTaken += d;
  player.hitFlash = Math.min(1, player.hitFlash + 0.35 + d * 0.02);
  if (player.hp <= 0) {
    player.hp = 0;
    die();
  }
}

function die() {
  if (game.mode !== 'playing') return;
  game.mode = 'dead';
  game.stats.deaths++;
  stopContinuousSounds();
  mouse.left = mouse.right = false;
  if (document.pointerLockElement) document.exitPointerLock();
  showPanel({
    kicker: 'HULL FAILURE',
    title: 'SUIT CRITICAL',
    sub: 'The suit is down. Reboot the armor and try this mission again.',
    stats: [
      { v: `${Math.round(player.hp)}%`, k: 'HULL' },
      { v: game.stats.kills, k: 'KILLS' },
      { v: fmtTime(game.missionTime), k: 'TIME' },
    ],
    buttons: [
      { label: 'REBOOT SUIT', cls: 'primary', onClick: () => restartMission() },
      { label: 'QUIT TO TITLE', onClick: () => quitToTitle() },
    ],
    danger: true,
  });
}

// ---------- Mission flow ----------
function startMission(index) {
  game.freeRoam = false;
  game.missionIndex = index;
  const m = missions[index];
  game.kills = {};
  prog && Object.keys(prog).forEach((k) => delete prog[k]);
  game.missionTime = 0;
  resetPlayer(m);
  world.showRings(false);
  m.start();
  beginPlaying(m.kicker, m.name, m.banner);
}

function restartMission() {
  hidePanel();
  if (game.freeRoam) {
    startFreeRoam();
    return;
  }
  startMission(game.missionIndex);
}

function startFreeRoam() {
  game.freeRoam = true;
  game.missionIndex = -1;
  game.kills = {};
  Object.keys(prog).forEach((k) => delete prog[k]);
  game.missionTime = 0;
  combat.clearAll();
  resetPlayer(null);
  player.pos.set(50, 70, 430);
  player.grounded = false;
  combat.spawnDrones(6, 62);
  prog.kills = 0;
  world.showRings(false);
  beginPlaying('FREE ROAM', 'CITY PATROL', 'The Titan is down. The city is yours. Rogue drones are back for target practice.');
}

function beginPlaying(kicker, title, bannerSub) {
  hidePanel();
  game.mode = 'playing';
  hudEl.classList.remove('hidden');
  titleEl.classList.add('hidden');
  lastTasksHtml = '';
  sfx.play('ui');
  showBanner(kicker, title, bannerSub);
  lockPointer();
}

function nextMission() {
  if (game.missionIndex + 1 < missions.length) startMission(game.missionIndex + 1);
}

function completeMission() {
  const m = missions[game.missionIndex];
  m.end?.();
  game.stats.missionsDone = game.missionIndex + 1;
  stopContinuousSounds();
  player.beamOn = false;
  mouse.left = mouse.right = false;
  sfx.play('complete');
  if (document.pointerLockElement) document.exitPointerLock();
  const stats = [
    { v: fmtTime(game.missionTime), k: 'MISSION TIME' },
    { v: game.stats.kills, k: 'TOTAL KILLS' },
    { v: game.stats.shots, k: 'REPULSOR SHOTS' },
    { v: Math.round(game.stats.damageTaken), k: 'DAMAGE TAKEN' },
  ];
  const next = missions[game.missionIndex + 1];
  if (next) {
    game.mode = 'missionComplete';
    showPanel({
      kicker: `${m.kicker} COMPLETE`,
      title: 'MISSION COMPLETE',
      sub: `Next up: ${next.name}. ${next.brief}`,
      stats,
      buttons: [
        { label: 'NEXT MISSION', cls: 'primary', onClick: () => nextMission() },
        { label: 'QUIT TO TITLE', onClick: () => quitToTitle() },
      ],
    });
  } else {
    game.mode = 'campaignComplete';
    showPanel({
      kicker: 'CAMPAIGN COMPLETE',
      title: 'CITY IS SAFE',
      sub: 'The A.I.M. Titan is scrap. Five operations are shut down. The suit is yours to fly.',
      stats,
      buttons: [
        { label: 'FREE ROAM', cls: 'primary', onClick: () => startFreeRoam() },
        { label: 'RESTART CAMPAIGN', onClick: () => startMission(0) },
      ],
    });
  }
}

function startCampaign() {
  sfx.unlock();
  game.stats = { kills: 0, shots: 0, damageTaken: 0, deaths: 0, missionsDone: 0 };
  startMission(0);
}

function pauseGame() {
  if (game.mode !== 'playing') return;
  game.mode = 'paused';
  stopContinuousSounds();
  mouse.left = mouse.right = false;
  showPanel({
    kicker: 'PAUSED',
    title: 'SUIT ON HOLD',
    sub: 'The city waits. Resume when you are ready.',
    stats: [
      { v: `${Math.round(player.hp)}%`, k: 'HULL' },
      { v: `${Math.round(player.energy)}%`, k: 'CORE' },
      { v: game.stats.kills, k: 'KILLS' },
    ],
    buttons: [
      { label: 'RESUME', cls: 'primary', onClick: () => resumeGame() },
      { label: 'RESTART MISSION', onClick: () => restartMission() },
      { label: 'QUIT TO TITLE', cls: 'danger', onClick: () => quitToTitle() },
    ],
  });
}

function resumeGame() {
  if (game.mode !== 'paused' && game.mode !== 'log') return;
  hidePanel();
  game.mode = 'playing';
  lockPointer();
}

function openLog() {
  if (game.mode !== 'playing') return;
  game.mode = 'log';
  stopContinuousSounds();
  mouse.left = mouse.right = false;
  const rows = missions.map((m, i) => {
    let state = 'locked';
    let tag = 'LOCKED';
    if (game.freeRoam || i < game.missionIndex) {
      state = 'done';
      tag = 'COMPLETE';
    } else if (i === game.missionIndex) {
      state = 'active';
      tag = 'ACTIVE';
    }
    return `<div class="log-item ${state}"><em>${tag}</em><b>${m.kicker.replace('MISSION ', '')} · ${m.name}</b><span>${m.brief}</span></div>`;
  });
  showPanel({
    kicker: 'MISSION LOG',
    title: 'CAMPAIGN',
    sub: `<div class="log-list">${rows.join('')}</div>`,
    html: true,
    buttons: [{ label: 'CLOSE (TAB)', cls: 'primary', onClick: () => resumeGame() }],
  });
}

function quitToTitle() {
  stopContinuousSounds();
  hidePanel();
  combat?.clearAll();
  world?.showRings(false);
  game.mode = 'title';
  game.freeRoam = false;
  mouse.left = mouse.right = false;
  hudEl.classList.add('hidden');
  fctx.setTransform(1, 0, 0, 1, 0, 0);
  fctx.clearRect(0, 0, fx.width, fx.height);
  titleEl.classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  resetPlayer(null);
  player.pos.set(50, 0, 450);
  player.yaw = 0;
  player.pitch = -0.05;
  player.heroYaw = 0;
  hero.group.position.copy(player.pos);
  hero.group.rotation.y = 0;
}

// ---------- Input ----------
window.addEventListener('keydown', (e) => {
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'Escape') {
    if (game.mode === 'playing') pauseGame();
    else if (game.mode === 'paused') resumeGame();
    else if (game.mode === 'log') resumeGame();
  } else if (e.code === 'Tab') {
    if (game.mode === 'playing') openLog();
    else if (game.mode === 'log') resumeGame();
  }
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});
window.addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
  mouse.left = mouse.right = false;
});

document.addEventListener('mousemove', (e) => {
  if (game.mode !== 'playing') return;
  // Works with or without pointer lock: when the mouse is captured the movement is unbounded,
  // and without capture it still steers while the pointer moves over the page.
  const dx = e.movementX || 0, dy = e.movementY || 0;
  if (Math.abs(dx) > 450 || Math.abs(dy) > 450) return; // ignore capture jump spikes
  player.yaw -= dx * 0.0022;
  player.pitch -= dy * 0.0022;
  player.pitch = Math.max(-1.25, Math.min(1.25, player.pitch));
});

canvas.addEventListener('mousedown', (e) => {
  if (game.mode !== 'playing') return;
  if (!pointerLocked) lockPointer(); // ask for capture, but keep playing without it
  if (e.button === 0) mouse.left = true;
  if (e.button === 2) mouse.right = true;
});
window.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouse.left = false;
  if (e.button === 2) mouse.right = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (!pointerLocked) {
    mouse.left = mouse.right = false;
    if (game.mode === 'playing') pauseGame();
  }
});

window.addEventListener('resize', onResize);

$('btnStart').addEventListener('click', () => {
  startCampaign();
});

// ---------- Player update ----------
function blockedAt(x, y, z) {
  for (const c of world.colliders) {
    if (x > c.minX - 0.85 && x < c.maxX + 0.85 && z > c.minZ - 0.85 && z < c.maxZ + 0.85 && y < c.topY - 0.08) return c;
  }
  return null;
}

function angLerp(a, b, t) {
  let d = (((b - a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + d * t;
}

function updatePlayer(dt) {
  const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  const r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
  _f.set(-sy, 0, -cy);
  _rt.set(cy, 0, -sy);
  let mx = _f.x * f + _rt.x * r;
  let mz = _f.z * f + _rt.z * r;
  const ml = Math.hypot(mx, mz);
  if (ml > 1e-4) {
    mx /= ml;
    mz /= ml;
  }
  const moving = ml > 0.01;
  const fN = moving ? f / ml : 0;
  const rN = moving ? r / ml : 0;
  const up = (keys.Space ? 1 : 0) - (keys.KeyC ? 1 : 0);

  // Boost costs energy.
  const wantBoost = (keys.ShiftLeft || keys.ShiftRight) && player.energy > 1 && !player.beamOn && !player.grounded;
  if (wantBoost) {
    player.energy -= 11 * dt;
    player.regenDelay = 0.6;
  }
  player.boosting = wantBoost;

  if (player.grounded) {
    player.vel.x = mx * 11;
    player.vel.z = mz * 11;
    player.vel.y = 0;
    if (keys.Space) {
      player.grounded = false;
      player.support = null;
      player.vel.y = 15;
      player.vel.x = mx * 20;
      player.vel.z = mz * 20;
    } else if (keys.KeyC) {
      player.grounded = false;
      player.support = null;
      player.vel.y = -8;
    }
  } else {
    const maxSp = player.boosting ? 88 : 44;
    _tv.set(mx * maxSp, up > 0 ? (player.boosting ? 34 : 24) : up < 0 ? -28 : 0, mz * maxSp);
    const k = 1 - Math.exp(-(player.boosting ? 3.2 : 5.2) * dt);
    player.vel.lerp(_tv, k);
  }

  const old = _old.copy(player.pos);
  _step.copy(player.vel).multiplyScalar(dt);
  let nx = old.x + _step.x;
  let nz = old.z + _step.z;
  let ny = old.y + _step.y;

  // Horizontal blocking against buildings.
  if (blockedAt(nx, ny, nz)) {
    if (!blockedAt(nx, ny, old.z)) {
      nz = old.z;
      player.vel.z *= 0.15;
    } else if (!blockedAt(old.x, ny, nz)) {
      nx = old.x;
      player.vel.x *= 0.15;
    } else {
      nx = old.x;
      nz = old.z;
      player.vel.x *= 0.15;
      player.vel.z *= 0.15;
    }
  }

  // Soft open-world border and ceiling.
  const LIM = CITY.worldHalf;
  if (Math.abs(nx) > LIM || Math.abs(nz) > LIM) {
    const bx = Math.max(-LIM, Math.min(LIM, nx));
    const bz = Math.max(-LIM, Math.min(LIM, nz));
    if (nx !== bx) player.vel.x = 0;
    if (nz !== bz) player.vel.z = 0;
    nx = bx;
    nz = bz;
    if (game.time - lastZoneWarn > 6) {
      lastZoneWarn = game.time;
      toast('OPERATION ZONE LIMIT — TURN BACK TO THE CITY', 'warn');
    }
  }
  if (ny > CITY.maxAltitude) {
    ny = CITY.maxAltitude;
    if (player.vel.y > 0) player.vel.y = 0;
  }

  // Roof landing and ground / terrain clamp.
  const groundY = world.groundHeight(nx, nz);
  let landedOn = null;
  for (const c of world.colliders) {
    if (nx > c.minX - 0.3 && nx < c.maxX + 0.3 && nz > c.minZ - 0.3 && nz < c.maxZ + 0.3) {
      if (old.y >= c.topY - 0.06 && ny <= c.topY) {
        ny = c.topY;
        landedOn = c;
      }
    }
  }
  if (!landedOn && ny <= groundY) {
    ny = groundY;
  }

  player.pos.set(nx, ny, nz);

  if (landedOn) {
    if (!player.grounded) {
      sfx.play('shieldOn', 0.35);
      combat.spark(_v.set(nx, ny + 0.2, nz), 0xffc23d, 0.5);
    }
    player.grounded = true;
    player.support = landedOn;
    player.vel.y = 0;
  } else if (player.grounded) {
    const sup = player.support;
    if (sup) {
      const inside = nx > sup.minX - 0.3 && nx < sup.maxX + 0.3 && nz > sup.minZ - 0.3 && nz < sup.maxZ + 0.3;
      if (inside) {
        player.pos.y = sup.topY;
      } else {
        player.grounded = false;
        player.support = null;
      }
    } else if (world.isWater(nx, nz) || Math.abs(player.pos.y - groundY) > 1.2) {
      // Water or a steep drop: lift off.
      player.grounded = false;
    } else {
      // Walk on the city ground and the natural terrain.
      player.pos.y = groundY;
    }
  } else if (!landedOn && old.y <= groundY + 0.03 && ny <= groundY + 0.03 && !world.isWater(nx, nz)) {
    // Touch down on land.
    player.pos.y = groundY;
    player.grounded = true;
    player.support = null;
    player.vel.y = 0;
    sfx.play('shieldOn', 0.3);
  }

  // Hero facing.
  const faceYaw = player.grounded && moving ? Math.atan2(-mx, -mz) : player.yaw;
  player.heroYaw = angLerp(player.heroYaw, faceYaw, 1 - Math.exp(-12 * dt));
  hero.group.position.copy(player.pos);
  hero.group.rotation.y = player.heroYaw;

  // Timers
  player.hitFlash = Math.max(0, player.hitFlash - dt * 1.5);
  palmFire[0] = Math.max(0, palmFire[0] - dt * 9);
  palmFire[1] = Math.max(0, palmFire[1] - dt * 9);
  player.invuln = Math.max(0, player.invuln - dt);

  // Visual update
  hero.update(dt, {
    grounded: player.grounded,
    fwd: fN,
    strafe: rN,
    vertical: up,
    boosting: player.boosting,
    firing: palmFire,
    shield: player.shieldOn,
    beam: player.beamOn,
    time: game.time,
  });

  // Rings (mission 1)
  if (world.rings[0].group.visible) {
    for (let i = 0; i < world.rings.length; i++) {
      const ring = world.rings[i];
      if (ring.passed) continue;
      _v.copy(player.pos);
      _v.y += 1.4;
      _v.sub(ring.pos);
      const along = _v.dot(ring.axis);
      const radial = Math.sqrt(Math.max(0, _v.lengthSq() - along * along));
      if (Math.abs(along) < 7 && radial < ring.radius - 0.6) {
        ring.passed = true;
        ring.mat.color.set(0x7fe3ff);
        ring.mat.emissive.set(0x3aa0ff);
        ring.mat.opacity = 0.45;
        ring.glow.material.color.set(0x7fe3ff);
        sfx.play('ring', 0.9);
        toast(`RING ${world.rings.filter((x) => x.passed).length} / ${world.rings.length}`, 'good');
        combat.spark(ring.pos, 0xffd070, 3);
      }
    }
  }
}

function updateCamera(dt) {
  const cp = Math.cos(player.pitch), sp = Math.sin(player.pitch);
  const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
  camDir.set(-sy * cp, sp, -cy * cp);
  camRight.set(cy, 0, -sy);
  camTarget.copy(player.pos);
  camTarget.y += 2.05;
  camTarget.addScaledVector(camRight, 0.95);
  const dist = player.grounded ? 7.4 : player.boosting ? 10.6 : 8.8;
  camDesired.copy(camTarget).addScaledVector(camDir, -dist);
  const res = resolveCamera(world.colliders, camTarget, camDesired);
  camera.position.copy(res);
  camera.rotation.set(player.pitch, player.yaw, 0);
  const targetFov = player.boosting ? 80 : player.grounded ? 62 : 68;
  camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
}

let lockTarget = null;

function updateWeapons(dt) {
  player.cooldown.bolt -= dt;
  player.cooldown.missile -= dt;

  lockTarget = combat.lockTarget(camera.position, camDir);
  if (lockTarget) _aim.copy(lockTarget.pos);
  else _aim.copy(camera.position).addScaledVector(camDir, 320);

  // ---- Repulsors (LMB) ----
  if (mouse.left && player.cooldown.bolt <= 0 && !player.beamOn && player.energy >= 3) {
    player.cooldown.bolt = 0.135;
    player.energy -= 3;
    player.regenDelay = 0.9;
    game.stats.shots++;
    shotSide = -shotSide;
    hero.muzzle(shotSide, _mz);
    _dir.copy(_aim).sub(_mz);
    const d = _dir.length();
    if (d < 1.2) _dir.copy(camDir);
    else _dir.divideScalar(d);
    if (!lockTarget) {
      _dir.x += rand(-0.012, 0.012);
      _dir.y += rand(-0.012, 0.012);
      _dir.z += rand(-0.012, 0.012);
      _dir.normalize();
    }
    combat.fireBolt(_mz, _dir, 26, 300);
    palmFire[shotSide < 0 ? 0 : 1] = 1;
    sfx.play('repulsor', 0.5);
  }

  // ---- Homing micro-missiles (RMB) ----
  if (mouse.right && player.cooldown.missile <= 0 && player.energy >= 14) {
    player.cooldown.missile = 1.9;
    player.energy -= 14;
    player.regenDelay = 1.0;
    combat.fireMissiles(4, player.pos, camDir, lockTarget, 72);
    sfx.play('missile', 0.85);
  }

  // ---- Unibeam (hold E) ----
  const chest = hero.chest(_chest);
  const wantBeam = keys.KeyE && player.energy > 1.5 && !player.shieldOn;
  if (wantBeam) {
    player.energy -= 34 * dt;
    player.regenDelay = 0.8;
    _mz.copy(_aim).sub(chest);
    const d = _mz.length();
    if (d < 1.5) _mz.copy(camDir);
    else _mz.divideScalar(d);
    combat.updateUnibeam(chest, _mz, dt, true);
    if (!player.beamOn) {
      player.beamOn = true;
      sfx.startBeam();
    }
  } else if (player.beamOn) {
    player.beamOn = false;
    combat.updateUnibeam(chest, camDir, 0, false);
    sfx.stopBeam();
  }

  // ---- Deflector shield (hold X) ----
  const wantShield = keys.KeyX && player.energy > 1;
  if (wantShield) {
    player.energy -= 20 * dt;
    player.regenDelay = 0.7;
    if (!player.shieldOn) sfx.play('shieldOn', 0.8);
  }
  player.shieldOn = wantShield;

  // Clamp + regenerate energy.
  if (player.energy < 0) player.energy = 0;
  if (player.regenDelay > 0) player.regenDelay -= dt;
  else player.energy = Math.min(player.maxEnergy, player.energy + 24 * dt);

  // Engine sounds
  sfx.setBoost(player.boosting && !player.grounded);
}

function updatePlaying(dt) {
  game.missionTime += dt;
  updatePlayer(dt);
  updateCamera(dt);
  updateWeapons(dt);
  combat.update(dt, game.time, player.pos, player.vel);

  // Mission logic
  if (game.freeRoam) {
    prog.kills = Math.min(6, game.kills.drone || 0);
  } else {
    const m = missions[game.missionIndex];
    m.update(dt);
    if (m.done()) {
      completeMission();
      return;
    }
  }
}

// ---------- Title camera ----------
let titleAngle = 0.4;
function updateTitleCamera(dt) {
  titleAngle += dt * 0.045;
  const cx = 50, cz = 500;
  const r = 560;
  camera.position.set(cx + Math.cos(titleAngle) * r, 232 + Math.sin(titleAngle * 0.6) * 26, cz + Math.sin(titleAngle) * r);
  camera.lookAt(cx, 130, cz - 60);
  camera.fov = 52;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  camDir.set(0, 0, -1).applyQuaternion(camera.quaternion);

  hero.group.position.copy(player.pos);
  hero.group.rotation.y = Math.sin(game.time * 0.5) * 0.4;
  hero.update(dt, {
    grounded: true, fwd: 0, strafe: 0, vertical: 0, boosting: false, firing: [0, 0], shield: false, beam: false, time: game.time,
  });
}

// ---------- HUD ----------
let lastTasksHtml = '';
let lastHpW = -1, lastEnW = -1, lastBossW = -1, lastWpn = '';
let bossBarShown = false;

function updateHudDom() {
  if (game.mode !== 'playing') {
    if (bossBarShown) {
      $('bossBar').classList.add('hidden');
      bossBarShown = false;
    }
    return;
  }
  // Bars
  const hpW = Math.round((player.hp / player.maxHp) * 1000) / 10;
  if (hpW !== lastHpW) {
    lastHpW = hpW;
    $('hpFill').style.width = hpW + '%';
    $('hpText').textContent = Math.ceil(player.hp);
  }
  const enW = Math.round((player.energy / player.maxEnergy) * 1000) / 10;
  if (enW !== lastEnW) {
    lastEnW = enW;
    $('enFill').style.width = enW + '%';
    $('enText').textContent = Math.round(player.energy);
  }
  $('altText').textContent = Math.round(player.pos.y);
  $('spdText').textContent = Math.round(player.vel.length());

  // Weapon tiles
  const wpn = [
    'weapon' + (mouse.left ? ' active' : player.energy < 3 ? ' cooling' : ''),
    'weapon' + (player.cooldown.missile > 0 ? ' cooling' : mouse.right ? ' active' : player.energy < 14 ? ' cooling' : ''),
    'weapon' + (player.beamOn ? ' active' : player.energy < 2 ? ' cooling' : ''),
    'weapon' + (player.shieldOn ? ' active' : player.energy < 2 ? ' cooling' : ''),
  ].join('|');
  if (wpn !== lastWpn) {
    lastWpn = wpn;
    $('wRep').className = wpn.split('|')[0];
    $('wMis').className = wpn.split('|')[1];
    $('wBeam').className = wpn.split('|')[2];
    $('wShield').className = wpn.split('|')[3];
  }

  // Tasks
  let kicker, name, tasks;
  if (game.freeRoam) {
    kicker = FREE_MISSION.kicker;
    name = FREE_MISSION.name;
    tasks = FREE_MISSION.tasks;
  } else {
    const m = missions[game.missionIndex];
    kicker = m.kicker;
    name = m.name;
    tasks = m.tasks;
  }
  let html = '';
  for (const t of tasks) {
    const v = prog[t.key] ?? 0;
    const done = v >= t.max;
    html += `<li class="${done ? 'done' : ''}"><span class="tick"></span><span>${t.text}</span><span class="count">${done ? 'DONE' : t.display(v)}</span></li>`;
  }
  if (html !== lastTasksHtml) {
    lastTasksHtml = html;
    $('missionKicker').textContent = kicker;
    $('missionName').textContent = name;
    $('tasks').innerHTML = html;
  }

  // Boss bar
  const boss = combat.enemies.find((e) => e.kind === 'boss' && e.alive);
  if (boss) {
    if (!bossBarShown) {
      $('bossBar').classList.remove('hidden');
      bossBarShown = true;
    }
    const w = Math.max(0, Math.round((boss.hp / boss.maxHp) * 1000) / 10);
    if (w !== lastBossW) {
      lastBossW = w;
      $('bossFill').style.width = w + '%';
    }
    $('bossName').textContent = boss.invulnerable ? 'A.I.M. TITAN — SHIELDED' : boss.phase2 ? 'A.I.M. TITAN — OVERDRIVE' : 'A.I.M. TITAN';
  } else if (bossBarShown) {
    $('bossBar').classList.add('hidden');
    bossBarShown = false;
  }

  // Hint & vignette
  hintEl.style.display = pointerLocked ? 'none' : 'block';
  let vig = 0.32 + Math.min(1, player.hitFlash) * 0.55;
  if (player.hp < 30) vig = Math.max(vig, 0.45 + 0.12 * Math.sin(game.time * 5));
  vignetteEl.style.opacity = vig.toFixed(2);
}

function toScreen(p, out) {
  _cv.copy(p).applyMatrix4(camera.matrixWorldInverse);
  out.inFront = _cv.z < 0;
  out.cx = _cv.x;
  out.cy = _cv.y;
  out.cz = _cv.z;
  _pv.copy(p).project(camera);
  out.x = (_pv.x * 0.5 + 0.5) * VW;
  out.y = (-_pv.y * 0.5 + 0.5) * VH;
  return out;
}

function drawDiamond(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
}

function drawBrackets(ctx, x, y, r, color, rot = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'square';
  const L = Math.max(6, r * 0.32);
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.beginPath();
    ctx.moveTo(sx * r, sy * r - sy * L);
    ctx.lineTo(sx * r, sy * r);
    ctx.lineTo(sx * r - sx * L, sy * r);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMiniBar(ctx, x, y, w, hp, maxHp, color) {
  ctx.fillStyle = 'rgba(4,8,14,0.7)';
  ctx.fillRect(x - w / 2 - 1, y - 1, w + 2, 6);
  ctx.fillStyle = color;
  ctx.fillRect(x - w / 2, y, w * Math.max(0, Math.min(1, hp / maxHp)), 4);
}

function objectivePos() {
  if (game.freeRoam) return FREE_MISSION.objective();
  const m = missions[game.missionIndex];
  return m ? m.objective() : null;
}

function drawHud() {
  fctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  fctx.clearRect(0, 0, VW, VH);
  if (game.mode !== 'playing') return;

  const ctx = fctx;
  const cx = VW / 2, cy = VH / 2;
  const focal = (VH / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const t = game.time;

  // --- Reticle ---
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 9, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  ctx.arc(cx, cy, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 13, cy + dy * 13);
    ctx.lineTo(cx + dx * 19, cy + dy * 19);
    ctx.stroke();
  }

  // --- Enemy markers ---
  for (const e of combat.enemies) {
    if (!e.alive) continue;
    const dist = e.pos.distanceTo(camera.position);
    if (dist > 900) continue;
    const s = toScreen(e.pos, _sc);
    if (!s.inFront) continue;
    if (s.x < 16 || s.x > VW - 16 || s.y < 16 || s.y > VH - 16) continue;
    const isBoss = e.kind === 'boss';
    const isDrone = e.kind === 'drone';
    ctx.fillStyle = isDrone ? 'rgba(255,130,100,0.9)' : 'rgba(255,86,70,0.95)';
    const oy = isBoss ? 2 : 0;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y - 14 + oy);
    ctx.lineTo(s.x - 5, s.y - 22 + oy);
    ctx.lineTo(s.x + 5, s.y - 22 + oy);
    ctx.closePath();
    ctx.fill();
    if (!isDrone || e.hp < e.maxHp) {
      const w = isBoss ? 110 : 46;
      drawMiniBar(ctx, s.x, s.y - 31 + oy, w, e.hp, e.maxHp, isBoss ? '#ff5a3a' : '#ff7a5a');
    }
    if (e.kind === 'core' || e.kind === 'truck' || e.kind === 'pylon') {
      ctx.font = '700 10px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,220,200,0.9)';
      ctx.fillText(`${e.label} · ${Math.round(dist)} m`, Math.max(70, Math.min(VW - 70, s.x)), s.y - 42 + oy);
    }
  }

  // --- Lock-on brackets ---
  if (lockTarget && lockTarget.alive) {
    const dist = lockTarget.pos.distanceTo(camera.position);
    const s = toScreen(lockTarget.pos, _sc);
    const r = Math.max(20, Math.min(150, (lockTarget.radius / Math.max(1, dist)) * focal * 1.35));
    const x = Math.max(r + 6, Math.min(VW - r - 6, s.x));
    const y = Math.max(r + 6, Math.min(VH - r - 6, s.y));
    const inv = lockTarget.invulnerable;
    drawBrackets(ctx, x, y, r, inv ? 'rgba(176,140,255,0.95)' : 'rgba(255,194,61,0.98)', Math.sin(t * 1.5) * 0.08);
    ctx.font = '800 11px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = inv ? '#c9b2ff' : '#ffd36a';
    ctx.fillText(inv ? `${lockTarget.label} — SHIELDED` : `${lockTarget.label} · ${Math.round(dist)} m`, x, y - r - 10);
    drawMiniBar(ctx, x, y + r + 8, Math.min(120, r * 1.4), lockTarget.hp, lockTarget.maxHp, inv ? '#8a5cff' : '#ffc23d');
  }

  // --- Objective marker ---
  const obj = objectivePos();
  if (obj) {
    const dist = obj.distanceTo(player.pos);
    const s = toScreen(obj, _sc);
    const pad = 54;
    const onScreen = s.inFront && s.x > pad && s.x < VW - pad && s.y > pad && s.y < VH - pad;
    ctx.textAlign = 'center';
    ctx.font = '800 12px "Segoe UI", Arial, sans-serif';
    if (onScreen) {
      const pulse = 1 + 0.15 * Math.sin(t * 5);
      ctx.fillStyle = 'rgba(255,194,61,0.95)';
      drawDiamond(ctx, s.x, s.y, 9 * pulse);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.5;
      drawDiamond(ctx, s.x, s.y, 9 * pulse);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s.x, s.y, 16 + 4 * Math.sin(t * 4), 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,194,61,0.55)';
      ctx.stroke();
      ctx.fillStyle = '#ffe2a0';
      ctx.fillText(`${Math.round(dist)} m`, s.x, s.y + 32);
    } else {
      // Off-screen arrow
      let dx = s.cx, dy = -s.cy;
      if (Math.hypot(dx, dy) < 0.01) {
        dx = 0;
        dy = 1;
      }
      const l = Math.hypot(dx, dy);
      dx /= l;
      dy /= l;
      const Rx = VW * 0.5 - 70, Ry = VH * 0.5 - 70;
      const k = 1 / Math.max(Math.abs(dx) / Rx, Math.abs(dy) / Ry);
      const ax = cx + dx * k, ay = cy + dy * k;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.fillStyle = 'rgba(255,194,61,0.95)';
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-8, -10);
      ctx.lineTo(-8, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#ffe2a0';
      ctx.fillText(`${Math.round(dist)} m`, ax - dx * 26, ay - dy * 26 + 4);
    }
  }

  // --- Minimap ---
  drawMinimap(ctx, t);
}

function drawMinimap(ctx, t) {
  const R = 92;
  const mx = 24 + R, my = VH - 24 - R;
  const sc = 0.26;
  const px = player.pos.x, pz = player.pos.z;
  ctx.save();
  // Frame
  ctx.beginPath();
  ctx.arc(mx, my, R + 4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(6,10,18,0.82)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,194,61,0.65)';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(mx, my, R, 0, Math.PI * 2);
  ctx.clip();

  // Background
  ctx.fillStyle = '#0c1420';
  ctx.fillRect(mx - R, my - R, R * 2, R * 2);

  const mapX = (wx) => mx + (wx - px) * sc;
  const mapY = (wz) => my + (wz - pz) * sc;

  // Park
  {
    const x0 = mapX(-100), y0 = mapY(-100), s = 200 * sc;
    ctx.fillStyle = 'rgba(46,96,56,0.9)';
    ctx.fillRect(x0, y0, s, s);
  }
  // Roads
  ctx.strokeStyle = 'rgba(120,140,165,0.5)';
  ctx.lineWidth = 22 * sc * 0.75;
  ctx.beginPath();
  for (const rx of CITY.xRoads) {
    ctx.moveTo(mapX(rx), mapY(-CITY.islandZ));
    ctx.lineTo(mapX(rx), mapY(CITY.islandZ));
  }
  for (const rz of CITY.zRoads) {
    ctx.moveTo(mapX(-CITY.islandX), mapY(rz));
    ctx.lineTo(mapX(CITY.islandX), mapY(rz));
  }
  ctx.stroke();
  // Stark Tower
  ctx.fillStyle = 'rgba(255,194,61,0.95)';
  ctx.fillRect(mapX(50) - 23 * sc, mapY(500) - 23 * sc, 46 * sc, 46 * sc);

  // Rings
  if (world.rings[0].group.visible) {
    for (const r of world.rings) {
      ctx.beginPath();
      ctx.arc(mapX(r.pos.x), mapY(r.pos.z), 5, 0, Math.PI * 2);
      ctx.strokeStyle = r.passed ? 'rgba(127,227,255,0.7)' : 'rgba(255,194,61,0.95)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Enemies
  for (const e of combat.enemies) {
    if (!e.alive) continue;
    const x = mapX(e.pos.x), y = mapY(e.pos.z);
    if (Math.hypot(x - mx, y - my) > R + 4) continue;
    ctx.fillStyle = e.invulnerable ? '#a070ff' : '#ff4a3a';
    ctx.beginPath();
    ctx.arc(x, y, e.kind === 'boss' ? 6 : e.kind === 'drone' ? 2.6 : 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Objective
  const obj = objectivePos();
  if (obj) {
    let dx = (obj.x - px) * sc, dy = (obj.z - pz) * sc;
    const l = Math.hypot(dx, dy);
    const lim = R - 8;
    if (l > lim) {
      dx *= lim / l;
      dy *= lim / l;
    }
    const pulse = 1 + 0.2 * Math.sin(t * 5);
    ctx.fillStyle = '#ffc23d';
    drawDiamond(ctx, mx + dx, my + dy, 6 * pulse);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Player arrow
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(-player.heroYaw);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(5.5, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-5.5, 6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // North
  ctx.fillStyle = 'rgba(255,226,160,0.9)';
  ctx.font = '800 10px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', mx, my - R + 14);
  ctx.restore();

  // Distance label below minimap
  ctx.fillStyle = 'rgba(200,212,228,0.75)';
  ctx.font = '700 10px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CITY MAP', mx, my + R + 20);
}

// ---------- Frame loop ----------
let lastT = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000));
  lastT = now;
  game.time += dt;

  if (game.mode === 'playing') {
    updatePlaying(dt);
  } else if (game.mode === 'title') {
    updateTitleCamera(dt);
  }
  world.update(dt, game.time, game.mode === 'title' ? titleFocus : player.pos);
  world.sky.mesh.position.copy(camera.position);
  updateHudDom();
  drawHud();
  if (composer) composer.render();
  else renderer.render(scene, camera);
}

function onResize() {
  VW = window.innerWidth;
  VH = window.innerHeight;
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(VW, VH, false);
  fx.width = Math.floor(VW * DPR);
  fx.height = Math.floor(VH * DPR);
  camera.aspect = VW / VH;
  camera.updateProjectionMatrix();
  if (composer) {
    composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    composer.setSize(VW, VH);
  }
}

function setLoad(f, text) {
  $('loadFill').style.width = Math.round(f * 100) + '%';
  if (text) $('loadText').textContent = text;
}

// ---------- Boot ----------
async function init() {
  try {
    setLoad(0.03, 'Starting renderer…');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setClearColor(0x9fc3e6, 1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(66, 1, 0.3, 9000);
    camera.rotation.order = 'YXZ';
    scene.add(camera);

    VW = window.innerWidth;
    VH = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    onResize();

    setLoad(0.06, 'Loading models…');
    assets = await loadModels((f, key) => setLoad(0.06 + f * 0.78, `Loading model: ${key}`));

    setLoad(0.8, 'Building the open world…');
    await new Promise((r) => setTimeout(r, 20));
    world = new World(scene, assets);

    // Realistic outdoor reflections: build the environment map from the blue sky.
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(world.envMapTex).texture;
    scene.environmentIntensity = 0.85;
    pmrem.dispose();

    setLoad(0.92, 'Assembling the suit…');
    await new Promise((r) => setTimeout(r, 20));
    hero = new Hero(assets.hero);
    hero.group.position.copy(player.pos);
    scene.add(hero.group);
    combat = new Combat(scene, assets, world);
    sfx = new Sfx();
    combat.sfx = sfx;
    combat.onNotify = (msg, type) => toast(msg, type);
    combat.onPlayerHit = (dmg, pos) => damagePlayer(dmg, pos);
    combat.onKill = (e) => {
      game.kills[e.kind] = (game.kills[e.kind] || 0) + 1;
      game.stats.kills++;
      if (e.kind === 'core' || e.kind === 'truck' || e.kind === 'pylon') toast(`${e.label} DESTROYED`, 'good');
      if (e.kind === 'boss') toast('A.I.M. TITAN DESTROYED', 'good');
    };

    // Post-processing: HDR bloom for glow, tone mapping and anti-aliasing.
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(VW, VH), 0.32, 0.55, 0.9);
    composer.addPass(bloomPass);
    const vignettePass = new ShaderPass(VignetteShader);
    vignettePass.uniforms.offset.value = 1.15;
    vignettePass.uniforms.darkness.value = 0.42;
    composer.addPass(vignettePass);
    composer.addPass(new OutputPass());
    composer.addPass(new SMAAPass(VW, VH));
    onResize();

    heroPaletteWarmup();

    setLoad(1, 'Ready');
    game.mode = 'title';
    loadingEl.classList.add('hidden');
    titleEl.classList.remove('hidden');
    lastT = performance.now();
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err);
    $('loadText').textContent = 'Failed to load: ' + (err && err.message ? err.message : err);
    $('loading').classList.remove('hidden');
  }
}

function heroPaletteWarmup() {
  // Render the first frame of the hero before the title screen so the recolor cost is paid during loading.
  renderer.compile(scene, camera);
}

// Advance the simulation without waiting for animation frames (used by automated checks).
function debugStep(dt = 1 / 60, n = 1, draw = false) {
  for (let i = 0; i < n; i++) {
    game.time += dt;
    if (game.mode === 'playing') updatePlaying(dt);
    else if (game.mode === 'title') updateTitleCamera(dt);
    world.update(dt, game.time, player.pos);
    if (draw) {
      updateHudDom();
      drawHud();
    }
  }
  if (draw) {
    world.sky.mesh.position.copy(camera.position);
    updateHudDom();
    drawHud();
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }
  return { mode: game.mode, pos: player.pos.toArray().map((v) => +v.toFixed(1)) };
}

// Debug handle (used by automated checks and handy in the console).
window.__ironSentinel = {
  step: debugStep,
  get scene() { return scene; },
  game, player, missions, prog, keys, mouse,
  get combat() { return combat; },
  get world() { return world; },
  get hero() { return hero; },
  get camera() { return camera; },
  get lockTarget() { return lockTarget; },
  get renderer() { return renderer; },
  startCampaign, startMission, restartMission, startFreeRoam, pauseGame, resumeGame, quitToTitle, nextMission, openLog,
};

init();
