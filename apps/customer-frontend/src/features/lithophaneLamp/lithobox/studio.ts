/*
 * The lamp screen (flat picture, cylinder lamp, polygon lamp): Lithobox Creator's page (index.html and src/main.ts, AGPL-3.0-or-later,
 * https://github.com/Joly0/lithobox-creator, see ../LICENSE-AGPL and ../THIRD_PARTY.md) mounted inside
 * a React effect. The markup is index.html's, the wiring below is main.ts's (steps, presets, view
 * controls, print view, lamp view and its finer maps, phone layout, the settings panels, the viewer),
 * with the function bodies kept; what differs is marked "Giftora:". Giftora owns what Lithobox does
 * itself: the photo (upload and editor), the build (a worker, see shapes/cylinder.ts), downloads, cart.
 */
import { linkFormat, settleFormats } from './core/format';
import { allParams, defaultValues, matchingPreset, sanitize, settleLimits } from './core/shape';
import type { BuildResult, ParamValues } from './core/types';
import { onLanguageChange, setLanguage, shapeKey, t } from './i18n';
import { colourPicture, inColour, photoSlots, pictureArea, PREVIEW_RES, QUALITY_RES, thinnest } from './litho/build';
import { triangleEstimate, type Luminance } from './litho/mesh';
import { studioShape, type StudioShapeId } from './studioShapes';
import { hiddenParts } from './ui/hidden';
import { ParamPanel } from './ui/panel';
import { printLayout } from './ui/printlayout';
import { NoViewer, Viewer, type LampMap, type ModelViewer } from './ui/viewer';
import { browserFamily } from './ui/browser';
import { fromLithobox, toLithobox, UNSUPPORTED_GROUPS, HIDDEN_LITHOBOX_GROUPS } from './paramMap';
import { pictureGrids } from './pictures';
import css from './style.css?inline';

export interface StudioHooks {
  /** Giftora: the settings changed (in Giftora's key names). */
  onParams(p: Record<string, number | boolean | string>): void;
  onReset(): void;
  onShape(id: string): void;
  onSave(): void;
  onOpen(file: File): void;
  onDownload(kind: 'stl' | '3mf' | 'part', part?: string): void;
  /** Giftora: the page's shapes, for the shape picker. */
  shapes: { id: string; label: string }[];
  /** Giftora: the shape this screen is mounted for (the page mounts it again when the shape changes). */
  shapeId: StudioShapeId;
}

export interface StudioState {
  /** Giftora's resolved settings. */
  params: Record<string, number | boolean | string>;
  /** The newest finished live build (LampResult with `lithobox`), or null. */
  result: { lithobox?: { parts: BuildResult['parts']; slots: BuildResult['slots']; warnings: BuildResult['warnings']; info: BuildResult['info'] } } | null;
  /** The photo's darkness grid, or null without a photo. */
  photo: { width: number; height: number; data: Float32Array; more?: ({ width: number; height: number; data: Float32Array } | null)[] } | null;
  /** Build status line: 'building' while the worker runs. */
  building: boolean;
  error: string | null;
  download: { enabled: boolean; busy: string | null; reason: string; message: string; error: string };
  orderHref: string;
}

export interface Studio {
  update(s: StudioState): void;
  /** Where Giftora's photo upload and editor go (step 2). */
  picturesHost: HTMLElement;
  /** A PNG data URL of the current view, for the cart (or null). */
  capture(): string | null;
  destroy(): void;
}

