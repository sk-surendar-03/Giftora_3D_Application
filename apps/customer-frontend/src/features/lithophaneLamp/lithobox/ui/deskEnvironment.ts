// Ported from the Giftora fork of Lithobox Creator (src/ui/deskEnvironment.ts in lithobox-creator-source.zip, based on https://github.com/Joly0/lithobox-creator commit 3049a2e), AGPL-3.0-or-later. See LICENSE-AGPL and THIRD_PARTY.md in the folder above. Unchanged from the fork.
// Giftora addition (dated 2026-11-29, see MODIFICATIONS.txt): a reusable, lightweight desktop
// "product photography" backdrop for the 3D preview — a wooden table, a monitor, a keyboard and
// a small stack of books, built once from simple primitive geometry (no external 3D assets, no
// new dependency) and shared unchanged across every shape. It is added to the Viewer's `scene`
// directly, never to `root` (the group `setParts()` fills with the customer's actual product
// parts and the group `frame()` measures for the camera), so it can never affect camera framing,
// double-click re-centring (which only ray-casts product meshes), or STL/3MF export — those read
// raw mesh buffers from the geometry Worker's result, never anything in the Three.js scene, and
// this module is not imported by src/export/** or src/geometry/**.
//
// Built in an ordinary Y-up local space (Y = height, Z = depth/front-back, X = left-right, the
// same convention Three.js examples normally use), then the whole thing is wrapped in one `rig`
// group rotated exactly like the viewer's own existing floor GridHelper
// (`rig.rotation.x = Math.PI / 2`) to seat it correctly in this app's Z-up, millimetre model
// space (see viewer.ts's own comment: "model space is Z-up millimetres").
import * as THREE from 'three';

const WOOD = 0x6b4a2f;
const WOOD_DARK = 0x4a3220;
const MONITOR_BODY = 0x1a1c20;
const MONITOR_SCREEN = 0x0c0e12;
const KEYBOARD_BODY = 0x24262b;
const BOOK_COLOURS = [0x8a3b3b, 0x3b5a8a, 0x3b7a52];

export interface DeskEnvironmentHandle {
  group: THREE.Group;
  /** A small warm light near the monitor/table, dimmed unless the lamp view is on. */
  glow: THREE.PointLight;
  /** Resize/retint the tabletop and reposition props to fit a model this wide, seating the
   * surface at `groundZ` (the same z the existing floor grid already sits at). Cheap: reuses
   * geometries/materials, only updates transforms and the tabletop's own plane size. */
  fit(modelWidth: number, groundZ: number): void;
  setVisible(on: boolean): void;
  setLampGlow(on: boolean): void;
  /** World-space bounds of the furniture only (table/monitor/keyboard/books — not the backdrop
   * plane or the light), for the camera to widen its framing enough to avoid clipping them,
   * without moving where the camera is actually looking (see viewer.ts's `frame()`). */
  getFurnitureBounds(): THREE.Box3;
  dispose(): void;
}

function block(w: number, h: number, d: number, color: number, roughness = 0.75): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds the shared desk backdrop once. Everything is parented under one THREE.Group so it can
 * be added/removed/disposed as a single unit; `fit()` is the only thing called again per build.
 */
