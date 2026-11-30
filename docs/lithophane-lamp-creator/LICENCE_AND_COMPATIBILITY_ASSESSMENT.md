# Lithobox Creator: Licence and Compatibility Assessment

Date: 2026-11-28. Status: assessment only. **No code has been written or copied.**
This is engineering analysis, **not legal advice**. A lawyer must confirm the conclusions in section 3 before any decision that depends on them.

Evidence tags: `[V]` verified by reading the cloned repository or Giftora source this session; `[I]` inferred; `NOT VERIFIED` could not be established.

## 1. Decision needed

Your brief says to stop and ask for approval if a significant licensing issue appears. One does:

> **Lithobox Creator is AGPL-3.0-or-later. Compiling its code into the Giftora React bundle would make the whole customer-frontend bundle AGPL, with its complete source offered to every site visitor.**

Recommended choice: see section 5. Nothing gets implemented until you choose an option.

## 2. Lithobox facts

| Item | Finding |
|---|---|
| Repository | `Joly0/lithobox-creator`; created 2026-10-25, last push 2026-11-20; 3 stars, 0 forks, 0 open issues [V, GitHub API] |
| Licence | GNU AGPL v3, unmodified FSF text in `LICENSE` [V]; `package.json` says `AGPL-3.0-or-later` [V]; README says "v3.0 or later" [V]. GitHub reports plain `AGPL-3.0`. |
| Per-file licence headers | **None.** 0 files in `src`, `server`, `test` contain an SPDX line or copyright line [V]. The licence applies through `LICENSE`, `package.json` and the README only. |
| Copyright holder | Not stated in code. Git author "Joly0": 57 of 60 commits, the other 3 are dependabot. Effectively **one human holder** [I]. |
| CLA / NOTICE / trademark file | None found [V]. |
| Extra terms on STL/3MF output or the hosted service | None found in the repo [V]. |
| Stack | TypeScript, Vite, vanilla DOM (**not React**), three 0.187.0, manifold-3d 3.5.5, opentype.js [V]. |
| Runtime dependency licences | three MIT; opentype.js MIT; manifold-3d Apache-2.0 [V via registry]. All compatible with AGPLv3. |
| Transitive copyleft | LGPL libvips (optional native binaries of `sharp`) and MPL lightningcss (dev only). Not shipped to a browser bundle [I]. |
| Fonts | 5 fonts under SIL OFL 1.1, each OFL text beside the font [V]. Commercial use allowed; OFL text must travel with them; fonts can't be sold alone; modified fonts can't use the Reserved Font Names. |
| Other assets | Favicons and app icons in `public/`: provenance **NOT VERIFIED**. Do not reuse any Lithobox branding. |
| Notices inside `manifold.wasm` | **NOT VERIFIED.** Likely bundles other C++ libraries; their licences were not checked. |
| Hosted-service calls | `index.html` line 44 loads `https://api.lithobox.app/lb.js` (Umami analytics with a hard-coded site id) [V]. `src/ui/feedback.ts` line 6 hard-codes `https://feedback.lithobox.app/` and sends text, up to 3 screenshots and browser details [V]. These must be removed in any reuse. |
| Upload limits | None. No allow-list, file-size cap or dimension cap found (grep of `src` returned only a ZIP-reader hit) [V]. |
| Backend / cart | None. Client-only tool [V]. |

## 3. AGPL obligations (engineering reading)

1. **Serving the generator to customers is conveying it.** Even unmodified, you must offer the Corresponding Source of the build you ship and pass on the licence (section 6).
2. **Section 13 (network use).** If you modify the program, you must prominently offer every user who interacts with it over a network the source of your modified version, for example a visible "Source code" link to a published fork or tag.
3. **Notices to keep.** The LICENSE text, any copyright statements, a prominent note of your modifications with dates (section 5a), and a way for users to view the licence in the UI (5d). Add attribution such as "based on Lithobox Creator by Joly0". The AGPL grants no trademark rights, so do not use the Lithobox name or logo, and replace the 3MF `Application` metadata string.
4. **Combined work versus separate program.**
   - **Compiled into our bundle** (shared module graph, shared state, imported functions): one work based on the program. The whole customer-frontend bundle would have to be AGPL with source offered to all users.
   - **Separate program** with its own build, talking to Giftora only through a narrow interface (URL parameters, `postMessage` JSON, HTTP): the Giftora site is plausibly an "aggregate" and keeps its own licence. The generator build, and every change we make to it, is AGPL and must be published.
   - Tight coupling moves toward a combined work. **This boundary is the point a lawyer must confirm.**
