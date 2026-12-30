/*
 * Search bar (M8) — the pure half of the canvas search overlay.
 *
 * The reference product implements search in its SHELL, not in the core
 * (`.scratch/ux-site/site.js`, the `searchBox` directive):
 *
 *   · flatten the tree once (`root.traverse` → `j`), then
 *   · match `getText().toLowerCase().indexOf(keyword)` (plus the note field),
 *   · keep the flattened ORDER as the match order,
 *   · step with `(length + lastIndex ± 1) % length` — i.e. wrap at both ends,
 *   · on a hit: `execCommand('camera', node, 50)` then `select(node, true)` and
 *     expand the node,
 *   · an empty/blank keyword selects nothing at all.
 *
 * This module keeps the parts that can be asserted without a browser (matching,
 * stepping, the count line) and leaves the DOM/camera work to ./Body.js.
 *
 * Copy: no UI string lives here. The count line is a DICTIONARY TEMPLATE with
 * `{n}` / `{m}` slots (`search.count`), so zh and en can order them differently
 * ("第 {n} / 共 {m}" vs "{n} of {m}") without a second formatting path.
 */

/**
 * One node's searchable text, or '' (never throws).
 * @param {object} node
 * @returns {string}
 */
function kmSearchTextOf(node) {
  if (!node) return ''
  var value = null
  try {
    if (typeof node.getText === 'function') value = node.getText()
    else if (typeof node.getData === 'function') value = node.getData('text')
  } catch (error) {
    return ''
  }
  if (value === null || value === undefined) return ''
  return String(value)
}

/**
 * Normalise a query for matching: trimmed, lower-cased (ASCII-insensitive).
 * @param {string} query
 * @returns {string} '' when the query cannot match anything
 */
function kmSearchQueryText(query) {
  if (typeof query !== 'string') return ''
  var text = query.replace(/^\s+|\s+$/g, '')
  return text === '' ? '' : text.toLowerCase()
}

/**
 * Every node whose text CONTAINS the query, in tree order.
 *
 * @param {object|null} root - the document root.
 * @param {string} query - raw user input; blank means "no matches".
 * @returns {object[]} matches in traversal order (the reference's own order).
 */
function kmSearchMatches(root, query) {
  var needle = kmSearchQueryText(query)
  if (needle === '' || !root || typeof root.traverse !== 'function') return []
  var matches = []
  try {
    root.traverse(function (node) {
      var text = kmSearchTextOf(node)
      if (text === '') return
      if (text.toLowerCase().indexOf(needle) >= 0) matches.push(node)
    })
  } catch (error) {
    // A traversal that throws answers "nothing found"; it never half-fills.
    return []
  }
  return matches
}

/**
 * Step the match cursor, wrapping at both ends.
 *
 * `(count + index + delta) % count` is the reference's `(k.length+i)%k.length`,
 * with two extra behaviours the reference gets from its initial state:
 *   · nothing to step through (`count <= 0`) → `-1`;
 *   · no cursor yet (`index < 0`) → the FIRST match for `+1`, the LAST for `-1`.
 *
 * @param {number} count - how many matches there are.
 * @param {number} index - the current 0-based cursor, or -1.
 * @param {number} delta - +1 next, -1 previous.
 * @returns {number} the new 0-based cursor, or -1 when there is nothing to pick.
 */
function kmSearchStep(count, index, delta) {
  var total = typeof count === 'number' && isFinite(count) ? Math.floor(count) : 0
  if (total <= 0) return -1
  var step = delta < 0 ? -1 : 1
  if (typeof index !== 'number' || !isFinite(index) || index < 0) {
    return step > 0 ? 0 : total - 1
  }
  var from = Math.floor(index)
  return ((from + step) % total + total) % total
}

/**
 * The count line, from a dictionary template with `{n}` / `{m}`.
 *
 * A 1-based `n` is what a human reads ("第 2 / 共 5"), and 0 is what the bar
 * shows when there is no hit at all — the same slot, so an empty result reads
 * "第 0 / 共 0" rather than a blank box or a missing field.
 *
 * @param {string} template - e.g. `'第 {n} / 共 {m}'`.
 * @param {number} index - 0-based cursor, or -1.
 * @param {number} count - number of matches.
 * @returns {string}
 */
