/*
 * KM mindmap node style — authored source, concatenated into lib/client.js by
 * lib/km/build.mjs.
 *
 * WHY THIS FILE EXISTS (M10). Five controls sat greyed out since M5a: 字号,
 * 字色, 背景色, 字体族 and 资源. Each one was re-investigated in the shipped
 * engine before anything was wired, and every answer below is a byte offset into
 * `vendor/kityminder-core.js` (the code that actually runs):
 *
 *   · `fontmodule`  vendor @68149 registers FOUR commands, all four writing one
 *     node `data` key and re-rendering:
 *       forecolor   → setData('color')       + render()
 *       background  → setData('background')  + render()
 *       fontfamily  → setData('font-family') + render() + layout()
 *       fontsize    → setData('font-size')   + render() + layout(300)
 *     so all four are "the engine has the command": nothing is written by the
 *     shell, the engine owns the field, the undo stack and the layout pass.
 *
 *   · the renderers read those keys back, which is what makes them real rather
 *     than "stored but never drawn":
 *       TextRenderer  @97349  i = getData('font-size') || getStyle('font-size')
 *                             j = getData('font-family') || getStyle('font-family')
 *                             → eachItem(setFont({family, size}))
 *       font hook     @67901  fill(getData('color') || selected-color || color)
 *       OutlineRenderer @81698  fill(getData('background') || …-background)
 *       ResourceRenderer @91972  one pill per getData('resource') entry, tinted
 *                             by getResourceColor(name) (@89419)
 *
 *   · `resource` is a command too (@90124): `resource <string|string[]>` →
 *     setData('resource', list) + render() + layout(200). It is a canvas pill
 *     list, NOT attachment storage: the engine stores the strings it is given
 *     and draws one capsule per string. The site's chip editor (add / tick /
 *     untick) is GPL shell code we do not copy; this module gives the same
 *     field a minimal honest face: add / remove / clear.
 *
 * CLEARING. All five commands are `setData(key, value)`; calling one with NO
 * argument stores `undefined`, which JSON.stringify then drops on export — so
 * "默认/清除" leaves no key behind (proved in .scratch/km-m10/probe-kernel.json:
 * `afterClear.data` has no `font-size`, and `resource: []` only appears if you
 * pass an empty ARRAY, which is why the clear path sends no argument at all).
 *
 * NO LITERAL COLOURS. The colour palette is not a list of hex values we made
 * up: it is a set of named slots read out of the ACTIVE theme's own dictionary
 * (`minder.getThemeItems()`, the same map `getStyle` reads). A swatch literally
 * carries a value the theme publishes, so the palette follows the skin and the
 * build gate can forbid literal colours in this file outright (see
 * COLOR_FREE_SOURCES in ./build.mjs). If a theme does not publish a slot, that
 * swatch simply does not exist — nothing is invented.
 */

/**
 * The 字号 ladder. Numbers, because the engine stores `font-size` as a number
 * and `layout()` measures with it (`setFont({size})` → the SVG `font-size`
 * attribute in user units, no CSS unit involved).
 */
var KM_FONT_SIZES = [10, 12, 14, 16, 20, 24, 32]

/**
 * The 字体族 menu. Six fixed families, each a real CSS family name that the
 * engine writes verbatim into `font-family` (kity `setFont` sets the attribute,
 * it does not quote or normalise). The same six measure differently in a real
 * browser — `.scratch/km-m10/probe-render.json` records monospace 72px vs
 * "Courier New" 79.21px vs "Microsoft YaHei" 66.45px on the same text — so the
 * choice is visible, not just stored.
 *
 * WHY NOT A FREE TEXT FIELD: a made-up family name renders as "nothing changed"
 * (the browser silently falls back), which is exactly the fake-capability shape
 * this batch is not allowed to ship.
 */
var KM_FONT_FAMILIES = [
  { value: 'sans-serif', labelKey: 'fontfamily.sans' },
  { value: 'serif', labelKey: 'fontfamily.serif' },
  { value: 'monospace', labelKey: 'fontfamily.mono' },
  { value: 'Microsoft YaHei', labelKey: 'fontfamily.hei' },
  { value: 'SimSun', labelKey: 'fontfamily.song' },
  { value: 'KaiTi', labelKey: 'fontfamily.kai' },
]

/**
 * One resource list per node is a pill row drawn to the RIGHT of the node, so
 * it eats canvas width; eight is already a wall of capsules on a 300–420px
 * sidebar. The cap is a UI rule (the field itself takes any array) and it is
 * enforced here, in the pure helpers, so the shell cannot disagree with itself.
 */
var KM_RESOURCE_MAX = 8

/**
 * The colour palette, as THEME SLOTS (not values).
 *
 * `labelKey` names the theme role, because that is the truth about where the
 * swatch came from: 「主题强调」 is `main-stroke`, 「深强调」 is `selected-stroke`.
 * Two kinds read different slots in a different order because the same role is
 * not equally usable as text and as a fill (a `root-color` white is a terrible
 * text colour on a light node, but a fine background).
 *
 * Order = usefulness order, so the first collapse-by-value wins the readable
 * name. `kmThemeSwatches` drops duplicates, non-colours and `url(…)` values.
 */
