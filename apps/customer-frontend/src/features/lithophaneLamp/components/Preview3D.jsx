/*
 * Viewer derived from Lithobox Creator (https://github.com/Joly0/lithobox-creator), src/ui/viewer.ts,
 * licensed AGPL-3.0-or-later. See ../LICENSE-AGPL and ../THIRD_PARTY.md. Modified for Giftora:
 * React component, Giftora's parts and result shape, toolbar styling.
 */
import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { isUsablePreviewDataUrl } from '../../photoLampStudio/photoLampPreview.js'
import { lampMaterial, thicknessTexture } from './lithobox/lampMaterial.js'
import { addLights, CYLINDER_EXPLODE, EDGE_ANGLE, frameCamera, makeGrid, makePlate, PART_COLORS, plateGrid, rotatedBounds } from './lithobox/viewerKit.js'
import { makeSampler, thicknessFromDarkness } from '../engine/thickness'

const STAGE = '#20232a'
const STAGE_LAMP = '#121418'
// Explode distance of each part for the other shapes (fraction of half the lamp size at 1).
const EXPLODE = { lid: 1, base: -1, frame: 0.6, loop: 1, shade: 0, lithophane: 0, lamp: 0 }
// The cart stores a PNG of at most 1024 px on the long side and 2 MB; smaller sizes are tried if it is too big.
const CAPTURE_SIZES = [1024, 768, 512]
const isLithoName = (n) => n === 'lithophane' || n === 'shade'

function disposeGroup(group) {
  group.traverse((obj) => {
    if (obj.isMesh || obj.isLineSegments || obj.isLine) {
      obj.geometry.dispose()
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      mats.forEach((m) => m.dispose())
    }
  })
  while (group.children.length) group.remove(group.children[0])
}

function lithoSizeLine(result, params) {
  const litho = result?.parts?.find((p) => p.name === 'lithophane')
  if (!litho) return null
  let mnx = Infinity
  let mxx = -Infinity
  let mnz = Infinity
  let mxz = -Infinity
  const pos = litho.positions
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i] < mnx) mnx = pos[i]
    if (pos[i] > mxx) mxx = pos[i]
    if (pos[i + 2] < mnz) mnz = pos[i + 2]
    if (pos[i + 2] > mxz) mxz = pos[i + 2]
  }
  const w = mxx - mnx
  const h = mxz - mnz
  const t = Number(params?.maxThicknessMm)
  const round = result.shapeId === 'cylinder'
  return (
    `Lithophane: ${round ? 'Ø ' : ''}${w.toFixed(0)} × ${h.toFixed(0)} mm` +
    (t > 0 ? `, ${t.toFixed(1)} mm thick` : '') +
    (round && t > 0 ? `, the picture runs ${(Math.PI * (w - t)).toFixed(1)} mm round` : '')
  )
}

