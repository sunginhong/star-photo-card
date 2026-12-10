import * as THREE from 'three';

/**
 * 프리즘(깨진 유리 조각 무늬) 홀로그램 재질.
 * 일반 유광 카드 재질 위에, 보는 각도에 따라 색이 흐르는 무지갯빛 층을 얹는다.
 *
 * options
 *   map        앞면 이미지 텍스처
 *   holoMask   홀로그램 세기 마스크 (밝을수록 강함). 없으면 전체 적용
 *   intensity  홀로그램 밝기
 *   cells      프리즘 조각 밀도 (세로 방향 조각 수 기준)
 *   aspect     카드 가로/세로 비 (조각이 찌그러지지 않게)
 *   depthMap   깊이 맵 (흰색 = 앞, 검정 = 뒤). 있으면 사진을 얕은 부조에 투영한 것처럼,
 *              카드를 기울일 때 배경이 인물 뒤로 물러나 보인다 (렌티큘러 카드 느낌)
 *   depthScale 가장 깊은 곳(배경)이 카드 표면에서 물러난 거리(cm)
 *   size       카드 가로·세로(cm)
 */
export function createPrismMaterial({
  map, holoMask = null, intensity = 1.0, cells = 14, aspect = 5.5 / 8.5,
  depthMap = null, depthScale = 0.45, size = [5.5, 8.5],
} = {}) {
  const material = new THREE.MeshPhysicalMaterial({
    map,
    roughness: 0.35,
    metalness: 0.0,
    clearcoat: 0.6,
    clearcoatRoughness: 0.12,
    envMapIntensity: 0.55, // 주변광이 사진을 하얗게 띄우지 않게
  });

  const uniforms = {
    uHoloMask: { value: holoMask },
    uUseMask: { value: holoMask ? 1 : 0 },
    uIntensity: { value: intensity },
    uCells: { value: cells },
    uAspect: { value: aspect },
    uDepthMap: { value: depthMap },
    uUseDepth: { value: depthMap ? 1 : 0 },
    uDepthScale: { value: depthScale },
    uCardSize: { value: new THREE.Vector2(size[0], size[1]) },
  };
  material.userData.holo = uniforms;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vHoloUv;\nvarying vec3 vReliefView;')
      // 카드 기준 좌표에서 본 "표면 → 카메라" 방향. 부조 투영(시차)에 쓴다
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vHoloUv = uv;
vReliefView = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - position;`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vHoloUv;
varying vec3 vReliefView;
uniform sampler2D uHoloMask;
uniform sampler2D uDepthMap;
uniform float uUseDepth;
uniform float uDepthScale;
uniform vec2 uCardSize;
vec2 gReliefUv; // 부조를 따라 옮겨진 사진 좌표 (map 과 마스크가 함께 쓴다)

// 표면에서 얼마나 들어가 있는지: 0 = 표면(인물), 1 = 가장 깊은 곳(배경)
float reliefDepth(vec2 uv) {
  // 테두리에서는 깊이를 0 으로 모아, 기울였을 때 카드 바깥이 끌려 들어오지 않게 한다
  vec2 e = smoothstep(vec2(0.0), vec2(0.07), uv) * smoothstep(vec2(0.0), vec2(0.07), 1.0 - uv);
  return (1.0 - texture2D(uDepthMap, uv).r) * e.x * e.y;
}
// 보는 방향으로 부조 속을 한 칸씩 내려가며 실제로 보이는 지점을 찾는다
vec2 reliefUv(vec2 uv) {
  if (uUseDepth < 0.5) return uv;
  vec3 v = normalize(vReliefView);
  vec2 full = -(v.xy / max(v.z, 0.3)) * uDepthScale / uCardSize; // 가장 깊은 곳까지 갔을 때의 이동량
  const int STEPS = 14;
  float layer = 1.0 / float(STEPS);
  vec2 d = full * layer, cur = uv;
  float at = 0.0, h = reliefDepth(cur);
  for (int i = 0; i < STEPS; i++) {
    if (at >= h) break;
    cur += d; at += layer; h = reliefDepth(cur);
  }
  // 마지막 두 칸 사이를 보간해 계단이 보이지 않게
  float after = h - at, before = reliefDepth(cur - d) - (at - layer);
  return mix(cur, cur - d, clamp(after / min(after - before, -1e-4), 0.0, 1.0));
}
uniform float uUseMask;
uniform float uIntensity;
uniform float uCells;
uniform float uAspect;

vec2 holoHash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float holoHash1(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
vec3 holoSpectrum(float t) {
  return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
}
// 가장 가까운 조각의 고유값(xy)과 조각 경계까지의 거리감(z)
vec3 holoVoronoi(vec2 p) {
  vec2 n = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  vec2 id = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = holoHash2(n + g);
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; id = n + g; }
      else if (d < d2) { d2 = d; }
    }
  }
  return vec3(holoHash2(id + 7.3), d2 - d1);
}
`)
      .replace('#include <map_fragment>', `
gReliefUv = reliefUv(vHoloUv);
#ifdef USE_MAP
  diffuseColor *= texture2D(map, gReliefUv);
#endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 hN = normalize(vNormal);
  vec3 hV = normalize(vViewPosition);
  // 카드가 화면에 대해 기울어진 정도 (정면이면 0)
  vec2 tilt = hN.xy - hV.xy;

  vec2 p = vec2(vHoloUv.x * uAspect, vHoloUv.y) * uCells;
  vec3 cell = holoVoronoi(p);

  // 조각마다 반사 방향이 조금씩 달라서, 기울일 때 조각별로 색이 따로 흐른다
  vec2 facet = (cell.xy - 0.5) * 2.0;
  float phase = dot(tilt, facet * 2.2 + vec2(1.3, 1.9)) * 1.6
              + cell.x * 0.9 + (vHoloUv.x + vHoloUv.y) * 0.35;
  vec3 rainbow = holoSpectrum(phase);

  // 조각이 빛을 정면으로 받는 순간 밝게 번쩍인다
  float flash = pow(0.5 + 0.5 * cos(6.28318 * (dot(tilt, facet) * 1.4 + cell.y)), 6.0);
  float edge = smoothstep(0.0, 0.06, cell.z);

  // 잔 반짝이
  vec2 gp = floor(vHoloUv * vec2(uAspect, 1.0) * 260.0);
  float g = holoHash1(gp);
  float glitter = step(0.985, g) * pow(0.5 + 0.5 * cos(6.28318 * (g * 40.0 + dot(tilt, vec2(5.0, 7.0)))), 12.0);

  float mask = mix(1.0, texture2D(uHoloMask, gReliefUv).r, uUseMask);
  float fres = 0.55 + 0.45 * pow(1.0 - clamp(dot(hN, hV), 0.0, 1.0), 1.5);

  // 사진의 원래 색은 건드리지 않는다. 프리즘은 빛을 받은 조각에만 얹히는 반사광으로만 더한다
  float amt = mask * uIntensity;
  float glint = flash * flash;
  vec3 holo = rainbow * (0.02 + 0.34 * glint) * mix(0.6, 1.0, edge) * fres + vec3(glitter) * 0.55;
  totalEmissiveRadiance += holo * amt;
}
`);
  };
  material.customProgramCacheKey = () => 'prism-holo-v6';
  return material;
}
