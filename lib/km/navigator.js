/*
 * KM mindmap navigator — the bottom-left control strip (M7, P0).
 *
 * Authored source, concatenated into lib/client.js by lib/km/build.mjs.
 *
 * WHY THIS FILE EXISTS (design Q-004, chrome-inventory.md §B)
 * ----------------------------------------------------------
 * The reference product keeps zoom, pan-mode, "centre on the root" and the
 * mini-map ("navigator"/eagle eye) in ONE vertical strip pinned to the
 * bottom-left corner of the canvas — not in the toolbar. Our M5a/M6 batches put
 * zoom/camera/hand in the 视图 pane as a recorded deviation, and had no
 * mini-map at all. This module is the site's own strip:
 *
 *   ┌──────────────┐  chrome-inventory.md §B, DOM order top → bottom:
 *   │   zoom in    │    `div.nav-btn.zoom-in   > div.icon`  title 放大（Ctrl+）
 *   │   ▍  ▍       │    `div.zoom-pan`                   2px rail + 8×8 dot
 *   │   ▍  ●       │      └ .origin    the 100% mark, click ⇒ zoom(100)
 *   │   ▍          │      └ .indicator current zoom dot
 *   │  zoom out    │    `div.nav-btn.zoom-out`
 *   │   hand       │    `div.nav-btn.hand`   toggles the pan mode
 *   │   camera     │    `div.nav-btn.camera` centre on the root, 600ms
 *   │   eye        │    `div.nav-btn.nav-trigger` opens the mini-map
 *   └──────────────┘
 *                     `div.nav-previewer` 140×120, left of the strip
 *
 * MEASURED CONSTANTS (L1, `C..nav-bar*`; every one of them is reproduced)
 *   strip      35 × 240, `left:10 bottom:10`, `padding:5px 0`, radius 4
 *   buttons    35 × 24 (hand / camera / trigger 25 high), icon 20 → ours 16
 *   rail       2 × 70, white, `box-shadow:0 1px #E50000` at its top edge
 *   origin     20 × 8 cell with a 6 × 2 white bar inside
 *   indicator  8 × 8 white dot, `border-radius:100%`
 *   preview    140 × 120 white, `left:45 bottom:30`, `box-shadow:0 0 8px`
 *   zoom stops `[10,20,30,50,80,100,120,150,200]` (the site's config, NOT the
 *              engine's 5-stop default) and `getZoomRadio(z) = 1-(z-10)/190`,
 *              i.e. 200% at the TOP of the rail and 10% at the BOTTOM.
 *
 * WHERE THE BEHAVIOUR COMES FROM (L2, the site's navigator directive)
 *   · zoom-in / zoom-out  `execCommand('zoomIn'|'zoomOut')` — the engine steps
 *     its own `zoom` option array, so pointing that option at the nine stops
 *     above is what makes the arrows and the rail agree;
 *   · the indicator       follows the engine's `zoom` event (the site does
 *     exactly that: `minder.on('zoom', …)`);
 *   · `.origin` click     `execCommand('zoom', 100)`;
 *   · hand                `execCommand('hand')`, pressed while
 *     `queryCommandState('hand') == 1`;
 *   · camera              `execCommand('camera', minder.getRoot(), 600)`;
 *   · the mini-map        `minder.getRoot().traverse()` layout boxes drawn
 *     filled with `root-background`, connections stroked with `connect-color`,
 *     plus a rectangle for the current viewport, and dragging it pans.
 *
 * DELIBERATE DEVIATIONS (recorded; the style gate makes literal colours
 * impossible, and the site's palette is a licensed one anyway)
 *   · the strip is a brand-tinted host surface instead of the site's solid
 *     `#fc8383` pink; the indicator is `--dsw-alias-bg-base` (a white dot in a
 *     light theme, a dark one in a dark theme) instead of always-white, because
 *     an always-white dot is invisible on a light rail;
 *   · the mini-map is a real SVG snapshot of the map (the same machinery the
 *     PNG export uses, ./transfer.js `kmSvgSnapshot`), not a re-drawn kity
 *     paper: one less rendering path, and it looks exactly like the map;
 *   · the site's rail has NO pointer handling (only its `.origin` is
 *     clickable); ours accepts click AND drag on the rail, plus ↑/↓ keys,
 *     because the user asked for a working slider.
 *
 * ACCESSIBILITY. The rail is a real `role="slider"` with `aria-valuemin/max/
 * now/valuetext`, so a screen reader announces "缩放 100%" without the screen
 * showing a number (the site shows none either). Every button carries an
 * `aria-label` and a `title`; the hand and mini-map toggles carry
 * `aria-pressed`.
 */

/** The site's configured zoom ladder (`S@922529`), in percent. */
var KM_NAV_ZOOM_STOPS = [10, 20, 30, 50, 80, 100, 120, 150, 200]

/** The rail's box in the site's stylesheet (2 × 70). */
var KM_NAV_TRACK_PX = 70

/** The mini-map's box in the site's stylesheet (140 × 120). */
var KM_NAV_THUMB_WIDTH = 140
var KM_NAV_THUMB_HEIGHT = 120

/**
 * The snapshot is rasterised 2× and then displayed at 1×, so a 140×120
 * thumbnail has 280×240 real pixels — a 1:1 snapshot of a map shrunk into 120px
 * loses its connectors to antialiasing otherwise.
 */