// Self-contained preview for generated lamp parts (millimetres, Z up), with Lithobox's viewer toolbar
// and size readout. `message` is shown over the canvas when there is nothing to draw yet.
// `grid` is the photo's thickness grid: with it the cylinder is shown lit from inside, photo visible.
// The ref offers capturePreview(): a PNG data URL of the current view (or null), used for the cart image.
const Preview3D = forwardRef(function Preview3D({ result, message, params, grid, lampOn = false, partColors = null, fullHeight = false }, ref) {
  const hostRef = useRef(null)
  const stateRef = useRef(null)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState({ explode: 0, cut: false, litho: true, lamp: true, outlines: true, print: false })
  const [ms, setMs] = useState(null)
  const setV = (k, v) => setView((o) => ({ ...o, [k]: v }))
  const viewRef = useRef(view)
  viewRef.current = view
  const startedAt = useRef(0)

  const lit = result?.lit
  const canLight = Boolean(lit && grid)

  useImperativeHandle(
    ref,
    () => ({
      capturePreview() {
        const s = stateRef.current
        if (!s || !s.hasContent) return null
        try {
          // Render and read in the same tick: the drawing buffer is not preserved between frames.
          s.render()
          const source = s.renderer.domElement
          const w = source.width
          const h = source.height
          if (!w || !h) return null
          for (const maxSide of CAPTURE_SIZES) {
            const scale = Math.min(1, maxSide / Math.max(w, h))
            const canvas = document.createElement('canvas')
            canvas.width = Math.max(1, Math.round(w * scale))
            canvas.height = Math.max(1, Math.round(h * scale))
            const ctx = canvas.getContext('2d')
            if (!ctx) return null
            ctx.fillStyle = s.lampOn ? STAGE_LAMP : STAGE
            ctx.fillRect(0, 0, canvas.width, canvas.height)
            ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
            const url = canvas.toDataURL('image/png')
            if (isUsablePreviewDataUrl(url)) return url
          }
          return null
        } catch {
          return null
        }
      },
    }),
    []
  )

  useEffect(() => {
    const host = hostRef.current
    if (!host) return undefined
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false })
    } catch {
      setFailed(true)
      return undefined
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setClearColor(0x000000, 0)
    renderer.localClippingEnabled = true
    renderer.domElement.style.position = 'absolute'
    renderer.domElement.style.inset = '0'
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(35, 1, 1, 10000)
    // model space is Z-up millimetres
    camera.up.set(0, 0, 1)
    camera.position.set(0, -300, 200)
    const lights = addLights(scene)
    const root = new THREE.Group()
    scene.add(root)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    // like OrcaSlicer: left drag rotates, middle or right drag moves the view, wheel zooms to the cursor
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }
    controls.zoomToCursor = true
    controls.screenSpacePanning = true

    const render = () => renderer.render(scene, camera)
    // Draw only when something changed (camera moved, settings changed): a continuous loop
    // starves the page on software rendering and made updates take seconds.
    renderer.setAnimationLoop(() => {
      const moved = controls.update()
      const st = stateRef.current
      if (moved || st?.dirty) {
        if (st) st.dirty = false
        render()
      }
    })

    const resize = () => {
      const w = host.clientWidth
      const h = host.clientHeight
      if (w <= 0 || h <= 0) return
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      render()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    resize()

    stateRef.current = { scene, camera, controls, root, lights, render, renderer, hasContent: false, meshes: [], grid: null, plates: null, litMat: null, lampOn: false, dirty: true }

    return () => {
      observer.disconnect()
      renderer.setAnimationLoop(null)
      controls.dispose()
      const s = stateRef.current
      disposeGroup(root)
      if (s?.grid) s.grid.geometry.dispose()
      if (s?.plates) disposeGroup(s.plates)
      s?.litMat?.uniforms.map.value?.dispose()
      s?.litMat?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement)
      stateRef.current = null
    }
  }, [])

  // Time from a settings change to the rebuilt lamp, like Lithobox's "Updated in N ms".
  useEffect(() => {
    startedAt.current = performance.now()
  }, [params, grid])
  useEffect(() => {
    if (result && startedAt.current) setMs(Math.round(performance.now() - startedAt.current))
  }, [result])

  // Build the meshes when the result changes.
  useEffect(() => {
    const s = stateRef.current
    if (!s) return
    disposeGroup(s.root)
    s.meshes = []
    s.hasContent = Boolean(result && result.parts.length)
    if (!s.hasContent) {
      s.dirty = true
      return
    }
    const all = [...result.parts.map((p) => ({ p, preview: false })), ...(result.previewParts || []).map((p) => ({ p, preview: true }))]
    for (const { p: part, preview } of all) {
      const isLitho = isLithoName(part.name)
      const ghost = isLitho || preview
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(part.positions, 3))
      geo.setIndex(new THREE.BufferAttribute(part.indices, 1))
      geo.computeVertexNormals()
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(PART_COLORS[part.name] || part.colorHint || '#efe9df'),
        roughness: 0.65,
        metalness: 0.02,
        transparent: ghost,
        opacity: ghost ? 0.45 : 1,
        depthWrite: !ghost,
        side: THREE.DoubleSide,
      })
      let drawn = geo
      let edges = null
      if (!ghost) {
        // outlines make recesses and slots readable on single-colour parts; creased normals keep
        // sharp edges sharp and round walls smooth
        edges = new THREE.LineSegments(
          new THREE.EdgesGeometry(geo, EDGE_ANGLE),
          new THREE.LineBasicMaterial({ color: 0x1d2127, transparent: true, opacity: 0.45 })
        )
        drawn = toCreasedNormals(geo, (EDGE_ANGLE * Math.PI) / 180)
        geo.dispose()
      }
      const mesh = new THREE.Mesh(drawn, mat)
      mesh.renderOrder = ghost ? 1 : 0
      if (edges) mesh.add(edges)
      mesh.userData = { part, isLitho, isLamp: preview, edges, normal: mat }
      s.root.add(mesh)
      s.meshes.push(mesh)
    }
    const box = new THREE.Box3().setFromObject(s.root)
    s.size = box.getSize(new THREE.Vector3())
    s.box = box
    s.frame = () => {
      const b = new THREE.Box3().setFromObject(s.root)
      if (!b.isEmpty()) frameCamera(s.camera, s.controls, b)
      s.dirty = true
    }
    // floor grid under the lowest real part, twice the model's size
    if (s.grid) {
      s.scene.remove(s.grid)
      s.grid.geometry.dispose()
      s.grid.material.dispose()
    }
    s.grid = makeGrid(s.size)
    s.grid.position.z = Math.min(0, box.min.z) - 0.05
    s.scene.add(s.grid)
    if (!s.framed) {
      s.frame()
      s.framed = true
    }
    s.dirty = true
  }, [result])

  // The picture as the lit shader sees it, for the cylinder with a photo.
  const fit = params?.photoFit === 'contain' ? 'contain' : 'cover'
  const curve = params?.curve === 'linear' ? 'linear' : 'light'
  useEffect(() => {
    const s = stateRef.current
    if (!s) return
    if (s.litMat) {
      s.litMat.uniforms.map.value?.dispose()
      s.litMat.dispose()
      s.litMat = null
    }
    if (canLight && s.hasContent) {
      const T = lit.thicknessMm
      const t0 = lit.minThicknessMm
      const Rm = lit.innerRadiusMm + T / 2
      const H = lit.zTopMm - lit.zBottomMm
      const areaW = 2 * Math.PI * Rm
      const areaH = Math.max(1, H - 2 * lit.marginMm)
      const n = lit.pictureCount || 1
      const sampler = makeSampler(grid, areaW / n, areaH, fit)
      const strip = (u) => ((((u - 0.5) * n + 0.5) % 1) + 1) % 1
      const cols = Math.min(1024, Math.max(64, Math.round(areaW / 0.4)))
      const rows = Math.min(640, Math.max(32, Math.round(areaH / 0.4)))
      const tex = thicknessTexture((u, v) => (thicknessFromDarkness(sampler.at(strip(u), v), t0, T, curve) - t0) / Math.max(T - t0, 1e-6), cols, rows)
      s.litMat = lampMaterial({
        lampPos: [0, 0, lit.lampZMm],
        reach: Math.max(areaW, H) * 0.9,
        minT: t0,
        maxT: T,
        midR: Rm,
        pic: [areaW, areaH],
        zMid: (lit.zTopMm + lit.zBottomMm) / 2,
        areaTop: lit.zTopMm - lit.marginMm,
      })
      s.litMat.uniforms.map.value = tex
      s.litBase = [0, 0, lit.lampZMm]
    }
    s.applyView?.()
    s.dirty = true
  }, [result, grid, fit, curve, canLight])

  // Apply toolbar options (cheap, no rebuild). Declared after the build effects so meshes exist.
  useEffect(() => {
    const s = stateRef.current
    if (!s) return
    s.applyView = () => {
      const v = viewRef.current
      if (!s.meshes.length) return
      const useLit = lampOn && !!s.litMat && !v.print
      s.lampOn = useLit
      for (const l of s.lights) l.light.intensity = l.base * (useLit ? 0.2 : 1)
      s.scene.background = useLit ? new THREE.Color(STAGE_LAMP) : null
      // removes the half facing the default camera
      const planes = v.cut ? [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)] : []
      const maxDim = Math.max(s.size.x, s.size.y, s.size.z)
      const cyl = result?.shapeId === 'cylinder'
      // print view: every printed part on its own plate, in its print orientation
      const printed = s.meshes.filter((m) => !m.userData.isLamp)
      const plates = v.print ? plateGrid(printed.length) : null
      if (s.plates) {
        s.scene.remove(s.plates)
        disposeGroup(s.plates)
        s.plates = null
      }
      if (plates) {
        s.plates = new THREE.Group()
        plates.forEach((p) => s.plates.add(makePlate(p)))
        s.scene.add(s.plates)
      }
      if (s.grid) s.grid.visible = !plates
      if (s.litMat) s.litMat.clippingPlanes = planes
      s.meshes.forEach((m) => {
        const { part, isLitho, isLamp, edges, normal } = m.userData
        m.visible = isLamp ? v.lamp && !v.print : isLitho ? v.litho : true
        normal.clippingPlanes = planes
        normal.color.set((partColors && partColors[part.name]) || PART_COLORS[part.name] || part.colorHint || '#efe9df')
        // print view shows the lithophane as plain plastic, assembled it is a ghost
        const ghost = (isLitho || isLamp) && !(v.print && isLitho)
        normal.transparent = ghost
        normal.opacity = ghost ? 0.45 : 1
        normal.depthWrite = !ghost
        normal.needsUpdate = true
        m.material = useLit && isLitho && !part.tag && s.litMat ? s.litMat : normal
        if (edges) {
          edges.visible = v.outlines
          edges.material.clippingPlanes = planes
        }
        m.position.set(0, 0, 0)
        m.rotation.set(0, 0, 0)
        if (v.print) {
          if (isLamp) return
          const deg = (result?.printRotationXDeg || {})[part.name] || 0
          const b = rotatedBounds(part.positions, deg)
          const pl = plates[printed.indexOf(m)]
          m.rotation.x = (deg * Math.PI) / 180
          m.position.set(pl.x - b.cx, pl.y - b.cy, -b.minZ)
        } else {
          const e = cyl ? CYLINDER_EXPLODE[part.name] || [0, 0, 0] : [0, 0, (EXPLODE[part.name] || 0) * maxDim * 0.5]
          m.position.set(e[0] * v.explode, e[1] * v.explode, e[2] * v.explode)
          // exploded, the lithophane is still lit as in the lamp: the light point moves with it
          if (isLitho && !part.tag && s.litMat) s.litMat.uniforms.lampPos.value.set(s.litBase[0] + m.position.x, s.litBase[1] + m.position.y, s.litBase[2] + m.position.z)
        }
      })
    }
    s.applyView()
    s.dirty = true
  }, [view, result, canLight, grid, fit, curve, lampOn, partColors])

  // Re-frame when entering or leaving the print view (the plates are bigger than the lamp).
  useEffect(() => {
    stateRef.current?.frame?.()
  }, [view.print])

  const dims = result?.dimensionsMm
  const lithoLine = lithoSizeLine(result, params)
  const chk = (key, label) => (
    <label key={key} className="lb-chip">
      <input type="checkbox" className="accent-[#e0953a]" checked={view[key]} onChange={(e) => setV(key, e.target.checked)} />
      {label}
    </label>
  )

  return (
    <div className={`relative w-full overflow-hidden bg-[#20232a] text-neutral-100 ${fullHeight ? 'h-full' : ''}`}>
      <style>{`
        .lb-bar{position:absolute;top:0;left:0;right:0;z-index:1;display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;padding:10px 12px;pointer-events:none}
        .lb-bar>*{pointer-events:auto;background:rgba(40,43,51,.88);border-radius:8px;padding:3px 8px;display:inline-flex;align-items:center;gap:6px;font-size:13.5px;color:#f3f4f6}
        .lb-bar .lb-link{background:transparent;color:#e0953a;padding:4px 2px;cursor:pointer}
        .lb-bar .lb-link:hover{text-decoration:underline}
        .lb-bar .lb-ms{margin-left:auto;font-size:12px;color:#9aa0aa;background:rgba(40,43,51,.7)}
        .lb-chip{cursor:pointer}
        @media (max-width:520px){.lb-bar{padding:8px;gap:6px}.lb-bar>*{font-size:12.5px;padding:3px 7px}}
      `}</style>
      <div className={fullHeight ? 'relative h-full w-full' : 'relative h-[clamp(320px,52vh,460px)] w-full min-[1041px]:h-[clamp(480px,74vh,780px)]'}>
        <div ref={hostRef} className="absolute inset-0" style={{ background: lampOn && canLight && !view.print ? STAGE_LAMP : STAGE }} data-testid="lamp-preview">
          {failed ? (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-[13px] text-neutral-300">
              3D preview is not available in this browser.
            </div>
          ) : message ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center">
              <p className="max-w-[28ch] rounded-control bg-black/60 px-4 py-3 text-[13px] font-medium text-neutral-100 shadow-sm">{message}</p>
            </div>
          ) : null}
        </div>
        <div className="lb-bar" data-testid="lamp-viewbar">
          <label className="lb-chip">
            Explode
            <input
              type="range"
              min="0"
              max="1"
              step="0.02"
              value={view.explode}
              disabled={view.print}
              onChange={(e) => setV('explode', Number(e.target.value))}
              className="w-[90px] accent-[#e0953a] max-[520px]:w-[80px]"
              aria-label="Explode"
            />
          </label>
          {chk('cut', 'Cut open')}
          {chk('litho', 'Show lithophanes')}
          {chk('lamp', 'Show lamp')}
          {chk('outlines', 'Outlines')}
          {chk('print', 'Print view')}
          <button type="button" onClick={() => stateRef.current?.frame?.()} className="lb-link">
            Re-centre
          </button>
          {ms != null ? <span className="lb-ms">Updated in {ms} ms</span> : null}
        </div>
        <div
          className="pointer-events-none absolute bottom-0 left-0 right-0 px-3 pb-2 pt-6 text-[12px] leading-5 text-neutral-300"
          data-testid="lamp-preview-sizes"
          style={{ background: 'linear-gradient(0deg, rgba(32,35,42,.85), transparent)' }}
        >
          {dims ? (
            <>
              <div>
                Outer size: {dims.widthMm.toFixed(1)} × {dims.depthMm.toFixed(1)} × {dims.heightMm.toFixed(1)} mm
              </div>
              {lithoLine ? <div>{lithoLine}</div> : null}
            </>
          ) : (
            <div>Sizes appear once the lamp is built.</div>
          )}
        </div>
      </div>
    </div>
  )
})

export default Preview3D