// Giftora: the toolbar (Save project / Open project, the AGPL source line) is the card's LAST row, below the model and the settings.
const MARKUP = `
    <main class="layout">
      <aside class="side">
        <nav class="steps" role="tablist">
          <button type="button" class="step" id="tab-design" role="tab" data-step="design"><span class="num">1</span><span data-i18n="step.design"></span></button>
          <button type="button" class="step" id="tab-pictures" role="tab" data-step="pictures"><span class="num">2</span><span data-i18n="step.pictures"></span></button>
        </nav>
        <div class="side-head">
          <label class="switch" hidden><input type="checkbox" id="advanced" /> <span data-i18n="ui.advanced"></span></label>
          <button id="reset" class="link" data-i18n="ui.reset"></button>
        </div>
        <section id="step-design" class="step-body">
          <label class="preset" id="shapeRow"><span data-i18n="ui.shape"></span> <select id="shape"></select></label>
          <label class="preset" id="presetRow"><span data-i18n="ui.preset"></span> <select id="preset"></select></label>
          <div id="params"></div>
          <button type="button" class="btn primary step-next" data-goto="pictures" data-i18n="step.next"></button>
        </section>
        <section id="step-pictures" class="step-body">
          <div id="pictures"></div>
          <div id="lithoParams"></div>
          <button type="button" class="btn step-next" data-goto="design" data-i18n="step.back"></button>
        </section>
      </aside>
      <section class="stage">
        <div id="viewport"></div>
        <!-- Giftora: the same loading screen as the other studios, until the first model is drawn -->
        <!-- Giftora: shown over the lamp while it is rebuilt after a change (the lamp stays visible underneath) -->
        <div id="stageBusy" class="stage-busy" role="status" aria-live="polite" hidden><div class="sl-brand"><div class="sl-ring"></div><img class="sl-logo" src="/jas-logo-192.webp" alt="" draggable="false"></div><div class="sl-title">Updating your lamp…</div><div class="sl-sub">This takes a few seconds</div></div>
        <div id="stageLoader" class="stage-loader" role="status" aria-live="polite"><div class="sl-brand"><div class="sl-ring"></div><img class="sl-logo" src="/jas-logo-192.webp" alt="" draggable="false"></div><div class="sl-title" id="slTitle"></div><div class="sl-sub" id="slSub"></div><div class="sl-bar"><i id="slBar"></i></div></div>
        <!-- phone only: folds the preview to a thin strip -->
        <button type="button" id="foldPreview" class="fold" aria-expanded="true"><span class="fold-label" data-i18n="ui.preview"></span><span class="chev" aria-hidden="true"></span></button>
        <div class="viewbar">
          <label><span data-i18n="ui.explode"></span> <input type="range" id="explode" min="0" max="1" step="0.01" value="0" /></label>
          <label><input type="checkbox" id="section" /> <span data-i18n="ui.section"></span></label>
          <label><input type="checkbox" id="ghosts" checked /> <span data-i18n="ui.ghosts"></span></label>
          <label><input type="checkbox" id="showLamp" checked /> <span data-i18n="ui.showLamp"></span></label>
          <label><input type="checkbox" id="edges" checked /> <span data-i18n="ui.edges"></span></label>
          <label><input type="checkbox" id="lamp" /> <span data-i18n="ui.lamp"></span></label>
  <label><input type="checkbox" id="printView" /> <span data-i18n="ui.printView"></span></label>
          <button id="frame" class="link" data-i18n="ui.frame"></button>
          <span id="status" class="status"></span>
        </div>
      </section>
      <!-- phone only: drag to share the screen between the preview and the settings -->
      <div id="splitter" class="splitter" role="separator" aria-orientation="horizontal" tabindex="0"></div>
      <!-- below the preview on the desktop, the last row of the column on a phone -->
      <div class="outbar">
        <ul id="info" class="info"></ul>
        <div class="exports">
          <div id="parts" class="parts"></div>
          <div id="downloadNote" class="hint" role="status"></div>
          <button id="exportStl" class="btn" data-i18n="export.stlZip"></button>
          <button id="export3mf" class="btn primary"><span class="long" data-i18n="export.threemf"></span><span class="short" data-i18n="export.threemfShort"></span></button>
          <a id="orderLink" class="btn" href="#lamp-order" data-testid="lamp-studio-order">Order this lamp</a>
          <!-- phone only: opens the other downloads, the info and the parts -->
          <button type="button" id="moreExports" class="btn more" aria-expanded="false"><span data-i18n="export.more"></span><span id="moreBadge" class="badge" hidden></span></button>
        </div>
      </div>
    </main>
    <header class="top">
      <div class="top-actions">
        <button type="button" id="saveProject" class="btn small" hidden><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" /></svg><span class="btn-text" data-i18n="project.save"></span></button>
        <label class="btn small" id="projectOpen" hidden><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg><span class="btn-text" data-i18n="project.open"></span><input type="file" id="projectFile" accept=".json,application/json" hidden data-testid="lamp-open-project" /></label>
      </div>
      <p class="source" data-testid="lamp-agpl-bar" hidden>Source &amp; licence (AGPL-3.0): <a href="https://github.com/Joly0/lithobox-creator" target="_blank" rel="noopener noreferrer">Lithobox Creator</a> &middot; <a href="https://github.com/sk-surendar-03/Giftora_3D_Application" target="_blank" rel="noopener noreferrer">Giftora source</a></p>
      <select id="lang" aria-label="Language" hidden></select>
    </header>`;

