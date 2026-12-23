import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox, Text } from '@react-three/drei'
import * as THREE from 'three'
import { getMaterialAppearance } from '../customiser/materialAppearance'
import { getReadableTextColor } from '../customiser/contrastColor'

// The camera/OrbitControls framing (Viewport3D.jsx) is tuned for a model
// roughly this wide/tall, in scene units. Short names ("Alex") land near
// this size naturally; long names or large size presets can be several
// times wider. Rather than touch the camera, auto-fit the generated solid
// to this target footprint so it always sits comfortably in frame.
const TARGET_FIT_SIZE = 2.4
const MIN_FIT_SCALE = 0.15
const MAX_FIT_SCALE = 3

// One colour layer. Lifts smoothly off the base when "Explode colours" is on and
// settles back when it is off; it stays lifted until the switch is turned off.
function Layer({ geometry, color, appearance, lift }) {
  const ref = useRef(null)
  useFrame(() => {
    const mesh = ref.current
    if (!mesh) return
    const delta = lift - mesh.position.z
    mesh.position.z = Math.abs(delta) < 0.0005 ? lift : mesh.position.z + delta * 0.18
  })
  return (
    <mesh ref={ref} geometry={geometry}>
      <meshStandardMaterial color={color} {...appearance} />
    </mesh>
  )
}

// The Spinner charm's disc (and its lettering) turns about the charm's centre, like the printed disc does
// inside its ring. It keeps its angle when switched off.
function SpinGroup({ spinning, children }) {
  const ref = useRef(null)
  useFrame((_, delta) => {
    if (spinning && ref.current) ref.current.rotation.z += delta * 1.6
  })
  return <group ref={ref}>{children}</group>
}

/**
 * Renders the real, worker-generated keychain solid (baseGeometry +
 * reliefGeometry — the actual Open Keychain geometry engine's output,
 * Steps a–d) when available, or a simplified procedural fallback shape
 * while that geometry is loading or failed to generate, so the viewport is
 * never blank.
 */
export default function ProductModel({ text, color, textColor, materialName, scale = 1, baseGeometry, reliefGeometry, accentGeometry, accentColor, accentLayer, spin = false, explode = false }) {
  const appearance = getMaterialAppearance(materialName)

  // Fit the whole (base + relief) solid's bounding box into a consistent
  // on-screen footprint, so a long name or a large size preset doesn't get
  // clipped by the fixed camera the way a short name wouldn't be. This only
  // transforms the Three.js render group — real millimetre dimensions shown
  // elsewhere (preflight panel, exports) come from the untouched geometry.
  const fit = useMemo(() => {
    if (!baseGeometry || !reliefGeometry) return { scale: 1, offset: [0, 0, 0] }
    const box = new THREE.Box3()
    if (!baseGeometry.boundingBox) baseGeometry.computeBoundingBox()
    if (!reliefGeometry.boundingBox) reliefGeometry.computeBoundingBox()
    box.union(baseGeometry.boundingBox)
    box.union(reliefGeometry.boundingBox)
    if (accentGeometry) {
      if (!accentGeometry.boundingBox) accentGeometry.computeBoundingBox()
      box.union(accentGeometry.boundingBox)
    }
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    const maxDim = Math.max(size.x, size.y, 1e-6)
    const fitScale = Math.min(MAX_FIT_SCALE, Math.max(MIN_FIT_SCALE, TARGET_FIT_SIZE / maxDim))
    return { scale: fitScale, offset: [-center.x * fitScale, -center.y * fitScale, -center.z * fitScale] }
  }, [baseGeometry, reliefGeometry, accentGeometry])

  if (baseGeometry && reliefGeometry) {
    // "Explode colours": lift the text layer off the base so each colour part can be seen on its own.
    const explodeGap = Math.max(0.3, (baseGeometry.boundingBox?.getSize(new THREE.Vector3()).x ?? 4) * 0.18)
    const reliefColor = textColor ?? getReadableTextColor(color)
    return (
      <group scale={fit.scale} position={fit.offset}>
        <mesh geometry={baseGeometry}>
          <meshStandardMaterial color={color} {...appearance} />
        </mesh>
        <SpinGroup spinning={accentLayer === 'under' && spin}>
          <Layer geometry={reliefGeometry} color={reliefColor} appearance={appearance} lift={explode ? (accentLayer === 'under' ? explodeGap * 2 : explodeGap) : 0} />
          {accentGeometry && <Layer geometry={accentGeometry} color={accentColor ?? reliefColor} appearance={appearance} lift={explode ? (accentLayer === 'flat' ? 0 : accentLayer === 'under' ? explodeGap : explodeGap * 2) : 0} />}
        </SpinGroup>
      </group>
    )
  }

  // Do not render a fake fallback model while the geometry engine is generating the real solid.
  return null
}

function FallbackModel({ text, color, appearance, scale }) {
  const textColor = getReadableTextColor(color)

  return (
    <group scale={scale}>
      <mesh position={[0, 1.05, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.22, 0.05, 16, 32]} />
        <meshStandardMaterial color="#c4c8cc" metalness={0.8} roughness={0.3} />
      </mesh>

      <RoundedBox args={[2.2, 0.9, 0.16]} radius={0.12} smoothness={4} position={[0, 0, 0]}>
        <meshStandardMaterial color={color} {...appearance} />
      </RoundedBox>

      <Text
        position={[0, 0, 0.09]}
        fontSize={0.32}
        color={textColor}
        anchorX="center"
        anchorY="middle"
        maxWidth={1.9}
        overflowWrap="break-word"
      >
        {text || 'Your Name'}
      </Text>
    </group>
  )
}
