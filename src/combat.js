// Enemies, weapons, projectiles and effects.
import * as THREE from 'three';
import { makeModel, makeGlowSprite, getGlowTexture, roguePalette, titanPalette } from './assets.js';
import { CITY } from './world.js';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

function rand(a, b) {
  return a + Math.random() * (b - a);
}

export class Combat {
  constructor(scene, assets, world) {
    this.scene = scene;
    this.assets = assets;
    this.world = world;
    this.enemies = [];
    this.playerBolts = [];
    this.missiles = [];
    this.enemyBolts = [];
    this.enemyMissiles = [];
    this.explosions = [];
    this.onKill = null;
    this.onPlayerHit = null;
    this.onNotify = null;
    this.sfx = null;
    this.time = 0;

    // Shared assets
    this.boltGeo = new THREE.SphereGeometry(0.32, 10, 8);
    this.boltMat = new THREE.MeshBasicMaterial({ color: 0xe8fbff });
    this.eBoltGeo = new THREE.SphereGeometry(0.5, 10, 8);
    this.eBoltMat = new THREE.MeshBasicMaterial({ color: 0xffb050 });
    this.missileGeo = new THREE.CylinderGeometry(0.12, 0.2, 1.3, 8);
    this.missileGeo.rotateX(Math.PI / 2); // point along +Z
    this.missileMat = new THREE.MeshStandardMaterial({ color: 0xd8dde6, metalness: 0.8, roughness: 0.3, emissive: 0xff5a1a, emissiveIntensity: 0.9 });

    // Explosion pool
    this.explosionPool = [];
    for (let i = 0; i < 30; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: getGlowTexture(), color: 0xffa040, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      sp.visible = false;
      scene.add(sp);
      this.explosionPool.push({ sp, t: 0, dur: 0, size: 0, active: false, core: i < 12 });
    }

    // Unibeam mesh
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true);
    this.beamMesh = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    this.beamMesh.visible = false;
    this.beamMesh.frustumCulled = false;
    scene.add(this.beamMesh);
    this.beamCore = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    this.beamCore.visible = false;
    this.beamCore.frustumCulled = false;
    scene.add(this.beamCore);
    this.beamEnd = makeGlowSprite(0xffd9a0, 8, 0.9);
    this.beamEnd.visible = false;
    scene.add(this.beamEnd);
    this.beamActive = false;
    this.beamDmgAccum = 0;
  }

  // ---------- Helpers ----------
  notify(msg, type = '') {
    this.onNotify?.(msg, type);
  }

  buildTopAt(x, z) {
    let y = 0;
    for (const c of this.world.colliders) {
      if (x > c.minX - 8 && x < c.maxX + 8 && z > c.minZ - 8 && z < c.maxZ + 8) y = Math.max(y, c.topY);
    }
    return y;
  }

  explode(pos, size = 1, color = 0xffa040, delay = 0) {
    let ex = null;
    for (const e of this.explosionPool) {
      if (!e.active) {
        ex = e;
        break;
      }
    }
    if (!ex) ex = this.explosionPool[0];
    ex.active = true;
    ex.t = -delay;
    ex.dur = 0.45 + size * 0.18;
    ex.size = size;
    ex.sp.position.copy(pos);
    ex.sp.visible = delay <= 0;
    ex.sp.material.color.set(color);
    ex.sp.material.opacity = 0;
    ex.sp.scale.setScalar(0.1);
    if (size > 3) this.sfx?.play('bigExplosion');
    else this.sfx?.play('explosion', Math.min(1, 0.45 + size * 0.2));
  }

  // Small impact spark: a short-lived explosion with no sound.
  spark(pos, color = 0xaeeaff, size = 0.35) {
    let ex = null;
    for (const e of this.explosionPool) {
      if (!e.active) {
        ex = e;
        break;
      }
    }
    if (!ex) return;
    ex.active = true;
    ex.t = 0;
    ex.dur = 0.22;
    ex.size = size;
    ex.sp.position.copy(pos);
    ex.sp.visible = true;
    ex.sp.material.color.set(color);
    ex.sp.material.opacity = 0.9;
    ex.sp.scale.setScalar(size * 2);
  }

  hitPlayer(dmg, pos) {
    this.onPlayerHit?.(dmg, pos);
  }

  // ---------- Spawns ----------
  spawnDrones(n, baseY = 58) {
    const types = ['droneQuad', 'droneHover', 'droneWing'];
    const heights = { droneQuad: 3.4, droneHover: 4.6, droneWing: 3.0 };
    const radii = { droneQuad: 4.4, droneHover: 4.0, droneWing: 5.0 };
    for (let i = 0; i < n; i++) {
      const type = types[i % types.length];
      const t = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
      const dist = rand(95, 210);
      const x = Math.max(-280, Math.min(280, Math.cos(t) * dist));
      const z = Math.max(-700, Math.min(700, Math.sin(t) * dist));
      const y = Math.max(this.buildTopAt(x, z) + 18, baseY + rand(0, 24));
      const group = makeModel(this.assets[type], { height: heights[type], recolor: roguePalette, envIntensity: 0.9 });
      group.position.set(x, y, z);
      const eye = makeGlowSprite(0xff3020, heights[type] * 2.2, 0.85);
      group.add(eye);
      this.scene.add(group);
      const maxHp = 70;
      const e = {
        kind: 'drone',
        type,
        group,
        pos: group.position,
        vel: new THREE.Vector3(),
        hp: maxHp,
        maxHp,
        radius: radii[type],
        alive: true,
        t: Math.random() * 10,
        fireTimer: rand(0.8, 2.2),
        orbit: i % 2 ? 1 : -1,
        orbitR: rand(24, 38),
        prefDist: rand(26, 44),
        label: 'ROGUE DRONE',
      };
      this.enemies.push(e);
    }
  }

  spawnCores(sites) {
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      const group = new THREE.Group();
      group.position.set(s.x, s.y, s.z);
      // pedestal
      const ped = new THREE.Mesh(
        new THREE.CylinderGeometry(5.2, 6.2, 3, 12),
        new THREE.MeshStandardMaterial({ color: 0x2a303c, metalness: 0.7, roughness: 0.45 })
      );
      ped.position.y = 1.5;
      group.add(ped);
      const cage = new THREE.Mesh(
        new THREE.TorusGeometry(4.6, 0.35, 8, 24),
        new THREE.MeshStandardMaterial({ color: 0x3a4250, metalness: 0.8, roughness: 0.35 })
      );
      cage.rotation.x = Math.PI / 2;
      cage.position.y = 1.2;
      group.add(cage);
      // core
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0xff7a1e, emissive: 0xff5a10, emissiveIntensity: 2.4, roughness: 0.3, metalness: 0.2,
      });
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(3.6, 1), coreMat);
      core.position.y = 8.6;
      group.add(core);
      const rings = [];
      for (let k = 0; k < 2; k++) {
        const r = new THREE.Mesh(
          new THREE.TorusGeometry(5.4 + k * 1.1, 0.22, 6, 32),
          new THREE.MeshBasicMaterial({ color: 0xffc060, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending })
        );
        r.position.y = 8.6;
        r.rotation.x = k ? 1.1 : 0.4;
        group.add(r);
        rings.push(r);
      }
      const light = new THREE.PointLight(0xff6a20, 140, 90, 2);
      light.position.y = 9.5;
      group.add(light);
      const glow = makeGlowSprite(0xff7a20, 22, 0.5);
      glow.position.y = 8.6;
      group.add(glow);
      // Fire sprites
      const fires = [];
      for (let k = 0; k < 5; k++) {
        const f = makeGlowSprite(k % 2 ? 0xff5a12 : 0xffb040, 7 + k * 1.5, 0.75);
        f.position.set(rand(-3.2, 3.2), 12 + k * 1.8, rand(-3.2, 3.2));
        group.add(f);
        fires.push(f);
      }
      this.scene.add(group);
      const maxHp = 260;
      const e = {
        kind: 'core',
        group,
        core,
        coreMat,
        rings,
        fires,
        light,
        glow,
        pos: new THREE.Vector3(s.x, s.y + 8.6, s.z),
        hp: maxHp,
        maxHp,
        radius: 6.2,
        alive: true,
        t: Math.random() * 10,
        fireTimer: rand(1.2, 2.6),
        label: 'MELTDOWN CORE',
        shootY: s.y + 9,
      };
      this.enemies.push(e);
    }
  }

  loopPos(s, out) {
    const L = CITY.truckLoopLength;
    s = ((s % L) + L) % L;
    if (s < 600) {
      out.x = 300 - s; out.z = 750; out.dx = -1; out.dz = 0;
    } else if (s < 2100) {
      s -= 600; out.x = -300; out.z = 750 - s; out.dx = 0; out.dz = -1;
    } else if (s < 2700) {
      s -= 2100; out.x = -300 + s; out.z = -750; out.dx = 1; out.dz = 0;
    } else {
      s -= 2700; out.x = 300; out.z = -750 + s; out.dx = 0; out.dz = 1;
    }
    return out;
  }

  spawnTrucks(n) {
    const tmp = { x: 0, z: 0, dx: 0, dz: 0 };
    for (let i = 0; i < n; i++) {
      const group = makeModel(this.assets.truck, { height: 4.6, envIntensity: 0.9 });
      // Red warning beacon on the roof of the cab.
      const beacon = makeGlowSprite(0xff3a20, 5, 0.85);
      beacon.position.y = 5.4;
      group.add(beacon);
      this.scene.add(group);
      const s = (i / n) * CITY.truckLoopLength + 260;
      const p = this.loopPos(s, tmp);
      group.position.set(p.x, 0, p.z);
      this.scene.add(group);
      const maxHp = 240;
      const e = {
        kind: 'truck',
        group,
        beacon,
        s,
        speed: 13.5,
        pos: new THREE.Vector3(p.x, 2.4, p.z),
        hp: maxHp,
        maxHp,
        radius: 6.5,
        alive: true,
        t: 0,
        label: 'ARMORED TRUCK',
      };
      this.enemies.push(e);
    }
  }

  spawnPylons() {
    const sites = [[68, 68], [-68, 68], [68, -68], [-68, -68]];
    for (const [x, z] of sites) {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(4.4, 5.2, 2.4, 8),
        new THREE.MeshStandardMaterial({ color: 0x252b36, metalness: 0.7, roughness: 0.45 })
      );
      base.position.y = 1.2;
      group.add(base);
      const column = new THREE.Mesh(
        new THREE.CylinderGeometry(2.4, 3.0, 11, 8),
        new THREE.MeshStandardMaterial({ color: 0x39414f, metalness: 0.75, roughness: 0.4 })
      );
      column.position.y = 2.4 + 5.5;
      group.add(column);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x9a6bff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending });
      for (const yy of [4.5, 7.5, 10.5]) {
        const r = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.22, 6, 24), ringMat);
        r.rotation.x = Math.PI / 2;
        r.position.y = yy;
        group.add(r);
      }
      const orb = new THREE.Mesh(
        new THREE.IcosahedronGeometry(2.2, 1),
        new THREE.MeshStandardMaterial({ color: 0xb07cff, emissive: 0x7a3cff, emissiveIntensity: 2.6, roughness: 0.25 })
      );
      orb.position.y = 15.6;
      group.add(orb);
      const glow = makeGlowSprite(0xa070ff, 16, 0.55);
      glow.position.y = 15.6;
      group.add(glow);
      const light = new THREE.PointLight(0x9a6bff, 70, 60, 2);
      light.position.y = 16;
      group.add(light);
      this.scene.add(group);
      const maxHp = 280;
      const e = {
        kind: 'pylon',
        group,
        orb,
        glow,
        pos: new THREE.Vector3(x, 15.6, z),
        hp: maxHp,
        maxHp,
        radius: 5.6,
        alive: true,
        t: Math.random() * 10,
        fireTimer: rand(1.0, 2.2),
        label: 'SHIELD PYLON',
      };
      this.enemies.push(e);
    }
  }

  spawnBoss() {
    const group = makeModel(this.assets.boss, { height: 24, recolor: titanPalette, envIntensity: 1.0 });
    group.position.set(0, 150, -72);
    this.scene.add(group);
    // Shield bubble while the pylons are up.
    const shieldMat = new THREE.MeshBasicMaterial({
      color: 0x8a5cff, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const shield = new THREE.Mesh(new THREE.SphereGeometry(17, 28, 18), shieldMat);
    shield.position.y = 12;
    group.add(shield);
    const shieldWire = new THREE.Mesh(
      new THREE.IcosahedronGeometry(17.2, 1),
      new THREE.MeshBasicMaterial({ color: 0xb08cff, wireframe: true, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    shieldWire.position.y = 12;
    group.add(shieldWire);
    const eyeL = makeGlowSprite(0xff2a2a, 5, 0.95);
    eyeL.position.set(-2.2, 19.5, 3.2);
    const eyeR = eyeL.clone();
    eyeR.position.x = 2.2;
    group.add(eyeL, eyeR);
    const chestGlow = makeGlowSprite(0xff3a20, 12, 0.6);
    chestGlow.position.set(0, 12, 3.6);
    group.add(chestGlow);
    const light = new THREE.PointLight(0xff3a20, 90, 90, 2);
    light.position.set(0, 16, 6);
    group.add(light);
    const maxHp = 3400;
    const e = {
      kind: 'boss',
      group,
      shield,
      shieldMat,
      shieldWire,
      eyeL,
      eyeR,
      chestGlow,
      pos: new THREE.Vector3(0, 162, -72),
      hp: maxHp,
      maxHp,
      radius: 12.5,
      alive: true,
      invulnerable: true,
      phase2: false,
      angle: Math.PI * 1.5,
      t: 0,
      fireTimer: 2.4,
      missileTimer: 6,
      volleyIdx: 0,
      label: 'A.I.M. TITAN',
    };
    this.enemies.push(e);
    return e;
  }

  // ---------- Player weapons ----------
  fireBolt(origin, dir, dmg = 26, speed = 300) {
    const mesh = new THREE.Mesh(this.boltGeo, this.boltMat);
    mesh.position.copy(origin);
    const glow = makeGlowSprite(0xaeeaff, 1.6, 0.9);
    mesh.add(glow);
    this.scene.add(mesh);
    this.playerBolts.push({
      mesh, pos: mesh.position, vel: dir.clone().multiplyScalar(speed), life: 1.6, dmg, radius: 0.35,
    });
  }

  fireMissiles(count, origin, forward, target, dmg = 72) {
    const right = _v1.crossVectors(forward, UP).normalize();
    if (right.lengthSq() < 0.01) right.set(1, 0, 0);
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const mesh = new THREE.Mesh(this.missileGeo, this.missileMat);
      const start = origin.clone().addScaledVector(right, side * (0.9 + (i >> 1) * 0.55)).addScaledVector(forward, -1.2 + (i >> 1) * 0.5);
      start.y += 1.75;
      mesh.position.copy(start);
      const glow = makeGlowSprite(0xffa040, 1.8, 0.9);
      glow.position.z = -0.8;
      mesh.add(glow);
      this.scene.add(mesh);
      const dir = forward.clone().applyAxisAngle(UP, rand(-0.5, 0.5)).add(new THREE.Vector3(rand(-0.25, 0.25), 0.22, 0)).normalize();
      this.missiles.push({
        mesh, pos: mesh.position, dir, speed: 48, life: 4.6, dmg, target, turn: 3.4, smoke: 0,
      });
    }
  }

  // Returns the best lock target near the crosshair, or null.
  lockTarget(camPos, camDir, maxDist = 700, maxAngle = 0.45) {
    let best = null;
    let bestScore = 1e9;
    for (const e of this.enemies) {
      if (!e.alive || e.invulnerable) continue;
      _v1.copy(e.pos).sub(camPos);
      const d = _v1.length();
      if (d > maxDist || d < 4) continue;
      const ang = camDir.angleTo(_v1.divideScalar(d));
      if (ang > maxAngle) continue;
      const score = ang + d * 0.00018;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  // Unibeam: ray from the chest, beam mesh, and continuous damage.
  updateUnibeam(origin, dir, dt, active) {
    this.beamActive = active;
    if (!active) {
      this.beamMesh.visible = false;
      this.beamCore.visible = false;
      this.beamEnd.visible = false;
      return;
    }
    const MAX = 460;
    let dist = MAX;
    // Nearest enemy along the ray
    let beamTarget = null;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      _v1.copy(e.pos).sub(origin);
      const along = _v1.dot(dir);
      if (along < 1 || along > dist) continue;
      const perp = Math.sqrt(Math.max(0, _v1.lengthSq() - along * along));
      if (perp < e.radius + 1.6) {
        dist = along;
        beamTarget = e;
      }
    }
    // Nearest building along the ray (slab test)
    _v2.copy(origin).addScaledVector(dir, dist);
    for (const c of this.world.colliders) {
      const hit = raySlab(origin, dir, c, dist);
      if (hit >= 0 && hit < dist) {
        dist = hit;
        beamTarget = null;
      }
    }
    dist = Math.max(1.5, dist);
    _v2.copy(origin).addScaledVector(dir, dist);
    const mid = _v3.copy(origin).addScaledVector(dir, dist * 0.5);
    _q1.setFromUnitVectors(UP, dir);
    const flick = 0.9 + 0.1 * Math.sin(this.time * 40);
    this.beamMesh.position.copy(mid);
    this.beamMesh.quaternion.copy(_q1);
    this.beamMesh.scale.set(0.85 * flick, dist, 0.85 * flick);
    this.beamMesh.visible = true;
    this.beamCore.position.copy(mid);
    this.beamCore.quaternion.copy(_q1);
    this.beamCore.scale.set(0.36, dist, 0.36);
    this.beamCore.visible = true;
    this.beamEnd.position.copy(_v2);
    this.beamEnd.visible = true;
    const es = 7 + 2 * Math.sin(this.time * 30);
    this.beamEnd.scale.setScalar(es);
    // Damage over time to enemies near the ray
    if (dt > 0) {
      for (const e of this.enemies) {
        if (!e.alive) continue;
        _v1.copy(e.pos).sub(origin);
        const along = _v1.dot(dir);
        if (along < 0 || along > dist + e.radius) continue;
        const perp = Math.sqrt(Math.max(0, _v1.lengthSq() - along * along));
        if (perp < e.radius + 2.2) this.hitEnemy(e, 135 * dt, e.pos);
      }
    }
  }

  // ---------- Damage ----------
  hitEnemy(e, dmg, hitPos) {
    if (!e.alive) return;
    if (e.invulnerable) {
      if (hitPos) this.spark(hitPos, 0xb08cff, 0.8);
      return;
    }
    e.hp -= dmg;
    e.flash = 0.12;
    if (e.hp <= 0) {
      e.hp = 0;
      e.alive = false;
      this.killEnemy(e);
    }
  }

  killEnemy(e) {
    if (e.kind === 'boss') {
      this.explode(e.pos, 9, 0xffc060);
      for (let i = 0; i < 8; i++) {
        const p = e.pos.clone().add(new THREE.Vector3(rand(-10, 10), rand(-8, 8), rand(-10, 10)));
        this.explode(p, 3.5, i % 2 ? 0xff7a20 : 0xffd070, 0.12 * i);
      }
    } else if (e.kind === 'core' || e.kind === 'pylon') {
      this.explode(e.pos, 4.5, 0xff9a3a);
      this.explode(e.pos, 2.5, 0xffe0a0, 0.1);
    } else if (e.kind === 'truck') {
      const p = e.pos.clone();
      p.y = 3;
      this.explode(p, 4, 0xff8a30);
      this.explode(p.clone().add(new THREE.Vector3(rand(-3, 3), 0, rand(-3, 3))), 2.2, 0xffd070, 0.12);
    } else {
      this.explode(e.pos, 2.2, 0xff8a30);
    }
    this.scene.remove(e.group);
    this.sfx?.play('kill', 0.7);
    this.onKill?.(e);
  }

  enemyBolt(pos, dir, speed, dmg, radius = 0.5, color = 0xffb050) {
    const mesh = new THREE.Mesh(this.eBoltGeo, this.eBoltMat);
    mesh.scale.setScalar(radius / 0.5);
    mesh.position.copy(pos);
    const glow = makeGlowSprite(color, 3.2 * (radius / 0.5), 0.9);
    mesh.add(glow);
    this.scene.add(mesh);
    this.enemyBolts.push({ mesh, pos: mesh.position, vel: dir.clone().normalize().multiplyScalar(speed), life: 6, dmg, radius });
  }

  enemyMissile(pos, dmg = 20) {
    const mesh = new THREE.Mesh(this.missileGeo, this.missileMat);
    mesh.scale.setScalar(2.2);
    mesh.position.copy(pos);
    const glow = makeGlowSprite(0xff5020, 5, 0.95);
    glow.position.z = 1.2;
    mesh.add(glow);
    this.scene.add(mesh);
    this.enemyMissiles.push({ mesh, pos: mesh.position, dir: new THREE.Vector3(0, -1, 0), speed: 22, life: 9, dmg, turn: 1.15 });
  }

  clearAll() {
    for (const e of this.enemies) this.scene.remove(e.group);
    for (const b of this.playerBolts) this.scene.remove(b.mesh);
    for (const m of this.missiles) this.scene.remove(m.mesh);
    for (const b of this.enemyBolts) this.scene.remove(b.mesh);
    for (const m of this.enemyMissiles) this.scene.remove(m.mesh);
    this.enemies = [];
    this.playerBolts = [];
    this.missiles = [];
    this.enemyBolts = [];
    this.enemyMissiles = [];
    this.beamMesh.visible = false;
    this.beamCore.visible = false;
    this.beamEnd.visible = false;
    this.beamActive = false;
  }

  // ---------- Update ----------
  update(dt, time, playerPos, playerVel) {
    this.time = time;
    const playerCenter = _v2.copy(playerPos);
    playerCenter.y += 1.1;

    // --- Enemies ---
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.t += dt;
      switch (e.kind) {
        case 'drone': {
          _v1.copy(playerCenter).sub(e.pos);
          const dist = _v1.length();
          _v1.divideScalar(Math.max(0.001, dist)); // dir to player
          // strafe vector
          const sx = -_v1.z * e.orbit, sz = _v1.x * e.orbit;
          let mx = 0, my = 0, mz = 0;
          const want = e.prefDist;
          if (dist > want + 8) { mx += _v1.x; my += _v1.y; mz += _v1.z; }
          else if (dist < want - 10) { mx -= _v1.x; my -= _v1.y; mz -= _v1.z; }
          mx += sx * 0.9; mz += sz * 0.9;
          my += Math.sin(e.t * 1.3 + e.orbit * 2) * 0.35;
          const ml = Math.hypot(mx, my, mz) || 1;
          const sp = 17;
          _v3.set((mx / ml) * sp, (my / ml) * sp, (mz / ml) * sp);
          e.vel.lerp(_v3, 1 - Math.exp(-2.2 * dt));
          e.pos.addScaledVector(e.vel, dt);
          // Stay above buildings and inside the island
          const top = this.buildTopAt(e.pos.x, e.pos.z) + 12;
          if (e.pos.y < top) e.pos.y += Math.min(30 * dt, top - e.pos.y + 0.2);
          e.pos.y = Math.min(e.pos.y, 150);
          e.pos.x = Math.max(-340, Math.min(340, e.pos.x));
          e.pos.z = Math.max(-790, Math.min(790, e.pos.z));
          // Face the player with a little bank
          e.group.lookAt(playerCenter);
          e.group.rotateZ(Math.sin(e.t * 2 + e.orbit) * 0.15);
          // Shoot
          e.fireTimer -= dt;
          if (e.fireTimer <= 0 && dist < 170) {
            e.fireTimer = rand(1.3, 2.2);
            const lead = _v3.copy(playerPos).addScaledVector(playerVel, dist / 48 * 0.5);
            lead.y += 1.2;
            lead.sub(e.pos).normalize();
            lead.x += rand(-0.05, 0.05);
            lead.y += rand(-0.04, 0.04);
            lead.z += rand(-0.05, 0.05);
            this.enemyBolt(e.pos, lead, 48, 7, 0.5);
            this.sfx?.play('repulsor', 0.25);
          }
          break;
        }
        case 'core': {
          e.core.rotation.y += dt * 1.4;
          e.core.rotation.x += dt * 0.6;
          e.rings[0].rotation.z += dt * 1.8;
          e.rings[1].rotation.y += dt * 2.2;
          const fl = 0.8 + 0.2 * Math.sin(e.t * 13) + 0.1 * Math.sin(e.t * 7.3);
          e.fires.forEach((f, i) => {
            f.scale.setScalar((7 + i * 1.5) * fl);
            f.material.opacity = 0.5 + 0.3 * Math.sin(e.t * 9 + i * 1.7);
            f.position.y = 12 + i * 1.8 + Math.sin(e.t * 3 + i) * 0.8;
          });
          e.light.intensity = 120 + 50 * fl;
          e.glow.material.opacity = 0.4 + 0.18 * fl;
          e.fireTimer -= dt;
          if (e.fireTimer <= 0) {
            const dist = e.pos.distanceTo(playerCenter);
            if (dist < 520) {
              e.fireTimer = 2.3;
              for (let k = -1; k <= 1; k++) {
                _v3.copy(playerCenter).sub(e.pos).normalize();
                _v3.applyAxisAngle(UP, k * 0.09);
                _v3.y += k * 0.03;
                const start = e.pos.clone();
                start.y += 0.4;
                this.enemyBolt(start, _v3, 42, 9, 0.55, 0xff7a30);
              }
            } else e.fireTimer = 0.5;
          }
          break;
        }
        case 'truck': {
          e.s += e.speed * dt;
          const p = this.loopPos(e.s, _tmp);
          e.group.position.set(p.x, 0.02, p.z);
          e.group.rotation.y = Math.atan2(p.dx, p.dz);
          e.pos.set(p.x, 2.4, p.z);
          e.beacon.material.opacity = 0.4 + 0.55 * Math.abs(Math.sin(e.t * 6));
          break;
        }
        case 'pylon': {
          e.orb.rotation.y += dt * 1.6;
          e.orb.position.y = 15.6 + Math.sin(e.t * 2.2) * 0.5;
          e.glow.position.y = e.orb.position.y;
          e.pos.y = e.orb.position.y;
          e.glow.material.opacity = 0.45 + 0.2 * Math.sin(e.t * 5);
          e.fireTimer -= dt;
          if (e.fireTimer <= 0) {
            const dist = e.pos.distanceTo(playerCenter);
            if (dist < 520) {
              e.fireTimer = 2.0;
              for (let k = -1; k <= 1; k += 2) {
                _v3.copy(playerCenter).sub(e.pos).normalize();
                _v3.applyAxisAngle(UP, k * 0.07);
                this.enemyBolt(e.pos.clone(), _v3, 44, 9, 0.55, 0xb07cff);
              }
            } else e.fireTimer = 0.5;
          }
          break;
        }
        case 'boss': {
          if (e.invulnerable) {
            e.shieldMat.opacity = 0.1 + 0.06 * Math.sin(e.t * 4);
            e.shieldWire.rotation.y += dt * 0.5;
            e.shieldWire.rotation.x += dt * 0.25;
          } else {
            e.shield.visible = false;
            e.shieldWire.visible = false;
          }
          if (!e.phase2 && e.hp < e.maxHp * 0.5) {
            e.phase2 = true;
            this.notify('TITAN OVERDRIVE — IT IS FASTER NOW', 'warn');
            this.sfx?.play('alarm');
          }
          // Orbit above the park
          const spd = e.phase2 ? 0.4 : 0.25;
          e.angle += dt * spd;
          const R = 72;
          const feetY = 150 + 10 * Math.sin(e.t * 0.7);
          e.group.position.set(Math.cos(e.angle) * R, feetY, Math.sin(e.angle) * R);
          e.group.lookAt(playerCenter.x, feetY + 11, playerCenter.z);
          e.pos.set(e.group.position.x, feetY + 12.5, e.group.position.z);
          e.eyeL.material.opacity = 0.7 + 0.3 * Math.sin(e.t * 8);
          e.chestGlow.scale.setScalar(11 + 3 * Math.sin(e.t * 6) + (e.phase2 ? 4 : 0));

          // Volley
          e.fireTimer -= dt;
          if (e.fireTimer <= 0 && !e.invulnerable) {
            e.fireTimer = e.phase2 ? 1.55 : 2.3;
            const n = e.phase2 ? 7 : 5;
            const origin = e.pos.clone();
            origin.y += 3;
            _v3.copy(playerCenter).addScaledVector(playerVel, 0.35).sub(origin).normalize();
            const spread = 0.16;
            for (let k = 0; k < n; k++) {
              const a = (k - (n - 1) / 2) * spread;
              const d = _v3.clone().applyAxisAngle(UP, a);
              this.enemyBolt(origin, d, 40, 12, 1.0, 0xff5a30);
            }
            this.sfx?.play('repulsor', 0.5);
          }
          // Homing missiles
          e.missileTimer -= dt;
          if (e.missileTimer <= 0 && !e.invulnerable) {
            e.missileTimer = e.phase2 ? 4.6 : 6.8;
            for (const sx of [-1, 1]) {
              const origin = e.pos.clone();
              origin.x += sx * 6;
              origin.y += 4;
              this.enemyMissile(origin, 20);
            }
            this.notify('INCOMING MISSILES — USE THE SHIELD', 'warn');
            this.sfx?.play('missile', 0.5);
          }
          break;
        }
        default:
          break;
      }
      // Hit flash
      if (e.flash > 0) {
        e.flash -= dt;
        const s = 1 + Math.max(0, e.flash) * 1.2;
        e.group.scale.setScalar(s);
      } else if (e.group.scale.x !== 1) {
        e.group.scale.setScalar(1);
      }
    }

    // --- Player bolts ---
    for (let i = this.playerBolts.length - 1; i >= 0; i--) {
      const b = this.playerBolts[i];
      b.life -= dt;
      b.pos.addScaledVector(b.vel, dt);
      let dead = b.life <= 0 || b.pos.y < -1;
      if (!dead) {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (b.pos.distanceToSquared(e.pos) < (e.radius + 1.4) ** 2) {
            this.hitEnemy(e, b.dmg, b.pos);
            this.spark(b.pos, e.invulnerable ? 0xb08cff : 0xffd080, 0.6);
            this.sfx?.play('hit', 0.35);
            dead = true;
            break;
          }
        }
      }
      if (!dead) {
        for (const c of this.world.colliders) {
          if (b.pos.x > c.minX && b.pos.x < c.maxX && b.pos.z > c.minZ && b.pos.z < c.maxZ && b.pos.y < c.topY) {
            this.spark(b.pos, 0xffd080, 0.5);
            dead = true;
            break;
          }
        }
      }
      if (dead) {
        this.scene.remove(b.mesh);
        this.playerBolts.splice(i, 1);
      }
    }

    // --- Player missiles ---
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;
      m.speed = Math.min(100, m.speed + 70 * dt);
      // Re-target if the locked enemy died
      if (m.target && !m.target.alive) m.target = this.nearestEnemy(m.pos, 260);
      if (!m.target) m.target = null;
      if (m.target) {
        _v1.copy(m.target.pos).sub(m.pos);
        const d = _v1.length();
        _v1.divideScalar(Math.max(0.001, d));
        const ang = m.dir.angleTo(_v1);
        if (ang > 0.0001) {
          const step = Math.min(ang, m.turn * dt);
          _v3.crossVectors(m.dir, _v1);
          if (_v3.lengthSq() > 1e-8) {
            _v3.normalize();
            m.dir.applyAxisAngle(_v3, step).normalize();
          }
        }
        if (d < m.target.radius + 4) {
          this.missileBlast(m.pos, m.dmg);
          this.scene.remove(m.mesh);
          this.missiles.splice(i, 1);
          continue;
        }
      } else {
        m.dir.y -= 0.25 * dt;
        m.dir.normalize();
      }
      m.pos.addScaledVector(m.dir, m.speed * dt);
      _q1.setFromUnitVectors(new THREE.Vector3(0, 0, 1), m.dir);
      m.mesh.quaternion.copy(_q1);
      let hitB = m.life <= 0 || m.pos.y < 0;
      if (!hitB) {
        for (const c of this.world.colliders) {
          if (m.pos.x > c.minX && m.pos.x < c.maxX && m.pos.z > c.minZ && m.pos.z < c.maxZ && m.pos.y < c.topY) {
            hitB = true;
            break;
          }
        }
      }
      if (hitB) {
        this.missileBlast(m.pos, m.dmg);
        this.scene.remove(m.mesh);
        this.missiles.splice(i, 1);
      }
    }

    // --- Enemy bolts ---
    for (let i = this.enemyBolts.length - 1; i >= 0; i--) {
      const b = this.enemyBolts[i];
      b.life -= dt;
      b.pos.addScaledVector(b.vel, dt);
      let dead = b.life <= 0 || b.pos.y < 0 || Math.abs(b.pos.x) > 900 || Math.abs(b.pos.z) > 1200;
      if (!dead && b.pos.distanceToSquared(playerCenter) < (1.5 + b.radius) ** 2) {
        this.hitPlayer(b.dmg, b.pos);
        this.spark(b.pos, 0xff8a50, 0.7);
        dead = true;
      }
      if (!dead && b.pos.y < 260) {
        for (const c of this.world.colliders) {
          if (b.pos.x > c.minX && b.pos.x < c.maxX && b.pos.z > c.minZ && b.pos.z < c.maxZ && b.pos.y < c.topY) {
            this.spark(b.pos, 0xff8a50, 0.45);
            dead = true;
            break;
          }
        }
      }
      if (dead) {
        this.scene.remove(b.mesh);
        this.enemyBolts.splice(i, 1);
      }
    }

    // --- Enemy homing missiles ---
    for (let i = this.enemyMissiles.length - 1; i >= 0; i--) {
      const m = this.enemyMissiles[i];
      m.life -= dt;
      _v1.copy(playerCenter).sub(m.pos);
      const d = _v1.length();
      _v1.divideScalar(Math.max(0.001, d));
      const ang = m.dir.angleTo(_v1);
      if (ang > 0.0001) {
        _v3.crossVectors(m.dir, _v1);
        if (_v3.lengthSq() > 1e-8) {
          _v3.normalize();
          m.dir.applyAxisAngle(_v3, Math.min(ang, m.turn * dt)).normalize();
        }
      }
      m.pos.addScaledVector(m.dir, m.speed * dt);
      _q1.setFromUnitVectors(new THREE.Vector3(0, 0, 1), m.dir);
      m.mesh.quaternion.copy(_q1);
      let dead = m.life <= 0 || m.pos.y < 0;
      if (!dead && d < 2.6) {
        this.hitPlayer(m.dmg, m.pos);
        this.explode(m.pos, 2.4, 0xff7a30);
        dead = true;
      }
      if (!dead) {
        for (const c of this.world.colliders) {
          if (m.pos.x > c.minX && m.pos.x < c.maxX && m.pos.z > c.minZ && m.pos.z < c.maxZ && m.pos.y < c.topY) {
            this.explode(m.pos, 2, 0xff8a40);
            dead = true;
            break;
          }
        }
      }
      if (dead) {
        this.scene.remove(m.mesh);
        this.enemyMissiles.splice(i, 1);
      }
    }

    // --- Explosions ---
    for (const ex of this.explosionPool) {
      if (!ex.active) continue;
      ex.t += dt;
      if (ex.t < 0) continue;
      ex.sp.visible = true;
      const k = ex.t / ex.dur;
      if (k >= 1) {
        ex.active = false;
        ex.sp.visible = false;
        continue;
      }
      const puff = 1 - (1 - k) * (1 - k);
      const maxScale = ex.size * (ex.core ? 14 : 9);
      ex.sp.scale.setScalar(Math.max(0.1, maxScale * (0.25 + 0.75 * puff)));
      ex.sp.material.opacity = (1 - k) * (ex.core ? 0.95 : 0.85);
    }

    // Remove dead entries from the list.
    if (this.enemies.some((e) => !e.alive)) this.enemies = this.enemies.filter((e) => e.alive);
  }

  nearestEnemy(pos, maxDist) {
    let best = null;
    let bd = maxDist * maxDist;
    for (const e of this.enemies) {
      if (!e.alive || e.invulnerable) continue;
      const d = e.pos.distanceToSquared(pos);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  missileBlast(pos, dmg) {
    this.explode(pos, 3.6, 0xffb050);
    this.explode(pos, 1.8, 0xfff0c0, 0.06);
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = e.pos.distanceTo(pos) - e.radius;
      if (d < 17) {
        const fall = d <= 0 ? 1 : 1 - (d / 17) * 0.45;
        this.hitEnemy(e, dmg * fall, e.pos);
      }
    }
    this.sfx?.play('explosion', 0.6);
  }
}

const _tmp = { x: 0, z: 0, dx: 0, dz: 0 };

// Ray vs axis-aligned building collider (top at topY, base at y=0). Returns distance or -1.
function raySlab(origin, dir, c, maxT) {
  let tmin = 0;
  let tmax = maxT;
  // X slab
  for (let axis = 0; axis < 3; axis++) {
    const o = axis === 0 ? origin.x : axis === 1 ? origin.y : origin.z;
    const d = axis === 0 ? dir.x : axis === 1 ? dir.y : dir.z;
    const mn = axis === 0 ? c.minX : axis === 1 ? 0 : c.minZ;
    const mx = axis === 0 ? c.maxX : axis === 1 ? c.topY : c.maxZ;
    if (Math.abs(d) < 1e-8) {
      if (o < mn || o > mx) return -1;
    } else {
      let t1 = (mn - o) / d;
      let t2 = (mx - o) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  return tmin > 0.001 ? tmin : -1;
}
