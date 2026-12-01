import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import ResultsPanel from '../components/ResultsPanel.jsx'
import ParamForm from '../components/ParamForm.jsx'
import { getShapeDefinition } from '../shapes/registry'
import { defaultParams } from '../engine/params'

// Vite compiles JSX with the automatic runtime; tsx here uses the classic one, so shared components that
// do not import React themselves (QuantitySelector) need it in scope.
;(globalThis as unknown as { React: typeof React }).React = React

const noop = () => {}
const shape = getShapeDefinition('cylinder')

const order = {
  quantity: 1,
  onQuantity: noop,
  unitPriceLabel: '₹799',
  totalLabel: '₹799',
  shippingOptions: [{ value: 'a', label: 'Standard (FREE)' }],
  shippingValue: 'a',
  onShipping: noop,
  note: '',
  onNote: noop,
  notice: null,
  requiresAck: false,
  ack: false,
  onAck: noop,
  added: false,
  error: null,
  enabled: true,
  reason: '',
  busy: false,
  phaseLabel: 'Adding',
  signedIn: true,
  onAdd: noop,
}
const download = { busy: null, progress: 0, enabled: true, reason: '', message: '', error: '', onStl: noop, on3mf: noop }
const result = { dimensionsMm: { widthMm: 109, depthMm: 109, heightMm: 138 }, triangleCount: 1000, warnings: [] }

function render(overrides: Record<string, unknown> = {}) {
  const props = {
    shape,
    status: 'ready',
    progress: 1,
    result,
    error: null,
    photo: { name: 'a.jpg' },
    check: {
      parts: [
        { key: 'panel', label: 'Lamp', status: 'VALID' },
        { key: 'cap', label: 'Lid and frame', status: 'NEEDS_REVIEW' },
      ],
      source: 'file',
    },
    download,
    order,
    ...overrides,
  }
  return renderToString(
    <MemoryRouter>
      <ResultsPanel {...(props as never)} />
    </MemoryRouter>
  )
}

test('the panel shows the order and the price, and no downloads or 3D check for customers', () => {
  const html = render()
  for (const text of ['Continue to cart', 'Estimated total', 'Standard (FREE)']) {
    assert.ok(html.includes(text), `missing: ${text}`)
  }
  for (const text of ['Download STL', 'Download 3MF', '3D check', 'No problems found']) {
    assert.ok(!html.includes(text), `should be hidden: ${text}`)
  }
})

test('no wording says a lamp is passed, watertight or ready to print', () => {
  const html = render({
    check: { parts: [{ key: 'panel', label: 'Lamp', status: 'VALID' }], source: 'preview' },
  })
  for (const bad of ['Passed', 'Watertight', 'Print-ready', 'production-ready', 'Production ready']) {
    assert.ok(!html.includes(bad), `found: ${bad}`)
  }
})

test('a blocked lamp disables the order button and shows the reason', () => {
  const html = render({
    order: { ...order, enabled: false, reason: 'The 3D file for this lamp is not print-ready.' },
  })
  assert.match(html, /<button[^>]*disabled[^>]*>[^<]*Continue to cart/)
})

test('signed-out customers see the sign-in label, and success shows a cart link', () => {
  assert.ok(render({ order: { ...order, signedIn: false } }).includes('Sign in to continue'))
  const done = render({ order: { ...order, added: true } })
  assert.ok(done.includes('Added to cart'))
  assert.ok(done.includes('href="/cart"'))
})

test('errors are announced to assistive technology', () => {
  const html = render({
    download: { ...download, error: 'The file could not be built.' },
    order: { ...order, error: 'We could not add this lamp.' },
  })
  assert.ok(html.includes('role="alert"'))
})

test('the parameter form leaves out hidden keys and shows the footer', () => {
  const html = renderToString(
    <ParamForm shapeId="cylinder" params={defaultParams('cylinder')} onChange={noop} hideKeys={['quality']} footer={<div>FOOTER</div>} />
  )
  assert.ok(html.includes('FOOTER'))
  assert.ok(!html.includes('Quick preview'), 'the quality select must be hidden')
  assert.ok(html.includes('Cylinder diameter'))
})
