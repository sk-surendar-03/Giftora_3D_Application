# Lithophane Lamp Generator — Behavioural and Mathematical Specification

> This specification describes behaviour and mathematics only and contains no source code or identifiers from the reference project; it was written to support an independent implementation.

Audience: an engineer who will implement an independent generator and who has not seen the reference. All parameter names below are invented for this document. Lengths are millimetres, angles are degrees unless stated, `z` is up. "Facts" (formulas, numeric defaults, public file-format rules) are described; no program text is reproduced.

---

## 0. Conventions

- **Picture slot**: a rectangle of size `W x H` (mm) with a full thickness `T`. Slot space: `x` right, `y` up, `z` out of the picture toward the viewer, origin at the slot centre. The flat back of the lithophane lies at `z = -T/2`; the relief surface rises from it to `z = -T/2 + t(x,y)` where `t` is the local thickness.
- **Picture area**: the slot minus a solid border of `margin` on every side (a picture that wraps fully round a cylinder has no left/right border). The border always has full thickness `T`.
- **Thickness range**: `t_min` (brightest photo areas, thinnest plastic) to `T` (darkest areas and border). Dark = thick.
- **Pitch**: grid spacing of the relief in mm. Samples are square (same pitch in both directions), so a photo is never stretched.
- **Print orientation** and **assembled orientation** are different frames; each printable part carries its own rotation into print position.

---

## 1. Feature inventory

### 1.1 Photo input

| Item | Behaviour |
|---|---|
| Accepted data | Whatever the browser can decode into a bitmap. The reference imposes **no** file-type allow-list, no byte limit and no pixel limit; a new implementation should add them (suggested: JPG/PNG/WebP, size and min/max dimension checks, readable errors). |
| Orientation metadata | Honoured: a phone photo that is stored rotated is displayed upright before any other processing. |
| Several photos | A library of photos; each picture slot of a lamp gets its own photo with its own crop and tone settings. Photos are kept on the device only (never uploaded). |
| Sample picture | A procedurally drawn demo photo (gradient sky, sun disc, two hill silhouettes, a text label) is offered so people can try the tool without a photo. |

### 1.2 Per-slot photo placement and tone

| Control | Range | Default | Meaning |
|---|---|---|---|
| Fit mode | cover / contain | cover | Cover: the photo fills the picture area and the overflow is cropped. Contain: the whole photo fits inside; uncovered area is white. |
| Zoom | >= 1 | 1 | Multiplies the cover/contain scale. |
| Horizontal / vertical offset | -1 .. +1 | 0 | Moves the photo within the overflow that sticks out beyond the area: -1 is one extreme, +1 the other, 0 centred. If nothing sticks out in an axis the offset has no effect there. |
| Rotation | any degrees, clockwise | 0 | The scale that covers/contains is computed from the **rotated** photo's bounding box. |
| Flip horizontal / vertical | on/off | off | Mirrors the photo about its own centre before placement. |
| Exposure | -2 .. +2 stops | 0 | Multiplies brightness by 2^stops. |
| Contrast | -1 .. +1 | 0 | Scales distance from mid-grey. |
| Highlights | -1 .. +1 | 0 | Brightens/darkens light tones only. |
| Shadows | -1 .. +1 | 0 | Brightens/darkens dark tones only. |
| Sharpness | 0 .. 2 | 0.5 | Unsharp mask; compensates for light spreading inside the plastic. |

Order of operations for a picture slot: place the photo (flip, rotate, scale, offset) on a white canvas the size of the sampling grid -> convert each pixel to grey -> apply tone controls -> apply sharpening. White canvas means uncovered areas become thin/bright.

### 1.3 Global settings (shared by all shapes)

| Setting | Range | Default |
|---|---|---|
| Panel (lithophane) full thickness `T` | 1 .. 8 mm | 3.2 (ornament: 2.8) |
| Minimum (brightest) thickness `t_min` | 0.3 .. 3 mm; always limited to at most `T - 0.2` | 1.0 |
| Brightness-to-thickness curve | "light" or "linear" | light |
| Quality (sampling pitch) | draft / normal / fine = 0.5 / 0.3 / 0.2 mm | normal |
| Live-preview pitch | fixed | 0.6 mm |
| Picture border `margin` | 1 .. 10 mm | 2 |
| Breakaway support fins | on/off, size small/normal/large | on, normal (flat and arc shapes only) |
| Colour lithophane | on/off (flat pictures only; see 2.6) | off |
| Printer bed size | 100 .. 600 mm | 256 (only used for "too big for the bed" warnings) |
| Fit clearances (slot, magnets, power tray, disc, holder, hood, frame, spider) | 0 .. 2 mm style ranges | slot 0.7 (play of picture in its groove, split half per side), slot width 0.7, plug 0.2, magnet 0.2, bank 1.1, tray 0.35, disc 0.25, holder 0.2, hood 0.35, frame 0.25, spider 0.35 |

Every parameter has a type, min, max, step, default and an optional "only visible when" rule. A "sanitise" step fills missing or out-of-range values from defaults so an old saved project or share link can never produce NaN geometry. Some settings are in an "advanced" group hidden by default.

### 1.4 Shared lamp-base settings

Used by every shape that stands on a base with a light.

