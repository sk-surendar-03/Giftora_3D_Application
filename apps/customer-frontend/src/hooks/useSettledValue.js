import { useEffect, useState } from 'react'

// Follows `value` only after it has stopped changing for `ms`. The 3D models are rebuilt from the settled value, so
// typing a name or a link stays smooth and the model is not rebuilt (and the view does not stall) on every key.
// Returns [settledValue, isPending].
export default function useSettledValue(value, ms = 250) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    if (Object.is(value, settled)) return undefined
    const t = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(t)
  }, [value, settled, ms])
  return [settled, !Object.is(value, settled)]
}