export function mountStudio(host: HTMLElement, hooks: StudioHooks): Studio {
  const style = document.createElement('style');
  style.dataset.lithobox = '';
  // Giftora: the stylesheet is scoped to the host (@scope), nothing global; the shop's header and footer stay.
  // Checkboxes get the browser's own margins back (the shop's stylesheet resets them; Lithobox's page does not)
  style.textContent = '@scope (.lbs-root) {' + css + 'input[type=checkbox],input[type=radio]{margin:3px 3px 3px 4px}.exports #parts,.exports #exportStl,.exports #export3mf,.exports #moreExports,.exports #downloadNote{display:none}#orderLink{text-decoration:none}.stage{position:relative}.stage-loader{position:absolute;inset:0;z-index:6;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;background:rgba(10,11,14,.95);color:#fff}.stage-loader[hidden],.no-3d .stage-loader{display:none}.stage-busy{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;background:rgba(10,11,14,.6);color:#fff;pointer-events:none}.stage-busy[hidden],.no-3d .stage-busy{display:none}.stage-busy .sl-ring{margin-bottom:14px}.stage-busy .sl-title{font-size:16px}.sl-ring{width:56px;height:56px;border-radius:50%;border:2px solid rgba(217,174,78,.2);border-top-color:#d9ae4e;animation:lbspin 1s linear infinite;margin-bottom:18px}.sl-brand{position:relative;width:80px;height:80px;margin-bottom:18px;flex-shrink:0}.sl-brand .sl-ring{position:absolute;inset:0;width:auto;height:auto;margin:0}.sl-logo{position:absolute;inset:9%;width:82%;height:82%;border-radius:50%;object-fit:contain;user-select:none}.stage-busy .sl-brand{width:60px;height:60px;margin-bottom:12px}.sl-title{font-weight:600;font-size:17px;letter-spacing:-.01em}.sl-sub{font-size:13px;opacity:.65;margin-top:6px}.sl-bar{width:192px;height:4px;border-radius:4px;background:rgba(255,255,255,.12);margin-top:16px;overflow:hidden}.sl-bar i{display:block;height:100%;background:#d9ae4e;transition:width .7s ease-out}@keyframes lbspin{to{transform:rotate(360deg)}}#info{display:none}@media (max-width:760px){#orderLink{flex:1 1 40%;text-align:center}}}';
  document.head.append(style);
  host.classList.add('lbs-root');
  host.innerHTML = MARKUP;
  const $ = <T extends HTMLElement>(id: string) => host.querySelector<T>(`#${id}`) as T;
  const staticInputs = [...host.querySelectorAll<HTMLInputElement>('input')];
  const cleanup: (() => void)[] = [];
  const listen = (target: EventTarget, type: string, fn: EventListenerOrEventListenerObject) => {
    target.addEventListener(type, fn);
    cleanup.push(() => target.removeEventListener(type, fn));
  };

  // ------------------------------------------------------------ state
  const shape = studioShape(hooks.shapeId);
  // Giftora: the page owns the settings; `values` is Lithobox's view of them
  let state: StudioState | null = null;
  let values: ParamValues = sanitize(shape, {});
  /** The values as last built: a 'custom' picture format keeps their proportions. */
  let before: ParamValues = { ...values };
  let last: BuildResult | null = null;
  /** Re-centre the camera after the next build (set when the size jumps). */
  let reframe = false;
  let firstBuild = true;
  let hasPhoto = false;
  let buildStart = performance.now();

  setLanguage('en');

  // ------------------------------------------------------------ viewer
  let viewer: ModelViewer;
  let noViewer: NoViewer | null = null;

  function startViewer(): boolean {
    try {
      const v = new Viewer($('viewport'));
      // the browser took the 3D view away (a phone that ran low on memory): say so and offer to try again
      v.onContextLost = () => {
        if (destroyed) return; // closing the screen loses the 3D view on purpose
        v.stop();
        showNoViewer(true);
      };
      viewer = v;
      return true;
    } catch {
      return false;
    }
  }

  /** No 3D in this browser: explain how to turn it on; settings and downloads still work. */
  function showNoViewer(lost = false): void {
    noViewer?.remove();
    const fam = browserFamily();
    const steps: string[] = [];
    for (let i = 1; i <= 4 && t(`ui.noWebgl.${fam}.${i}`) !== `ui.noWebgl.${fam}.${i}`; i++) steps.push(t(`ui.noWebgl.${fam}.${i}`));
    viewer = noViewer = new NoViewer(
      $('viewport'),
      lost
        ? { title: 'The 3D preview stopped', body: 'Your phone ran out of memory for 3D. Close a few other tabs or apps, then tap Try again. Your settings and pictures are kept.', howTitle: '', steps: [], retry: t('ui.noWebglRetry') }
        : { title: t('ui.noWebglTitle'), body: t('ui.noWebgl'), howTitle: t('ui.noWebglHow'), steps, retry: t('ui.noWebglRetry') },
      () => {
        if (!startViewer()) return;
        noViewer?.remove();
        noViewer = null;
        host.classList.remove('no-3d');
        if (last) viewer.setParts(last.parts);
        viewer.setExplode(+$<HTMLInputElement>('explode').value);
        viewer.setSection($<HTMLInputElement>('section').checked);
        viewer.setEdges($<HTMLInputElement>('edges').checked);
        applyGhosts();
        viewer.setLamp($<HTMLInputElement>('lamp').checked);
      },
    );
    host.classList.add('no-3d');
  }

  if (!startViewer()) showNoViewer();
  const status = $('status');

  // Giftora: loading screen (same steps as the Name Keychain's): up to the first drawn model, at least 0.7 s
  const loaderEl = $('stageLoader');
  const loaderSteps: [string, string][] = [
    ['Getting things ready…', 'Loading the 3D tools'],
    ['Building your lamp…', 'Shaping the picture and the lamp'],
    ['Almost ready…', 'Finishing the preview'],
  ];
  const loaderStart = performance.now();
  let loaderStep = 0;
  let loaderTimer: ReturnType<typeof setTimeout> | undefined;
  function paintLoader(): void {
    $('slTitle').textContent = loaderSteps[loaderStep][0];
    $('slSub').textContent = loaderSteps[loaderStep][1];
    $('slBar').style.width = `${((loaderStep + 1) / loaderSteps.length) * 100}%`;
    if (loaderStep < loaderSteps.length - 1) {
      loaderTimer = setTimeout(() => {
        loaderStep += 1;
        paintLoader();
      }, loaderStep === 0 ? 1100 : 1300);
    }
  }
  // a rebuild after the first model is shown: a spinner in the middle (only when it takes a moment, so quick ones do not flash)
  const busyEl = $('stageBusy');
  let busyTimer: ReturnType<typeof setTimeout> | undefined;
  function setBusy(on: boolean): void {
    if (!on) {
      clearTimeout(busyTimer);
      busyTimer = undefined;
      busyEl.hidden = true;
      return;
    }
    if (!busyEl.hidden || busyTimer) return;
    busyTimer = setTimeout(() => {
      busyTimer = undefined;
      if (loaderEl.hidden) busyEl.hidden = false; // the first-load screen covers it until then
    }, 250);
  }
  function hideLoader(): void {
    if (loaderEl.hidden) return;
    const wait = Math.max(0, 700 - (performance.now() - loaderStart));
    setTimeout(() => {
      clearTimeout(loaderTimer);
      loaderEl.hidden = true;
    }, wait);
  }
  paintLoader();

  // Giftora: what the client's onResult callback does in main.ts, run when a finished build arrives
  function onBuilt(r: BuildResult, ms: number): void {
    hideLoader();
    last = r;
    lastRes = PREVIEW_RES;
    if (printView) void showPrintView();
    else viewer.setParts(r.parts);
    updateLampMaps();
    applyGhosts();
    hasReliefs = r.parts.some((p) => p.relief);
    host.classList.toggle('has-pictures', hasReliefs);
    applyLamp();
    if (reframe || firstBuild) viewer.frame();
    reframe = false;
    firstBuild = false;
    renderInfo(r);
    status.textContent = t('status.built', { ms: Math.round(ms) });
    status.className = 'status';
  }

  /** Grid of the relief now shown (the coarse preview grid or the chosen detail). */
  let lastRes = PREVIEW_RES;

  // ------------------------------------------------------------ settings panel
  const onParam = (k: string, v: ParamValues) => {
    values = v;
    // a picture format keeps width and height in proportion
    // e.g. a post grows with its magnet and never shrinks below it; a grown width may leave its picture format
    const grown = settleLimits(shape, values);
    if (grown) settleFormats(values, allParams(shape));
    if (linkFormat(values, allParams(shape), k, before) || grown) panels.forEach((p) => p.setValues(values));
    syncPreset();
    before = { ...values };
    // Giftora: the page rebuilds (debounced) instead of main.ts's rebuild()
    hooks.onParams(fromLithobox(values));
  };
  // Giftora: the groups of Lithobox's panel that Giftora's export cannot carry (text parts, battery tray) are left out
  const design = (g: { id: string; step?: string }) => (g.step ?? 'design') === 'design' && !UNSUPPORTED_GROUPS.includes(g.id) && !HIDDEN_LITHOBOX_GROUPS.has(g.id);
  // step 1 shows the shape's design groups, step 2 the groups about pictures
  const panels = [
    new ParamPanel($('params'), shape, values, onParam, design),
    new ParamPanel($('lithoParams'), shape, values, onParam, (g) => g.step === 'pictures'),
  ];

  // ------------------------------------------------------------ steps
  /** The last build had lithophanes (after a reload the photos arrive a moment after the first build). */
  let hasReliefs = false;
  type Step = 'design' | 'pictures';
  function setStep(step: Step): void {
    host.dataset.step = step;
    for (const b of host.querySelectorAll<HTMLButtonElement>('.steps .step')) b.setAttribute('aria-selected', String(b.dataset.step === step));
    $('step-design').hidden = step !== 'design';
    $('step-pictures').hidden = step !== 'pictures';
    applyLamp();
    host.querySelector('.side')?.scrollTo({ top: 0 });
  }
  for (const b of host.querySelectorAll<HTMLButtonElement>('.steps .step, [data-goto]'))
    listen(b, 'click', () => setStep((b.dataset.step ?? b.dataset.goto) as Step));
  setStep('design');

  // ------------------------------------------------------------ shape picker
  const shapeSel = $<HTMLSelectElement>('shape');
  // Giftora: the page's shapes are chosen here; picking one makes the page mount this screen again for it
  const shapeList = hooks.shapes;

  function renderShapes(): void {
    shapeSel.replaceChildren(...shapeList.map((s) => new Option(s.label, s.id)));
    shapeSel.value = hooks.shapeId;
  }
  listen(shapeSel, 'change', () => hooks.onShape(shapeSel.value));

  // ------------------------------------------------------------ presets
  const presetSel = $<HTMLSelectElement>('preset');
  $('presetRow').hidden = !shape.presets?.length;

  function renderPresets(): void {
    presetSel.replaceChildren();
    const custom = new Option(t('ui.presetCustom'), '');
    custom.disabled = true;
    presetSel.append(custom);
    for (const pr of shape.presets ?? []) presetSel.append(new Option(t(`shape.${shape.id}.preset.${pr.id}`), pr.id));
    syncPreset();
  }

  /** Show the preset the current values match, or "your own size". */
  function syncPreset(): void {
    presetSel.value = matchingPreset(shape, values)?.id ?? '';
  }

  // The preset picked last for this shape, remembered in this browser: each setting's reset goes
  // back to its value there, and shows only where the settings differ from it. The dropdown can't
  // tell, it shows "your own" as soon as one setting differs.
  let picked: string | null = null;

  function setPicked(id: string | null): void {
    picked = id;
    try {
      if (id) localStorage.setItem(`preset.${shape.id}`, id);
      else localStorage.removeItem(`preset.${shape.id}`);
    } catch {
      /* private mode */
    }
    const pr = shape.presets?.find((x) => x.id === picked);
    const baseline = pr ? sanitize(shape, { ...defaultValues(shape), ...pr.values }) : null;
    panels.forEach((p) => p.setBaseline(baseline));
  }

  /** After loading settings: the preset they match (a share link, say), else the one picked last. */
  function loadPicked(): void {
    let id: string | null = null;
    try {
      id = localStorage.getItem(`preset.${shape.id}`);
    } catch {
      /* private mode */
    }
    setPicked(matchingPreset(shape, values)?.id ?? (shape.presets?.some((x) => x.id === id) ? id : null));
  }
  loadPicked();

  listen(presetSel, 'change', () => {
    const pr = shape.presets?.find((x) => x.id === presetSel.value);
    if (!pr) return;
    values = sanitize(shape, { ...values, ...pr.values });
    reframe = true;
    panels.forEach((p) => p.setValues(values));
    setPicked(pr.id);
    syncPreset();
    before = { ...values };
    hooks.onParams(fromLithobox(values));
  });

  listen($('advanced'), 'change', (e) => panels.forEach((p) => p.setAdvanced((e.target as HTMLInputElement).checked)));
  listen($('reset'), 'click', () => {
    values = defaultValues(shape);
    reframe = true;
    panels.forEach((p) => p.setValues(values));
    setPicked(matchingPreset(shape, values)?.id ?? null);
    syncPreset();
    before = { ...values };
    hooks.onReset();
  });

  // ------------------------------------------------------------ view controls
  listen($('explode'), 'input', (e) => viewer.setExplode(+(e.target as HTMLInputElement).value));
  listen($('section'), 'change', (e) => viewer.setSection((e.target as HTMLInputElement).checked));
  /** Hide or show the lithophanes and the lamp; re-applied after every build. */
  function applyGhosts(): void {
    viewer.setHidden(last ? hiddenParts(last.parts, $<HTMLInputElement>('ghosts').checked, $<HTMLInputElement>('showLamp').checked) : []);
  }
  listen($('ghosts'), 'change', applyGhosts);
  listen($('showLamp'), 'change', applyGhosts);
  listen($('edges'), 'change', (e) => viewer.setEdges((e.target as HTMLInputElement).checked));
  // ------------------------------------------------------------ print view
  /** Show the parts as they go to the slicer: print orientation, fins, the chosen detail. */
  let printView = false;
  let printSeq = 0;

  /** The bed the print view lays plates out on: the setting, else 256 mm. */
  function printBed(): [number, number] {
    return typeof values.bedSize === 'number' ? [values.bedSize, values.bedSize] : [256, 256];
  }

  // Giftora: the print view lays out the live build (the file build is made on download)
  async function showPrintView(): Promise<void> {
    const seq = ++printSeq;
    const r = last;
    if (!r || seq !== printSeq || !printView) return;
    const { parts, plates } = printLayout(r.parts, printBed());
    viewer.setParts(parts);
    viewer.setPlates(plates);
    const res = QUALITY_RES[String(values.lithoQuality)] ?? QUALITY_RES.normal;
    const tris = parts.reduce((n, p) => n + p.mesh.indices.length / 3, 0);
    status.textContent = t(r.parts.some((p) => p.relief) ? 'status.printView' : 'status.printViewPlain', { res, tris: Math.round(tris) });
  }

  listen($('printView'), 'change', (e) => {
    printView = (e.target as HTMLInputElement).checked;
    printSeq++;
    if (printView) void showPrintView();
    else if (last) {
      viewer.setPlates(null);
      viewer.setParts(last.parts);
      applyGhosts();
      updateLampMaps();
      status.textContent = '';
    }
  });
  /**
   * The lamp view only makes sense with pictures: in step 1 without any it waits, and the switch
   * keeps its state, so it comes back on by itself once the photos are there.
   */
  function applyLamp(): void {
    viewer.setLamp($<HTMLInputElement>('lamp').checked && (hasReliefs || host.dataset.step === 'pictures'));
  }
  listen($('lamp'), 'change', () => {
    applyLamp();
    updateLampMaps();
  });

  /** The lamp view samples the pictures finer than the preview mesh (only while it is on). */
  const LAMP_RES = 0.2;
  /** A picture that is all white: a ball with only its back photo. */
  const WHITE: Luminance = { cols: 2, rows: 2, data: new Float32Array(4).fill(1) };
  /** Colour pictures' stacks per lamp grid, so a rebuild with the same colours reuses them. */
  const colourCache = new WeakMap<Luminance, { key: string } & ReturnType<typeof colourPicture>>();
  let lampKey = '';
  function updateLampMaps(): void {
    if (!$<HTMLInputElement>('lamp').checked || !last || !state?.photo) return;
    // Giftora: the photo's grids come from the page's darkness grid (see pictures.ts)
    const fit = state.params.photoFit === 'cover' ? 'cover' : 'contain';
    // the pictures of the other faces count too (several samples each, so two different pictures never look alike)
    const faces = (state.photo.more ?? [])
      .map((g) => (g ? `${g.width}x${g.height}:${g.data[(g.data.length / 2) | 0]}:${g.data[(g.data.length / 3) | 0]}:${g.data[(g.data.length / 5) | 0]}` : '-'))
      .join(',');
    const key = `${JSON.stringify(values)}|${fit}|${state.photo.width}x${state.photo.height}|${state.photo.data.length}|${state.photo.data[(state.photo.data.length / 2) | 0]}|${faces}`;
    if (key === lampKey) return;
    lampKey = key;
    const maps: Record<string, LampMap> = {};
    for (const [id, grid] of Object.entries(pictureGrids(last.slots, values, state.photo, fit, LAMP_RES))) {
      const slot = last.slots.find((s) => s.id === id)!;
      const area = pictureArea(slot, values);
      // as in src/litho/build.ts: the thickness range, and a colour picture's stacks
      let lum = grid, tint: LampMap['tint'];
      if (inColour(slot, values)) {
        const ckey = ['colourLayers', 'filamentCyan', 'filamentMagenta', 'filamentYellow'].map((k) => values[k]).join() + `:${slot.thickness}:${area.width}x${area.height}`;
        let c = colourCache.get(grid);
        if (c?.key !== ckey) colourCache.set(grid, (c = { key: ckey, ...colourPicture(grid, area.width, area.height, slot, values) }));
        lum = c.lum;
        tint = c.colour;
      }
      maps[`litho-${id}`] = { lum, width: area.width, height: area.height, minThickness: thinnest(slot, values), thickness: slot.thickness, curve: values.lithoCurve === 'linear' ? 'linear' : 'light', tint };
    }
    // a ball's second photo goes into its main picture's map (a white one when that has no photo)
    for (const s of last.slots) {
      if (!s.pictureOf) continue;
      const back = maps[`litho-${s.id}`];
      delete maps[`litho-${s.id}`];
      if (!back) continue;
      const k = `litho-${s.pictureOf}`;
      maps[k] = { ...(maps[k] ?? { ...back, lum: WHITE }), back: back.lum };
    }
    viewer.setLampMaps(maps);
  }
  listen($('frame'), 'click', () => viewer.frame());

  // ------------------------------------------------------------ info + warnings
  function renderInfo(r: BuildResult): void {
    const list = $('info');
    list.replaceChildren();
    const warnings = r.warnings;
    for (const w of warnings) {
      const li = document.createElement('li');
      li.className = 'warn';
      li.textContent = t(w.key, w.vars);
      list.append(li);
    }
    // on a phone the warnings sit behind "More": count them on its badge
    const badge = $('moreBadge');
    badge.textContent = String(warnings.length);
    badge.hidden = !warnings.length;
    for (const i of r.info) {
      const li = document.createElement('li');
      li.textContent = t(i.key, i.vars);
      list.append(li);
    }
    // lithophanes make big files: say how big before the download
    if (hasPhoto) {
      const reliefs = r.slots.filter((s) => !s.pictureOf);
      const res = QUALITY_RES[String(values.lithoQuality)] ?? QUALITY_RES.normal;
      let tris = 0;
      for (const s of reliefs)
        tris += triangleEstimate({ width: s.width, height: s.height, thickness: s.thickness, margin: 2, minThickness: 0.8, resolution: res, wrapRadius: s.wrap?.radius, wrapOpen: s.wrap?.open });
      const li = document.createElement('li');
      // about 12 bytes per triangle once compressed (measured with photo-like pictures)
      li.textContent = t('info.lithoSize', { n: reliefs.length, tris: (tris / 1e6).toFixed(1), mb: Math.max(1, Math.round((tris * 12) / 1e6)) });
      list.append(li);
    }
    // Giftora: parts download one STL each through the page's own export
    const parts = $('parts');
    parts.replaceChildren();
    for (const p of r.parts.filter((p) => !p.preview && !p.printOnly)) {
      const b = document.createElement('button');
      b.className = 'part';
      b.innerHTML = `<span class="sw" style="background:${p.color}"></span>`;
      b.append(partName(p.id));
      b.title = t('export.stlOne');
      b.addEventListener('click', () => hooks.onDownload('part', p.id));
      parts.append(b);
    }
  }

  /** Display name of a part; lithophanes are named after their slot. */
  function partName(id: string): string {
    const m = id.match(/^litho-(\w+?)(-fins|-cyan|-magenta|-yellow)?$/);
    if (m) return t(m[2] ? `litho.${m[2].slice(1)}` : 'litho.part', { slot: t(`slot.${m[1]}`) });
    return t(shapeKey(shape.id, `part.${id}`));
  }

  // ------------------------------------------------------------ downloads (Giftora's)
  listen($('exportStl'), 'click', () => hooks.onDownload('stl'));
  listen($('export3mf'), 'click', () => hooks.onDownload('3mf'));
  listen($('saveProject'), 'click', () => hooks.onSave());
  listen($('projectFile'), 'change', (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) hooks.onOpen(file);
  });

  // ------------------------------------------------------------ phone layout
  // "More" opens the other downloads, the info and the parts above the bottom bar.
  listen($('moreExports'), 'click', () => {
    const open = $('moreExports').getAttribute('aria-expanded') !== 'true';
    $('moreExports').setAttribute('aria-expanded', String(open));
    host.querySelector('.outbar')!.classList.toggle('open', open);
  });

  // The handle between the preview and the settings shares the screen between them. The
  // preview's height is kept as a share of the room both have, so it still fits after the
  // phone turns. Dragged near the top the preview folds to a thin strip (a tap opens it again),
  // near the bottom the settings close. Remembered in this browser.
  const phone = matchMedia('(max-width: 760px)');
  const splitter = $('splitter');
  let share: number | null = null; // null: the stylesheet's default height

  /** Height the preview and the settings share: the column minus the bar, the handle and the stage's border. */
  function room(): number {
    const layout = host.querySelector('.layout')!.getBoundingClientRect().height;
    return layout - host.querySelector<HTMLElement>('.outbar')!.offsetHeight - splitter.offsetHeight - 1;
  }

  function applyShare(): void {
    const closed = phone.matches && share !== null && share >= 1;
    host.classList.toggle('settings-closed', closed);
    $('viewport').style.height = phone.matches && share !== null ? `${Math.round(Math.min(1, share) * room())}px` : '';
  }

  function foldPreview(folded: boolean): void {
    host.classList.toggle('preview-folded', folded);
    $('foldPreview').setAttribute('aria-expanded', String(!folded));
    $('foldPreview').title = t(folded ? 'ui.previewShow' : 'ui.previewHide');
  }

  function saveSplit(): void {
    try {
      localStorage.setItem('previewFolded', host.classList.contains('preview-folded') ? '1' : '');
      localStorage.setItem('previewShare', share === null ? '' : String(share));
    } catch {
      /* private mode */
    }
  }

  /** Ends a drag or a key press at height h: snaps to folded or to closed settings near the ends. */
  function settle(h: number): void {
    const r = room();
    if (h < 80) {
      share = null;
      foldPreview(true);
    } else share = r - h < 80 ? 1 : h / r;
    applyShare();
    saveSplit();
  }

  listen($('foldPreview'), 'click', () => {
    share = null;
    foldPreview(false);
    applyShare();
    saveSplit();
  });

  listen(splitter, 'pointerdown', ((e: PointerEvent) => {
    const folded = host.classList.contains('preview-folded');
    const startY = e.clientY;
    const startH = folded ? 0 : $('viewport').getBoundingClientRect().height;
    if (folded) foldPreview(false);
    host.classList.remove('settings-closed');
    splitter.setPointerCapture(e.pointerId);
    let h = startH;
    const move = (m: PointerEvent) => {
      h = Math.max(0, Math.min(room(), startH + m.clientY - startY));
      $('viewport').style.height = `${Math.round(h)}px`;
    };
    const up = () => {
      splitter.removeEventListener('pointermove', move as EventListener);
      splitter.removeEventListener('pointerup', up);
      splitter.removeEventListener('pointercancel', up);
      settle(h);
    };
    splitter.addEventListener('pointermove', move as EventListener);
    splitter.addEventListener('pointerup', up);
    splitter.addEventListener('pointercancel', up);
  }) as EventListener);

  listen(splitter, 'keydown', ((e: KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const folded = host.classList.contains('preview-folded');
    if (folded) foldPreview(false);
    const h = folded ? 0 : $('viewport').getBoundingClientRect().height;
    settle(h + (e.key === 'ArrowDown' ? 1 : -1) * room() * 0.1);
  }) as EventListener);

  listen(window, 'resize', applyShare);
  listen(phone, 'change', applyShare);
  try {
    foldPreview(localStorage.getItem('previewFolded') === '1');
    const s = parseFloat(localStorage.getItem('previewShare') ?? '');
    share = Number.isFinite(s) ? s : null;
  } catch {
    foldPreview(false);
  }
  applyShare();

  // ------------------------------------------------------------ language
  const langSel = $<HTMLSelectElement>('lang');
  langSel.hidden = true; // English only here

  let destroyed = false;
  function translateStatic(): void {
    if (destroyed) return;
    host.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n!)));
    $('saveProject').title = t('project.saveHint');
    $('projectOpen').title = t('project.openHint');
    // on a phone these two show only their icon
    $('saveProject').setAttribute('aria-label', t('project.save'));
    $('projectFile').setAttribute('aria-label', t('project.open'));
    $('foldPreview').title = t(host.classList.contains('preview-folded') ? 'ui.previewShow' : 'ui.previewHide');
    splitter.setAttribute('aria-label', t('ui.splitter'));
    splitter.title = t('ui.splitter');
    panels.forEach((p) => p.render());
    renderShapes();
    renderPresets();
    if (noViewer) showNoViewer();
    if (last) renderInfo(last);
  }
  onLanguageChange(translateStatic);
  translateStatic();

  // Giftora: on a phone every settings card but the first starts closed, so the page is shorter (a tap opens one).
  // The programmatic close is not remembered: the remembered open/closed state (panel.ts) is for the desktop too.
  if (matchMedia('(max-width: 760px)').matches) {
    let collapsing = true;
    const swallow = (e: Event) => { if (collapsing) e.stopPropagation(); };
    host.addEventListener('toggle', swallow, true);
    cleanup.push(() => host.removeEventListener('toggle', swallow, true));
    for (const id of ['params', 'lithoParams'])
      host.querySelectorAll<HTMLDetailsElement>(`#${id} details.group`).forEach((d, i) => { if (i > 0) d.open = false; });
    setTimeout(() => { collapsing = false; }, 100);
  }


  // The view's toggles are also kept in this browser. Set before the replay, which then applies them.
  const VIEW_KEY = 'viewToggles';
  const viewToggles = staticInputs.filter((el) => el.type === 'checkbox' && el.closest('.viewbar'));
  try {
    const kept = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as Record<string, boolean>;
    for (const el of viewToggles) if (typeof kept[el.id] === 'boolean') el.checked = kept[el.id];
  } catch {
    /* private mode, or nothing kept yet */
  }
  for (const el of viewToggles)
    listen(el, 'change', () => {
      try {
        localStorage.setItem(VIEW_KEY, JSON.stringify(Object.fromEntries(viewToggles.map((x) => [x.id, x.checked]))));
      } catch {
        /* private mode */
      }
    });


  // a reload can bring back ticked boxes and moved sliders: apply them like a click would
  for (const el of staticInputs) {
    if (el.type === 'range' && el.value !== el.defaultValue) el.dispatchEvent(new Event('input', { bubbles: true }));
    else if (el.type === 'checkbox' && el.checked !== el.defaultChecked) el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // ------------------------------------------------------------ Giftora: feed the page's state in
  let lastBuilt: unknown = null;
  let lastParams = '';
  return {
    picturesHost: $('pictures'),
    update(s) {
      state = s;
      const lb = sanitize(shape, toLithobox(s.params));
      const key = JSON.stringify(lb);
      if (key !== lastParams) {
        lastParams = key;
        buildStart = performance.now();
        if (JSON.stringify(values) !== key) {
          const size = (v: ParamValues) => JSON.stringify([v.cylDiameter, v.panelWidth, v.panelHeight, v.sides]);
          const small = size(values) !== size(lb);
          values = lb;
          before = { ...values };
          panels.forEach((p) => p.setValues(values));
          syncPreset();
          if (small) reframe = true;
        }
      }
      const photoNow = !!s.photo;
      if (photoNow !== hasPhoto) {
        hasPhoto = photoNow;
        lampKey = '';
      }
      $<HTMLAnchorElement>('orderLink').href = s.orderHref;
      const dl = s.download;
      for (const id of ['exportStl', 'export3mf']) {
        const b = $<HTMLButtonElement>(id);
        b.disabled = !dl.enabled || !!dl.busy;
        b.title = dl.enabled ? '' : dl.reason;
      }
      $('downloadNote').textContent = dl.error || dl.message;
      setBusy(Boolean(s.building));
      if (s.building) {
        status.textContent = '';
        host.classList.add('busy');
      } else host.classList.remove('busy');
      if (s.error) {
        hideLoader();
        status.textContent = t('status.error', { error: s.error });
        status.className = 'status error';
      }
      const lbBuild = s.result?.lithobox;
      if (lbBuild && lbBuild !== lastBuilt) {
        lastBuilt = lbBuild;
        onBuilt(lbBuild as BuildResult, performance.now() - buildStart);
      }
    },
    capture() {
      const v = viewer as unknown as { renderer?: { domElement: HTMLCanvasElement; render(a: unknown, b: unknown): void }; scene?: unknown; camera?: unknown };
      if (!v.renderer || !last) return null;
      try {
        // Render and read in the same tick: the drawing buffer is not preserved between frames.
        v.renderer.render(v.scene, v.camera);
        const source = v.renderer.domElement;
        const w = source.width, h = source.height;
        if (!w || !h) return null;
        const bg = getComputedStyle($('viewport')).backgroundColor;
        for (const maxSide of [1024, 768, 512]) {
          const scale = Math.min(1, maxSide / Math.max(w, h));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
          const url = canvas.toDataURL('image/png');
          if (url.length < 2_000_000) return url;
        }
        return null;
      } catch {
        return null;
      }
    },
    destroy() {
      clearTimeout(loaderTimer);
      clearTimeout(busyTimer);
      destroyed = true; // Giftora: the i18n module keeps its listeners, so a screen that was closed ignores later language changes
      cleanup.forEach((fn) => fn());
      // Giftora: free the GL context (Lithobox's page lives as long as the tab)
      (viewer as unknown as { onContextLost?: (() => void) | null }).onContextLost = null;
      const gl = (viewer as unknown as { renderer?: { setAnimationLoop(f: null): void; dispose(): void; forceContextLoss(): void } }).renderer;
      gl?.setAnimationLoop(null);
      gl?.dispose();
      gl?.forceContextLoss();
      host.replaceChildren();
      style.remove();
      host.classList.remove('lbs-root');
      for (const c of ['busy', 'has-pictures', 'no-3d', 'preview-folded', 'settings-closed']) host.classList.remove(c);
      delete host.dataset.step;
    },
  };
}
