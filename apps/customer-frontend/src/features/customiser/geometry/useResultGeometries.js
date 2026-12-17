import { useEffect, useMemo, useRef } from 'react'
import { meshBufferToThreeGeometry } from './meshBufferToThreeGeometry.js'

/**
 * Converts a GeometryResult's baseMesh/reliefMesh (and the optional third
 * accentMesh) into THREE.BufferGeometry instances, disposing the previous set
 * whenever a new result arrives (or this unmounts) to avoid leaking GPU buffers.
 * @param {import('./model/types').GeometryResult|null} result
 */
export function useResultGeometries(result) {
  const geometries = useMemo(() => {
    if (!result) return { baseGeometry: null, reliefGeometry: null, accentGeometry: null }
    return {
      baseGeometry: meshBufferToThreeGeometry(result.baseMesh),
      reliefGeometry: meshBufferToThreeGeometry(result.reliefMesh),
      accentGeometry: result.accentMesh ? meshBufferToThreeGeometry(result.accentMesh) : null,
    }
  }, [result])

  const previousRef = useRef(null)
  const disposeAll = (set) => {
    set?.baseGeometry?.dispose()
    set?.reliefGeometry?.dispose()
    set?.accentGeometry?.dispose()
  }
  useEffect(() => {
    const previous = previousRef.current
    previousRef.current = geometries
    if (previous && previous !== geometries) disposeAll(previous)
  }, [geometries])

  useEffect(() => {
    return () => {
      disposeAll(previousRef.current)
      previousRef.current = null
    }
  }, [])

  return geometries
}
