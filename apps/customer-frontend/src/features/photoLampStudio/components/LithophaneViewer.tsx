import React, { useEffect, useRef, useState, useImperativeHandle, useCallback } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  LedLightingSettings,
  LampShapeType,
} from '../types/lithophane';
import {
  EyeOff,
  RotateCw,
  Camera,
  Layers,
  Boxes,
} from 'lucide-react';
import { createLithophaneMaterial, LithophaneUniforms } from '../lithophaneMaterial';
import { DEFAULT_MAX_THICKNESS_MM, DEFAULT_MIN_THICKNESS_MM } from '../lithophaneTransmission';

interface LithophaneViewerProps {
  lithophaneGeometry: THREE.BufferGeometry | null;
  baseGeometry?: THREE.BufferGeometry | null;
  frameGeometry?: THREE.BufferGeometry | null;
  shape: LampShapeType;
  lighting: LedLightingSettings;
  explodedProgress: number; // 0 to 1
  onSnapshotReady?: (dataUrl: string) => void;
  // Low-resolution canvas the relief mesh was built from (fallback photo texture)
  processedCanvas?: HTMLCanvasElement;
  // Optional sharper (about 1024 px) canvas of the same photo, used only for the preview texture
  previewCanvas?: HTMLCanvasElement | null;
  // Photo "invert tones" setting, so the preview thickness direction matches the printed relief
  invertTones?: boolean;
  minThicknessMm?: number;
  maxThicknessMm?: number;
}

export interface LithophaneViewerHandle {
  // Renders one frame and returns it as a PNG data URL no larger than maxSize px (and maxBytes),
  // or null if the viewer is not ready, WebGL is lost, or anything fails. Never throws.
  capturePreview: (options?: { maxSize?: number; maxBytes?: number }) => Promise<string | null>;
}

type ViewPreset = 'persp' | 'front' | 'side' | 'top' | 'inside';

// Studio backdrops. "light" is the colour at ambientDarkness 0 (bright room), "dark" at 100 (night room);
// the slider lerps between them. Nightstand is a dark warm room already at 0, so the glow reads best there.
const BACKDROP_PALETTES: Record<string, { lightTop: string; lightBottom: string; darkTop: string; darkBottom: string }> = {
  modern_studio: { lightTop: '#eef0f4', lightBottom: '#cdd1d9', darkTop: '#1d1c25', darkBottom: '#0b0a10' },
  wood_desk: { lightTop: '#efe3d2', lightBottom: '#c8a57c', darkTop: '#2b1b11', darkBottom: '#110a05' },
  maker_bench: { lightTop: '#e6ebf0', lightBottom: '#b5c0cc', darkTop: '#141c26', darkBottom: '#070b11' },
  nightstand: { lightTop: '#2c2431', lightBottom: '#15111b', darkTop: '#0b0910', darkBottom: '#040308' },
};
const DEFAULT_BACKDROP = 'modern_studio';
const DEFAULT_AMBIENT_DARKNESS = 35;