var KM_NAV_SHOT_SCALE = 2

/** Clamp a number into `[min, max]`, never returning NaN. */
function kmNavClamp(value, min, max) {
  var number = typeof value === 'number' && isFinite(value) ? value : min
  if (number < min) return min
  if (number > max) return max
  return number
}

/** `{min, max}` of the ladder — the two ends the rail's geometry uses. */
function kmNavZoomBounds() {
  var stops = KM_NAV_ZOOM_STOPS
  return { min: stops[0], max: stops[stops.length - 1] }
}

/** The nearest ladder index to an arbitrary zoom (ties go to the larger zoom). */
function kmNavZoomIndex(zoom) {
  var stops = KM_NAV_ZOOM_STOPS
  var value = typeof zoom === 'number' && isFinite(zoom) ? zoom : 100
  var best = 0
  var bestDistance = Infinity
  for (var i = 0; i < stops.length; i += 1) {
    var distance = Math.abs(stops[i] - value)
    // `<=` on purpose: an exact midpoint resolves upward, which is the same
    // direction the rail grows (up = more zoom).
    if (distance <= bestDistance) {
      best = i
      bestDistance = distance
    }
  }
  return best
}

/** The ladder value at one index (clamped to the ends). */
function kmNavZoomAt(index) {
  var stops = KM_NAV_ZOOM_STOPS
  var at = typeof index === 'number' && isFinite(index) ? Math.round(index) : 0
  if (at < 0) at = 0
  if (at > stops.length - 1) at = stops.length - 1
  return stops[at]
}

/**
 * The site's own mapping (`S@944167`): `1 - (z - first) / (last - first)`.
 * 0 = the top of the rail (200%), 1 = the bottom (10%), 0.526 for 100%.
 *
 * @param {number} zoom - percent.
 * @returns {number} 0 … 1.
 */
function kmNavZoomRatio(zoom) {
  var bounds = kmNavZoomBounds()
  var span = bounds.max - bounds.min
  var value = typeof zoom === 'number' && isFinite(zoom) ? zoom : 100
  if (!(span > 0)) return 0
  return kmNavClamp(1 - (value - bounds.min) / span, 0, 1)
}

/**
 * The ladder stop a rail position means. Clicking BETWEEN two detents snaps to
 * the nearer one, so the rail, the ↑/↓ keys and the engine's own zoomin/zoomout
 * stepping can never disagree about "which stop are we on".
 *
 * Equal distances resolve to the LARGER zoom (dragging up = zooming in), which
 * also makes the mapping total: every ratio maps to exactly one stop.
 *
 * @param {number} ratio - 0 (top / max) … 1 (bottom / min).
 * @returns {number} percent.
 */
function kmNavZoomFromRatio(ratio) {
  var stops = KM_NAV_ZOOM_STOPS
  var at = kmNavClamp(typeof ratio === 'number' && isFinite(ratio) ? ratio : 0, 0, 1)
  var best = 0
  var bestDistance = Infinity
  for (var i = 0; i < stops.length; i += 1) {
    var distance = Math.abs(kmNavZoomRatio(stops[i]) - at)
    if (distance <= bestDistance) {
      best = i
      bestDistance = distance
    }
  }
  return stops[best]
}

/**
 * One step along the ladder. `+1` zooms in (a bigger percentage), `-1` out;
 * the ends are sticky rather than wrapping, which is what a slider must do.
 *
 * @param {number} zoom - the current percent (may be off-ladder).
 * @param {number} delta - `+1` | `-1`.
 * @returns {number} the next ladder value (=== `zoom` snapped, at an end).
 */
function kmNavZoomStep(zoom, delta) {
  var direction = typeof delta === 'number' && isFinite(delta) ? delta : 0
  if (direction === 0) return kmNavZoomAt(kmNavZoomIndex(zoom))
  var next = kmNavZoomIndex(zoom) + (direction > 0 ? 1 : -1)
  return kmNavZoomAt(next)
}

/**
 * Where a pointer sits on the rail, as the site's ratio.
 * @param {number} trackTop - the rail's `getBoundingClientRect().top`.
 * @param {number} trackHeight - the rail's height in px.
 * @param {number} clientY - the pointer's y in client pixels.
 * @returns {number|null} 0 … 1, or null when the rail has no height.
 */
function kmNavRatioFromPointer(trackTop, trackHeight, clientY) {
  var height = typeof trackHeight === 'number' && isFinite(trackHeight) ? trackHeight : 0
  if (!(height > 0)) return null
  var top = typeof trackTop === 'number' && isFinite(trackTop) ? trackTop : 0
  var y = typeof clientY === 'number' && isFinite(clientY) ? clientY : top
  return kmNavClamp((y - top) / height, 0, 1)
}

/** One rail pointer position → the ladder stop it asks for (number|null). */
function kmNavStopFromPointer(trackTop, trackHeight, clientY) {
  var ratio = kmNavRatioFromPointer(trackTop, trackHeight, clientY)
  if (ratio === null) return null
  return kmNavZoomFromRatio(ratio)
}

/**
 * The keyboard contract of the rail (the site has none; the user asked for
 * ↑/↓). Deliberately returns a DESCRIPTOR rather than doing the work, so the
 * mapping is assertable without a DOM.
 *
 * @param {string} key - `KeyboardEvent.key`.
 * @returns {{kind:string, delta:number, percent:number}|null}
 */
