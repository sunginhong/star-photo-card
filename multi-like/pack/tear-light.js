import * as THREE from 'three';

// 찢는 틈에서 새어 나오는 빛. 찢는 선(TearPath)을 따라가는 띠 두 겹이다.
//   core  : 카드 바로 앞에 놓인 밝은 띠. 은박에 가려지므로 벌어진 틈으로만 보인다 (안에 든 카드도 가려 준다)
//   bloom : 틈 둘레로 옅게 번지는 빛. 금빛으로 물드는 순간에만 크게 번쩍인다
// 은박의 찢긴 가장자리와 안쪽 면이 받는 빛은 pack-material.js 의 uGlow 가 맡는다. 색은 colorFor 로 맞춘다.
// 처음에는 누구나 흰빛이고, 스페셜 카드가 든 팩은 찢다 보면 금빛으로 물든다(gold 0→1).

const WHITE = new THREE.Color(0xfffaf0), GOLD = new THREE.Color(0xffb920);

const VERT = `
attribute vec2 aNormal;
attribute float aSide, aAlong;
uniform float uWidth, uLen;
varying float vSide, vTaper;
void main() {
  vTaper = smoothstep(0.0, 2.2, uLen - aAlong); // 찢김 끝으로 갈수록 가늘어진다
  vSide = aSide;
  vec3 p = position;
  p.xy += aNormal * aSide * uWidth * (0.2 + 0.8 * vTaper);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FRAG = `
uniform vec3 uColor, uHot;
uniform float uOpacity, uFalloff;
varying float vSide, vTaper;
void main() {
  float d = abs(vSide);
  vec3 c = mix(uHot, uColor, smoothstep(0.08, 0.6, d)); // 가운데가 가장 뜨겁다
  gl_FragColor = vec4(c, pow(1.0 - d, uFalloff) * uOpacity * (0.3 + 0.7 * vTaper));
  #include <colorspace_fragment>
}`;

export class TearLight {
  /** @param parent 팩(찢는 선과 같은 좌표계) · maxPoints 찢는 선의 최대 점 수 · z 카드 앞, 은박 앞면 뒤 */
  constructor(parent, maxPoints, z = 0.13) {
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

    const make = (falloff, opts) => {
      const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color() }, uHot: { value: new THREE.Color() },
          uWidth: { value: 1 }, uLen: { value: 0 }, uOpacity: { value: 0 }, uFalloff: { value: falloff },
        },
        vertexShader: VERT, fragmentShader: FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide, ...opts,
      }));
      mesh.frustumCulled = false; mesh.visible = false; mesh.position.z = z;
      parent.add(mesh);
      return mesh;
    };
    this.core = make(1.3, {});
    this.bloom = make(2.0, { depthTest: false }); // 밝은 화면 위에서도 빛의 색이 바래지 않게, 더하지 않고 덮어 그린다
    this.bloom.renderOrder = 5;
  }

  reset() { this.core.visible = this.bloom.visible = false; }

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
      for (let j = 0; j < 2; j++) {
        const v = i * 2 + j;
        this.pos[v * 3] = f[i * 3]; this.pos[v * 3 + 1] = f[i * 3 + 1]; this.pos[v * 3 + 2] = 0;
        this.nrm[v * 2] = -ty; this.nrm[v * 2 + 1] = tx;
        this.along[v] = f[i * 3 + 2];
      }
    }
    for (const name of ['position', 'aNormal', 'aAlong']) this.geo.attributes[name].needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);

    const set = (mesh, width, opacity, hot) => {
      const u = mesh.material.uniforms;
      u.uColor.value.copy(WHITE).lerp(GOLD, gold);
      u.uHot.value.copy(WHITE).lerp(GOLD, gold * hot);
      u.uWidth.value = width; u.uOpacity.value = opacity; u.uLen.value = tear.len;
      mesh.visible = true;
    };
    set(this.core, 0.9 + 2.2 * open, level, 0.12);
    set(this.bloom, (0.5 + 0.6 * open) * (1 + 1.6 * flare), level * Math.min(1, 0.55 + 0.45 * flare), 0.3);
  }
}
