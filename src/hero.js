// The player's red-gold exo-suit: model, thruster flames, arc reactor and deflector shield.
// The suit model has no skeleton, so limb motion is done with procedural vertex deformation.
import * as THREE from 'three';
import { makeModel, heroPalette, makeGlowSprite } from './assets.js';

// Pivots in model-local space (the model is centered at the origin, ~unit tall).
const SHOULDER_L = new THREE.Vector3(-0.20, 0.60, 0);
const SHOULDER_R = new THREE.Vector3(0.20, 0.60, 0);
const ELBOW_L = new THREE.Vector3(-0.26, 0.25, 0);
const ELBOW_R = new THREE.Vector3(0.26, 0.25, 0);
const HIP_L = new THREE.Vector3(-0.12, -0.12, 0);
const HIP_R = new THREE.Vector3(0.12, -0.12, 0);
const KNEE_L = new THREE.Vector3(-0.14, -0.55, 0);
const KNEE_R = new THREE.Vector3(0.14, -0.55, 0);

function rotX(x, y, z, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [x, y * c - z * s, y * s + z * c];
}
function rotZ(x, y, z, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [x * c - y * s, x * s + y * c, z];
}

export class Hero {
  constructor(asset) {
    this.group = new THREE.Group(); // world position (at the feet) + yaw
    this.body = new THREE.Group(); // flight tilt
    this.group.add(this.body);

    // Soft contact shadow on the ground so the suit reads as standing on a surface.
    const shTex = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const ctx = c.getContext('2d');
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(0,0,0,0.55)');
      g.addColorStop(0.6, 'rgba(0,0,0,0.18)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const shMat = new THREE.SpriteMaterial({ map: shTex, transparent: true, depthWrite: false, opacity: 0.5 });
    this.shadow = new THREE.Sprite(shMat);
    this.shadow.scale.set(2.2, 2.2, 1);
    this.shadow.position.set(0, 0.04, 0);
    this.shadow.rotation.x = -Math.PI / 2;
    this.group.add(this.shadow);

    // Model front is +Z by default. Turn it so the group's forward is -Z (camera yaw 0).
    this.model = makeModel(asset, { height: 2.08, recolor: heroPalette, envIntensity: 1.0, faceBack: true });
    this.body.add(this.model);

    // Procedural vertex deformation: the GLB has one mesh with no skeleton, so we
    // store the base positions and a per-vertex region label, then rotate limb
    // regions around approximate joints in update().
    this.deformEntries = [];
    this.model.traverse((o) => {
      if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
      const geo = o.geometry;
      const count = geo.attributes.position.count;
      const arr = geo.attributes.position.array;
      const base = new Float32Array(arr.length);
      base.set(arr);
      const region = new Uint8Array(count);
      for (let i = 0; i < count; i++) {
        const x = arr[i * 3], y = arr[i * 3 + 1];
        let r;
        if (y > 0.72) r = 1; // head / shoulder cap
        else if (y > 0.28) {
          if (x > 0.20) r = 3; // right upper arm
          else if (x < -0.20) r = 2; // left upper arm
          else r = 0; // chest
        } else if (y > -0.12) {
          if (x > 0.18) r = 5; // right lower arm / hand
          else if (x < -0.18) r = 4; // left lower arm / hand
          else r = 8; // waist
        } else if (y > -0.45) {
          if (x > 0.12) r = 7; // right thigh
          else if (x < -0.12) r = 6; // left thigh
          else r = 9; // crotch
        } else {
          if (x > 0.12) r = 11; // right calf / foot
          else if (x < -0.12) r = 10; // left calf / foot
          else r = 9;
        }
        region[i] = r;
      }
      this.deformEntries.push({ mesh: o, geo, base, region, count });
    });

    // Arc reactor on the chest.
    this.reactorMat = new THREE.MeshBasicMaterial({ color: 0xdff6ff });
    const reactor = new THREE.Mesh(new THREE.CircleGeometry(0.075, 24), this.reactorMat);
    reactor.position.set(0, 1.44, -0.205);
    reactor.rotation.y = Math.PI;
    this.body.add(reactor);
    this.reactorGlow = makeGlowSprite(0x9fe4ff, 0.55, 0.9);
    this.reactorGlow.position.set(0, 1.44, -0.26);
    this.body.add(this.reactorGlow);
    this.reactorLight = new THREE.PointLight(0xaee6ff, 2.2, 6, 2);
    this.reactorLight.position.set(0, 1.45, -0.5);
    this.body.add(this.reactorLight);

    // Eye slits glow (small sprites at the face).
    const eyeL = makeGlowSprite(0xfff3d0, 0.16, 0.85);
    eyeL.position.set(-0.062, 1.79, -0.2);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.062;
    this.body.add(eyeL, eyeR);

    // Boot thrusters.
    this.flames = [];
    const flameGeo = new THREE.ConeGeometry(0.13, 1, 12, 1, true);
    for (const sx of [-1, 1]) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffa63a,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const flame = new THREE.Mesh(flameGeo, mat);
      flame.position.set(sx * 0.17, -0.5, 0.03);
      const core = new THREE.Mesh(flameGeo, mat.clone());
      core.material.color.set(0xbfe9ff);
      core.material.opacity = 0.9;
      core.scale.set(0.45, 0.7, 0.45);
      core.position.y = 0.12;
      flame.add(core);
      const glow = makeGlowSprite(0xff9a3a, 0.9, 0.8);
      glow.position.y = 0.45;
      flame.add(glow);
      this.body.add(flame);
      this.flames.push(flame);
    }

    // Hand repulsor glow (lights up while firing).
    this.palmGlows = [];
    for (const sx of [-1, 1]) {
      const g = makeGlowSprite(0xcfefff, 0.5, 0);
      g.position.set(sx * 0.4, 1.0, -0.42);
      this.body.add(g);
      this.palmGlows.push(g);
    }

    // Muzzle flash rings for repulsor fire (additive, decays fast).
    this.muzzleFlashes = [];
    for (const sx of [-1, 1]) {
      const f = makeGlowSprite(0xffffff, 0.9, 0);
      f.position.set(sx * 0.42, 0.98, -0.55);
      this.body.add(f);
      this.muzzleFlashes.push(f);
    }
    // Repulsor charge rings on palms (appear while firing).
    this.repulsorRings = [];
    for (const sx of [-1, 1]) {
      const r = makeGlowSprite(0x9fe4ff, 1.2, 0);
      r.material.color.set(0x9fe4ff);
      r.position.set(sx * 0.42, 0.98, -0.55);
      this.body.add(r);
      this.repulsorRings.push(r);
    }

    // Deflector shield bubble.
    this.shieldMat = new THREE.MeshBasicMaterial({
      color: 0x66d9ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.75, 32, 20), this.shieldMat);
    this.shield.position.y = 1.05;
    this.shield.visible = false;
    this.group.add(this.shield);
    this.shieldWireMat = new THREE.MeshBasicMaterial({
      color: 0xaeeaff,
      wireframe: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shieldWire = new THREE.Mesh(new THREE.IcosahedronGeometry(1.78, 1), this.shieldWireMat);
    this.shieldWire.position.y = 1.05;
    this.shieldWire.visible = false;
    this.group.add(this.shieldWire);

    // State
    this.pitch = 0;
    this.roll = 0;
    this.thrust = 0;
    this.shieldAmt = 0;
    this.palm = [0, 0];
    this.beamGlow = 0;
    this.recoil = 0;
    this.prevFiring = [0, 0];
    this.flameSeed = Math.random() * 10;

    // Smoothed pose weights for vertex deformation.
    this.pose = { legTuck: 0, boost: 0, armL: 0, armR: 0, shield: 0, beam: 0 };
    this._angles = { aThighL: 0, aThighR: 0, aCalfL: 0, aCalfR: 0, aArmL: 0, aArmR: 0, aForeL: 0, aForeR: 0, sArmL: 0, sArmR: 0 };
  }

  // Body-space deformed palm position for left (-1) or right (+1) side.
  palmPos(side, out = new THREE.Vector3()) {
    const s = side < 0 ? -1 : 1;
    const a = this._angles;
    const shP = s < 0 ? SHOULDER_L : SHOULDER_R;
    const elP = s < 0 ? ELBOW_L : ELBOW_R;
    const aU = s < 0 ? a.aArmL : a.aArmR;
    const aF = s < 0 ? a.aForeL : a.aForeR;
    const aZ = s < 0 ? a.sArmL : a.sArmR;
    // Base palm point (lower-arm region anchor).
    let px = s * 0.42, py = 0.98, pz = -0.55;
    // Upper-arm transform.
    let v = rotX(px - shP.x, py - shP.y, pz - shP.z, aU);
    v = rotZ(v[0], v[1], v[2], aZ);
    px = v[0] + shP.x; py = v[1] + shP.y; pz = v[2] + shP.z;
    // Rotated elbow.
    let ev = rotX(elP.x - shP.x, elP.y - shP.y, elP.z - shP.z, aU);
    ev = rotZ(ev[0], ev[1], ev[2], aZ);
    const ex = ev[0] + shP.x, ey = ev[1] + shP.y, ez = ev[2] + shP.z;
    // Forearm transform around the rotated elbow.
    let fv = rotX(px - ex, py - ey, pz - ez, aF);
    out.set(fv[0] + ex, fv[1] + ey, fv[2] + ez);
    return out;
  }

  // World-space muzzle position for left (-1) or right (+1) palm repulsor.
  muzzle(side, out = new THREE.Vector3()) {
    this.palmPos(side, out);
    return out.applyQuaternion(this.body.quaternion).add(this.group.position);
  }

  chest(out = new THREE.Vector3()) {
    out.set(0, 1.42, -0.35);
    return out.applyQuaternion(this.body.quaternion).add(this.group.position);
  }

  update(dt, s) {
    this.shadow.visible = !!s.grounded;
    // s: { grounded, fwd, strafe, vertical, boosting, firing:[l, r] left/right or null, shield, beam, time }
    // Flexible action blending: flight pose + boost lean + firing recoil.
    const flying = !s.grounded;
    const moving = Math.hypot(s.fwd, s.strafe) > 0.05;
    const boostLean = s.boosting && flying ? -0.35 : 0;
    // Recoil impulse when a repulsor fires.
    for (let i = 0; i < 2; i++) {
      if (s.firing[i] > 0.5 && this.prevFiring[i] < 0.5) this.recoil = Math.min(0.18, this.recoil + 0.09);
      this.prevFiring[i] = s.firing[i];
    }
    this.recoil = Math.max(0, this.recoil - dt * 2.2);
    const tiltP = s.grounded
      ? (moving ? -0.06 * s.fwd : 0) - this.recoil
      : -0.62 * s.fwd - 0.12 * s.vertical * (s.fwd >= 0 ? 1 : -1) + boostLean - this.recoil;
    const tiltR = s.grounded ? 0 : -0.38 * s.strafe;
    const k = 1 - Math.exp(-6 * dt);
    this.pitch += (tiltP - this.pitch) * k;
    this.roll += (tiltR - this.roll) * k;
    this.body.rotation.x = this.pitch;
    this.body.rotation.z = this.roll;
    // Hover bob: stronger and slower while flying; gentle breathing on ground.
    const bobAmp = flying ? 0.09 : 0.018;
    const bobFreq = flying ? 2.2 : 1.6;
    const bob = Math.sin(s.time * bobFreq) * bobAmp * (flying ? 1 : (moving ? 1 : 0.4));
    this.body.position.y = bob;

    // Thrusters
    const want = s.grounded ? 0 : 0.55 + 0.35 * Math.max(0, s.vertical) + (s.boosting ? 0.75 : 0) + 0.25 * Math.abs(s.fwd);
    this.thrust += (want - this.thrust) * (1 - Math.exp(-9 * dt));
    this.flameSeed += dt * 38;
    for (let i = 0; i < 2; i++) {
      const f = this.flames[i];
      const flick = 0.86 + 0.14 * Math.sin(this.flameSeed + i * 2.3) + 0.06 * Math.sin(this.flameSeed * 2.7 + i);
      const len = Math.max(0.001, this.thrust * flick * (s.boosting ? 2.6 : 1.7));
      f.visible = this.thrust > 0.05;
      f.scale.set(0.75 + this.thrust * 0.5, len, 0.75 + this.thrust * 0.5);
      f.position.y = -0.02 - len * 0.5;
      f.material.opacity = 0.55 + 0.35 * this.thrust;
      // Boost shifts flame to blue-white.
      if (s.boosting) f.material.color.set(0xbfe9ff);
      else f.material.color.set(0xffa63a);
      const core = f.children[0];
      if (core && core.material) core.material.color.set(s.boosting ? 0xffffff : 0xbfe9ff);
    }

    // Repulsor palm glow + muzzle flash.
    for (let i = 0; i < 2; i++) {
      const want2 = s.firing[i] ? 1 : 0;
      this.palm[i] += (want2 - this.palm[i]) * (1 - Math.exp(-22 * dt));
      const g = this.palmGlows[i];
      g.material.opacity = this.palm[i] * 0.95;
      g.scale.setScalar(0.4 + this.palm[i] * 0.85);
      // Muzzle flash decays quickly.
      const mf = this.muzzleFlashes[i];
      const wantFlash = s.firing[i] ? 1 : 0;
      mf.material.opacity += (wantFlash * 0.9 - mf.material.opacity) * (1 - Math.exp(-40 * dt));
      if (wantFlash) mf.scale.setScalar(1.1 + this.palm[i] * 0.6);
      else mf.scale.setScalar(Math.max(0.3, mf.scale.x * 0.85));
      // Repulsor charge ring pulses while firing.
      const rr = this.repulsorRings[i];
      const wantRing = s.firing[i] ? 1 : 0;
      rr.material.opacity += (wantRing * 0.7 - rr.material.opacity) * (1 - Math.exp(-18 * dt));
      rr.scale.setScalar(0.9 + this.palm[i] * 0.5 + 0.15 * Math.sin(s.time * 12 + i));
    }

    // Reactor pulse: stronger while the Unibeam is active.
    this.beamGlow += ((s.beam ? 1 : 0) - this.beamGlow) * (1 - Math.exp(-10 * dt));
    const pulse = 0.85 + 0.15 * Math.sin(s.time * 5);
    this.reactorGlow.scale.setScalar(0.5 + 0.1 * pulse + this.beamGlow * 0.9);
    this.reactorGlow.material.opacity = 0.75 + this.beamGlow * 0.25;
    this.reactorLight.intensity = 2 + this.beamGlow * 14 * pulse;
    this.reactorMat.color.setHSL(0.55 - this.beamGlow * 0.05, 1, 0.82 + this.beamGlow * 0.15 * pulse);

    // Shield bubble
    this.shieldAmt += ((s.shield ? 1 : 0) - this.shieldAmt) * (1 - Math.exp(-12 * dt));
    const sa = this.shieldAmt;
    this.shield.visible = sa > 0.02;
    this.shieldWire.visible = sa > 0.02;
    this.shieldMat.opacity = sa * (0.1 + 0.06 * Math.sin(s.time * 14));
    this.shieldWireMat.opacity = sa * 0.22;
    const ss = 0.7 + sa * 0.3;
    this.shield.scale.setScalar(ss);
    this.shieldWire.scale.setScalar(ss);
    this.shieldWire.rotation.y += dt * 0.8;
    this.shieldWire.rotation.x += dt * 0.35;

    // ---- Procedural vertex deformation pose smoothing ----
    const legTuckTarget = flying ? (s.boosting ? 1 : 0.7) : 0;
    const boostTarget = (s.boosting && flying) ? 1 : 0;
    const armLTarget = Math.min(1, (s.firing[0] ? 1 : 0) + (s.beam ? 1 : 0));
    const armRTarget = Math.min(1, (s.firing[1] ? 1 : 0) + (s.beam ? 1 : 0));
    const shieldTarget = s.shield ? 1 : 0;
    const beamTarget = s.beam ? 1 : 0;
    const pk = 1 - Math.exp(-8 * dt);
    const pkArm = 1 - Math.exp(-18 * dt);
    this.pose.legTuck += (legTuckTarget - this.pose.legTuck) * pk;
    this.pose.boost += (boostTarget - this.pose.boost) * pk;
    this.pose.armL += (armLTarget - this.pose.armL) * pkArm;
    this.pose.armR += (armRTarget - this.pose.armR) * pkArm;
    this.pose.shield += (shieldTarget - this.pose.shield) * pk;
    this.pose.beam += (beamTarget - this.pose.beam) * pk;

    const lt = this.pose.legTuck;
    const bo = this.pose.boost;
    const a = this._angles;
    a.aThighL = lt * 0.85 + bo * 0.35 + (flying ? 0 : (moving ? Math.sin(s.time * 8) * 0.18 : 0));
    a.aThighR = lt * 0.85 + bo * 0.35 + (flying ? 0 : (moving ? Math.sin(s.time * 8 + Math.PI) * 0.18 : 0));
    a.aCalfL = lt * 1.0 + bo * 0.25;
    a.aCalfR = lt * 1.0 + bo * 0.25;
    // Firing raises the arm up towards the front; the flying/boost lean is dropped
    // while firing so the hand can reach full extension.
    const firingL = !!(s.firing && s.firing[0] > 0.1);
    const firingR = !!(s.firing && s.firing[1] > 0.1);
    const sh = this.pose.shield;
    const bm = this.pose.beam;
    const walkSwing = (!flying && moving) ? Math.sin(s.time * 8) * 0.35 : 0;
    a.aArmL = (firingL ? this.pose.armL * 1.55 : 0) + (bm > 0.1 ? bm * 0.9 : 0) + (flying && !firingL && bm < 0.1 ? -0.2 : 0) + (s.boosting ? -0.35 : 0) + (!firingL && !flying ? walkSwing : 0);
    a.aArmR = (firingR ? this.pose.armR * 1.55 : 0) + (bm > 0.1 ? bm * 0.9 : 0) + (flying && !firingR && bm < 0.1 ? -0.2 : 0) + (s.boosting ? -0.35 : 0) - (!firingR && !flying ? walkSwing : 0);
    a.aForeL = (firingL ? this.pose.armL * 0.15 : 0) + (bm > 0.1 ? bm * 0.4 : 0) + (!firingL && !flying && moving ? Math.sin(s.time * 8 + 0.6) * 0.12 : 0);
    a.aForeR = (firingR ? this.pose.armR * 0.15 : 0) + (bm > 0.1 ? bm * 0.4 : 0) - (!firingR && !flying && moving ? Math.sin(s.time * 8 + 0.6) * 0.12 : 0);
    // Shield spreads arms out to the sides.
    a.sArmL = -sh * 1.1;
    a.sArmR = sh * 1.1;

    this.applyDeformation();

    // Move palm glows, muzzle flashes and charge rings to the deformed hand.
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const pp = (this._palmVecs ? this._palmVecs[i] : null) || (this._palmVecs = [new THREE.Vector3(), new THREE.Vector3()])[i];
      this.palmPos(side, pp);
      this.palmGlows[i].position.copy(pp);
      this.muzzleFlashes[i].position.copy(pp);
      this.repulsorRings[i].position.copy(pp);
    }
  }

  applyDeformation() {
    const a = this._angles;
    for (const e of this.deformEntries) {
      const pos = e.geo.attributes.position;
      const arr = pos.array;
      for (let i = 0; i < e.count; i++) {
        const bx = e.base[i * 3], by = e.base[i * 3 + 1], bz = e.base[i * 3 + 2];
        const r = e.region[i];
        let x = bx, y = by, z = bz;

        if (r === 2 || r === 3) {
          const side = r === 2 ? -1 : 1;
          const shP = side < 0 ? SHOULDER_L : SHOULDER_R;
          const aU = side < 0 ? a.aArmL : a.aArmR;
          const aZ = side < 0 ? a.sArmL : a.sArmR;
          let v = rotX(x - shP.x, y - shP.y, z - shP.z, aU);
          v = rotZ(v[0], v[1], v[2], aZ);
          x = v[0] + shP.x; y = v[1] + shP.y; z = v[2] + shP.z;
        } else if (r === 4 || r === 5) {
          const side = r === 4 ? -1 : 1;
          const shP = side < 0 ? SHOULDER_L : SHOULDER_R;
          const elP = side < 0 ? ELBOW_L : ELBOW_R;
          const aU = side < 0 ? a.aArmL : a.aArmR;
          const aF = side < 0 ? a.aForeL : a.aForeR;
          const aZ = side < 0 ? a.sArmL : a.sArmR;
          // Vertices near the elbow/top of the lower arm follow only the
          // shoulder rotation, so the seam with the upper arm stays closed.
          const nearElbow = by > 0.22;
          // upper-arm transform on the point
          let v = rotX(x - shP.x, y - shP.y, z - shP.z, aU);
          v = rotZ(v[0], v[1], v[2], aZ);
          const px = v[0] + shP.x, py = v[1] + shP.y, pz = v[2] + shP.z;
          if (nearElbow) {
            x = px; y = py; z = pz;
          } else {
            // rotated elbow
            let ev = rotX(elP.x - shP.x, elP.y - shP.y, elP.z - shP.z, aU);
            ev = rotZ(ev[0], ev[1], ev[2], aZ);
            const ex = ev[0] + shP.x, ey = ev[1] + shP.y, ez = ev[2] + shP.z;
            // forearm rotation around rotated elbow
            let fv = rotX(px - ex, py - ey, pz - ez, aF);
            x = fv[0] + ex; y = fv[1] + ey; z = fv[2] + ez;
          }
        } else if (r === 6 || r === 7) {
          const side = r === 6 ? -1 : 1;
          const hipP = side < 0 ? HIP_L : HIP_R;
          const aT = side < 0 ? a.aThighL : a.aThighR;
          const v = rotX(x - hipP.x, y - hipP.y, z - hipP.z, aT);
          x = v[0] + hipP.x; y = v[1] + hipP.y; z = v[2] + hipP.z;
        } else if (r === 10 || r === 11) {
          const side = r === 10 ? -1 : 1;
          const hipP = side < 0 ? HIP_L : HIP_R;
          const kneeP = side < 0 ? KNEE_L : KNEE_R;
          const aT = side < 0 ? a.aThighL : a.aThighR;
          const aC = side < 0 ? a.aCalfL : a.aCalfR;
          let v = rotX(x - hipP.x, y - hipP.y, z - hipP.z, aT);
          const px = v[0] + hipP.x, py = v[1] + hipP.y, pz = v[2] + hipP.z;
          let kv = rotX(kneeP.x - hipP.x, kneeP.y - hipP.y, kneeP.z - hipP.z, aT);
          const kx = kv[0] + hipP.x, ky = kv[1] + hipP.y, kz = kv[2] + hipP.z;
          let cv = rotX(px - kx, py - ky, pz - kz, aC);
          x = cv[0] + kx; y = cv[1] + ky; z = cv[2] + kz;
        }

        arr[i * 3] = x;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = z;
      }
      pos.needsUpdate = true;
      // Vertex normals are not recomputed per frame: that cost ~7 ms/frame on
      // the target hardware. Stale base normals are close enough for the lit
      // armor material during these small limb motions.
    }
  }
}