| Setting | Range | Default | Meaning |
|---|---|---|---|
| Base height | 5 .. 60 | 10 | Top of the base above the floor. |
| Lamp (puck light) diameter | 20 .. 200 | 64 | Round recess for a flat LED puck. |
| Lamp seat depth | 0 .. 20 | 1 | Depth of that recess below the base top. |
| Steel disc recess | on/off; diameter 5..120 (35), depth 0.2..5 (0.8); "keep cable slot clear of it" on | off | Pocket in the floor of the seat for the steel disc of magnetic-base bulbs. |
| Groove depth | 1 .. 10 | 2.5 (4 for round shapes) | How far the lithophane's lower edge sits inside the base. |
| Base rim | 2 .. 20 (ball: up to 30, default 6) | 4 | Solid margin of the base around the groove. |
| Cable mode | bottom / side / custom / none | bottom | Preset cable holes: *bottom* = slot of width 9 running from 0.4 to 0.94 of the lamp radius; *side* = width 13, from 0.5 of the radius to the radius plus 16 mm. *custom* gives width 9 (3..60), length 17 (3..120) and centre offset 21.5 (0..100). The slot always runs toward +Y (the back) from the lamp centre and is moved outward if needed to stay clear of the steel-disc recess. |
| Cable channel | on/off; width 8 (3..30); depth 5 (2..30) | on | A groove in the underside running from the cable hole to the back edge. |
| Base text | up to 40 chars; style raised / engraved / inlay; size 2..40 (5); font; depth 0.2..3 (0.6); optional second colour when raised | empty | Text on the front of the base; shrinks to fit; inlay/second-colour text becomes a separate volume for a second filament. |
| Battery/power tray (optional) | height 8..80 (22), joint magnets/pegs/none, charge slot, power-bank pocket, switch (none/rocker/slide/round), LED window | off | A separate tray printed under the base that holds a power bank. Out of scope for a first implementation. |

### 1.5 Closure options for shapes with corner posts (box, polygon, light box)

Five joint types between lid and posts: *plug + magnet* (default), *plug*, *magnet*, *snap latch*, *pegs*. Parameters: lid thickness 3..20 (6), top ledge 1.5..20 (2.5), lid groove 1..8 (3), plug depth 2..25 (4), plug taper 0..10 deg (1), magnet diameter 2..15 (5) and height 1..10 (2), latch length 5..25 (10), latch thickness 0.8..3 (1.6), latch hook 0.3..2 (0.8), peg size 1.5..6 (3). Each joint adds material to the posts and the lid and cuts matching sockets; the plug socket is a square placed where the post has the most room (found by a one-dimensional search along the corner bisector). If a magnet does not fit, the generator warns and suggests a larger post.

### 1.6 Per-shape parameter summary

| Shape | Main parameters (range, default) |
|---|---|
| Flat lithophane | width 40..300 (150), height 40..300 (150), picture-format preset (keeps width/height at a photo ratio), lighting: light box / stand / plain / frame; plain may have a hanging loop (hole 2..12, default 5). Light box: light depth 30..200 (70), wall 1.2..6 (2.4), post size (default 12). Stand: lamp distance 10..150 (40), holder depth 2..30 (8). Frame: depth 15..60 (25), rim 5..30 (8), strip width 4..20 (10), keyholes on, foot on. |
| Photo frame | the flat shape with the "frame" lighting above. |
| Cylinder lamp | diameter 50..250 (100), height 40..300 (130), thickness 1..8 (3.2), picture count 1..4 (1), lighting base / plain, top ring on, optional round picture in the top ring (off), ring ledge. |
| Box lamp | panel width 40..300 (156), height 40..300 (156), optional different side width, thickness 3.2, top picture on/off (on), slot engagement 2..10 (4), post size 8..30 (14.5), corner radius 0..12 (3), face inset 0.8..6 (1.5), closure options. |
| Arc lamp | arc width 40..300 (150), height 30..300 (100), outer radius 40..1000 (150), thickness 3.2, lighting base / stand / plain; stand uses lamp distance and holder depth as above. |
| Polygon lamp | sides 3, 5, 6 or 8; panel width (default 80), height (default 100); same post/closure options as the box. |
| Lampshade | shade cone / cylinder; top diameter 50..300 (120); bottom diameter 50..300 (180, cone only); height 40..300 (150); thickness 3.2; picture count 1..4; mount pendant / table / lamp foot; socket E27 or E14 (hole 41 / 29 mm, 30..50 / 20..40); spider separate/joined; spokes 3 or 4; foot: spider edge top/bottom, ring height 0..300 (40); table: puck or socket (socket room 20..100, default 45). |
| Ball lamp | diameter 60..300 (200), height from cut to top 40..300 (185), thickness 3.2, picture band bottom -80..70 deg (-40) and top -70..85 deg (55), projection front / band / conformal (front), wrap width 60..360 deg (180; band/conformal), front width 30..160 deg (100), front blend 0..100 % (50), optional back photo (front projection only), mount standalone/base, standalone cable hole (on), base lamp puck/socket, socket inside the ball (M10x1 tube), optional small feet (height 2..30, default 6). |
| Ornament | outline circle / star / hexagon / heart, size 30..200 (80), thickness 2.8, hanging loop on (hole 2..12, default 5). Presets: circle 60, star 80, heart 70. |
| Heart lamp | width 40..300 (120), height 40..300 (110), flat-bottom width 0..80 (25), lighting stand / base / plain (default stand), loop on for the plain variant. Presets: 90x82, 120x110, 160x146. |