function kmSearchCountText(template, index, count) {
  var text = typeof template === 'string' ? template : ''
  var total = typeof count === 'number' && isFinite(count) && count > 0 ? Math.floor(count) : 0
  var position = total === 0 || typeof index !== 'number' || !isFinite(index) || index < 0
    ? 0
    : Math.min(total, Math.floor(index) + 1)
  return text.replace(/\{n\}/g, String(position)).replace(/\{m\}/g, String(total))
}

/**
 * The bar's styling. Host tokens only (the build's style gate fails on a literal
 * colour), and `position:absolute` INSIDE the canvas box — the same containing
 * block the ring and the navigator use, so `top/right` mean "the drawing area's
 * corner", not "the sidebar's".
 *
 * The reference floats a 360×40 box at the right of its tab strip. A 300–420px
 * sidebar cannot host a 360px box, so it spans the canvas width instead
 * (recorded deviation: same content, different shape).
 */
var KM_SEARCH_CSS = [
  '.km-search{position:absolute;top:6px;right:6px;left:6px;z-index:12;box-sizing:border-box;' +
    'display:flex;align-items:center;gap:4px;padding:4px 6px;' +
    'background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);' +
    'border-radius:6px;box-shadow:0 2px 10px color-mix(in srgb,var(--dsw-alias-label-primary) 18%,transparent);' +
    'font-family:inherit;font-size:12px;line-height:1.4;}',
  '.km-search-input{flex:1 1 auto;min-width:0;box-sizing:border-box;padding:2px 6px;' +
    'font-size:12px;line-height:1.6;font-family:inherit;color:var(--dsw-alias-label-primary);' +
    'background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);border-radius:4px;}' +
    '.km-search-input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
  '.km-search-count{flex:0 0 auto;color:var(--dsw-alias-label-secondary);white-space:nowrap;' +
    'font-variant-numeric:tabular-nums;}',
  '.km-search-count.is-empty{color:var(--dsw-alias-state-error-primary);}',
  '.km-search button{display:inline-flex;flex:0 0 auto;align-items:center;justify-content:center;' +
    'width:22px;height:22px;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:4px;' +
    'background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;}' +
    '.km-search button:hover:not(:disabled){' +
    'background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,transparent);}' +
    '.km-search button:disabled{color:var(--dsw-alias-state-idle-primary);border-color:var(--dsw-alias-border-l1);cursor:default;}' +
    '.km-search button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
].join('\n')

/**
 * Build the search bar.
 *
 * It is a SIBLING of the canvas host (inside the positioned canvas box), not a
 * child of it: the FSM's key router listens on the host in the capture phase,
 * and a text field inside that subtree would have to be special-cased on every
 * key. Outside it, the bar's own `onKeyDown` is the only handler that sees a
 * keystroke typed into it — which is exactly "搜索框里的字不会被当成命令".
 *
 * @param {object} React
 * @param {object} dictionary - `KM_DICT` (`{zh, en}`) from ./plugin.js.
 * @returns {Function} component taking `{t, query, index, count, onQuery,
 *   onStep, onClose}`.
 */
