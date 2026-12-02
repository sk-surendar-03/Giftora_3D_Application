// Ported from Lithobox Creator, src/ui/viewer.ts (as modified by the Giftora fork, Lithobox-embed zip 2026-11-30: desk environment, autoRotate, exact-fit frame) (https://github.com/Joly0/lithobox-creator, commit 3049a2e), AGPL-3.0-or-later. See LICENSE-AGPL and THIRD_PARTY.md in the folder above. Modified: see THIRD_PARTY.md.
// three.js preview: parts, exploded view, optional section cut.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PartOutput, Vec3 } from '../core/types';
import type { ColourMap } from '../litho/colour';
import type { Luminance } from '../litho/mesh';
import { createDeskEnvironment, type DeskEnvironmentHandle } from './deskEnvironment';
import { explodedLight, lampFor, lampPoint } from './lamplight';
import { groundLevel, type Plate } from './printlayout';
import { reliefView } from './reliefview';
import { lampMaterial, lampTexture, tintTexture, type LampMap } from './lampmaterial';

export { MASK_POINTS, type LampMap } from './lampmaterial';

interface PartView {
  part: PartOutput;
  mesh: THREE.Mesh;
  /** A mesh too big for one GPU buffer: its further pieces, children of `mesh` (see chunks.ts). */
  chunks: THREE.Mesh[];
  edges: THREE.LineSegments | null;
  /** Assembled position; the explode offset is added to it. */
  base: THREE.Vector3;
  /** The lamp view's light point for this lithophane, in the assembled lamp (it moves with the part when exploded). */
  lampAt?: THREE.Vector3;
  normal: THREE.Material;
  /** "Lamp on" material for lithophanes: light shining through the relief. */
  lit: THREE.Material | null;
}

/** Faces meeting at more than this angle get an outline. Curved walls (small facets) don't. */
const EDGE_ANGLE = 28;

// Giftora addition (dated 2026-11-30, see MODIFICATIONS.txt): the fixed three-quarter camera
// direction `frame()` always uses, and the exact-fit distance calculation for an arbitrary box
// against it — pulled out so it can be applied to the product's own bounds and to the full
// scene's bounds separately (see frame()'s own comment for why).
const CAMERA_VIEW_DIR = new THREE.Vector3(0.9, -1.3, 0.42).normalize();

/** The exact minimum camera distance (no margin) that keeps every one of `box`'s 8 corners
 * inside `camera`'s real field of view, looking from `centre` along `CAMERA_VIEW_DIR`. */
