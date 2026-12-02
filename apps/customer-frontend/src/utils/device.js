// A touch screen that is small, or a device that reports little memory.
// On these the 3D view is the weak point (the browser may drop it, or hand back a blank picture), so the cart picture is
// drawn flat and the order file is kept small.
export function isPhoneDevice() {
  try {
    const small = Math.min(window.screen?.width || 9999, window.screen?.height || 9999) < 700
    const touch = (navigator.maxTouchPoints || 0) > 0
    const lowMemory = typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4
    return (touch && small) || lowMemory
  } catch {
    return false
  }
}