function kmNavKeyIntent(key) {
  var name = typeof key === 'string' ? key : ''
  if (name === 'ArrowUp' || name === 'ArrowRight' || name === 'PageUp') {
    return { kind: 'step', delta: 1, percent: 0 }
  }
  if (name === 'ArrowDown' || name === 'ArrowLeft' || name === 'PageDown') {
    return { kind: 'step', delta: -1, percent: 0 }
  }
  if (name === 'Home') return { kind: 'zoom', delta: 0, percent: 100 }
  if (name === 'End') return { kind: 'zoom', delta: 0, percent: kmNavZoomBounds().max }
  return null
}

/**
 * Fit a graph box into the mini-map's 140×120 plate, preserving aspect ratio
 * ("contain", centred) — the same rule every thumbnail uses, and the reason a
 * wide map does not stretch vertically.
 *
 * @param {{x:number,y:number,width:number,height:number}} graph
 * @param {number} [width] - the plate's width (defaults to 140).
 * @param {number} [height] - the plate's height (defaults to 120).
 * @returns {{ok:boolean, left:number, top:number, width:number, height:number, scale:number}}
 */
function kmNavThumbFit(graph, width, height) {
  var plateWidth = typeof width === 'number' && width > 0 ? width : KM_NAV_THUMB_WIDTH
  var plateHeight = typeof height === 'number' && height > 0 ? height : KM_NAV_THUMB_HEIGHT
  var box = graph || {}
  var boxWidth = typeof box.width === 'number' && isFinite(box.width) ? box.width : 0
  var boxHeight = typeof box.height === 'number' && isFinite(box.height) ? box.height : 0
  if (!(boxWidth > 0) || !(boxHeight > 0)) {
    return { ok: false, left: 0, top: 0, width: plateWidth, height: plateHeight, scale: 0 }
  }
  var scale = Math.min(plateWidth / boxWidth, plateHeight / boxHeight)
  var drawnWidth = boxWidth * scale
  var drawnHeight = boxHeight * scale
  return {
    ok: true,
    left: (plateWidth - drawnWidth) / 2,
    top: (plateHeight - drawnHeight) / 2,
    width: drawnWidth,
    height: drawnHeight,
    scale: scale,
  }
}

/**
 * The viewport rectangle, as fractions of the graph box — what the mini-map
 * paints over the snapshot.
 *
 * Both boxes are in graph (SVG user) coordinates. The result is clamped to
 * 0…1, so a viewport that hangs off the map paints a band along the edge
 * instead of a rectangle outside the plate.
 *
 * @param {{x:number,y:number,width:number,height:number}} view
 * @param {{x:number,y:number,width:number,height:number}} graph
 * @returns {{left:number, top:number, width:number, height:number}|null}
 */
function kmNavBandOf(view, graph) {
  var outer = graph || {}
  var outerWidth = typeof outer.width === 'number' && outer.width > 0 ? outer.width : 0
  var outerHeight = typeof outer.height === 'number' && outer.height > 0 ? outer.height : 0
  if (!(outerWidth > 0) || !(outerHeight > 0)) return null
  var inner = view || {}
  var innerWidth = typeof inner.width === 'number' && inner.width > 0 ? inner.width : 0
  var innerHeight = typeof inner.height === 'number' && inner.height > 0 ? inner.height : 0
  if (!(innerWidth > 0) || !(innerHeight > 0)) return null
  var left = kmNavClamp((inner.x - outer.x) / outerWidth, 0, 1)
  var top = kmNavClamp((inner.y - outer.y) / outerHeight, 0, 1)
  var right = kmNavClamp((inner.x + innerWidth - outer.x) / outerWidth, 0, 1)
  var bottom = kmNavClamp((inner.y + innerHeight - outer.y) / outerHeight, 0, 1)
  if (right <= left || bottom <= top) return null
  return { left: left, top: top, width: right - left, height: bottom - top }
}

/**
 * One fraction inside the mini-map → the graph point it stands for. This is the
 * pan target: the map is dragged so that this point sits in the middle of the
 * canvas.
 *
 * @param {{x:number,y:number,width:number,height:number}} graph
 * @param {number} fractionX - 0 … 1 across the plate.
 * @param {number} fractionY - 0 … 1 down the plate.
 * @returns {{x:number, y:number}}
 */
function kmNavGraphPoint(graph, fractionX, fractionY) {
  var box = graph || {}
  var width = typeof box.width === 'number' && isFinite(box.width) && box.width > 0 ? box.width : 0
  var height = typeof box.height === 'number' && isFinite(box.height) && box.height > 0 ? box.height : 0
  var x = typeof box.x === 'number' && isFinite(box.x) ? box.x : 0
  var y = typeof box.y === 'number' && isFinite(box.y) ? box.y : 0
  return {
    x: x + kmNavClamp(fractionX, 0, 1) * width,
    y: y + kmNavClamp(fractionY, 0, 1) * height,
  }
}

