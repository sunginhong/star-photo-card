import * as THREE from 'three';

// 카드 등장 효과: 번쩍임(flash), 뒤쪽 후광(halo), 흩어지는 반짝이(sparks)

function radialTexture(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const glowTex = () => radialTexture((ctx) => {
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  [[0, 1], [0.12, 0.7], [0.3, 0.3], [0.5, 0.12], [0.7, 0.04], [0.88, 0.01], [1, 0]]
    .forEach(([stop, a]) => g.addColorStop(stop, `rgba(${Math.round(255 - 70 * stop)},${Math.round(245 - 90 * stop)},255,${a})`));
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
});

const raysTex = () => radialTexture((ctx) => {
  ctx.translate(128, 128);
  for (let i = 0; i < 16; i++) {
    ctx.rotate((Math.PI * 2) / 16);
    const g = ctx.createLinearGradient(0, 0, 0, -128);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    const w = i % 2 ? 5 : 11;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-w, -128); ctx.lineTo(w, -128); ctx.closePath(); ctx.fill();
  }
});

const sparkTex = () => radialTexture((ctx) => {
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#fff';
  ctx.fillRect(126, 20, 4, 216); ctx.fillRect(20, 126, 216, 4);
});

export class RevealFx {
  /** @param haloRest 등장이 끝난 뒤에도 카드 뒤에 남는 후광의 세기 (밝은 화면 위에 띄울 때는 0) */
  constructor(scene, { haloRest = 0.18 } = {}) {
    this.haloRest = haloRest;
    const sprite = (map, opts = {}) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, ...opts,
      }));
      s.visible = false; scene.add(s); return s;
    };
    this.halo = sprite(glowTex());                                   // 카드 뒤에 남는 은은한 빛
    this.rays = sprite(raysTex());                                   // 등장 순간 퍼지는 빛줄기
    this.flash = sprite(glowTex(), { depthTest: false });            // 화면을 덮는 순간 번쩍임
    this.flash.renderOrder = 10;

    this.count = 160;
    this.pos = new Float32Array(this.count * 3);
    this.vel = new Float32Array(this.count * 3);
    const col = new Float32Array(this.count * 3);
    const color = new THREE.Color();
    for (let i = 0; i < this.count; i++) {
      color.setHSL(Math.random(), 0.9, 0.75);
      col.set([color.r, color.g, color.b], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.sparks = new THREE.Points(geo, new THREE.PointsMaterial({
      map: sparkTex(), size: 0.7, sizeAttenuation: true, vertexColors: true,
      transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.sparks.frustumCulled = false;
    this.sparks.visible = false;
    scene.add(this.sparks);

    this.t = -1;
  }

  /** 등장 효과의 색조: 스페셜 카드는 금빛, 아니면 무지갯빛 */
  setGold(gold) {
    const col = this.sparks.geometry.attributes.color, color = new THREE.Color();
    for (let i = 0; i < this.count; i++) {
      if (gold) color.setHSL(0.09 + Math.random() * 0.06, 1, 0.6 + Math.random() * 0.25); else color.setHSL(Math.random(), 0.9, 0.75);
      col.setXYZ(i, color.r, color.g, color.b);
    }
    col.needsUpdate = true;
    for (const o of [this.halo, this.rays, this.flash]) o.material.color.set(gold ? 0xffd27a : 0xffffff);
  }

  reset() {
    this.t = -1;
    for (const o of [this.halo, this.rays, this.flash, this.sparks]) { o.visible = false; o.material.opacity = 0; }
  }

  burst() {
    this.t = 0;
    for (const o of [this.halo, this.rays, this.flash, this.sparks]) o.visible = true;
    for (let i = 0; i < this.count; i++) {
      const a = Math.random() * Math.PI * 2, sp = 5 + Math.random() * 20;
      this.pos.set([(Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6, 0.3], i * 3);
      this.vel.set([Math.cos(a) * sp, Math.sin(a) * sp + 4, (Math.random() - 0.3) * 10], i * 3);
    }
  }

  update(dt, camera) {
    if (this.t < 0) return;
    const t = (this.t += dt);

    // 후광과 빛줄기는 카드 뒤(카메라 반대편)에 둔다
    const back = camera.position.clone().normalize().multiplyScalar(-2.5);
    this.halo.position.copy(back);
    this.rays.position.copy(back);

    const fl = Math.max(0, 1 - t / 0.5);
    this.flash.material.opacity = fl * fl;
    this.flash.scale.setScalar(10 + t * 90);
    this.flash.visible = fl > 0;

    this.halo.material.opacity = this.haloRest + 0.7 * Math.exp(-t * 1.6);
    this.halo.scale.setScalar(26);

    this.rays.material.opacity = Math.min(1, t * 6) * Math.exp(-t * 1.3) * 0.85;
    this.rays.scale.setScalar(16 + 30 * (1 - Math.exp(-t * 3)));
    this.rays.material.rotation = 0.4 * (1 - Math.exp(-t * 1.2));

    const life = Math.max(0, 1 - t / 1.8);
    this.sparks.material.opacity = life;
    this.sparks.visible = life > 0;
    if (life > 0) {
      const drag = Math.exp(-2.2 * dt);
      for (let i = 0; i < this.count * 3; i += 3) {
        this.vel[i] *= drag; this.vel[i + 1] = this.vel[i + 1] * drag - 14 * dt; this.vel[i + 2] *= drag;
        this.pos[i] += this.vel[i] * dt; this.pos[i + 1] += this.vel[i + 1] * dt; this.pos[i + 2] += this.vel[i + 2] * dt;
      }
      this.sparks.geometry.attributes.position.needsUpdate = true;
    }
  }
}
