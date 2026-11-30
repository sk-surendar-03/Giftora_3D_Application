import React from 'react'

export default function LampFactsCard() {
  return (
    <div className="rounded-card border border-line bg-surface p-5 text-ink space-y-3" data-testid="lamp-facts">
      <h4 className="font-sans text-[12px] font-bold uppercase tracking-[0.16em] text-accent m-0">About this lamp</h4>
      <div className="space-y-2 text-[12.5px] text-muted leading-relaxed">
        <p>
          <strong className="text-ink">Three parts:</strong> the lamp is printed in three parts: the lithophane wall, a base with a seat for the lamp, and a top ring.
        </p>
        <p>
          <strong className="text-ink">How the photo shows:</strong> bright parts of your photo print thinner and glow, dark parts print thicker.
        </p>
        <p>
          <strong className="text-ink">Default size:</strong> 100 mm × 130 mm, with a wall up to 3.2 mm thick. You can change the size above.
        </p>
        <p>
          <strong className="text-ink">Your photo stays private:</strong> it stays in your browser while you design.
        </p>
        <p>
          <strong className="text-ink">Checked before printing:</strong> every order is checked (a mesh check) before it is printed.
        </p>
      </div>
    </div>
  )
}