/**
 * The pan offset that puts `target` (graph coordinates) in the middle of the
 * current view.
 *
 * The engine's model (vendor `ViewDragger`): `moveTo` writes a translate on the
 * render container, and that container lives in the GRAPH's user space — so one
 * unit of movement is one graph unit, at every zoom level. Measured on the real
 * engine (`.scratch/km-m7`, 50/80/100/150/200%): the view centre shifts by
 * exactly −1 × the movement delta. Hence
 *
 *     δ = −(target − centre(view))
 *
 * ⛔ Deliberately NOT scaled by the zoom: an earlier version multiplied by the
 * zoom ratio (the natural guess from `getView()`'s screen-space formula) and
 * overshot by exactly that factor at 120% — the round-trip assertion caught it.
 *
 * @param {{x:number,y:number,width:number,height:number}} view - `getView()`.
 * @param {{x:number,y:number}} target - the graph point to centre.
 * @returns {{x:number, y:number}|null} the movement delta, or null.
 */
function kmNavPanDelta(view, target) {
  var box = view || {}
  var width = typeof box.width === 'number' && isFinite(box.width) ? box.width : 0
  var height = typeof box.height === 'number' && isFinite(box.height) ? box.height : 0
  if (!(width > 0) || !(height > 0)) return null
  if (!target || !isFinite(target.x) || !isFinite(target.y)) return null
  var centerX = (typeof box.x === 'number' ? box.x : 0) + width / 2
  var centerY = (typeof box.y === 'number' ? box.y : 0) + height / 2
  return { x: -(target.x - centerX), y: -(target.y - centerY) }
}

/**
 * One object URL's lifetime, as an explicit lease.
 *
 * WHY A LEASE AND NOT `if (open) create… else revoke…`: a thumbnail is a Blob
 * plus an object URL, and BOTH can leak — the URL pins the whole markup until it
 * is revoked, and React may re-run an effect (StrictMode double-invoke,
 * dependency change, unmount) without ever telling us which call paired with
 * which. `acquire` therefore ALWAYS releases the previous URL first, and
 * `release` is idempotent, so "created once, revoked once, zero left behind"
 * holds for any interleaving. `stats()` is the assertion surface.
 *
 * @param {{create:Function, makeUrl:Function, revoke:Function}} api
 * @returns {{acquire:Function, release:Function, current:Function, stats:Function}}
 */
function createKmNavThumbLease(api) {
  var port = api || {}
  var held = null
  var created = 0
  var revoked = 0
  var failed = 0

  function release() {
    if (!held) return false
    var url = held.url
    held = null
    try {
      if (typeof port.revoke === 'function') port.revoke(url)
    } catch (error) {
      // a refusing URL registry still must not leave `held` pointing at it
    }
    revoked += 1
    return true
  }

  function acquire() {
    // Never two URLs at once: a re-acquire is a replace.
    release()
    var built = null
    try {
      built = typeof port.create === 'function' ? port.create() : null
    } catch (error) {
      built = null
    }
    if (!built || built.ok !== true || typeof built.markup !== 'string' || built.markup === '') {
      failed += 1
      return null
    }
    var url = ''
    try {
      url = typeof port.makeUrl === 'function' ? port.makeUrl(built.markup) : ''
    } catch (error) {
      url = ''
    }
    if (typeof url !== 'string' || url === '') {
      failed += 1
      return null
    }
    held = { url: url, markup: built.markup }
    created += 1
    return held
  }

  return {
    acquire: acquire,
    release: release,
    current: function () { return held },
    stats: function () {
      return { created: created, revoked: revoked, failed: failed, open: held !== null }
    },
  }
}

/**
 * The strip's styling. Host tokens only — the build's style gate fails on a
 * literal colour, and the site's pink is not in this theme anyway (see the
 * header's "deliberate deviations").
 */
/**
 * The narrow-sidebar rules, written ONCE and emitted twice (M8): as a container
 * query, and as the media query it replaces when container queries are absent.
 */
var KM_NAV_NARROW_RULES =
  '.km-nav{left:6px;bottom:6px;width:32px;padding:4px 0;}' +
  '.km-nav-btn{width:30px;height:22px;}.km-nav-btn.is-tall{height:23px;}' +
  '.km-nav-track{height:62px;}.km-nav-preview{left:40px;bottom:26px;}'