var KM_COLOR_SLOTS = {
  forecolor: [
    { key: 'main-color', labelKey: 'swatch.text' },
    { key: 'selected-stroke', labelKey: 'swatch.deep' },
    { key: 'drop-hint-color', labelKey: 'swatch.hint' },
    { key: 'connect-color', labelKey: 'swatch.accent' },
    { key: 'blur-selected-stroke', labelKey: 'swatch.soft' },
    { key: 'text-selection-color', labelKey: 'swatch.selection' },
    { key: 'root-color', labelKey: 'swatch.light' },
    { key: 'main-background', labelKey: 'swatch.pale' },
  ],
  background: [
    { key: 'main-background', labelKey: 'swatch.pale' },
    { key: 'root-background', labelKey: 'swatch.accentBg' },
    { key: 'blur-selected-stroke', labelKey: 'swatch.soft' },
    { key: 'selected-stroke', labelKey: 'swatch.deep' },
    { key: 'drop-hint-color', labelKey: 'swatch.hint' },
    { key: 'root-color', labelKey: 'swatch.light' },
    { key: 'background', labelKey: 'swatch.canvas' },
    { key: 'order-hint-path-color', labelKey: 'swatch.order' },
  ],
}

/**
 * The active theme's style dictionary.
 *
 * Accepts the Minder itself (the normal call) or a plain map (the tests), and
 * answers `{}` for anything the engine cannot answer — an empty palette is a
 * disabled picker, never a crash inside a render.
 *
 * @param {object} source - a Minder, or a `{styleName: value}` map.
 * @returns {object} the map (`{}` when unavailable).
 */
function kmThemeStyleMap(source) {
  if (!source || typeof source !== 'object') return {}
  if (typeof source.getThemeItems === 'function') {
    try {
      var items = source.getThemeItems()
      return items && typeof items === 'object' ? items : {}
    } catch (error) {
      return {}
    }
  }
  return source
}

/**
 * One theme style value as a colour string, or '' when it is not a colour.
 *
 * kity theme items are often `Color` objects (`createHSL(...)`), whose
 * `toString()` is `rgb(r, g, b)`; they MUST be stringified here, because the
 * string is what goes into node `data` and therefore into the `.km` file — a
 * raw Color object would export as `{r, g, b, …}`.
 */
function kmColorValue(raw) {
  if (typeof raw === 'string') {
    var text = raw.trim()
    if (text === '') return ''
    var lower = text.toLowerCase()
    if (lower === 'none' || lower === 'transparent') return ''
    // A background-image composite ("#3A4144 url(...)") is not a fill colour.
    if (lower.indexOf('url(') >= 0) return ''
    return text
  }
  if (raw && typeof raw === 'object' && typeof raw.toString === 'function') {
    var rendered = String(raw).trim()
    if (rendered === '' || rendered === '[object Object]') return ''
    return rendered
  }
  return ''
}

/**
 * The swatches of one kind, read out of a theme dictionary.
 *
 * @param {object} styleMap - `kmThemeStyleMap(...)` result.
 * @param {string} kind - `'forecolor'` | `'background'`.
 * @returns {Array<{key: string, labelKey: string, value: string}>}
 */
function kmThemeSwatches(styleMap, kind) {
  var slots = KM_COLOR_SLOTS[kind]
  if (!Array.isArray(slots)) return []
  var map = styleMap && typeof styleMap === 'object' ? styleMap : {}
  var out = []
  var seen = {}
  for (var i = 0; i < slots.length; i += 1) {
    var slot = slots[i]
    if (!slot || typeof slot.key !== 'string') continue
    if (!Object.prototype.hasOwnProperty.call(map, slot.key)) continue
    var value = kmColorValue(map[slot.key])
    if (value === '') continue
    if (seen[value] === true) continue
    seen[value] = true
    out.push({ key: slot.key, labelKey: slot.labelKey, value: value })
  }
  return out
}

/** The 字体族 options, copied so a caller cannot mutate the table. */
function kmFontFamilyOptions() {
  var out = []
  for (var i = 0; i < KM_FONT_FAMILIES.length; i += 1) {
    out.push({ value: KM_FONT_FAMILIES[i].value, labelKey: KM_FONT_FAMILIES[i].labelKey })
  }
  return out
}

/**
 * Normalise whatever `queryCommandValue('resource')` answered into the list the
 * panel shows: strings only, trimmed, blank entries dropped, duplicates dropped
 * (the engine's own queryValue already dedupes across a selection, but a `.km`
 * file written by hand may repeat one), capped at `KM_RESOURCE_MAX`.
 */
function kmResourceList(value) {
  var raw = []
  if (typeof value === 'string') raw.push(value)
  else if (Array.isArray(value)) raw = value
  var out = []
  var seen = {}
  for (var i = 0; i < raw.length; i += 1) {
    if (typeof raw[i] !== 'string') continue
    var name = raw[i].trim()
    if (name === '') continue
    if (seen[name] === true) continue
    seen[name] = true
    out.push(name)
    if (out.length >= KM_RESOURCE_MAX) break
  }
  return out
}

/**
 * Append one resource name. Returns the SAME array (by value) when the list is
 * full or the name is already there, so a caller can compare lengths instead of
 * writing an unchanged document (which would still push an undo step).
 */
function kmResourceAdd(list, name) {
  var current = kmResourceList(list)
  var wanted = typeof name === 'string' ? name.trim() : ''
  if (wanted === '') return { list: current, added: false, reason: 'empty' }
  if (current.length >= KM_RESOURCE_MAX) return { list: current, added: false, reason: 'full' }
  if (current.indexOf(wanted) >= 0) return { list: current, added: false, reason: 'duplicate' }
  return { list: current.concat([wanted]), added: true, reason: '' }
}

/** Remove one resource name by exact value; unchanged when it is not there. */
function kmResourceRemove(list, name) {
  var current = kmResourceList(list)
  var index = current.indexOf(String(name))
  if (index < 0) return { list: current, removed: false }
  return { list: current.slice(0, index).concat(current.slice(index + 1)), removed: true }
}
