import * as THREE from 'three';

/**
 * 은박 팩 재질 + 자유 경로 찢김.
 *
 * 찢는 선은 정해져 있지 않다. 손가락이 지나간 길(uPath, 팩 평면 위의 꺾은선)이 곧 찢는 선이다.
 * 같은 팩 형상을 두 번 그린다. 한 번은 선의 왼쪽(plus), 한 번은 오른쪽(minus)만 남기고 버린다.
 * 찢긴 구간에서는 각 쪽이 찢김 끝(tip)을 축으로 벌어지고(uAlpha) 앞으로 젖혀진다(uBeta).
 * 아직 안 찢긴 구간은 양쪽 다 제자리라서 이음매가 보이지 않는다.
 *
 * 공유 uniform (매 프레임 갱신)
 *   uPath   꺾은선 점들 (x, y, 시작점부터의 길이)
 *   uCount  점 개수 (2 미만이면 찢김 없음)
 *   uLen    전체 길이
 *   uChord  시작점→끝점 방향
 *   uFree   0→1: 다 찢긴 뒤 조각 전체가 통째로 움직이게 함
 *   uGlow / uGlowAmt  봉투 안에서 새어 나오는 빛의 색과 세기(0 이면 없음). 찢긴 가장자리와 젖혀진 안쪽 면이 그 빛을 받는다
 * 쪽별 uniform (sides.plus / sides.minus)
 *   uAlpha  평면 안에서 벌어지는 각,  uBeta  앞으로 젖혀지는 각
 */
export const MAX_PATH_POINTS = 64;

const TEAR_GLSL = `
#define MAXP ${MAX_PATH_POINTS}
uniform vec3 uPath[MAXP];
uniform int uCount;
uniform float uLen;
uniform float uSide;

// 찢는 선까지의 부호 있는 거리(왼쪽 +)와, 가장 가까운 지점의 경로상 길이
vec2 tearQuery(vec2 p) {
  if (uCount < 2) return vec2(1000.0, 0.0);
  float best = 1e12, sgn = 1.0, s = 0.0;
  float prevH = 0.0, prevSg = 1.0;
  vec2 prevAb = vec2(0.0);
  for (int i = 0; i < MAXP - 1; i++) {
    if (i >= uCount - 1) break;
    vec3 A = uPath[i], B = uPath[i + 1];
    vec2 ab = B.xy - A.xy, ap = p - A.xy;
    float h = dot(ap, ab) / max(dot(ab, ab), 1e-8);
    // 첫 구간은 뒤로, 마지막 구간은 앞으로 길게 연장한다 (아직 안 찢긴 곳의 가상 경계)
    float lo = (i == 0) ? -1000.0 : 0.0;
    float hi = (i == uCount - 2) ? 1000.0 : 1.0;
    vec2 d = ap - ab * clamp(h, lo, hi);
    float dd = dot(d, d);
    float sg0 = (ab.x * ap.y - ab.y * ap.x) >= 0.0 ? 1.0 : -1.0, sg = sg0;
    // 꺾인 모서리의 바깥쪽: 두 구간의 판정이 엇갈리면 꺾인 방향으로 정한다 (왼쪽으로 꺾였으면 둘 다 왼쪽일 때만 왼쪽)
    bool corner = i > 0 && h <= 0.0 && prevH >= 1.0;
    if (corner) sg = (prevAb.x * ab.y - prevAb.y * ab.x) > 0.0 ? min(prevSg, sg0) : max(prevSg, sg0);
    if (dd < best || (corner && dd <= best * 1.0005 + 1e-7)) {
      best = dd;
      sgn = sg;
      s = mix(A.z, B.z, clamp(h, 0.0, 1.0));
    }
    prevH = h; prevSg = sg0; prevAb = ab;
  }
  return vec2(sqrt(best) * sgn, s);
}
`;

