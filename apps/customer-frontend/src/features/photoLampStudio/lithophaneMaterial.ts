import * as THREE from 'three';
import {
  DEFAULT_MAX_THICKNESS_MM,
  DEFAULT_MIN_THICKNESS_MM,
  LITHO_ABSORPTION_PER_MM,
} from './lithophaneTransmission';

// Thickness-driven light transmission for the lithophane PREVIEW. Physical thickness comes from the
// geometry; this only changes how the shell is shaded. Thin (bright photo) areas let the LED through,
// thick (dark photo) areas block it: T = exp(-k * (thickness - minThickness)).

export interface LithophaneUniforms {
  uPhoto: { value: THREE.Texture | null };
  uHasPhoto: { value: number };
  uInvert: { value: number };
  uTMin: { value: number };
  uTMax: { value: number };
  uK: { value: number };
  uSoft: { value: number };
  uLedColor: { value: THREE.Color };
  uLedOn: { value: number };
  uLedIntensity: { value: number };
  uRoom: { value: number };
}

export interface LithophaneMaterialOptions {
  photo: THREE.Texture | null;
  invertTones: boolean;
  minThicknessMm?: number;
  maxThicknessMm?: number;
  wireframe?: boolean;
}

// Bias (in mip levels) of the second, blurred photo sample that imitates light scattering in the plastic.
const SOFTNESS_MIP_BIAS = 2.2;

const FRAGMENT_DECLARATIONS = /* glsl */ `
uniform sampler2D uPhoto;
uniform float uHasPhoto;
uniform float uInvert;
uniform float uTMin;
uniform float uTMax;
uniform float uK;
uniform float uSoft;
uniform vec3 uLedColor;
uniform float uLedOn;
uniform float uLedIntensity;
uniform float uRoom;
varying vec2 vLithoUv;

float lithoBrightness() {
  if (uHasPhoto < 0.5) return 0.55;
  float sharpSample = texture2D(uPhoto, vLithoUv).r;
  float softSample = texture2D(uPhoto, vLithoUv, uSoft).r;
  float v = mix(sharpSample, softSample, 0.3);
  return uInvert > 0.5 ? 1.0 - v : v;
}

float lithoTransmission(float brightness) {
  float d = uTMin + (1.0 - brightness) * (uTMax - uTMin);
  return exp(-uK * (d - uTMin));
}

vec3 lithoGlow(float T) {
  if (uLedOn < 0.5) return vec3(0.0);
  float x = T * uLedIntensity;
  // Near-linear so thick (dark) areas stay dark; only the brightest areas are rolled off
  float shaped = 1.15 * x / (1.0 + 0.35 * x);
  return uLedColor * shaped * (0.9 + 0.7 * uRoom);
}
`;

export function createLithophaneMaterial(options: LithophaneMaterialOptions): {
  material: THREE.MeshPhysicalMaterial;
  uniforms: LithophaneUniforms;
} {
  const uniforms: LithophaneUniforms = {
    uPhoto: { value: options.photo },
    uHasPhoto: { value: options.photo ? 1 : 0 },
    uInvert: { value: options.invertTones ? 1 : 0 },
    uTMin: { value: options.minThicknessMm ?? DEFAULT_MIN_THICKNESS_MM },
    uTMax: { value: options.maxThicknessMm ?? DEFAULT_MAX_THICKNESS_MM },
    uK: { value: LITHO_ABSORPTION_PER_MM },
    uSoft: { value: SOFTNESS_MIP_BIAS },
    uLedColor: { value: new THREE.Color('#ffdfa0') },
    uLedOn: { value: 1 },
    uLedIntensity: { value: 0.85 },
    uRoom: { value: 0.35 },
  };

  const material = new THREE.MeshPhysicalMaterial({
    color: 0xefe9df,
    roughness: 0.62,
    metalness: 0.0,
    // Matte translucent plastic: a glossy coat would mirror the studio environment as bright streaks
    clearcoat: 0,
    specularIntensity: 0.25,
    side: THREE.DoubleSide,
    wireframe: options.wireframe ?? false,
  });
  material.userData.photoTexture = options.photo;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vLithoUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLithoUv = uv;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_DECLARATIONS}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
float lithoB = lithoBrightness();
float lithoT = lithoTransmission(lithoB);
// Unlit plastic shows the photo faintly through its thickness; lit, the outside is darker so the glow leads.
float lithoShade = 0.78 + 0.22 * lithoT;
diffuseColor.rgb *= mix(lithoShade, lithoShade * 0.28, uLedOn);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += lithoGlow(lithoT);',
      );
  };
  // Distinct program key so the patched shader is never shared with an unpatched physical material.
  material.customProgramCacheKey = () => 'giftora-lithophane-v1';

  return { material, uniforms };
}