export function createDeskEnvironment(): DeskEnvironmentHandle {
  const group = new THREE.Group();
  group.name = 'giftora-desk-environment';
  // local Y-up rig, reoriented into this app's Z-up model space (see the file comment above)
  const rig = new THREE.Group();
  group.add(rig);

  // ---------------------------------------------------------------- tabletop (local Y = 0 plane)
  const tableMat = new THREE.MeshStandardMaterial({ color: WOOD, roughness: 0.55, metalness: 0.04 });
  const tableTop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), tableMat);
  tableTop.rotation.x = -Math.PI / 2; // lies flat, normal +Y
  tableTop.receiveShadow = true;
  const tableEdge = block(1, 12, 1, WOOD_DARK, 0.6); // a thin front slab-edge, resized in fit()
  tableEdge.castShadow = false;
  rig.add(tableTop, tableEdge);

  // ---------------------------------------------------------------- monitor (placed toward -Z, "back")
  const monitor = new THREE.Group();
  const monitorStandBase = block(90, 6, 60, MONITOR_BODY, 0.5);
  monitorStandBase.position.set(0, 3, 0);
  const monitorStandNeck = block(14, 60, 10, MONITOR_BODY, 0.5);
  monitorStandNeck.position.set(0, 36, 0);
  const monitorPanel = block(260, 150, 10, MONITOR_BODY, 0.4);
  monitorPanel.position.set(0, 141, -4);
  monitorPanel.rotation.x = 0.04; // a faint backward tilt, like a real monitor
  const monitorScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 132),
    new THREE.MeshStandardMaterial({ color: MONITOR_SCREEN, roughness: 0.25, metalness: 0.2, emissive: 0x0a0c10, emissiveIntensity: 0.4 }),
  );
  monitorScreen.position.set(0, 141, 1.1);
  monitorScreen.rotation.x = 0.04;
  monitor.add(monitorStandBase, monitorStandNeck, monitorPanel, monitorScreen);
  rig.add(monitor);

  // ---------------------------------------------------------------- keyboard (placed toward +Z, "front")
  const keyboard = new THREE.Group();
  const keyboardBody = block(300, 14, 110, KEYBOARD_BODY, 0.7);
  keyboardBody.position.y = 7;
  const keyboardMat = new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.6 });
  const keyRows = new THREE.InstancedMesh(new THREE.BoxGeometry(16, 6, 16), keyboardMat, 5 * 12);
  let keyIndex = 0;
  const m4 = new THREE.Matrix4();
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 12; col++) {
      m4.makeTranslation(-132 + col * 24, 17, -40 + row * 20);
      keyRows.setMatrixAt(keyIndex++, m4);
    }
  }
  keyRows.instanceMatrix.needsUpdate = true;
  keyRows.castShadow = true;
  keyboard.add(keyboardBody, keyRows);
  rig.add(keyboard);

  // ---------------------------------------------------------------- book stack (placed to one side)
  const books = new THREE.Group();
  const bookSizes: [number, number, number][] = [
    [150, 22, 200],
    [138, 20, 184],
    [120, 18, 160],
  ];
  let stackY = 0;
  bookSizes.forEach(([w, h, d], i) => {
    const b = block(w, h, d, BOOK_COLOURS[i % BOOK_COLOURS.length], 0.8);
    b.position.set((i - 1) * 4, stackY + h / 2, (i - 1) * 3);
    b.rotation.y = (i - 1) * 0.06;
    stackY += h;
    books.add(b);
  });
  rig.add(books);

  // ---------------------------------------------------------------- subtle room backdrop
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.95, side: THREE.DoubleSide }),
  );
  rig.add(backdrop);

  // a small warm point light near the monitor: dim in the normal view, brighter with the lamp on
  const glow = new THREE.PointLight(0xffb86b, 0.25, 0, 2);
  rig.add(glow);

  // seat the whole Y-up rig into this app's Z-up model space, same convention as the floor grid
  rig.rotation.x = Math.PI / 2;

  /**
   * The approved TOP VIEW layout (see GIFTORA_LITHOBOX_DESKTOP_WORKSPACE_IMPLEMENTATION_REPORT.md
   * §2 for the diagram this follows exactly):
   *
   *                        BACK OF DESK
   *                  ┌──────────────────┐
   *                  │ MONITOR + STAND   │   back-centre of the *tabletop* (not of the product —
   *                  └──────────────────┘   the tabletop itself is widened to the right of the
   *   ┌───────────────────────┐ ┌──────────────────┐   product so its own centre falls there)
   *   │                       │ │   BOOK STACK      │   upper-right (back-right)
   *   │  LITHOBOX PRODUCT     │ └──────────────────┘
   *   │  (left display zone,  │ ┌──────────────────┐
   *   │   world x = 0, never  │ │   KEYBOARD        │   lower-right (front-right)
   *   │   moved — see §3)     │ └──────────────────┘
   *   └───────────────────────┘
   *                   WOODEN TABLETOP — FRONT EDGE
   *
   * The product itself is never repositioned (its own build() output already sits at world
   * x ≈ 0); instead the table and every prop are laid out so the product's existing position
   * becomes the table's *left* zone, and the right-hand column (books above, keyboard below)
   * and the monitor are placed relative to that — not the other way around.
   */
  function fit(modelWidth: number, groundZ: number): void {
    const LEFT_MARGIN = 60; // clearance left of the product, table edge to product's bounds
    const PRODUCT_GAP = 50; // clearance between the product zone and the right-hand column
    const RIGHT_MARGIN = 50; // clearance right of the right-hand column, table edge
    const ZONE_GAP = 36; // clearance between the books (above) and keyboard (below)

    // left (product) zone: wide enough to clear the actual product bounds, computed fresh from
    // the current model every time — never one fixed size shared by every shape
    const productZoneWidth = Math.max(260, modelWidth * 1.5);
    const productZoneHalfW = productZoneWidth / 2;

    // right-hand column (books above, keyboard below): sized off the same product width so the
    // whole composition scales together, not off a separate fixed constant
    const rightZoneWidth = Math.max(220, modelWidth * 1.1);

    const tableMinX = -productZoneHalfW - LEFT_MARGIN;
    const tableMaxX = productZoneHalfW + PRODUCT_GAP + rightZoneWidth + RIGHT_MARGIN;
    const tableWidth = tableMaxX - tableMinX;
    const tableCentreX = (tableMinX + tableMaxX) / 2; // where "back-centre" actually falls
    const rightColumnX = productZoneHalfW + PRODUCT_GAP + rightZoneWidth / 2;

    const tableDepth = Math.max(420, modelWidth * 1.6);
    const halfDepth = tableDepth / 2;
    const zoneDepth = (tableDepth - ZONE_GAP) / 2;

    tableTop.geometry.dispose();
    tableTop.geometry = new THREE.PlaneGeometry(tableWidth, tableDepth);
    tableTop.position.x = tableCentreX;
    tableEdge.scale.set(tableWidth, 1, 12);
    tableEdge.position.set(tableCentreX, -6, halfDepth + 1);

    // monitor: back-centre of the tabletop (per the approved layout — centred on the table's own
    // width, which is deliberately offset to the right of the product so this lands correctly)
    monitor.position.set(tableCentreX, 0, -halfDepth + tableDepth * 0.12);

    // books: upper-right (back half of the right-hand column)
    books.position.set(rightColumnX, 0, -halfDepth + zoneDepth / 2);

    // keyboard: lower-right / front-right (front half of the right-hand column, below the books)
    keyboard.position.set(rightColumnX, 0, halfDepth - zoneDepth / 2);

    backdrop.geometry.dispose();
    backdrop.geometry = new THREE.PlaneGeometry(tableWidth * 1.6, tableWidth * 0.9);
    backdrop.position.set(tableCentreX, tableWidth * 0.4, -halfDepth - 40);

    glow.position.set(tableCentreX, 140, -halfDepth + 10);

    group.position.z = groundZ;
  }

  function setVisible(on: boolean): void {
    group.visible = on;
  }

  function getFurnitureBounds(): THREE.Box3 {
    const box = new THREE.Box3();
    for (const o of [tableTop, tableEdge, monitor, keyboard, books]) box.union(new THREE.Box3().setFromObject(o));
    return box;
  }

  function setLampGlow(on: boolean): void {
    glow.intensity = on ? 1.1 : 0.25;
  }

  function dispose(): void {
    group.traverse((o) => {
      const mesh = o as THREE.Mesh & { isInstancedMesh?: boolean };
      mesh.geometry?.dispose?.();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
  }

  return { group, glow, fit, setVisible, setLampGlow, getFurnitureBounds, dispose };
}