export function createPackMaterials({ frontMap, backMap, bumpMap, halfH }) {
  const uniforms = {
    uPath: { value: new Float32Array(MAX_PATH_POINTS * 3) },
    uCount: { value: 0 },
    uLen: { value: 0 },
    uChord: { value: new THREE.Vector2(1, 0) },
    uFree: { value: 0 },
    uHalfH: { value: halfH },
    uGlow: { value: new THREE.Color(1, 1, 1) },
    uGlowAmt: { value: 0 },
  };

  const makeSide = (side) => {
    const own = { uSide: { value: side }, uAlpha: { value: 0 }, uBeta: { value: 0 } };
    const make = (map) => {
      const m = new THREE.MeshPhysicalMaterial({
        map, bumpMap, bumpScale: 2.0,
        metalness: 0.85, roughness: 0.24,
        clearcoat: 0.5, clearcoatRoughness: 0.15,
        envMapIntensity: 1.25,
        side: THREE.DoubleSide,
      });
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms, own);

        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>
${TEAR_GLSL}
uniform vec2 uChord;
uniform float uAlpha, uBeta, uFree;
varying vec2 vPack;
const float BEND = 2.0; // 찢김 끝에서 이만큼 뒤부터 완전히 벌어진다

void tearDeform(inout vec3 p, inout vec3 n) {
  if (uCount < 2) return;
  vec2 q = tearQuery(p.xy);
  float w = mix(smoothstep(0.0, BEND, max(0.0, uLen - q.y)), 1.0, uFree);
  if (w <= 0.0) return;
  vec2 tip = uPath[uCount - 1].xy;

  // 1) 평면 안에서 찢김 끝을 축으로 바깥쪽으로 회전
  float a = -uSide * uAlpha;
  float ca = cos(a), sa = sin(a);
  vec3 r = vec3(p.xy - tip, p.z);
  r.xy = vec2(r.x * ca - r.y * sa, r.x * sa + r.y * ca);
  vec3 nn = vec3(n.x * ca - n.y * sa, n.x * sa + n.y * ca, n.z);

  // 2) 찢어 온 쪽이 앞(+z)으로 오도록 젖힘
  vec2 c = uChord, m = vec2(-c.y, c.x);
  float cb = cos(uBeta), sb = sin(uBeta);
  float rc = dot(r.xy, c), rm = dot(r.xy, m);
  r = vec3(c * (rc * cb + r.z * sb) + m * rm, -rc * sb + r.z * cb);
  float nc = dot(nn.xy, c), nm = dot(nn.xy, m);
  nn = vec3(c * (nc * cb + nn.z * sb) + m * nm, -nc * sb + nn.z * cb);

  p = mix(p, vec3(tip + r.xy, r.z), w);
  n = normalize(mix(n, nn, w));
}
`)
          .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vec3 tearPos = position;
tearDeform(tearPos, objectNormal);
vPack = position.xy;`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed = tearPos;`);

        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
${TEAR_GLSL}
uniform float uHalfH;
uniform vec3 uGlow;
uniform float uGlowAmt;
varying vec2 vPack;
float tearJag(float s) { // 찢긴 단면의 삐뚤빼뚤함
  return 0.045 * sin(s * 9.0) + 0.03 * sin(s * 23.0 + 1.3)
       + 0.018 * sin(s * 57.0 + 4.1) + 0.01 * sin(s * 131.0);
}`)
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
vec2 tearQ = tearQuery(vPack);
float tearSd = tearQ.x + tearJag(tearQ.y);
if (uSide > 0.0 ? tearSd < 0.0 : tearSd >= 0.0) discard;
// 위아래 톱니 가장자리
float tooth = abs(fract(vPack.x * 2.6) - 0.5) * 0.22;
if (abs(vPack.y) > uHalfH - tooth) discard;`)
          .replace('#include <map_fragment>', `#include <map_fragment>
if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.80, 0.82, 0.86); // 봉투 안쪽은 은색
// 찢긴 단면은 하얗게 일어난다
float tornHere = step(0.001, uLen - tearQ.y);
float fringe = (1.0 - smoothstep(0.0, 0.05, abs(tearSd))) * tornHere;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95), fringe * 0.85);`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
// 안에서 새는 빛: 찢긴 가장자리에 가까울수록 밝고, 젖혀진 안쪽 면은 통째로 받는다
float glowEdge = exp(-abs(tearSd) * 2.4) * tornHere;
totalEmissiveRadiance += uGlow * uGlowAmt * (gl_FrontFacing ? 0.75 * glowEdge : 0.3 + 0.9 * glowEdge);`);
      };
      m.customProgramCacheKey = () => 'foil-pack-freepath-v3';
      return m;
    };
    return { front: make(frontMap), back: make(backMap), uniforms: own };
  };

  return { uniforms, sides: { plus: makeSide(1), minus: makeSide(-1) } };
}