5. **Iframe or link to a separate build** does not reduce the generator's own obligations, but supports the arm's-length argument for Giftora's code. Hosting an unmodified build still requires a source offer.
6. **Generated output.** Section 2 says output is covered only if it is itself a covered work. A customer's STL or 3MF is not the program's code, and no separate output terms exist in the repo [I].
7. **Our backend** (Node, Express, Prisma) is never conveyed to users, so it stays out of scope unless it embeds AGPL code.

## 4. Technical compatibility

- **Runs fully in the browser** [V]: Web Worker plus manifold-3d WASM for geometry, canvas sampling on the main thread, no server calls for generation.
- **All ten requested shapes are really implemented** [V `src/shapes/index.ts`]: box, panel (flat and frame), cylinder, arc, polygon, shade (lampshade), sphere (ball), ornament, heart. Each has real `build()` code, not stubs.
- **Preview matches export** [V]: one thickness function (`ABSORB_PER_MM = 1.55`, `mesh.ts:220`) is used for both the shader and the mesh, with per-colour-channel absorption `(1.35, 1.55, 1.85)` in `lampmaterial.ts:51`.
- **Square pixels, 0.2 / 0.3 / 0.5 mm grids** [V]: no stretch; a 100 mm picture at fine quality is about 500 samples wide.
- **Exports** [V]: binary STL (zipped per part); plain 3MF; Bambu/Orca-layout 3MF with per-object settings. Whether Bambu Studio or OrcaSlicer opens the files cleanly is **NOT VERIFIED**. No slicer is installed on this machine.
- **Gaps against your brief:** no JPG/PNG/WebP allow-list or size and dimension limits; no cart, checkout or accounts; UI is not React; hard-coded analytics and feedback URLs; no runtime mesh validation shown to the user.

**What Giftora already has** (`apps/customer-frontend/src/features/photoLampStudio`, 7,600 lines) [V]: upload with type, 15 MB and 200 px checks; crop, zoom, rotate and flip; brightness, contrast, gamma and sharpness; live 3D preview; real mesh validator; STL, 3MF, OBJ, PLY and GLB export. **Missing:** an exposure control and opening/closure settings. The base's LED cavity and cable slot settings exist, but the generator ignores them.

**Shapes today:** rectangle (flat), arc (curved) and circular are valid. Cylinder needs review. Box (four-sided), polygon (hexagonal), ball (moon) and heart exist but have **invalid meshes**. Lampshade and ornament are missing; photo frame is partial.

## 5. Options

| | A. Embed into Giftora bundle | B. Separate published AGPL generator | C. Clean-room rewrite | D. Commercial licence from the author |
|---|---|---|---|---|
| What | Fork or port the code into our React app | Own repo, own build, own page or iframe; source published; narrow interface to Giftora | Re-implement the algorithms ourselves on our photoLampStudio plus manifold-3d | Ask the single author for written non-AGPL terms |
| Pros | Fastest full features; one UX | Real generator soon; licence duties confined to that build; Giftora stays closed (lawyer to confirm) | No AGPL exposure; Giftora design; fixes our known defects (aspect, seam, closed shells, LED cavity) | Removes copyleft; allows clean embedding |
| Cons | Whole customer bundle becomes AGPL with source for every visitor; UI is vanilla TS | Looks like a separate site unless re-skinned (the re-skin is AGPL source we must publish); extra deployment; grey zone if coupling grows | Largest effort; must not read and copy their code while implementing | Needs the author's agreement and price; signed terms covering all commits |
| Effort | M | M | L | S to start, then A-sized work |
| Licence risk | **High** | Medium (needs lawyer sign-off on the boundary) | **Low** | Low once signed; until then treat as AGPL |

**Recommendation:** pursue **D** in parallel with **C**, and use **B** only if a working generator is needed before C is ready. **Avoid A** until a commercial licence is signed. C also fixes defects we already have, such as the invalid shapes and the missing LED cavity. Ideas are free to reuse (exponential light absorption, square-pixel sampling, the Bambu 3MF layout); code is not.

## 6. Open items

- Lawyer confirmation of the "separate program" boundary and of section 13 for option B.
- Manifold's embedded third-party notices (NOT VERIFIED).
- Provenance of Lithobox's icons and images (NOT VERIFIED).
- Slicer-open tests need a machine with Bambu Studio or OrcaSlicer.
- The path `D:\Application_Version_Sure` does not exist [V]. The working copy is `C:\Users\UNITED\Giftora_3D_Application` (same GitHub remote, branch `main`, commit `3f5131c`).
