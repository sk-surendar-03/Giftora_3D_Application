import { useEffect, useRef } from 'react'

// The pill row of the studios scrolls sideways on a phone: bring the current studio's pill into view, once, by moving
// the ROW only (never the page: an element's own scrollIntoView would also scroll the whole page to the top).
// The pill is the element marked with data-active-pill.
export default function useScrollActivePill() {
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    const pill = document.querySelector('[data-active-pill]')
    const row = pill?.parentElement
    if (!pill || !row) return
    done.current = true
    if (row.scrollWidth <= row.clientWidth) return
    row.scrollTo({ left: Math.max(0, pill.offsetLeft - row.offsetLeft - (row.clientWidth - pill.offsetWidth) / 2) })
  })
}