Presets exist for cylinder (small 80x100, medium 100x130, tall 100x180), arc (100x75 r100, 150x100 r150, 200x130 r200) and ball (replacement 200/185 standalone; small globe 160/146 on a base; large globe 250/236; low globe 200/185 with socket inside).

---

## 2. Image to thickness

### 2.1 Grey value
For each sampled pixel with gamma-encoded channels `R,G,B` in 0..255: `L = (0.299 R + 0.587 G + 0.114 B) / 255` (the classic video weights, applied directly to the encoded values — not linearised first). Sampling is bilinear.

### 2.2 Tone mapping (per pixel, in this order)
1. `v = L * 2^exposure`.
2. `v = (v - 0.5) * (1 + contrast) + 0.5`.
3. Shadows: `v += shadows * 0.35 * (1 - S(0, 0.55, v))` where `S(a,b,x)` is the standard cubic Hermite smoothstep (clamp `u=(x-a)/(b-a)` to 0..1, then `u*u*(3-2u)`).
4. Highlights: `v += highlights * 0.35 * S(0.45, 1, v)`.
5. Clamp to 0..1.

### 2.3 Sharpening
Blur the toned grey grid with a separable box blur whose radius in samples is `max(1, round(0.8 mm / pitch))` (so the radius is about 0.8 mm at any resolution); edges average only existing samples. Then `out = clamp(v + sharpness * (v - blur))`.

### 2.4 Grid size
Picture area `Wp x Hp` = slot size minus margins (never below 1 mm). Sampling grid = `round(Wp / pitch)` by `round(Hp / pitch)` samples (minimum 2). The relief vertex grid spans the whole slot including the border: `round(W / pitch) + 1` by `round(H / pitch) + 1` points. Example: a 100 mm wide picture at "fine" (0.2 mm) needs about 500 samples across.

### 2.5 Brightness to thickness
The default "light" curve chooses the plastic thickness so that the **transmitted light matches the photo's light**, using exponential absorption.

- Absorption constant of white PLA: `k = 1.55 per mm` (natural-log units; this is the green-channel rate used in the preview).
- Convert the toned grey `l` (0..1, gamma-encoded) to linear light `Y = srgb_to_linear(l)` with the standard sRGB transfer function (`l/12.92` below 0.04045, else `((l+0.055)/1.055)^2.4`).
- Floor: `F = exp(-k * (T - t_min))` (the light the thickest plastic still lets through).
- Thickness: `t = t_min - ln( F + (1 - F) * Y ) / k`.

