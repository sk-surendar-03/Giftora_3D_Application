# v4 notes (cylinder finished)

Screens: v4-cylinder-1440/390.png, v4-pictures3-1440.png, v4-pictures-tab-lit-1440.png, v4-top-lithophane-1440.png, v4-ctl-*.png, v4-about-1440.png.

Added: Pictures around (1-4, the photo repeats N times round the tube, first centred on the front; viewer shader mirrors it), Clearances card (slot thickness total 0-2 mm, drives groove play of base and ring), Lithophane on the top (round disc built by a polar-grid panel, pocket and ledge in the ring; ledge setting in advanced), default fit "Whole photo" for the cylinder, Lithobox-style app bar (title, Back to Giftora, AGPL source link, Save/Open project as JSON, About, Cart, language), site header/footer hidden on this screen only, camera framing 1.28x, full-height layout.

Tested in Edge: pictures=3, clearance 1.5, top lithophane on, ring off, lighting plain, Cut open, Explode, Show lithophanes, Show lamp, Outlines, Print view, Add pictures tab (lit), About dialog, 390 px layout; 0 page errors; update times 0.5-1.0 s (software GL).

Residual differences vs reference: no snap tabs on the top lithophane disc (it is not retained mechanically); one photo repeated for N pictures (Giftora has a single photo, Lithobox one per slot); language select has English only; Save project writes a Giftora JSON, not Lithobox's format; Clearances card has only the slot clearance (magnet/battery clearances need parts Giftora does not build); mobile stacks viewer, bar, then settings; fonts/logo are Giftora's.
