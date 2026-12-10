import * as THREE from 'three';

// 찢는 틈에서 새어 나오는 빛. 찢는 선(TearPath)을 따라가는 띠 두 겹이다.
//   core  : 봉투 속의 밝은 띠. 은박 뒤에 있고 팩 테두리 밖으로는 나가지 않으므로,
//           은박이 벌어져 속이 드러난 자리에서만 보인다 (안에 든 카드도 가려 준다).
//           은박은 위아래 압착부와 옆 가장자리에서 납작해지므로(두께 0.006) 띠는 한가운데(z 0)에 두고,
//           카드가 그 앞을 가리는 자리에만 카드 바로 앞(z 0.08)에 한 겹(overCard)을 더 둔다
//   bloom : 금빛으로 물드는 순간에만 잠깐 번쩍이는 빛. 평소에는 보이지 않는다
// 은박의 찢긴 가장자리와 안쪽 면이 받는 빛은 pack-material.js 의 uGlow 가 맡는다. 색은 colorFor 로 맞춘다.
// 처음에는 누구나 흰빛이고, 스페셜 카드가 든 팩은 찢다 보면 금빛으로 물든다(gold 0→1).

// 밝은 화면 위에서도 빛으로 읽히도록, 평소 빛은 살짝 푸른 흰색이다 (금빛과도 차고 따뜻한 차이로 갈린다)
const WHITE = new THREE.Color(0xd4f3ff), GOLD = new THREE.Color(0xffb41a);

const VERT = `
attribute vec2 aNormal;
attribute float aSide, aAlong;
uniform float uWidth, uLen;
varying float vSide, vTaper;
varying vec2 vPos;
void main() {
  vTaper = smoothstep(0.0, 2.2, uLen - aAlong); // 찢김 끝으로 갈수록 가늘어진다
  vSide = aSide;
  vec3 p = position;
  p.xy += aNormal * aSide * uWidth * (0.2 + 0.8 * vTaper);
  vPos = p.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FRAG = `
uniform vec3 uColor, uHot;
uniform float uOpacity, uFalloff, uClip;
uniform vec2 uHalf, uSoft;
varying float vSide, vTaper;
varying vec2 vPos;
void main() {
  float d = abs(vSide);
  // 팩 테두리 안쪽에서만 보인다: 빛은 봉투 속에 있고, 봉투 밖 허공에 떠 있지 않는다
  vec2 edge = smoothstep(vec2(uSoft.x), vec2(uSoft.y), uHalf - abs(vPos));
  float inside = mix(1.0, edge.x * edge.y, uClip);
  vec3 c = mix(uHot, uColor, smoothstep(0.0, 0.3, d)); // 찢긴 선 바로 위가 가장 뜨겁다
  gl_FragColor = vec4(c, pow(1.0 - d, uFalloff) * uOpacity * (0.3 + 0.7 * vTaper) * inside);
  #include <colorspace_fragment>
}`;

export class TearLight {
  /** @param parent 팩(찢는 선과 같은 좌표계) · maxPoints 찢는 선의 최대 점 수 · halfW·halfH 팩의 절반 크기 · cardHalfW·cardHalfH 안에 든 카드의 절반 크기 */
  constructor(parent, maxPoints, { halfW, halfH, cardHalfW, cardHalfH }) {
    const n = maxPoints;
    this.pos = new Float32Array(n * 6);
    this.nrm = new Float32Array(n * 4);
    this.along = new Float32Array(n * 2);
    const side = new Float32Array(n * 2), index = [];
    for (let i = 0; i < n; i++) { side[i * 2] = -1; side[i * 2 + 1] = 1; }
    for (let i = 0; i < n - 1; i++) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const geo = (this.geo = new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aNormal', new THREE.BufferAttribute(this.nrm, 2));
    geo.setAttribute('aAlong', new THREE.BufferAttribute(this.along, 1));
    geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    geo.setIndex(index);
    geo.setDrawRange(0, 0);

    const make = (falloff, { z, half = [halfW, halfH], soft = [0, 0], clip = 1 }, opts) => {
      const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color() }, uHot: { value: new THREE.Color() },
          uWidth: { value: 1 }, uLen: { value: 0 }, uOpacity: { value: 0 }, uFalloff: { value: falloff },
          uHalf: { value: new THREE.Vector2(...half) }, uSoft: { value: new THREE.Vector2(...soft) }, uClip: { value: clip },
        },
        vertexShader: VERT, fragmentShader: FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide, ...opts,
      }));
      mesh.frustumCulled = false; mesh.visible = false; mesh.position.z = z;
      parent.add(mesh);
      return mesh;
    };
    this.core = make(0.9, { z: 0, soft: [0.06, 0.3] }, {});
    this.overCard = make(0.9, { z: 0.08, half: [cardHalfW, cardHalfH], soft: [0, 0.02] }, {});
    this.bloom = make(2.0, { z: 0.3, clip: 0 }, { depthTest: false });
    this.bloom.renderOrder = 5;
  }

  reset() { this.core.visible = this.overCard.visible = this.bloom.visible = false; }

  /** 지금 빛의 색 (gold 0 흰빛 ~ 1 금빛) */
  static colorFor(gold, out = new THREE.Color()) { return out.copy(WHITE).lerp(GOLD, gold); }

  /**
   * @param tear   TearPath
   * @param level  0~1 전체 밝기
   * @param open   0~1 틈이 벌어진 정도
   * @param gold   0~1 금빛으로 물든 정도
   * @param flare  0~1 물드는 순간의 번쩍임
   */
  update(tear, { level, open, gold = 0, flare = 0 }) {
    const n = tear.count, f = tear.flat;
    if (n < 2 || level < 0.004) return this.reset();
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3;
      let tx = f[b] - f[a], ty = f[b + 1] - f[a + 1];
      const k = Math.hypot(tx, ty) || 1; tx /= k; ty /= k;
      // 시작점은 가장자리 밖으로 길게 빼 둔다. 띠의 잘린 끝이 팩 안에서 보이지 않게
      const back = i === 0 ? 3 : 0, px = f[i * 3] - tx * back, py = f[i * 3 + 1] - ty * back;
      for (let j = 0; j < 2; j++) {
        const v = i * 2 + j;
        this.pos[v * 3] = px; this.pos[v * 3 + 1] = py; this.pos[v * 3 + 2] = 0;
        this.nrm[v * 2] = -ty; this.nrm[v * 2 + 1] = tx;
        this.along[v] = f[i * 3 + 2];
      }
    }
    for (const name of ['position', 'aNormal', 'aAlong']) this.geo.attributes[name].needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);

    const set = (mesh, width, opacity, hot) => {
      const u = mesh.material.uniforms;
      u.uColor.value.copy(WHITE).lerp(GOLD, gold);
      u.uHot.value.set(0xffffff).lerp(GOLD, gold * hot);
      u.uWidth.value = width; u.uOpacity.value = opacity; u.uLen.value = tear.len;
      mesh.visible = true;
    };
    set(this.core, 1.2 + 2.4 * open, level, 0.45);
    set(this.overCard, 1.2 + 2.4 * open, level, 0.45);
    if (flare > 0.02) set(this.bloom, 0.8 + 2.2 * flare, level * 0.7 * flare, 0.3); else this.bloom.visible = false;
  }
}