const EXPLODE_MM = 38;
const FIT_MARGIN = 1.2;
const DOCK_SHIFT = 0.07;
const FIT_RESET_TOLERANCE = 0.08;
const PRESET_DIRECTIONS: Record<ViewPreset, [number, number, number]> = {
  persp: [0.3, 0.18, 1],
  front: [0, 0, 1],
  side: [1, 0, 0],
  top: [0, 1, 0.0001],
  inside: [0, 0.6, 1],
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const ledColorFor = (lighting: LedLightingSettings, hue: number): THREE.Color => {
  if (lighting.rgbCycle) {
    const col = new THREE.Color();
    col.setHSL((hue % 360) / 360, 0.9, 0.6);
    return col;
  }
  switch (lighting.colorPreset) {
    case 'warm':
      return new THREE.Color('#ffdfa0'); // 2700K Warm White
    case 'cool':
      return new THREE.Color('#e0f0ff'); // 6500K Cool White
    case 'neutral':
      return new THREE.Color('#fff6e6'); // 4000K Neutral White
    case 'amber':
      return new THREE.Color('#ff9c38'); // Amber Golden
    case 'sunset':
      return new THREE.Color('#ff5e3a'); // Sunset Coral
    case 'custom':
      return new THREE.Color(lighting.customColor || '#ffbb66');
    default:
      return new THREE.Color('#ffdfa0');
  }
};

const paintBackdrop = (canvas: HTMLCanvasElement, top: THREE.Color, bottom: THREE.Color) => {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, `#${top.getHexString()}`);
  gradient.addColorStop(1, `#${bottom.getHexString()}`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
};

const makeContactShadowTexture = (): THREE.CanvasTexture => {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(0,0,0,0.85)');
    gradient.addColorStop(0.45, 'rgba(0,0,0,0.42)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
};

// Soft radial falloff used as a cheap additive LED halo behind and around the lamp (no post-processing).
const makeHaloTexture = (): THREE.CanvasTexture => {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(255,255,255,0.55)');
    gradient.addColorStop(0.35, 'rgba(255,255,255,0.28)');
    gradient.addColorStop(0.7, 'rgba(255,255,255,0.08)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
};

// Photo texture for the shader: raw brightness (no colour-space conversion), because the relief mesh is
// built from the same raw values. Mipmaps + anisotropy keep fine detail clean at steep viewing angles.
const makePhotoTexture = (
  canvas: HTMLCanvasElement | null,
  renderer: THREE.WebGLRenderer | null,
): THREE.CanvasTexture | null => {
  if (!canvas) return null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  texture.needsUpdate = true;
  return texture;
};

const disposeMesh = (mesh: THREE.Mesh | null) => {
  if (!mesh) return;
  mesh.removeFromParent();
  mesh.geometry.dispose();
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const material of materials) {
    const m = material as THREE.MeshStandardMaterial & { emissiveMap?: THREE.Texture | null };
    m.map?.dispose();
    if (m.emissiveMap && m.emissiveMap !== m.map) m.emissiveMap.dispose();
    (material.userData?.photoTexture as THREE.Texture | null | undefined)?.dispose();
    material.dispose();
  }
};

export const LithophaneViewer = React.forwardRef<LithophaneViewerHandle, LithophaneViewerProps>(({
  lithophaneGeometry,
  baseGeometry,
  frameGeometry,
  shape,
  lighting,
  explodedProgress,
  onSnapshotReady,
  processedCanvas,
  previewCanvas,
  invertTones = false,
  minThicknessMm = DEFAULT_MIN_THICKNESS_MM,
  maxThicknessMm = DEFAULT_MAX_THICKNESS_MM,
}, ref) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  // Mesh refs
  const lithophaneMeshRef = useRef<THREE.Mesh | null>(null);
  const baseMeshRef = useRef<THREE.Mesh | null>(null);
  const frameMeshRef = useRef<THREE.Mesh | null>(null);
  const internalLedLightRef = useRef<THREE.PointLight | null>(null);
  const ledGlowMeshRef = useRef<THREE.Mesh | null>(null);
  const shadowPlaneRef = useRef<THREE.Mesh | null>(null);
  const backdropRef = useRef<{ canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } | null>(null);
  const ambientLightRef = useRef<THREE.AmbientLight | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const fillLightRef = useRef<THREE.DirectionalLight | null>(null);
  const rimLightRef = useRef<THREE.DirectionalLight | null>(null);
  const lithoBottomYRef = useRef<number>(-60);
  const floorYRef = useRef<number>(-85);

  // Thickness-driven lithophane shading: uniforms are updated in place (no mesh rebuilds)
  const lithoUniformsRef = useRef<LithophaneUniforms | null>(null);
  const haloRef = useRef<THREE.Sprite | null>(null);
  const photoCanvas = previewCanvas ?? processedCanvas ?? null;
  const photoCanvasRef = useRef<HTMLCanvasElement | null>(photoCanvas);
  photoCanvasRef.current = photoCanvas;
  const thicknessRef = useRef({ min: minThicknessMm, max: maxThicknessMm, invert: invertTones });
  thicknessRef.current = { min: minThicknessMm, max: maxThicknessMm, invert: invertTones };

  // Camera fitting
  const hasFittedRef = useRef(false);
  const lastFitDistRef = useRef(315);
  const fitCenterRef = useRef(new THREE.Vector3(0, -10, 0));

  // Latest props for effects that must not re-run on every change
  const lightingRef = useRef(lighting);
  lightingRef.current = lighting;
  const explodedRef = useRef(explodedProgress);
  explodedRef.current = explodedProgress;
  const housingRef = useRef<'solid' | 'ghost' | 'hidden'>('solid');

  const disposedRef = useRef(false);
  const renderPendingRef = useRef(false);
  const rgbHueRef = useRef<number>(0);

  // Animation and state
  const [autoRotate, setAutoRotate] = useState(false);
  const [activeViewPreset, setActiveViewPreset] = useState<ViewPreset>('persp');
  const [wireframe, setWireframe] = useState(false);
  const [housingDisplay, setHousingDisplay] = useState<'solid' | 'ghost' | 'hidden'>('solid');
  const [webglFailed, setWebglFailed] = useState(false);
  housingRef.current = housingDisplay;

  // The halo sprite is kept just BEHIND the lamp along the camera's line of sight (and scaled so it keeps
  // its apparent size). A sprite through the lamp's centre would poke out of thin panels and show as a
  // sharp bright wedge across the front.
  const haloBaseRef = useRef<{ center: THREE.Vector3; radius: number; size: number } | null>(null);
  const placeHalo = useCallback(() => {
    const halo = haloRef.current;
    const camera = cameraRef.current;
    const base = haloBaseRef.current;
    if (!halo || !camera || !base) return;
    const toCamera = camera.position.clone().sub(base.center);
    const dist = toCamera.length();
    if (dist < 1e-3) return;
    toCamera.divideScalar(dist);
    const back = base.radius * 1.15;
    halo.position.copy(base.center).addScaledVector(toCamera, -back);
    const k = (dist + back) / dist;
    halo.scale.set(base.size * k, base.size * k, 1);
  }, []);

  // Coalesced on-demand render: any number of changes in a frame cost one render.
  const requestRender = useCallback(() => {
    if (renderPendingRef.current || disposedRef.current) return;
    renderPendingRef.current = true;
    requestAnimationFrame(() => {
      renderPendingRef.current = false;
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      if (!renderer || !scene || !camera || disposedRef.current) return;
      try {
        placeHalo();
        renderer.render(scene, camera);
      } catch (err) {
        console.warn('Photo lamp render failed:', err);
      }
    });
  }, []);

  // Automatic cart preview. The frame is rendered and copied to a 2D canvas in the same tick, so it
  // works whether or not the WebGL drawing buffer is preserved.
  useImperativeHandle(ref, () => ({
    capturePreview: async ({ maxSize = 1024, maxBytes = 2 * 1024 * 1024 } = {}) => {
      try {
        const renderer = rendererRef.current;
        const scene = sceneRef.current;
        const camera = cameraRef.current;
        if (!renderer || !scene || !camera) return null;
        const gl = renderer.getContext();
        if (!gl || gl.isContextLost()) return null;
        const source = renderer.domElement;
        if (!source.width || !source.height) return null;

        for (const limit of [maxSize, 768, 512]) {
          const scale = Math.min(1, limit / Math.max(source.width, source.height));
          const out = document.createElement('canvas');
          out.width = Math.max(1, Math.round(source.width * scale));
          out.height = Math.max(1, Math.round(source.height * scale));
          const ctx = out.getContext('2d');
          if (!ctx) return null;
          placeHalo();
          renderer.render(scene, camera);
          ctx.drawImage(source, 0, 0, out.width, out.height);
          const dataUrl = out.toDataURL('image/png');
          const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
          if (Math.floor((base64.length * 3) / 4) <= maxBytes) return dataUrl;
        }
        return null;
      } catch (err) {
        console.warn('Photo lamp preview capture failed:', err);
        return null;
      }
    },
  }), []);

  // Bounding box of everything currently shown (lamp + visible base + cap), including the exploded offsets.
  const computeModelBox = useCallback((): THREE.Box3 => {
    const box = new THREE.Box3();
    for (const mesh of [lithophaneMeshRef.current, baseMeshRef.current, frameMeshRef.current]) {
      if (mesh && mesh.visible) {
        mesh.updateMatrixWorld(true);
        box.expandByObject(mesh);
      }
    }
    return box;
  }, []);

  // Fits the camera to the model for the current aspect ratio. The first fit uses the default
  // three-quarter view; later fits keep the customer's orbit direction, and only change the distance
  // when the fit distance moved noticeably (so dragging a slider does not fight a manual zoom).
  const fitCamera = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const box = computeModelBox();
    if (box.isEmpty()) return;

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    // Aim slightly below the model centre so the lamp sits above the floating view buttons at the bottom
    const dockShift = size.y * DOCK_SHIFT;
    const aim = center.clone();
    aim.y -= dockShift;

    const vFov = (camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const halfHeight = (size.y / 2 + dockShift) * FIT_MARGIN;
    const halfWidth = (Math.hypot(size.x, size.z) / 2) * FIT_MARGIN;
    const dist = Math.max(
      90,
      Math.max(halfHeight / Math.tan(vFov / 2), halfWidth / Math.tan(hFov / 2)) + halfWidth * 0.35,
    );

    fitCenterRef.current.copy(aim);
    controls.maxDistance = dist * 3;

    if (!hasFittedRef.current) {
      const [dx, dy, dz] = PRESET_DIRECTIONS.persp;
      const dir = new THREE.Vector3(dx, dy, dz).normalize();
      controls.target.copy(aim);
      camera.position.copy(aim).addScaledVector(dir, dist);
      hasFittedRef.current = true;
      lastFitDistRef.current = dist;
    } else {
      const shift = aim.clone().sub(controls.target);
      camera.position.add(shift);
      controls.target.copy(aim);
      if (Math.abs(dist - lastFitDistRef.current) / lastFitDistRef.current > FIT_RESET_TOLERANCE) {
        const dir = camera.position.clone().sub(controls.target).normalize();
        camera.position.copy(aim).addScaledVector(dir, dist);
        lastFitDistRef.current = dist;
      }
    }
    camera.lookAt(controls.target);
    controls.update();
    requestRender();
  }, [computeModelBox, requestRender]);

  // Moves base / cap / LED puck / contact shadow for the exploded view.
  const applyExplode = useCallback(() => {
    const explodeY = explodedRef.current * EXPLODE_MM;
    if (baseMeshRef.current) baseMeshRef.current.position.y = -explodeY;
    if (frameMeshRef.current) frameMeshRef.current.position.y = explodeY;
    if (ledGlowMeshRef.current) {
      ledGlowMeshRef.current.position.y = lithoBottomYRef.current + 2 - explodeY * 0.45;
    }
    if (shadowPlaneRef.current) {
      shadowPlaneRef.current.position.y = floorYRef.current - explodeY - 0.4;
    }
  }, []);

  // Updates the lithophane shell material in place when only the lighting changed.
  const applyLithoLighting = useCallback(() => {
    const l = lightingRef.current;
    const color = ledColorFor(l, rgbHueRef.current);
    const room = clamp01((l.ambientDarkness ?? DEFAULT_AMBIENT_DARKNESS) / 100);

    const uniforms = lithoUniformsRef.current;
    if (uniforms) {
      uniforms.uLedOn.value = l.isOn ? 1 : 0;
      uniforms.uLedIntensity.value = clamp01(l.brightness / 100) * 1.1;
      uniforms.uLedColor.value.copy(color);
      uniforms.uRoom.value = room;
    }

    // Additive LED halo: only when the LED is on, stronger in a dark room, tinted like the LED
    const halo = haloRef.current;
    if (halo) {
      const night = clamp01((room - 0.15) / 0.7);
      halo.visible = l.isOn && housingRef.current !== 'hidden';
      (halo.material as THREE.SpriteMaterial).color.copy(color);
      (halo.material as THREE.SpriteMaterial).opacity = clamp01(l.brightness / 100) * (0.22 + 0.5 * night);
    }
  }, []);

  // Setup Three.js scene once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    disposedRef.current = false;

    const initialWidth = container.clientWidth > 0 ? container.clientWidth : 600;
    const initialHeight = container.clientHeight > 0 ? container.clientHeight : 500;

    // 1. Renderer (three r187 is WebGL2-only; fail soft instead of crashing the page)
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
    } catch (err) {
      console.warn('Photo lamp 3D preview unavailable (WebGL could not start):', err);
      setWebglFailed(true);
      return;
    }
    setWebglFailed(false);

    // Software GL detection reuses the renderer's own context (no throw-away context)
    let isSoftwareGl = false;
    try {
      const gl = renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      isSoftwareGl = false;
    }
    const coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    renderer.setSize(initialWidth, initialHeight);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, coarsePointer ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.inset = '0';

    container.replaceChildren(renderer.domElement);
    rendererRef.current = renderer;

    // 2. Scene with a soft vertical-gradient studio backdrop
    const scene = new THREE.Scene();
    const backdropCanvas = document.createElement('canvas');
    backdropCanvas.width = 8;
    backdropCanvas.height = 256;
    const backdropTexture = new THREE.CanvasTexture(backdropCanvas);
    backdropTexture.colorSpace = THREE.SRGBColorSpace;
    scene.background = backdropTexture;
    backdropRef.current = { canvas: backdropCanvas, texture: backdropTexture };
    sceneRef.current = scene;

    // 3. Camera (fitted to the model once geometry arrives)
    const camera = new THREE.PerspectiveCamera(38, initialWidth / initialHeight, 1, 2500);
    camera.position.set(95, 56, 315);
    cameraRef.current = camera;

    // 4. Controls (on-demand rendering: no damping, so every change event renders one frame)
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, -10, 0);
    controls.enableDamping = false;
    controls.maxDistance = 600;
    controls.minDistance = 25;
    controls.maxPolarAngle = Math.PI / 2 + 0.15;
    controls.update();
    controlsRef.current = controls;
    const onControlsChange = () => requestRender();
    controls.addEventListener('change', onControlsChange);

    // 5. Procedural studio environment (image-based lighting)
    let envTarget: THREE.WebGLRenderTarget | null = null;
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      envTarget = pmrem.fromScene(room, 0.04);
      scene.environment = envTarget.texture;
      room.dispose();
      pmrem.dispose();
    } catch {
      envTarget = null;
    }

    // 6. Three-point studio rig: key (warm), fill (cool), rim (separates the lamp from the backdrop)
    const hemiLight = new THREE.HemisphereLight(0xf4f6ff, 0x8a8478, 0.5);
    scene.add(hemiLight);
    hemiLightRef.current = hemiLight;

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.3);
    scene.add(ambientLight);
    ambientLightRef.current = ambientLight;

    const keyLight = new THREE.DirectionalLight(0xfff3e2, 1.2);
    keyLight.position.set(120, 200, 160);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -170;
    keyLight.shadow.camera.right = 170;
    keyLight.shadow.camera.top = 170;
    keyLight.shadow.camera.bottom = -170;
    keyLight.shadow.camera.near = 20;
    keyLight.shadow.camera.far = 700;
    keyLight.shadow.bias = -0.0008;
    keyLight.shadow.normalBias = 0.6;
    scene.add(keyLight);
    keyLightRef.current = keyLight;

    const fillLight = new THREE.DirectionalLight(0xcfd9ee, 0.5);
    fillLight.position.set(-140, 90, 100);
    scene.add(fillLight);
    fillLightRef.current = fillLight;

    const rimLight = new THREE.DirectionalLight(0xffffff, 0.8);
    rimLight.position.set(-60, 120, -190);
    scene.add(rimLight);
    rimLightRef.current = rimLight;

    // 7. Internal simulated LED light inside the lamp
    const ledLight = new THREE.PointLight(0xffdfa0, 0.9, 260, 1.4);
    ledLight.position.set(0, 12, 0);
    scene.add(ledLight);
    internalLedLightRef.current = ledLight;

    // Visual glowing 5V LED disc puck resting on top of the lamp base
    const ledGlowMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(16, 16, 3, 24),
      new THREE.MeshBasicMaterial({ color: 0xffdfa0, transparent: true, opacity: 0.92 }),
    );
    ledGlowMesh.position.set(0, -58, 0);
    scene.add(ledGlowMesh);
    ledGlowMeshRef.current = ledGlowMesh;

    // 8. Soft contact shadow under the lamp (sized and placed when geometry arrives)
    const shadowTexture = makeContactShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: shadowTexture,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.scale.set(240, 240, 1);
    shadowPlane.position.y = -85;
    shadowPlane.renderOrder = -1;
    scene.add(shadowPlane);
    shadowPlaneRef.current = shadowPlane;

    // 8b. LED halo (additive sprite at the lamp centre; occluded by the lamp itself, visible around it)
    const haloTexture = makeHaloTexture();
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: haloTexture,
        color: 0xffdfa0,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    halo.scale.set(220, 220, 1);
    halo.position.set(0, -10, 0);
    halo.renderOrder = -0.5;
    scene.add(halo);
    haloRef.current = halo;

    // 9. Resize handling
    const handleResize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      // Ignore invalid zero-sized measurements (element hidden, unrendered, or mid-transition)
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      fitCamera();
      requestRender();
    };
    window.addEventListener('resize', handleResize);
    const resizeObserver = new ResizeObserver(() => handleResize());
    resizeObserver.observe(container);
    const rafId = requestAnimationFrame(handleResize);
    requestRender();

    return () => {
      disposedRef.current = true;
      window.removeEventListener('resize', handleResize);
      resizeObserver.disconnect();
      cancelAnimationFrame(rafId);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();

      disposeMesh(lithophaneMeshRef.current);
      disposeMesh(baseMeshRef.current);
      disposeMesh(frameMeshRef.current);
      lithophaneMeshRef.current = null;
      baseMeshRef.current = null;
      frameMeshRef.current = null;

      disposeMesh(ledGlowMesh);
      shadowTexture.dispose();
      disposeMesh(shadowPlane);
      halo.removeFromParent();
      haloTexture.dispose();
      halo.material.dispose();
      haloRef.current = null;
      haloBaseRef.current = null;
      lithoUniformsRef.current = null;
      backdropTexture.dispose();
      envTarget?.dispose();
      scene.environment = null;
      scene.background = null;
      keyLight.shadow.map?.dispose();

      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();

      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      internalLedLightRef.current = null;
      ledGlowMeshRef.current = null;
      shadowPlaneRef.current = null;
      backdropRef.current = null;
      ambientLightRef.current = null;
      hemiLightRef.current = null;
      keyLightRef.current = null;
      fillLightRef.current = null;
      rimLightRef.current = null;
      controlsRef.current = null;
      hasFittedRef.current = false;
    };
  }, [fitCamera, requestRender]);

  // Continuous rendering only while something animates (auto-rotate or the RGB colour cycle)
  useEffect(() => {
    const continuous = autoRotate || (lighting.rgbCycle && lighting.isOn);
    if (!continuous) return;

    let raf = 0;
    let stopped = false;
    let last = performance.now();
    let lastRender = 0;

    const tick = (now: number) => {
      if (stopped) return;
      raf = requestAnimationFrame(tick);
      if (now - lastRender < 33) return; // about 30 fps keeps phones cool
      const delta = (now - last) / 1000;
      last = now;
      lastRender = now;

      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      if (!renderer || !scene || !camera) return;

      const l = lightingRef.current;
      if (l.rgbCycle && l.isOn) {
        rgbHueRef.current = (rgbHueRef.current + delta * 50) % 360;
        const col = ledColorFor(l, rgbHueRef.current);
        internalLedLightRef.current?.color.copy(col);
        (ledGlowMeshRef.current?.material as THREE.MeshBasicMaterial | undefined)?.color.copy(col);
        applyLithoLighting();
      }
      controlsRef.current?.update();
      try {
        placeHalo();
        renderer.render(scene, camera);
      } catch {
        // context lost; the next frame will retry or the effect will unmount
      }
    };

    raf = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      requestRender();
    };
  }, [autoRotate, lighting.rgbCycle, lighting.isOn, applyLithoLighting, requestRender]);

  // Backdrop + room darkness: smooth lerp between the bright and the dark palette; lights, environment
  // and contact shadow follow the same factor so the lamp glow reads better as the room darkens.
  useEffect(() => {
    const scene = sceneRef.current;
    const backdrop = backdropRef.current;
    if (!scene || !backdrop) return;

    const palette = BACKDROP_PALETTES[lighting.backdrop] ?? BACKDROP_PALETTES[DEFAULT_BACKDROP];
    const t = clamp01((lighting.ambientDarkness ?? DEFAULT_AMBIENT_DARKNESS) / 100);
    const ratio = 1 - 0.8 * t;

    const top = new THREE.Color(palette.lightTop).lerp(new THREE.Color(palette.darkTop), t);
    const bottom = new THREE.Color(palette.lightBottom).lerp(new THREE.Color(palette.darkBottom), t);
    paintBackdrop(backdrop.canvas, top, bottom);
    backdrop.texture.needsUpdate = true;

    scene.environmentIntensity = 0.15 + 0.6 * ratio;
    if (ambientLightRef.current) ambientLightRef.current.intensity = 0.3 * ratio;
    if (hemiLightRef.current) hemiLightRef.current.intensity = 0.5 * ratio;
    if (keyLightRef.current) keyLightRef.current.intensity = 1.2 * ratio;
    if (fillLightRef.current) fillLightRef.current.intensity = 0.5 * ratio;
    if (rimLightRef.current) rimLightRef.current.intensity = 0.55 + 0.35 * ratio;
    if (shadowPlaneRef.current) {
      (shadowPlaneRef.current.material as THREE.MeshBasicMaterial).opacity = 0.55 - 0.3 * t;
    }
    requestRender();
  }, [lighting.backdrop, lighting.ambientDarkness, requestRender]);

  // Internal LED light (cheap in-place updates; never rebuilds meshes)
  useEffect(() => {
    const led = internalLedLightRef.current;
    const glow = ledGlowMeshRef.current;
    if (!led || !glow) return;

    if (!lighting.isOn) {
      led.intensity = 0;
      glow.visible = false;
    } else {
      glow.visible = housingDisplay !== 'hidden';
      const targetColor = ledColorFor(lighting, rgbHueRef.current);
      led.color.copy(targetColor);
      (glow.material as THREE.MeshBasicMaterial).color.copy(targetColor);
      const t = clamp01((lighting.ambientDarkness ?? DEFAULT_AMBIENT_DARKNESS) / 100);
      const night = clamp01((t - 0.3) / 0.5);
      led.intensity = 0.85 * (lighting.brightness / 100) + 0.25 * night;
    }
    applyLithoLighting();
    requestRender();
  }, [
    lighting.isOn,
    lighting.brightness,
    lighting.colorPreset,
    lighting.customColor,
    lighting.rgbCycle,
    lighting.ambientDarkness,
    housingDisplay,
    lighting,
    applyLithoLighting,
    requestRender,
  ]);

  // Update OrbitControls auto-rotate
  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
      controlsRef.current.autoRotateSpeed = 1.8;
    }
  }, [autoRotate]);

  // Rebuild lithophane, base and cap meshes. Runs ONLY when geometry, housing mode, wireframe or the
  // photo texture change; lighting changes are applied in place by the effects above.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (!lithophaneGeometry) return;

    const { material: lithoMaterial, uniforms: lithoUniforms } = createLithophaneMaterial({
      photo: makePhotoTexture(photoCanvasRef.current, rendererRef.current),
      invertTones: thicknessRef.current.invert,
      minThicknessMm: thicknessRef.current.min,
      maxThicknessMm: thicknessRef.current.max,
      wireframe,
    });
    lithoUniformsRef.current = lithoUniforms;
    applyLithoLighting();

    const lithoCol = lithophaneGeometry.clone();
    lithoCol.computeBoundingBox();
    const lithoBottomY = lithoCol.boundingBox ? lithoCol.boundingBox.min.y : -60;
    lithoBottomYRef.current = lithoBottomY;

    const lithoMesh = new THREE.Mesh(lithoCol, lithoMaterial);
    lithoMesh.castShadow = true;
    lithoMesh.receiveShadow = true;
    scene.add(lithoMesh);
    lithophaneMeshRef.current = lithoMesh;

    let floorY = lithoBottomY;
    const isGhost = housingDisplay === 'ghost';

    // Base: soft mid-dark grey so it reads on both the light studio and the dark room
    if (baseGeometry && housingDisplay !== 'hidden') {
      const baseCol = baseGeometry.clone();
      baseCol.computeBoundingBox();
      if (baseCol.boundingBox) floorY = Math.min(floorY, baseCol.boundingBox.min.y);

      const baseMesh = new THREE.Mesh(
        baseCol,
        new THREE.MeshStandardMaterial({
          color: 0x6b665f,
          roughness: 0.55,
          metalness: 0.1,
          wireframe,
          transparent: isGhost,
          opacity: isGhost ? 0.35 : 1.0,
          depthWrite: !isGhost,
        }),
      );
      baseMesh.castShadow = !isGhost;
      baseMesh.receiveShadow = true;
      scene.add(baseMesh);
      baseMeshRef.current = baseMesh;
    }

    // Frame / top cap
    if (frameGeometry && housingDisplay !== 'hidden') {
      const frameMesh = new THREE.Mesh(
        frameGeometry.clone(),
        new THREE.MeshStandardMaterial({
          color: 0x7a756c,
          roughness: 0.5,
          metalness: 0.15,
          wireframe,
          transparent: isGhost,
          opacity: isGhost ? 0.35 : 1.0,
          depthWrite: !isGhost,
        }),
      );
      frameMesh.castShadow = !isGhost;
      frameMesh.receiveShadow = true;
      scene.add(frameMesh);
      frameMeshRef.current = frameMesh;
    }

    floorYRef.current = floorY;
    applyExplode();

    // Contact shadow sized to the lamp footprint
    const footprint = new THREE.Box3().setFromObject(lithoMesh);
    if (baseMeshRef.current) footprint.union(new THREE.Box3().setFromObject(baseMeshRef.current));
    const fpSize = footprint.getSize(new THREE.Vector3());
    const shadowSize = Math.max(120, Math.max(fpSize.x, fpSize.z) * 1.7);
    shadowPlaneRef.current?.scale.set(shadowSize, shadowSize, 1);

    // LED halo centred on the lithophane, sized to its height
    const litho = new THREE.Box3().setFromObject(lithoMesh);
    const lithoSize = litho.getSize(new THREE.Vector3());
    const lithoCenter = litho.getCenter(new THREE.Vector3());
    haloBaseRef.current = {
      center: lithoCenter,
      radius: lithoSize.length() / 2,
      size: Math.max(lithoSize.y, Math.hypot(lithoSize.x, lithoSize.z)) * 2.1,
    };
    placeHalo();
    applyLithoLighting();

    fitCamera();
    requestRender();

    return () => {
      disposeMesh(lithophaneMeshRef.current);
      disposeMesh(baseMeshRef.current);
      disposeMesh(frameMeshRef.current);
      lithophaneMeshRef.current = null;
      baseMeshRef.current = null;
      frameMeshRef.current = null;
      lithoUniformsRef.current = null;
    };
  }, [
    lithophaneGeometry,
    baseGeometry,
    frameGeometry,
    wireframe,
    housingDisplay,
    applyExplode,
    applyLithoLighting,
    placeHalo,
    fitCamera,
    requestRender,
  ]);

  // Photo texture swap: replaces only the texture on the existing lithophane material, so changing the
  // photo or its adjustments never rebuilds the meshes.
  useEffect(() => {
    const uniforms = lithoUniformsRef.current;
    const mesh = lithophaneMeshRef.current;
    if (!uniforms || !mesh) return;
    const material = mesh.material as THREE.Material;
    const previous = material.userData.photoTexture as THREE.Texture | null | undefined;
    const next = makePhotoTexture(photoCanvas, rendererRef.current);
    uniforms.uPhoto.value = next;
    uniforms.uHasPhoto.value = next ? 1 : 0;
    material.userData.photoTexture = next;
    previous?.dispose();
    requestRender();
  }, [photoCanvas, requestRender]);

  // Relief range and tone direction only change uniforms
  useEffect(() => {
    const uniforms = lithoUniformsRef.current;
    if (!uniforms) return;
    uniforms.uInvert.value = invertTones ? 1 : 0;
    uniforms.uTMin.value = minThicknessMm;
    uniforms.uTMax.value = maxThicknessMm;
    requestRender();
  }, [invertTones, minThicknessMm, maxThicknessMm, requestRender]);

  // Exploded view separation along the Y axis
  useEffect(() => {
    applyExplode();
    requestRender();
  }, [explodedProgress, applyExplode, requestRender]);

  // Camera presets, relative to the fitted distance
  const applyViewPreset = (preset: ViewPreset) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    setActiveViewPreset(preset);

    const center = fitCenterRef.current;
    controls.target.copy(center);
    if (preset === 'inside') {
      camera.position.set(center.x, center.y + 20, center.z + 28);
    } else {
      const [dx, dy, dz] = PRESET_DIRECTIONS[preset];
      const dir = new THREE.Vector3(dx, dy, dz).normalize();
      camera.position.copy(center).addScaledVector(dir, lastFitDistRef.current);
    }
    camera.lookAt(controls.target);
    controls.update();
    requestRender();
  };

  // Cycle housing visibility: solid -> ghost (translucent) -> hidden (lithophane only)
  const handleCycleHousing = () => {
    setHousingDisplay((prev) => {
      if (prev === 'solid') return 'ghost';
      if (prev === 'ghost') return 'hidden';
      return 'solid';
    });
  };

  // High-Res Snapshot Capture (render and read in the same tick, so no preserved buffer is needed)
  const handleCaptureSnapshot = () => {
    if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return;
    placeHalo();
    rendererRef.current.render(sceneRef.current, cameraRef.current);
    const dataUrl = rendererRef.current.domElement.toDataURL('image/png');
    if (onSnapshotReady) {
      onSnapshotReady(dataUrl);
    }
  };

  return (
    <div className="relative w-full h-full min-h-0 flex-1 flex flex-col bg-[#d9dce1] overflow-hidden select-none">
      {/* WebGL Canvas Container */}
      <div ref={mountRef} className="w-full flex-1 min-h-0 relative overflow-hidden cursor-grab active:cursor-grabbing" />

      {webglFailed && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-stone-100 p-6 text-center">
          <p className="max-w-xs text-sm text-stone-700">
            The 3D preview isn&apos;t available on this device. Your design is still saved and you can continue your order.
          </p>
        </div>
      )}

      {/* Top Floating Controls Bar */}
      <div className="absolute top-2 left-2 right-2 sm:top-3 sm:left-3 sm:right-3 flex items-center justify-between pointer-events-none z-10 gap-2">
        <div className="pointer-events-auto flex items-center gap-1.5 bg-stone-900/85 border border-stone-700/60 rounded-xl px-2 sm:px-2.5 py-1 sm:py-1.5 shadow-xl shrink-0">
          <span className="text-[10px] sm:text-[11px] font-mono font-medium text-amber-400 uppercase tracking-wider flex items-center gap-1 sm:gap-1.5">
            <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-amber-400 inline-block" />
            3D Studio View
          </span>
          <span className="text-stone-600">|</span>
          <span className="text-[10px] sm:text-[11px] text-stone-300 font-medium capitalize truncate max-w-[90px] sm:max-w-none">
            {(shape || 'cylinder').replace('_', ' ')} Lamp
          </span>
        </div>

        {/* Action icons right */}
        <div className="pointer-events-auto flex items-center gap-1 sm:gap-2">
          {/* Base & Housing Visibility Toggle */}
          <button
            onClick={handleCycleHousing}
            title="Cycle Base & Cap Display (Solid / X-Ray / Lithophane Only)"
            className={`p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
              housingDisplay !== 'solid'
                ? 'bg-amber-500 text-stone-950 font-semibold'
                : 'bg-stone-900/85 hover:bg-stone-800 text-stone-300 border border-stone-700/60'
            }`}
          >
            {housingDisplay === 'hidden' ? (
              <EyeOff className="w-3.5 h-3.5" />
            ) : (
              <Boxes className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">
              {housingDisplay === 'solid'
                ? 'Base: Solid'
                : housingDisplay === 'ghost'
                ? 'Base: X-Ray'
                : 'Litho Only'}
            </span>
          </button>

          {/* Wireframe toggle */}
          <button
            onClick={() => setWireframe(!wireframe)}
            title="Toggle Wireframe Inspection"
            className={`p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 transition-all ${
              wireframe
                ? 'bg-amber-500 text-stone-950 font-semibold'
                : 'bg-stone-900/85 hover:bg-stone-800 text-stone-300 border border-stone-700/60'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Wireframe</span>
          </button>

          {/* Auto Rotate toggle */}
          <button
            onClick={() => setAutoRotate(!autoRotate)}
            title="Auto-Rotate Camera"
            className={`p-1.5 sm:p-2 rounded-lg text-xs font-medium flex items-center gap-1 transition-all ${
              autoRotate
                ? 'bg-amber-500 text-stone-950'
                : 'bg-stone-900/85 hover:bg-stone-800 text-stone-300 border border-stone-700/60'
            }`}
          >
            <RotateCw className={`w-3.5 h-3.5 ${autoRotate ? 'animate-spin' : ''}`} />
          </button>

          {/* Screenshot Capture */}
          <button
            onClick={handleCaptureSnapshot}
            title="Capture High-Res Photo Snapshot"
            className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg text-xs font-medium bg-stone-900/85 hover:bg-stone-800 text-stone-200 border border-stone-700/60 flex items-center gap-1.5 transition-all active:scale-95 shadow-md"
          >
            <Camera className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Snapshot</span>
          </button>
        </div>
      </div>

      {/* Bottom Floating Camera View Dock */}
      <div className="absolute bottom-2 sm:bottom-3 left-1/2 -translate-x-1/2 pointer-events-none z-10 max-w-[96%]">
        <div className="pointer-events-auto flex items-center gap-1 bg-stone-900/90 border border-stone-800 rounded-xl p-1 shadow-2xl overflow-x-auto scrollbar-none">
          {([
            ['persp', '3D Orbit'],
            ['front', 'Front'],
            ['side', 'Side'],
            ['top', 'Top'],
            ['inside', 'Inside LED'],
          ] as [ViewPreset, string][]).map(([id, label]) => (
            <button
              key={id}
              onClick={() => applyViewPreset(id)}
              className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-medium whitespace-nowrap transition-all ${
                activeViewPreset === id
                  ? 'bg-amber-500 text-stone-950 font-bold shadow'
                  : 'text-stone-300 hover:text-white hover:bg-stone-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
});

LithophaneViewer.displayName = 'LithophaneViewer';