Checks: `Y=1 -> t = t_min`; `Y=0 -> t = T`. If `T <= t_min` the result is simply `t_min`. The alternative "linear" curve is `t = t_min + (1 - l) * (T - t_min)`. Pixels outside the picture area (border, plain caps, outline margin) get `t = T` (a ball's plain caps use `t_min` instead, see 3.9). If no photo is placed the panel is plain white: `t = t_min` over the picture area.

### 2.6 Optional: colour lithophane (flat pictures only)
A second family of output that tints the light with thin layers of cyan, magenta and yellow filament behind a white relief. Summary of the model (can be left out of a first release):
- Printed face down. Bottom to top: 0.2 mm white base, then colour layers of 0.1 mm each (maximum count 2..12, default 7, further limited by `T - 0.2 - 0.3 - 0.2`), then the white relief which keeps at least 0.3 mm above the colour stack.
- One layer of a filament with linear colour `c` lets through, per channel, `max(c, 0.03)^(1/5)`; five layers show the filament's own colour.
- Colour is resolved on cells of 0.44 mm. For each cell the photo's colour is converted to linear light, divided by its brightest channel (the "filter wanted"), and the stack `(nC, nM, nY)` with `nC+nM+nY <= layers` is chosen to minimise the squared difference of **log** transmissions (target floored at ln 0.02) plus `1e-4` per layer used; choices are cached on a 6-bit-per-channel quantisation.
- The white relief then must show the brightness `fromLinear( min(1, toLinear(l) / Y_filter) )` where `Y_filter` is the stack's luminance (0.2126 R + 0.7152 G + 0.0722 B), so that light through relief plus colour equals the photo's brightness.
- Each filament becomes a nested solid (cyan lowest, magenta reaching past it, yellow past both) so later volumes win in the slicer; volumes are ordered white, yellow, magenta, cyan; cells without colour keep a 0.01 mm skin so the solid stays closed. Default filament colours cyan `#0086D6`, magenta `#EC008C`, yellow `#F4EE2A`. All numbers are estimates meant to be tuned on a test print.

### 2.7 Preview and export agree
The live preview recomputes the same thickness law per pixel from a finer image texture and uses it to attenuate light, so what you see matches what prints (section 5).

---

## 3. Shapes

General method: every shape is a **set of parts** (printable solids) plus a list of **picture slots**. A slot describes where a lithophane goes and how the photo maps onto it (flat, wrapped round an axis, a cone, a sphere, an outline). Holders, bases, lids, rings, spiders, frames and so on are separate solids built with solid boolean operations (union, difference, intersection) on a robust mesh-boolean kernel (a WASM manifold-based kernel in the reference; any equivalent that guarantees manifold output works). The **lithophane panels themselves are built directly from the height grid, with no booleans** (section 3.0), so even a million-triangle panel is fast and always closed.

### 3.0 Building a lithophane mesh from a height grid

**Flat panel** (`n` columns by `m` rows of grid points, `x_i = -W/2 + i W/(n-1)`, `y_j = H/2 - j H/(m-1)`):
- Relief vertices at `(x_i, y_j, -T/2 + t_ij)`.
- A boundary loop of vertices runs once round the grid edge (top row left to right, right column down, bottom row right to left, left column up). A duplicate loop at the back plane `z = -T/2` is created beneath it.
- Triangles: two per relief cell, facing +z; a fan over the back loop around a centre vertex, facing -z; and two triangles per boundary segment as side walls, facing outward. Winding is counter-clockwise seen from outside, so face normals point out of the solid.
- Counts: about `2(n-1)(m-1) + 6(n+m)` triangles.

**Fully wrapped tube** (cylinder lamp, lampshade): the grid's first and last columns coincide, so the last column is dropped and column indices wrap modulo `n-1`: the surface closes on itself with no seam vertices duplicated and no side walls. Triangles about `4 (n-1) m`.

**Open arc**: all columns kept, side end-walls added.

For each wrapped vertex at angle `a` and height `y`: back vertex at back radius `r_b(y)`, relief vertex at `r_b(y) + t / s` where `s = sqrt(1 + slope^2)` (`slope = 0` for a cylinder), and the vertical coordinate shifted by `- t * slope / s` for a cone, so relief stands at right angles to the wall.

**Top and bottom rings**: a closed row of triangles between relief and back at the first and last row.

**Outline-shaped relief** (ornament, heart, round top picture): build the full rectangular relief as above, then intersect the result with an extruded outline prism using the boolean kernel. The picture area is the outline shrunk inward by `margin`; the margin keeps full thickness.

**Inside/outside orientation**: guaranteed by construction (relief facing outward, back facing the axis or -z, walls outward). A viewer can check the sign of the total signed volume as a sanity test.

### 3.1 Flat lithophane
Slot `W x H` (default 150 x 150), thickness `T`. Four lighting variants:

1. **Plain**: only the lithophane, optionally with a hanging loop (see 3.8 for loop geometry).
2. **Light box**: a base plate with a groove for the picture's lower edge, a lamp seat and cable hole (section 1.4), plus a "hood": a separate open box part (corner posts, walls of 2.4 mm, a top plate) that closes over the picture with the closure options of 1.5. The distance from the picture to the lamp is "light depth" (default 70). The picture is held between the hood and the base groove with the clearances of 1.3. *(Exact hood geometry: NOT VERIFIED — not read in detail.)*
3. **Stand**: a foot with a groove for the picture and an upright holder behind it that carries a puck light (a cup of depth 8, wall 2.4), at a configurable distance (default 40) behind the picture. The holder plugs into a tenon socket in the foot.
4. **Frame**: see 3.2.

Print orientation: the picture is printed **standing on its bottom edge** (rotated 90 degrees about X), optionally with breakaway support fins along the lower area; with a hanging loop or an outline it prints lying flat, picture up. Colour pictures print lying flat, face down.

### 3.2 Photo frame (flat picture in an LED-strip frame)
Constants (mm): front lip thickness 2 and it overlaps 3 mm of the picture's border; back wall 2.4; back insert wall 2; frame rim (outside border around the picture) 8 (5..30); depth 25 (15..60); LED strip groove width 10 (4..20).

Construction (outer size `Wo = W + 2 rim`, `Ho = H + 2 rim`):
- Outer block `Wo x D x Ho`, minus a front window (picture size shrunk by 3 mm per side, through the front lip), minus a cavity for the picture plus clearance (sized `W+2g` where `g` = half the slot width-clearance) running from behind the lip to the back.
- A back plate (full outer size, 2.4 thick) plus an insert: a thin rectangular wall (the cavity shrunk by the frame clearance, wall 2) that presses the picture against the front lip.
- An LED-strip groove is cut round the **inside** of the insert, centred halfway between the picture's back and the back plate, width = strip width.
- A cable notch 12 mm wide at the bottom centre of the back, from the groove level down through the bottom edge.
- Optional two key-hole slots in the back plate at `x = ±Wo/4`, 15 mm below the top rim: a round hole (radius 4) with a slot above it (4 wide, 8 tall, top end rounded to radius 2) so a screw head can slide up.
- Optional foot: a block of height 8 with a slot (groove depth 5) the frame stands in, reaching 20 mm in front of and behind the frame, with rounded corners.
- The picture slot sits inside the frame against the lip, facing outward (-Y). Parts print: frame face down, back plate flat on its back, foot flat.

### 3.3 Cylinder lamp
Outer radius `Ro = D/2`; thickness `T`; back (inner) radius `Ri = Ro - T`. Picture width = circumference at mid-wall `2π (Ri + T/2)`. The picture's middle faces the viewer (front, -Y). With `pictureCount = N > 1` the picture area is divided into `N` equal strips side by side (each with its own photo), the first centred on the front, the rest following round; one single relief and one print.

Base (with a lamp): a disc of radius `Ro + g + rim` (g = slot clearance/2) and height `baseHeight`, minus a ring groove (inner radius `Ri - g`, outer `Ro + g`, from `baseHeight - groove` to above the top), minus the lamp seat, steel disc recess and cable cuts of 1.4. The base also takes curved text (up to 120 degrees of arc) on its front, and optionally a battery tray underneath.

Top ring (optional): an annulus on top of the tube's upper edge; thickness 2, lip reaching 2 mm inward over the tube edge; a groove cut from below receives the tube. With a round picture in the ring: a pocket of radius `Ri - 2g - 1.2` is cut and the round lithophane snaps in from below behind a ledge (ledge 2.5, face skin 1.5). The ring prints upside down.

The lithophane tube prints **upright** on its own with no supports.

### 3.4 Box lamp
Four flat lithophanes stand in grooves in a base plate and slide into slots in four corner posts; an optional fifth picture sits in the lid. Posts are square corners of the rounded footprint, run from the base top up to the lid, and are printed with the base as one solid. Dimensions follow the generic regular-polygon rule below with `n = 4` (angle `φ = 45`), except that the box may use a different width on its two axes ("rectangular" option). The lid is a rounded rectangle of thickness 6 with envelope cuts for the picture tops and the chosen closure.

### 3.5 Polygon lamp (3, 5, 6 or 8 sides) — and the general rule for post-and-panel lamps
Let `n` = number of sides, `φ = π / n`, panel width `Wp`, thickness `T`, half slot play `g` (across thickness) and `gw` (along width), slot engagement `e`, post size `P`, face inset `a`, minimum wall 1.2.
- Distance from the centre to each picture's mid-plane: `plane = max( (Wp/2 + P - e)/tan φ , T/2 + g + (Wp/2 + g)/tan φ + 1.2/(1 - cos 2φ) )`. The first term makes each side as long as its picture plus a post at each end; the second keeps neighbouring grooves from cutting into each other.
- Apothem (centre to outer face) = `plane + T/2 + a`; corner radius = `apothem / cos φ`.
- Side `i` faces the direction `-90 + i * 360/n` degrees: side 0 faces the front (-Y), the rest follow anticlockwise seen from above. Its corner post lies on the bisector `+φ` from the side's normal.
- The base is the polygon plate with posts at each corner; the lid is the polygon, open in the middle, holding the pictures' top edges; the optional top picture is a polygon of apothem `plane - T/2 - 2g - 1.2`.
- Cable and lamp must stay inside radius `plane - T/2 - g`.
- Closure sockets sit on each corner's bisector, at the distance that maximises the free room (a golden-section search over the bisector).

### 3.6 Arc lamp
A lithophane bent into a circular arc, outside facing the viewer. Outer radius `Ro` (min `T + 5`), `Ri = Ro - T`, mid radius `Rm = Ro - T/2`. Picture width `W` is measured **along the arc at mid thickness**, so the half-angle is `W / (2 Rm)`; if that exceeds 90 degrees it is clamped with a warning. A grid column at slot coordinate `x` sits at angle `x / Rm`. Side borders and two end walls are kept (open arc). The lower edge sits in a groove cut as an annular sector (from `Ri - g` to `Ro + g`, angle ± (half-angle + gw/Rm)). Base options: **base with a lamp** (footprint = a disc of radius `Ro + g + rim` intersected with a rectangle cut straight at the back and sides, lamp centre behind the arc's middle at `Ri - g - 2.5 - lampRadius`), **open stand** (the flat stand's upright puck holder behind the arc), or **feet** (two blocks each holding 25 mm of the arc ends, floor 2). The arc stands on its own while printing, with optional support fins.

### 3.7 Lampshade
Cone or cylinder lithophane, the relief outside. Outer radii: top `Rt`, bottom `Rb` (cylinder: equal); `slope = (Rt - Rb) / height`, slant factor `s = sqrt(1 + slope^2)`. Wall thickness is measured at right angles to the wall, so inner radii are `R - T·s`; `T` is clamped so the smallest inner radius stays at least 1 mm. Rows run along the slant (their length is `height · s`). Photo width = circumference at mid-wall. `pictureCount` strips as for the cylinder.

Mounts:
- **Pendant**: an inward rim at the top edge (2 thick, 5 wide) lets the shade hang from a **spider** clamped by the ceiling socket's shade ring. The spider is a separate part (ring 3 high, 5 wide, hub wall 6 round the socket hole, 3 or 4 spokes 6 wide) or joined to the rim and printed as one piece. The shade prints upside down with the rim on the bed.
- **Table**: bottom edge in a cone-shaped groove of a round base holding a puck light (seat as in 1.4) or a lamp-socket drum (hollow base with a 3 mm top plate and 2.4 mm wall, socket hole 41 / 29 mm, a notch for the cable).
- **Lamp foot**: the foot's upright socket clamps a separate spider whose slanted spokes (hulls from the socket plate to an outer ring) reach the shade's bottom edge (the shade stands on the ring; a collar 2 high centres it) or a rim at its top.
A warning appears if the wall leans out by more than 45 degrees in print orientation.

### 3.8 Ornament and hanging loop
Outline kinds (all in slot space, centred on their bounding box, corners anticlockwise):
- **Circle**: radius `size/2`.
- **Hexagon**: flat top and bottom; `size` across the corners; apothem `(size/2) cos 30`.
- **Star**: five points, one up, outer radius `size/2`, inner radius ratio 0.45; vertices alternate outer/inner at 36-degree steps starting at 90 degrees.
- **Heart**: the classic parametric curve `x = 16 sin^3 t`, `y = 13 cos t - 5 cos 2t - 2 cos 3t - cos 4t` sampled at 60 equal parameter steps, then scaled independently to the requested width and height and centred. For the ornament the height is `0.9 x size`; for the heart lamp width/height are set directly.
- **Flat-bottomed heart**: to let a heart stand, its point is cut flat: find by bisection (50 iterations) the height at which the heart is exactly `flat` mm wide (in scaled terms), then clip the outline below that height with a single straight cut (polygon clipping by one half-plane).
The slot is the outline's bounding box; the relief is built on the rectangle and intersected with the outline (3.0). An ornament prints lying flat, picture up.

**Hanging loop** (same thickness as the picture): width `Lw = hole + 2 max(2.5, hole/2)`; ring centre at `y = (highest point of the outline's top edge across the loop width) + 1 + hole/2`; the loop is a disc of radius `Lw/2` unioned with a tab (box of width `Lw`) reaching from `margin` below the **lowest** point of the top edge across the loop width up to the ring centre, minus the hole. When the outline is not a rectangle the picture area (outline shrunk by `margin`, rounded joins) is subtracted from the loop so it covers only the border band, also beside a heart's dip. The loop is a second volume of the same slicer object as the picture.

### 3.9 Ball lamp
A hollow ball with a flat cut at the bottom; the photo covers a latitude band, with plain, thin caps above and below.

Geometry: outer radius `Ro = D/2`, thickness `T`, inner `Ri = Ro - T`, mid radius `Rm = Ri + T/2`. `c = totalHeight - Ro` is the height of the ball's centre above the cut (limited to `5 <= c <= Ri - 10`). Opening radius at the cut `= sqrt(Ri^2 - c^2)`. Slot width = full circumference `2π Rm`; the rows run along the meridian from just below the cut up to the pole, spaced `pitch` along the mid-wall arc; the bottom row's points are projected onto the cut plane (so the ball stands flat); the last row stops half a row short of the pole and two extra vertices (relief and back) close it like a fan. Vertex position: radius `Ri + t` at longitude `λ` (from the front) and latitude `φ`.

The plain caps use `t_min`; the strip just above the cut keeps full thickness `T` for a width of `margin` (so the rim is stiff). The band (default -40 to +55 degrees, but kept at least `margin` above the cut and at least 10 mm tall and below the pole) is where the photo appears. Texture coordinates `(u, v)` in 0..1 (`v = 0` top of the photo) by projection:
- **Band**: `u = even(λ) / even(around/2) / 2 + 0.5`, `v = (even(φt - φm) - even(φ - φm)) / (even(φt - φm) - even(φb - φm))`, where `φm` is the band's middle latitude, `even(a) = (1 - b) a + b sign(a) sin(min(|a|, 90 deg))` and `b` is the blend (`1 - slider`). The photo's width reaches `around` (60..360 deg) of the way round.
- **Conformal**: `u = λ / around + 0.5`, `v = (M(φt) - M(φ)) / (M(φt) - M(φb))` with `M(φ) = ln tan(π/4 + φ/2)` (Mercator), so shapes keep their proportions.
- **Front** (default): the photo is centred on the front of the band. For a point at angular distance `c` from the picture's centre, direction `ψ`, the radial distance in the photo plane is `ρ(c) = (1 - b) sin c + b · 2 tan(c/2)`: `b = 0` is an orthographic view from straight ahead, `b = 1` is stereographic (shape-true near the middle). `(u,v)` follow from `ρ` normalised by `ρ(halfWidth)` horizontally and `ρ(halfBandHeight)` vertically; points more than `min(171 deg, 2 · halfWidth)` away from the centre are outside the picture. An optional **second photo** shows on the back hemisphere (the ball is turned half a turn about the vertical axis and the same projection used; photo 1 on the front, photo 2 on the back).
The picture's physical size in mm for cropping the photo is derived from the projection: `front`: `2 Rm ρ(halfWidth)` by `2 Rm ρ(halfBandHeight)`; `conformal`: `around · Rm` by `Rm (M(φt) - M(φb))`; `band`: `2 Rm · even(around/2)` by `Rm (even(φt - φm) - even(φb - φm))`.

Optional cable hole (standalone ball): a round hole of radius 7.5 whose centre is 12 mm above the cut at the **seam (back)**, expressed on the surface with the horizontal distance reduced by `cos(latitude)` so it comes out round; cells inside are removed and walls are added around the hole.

Mounts: **standalone** (the cut rim stands over an existing lamp fitting) or on a **base**: a disc with a lamp seat (puck) or a hollow socket drum; with the socket standing **inside** the ball a low plate carries an M10x1 threaded tube hole (10.5), a recess of radius 11 and depth 6 for the nut underneath, and an 8 mm cable channel; three small feet (radius 5, height default 6) near the rim optionally lift the base. The ball prints upright on its cut rim.

### 3.10 Heart lamp
The flat lithophane (3.1) with a heart outline slot (3.8): width and height as set, point cut flat to `flat` mm so it stands in a **heart-shaped groove** in a foot (puck light behind it), or lies flat in the foot, or is plain with a hanging loop on the top edge beside the dip. The light-box lighting is not offered for hearts. It prints lying flat, picture up.

### 3.11 Boolean operations by part (what is subtracted from what, and why)

| Part | Built as |
|---|---|
| Round base | cylinder minus groove annulus minus lamp seat minus steel-disc pocket minus cable hole and channel minus power-tray magnet/peg holes (if any); text added/cut on the front. |
| Box/polygon body | polygon or rounded-rectangle plate union posts and closure adds, minus the picture envelopes (picture size plus clearance, full height) minus lamp/cable/closure cuts. |
| Lid | plate minus the envelopes of the picture tops (with extra clearance) minus top-picture pocket and ledge window, plus snap tabs for the top picture, then the closure. |
| Top ring / lid with round picture | annulus minus groove, minus pocket, plus snap tabs. |
| Frame | outer block minus window minus cavity; back = plate union insert minus strip groove, cable notch, keyholes. |
| Stand foot | block minus groove minus tenon socket for the holder. |
| Spider | hub annulus union spokes (boxes or hulls) union ring, minus socket hole. |
| Outline relief | rectangular relief intersect outline prism. |
| Support fins | breakaway fins under flat or arc pictures (a lattice of thin vertical fins on a small footprint); not needed for fully round shapes. |

---

## 4. Export

### 4.1 STL (binary)
80-byte header (text unused), then a 32-bit little-endian triangle count, then per triangle 50 bytes: a normal (3 x float32), three vertices (9 x float32), and a 2-byte attribute count (zero). Coordinates in millimetres, **z up**. The normal is recomputed from the vertex winding (cross product of two edges, normalised, a zero vector when degenerate). One STL per part; several parts are packed into a ZIP. No ASCII STL. Write with plain scalar variables, not per-triangle arrays: a large export can hold millions of triangles.

### 4.2 Plain 3MF (core specification)
A 3MF file is a ZIP-based Open Packaging Conventions package:
- `[Content_Types].xml` with default types for `.rels` and `.model`;
- `_rels/.rels` with one relationship to `/3D/3dmodel.model`;
- `3D/3dmodel.model`, an XML document in the core 3MF namespace with `unit="millimeter"`, metadata (title, application), a `resources` section containing one `object` (type `model`) per part with a `mesh` (a vertex list then a triangle list of three vertex indices), and a `build` section with one `item` per object whose `transform` has 12 numbers (a 3x3 rotation/scale matrix then a translation).
Parts are placed side by side along X with a 10 mm gap, each rotated into its print orientation and dropped onto `z = 0`. Large meshes are written in chunks of about 20,000 elements so no huge string is held in memory.

### 4.3 Bambu Studio / OrcaSlicer style 3MF (layout used by those slicers)
Same package plus slicer-specific parts. Facts about the layout:
- The model declares the production extension namespace (required), and gives UUID-style identifiers to the build, each object and each component.
- Each printable object is a **component object** referencing mesh objects stored in a **separate model file** (`3D/Objects/...`) via a path-qualified component reference; the root model's build item carries the translation that centres the object on its plate and `printable="1"`. One component per volume lets several volumes (for example raised text in a second filament) belong to one slicer object.
- `Metadata/model_settings.config` (XML) lists each object with metadata entries: its name, a default filament (`extruder`) number, any per-object slicer settings as key/value pairs (examples used: infill density `100%`, brim type none or outer-only with a width, layer height for colour pictures), and one `part` entry per volume (id, subtype `normal_part`, name, identity matrix, its filament number). It also lists **plates**: one plate per object with an id, a name, and a `model_instance` linking the object id and instance 0.
- Plate positions follow the slicer's grid: columns = `ceil(sqrt(count))`, each plate offset by `1.2 x bed size` from the next; the object is centred on its plate's bed.
- A project-settings file (`Metadata/project_settings.config`, JSON) and slicer version tags are **only** included when the user supplies a profile saved from their own slicer; without it no printer profile is embedded, and slicers import geometry, names and per-object settings only. (Adding slicer version tags without project settings makes OrcaSlicer show a "geometry data only" warning, so the tags are skipped in that case.)
- Printing orientation per part: panels stand upright (rotated 90 degrees about X), a ring prints upside down (180 degrees about X), outline pictures and loops lie flat; colour pictures print face down.
Whether Bambu Studio and OrcaSlicer open such a package without error was **not verified** by the author of this spec; test it.

### 4.4 Project files and sharing (optional)
A project file is a ZIP holding the settings and the original photos with their placement. A share link carries the settings (not photos) in the URL. Both are optional extras.

---

## 5. Live preview

### 5.1 What is shown
A 3D view with orbit/zoom/pan; assembled, exploded (parts slide apart along per-part directions: lithophanes move out of their face, round pictures lift up, bases drop) and print-layout views; a section cut; the lithophane shown **lit from inside the lamp**. Non-printed stand-ins (plain ghost solids) show a lithophane's slot until a photo is placed; a preview lamp (a puck, a bulb) shows where the light is.

### 5.2 Light-transmission law (used in the shader)
For each visible fragment of a lithophane seen from its front:
1. Determine the photo coordinate: flat panels from the slot coordinates; round shapes recompute `x` from the angle per pixel (interpolating `x` would smear the picture into the strip where its edges meet); balls from longitude/latitude with the projection of 3.9; outline pictures test the outline mask (with the border at full thickness).
2. Read the darkness `d = 1 - l` from a **finer texture** than the preview mesh (8-bit single channel, mipmapped, anisotropy about 4). The texture is blurred slightly (box blur radius `0.25 mm / pitch`) because light scatters about a quarter millimetre sideways in the plastic. Rounds shapes choose the mip level from the slower of two derivatives so the seam does not show.
3. Thickness `t` from the same brightness-to-thickness law as 2.5 (the shader inlines it).
4. Transmitted colour `lampColour * exp(-a * max(t - t_min, 0))` with **per-channel absorption** `a = (1.35, 1.55, 1.85) per mm` (red, green, blue), lamp colour `(1.0, 0.95, 0.87)`: thin areas glow warm white, thick areas go amber to brown. Colour lithophanes multiply by the cell's filter colour.
5. Multiply by the lamp's irradiance at the fragment relative to its value at the picture's middle: `irr = max(cos(angle between lamp-to-point and the surface normal), 0) / (1 + (distance / reach)^2)`.
6. Soft highlight roll-off `x' = min(1.25 x / (1 + 0.25 x), 1)` and gamma `1/2.2` to screen colour.
7. If the fragment is seen from the lamp's side (the camera is behind the surface), draw plain, lit plastic instead: the picture only shows on the far side.
Where the lamp is: the shape's own preview lamp if it lights the picture's back at a cosine of at least 0.15, otherwise a virtual lamp placed `0.6 x the picture's longer side` straight behind the picture's centre; round pictures are lit from inside (the shape's lamp, else the axis centre). In the exploded view the lamp moves with its picture.