var KM_NAV_CSS = [
  '.km-nav{position:absolute;left:10px;bottom:10px;width:35px;height:240px;box-sizing:border-box;' +
    'display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:1px;' +
    'padding:5px 0;z-index:10;' +
    'background-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,var(--dsw-alias-bg-layer-2));' +
    'border:1px solid var(--dsw-alias-border-l2);border-radius:4px;' +
    'box-shadow:0 2px 10px color-mix(in srgb,var(--dsw-alias-label-primary) 18%,transparent);' +
    'font-family:inherit;line-height:1;}',
  '.km-nav-btn{display:flex;flex:0 0 auto;align-items:center;justify-content:center;' +
    'box-sizing:border-box;width:33px;height:24px;padding:0;margin:0;border:0;border-radius:3px;' +
    'background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;' +
    'font-family:inherit;font-size:11px;line-height:1;}',
  '.km-nav-btn.is-tall{height:25px;}',
  '.km-nav-btn:hover:not(:disabled){' +
    'background:color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,transparent);}',
  '.km-nav-btn:active:not(:disabled){' +
    'background:color-mix(in srgb,var(--dsw-alias-brand-primary) 26%,transparent);}',
  '.km-nav-btn.is-active{color:var(--dsw-alias-label-primary);' +
    'background:color-mix(in srgb,var(--dsw-alias-brand-primary) 30%,transparent);}',
  '.km-nav-btn:disabled{color:var(--dsw-alias-state-idle-primary);cursor:default;}',
  '.km-nav-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px;}',
  // ---- the rail: 2px line + the 100% mark + the current-zoom dot ----
  '.km-nav-track{position:relative;flex:0 0 auto;width:20px;height:70px;margin:3px auto;' +
    'cursor:pointer;touch-action:none;}',
  '.km-nav-track:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;' +
    'border-radius:3px;}',
  '.km-nav-rail{position:absolute;left:9px;top:0;bottom:0;width:2px;border-radius:1px;' +
    'background:var(--dsw-alias-label-secondary);opacity:.6;pointer-events:none;}',
  '.km-nav-origin{position:absolute;left:7px;width:6px;height:2px;border-radius:1px;' +
    'background:var(--dsw-alias-label-primary);opacity:.85;pointer-events:none;}',
  '.km-nav-dot{position:absolute;left:6px;width:8px;height:8px;margin-top:-4px;' +
    'border-radius:100%;background:var(--dsw-alias-bg-base);' +
    'box-shadow:0 0 0 1px color-mix(in srgb,var(--dsw-alias-label-primary) 45%,transparent);' +
    'pointer-events:none;}',
  // ---- the mini-map ----
  '.km-nav-preview{position:absolute;left:45px;bottom:30px;box-sizing:border-box;' +
    'overflow:hidden;z-index:9;background:var(--dsw-alias-bg-base);' +
    'border:1px solid var(--dsw-alias-border-l2);border-radius:4px;' +
    'box-shadow:0 0 8px color-mix(in srgb,var(--dsw-alias-label-primary) 22%,transparent);}',
  '.km-nav-shot{position:absolute;pointer-events:none;user-select:none;}',
  '.km-nav-viewrect{position:absolute;pointer-events:none;box-sizing:border-box;' +
    'border:1px solid var(--dsw-alias-brand-primary);' +
    'background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);}',
  '.km-nav-hit{position:absolute;left:0;top:0;right:0;bottom:0;cursor:grab;touch-action:none;}',
  '.km-nav-hit.is-dragging{cursor:grabbing;}',
  '.km-nav-empty{position:absolute;left:0;top:0;right:0;bottom:0;display:flex;' +
    'align-items:center;justify-content:center;padding:6px;text-align:center;' +
    'font-size:10px;line-height:1.4;color:var(--dsw-alias-label-secondary);}',
  /*
   * Narrow sidebars: the strip tightens but keeps every control (the canvas core
   * must stay clear, so the buttons lose width, never height).
   *
   * M8: `@container`, not `@media` — the strip belongs to the SIDEBAR, and a
   * 360px sidebar inside a 1200px window is the normal DSH layout. The container
   * is declared once on the plugin root (./Body.js). The `@media` copy stays as
   * the fallback for engines without container queries.
   */
  '@container (max-width:420px){' + KM_NAV_NARROW_RULES + '}',
  '@supports not (container-type: inline-size){@media (max-width:420px){' +
    KM_NAV_NARROW_RULES + '}}',
].join('\n')

/** Percent as the tooltip / `aria-valuetext` shows it (no locale digits). */
function kmNavPercentLabel(zoom) {
  var value = typeof zoom === 'number' && isFinite(zoom) ? zoom : 100
  return String(Math.round(value)) + '%'
}

/**
 * Build the navigator component.
 * @param {object} React - the shared React instance from the browser module table.
 * @param {object} dictionary - `KM_DICT` (`{zh, en}`) from ./plugin.js.
 * @returns {Function} component taking the props documented in the code below.
 */
