/*
 * KM mindmap canvas affordances — authored source, concatenated into
 * lib/client.js by lib/km/build.mjs (single-classic-script constraint: see the
 * header of ./Body.js).
 *
 * WHY THIS FILE EXISTS (design Q-004 interaction-spec.md §5, §2.6 R31; F1)
 * -----------------------------------------------------------------------
 * The reported defect was "左键在空白处拖拽无响应（不能平移画布）". The reference
 * answers what that gesture MEANS, and it is not panning:
 *
 *   · PAN is a right-drag / Alt-drag / wheel / drag-on-the-root gesture.
 *     kityminder-core `src/module/view.js` (@99242 in vendor/kityminder-core.js)
 *     binds mousedown only for `e.getTargetNode() == this.getRoot() ||
 *     e.originEvent.button == 2 || e.originEvent.altKey`, then pans from 10px on.
 *     That code is INSIDE the shipped core, so right/Alt drag already works here.
 *   · BLANK LEFT DRAG is a rubber-band SELECTION (框选).
 *     core `src/module/select.js` (@92246 in the same file): on mousedown with
 *     `!button && !altKey` on no node it does `removeAllSelectedNodes()` then
 *     starts the marquee; from 10px the rectangle is drawn and every
 *     intersecting node is selected. The engine owns that gesture — the shell
 *     must not steal it, and it does not.
 *
 * So why did it look dead? Because the marquee was invisible. The `fresh-*`
 * theme family (`fresh-blue` is the default theme) declares
 *
 *     "marquee-background": hsl(<accent>, 100%, 80%).set("a", .1)
 *     "marquee-stroke":     hsl(<accent>, 37%, 60%)
 *
 * (@123900-@124400) over a `#fbfbfb` canvas: a 10%-alpha pale-blue fill plus a
 * 1px pale-blue outline, then `setOpacity(.8)` on the path (@92394). On the
 * default light canvas that is a nearly invisible rectangle — the gesture
 * worked, the feedback did not.
 *
 * The fix keeps the gesture and the theme's own palette: the marquee is redrawn
 * with the theme's *selection* colour (`selected-stroke`, which every theme that
 * can select nodes defines — `hsl(<accent>,26%,30%)` for `fresh-*`) and a
 * stronger fill alpha. No colour is invented and nothing is hard-coded: both
 * values come out of the live theme registry, so switching the map theme keeps
 * the feedback legible (classic/tianpan/wire themes have their own selection
 * colours).
 */

/** Fill alpha for the marquee: reference 0.1 is invisible, this reads as a selection. */
var KM_MARQUEE_FILL_ALPHA = 0.12

/** Theme keys that can supply a selection colour, most specific first. */
var KM_MARQUEE_COLOR_KEYS = ['selected-stroke', 'selected-background', 'main-stroke', 'connect-color']

/**
 * Coerce a theme value into a `kity.Color`.
 *
 * Theme values are either CSS strings or already-built `kity.Color` instances
 * (the `fresh-*` factory uses `Color.createHSL(...).set('a', …)`), so both shapes
 * are accepted: `Color.parse` takes a string, or the plain `{r,g,b,a}` record
 * that `Color#valueOf()` returns.
 *
 * @param {object} value - theme value.
 * @returns {object|null} `kity.Color` or null when kity is unavailable.
 */
function kmKityColor(value) {
  var kity = typeof window !== 'undefined' ? window.kity : null
  var Color = kity && kity.Color
  if (!Color || typeof Color.parse !== 'function' || !value) return null
  try {
    if (typeof value === 'string') return Color.parse(value)
    if (typeof value === 'object') {
      var plain = typeof value.valueOf === 'function' ? value.valueOf() : value
      if (plain && typeof plain.r === 'number') return Color.parse(plain)
      if (typeof value.r === 'number') return Color.parse(value)
    }
  } catch (error) {
    return null
  }
  return null
}

/**
 * Make the engine's rubber-band selection visible, using the theme's own
 * selection colour.
 *
 * Mutates the LIVE theme registry object that `minder.getThemeItems()` returns
 * (the same object `getStyle()` reads), so every marquee drawn afterwards picks
 * the new values up. Called at mount and again on `themechange`.
 *
 * @param {object} minder - a `kityminder.Minder`.
 * @returns {{ok:boolean, theme:string, source:string|null, changed:object}}
 *   `changed` holds `{key: {from, to}}` so a test can assert the delta without a
 *   browser.
 */
function kmStrengthenMarquee(minder) {
  var report = { ok: false, theme: '', source: null, changed: {} }
  if (!minder || typeof minder.getThemeItems !== 'function') return report
  var theme = null
  try {
    theme = minder.getThemeItems()
  } catch (error) {
    theme = null
  }
  if (!theme || typeof theme !== 'object') return report
  try {
    report.theme = typeof minder.getTheme === 'function' ? String(minder.getTheme() || '') : ''
  } catch (error) {
    report.theme = ''
  }

  var stroke = null
  for (var i = 0; i < KM_MARQUEE_COLOR_KEYS.length; i += 1) {
    var key = KM_MARQUEE_COLOR_KEYS[i]
    var color = kmKityColor(theme[key])
    if (color) {
      stroke = color
      report.source = key
      break
    }
  }
  if (!stroke) return report

  var fill = null
  try {
    fill = typeof stroke.clone === 'function' ? stroke.clone() : kmKityColor(stroke)
    if (fill && typeof fill.set === 'function') fill.set('a', KM_MARQUEE_FILL_ALPHA)
    else fill = null
  } catch (error) {
    fill = null
  }

  var previousStroke = theme['marquee-stroke']
  var previousFill = theme['marquee-background']
  theme['marquee-stroke'] = stroke
  if (fill) theme['marquee-background'] = fill
  report.changed['marquee-stroke'] = {
    from: previousStroke === undefined ? null : String(previousStroke),
    to: String(stroke),
  }
  if (fill) {
    report.changed['marquee-background'] = {
      from: previousFill === undefined ? null : String(previousFill),
      to: String(fill),
    }
  }
  report.ok = true
  return report
}