function exactFitDistance(box: THREE.Box3, centre: THREE.Vector3, camera: THREE.PerspectiveCamera): number {
  const forward = CAMERA_VIEW_DIR.clone().negate();
  const worldUp = new THREE.Vector3(0, 0, 1); // this app's model space is Z-up (see the constructor)
  const right = new THREE.Vector3().crossVectors(forward, worldUp).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  const vfov = (camera.fov * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  const tanV = Math.tan(vfov / 2), tanH = Math.tan(hfov / 2);
  const rel = new THREE.Vector3();
  let dist = 0;
  for (let i = 0; i < 8; i++) {
    rel.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(centre);
    const h = rel.dot(right), v = rel.dot(up), f = rel.dot(forward);
    dist = Math.max(dist, Math.abs(h) / tanH - f, Math.abs(v) / tanV - f);
  }
  return dist;
}

export function webglAvailable(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

/** Thrown when the browser gives us no WebGL context at all. */
export class NoWebGLError extends Error {}

/**
 * Some setups (blocked GPU drivers, remote desktops, VMs) refuse a context with
 * anti-aliasing or a high-performance GPU but accept a plainer one: try those in turn.
 */
function createRenderer(): THREE.WebGLRenderer {
  // check quietly first, so a browser without WebGL doesn't fill the console with three.js errors
  if (!webglAvailable()) throw new NoWebGLError('WebGL unavailable');
  const attempts: THREE.WebGLRendererParameters[] = [
    { antialias: true, alpha: true },
    { antialias: false, alpha: true, powerPreference: 'default' },
    { antialias: false, alpha: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: false, precision: 'mediump' },
  ];
  for (const opts of attempts) {
    try {
      return new THREE.WebGLRenderer(opts);
    } catch {
      /* try the next, plainer setup */
    }
  }
  throw new NoWebGLError('WebGL unavailable');
}

/** What the rest of the app needs from a viewer; a stand-in exists for browsers without WebGL. */
export interface ModelViewer {
  setParts(parts: PartOutput[]): void;
  setExplode(f: number): void;
  setSection(on: boolean): void;
  setHidden(ids: Iterable<string>): void;
  setEdges(on: boolean): void;
  setLamp(on: boolean): void;
  /** Finer pictures for the lamp view, by part id. */
  setLampMaps(maps: Record<string, LampMap>): void;
  /** Build plates under the print view's objects; null shows the plain floor grid again. */
  setPlates(plates: Plate[] | null): void;
  frame(): void;
}

export interface NoViewerTexts {
  title: string;
  body: string;
  howTitle: string;
  steps: string[];
  retry: string;
}

/** Stand-in when there is no WebGL: explains why, shows how to fix it, can retry. */
export class NoViewer implements ModelViewer {
  private box = document.createElement('div');

  constructor(host: HTMLElement, x: NoViewerTexts, onRetry: () => void) {
    this.box.className = 'no-webgl';
    const h = document.createElement('strong');
    h.textContent = x.title;
    const p = document.createElement('p');
    p.textContent = x.body;
    const how = document.createElement('details');
    const sum = document.createElement('summary');
    sum.textContent = x.howTitle;
    const ol = document.createElement('ol');
    for (const step of x.steps) {
      const li = document.createElement('li');
      li.textContent = step;
      ol.append(li);
    }
    how.append(sum, ol);
    how.hidden = x.steps.length === 0; // nothing to show when there are no steps
    const retry = document.createElement('button');
    retry.className = 'btn small';
    retry.textContent = x.retry;
    retry.addEventListener('click', onRetry);
    this.box.append(h, p, how, retry);
    host.append(this.box);
  }
  remove(): void {
    this.box.remove();
  }
  setParts(): void {}
  setExplode(): void {}
  setSection(): void {}
  setHidden(): void {}
  setEdges(): void {}
  setLamp(): void {}
  setLampMaps(): void {}
  setPlates(): void {}
  frame(): void {}
}

export class Viewer implements ModelViewer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 1, 10000);
  private controls: OrbitControls;
  private root = new THREE.Group();
  private views: PartView[] = [];
  private explode = 0;
  private sectionOn = false;
  private section = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); // removes the half facing the default camera
  private hidden = new Set<string>();
  private framed = false;
  private edgesOn = true;
  private lampOn = false;
  private lampMaps = new Map<string, LampMap>();
  private lampTextures = new Map<Luminance, THREE.DataTexture>();
  private tintTextures = new Map<ColourMap, THREE.DataTexture>();
  private lights: { light: THREE.Light; base: number }[] = [];
  private grid: THREE.GridHelper | null = null;
  private plates: THREE.Group | null = null;
  // Giftora addition (dated 2026-11-29, see MODIFICATIONS.txt): shared desk backdrop (table,
  // monitor, keyboard, books) — one instance, reused unchanged across every shape; see
  // deskEnvironment.ts for why it can never reach camera framing or STL/3MF export.
  private environment: DeskEnvironmentHandle;
  /** The floor grid was sized for the print view's plates: size it again for the next model. */
  private regrid = false;
  /** Giftora: called when the browser takes the 3D view away (a phone that ran low on memory shows a sad-face box otherwise). */
  onContextLost: (() => void) | null = null;

  constructor(private host: HTMLElement) {
    this.renderer = createRenderer();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.localClippingEnabled = true;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.onContextLost?.();
    });
    // model space is Z-up millimetres
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    // like OrcaSlicer: left drag rotates, middle or right drag moves the view, wheel zooms to the cursor
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = true;
    // Giftora addition (dated 2026-11-29, see MODIFICATIONS.txt): a slow automatic turntable spin
    // until the customer takes over — OrbitControls' own built-in autoRotate, not a custom
    // animation loop, so it cannot fight manual dragging; permanently stopped (not just paused)
    // the first time the customer actually interacts, per "stop... when the user manually
    // interacts." Zoom/pan/rotate themselves are entirely OrbitControls' own, unmodified.
    //
    // Restored 2026-11-30 (see MODIFICATIONS.txt): a later attempt replaced this with a custom
    // product-only-rotation scheme (freezing camera azimuth, spinning `root` via dedicated
    // pointer handlers). That was reverted at your explicit request, back to this original,
    // unmodified OrbitControls-based rotation — the camera itself orbits on drag, exactly as it
    // did before that attempt.
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.6;
    const stopAutoRotate = () => { this.controls.autoRotate = false; };
    this.controls.addEventListener('start', stopAutoRotate);
    // double-click a part: rotate around that spot from now on
    this.renderer.domElement.addEventListener('dblclick', (ev) => this.focusAt(ev));
    this.scene.add(this.root);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.6);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(1, -1.4, 2);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 0.6);
    rim.position.set(-1.5, 1, 0.5);
    this.scene.add(rim);
    this.lights = [hemi, key, rim].map((light) => ({ light, base: light.intensity }));
    // Giftora addition (dated 2026-11-29, see MODIFICATIONS.txt): the shared desk backdrop, added
    // directly to `scene` (never to `root`) — see deskEnvironment.ts's own file comment for why
    // this keeps it out of camera framing, part ray-casting, and STL/3MF export entirely.
    this.environment = createDeskEnvironment();
    this.scene.add(this.environment.group);
    // Giftora decision (2026-11-30): the desk, monitor, keyboard and books are not shown (decoration only).
    // The group is kept hidden, not deleted, so framing and the glow code keep working untouched.
    this.environment.setVisible(false);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.renderer.setAnimationLoop(() => {
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    });
  }

  setParts(parts: PartOutput[]): void {
    for (const v of this.views) {
      v.mesh.geometry.dispose();
      for (const c of v.chunks) c.geometry.dispose();
      v.normal.dispose();
      v.lit?.dispose();
      v.edges?.geometry.dispose();
      (v.edges?.material as THREE.Material | undefined)?.dispose();
      this.root.remove(v.mesh);
    }
    // support fins are for printing only; they would hide the assembled box
    this.views = parts.filter((part) => !part.printOnly).map((part) => {
      const m = new THREE.MeshStandardMaterial({
        color: part.color,
        roughness: 0.65,
        metalness: 0.02,
        transparent: !!part.ghost,
        opacity: part.ghost ? 0.45 : 1,
        depthWrite: !part.ghost,
        side: THREE.DoubleSide,
        flatShading: false,
      });
      let lit: THREE.Material | null = null;
      let g: THREE.BufferGeometry | null = null;
      let pieces: THREE.BufferGeometry[];
      if (part.relief) {
        // worked out by the build worker; in pieces when too big for one GPU buffer
        const rv = part.view ?? reliefView(part);
        pieces = rv.pieces.map((c) => {
          const pg = new THREE.BufferGeometry();
          pg.setAttribute('position', new THREE.BufferAttribute(c.position, 3));
          pg.setAttribute('normal', new THREE.BufferAttribute(c.normal, 3));
          pg.setAttribute('plocal', new THREE.BufferAttribute(c.plocal, 2));
          pg.setAttribute('thick', new THREE.BufferAttribute(c.thick, 1));
          pg.setIndex(new THREE.BufferAttribute(c.indices, 1));
          return pg;
        });
        const normal = part.matrix ? new THREE.Vector3(part.matrix[8], part.matrix[9], part.matrix[10]).normalize() : new THREE.Vector3(0, 0, 1);
        // a mirrored panel (a colour picture shows its back): its outside is still outside
        if (part.matrix && new THREE.Matrix4().fromArray(part.matrix).determinant() < 0) normal.negate();
        lit = lampMaterial(normal, Math.max(...rv.size) * 0.9, rv.minT, rv.maxT, part.wrapRadius ?? 0, part.mask, part.wrapSphere, part.sphereProjection);
      } else {
        g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(part.mesh.positions, 3));
        g.setIndex(new THREE.BufferAttribute(part.mesh.indices, 1));
        g.computeVertexNormals();
        // Shared vertices at sharp edges smear the shading into dark patches (around holes,
        // in corners); creased normals keep sharp edges sharp and round walls smooth.
        pieces = [toCreasedNormals(g, (EDGE_ANGLE * Math.PI) / 180)];
      }
      const mesh = new THREE.Mesh(pieces[0], m);
      mesh.renderOrder = part.ghost ? 1 : 0;
      const chunks = pieces.slice(1).map((pg) => {
        const c = new THREE.Mesh(pg, m);
        c.renderOrder = mesh.renderOrder;
        mesh.add(c);
        return c;
      });
      // outlines make recesses, slots and text readable on single-colour parts
      let edges: THREE.LineSegments | null = null;
      if (g && !part.ghost) {
        edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(g, EDGE_ANGLE),
          new THREE.LineBasicMaterial({ color: 0x1d2127, transparent: true, opacity: 0.45 }),
        );
        mesh.add(edges);
      }
      g?.dispose();
      if (part.matrix) mesh.applyMatrix4(new THREE.Matrix4().fromArray(part.matrix));
      this.root.add(mesh);
      return { part, mesh, chunks, edges, base: mesh.position.clone(), normal: m, lit };
    });
    // the light source for the lamp view: the shape's lamp when it is behind the picture,
    // otherwise a virtual one behind each picture (see lamplight.ts)
    const lamp = parts.find((p) => p.id === 'lamp');
    const lampPt = lamp ? (lamp.light ?? lampPoint(lamp.mesh.positions)) : null;
    for (const v of this.views) {
      if (!v.lit) continue;
      const u = (v.lit as THREE.ShaderMaterial).uniforms;
      const n = u.panelN.value as THREE.Vector3;
      const pos = lampFor(v.base.toArray() as Vec3, n.toArray() as Vec3, lampPt, u.reach.value / 0.9, !!v.part.wrapRadius);
      v.lampAt = new THREE.Vector3().fromArray(pos);
      u.lampPos.value.fromArray(pos);
    }
    this.bindLampMaps();
    this.apply();
    // Giftora addition (dated 2026-11-29, see MODIFICATIONS.txt): placeGrid() (which also fits the
    // desk environment to the current model) now runs before frame(), so frame()'s widened
    // framing (see below) sees the environment already resized to this build, not a stale or
    // default size on the very first model shown.
    this.placeGrid();
    if (!this.framed) this.frame();
    if (this.regrid) this.sizeGrid();
  }

  setExplode(f: number): void {
    this.explode = f;
    this.apply();
  }

  setSection(on: boolean): void {
    this.sectionOn = on;
    this.apply();
  }

  /** Dim the room and let the lithophanes glow as if the lamp were on. */
  setLamp(on: boolean): void {
    this.lampOn = on;
    for (const l of this.lights) l.light.intensity = l.base * (on ? 0.2 : 1);
    this.scene.background = on ? new THREE.Color(0x121418) : null;
    // Giftora addition (dated 2026-11-29, see MODIFICATIONS.txt): a subtle warm glow near the
    // desk's monitor when the lamp view is on, alongside the room-dimming this already did.
    this.environment.setLampGlow(on);
    this.apply();
  }

  setLampMaps(maps: Record<string, LampMap>): void {
    this.lampMaps = new Map(Object.entries(maps));
    // textures of pictures that are gone or changed
    const used = new Set([...this.lampMaps.values()].flatMap((m) => (m.back ? [m.lum, m.back] : [m.lum])));
    for (const [lum, tex] of this.lampTextures)
      if (!used.has(lum)) {
        tex.dispose();
        this.lampTextures.delete(lum);
      }
    const tints = new Set([...this.lampMaps.values()].map((m) => m.tint));
    for (const [c, tex] of this.tintTextures)
      if (!tints.has(c)) {
        tex.dispose();
        this.tintTextures.delete(c);
      }
    this.bindLampMaps();
  }

  private bindLampMaps(): void {
    for (const v of this.views) {
      if (!v.lit) continue;
      const u = (v.lit as THREE.ShaderMaterial).uniforms;
      const m = this.lampMaps.get(v.part.id);
      u.hasMap.value = m ? 1 : 0;
      if (!m) continue;
      let tex = this.lampTextures.get(m.lum);
      if (!tex) this.lampTextures.set(m.lum, (tex = lampTexture(m)));
      u.map.value = tex;
      u.pic.value.set(m.width, m.height);
      u.t0.value = m.minThickness;
      u.tMax.value = m.thickness;
      u.curve.value = m.curve === 'linear' ? 0 : 1;
      u.hasBack.value = m.back ? 1 : 0;
      if (m.back) {
        let tb = this.lampTextures.get(m.back);
        if (!tb) this.lampTextures.set(m.back, (tb = lampTexture({ ...m, lum: m.back })));
        u.mapBack.value = tb;
      }
      u.hasTint.value = m.tint ? 1 : 0;
      if (m.tint) {
        let tt = this.tintTextures.get(m.tint);
        if (!tt) this.tintTextures.set(m.tint, (tt = tintTexture(m.tint)));
        u.tint.value = tt;
      }
    }
  }

  setEdges(on: boolean): void {
    this.edgesOn = on;
    this.apply();
  }

  setHidden(ids: Iterable<string>): void {
    this.hidden = new Set(ids);
    this.apply();
  }

  /** Move the rotation centre to the surface point under the mouse, keeping the view direction. */
  private focusAt(ev: MouseEvent): void {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const solid = this.views.filter((v) => v.mesh.visible && !v.part.ghost).flatMap((v) => [v.mesh, ...v.chunks]);
    const hit = ray.intersectObjects(solid, false)[0];
    if (!hit) return;
    const shift = hit.point.clone().sub(this.controls.target);
    this.controls.target.add(shift);
    this.camera.position.add(shift);
  }

  /** The floor grid sits under the lowest printed part (a power base reaches below z = 0). */
  private placeGrid(): void {
    // the parts' own placement counts (print view parts are moved by a matrix)
    const z = groundLevel(this.views.map((v) => v.part)) - 0.05;
    if (this.grid) this.grid.position.z = z;
    // Giftora addition (dated 2026-11-29, see MODIFICATIONS.txt): the desk environment's tabletop
    // sits at the same dynamically-computed floor height as the existing grid, and is resized
    // from the current model's own bounding box every time — never one hardcoded position/size
    // shared by every shape.
    const box = new THREE.Box3().setFromObject(this.root);
    const width = box.isEmpty() ? 200 : box.getSize(new THREE.Vector3()).length();
    this.environment.fit(width, z);
  }

  setPlates(plates: Plate[] | null): void {
    if (this.plates) {
      this.scene.remove(this.plates);
      this.plates.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      });
      this.plates = null;
    }
    if (this.grid) this.grid.visible = !plates;
    // Giftora addition (dated 2026-11-29, see MODIFICATIONS.txt): the desk backdrop belongs to the
    // assembled "product on a desk" presentation, not the flattened slicer-bed print view — hide
    // it there exactly like the plain floor grid already is, show it again when leaving.
    this.environment.setVisible(false); // desk decoration stays off (see the constructor)
    if (!plates) {
      // leaving the print view: the grid fits the assembled model again once it is shown
      this.regrid = true;
      return;
    }
    // like a slicer: each object on its own bed, a light sheet with a 10 mm grid and an outline
    this.plates = new THREE.Group();
    for (const p of plates) {
      const sheet = new THREE.Mesh(
        new THREE.PlaneGeometry(p.width, p.depth),
        new THREE.MeshBasicMaterial({ color: 0x9aa0aa, transparent: true, opacity: 0.18, depthWrite: false }),
      );
      sheet.position.set(p.x, p.y, -0.1);
      const size = Math.max(p.width, p.depth);
      const grid = new THREE.GridHelper(size, Math.round(size / 10), 0x9aa0aa, 0xd0d3d8);
      grid.rotation.x = Math.PI / 2;
      grid.position.set(p.x, p.y, -0.05);
      (grid.material as THREE.Material).transparent = true;
      (grid.material as THREE.Material).opacity = 0.5;
      const [w, d] = [p.width / 2, p.depth / 2];
      const edge = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-w, -d, 0), new THREE.Vector3(w, -d, 0), new THREE.Vector3(w, d, 0), new THREE.Vector3(-w, d, 0)]),
        new THREE.LineBasicMaterial({ color: 0x6b7280 }),
      );
      edge.position.set(p.x, p.y, -0.04);
      this.plates.add(sheet, grid, edge);
    }
    this.scene.add(this.plates);
  }

  /** Re-centre the camera on the current model (and, when shown, the desk around it). */
  /** Giftora: stops drawing and removes the canvas (the 3D view was lost, or is being replaced). */
  stop(): void {
    this.renderer.setAnimationLoop(null);
    this.renderer.domElement.remove();
  }

  frame(): void {
    const box = new THREE.Box3().setFromObject(this.root);
    if (box.isEmpty()) return;
    this.framed = true;
    const scope = box.clone();
    if (this.environment.group.visible) {
      const furniture = this.environment.getFurnitureBounds();
      if (!furniture.isEmpty()) scope.union(furniture);
    }
    const centre = scope.getCenter(new THREE.Vector3());

    // Giftora addition (dated 2026-11-30, see MODIFICATIONS.txt; 5th correction — see
    // GIFTORA_LITHOBOX_CAMERA_FRAMING_FIX_5_REPORT.md): the target is now an explicit 0.50 of the
    // full scene's (product + environment) exact-fit distance — a real, substantial move-in,
    // deliberately allowed to crop the desk environment's outer edges (tabletop rim, parts of the
    // backdrop) per your own priority: product size and completeness over a fully-visible desk.
    // The ONE thing this must never do is clip the *product* itself (its top or bottom) — so the
    // 0.50 target is combined with a separate, independent exact fit computed from the product's
    // own bounds (`box`, not `scope`) alone, and the camera never goes *closer* than whichever of
    // the two needs more distance. This is not "silently changing the 0.50 target": the 0.50
    // multiplier is still applied exactly as requested; the product-only floor only raises the
    // result above that target on the (normally rare) builds where the full-scene 0.50 distance
    // would otherwise have put the product itself outside the frame.
    const FIT_MARGIN = 0.5;
    const sceneDist = exactFitDistance(scope, centre, this.camera) * FIT_MARGIN;
    const productDist = exactFitDistance(box, centre, this.camera) * 1.01; // product-only floor, tiny float-rounding margin
    const dist = Math.max(sceneDist, productDist, 1); // never collapse to (or through) the target

    this.camera.position.copy(centre).add(CAMERA_VIEW_DIR.clone().multiplyScalar(dist));
    this.camera.near = dist / 100;
    this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(centre);
    this.sizeGrid();
  }

  /** A floor grid twice the model's size, under the lowest part. */
  private sizeGrid(): void {
    this.regrid = false;
    const box = new THREE.Box3().setFromObject(this.root);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      (this.grid.material as THREE.Material).dispose();
    }
    const s = Math.ceil((Math.max(size.x, size.y) * 2) / 10) * 10;
    this.grid = new THREE.GridHelper(s, s / 10, 0x9aa0aa, 0xd0d3d8);
    this.grid.rotation.x = Math.PI / 2;
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.5;
    this.grid.visible = !this.plates;
    this.scene.add(this.grid);
    this.placeGrid();
  }

  private apply(): void {
    const planes = this.sectionOn ? [this.section] : [];
    for (const v of this.views) {
      const e = v.part.explode;
      v.mesh.position.set(v.base.x + e[0] * this.explode, v.base.y + e[1] * this.explode, v.base.z + e[2] * this.explode);
      // exploded, a lithophane is still lit as in the lamp: its light point moves with it
      if (v.lit && v.lampAt) (v.lit as THREE.ShaderMaterial).uniforms.lampPos.value.fromArray(explodedLight(v.lampAt.toArray() as Vec3, e, this.explode));
      v.mesh.visible = !this.hidden.has(v.part.id);
      (v.normal as THREE.MeshStandardMaterial).clippingPlanes = planes;
      if (v.lit) v.lit.clippingPlanes = planes;
      v.mesh.material = this.lampOn && v.lit ? v.lit : v.normal;
      for (const c of v.chunks) c.material = v.mesh.material;
      if (v.edges) {
        v.edges.visible = this.edgesOn;
        (v.edges.material as THREE.LineBasicMaterial).clippingPlanes = planes;
      }
    }
  }

  private resize(): void {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // resizing clears the canvas, and the resize comes after this frame's render: draw now, or
    // every step of a drag shows an empty frame (flicker)
    this.renderer.render(this.scene, this.camera);
  }
}
