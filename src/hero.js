// The player's red-gold exo-suit: model, thruster flames, arc reactor and deflector shield.
import * as THREE from 'three';
import { makeModel, heroPalette, makeGlowSprite } from './assets.js';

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
    this.flameSeed = Math.random() * 10;
  }

  // World-space muzzle position for left (-1) or right (+1) palm repulsor.
  muzzle(side, out = new THREE.Vector3()) {
    const s = side < 0 ? -1 : 1;
    out.set(s * 0.5, 0.95, -0.55);
    return out.applyQuaternion(this.body.quaternion).add(this.group.position);
  }

  chest(out = new THREE.Vector3()) {
    out.set(0, 1.42, -0.35);
    return out.applyQuaternion(this.body.quaternion).add(this.group.position);
  }

  update(dt, s) {
    this.shadow.visible = !!s.grounded;
    // s: { grounded, fwd, strafe, vertical, boosting, firing:[l, r] left/right or null, shield, beam, time }
    const tiltP = s.grounded ? 0 : -0.62 * s.fwd - 0.12 * s.vertical * (s.fwd >= 0 ? 1 : -1);
    const tiltR = s.grounded ? 0 : -0.38 * s.strafe;
    const k = 1 - Math.exp(-6 * dt);
    this.pitch += (tiltP - this.pitch) * k;
    this.roll += (tiltR - this.roll) * k;
    this.body.rotation.x = this.pitch;
    this.body.rotation.z = this.roll;
    this.body.position.y = s.grounded ? Math.sin(s.time * 9) * 0.015 * Math.min(1, Math.hypot(s.fwd, s.strafe)) : Math.sin(s.time * 2.2) * 0.06;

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
    }

    // Repulsor palm glow
    for (let i = 0; i < 2; i++) {
      const want2 = s.firing[i] ? 1 : 0;
      this.palm[i] += (want2 - this.palm[i]) * (1 - Math.exp(-22 * dt));
      const g = this.palmGlows[i];
      g.material.opacity = this.palm[i] * 0.95;
      g.scale.setScalar(0.35 + this.palm[i] * 0.65);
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
  }
}
