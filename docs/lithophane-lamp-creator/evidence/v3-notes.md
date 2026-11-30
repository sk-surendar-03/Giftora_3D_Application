# v3 notes (cylinder, Lithobox port)

- Screens: v3-cylinder-1440.png, v3-cylinder-390.png, v3-pictures-1440.png (step 2, lamp lit), v3-advanced-1440.png, v3-ctl-*.png (every toolbar control clicked in real Edge).
- Layout: CylinderStudio.jsx (two tabs, settings cards, viewer, bottom bar with Base/Top ring colours, STL (zip), 3MF, Order this lamp -> scrolls to the Giftora order panel below). Other shapes keep the old page.
- Update time: was 4-9 s. Cause: continuous requestAnimationFrame render loop on software GL (swiftshader) starving the main thread. Now renders on demand; measured 0.7-1.2 s (includes the 200 ms debounce) in headless Edge with software GL.
- Lit photo view is shown on the "Add pictures" tab (as Lithobox does); the default "cover" fit shows only a band of a portrait photo across a 304 mm wrap.
- Other 9 shapes: all build and show a canvas, 0 page errors (v3-shapes run).
- Not ported: "Pictures around" (engine wraps one picture), "Clearances" card (no matching engine settings), per-part filament colour is viewer-only, header is Giftora's site header not Lithobox's.
