import * as THREE from 'three';

// 팩·카드 주변에 늘 떠 있는 것들: 반짝이 입자, 뒤에 깔리는 부드러운 그림자, "여기를 뜯어주세요" 안내

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ───────── 반짝이 입자 ─────────
const starTex = () => canvasTexture(128, 128, (ctx) => {
  ctx.translate(64, 64);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 60);
  g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.35, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(-64, -64, 128, 128);
  ctx.fillStyle = '#fff'; // 네 갈래 별
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 4) * i, r = i % 2 ? 9 : 58;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath(); ctx.fill();
});

const SPARK_COLORS = [0xffffff, 0xffffff, 0x78ead7, 0xffe66d]; // 흰색 · 민트 · 노랑 (프로토타입 팔레트에 맞춤)

export class Sparkles {
  /** @param count 입자 수 */
  constructor(scene, count = 22) {
    const map = starTex();
    this.items = [];
    for (let i = 0; i < count; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map, color: SPARK_COLORS[i % SPARK_COLORS.length], transparent: true, opacity: 0, depthWrite: false,
      }));
      s.visible = false;
      scene.add(s);
      this.items.push({ s, age: 0, life: 0, size: 0, wait: Math.random() * 1.6 });
    }
  }

  /**
   * @param level   0~1 전체 세기 (0 이면 새로 생기지 않고 사라진다)
   * @param hole    {hw, hh} 가운데 물체의 절반 크기. 그 위에는 생기지 않는다
   */
  update(dt, camera, level, hole) {
    const dist = camera.position.length();
    const halfH = dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), halfW = halfH * camera.aspect;
    for (const it of this.items) {
      if (it.age >= it.life) { // 쉬는 중 → 때가 되면 새 자리에 다시 생긴다
        it.s.visible = false;
        if (level < 0.05) continue;
        if ((it.wait -= dt) > 0) continue;
        let x = 0, y = 0;
        for (let k = 0; k < 8; k++) { // 물체 위는 피한다
          x = (Math.random() * 2 - 1) * halfW * 0.95; y = (Math.random() * 2 - 1) * halfH * 0.9;
          if (Math.abs(x) > hole.hw - 0.4 || Math.abs(y) > hole.hh - 0.6) break;
        }
        it.s.position.set(x, y, Math.random() * 2 - 0.5);
        it.age = 0; it.life = 1.4 + Math.random() * 1.8; it.size = 0.35 + Math.random() * 0.55;
        it.s.material.rotation = Math.random() * Math.PI;
        it.wait = Math.random() * 1.2;
      }
      it.age += dt;
      const p = Math.min(1, it.age / it.life), pulse = Math.sin(Math.PI * p);
      it.s.visible = true;
      it.s.material.opacity = pulse * level;
      it.s.scale.setScalar(it.size * (0.5 + 0.5 * pulse));
      it.s.position.y += 0.35 * dt;
      it.s.material.rotation += 0.6 * dt;
    }
  }
}

// ───────── 뒤에 깔리는 그림자 ─────────
export function createShadow(scene) {
  const map = canvasTexture(256, 256, (ctx) => {
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    [[0, 0.55], [0.45, 0.42], [0.7, 0.18], [0.88, 0.05], [1, 0]].forEach(([stop, a]) => g.addColorStop(stop, `rgba(20,8,40,${a})`));
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, opacity: 0, depthWrite: false }));
  s.renderOrder = -1;
  scene.add(s);
  return s;
}