### 5.3 Consistency with export
Same slot layout, same photo placement and tone, same thickness law, same projection mathematics; only the mesh resolution differs (preview 0.6 mm, export 0.2-0.5 mm).

---

## 6. Edge cases and quality rules

- **Thickness**: `t_min` is limited to `T - 0.2`; `t_min >= 0.3`; the picture border and caps are guaranteed full or minimum thickness as specified.
- **Grid**: at least 2 x 2 points; picture area at least 1 mm; samples are square.
- **Wraps**: a full wrap drops the duplicated last column; an arc wider than a half circle is clamped with a warning; cone wall thickness is clamped so inner radius >= 1 mm; ball cut height must satisfy `5 <= c <= Ri - 10`; ball band must be at least 10 mm and stay clear of the pole (conformal projection is undefined at the pole).
- **Size/fit warnings** (examples): lamp puck too large for the opening; cable slot outside the groove; base too thin for groove plus seat; lid too thin for its groove; magnet does not fit (suggests a larger post); object wider than the printer bed; wall leans more than 45 degrees; spider does not fit; power tray overlaps text.
- **Clearances** are per side half of the set slot clearance (across thickness) and half of the width clearance (along width).
- **Large builds**: panel meshes build in well under a second at a million triangles because no booleans are used; boolean builds and the final assembly run in a **background worker** with the geometry kernel; the main thread only decodes photos and samples them on a canvas, then posts the sampled grids (typed arrays) to the worker; results come back as transferable typed arrays; the worker also pre-computes the preview's normals and splits the relief into GPU-sized pieces so the page does not stall. A new request supersedes the old one (cancellation); there is no hard triangle or memory cap in the reference — an implementation must add one.
- **Persistence**: settings and photos are saved on the device between visits; every storage call may fail (private windows) and must not break the page.
- **Privacy**: photos never leave the device in the reference. Only an optional anonymous visit counter and an optional feedback form make network calls; an integration should remove both.

---

## 7. Ambiguities and items NOT VERIFIED

- Exact geometry of the light-box hood, the flat-picture stand holder and the power/battery tray: only their parameters and general role were read — NOT VERIFIED in detail.
- Text-on-curve construction (base and ring text) and font handling: NOT VERIFIED.
- Dimensions of support fins: NOT VERIFIED (only that they are optional breakaway fins).
- Whether Bambu Studio and OrcaSlicer open the exported 3MF cleanly: NOT VERIFIED (no slicer and nothing executed).
- Whether every shape variant produces a watertight solid: NOT VERIFIED (not run); a validator should check edge-use counts and signed volume.
- Colour-lithophane constants are described by the original authors as estimates needing a test print; the thickness law and absorption rates likewise are estimates and should be calibrated on the real filament.
- Exact limits on photo size/format are absent in the reference; values in 1.1 are recommendations, not facts about the reference.
- How the live preview chooses between assembled / print views for each shape: summarised only.
