# Lithophane Lamp Creator: cart and order integration notes

Local only. No schema or migration change, nothing committed or deployed. Clean-room rule kept: nothing here was derived from the Lithobox source.

## Design

Lamp creator designs reuse the existing `LITHOPHANE_DESIGN` item type, the `LithophaneDesign` table and the `/photo-lamp-designs/*` and `/cart/photo-lamp` endpoints. No new table, column, route or item type.

| Piece | How |
|---|---|
| Template ids | `lamp_flat`, `lamp_frame`, `lamp_cylinder`, `lamp_box`, `lamp_arc`, `lamp_polygon`, `lamp_lampshade`, `lamp_ball`, `lamp_ornament`, `lamp_heart` (added to `LITHOPHANE_TEMPLATES`; existing ids untouched) |
| Identity | `designConfig.lamp.imageDigest` = SHA-256 of the edited image as the generator sees it (`computeImageDigest`). Two photos with identical settings are different designs; the same design re-ordered returns the same row |
| Files | panel (`lithophane`) -> `/stl`, `base` -> `/base-stl`, everything else (`lid`, `frame`, `loop`) merged -> `/cap-stl`, preview -> `/preview` |
| Server checks | unchanged: every STL measured by the server, INVALID blocked by default, NEEDS_REVIEW needs the review flag, a client claim can only escalate |
| Price | `priceForLithophane` (shared by cart, checkout, order); one modelled photo, so no extra-photo fee |

## Privacy choice

The customer's photo is never uploaded or stored for lamp creator designs. `photoKeys` is `[]`; only the generated STL/preview files and a fingerprint (digest) are kept. The validator accepts a lamp design with no photo only for `lamp_*` templates; the original Photo Lamp templates still require one. The admin screen states "Customer photo: not stored (privacy)".

## Placeholder prices (FOR OWNER REVIEW)

Each equals the nearest existing template, admin-editable through the existing photo-lamp pricing setting (new ids appear in `getPhotoLampPricingConfig` automatically).

| Template | Base price (INR) | Copied from |
|---|---|---|
| lamp_flat | 699 | rectangle |
| lamp_frame | 699 | rectangle |
| lamp_cylinder | 799 | cylinder |
| lamp_box | 999 | prism_4 |
| lamp_arc | 749 | curved |
| lamp_polygon | 1,299 | lantern_6 |
| lamp_lampshade | 799 | cylinder |
| lamp_ball | 1,099 | moon |
| lamp_ornament | 599 | medallion |
| lamp_heart | 849 | heart |

The browser keeps a mirror of these defaults in `photoLampOrder.js` and `lampOrder.js`; tests fail if either drifts from the backend.

## Pricing parity

`lamp_flat` initially disagreed (browser fallback 79,900 vs backend 69,900 cents) because the Photo Lamp page's default price table did not list the new templates. Fixed by adding the ten defaults to that table. Tests now compare browser and backend for every shape x base on/off x 4 LED choices x 5 volumes (400 combinations), with default and admin-edited prices: 0 differences.

## What the cart API exposes

`GET /cart` items carry `item.lithophane` (= `toPublicLithophaneDesign`): `id`, `title`, `templateId`, `designConfig`, `hasPreview`. That is enough for a thumbnail (`fetchPhotoLampPreviewBlob(designId)`), so no backend change was needed. Checkout review and order items carry the same object (`lithophane` / `lithophaneDesign`).

## Display changes

`Cart.jsx`, `Checkout.jsx` and `OrderItemsList.jsx` had no `LITHOPHANE_DESIGN` branch, so any lamp line showed a blank title and a fallback icon (this also applied to the existing Photo Lamp). A display-only branch now shows the preview thumbnail, title, a "Lithophane lamp" badge, size/base/light, note and shipping. Totals, payment and other item types are untouched. Existing Photo Lamp lines now display properly too.

## Admin

`PhotoLampPackage.jsx` is unchanged. `OrderDetail.jsx` shows shape, dimensions, thickness, base, light, shape settings, photo settings, fingerprint and volume for `lamp_*` designs (`describeLampCreatorDesign`), then the existing mesh check. The permanent "physical features not verified" notice still shows on every order.

## Not done

- **Enable/disable setting:** skipped. A runtime on/off would need a new settings key, a public GET and an admin panel. The frontend flag `lithophaneLamp` in `config/features.js` is the switch for now.
- **Page wiring:** `useAddLampToCart` (hooks/) is not wired into `LithophaneLampCreator.jsx` (the integrator owns the page). Interface: `addToCart({ shapeId, title, params, tone, transform, imageDigest, lighting, parts, capturePreview, meshAcknowledged, quantity, shippingMethod, note })`.
- **Not verified:** a real browser order, a real database, and any slicer opening the files.