// ───────── "여기를 뜯어주세요" 안내 ─────────
export class TearGuide {
  /** 팩 그룹에 붙인다. halfW·halfH: 팩 절반 크기, lineY: 점선 높이(압착부 경계) */
  constructor(parent, { halfW, halfH, lineY, text = '여기를 뜯어주세요' }) {
    const mat = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false });
    const plane = (w, h, map) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat(map)); m.renderOrder = 20; return m; };
    this.group = new THREE.Group();
    this.halfW = halfW; this.lineY = lineY;

    // 말풍선: 팩 위쪽 바깥에서 점선을 가리킨다
    this.label = plane(5.2, 1.3, canvasTexture(832, 208, (ctx, w, h) => {
      const ph = 150, r = ph / 2;
      ctx.fillStyle = '#0f0f0f';
      ctx.beginPath(); ctx.roundRect(8, 8, w - 16, ph, r); ctx.fill();
      ctx.beginPath(); ctx.moveTo(w / 2 - 26, ph + 4); ctx.lineTo(w / 2 + 26, ph + 4); ctx.lineTo(w / 2, h - 6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '700 72px -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, w / 2, 8 + ph / 2 + 4);
    }));
    this.labelY = halfH + 0.95;
    this.label.position.set(0, this.labelY, 0.4);

    // 점선: 뜯는 자리. 점선 자체가 오른쪽으로 흘러가고, 오른쪽 끝에 같은 굵기의 꺾쇠가 붙어 한 줄의 화살표가 된다
    const PERIOD = 126, DASHES = 7;                       // 점선 한 칸(px)과 칸 수
    const stroke = (ctx, draw) => {                       // 점선·꺾쇠 공통 획: 어두운 테두리 위에 흰 선
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(15,15,15,0.6)'; ctx.lineWidth = 34; draw(); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 18; draw(); ctx.stroke();
    };
    const lineTex = canvasTexture(PERIOD * DASHES, 80, (ctx, w, h) => {
      stroke(ctx, () => {
        ctx.beginPath();
        for (let i = 0; i < DASHES; i++) { ctx.moveTo(i * PERIOD + 31, h / 2); ctx.lineTo(i * PERIOD + 95, h / 2); }
      });
    });
    lineTex.wrapS = THREE.RepeatWrapping; // 흘러가도 이음매가 없게
    const lineW = halfW * 2 - 1.35;
    this.line = plane(lineW, 0.5, lineTex);
    this.line.position.set(-0.35, lineY, 0.35);
    // 양 끝에서 점선이 뚝 잘리지 않고 스며들듯 나타났다 사라지게 한다 (흐르는 무늬와 따로 고정된 투명도 띠)
    this.line.material.alphaMap = canvasTexture(256, 4, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, '#000'); g.addColorStop(0.14, '#fff'); g.addColorStop(0.9, '#fff'); g.addColorStop(1, '#000');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    });
    this.head = plane(0.8, 0.8, canvasTexture(128, 128, (ctx) => {
      stroke(ctx, () => { ctx.beginPath(); ctx.moveTo(40, 26); ctx.lineTo(86, 64); ctx.lineTo(40, 102); });
    }));
    this.headX = halfW - 0.62;
    this.head.position.set(this.headX, lineY, 0.36);

    this.group.add(this.line, this.label, this.head);
    this.group.visible = false;
    parent.add(this.group);
    this.level = 0; this.t = 0;
  }

  reset() { this.level = 0; this.t = 0; this.group.visible = false; }

  /** @param show 보여 줄지 (밀봉 상태이고 아직 손대지 않았을 때) */
  update(dt, show) {
    this.level += ((show ? 1 : 0) - this.level) * Math.min(1, dt * (show ? 4 : 14));
    this.group.visible = this.level > 0.01;
    if (!this.group.visible) return;
    const t = (this.t += dt), a = this.level;
    this.label.material.opacity = a;
    this.label.position.y = this.labelY + Math.sin(t * 3.2) * 0.07; // 까딱까딱
    this.line.material.opacity = a * 0.95;

    // 점선은 0.55초에 한 칸씩 오른쪽으로 흐르고, 꺾쇠는 같은 박자로 살짝 앞으로 내밀었다 돌아온다
    const beat = (t / 0.55) % 1;
    this.line.material.map.offset.x = -beat / 7;
    this.head.position.x = this.headX + 0.12 * Math.sin(Math.PI * beat) ** 2;
    this.head.material.opacity = a;
  }
}