function createKmNavigator(React, dictionary) {
  var h = React.createElement
  var FALLBACK = dictionary && dictionary.zh ? dictionary : { zh: {}, en: {} }

  function textOf(t, key) {
    if (typeof t === 'function') {
      try {
        var translated = t(key)
        if (typeof translated === 'string' && translated !== key) return translated
      } catch (error) {
        // fall through to the bundled table
      }
    }
    var table = FALLBACK.zh
    return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : key
  }

  /** `URL.createObjectURL` for SVG markup; '' when the host has no Blob/URL. */
  function makeThumbUrl(markup) {
    var win = typeof window === 'undefined' ? null : window
    var urls = win && (win.URL || win.webkitURL)
    var BlobCtor = win && typeof win.Blob === 'function' ? win.Blob : (typeof Blob === 'function' ? Blob : null)
    if (!urls || typeof urls.createObjectURL !== 'function' || !BlobCtor) return ''
    var blob = new BlobCtor([markup], { type: 'image/svg+xml;charset=utf-8' })
    return urls.createObjectURL(blob)
  }

  /** Release one object URL (never throws: a refusing registry is not fatal). */
  function revokeThumbUrl(url) {
    if (typeof url !== 'string' || url === '') return
    var win = typeof window === 'undefined' ? null : window
    var urls = win && (win.URL || win.webkitURL)
    if (!urls || typeof urls.revokeObjectURL !== 'function') return
    try {
      urls.revokeObjectURL(url)
    } catch (error) {
      // ignore: the URL is already gone, or the registry refuses
    }
  }

  /**
   * The navigator.
   * @param {object} props
   *   `t` copy seat; `zoom` percent; `hand` / `canZoomIn` / `canZoomOut`
   *   booleans; `onZoom(percent)`, `onZoomStep(delta)`, `onHand()`,
   *   `onCamera()`; `measureGraph()` → `{ok, graph}`; `measureSnapshot(width,
   *   height)` → `{ok, markup}` (one whole-map SVG snapshot); `currentView()` →
   *   `{x,y,width,height}`; `subscribe(fn)` → unsubscribe, called whenever the
   *   engine's view moves; `onPan({x,y})` → centre the canvas on a graph point.
   */
  function KmNavigator(props) {
    var tr = function (key) { return textOf(props.t, key) }

    var openState = React.useState(false)
    var open = openState[0]
    var setOpen = openState[1]
    /** `{url, graph, fit}` — one snapshot per open (see the lease above). */
    var shotState = React.useState(null)
    var shot = shotState[0]
    var setShot = shotState[1]
    /** The viewport band as 0…1 fractions of the graph box. */
    var bandState = React.useState(null)
    var band = bandState[0]
    var setBand = bandState[1]
    /** Why the last attempt produced no plate (diagnostic, see below). */
    var reasonState = React.useState('')
    var reason = reasonState[0]
    var setReason = reasonState[1]
    var dragState = React.useState(false)
    var dragging = dragState[0]
    var setDragging = dragState[1]
    /** The rail's pointer drag, mirrored here so a move knows it is a drag. */
    var trackDragState = React.useState(false)
    var trackDragging = trackDragState[0]
    var setTrackDragging = trackDragState[1]

    var zoom = typeof props.zoom === 'number' && isFinite(props.zoom) ? props.zoom : 100
    var ratio = kmNavZoomRatio(zoom)
    var dotTop = Math.round(ratio * KM_NAV_TRACK_PX)
    var originTop = Math.round(kmNavZoomRatio(100) * KM_NAV_TRACK_PX)

    function emitZoom(percent) {
      if (typeof props.onZoom === 'function') props.onZoom(percent)
    }

    function emitStep(delta) {
      if (typeof props.onZoomStep === 'function') props.onZoomStep(delta)
    }

    /* ---------------------------------------------------------------- strip */

    /**
     * One strip button. The signature deliberately mirrors ./Toolbar.js
     * `button(id, labelKey, iconName, …)` so the build's icon gate reads this
     * file with the same parser (see build.mjs `auditIconCallSites`).
     */
    function button(id, labelKey, iconName, onClick, disabled, extra) {
      var title = tr(labelKey)
      var base = {
        type: 'button',
        key: id,
        className: 'km-nav-btn',
        'data-km-nav': id,
        title: title,
        'aria-label': title,
        disabled: !!disabled,
        onClick: disabled ? undefined : onClick,
      }
      if (iconName) base['data-km-icon'] = iconName
      if (extra) {
        for (var name in extra) {
          if (Object.prototype.hasOwnProperty.call(extra, name)) base[name] = extra[name]
        }
      }
      var kids = []
      if (iconName) kids.push(kmIconNode(h, iconName, KM_ICON_PX))
      else kids.push(h('span', { key: 'word', className: 'km-nav-word' }, title))
      return h('button', base, kids)
    }

    /** Read the rail's box and ask the pure mapping which stop was pressed. */
    function stopAtPointer(element, clientY) {
      var rect = null
      try {
        rect = element && typeof element.getBoundingClientRect === 'function'
          ? element.getBoundingClientRect()
          : null
      } catch (error) {
        rect = null
      }
      if (!rect) return null
      return kmNavStopFromPointer(rect.top, rect.height, clientY)
    }

    function trackPointerDown(event) {
      if (!event) return
      if (typeof event.preventDefault === 'function') event.preventDefault()
      if (typeof event.stopPropagation === 'function') event.stopPropagation()
      var element = event.currentTarget
      if (element && typeof element.setPointerCapture === 'function' && isFinite(event.pointerId)) {
        try {
          element.setPointerCapture(event.pointerId)
        } catch (error) {
          // a refusing capture still leaves the click path working
        }
      }
      setTrackDragging(true)
      var stop = stopAtPointer(element, event.clientY)
      if (stop !== null) emitZoom(stop)
    }

    function trackPointerMove(event) {
      if (!trackDragging || !event) return
      var stop = stopAtPointer(event.currentTarget, event.clientY)
      if (stop !== null) emitZoom(stop)
    }

    function trackPointerUp(event) {
      setTrackDragging(false)
      var element = event && event.currentTarget ? event.currentTarget : null
      if (element && typeof element.releasePointerCapture === 'function' && isFinite(event.pointerId)) {
        try {
          element.releasePointerCapture(event.pointerId)
        } catch (error) {
          // already released by the browser
        }
      }
    }

    function trackKeyDown(event) {
      if (!event) return
      var intent = kmNavKeyIntent(event.key)
      if (!intent) return
      if (typeof event.preventDefault === 'function') event.preventDefault()
      if (typeof event.stopPropagation === 'function') event.stopPropagation()
      if (intent.kind === 'step') emitStep(intent.delta)
      else emitZoom(intent.percent)
    }

    var trackChildren = [
      h('span', { key: 'rail', className: 'km-nav-rail', 'aria-hidden': 'true' }),
      h('span', {
        key: 'origin',
        className: 'km-nav-origin',
        'data-km-nav': 'origin',
        'aria-hidden': 'true',
        style: { top: originTop + 'px' },
      }),
      h('span', {
        key: 'dot',
        className: 'km-nav-dot',
        'data-km-nav': 'dot',
        'aria-hidden': 'true',
        style: { top: dotTop + 'px' },
      }),
    ]

    var track = h('div', {
      key: 'track',
      className: 'km-nav-track',
      'data-km-nav': 'track',
      role: 'slider',
      tabIndex: 0,
      'aria-label': tr('nav.track'),
      'aria-orientation': 'vertical',
      'aria-valuemin': String(kmNavZoomBounds().min),
      'aria-valuemax': String(kmNavZoomBounds().max),
      'aria-valuenow': String(Math.round(zoom)),
      'aria-valuetext': kmNavPercentLabel(zoom),
      title: tr('nav.track') + ' ' + kmNavPercentLabel(zoom),
      onPointerDown: trackPointerDown,
      onPointerMove: trackPointerMove,
      onPointerUp: trackPointerUp,
      onPointerCancel: trackPointerUp,
      onDoubleClick: function () { emitZoom(100) },
      onKeyDown: trackKeyDown,
    }, trackChildren)

    var stripChildren = [
      button('zoom-in', 'nav.zoomIn', 'zoom-in', function () { emitStep(1) },
        props.canZoomIn === false),
      track,
      button('zoom-out', 'nav.zoomOut', 'zoom-out', function () { emitStep(-1) },
        props.canZoomOut === false),
      button('hand', 'nav.hand', 'hand', function () {
        if (typeof props.onHand === 'function') props.onHand()
      }, false, {
        className: 'km-nav-btn is-tall' + (props.hand === true ? ' is-active' : ''),
        'aria-pressed': props.hand === true ? 'true' : 'false',
        'data-km-nav-active': props.hand === true ? 'true' : 'false',
      }),
      button('camera', 'nav.camera', 'camera', function () {
        if (typeof props.onCamera === 'function') props.onCamera()
      }, false, { className: 'km-nav-btn is-tall' }),
      button('preview', 'nav.preview', 'navigator', function () { setOpen(!open) }, false, {
        className: 'km-nav-btn is-tall' + (open ? ' is-active' : ''),
        'aria-pressed': open ? 'true' : 'false',
        'aria-expanded': open ? 'true' : 'false',
        'data-km-nav-active': open ? 'true' : 'false',
      }),
    ]

    /* -------------------------------------------------------------- mini-map */

    /**
     * Re-read the viewport band from the engine. Cheap enough to run on every
     * `viewchange` (the engine coalesces those to one per frame), and it never
     * rebuilds the snapshot: panning does not change what the map LOOKS like.
     */
    function readBand(graph) {
      if (!graph) return
      var view = null
      try {
        view = typeof props.currentView === 'function' ? props.currentView() : null
      } catch (error) {
        view = null
      }
      if (!view) return
      var next = kmNavBandOf(view, graph)
      setBand(function (previous) {
        if (!next) return null
        if (previous &&
          Math.abs(previous.left - next.left) < 0.001 &&
          Math.abs(previous.top - next.top) < 0.001 &&
          Math.abs(previous.width - next.width) < 0.001 &&
          Math.abs(previous.height - next.height) < 0.001) return previous
        return next
      })
    }

    /*
     * The snapshot lease lives for exactly as long as `open` is true. Every
     * interleaving is safe: acquire replaces (releases) whatever was held, and
     * the cleanup releases unconditionally, so a StrictMode double-invoke or a
     * close-then-reopen cannot leak a URL (see `createKmNavThumbLease`).
     */
    React.useEffect(function () {
      if (!open) return undefined
      /*
       * ONE measurement per opening: the graph box, then — at exactly the pixel
       * size the plate needs — one snapshot. Splitting it into "where is the map"
       * and "photograph it at this size" is what keeps the bitmap's aspect ratio
       * equal to the fitted rectangle, so the viewport overlay lands on the same
       * pixels the map was drawn at instead of on letterbox padding.
       */
      var measured = null
      try {
        measured = typeof props.measureGraph === 'function' ? props.measureGraph() : null
      } catch (error) {
        measured = null
      }
      var graph = measured && measured.ok === true && measured.graph ? measured.graph : null
      var fit = kmNavThumbFit(graph, KM_NAV_THUMB_WIDTH, KM_NAV_THUMB_HEIGHT)
      var shotWidth = Math.max(1, Math.round((fit.ok ? fit.width : KM_NAV_THUMB_WIDTH) * KM_NAV_SHOT_SCALE))
      var shotHeight = Math.max(1, Math.round((fit.ok ? fit.height : KM_NAV_THUMB_HEIGHT) * KM_NAV_SHOT_SCALE))
      var lastReason = ''
      var lease = createKmNavThumbLease({
        create: function () {
          if (!graph) {
            lastReason = 'graph'
            return null
          }
          if (typeof props.measureSnapshot !== 'function') {
            lastReason = 'wiring'
            return null
          }
          var snapshot = props.measureSnapshot(shotWidth, shotHeight)
          var ok = snapshot && snapshot.ok === true
          lastReason = ok ? '' : String((snapshot && snapshot.reason) || 'snapshot')
          return snapshot
        },
        makeUrl: makeThumbUrl,
        revoke: revokeThumbUrl,
      })
      var built = lease.acquire()
      setShot(built ? { url: built.url, graph: graph, fit: fit } : null)
      setReason(built ? '' : (lastReason || 'snapshot'))
      if (graph) readBand(graph)
      else setBand(null)
      function sync() {
        readBand(graph)
      }
      var off = null
      if (typeof props.subscribe === 'function') {
        try {
          off = props.subscribe(sync)
        } catch (error) {
          off = null
        }
      }
      return function () {
        if (typeof off === 'function') {
          try {
            off()
          } catch (error) {
            // an unsubscribe that throws still must not keep the URL alive
          }
        }
        lease.release()
        // The revoked URL must also leave the tree: an <img> pointing at a
        // revoked blob renders as a broken image, not as "no thumbnail".
        setShot(null)
        setBand(null)
      }
    }, [open])

    /** The plate's own rect: a pan click is measured against it, not the strip. */
    function hitRectOf(element) {
      try {
        return element && typeof element.getBoundingClientRect === 'function'
          ? element.getBoundingClientRect()
          : null
      } catch (error) {
        return null
      }
    }

    /** Pan so that the clicked spot on the thumbnail sits in the middle. */
    function panToPointer(element, clientX, clientY) {
      if (!shot || !shot.fit || !shot.graph) return
      var rect = hitRectOf(element)
      if (!rect) return
      var fit = shot.fit
      if (!(fit.width > 0) || !(fit.height > 0)) return
      var fractionX = (clientX - rect.left - fit.left) / fit.width
      var fractionY = (clientY - rect.top - fit.top) / fit.height
      var point = kmNavGraphPoint(shot.graph, fractionX, fractionY)
      if (typeof props.onPan === 'function') props.onPan(point)
    }

    function hitPointerDown(event) {
      if (!event) return
      if (typeof event.preventDefault === 'function') event.preventDefault()
      if (typeof event.stopPropagation === 'function') event.stopPropagation()
      var element = event.currentTarget
      if (element && typeof element.setPointerCapture === 'function' && isFinite(event.pointerId)) {
        try {
          element.setPointerCapture(event.pointerId)
        } catch (error) {
          // ignore
        }
      }
      setDragging(true)
      panToPointer(element, event.clientX, event.clientY)
    }

    function hitPointerMove(event) {
      if (!dragging || !event) return
      panToPointer(event.currentTarget, event.clientX, event.clientY)
    }

    function hitPointerUp(event) {
      setDragging(false)
      var element = event && event.currentTarget ? event.currentTarget : null
      if (element && typeof element.releasePointerCapture === 'function' && isFinite(event.pointerId)) {
        try {
          element.releasePointerCapture(event.pointerId)
        } catch (error) {
          // ignore
        }
      }
    }

    var previewChildren = []
    if (shot && shot.url) {
      var shotStyle = {
        left: Math.round(shot.fit.left) + 'px',
        top: Math.round(shot.fit.top) + 'px',
        width: Math.round(shot.fit.width) + 'px',
        height: Math.round(shot.fit.height) + 'px',
      }
      previewChildren.push(h('img', {
        key: 'shot',
        className: 'km-nav-shot',
        'data-km-nav': 'shot',
        src: shot.url,
        alt: '',
        'aria-hidden': 'true',
        draggable: false,
        style: shotStyle,
      }))
    }
    if (shot && shot.fit && shot.fit.ok && band) {
      previewChildren.push(h('span', {
        key: 'viewrect',
        className: 'km-nav-viewrect',
        'data-km-nav': 'viewrect',
        'aria-hidden': 'true',
        style: {
          left: Math.round(shot.fit.left + band.left * shot.fit.width) + 'px',
          top: Math.round(shot.fit.top + band.top * shot.fit.height) + 'px',
          width: Math.max(1, Math.round(band.width * shot.fit.width)) + 'px',
          height: Math.max(1, Math.round(band.height * shot.fit.height)) + 'px',
        },
      }))
    }
    if (!shot) {
      previewChildren.push(h('span', {
        key: 'empty',
        className: 'km-nav-empty',
        'data-km-nav': 'empty',
        // The reason the thumbnail could not be drawn is a diagnostic, not
        // copy: it keeps "no mini-map" from being a silent blank plate.
        'data-km-nav-reason': reason,
      }, tr('nav.previewEmpty')))
    }
    previewChildren.push(h('div', {
      key: 'hit',
      className: 'km-nav-hit' + (dragging ? ' is-dragging' : ''),
      'data-km-nav': 'preview-hit',
      onPointerDown: hitPointerDown,
      onPointerMove: hitPointerMove,
      onPointerUp: hitPointerUp,
      onPointerCancel: hitPointerUp,
    }))

    var preview = open
      ? h('div', {
        className: 'km-nav-preview',
        /*
         * `plate`, not `preview`: the strip's own toggle button already carries
         * `data-km-nav="preview"`, and two elements answering the same selector
         * is how a test (or a stylesheet) silently measures the wrong one.
         */
        'data-km-nav': 'plate',
        role: 'group',
        'aria-label': tr('nav.preview'),
        style: { width: KM_NAV_THUMB_WIDTH + 'px', height: KM_NAV_THUMB_HEIGHT + 'px' },
      }, previewChildren)
      : null

    return [
      h('div', {
        key: 'strip',
        className: 'km-nav',
        'data-km-nav': 'strip',
        role: 'toolbar',
        'aria-orientation': 'vertical',
        'aria-label': tr('nav.label'),
      }, stripChildren),
      preview,
    ]
  }

  return KmNavigator
}