function createKmSearchBar(React, dictionary) {
  var h = React.createElement
  var FALLBACK = dictionary && dictionary.zh ? dictionary : { zh: {}, en: {} }
  var useEffect = React.useEffect
  var useRef = React.useRef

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

  /* The build's icon gate parses THIS call shape (see lib/km/build.mjs), so the
   * bar's three buttons are audited exactly like the toolbar's. */
  function button(id, labelKey, iconName, onClick, disabled, extra) {
    var options = extra || {}
    var base = {
      type: 'button',
      'data-km-search': id,
      'data-km-icon': iconName,
      title: options.title || '',
      'aria-label': options.ariaLabel || '',
      disabled: disabled === true ? true : undefined,
    }
    if (disabled !== true) base.onClick = onClick
    if (options.className) base.className = options.className
    return h('button', base, kmIconNode(h, iconName, 16))
  }

  return function KmSearchBar(props) {
    var settings = props || {}
    var t = settings.t
    var inputRef = useRef(null)
    var query = typeof settings.query === 'string' ? settings.query : ''
    var count = typeof settings.count === 'number' && isFinite(settings.count) ? settings.count : 0
    var index = typeof settings.index === 'number' && isFinite(settings.index) ? settings.index : -1
    var hasMatches = count > 0
    var countText = kmSearchCountText(textOf(t, 'search.count'), index, count)

    /* Opening the bar is what focuses it: the toolbar button that opens it ends
     * by handing the keyboard back to the canvas, and a bar nobody can type into
     * would be worse than no bar at all. */
    useEffect(function () {
      var input = inputRef.current
      if (!input || typeof input.focus !== 'function') return
      try {
        input.focus({ preventScroll: true })
        if (typeof input.select === 'function') input.select()
      } catch (error) {
        try { input.focus() } catch (ignored) { /* a host that refuses focus keeps the bar read-only */ }
      }
    }, [])

    function onKeyDown(event) {
      if (!event) return
      var key = typeof event.key === 'string' ? event.key : ''
      var ctrl = event.ctrlKey === true || event.metaKey === true
      /*
       * Ctrl/Cmd+F must never reach the browser: the bar is already open, and
       * the host's own find box is not what the user asked for. It re-selects
       * the current keyword instead of closing (the reference's `d()`).
       */
      if (ctrl && (key === 'f' || key === 'F')) {
        event.preventDefault()
        event.stopPropagation()
        var input = inputRef.current
        if (input && typeof input.select === 'function') input.select()
        return
      }
      if (key === 'Escape' || key === 'Esc') {
        event.preventDefault()
        event.stopPropagation()
        if (typeof settings.onClose === 'function') settings.onClose()
        return
      }
      if (key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        if (!hasMatches) return
        if (typeof settings.onStep === 'function') settings.onStep(event.shiftKey === true ? -1 : 1)
      }
    }

    return h('div', {
      className: 'km-search',
      'data-km-search': 'bar',
      role: 'search',
      'aria-label': textOf(t, 'search.label'),
    },
    h('input', {
      ref: inputRef,
      type: 'text',
      className: 'km-search-input',
      'data-km-search': 'input',
      value: query,
      placeholder: textOf(t, 'search.placeholder'),
      'aria-label': textOf(t, 'search.label'),
      spellCheck: false,
      autoComplete: 'off',
      onKeyDown: onKeyDown,
      onChange: function (event) {
        var target = event && event.target ? event.target : null
        if (typeof settings.onQuery === 'function') settings.onQuery(target ? String(target.value) : '')
      },
    }),
    h('span', {
      className: 'km-search-count' + (query !== '' && !hasMatches ? ' is-empty' : ''),
      'data-km-search': 'count',
      role: 'status',
      'aria-live': 'polite',
      // A non-blank query with no hit says so in words; the numbers alone
      // ("第 0 / 共 0") are easy to read as a broken counter.
    }, query !== '' && !hasMatches ? textOf(t, 'search.none') : countText),
    button('search-prev', 'search.prev', 'chevron-up', function () {
      if (typeof settings.onStep === 'function') settings.onStep(-1)
    }, !hasMatches, { title: textOf(t, 'search.prev'), ariaLabel: textOf(t, 'search.prev') }),
    button('search-next', 'search.next', 'chevron-down', function () {
      if (typeof settings.onStep === 'function') settings.onStep(1)
    }, !hasMatches, { title: textOf(t, 'search.next'), ariaLabel: textOf(t, 'search.next') }),
    button('search-close', 'search.close', 'close', function () {
      if (typeof settings.onClose === 'function') settings.onClose()
    }, false, { title: textOf(t, 'search.close'), ariaLabel: textOf(t, 'search.close') }))
  }
}
