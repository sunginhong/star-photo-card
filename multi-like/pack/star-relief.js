// 사진찍기의 입체 인물: 배경 없는 인물 사진을 깊이 맵대로 솟은 얕은 부조(면)에 투영해 그린다.
// 돌리면 얼굴·몸 가운데가 가장자리보다 앞에 있어 실제로 겹쳐 보이는 정도가 달라진다.
// 화면에 직접 붙이지 않고, 여기서 그린 캔버스를 사진찍기의 2D 캔버스에 얹어 쓴다.
import * as THREE from 'three';

export const RELIEF_MARGIN = 0.14; // 돌렸을 때 삐져나올 여백 (인물 크기의 배수, 한쪽)
const FOV = 20;
const HEIGHT_PX = 1024;            // 인물 키에 해당하는 렌더 해상도
const RELIEF = 0.17;               // 가장 솟은 곳의 높이 (인물 키의 배수)

const VERT = /* glsl */`
uniform sampler2D uDepth;
uniform float uRelief;
varying vec2 vUv;
// 깊이 맵에서 인물 안쪽은 0.5~1 이다. 윤곽(0.5)을 바닥으로 삼아야 윤곽선이 뒤로 늘어지지 않는다
float height(vec2 uv) { return clamp(texture2D(uDepth, uv).r - 0.5, 0.0, 0.5) * 2.0 * uRelief; }
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, height(uv), 1.0);
}`;

const FRAG = /* glsl */`
uniform sampler2D uMap;
uniform sampler2D uDepth;
uniform float uRelief;
uniform vec2 uTexel; // 깊이 맵 한 칸
uniform vec2 uSize;  // 면의 가로·세로
uniform mat3 normalMatrix; // three 가 채워 준다 (조각 셰이더에는 직접 선언해야 한다)
varying vec2 vUv;
float height(vec2 uv) { return clamp(texture2D(uDepth, uv).r - 0.5, 0.0, 0.5) * 2.0 * uRelief; }
void main() {
  vec4 c = texture2D(uMap, vUv);
  if (c.a < 0.02) discard;
  // 솟은 면의 기울기로 아주 옅은 명암을 준다. 돌리면 빛 받는 쪽이 바뀌어 덩어리감이 산다
  // 깊이 맵은 256단계라 좁게 재면 등고선 같은 줄이 생긴다. 넓은 간격 두 가지로 재서 평균한다
  vec2 e = uTexel * 7.0, f = uTexel * 13.0;
  float sx = 0.5 * ((height(vUv + vec2(e.x, 0.0)) - height(vUv - vec2(e.x, 0.0))) / (2.0 * e.x)
                  + (height(vUv + vec2(f.x, 0.0)) - height(vUv - vec2(f.x, 0.0))) / (2.0 * f.x)) / uSize.x;
  float sy = 0.5 * ((height(vUv + vec2(0.0, e.y)) - height(vUv - vec2(0.0, e.y))) / (2.0 * e.y)
                  + (height(vUv + vec2(0.0, f.y)) - height(vUv - vec2(0.0, f.y))) / (2.0 * f.y)) / uSize.y;
  vec3 n = normalize(normalMatrix * normalize(vec3(-sx, -sy, 1.0)));
  const vec3 L = vec3(-0.35, 0.42, 0.84);
  float lit = clamp(1.0 + 0.32 * (dot(n, L) - L.z), 0.86, 1.1);
  gl_FragColor = vec4(c.rgb * lit, c.a);
}`;

export function createStarRelief() {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
  const uniforms = {
    uMap: { value: null }, uDepth: { value: null }, uRelief: { value: RELIEF },
    uTexel: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2(1, 1) },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true });
  const pivot = new THREE.Group(); // 솟은 높이의 중간을 축으로 돌려야 좌우로 휘청이지 않는다
  scene.add(pivot);
  let mesh = null;

  const texture = (img) => {
    const t = new THREE.Texture(img); // 색 변환 없이 그대로 쓴다 (입력도 출력도 화면 색)
    t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  };

  return {
    canvas,
    get ready() { return !!mesh; },
    /** @param img 배경 없는 인물 · depthImg 같은 구도의 깊이 맵 (흰색 = 앞) */
    setStar(img, depthImg) {
      this.clear();
      const ratio = img.width / img.height, k = 1 + RELIEF_MARGIN * 2;
      renderer.setSize(Math.round(HEIGHT_PX * ratio * k), Math.round(HEIGHT_PX * k), false);
      camera.aspect = canvas.width / canvas.height;
      camera.position.set(0, 0, (k / 2) / Math.tan(THREE.MathUtils.degToRad(FOV / 2))); // 면(높이 1)에 여백을 더한 만큼이 화면에 꽉 차는 거리
      camera.updateProjectionMatrix();
      uniforms.uMap.value = texture(img);
      uniforms.uDepth.value = texture(depthImg);
      uniforms.uTexel.value.set(1 / depthImg.width, 1 / depthImg.height);
      uniforms.uSize.value.set(ratio, 1);
      mesh = new THREE.Mesh(new THREE.PlaneGeometry(ratio, 1, Math.round(150 * ratio), 150), material);
      mesh.position.z = -RELIEF / 2;
      pivot.add(mesh);
    },
    /** yaw: 좌우로 돌린 각(라디안) · pitch: 위아래 */
    render(yaw, pitch) {
      if (!mesh) return;
      pivot.rotation.set(pitch, yaw, 0);
      renderer.render(scene, camera);
    },
    clear() {
      if (!mesh) return;
      pivot.remove(mesh);
      mesh.geometry.dispose();
      uniforms.uMap.value?.dispose(); uniforms.uDepth.value?.dispose();
      uniforms.uMap.value = uniforms.uDepth.value = null;
      mesh = null;
    },
  };
}
