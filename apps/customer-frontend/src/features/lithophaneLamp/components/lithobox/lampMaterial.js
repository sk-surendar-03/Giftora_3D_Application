/*
 * Derived from Lithobox Creator (https://github.com/Joly0/lithobox-creator),
 * src/ui/lampmaterial.ts, licensed AGPL-3.0-or-later. See ../../LICENSE-AGPL and
 * ../../THIRD_PARTY.md. Modified for Giftora: ported to plain JS, reduced to the cylinder
 * (picture wrapped round a vertical axis), thickness texture holds the finished thickness
 * fraction so Giftora's own brightness curve is used.
 */
import * as THREE from 'three'

const IRRADIANCE = `float irradiance(vec3 p, vec3 n) {
  vec3 toP = p - lampPos;
  float d = length(toP);
  return max(dot(toP / max(d, 1e-3), n), 0.0) / (1.0 + (d / reach) * (d / reach));
}`

/**
 * Light through a cylinder lithophane lit by a lamp on its axis. Model space: Z up, the axis on
 * x = y = 0, picture middle facing -Y.
 *  - thickness per pixel comes from a texture (r = fraction between thinnest and thickest),
 *  - transmission falls off exponentially with the plastic above the thinnest point, faster
 *    for blue than red (white plastic glows warm white where thin, amber to brown where thick),
 *  - irradiance falls off gently with distance and angle from the lamp, relative to the
 *    picture's middle, then a soft highlight roll-off and conversion to sRGB.
 */
export function lampMaterial({ lampPos, reach, minT, maxT, midR, pic, zMid, areaTop }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      lampPos: { value: new THREE.Vector3(...lampPos) },
      reach: { value: reach },
      light: { value: new THREE.Color(1.0, 0.95, 0.87) },
      absorb: { value: new THREE.Vector3(1.35, 1.55, 1.85) },
      map: { value: null },
      pic: { value: new THREE.Vector2(...pic) },
      t0: { value: minT },
      tMax: { value: maxT },
      midR: { value: midR },
      areaTop: { value: areaTop },
      zMid: { value: zMid },
    },
    vertexShader: `uniform vec3 lampPos; uniform float reach; uniform float midR; uniform float zMid;
      #include <clipping_planes_pars_vertex>
      varying vec3 vWorld; varying vec3 vN; varying float vIrr0; varying vec3 vObj;
      ${IRRADIANCE}
      void main() {
        vObj = position;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vec3 nObj = normalize(vec3(position.x, position.y, 0.0));
        vN = normalize(mat3(modelMatrix) * nObj);
        // light is measured relative to the picture's middle: half way up at the same angle
        vIrr0 = irradiance((modelMatrix * vec4(nObj * midR + vec3(0.0, 0.0, zMid), 1.0)).xyz, vN);
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: `uniform vec3 lampPos; uniform float reach; uniform vec3 light; uniform vec3 absorb;
      uniform sampler2D map; uniform vec2 pic; uniform float t0; uniform float tMax; uniform float areaTop;
      varying vec3 vWorld; varying vec3 vN; varying float vIrr0; varying vec3 vObj;
      ${IRRADIANCE}
      #include <clipping_planes_pars_fragment>
      void main() {
        #include <clipping_planes_fragment>
        // seen from the lamp's side: plain lit plastic. The picture shows on the far side only.
        if (dot(cameraPosition - vWorld, vN) < 0.0) {
          vec3 lit = light * (irradiance(vWorld, normalize(vN)) / max(vIrr0, 1e-4));
          lit = min(1.25 * lit / (1.0 + 0.25 * lit), vec3(1.0));
          gl_FragColor = vec4(pow(lit, vec3(1.0 / 2.2)), 1.0);
          return;
        }
        // the angle round: 0 at the back, 0.5 at the front, growing towards +X (as the mesh is built)
        float u = (atan(vObj.x, -vObj.y) + 3.14159265) / 6.28318531;
        float v = (areaTop - vObj.z) / pic.y;
        float t = tMax;
        if (v >= 0.0 && v <= 1.0) t = t0 + texture2D(map, vec2(u, v)).r * (tMax - t0);
        vec3 lin = light * (irradiance(vWorld, normalize(vN)) / max(vIrr0, 1e-4)) * exp(-absorb * max(t - t0, 0.0));
        lin = min(1.25 * lin / (1.0 + 0.25 * lin), vec3(1.0));
        gl_FragColor = vec4(pow(lin, vec3(1.0 / 2.2)), 1.0);
      }`,
    side: THREE.DoubleSide,
    clipping: true,
  })
}

/**
 * The picture as a texture: row 0 is the top of the picture area, column 0 the back of the
 * cylinder. `fraction(u, v)` gives 0..1 (0 thinnest, 1 thickest) at u round, v down.
 */
export function thicknessTexture(fraction, cols, rows) {
  const px = new Uint8Array(cols * rows)
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      px[j * cols + i] = Math.round(Math.min(1, Math.max(0, fraction((i + 0.5) / cols, (j + 0.5) / rows))) * 255)
    }
  }
  const tex = new THREE.DataTexture(px, cols, rows, THREE.RedFormat, THREE.UnsignedByteType)
  tex.unpackAlignment = 1
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  return tex
}
