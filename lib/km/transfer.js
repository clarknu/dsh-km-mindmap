/*
 * KM mindmap document transfer — the pure half of import/export (M4 §5).
 *
 * Authored source, concatenated into lib/client.js by lib/km/build.mjs.
 *
 * WHY THIS FILE EXISTS
 * --------------------
 * import/export has two very different halves:
 *   · the COMPONENT half — the hidden <input type=file>, the FileReader
 *     round trip, the canvas/`toBlob` pipeline and the React state changes —
 *     lives in ./Body.js, because it is React lifecycle;
 *   · the REST — what the file is called, whether a picked file is a mind map
 *     at all, which text the outline is, how the SAME SVG element becomes a
 *     `data:` URL, how a Blob becomes a download — lives here, guarded so that
 *     a missing DOM API is a `false`/reason instead of a throw.
 * Keeping this half here is what makes the failure paths assertable without a
 * page: "a .km with no `root.data` is rejected", "the download name is the
 * basename of the address", "the outline is reused from the clipboard module",
 * "a non-ASCII label survives the data URL" are one-line assertions.
 *
 * THE IMPORT RULE (design §3.3, M4 §5)
 * ------------------------------------
 * Import never writes. It replaces the graph in the mounted editor and reports
 * "unsaved"; only the explicit Save goes through the Host route (./Body.js
 * `handleSave`). A picked file that does not carry `root.data` is refused with a
 * readable reason instead of being poured into the engine.
 */

/** The extension the document preview claims; also the export default. */
var KM_TRANSFER_EXTENSION = 'km'

/** The default base name when the document address has no usable basename. */
var KM_TRANSFER_FALLBACK_NAME = 'mindmap'

/** Hard ceiling for the PNG raster (a 4× map would otherwise blow the canvas). */
var KM_PNG_MAX_EDGE = 4096

/** `n` copies of one string (no `String.prototype.repeat` in this bundle). */
function kmTransferRepeat(text, count) {
  var out = ''
  for (var i = 0; i < count; i += 1) out += text
  return out
}

/**
 * The file name (without extension) a download should carry: the basename of
 * the address the tab opened, so "导出" produces `my-map.km` next to `my-map.km`.
 *
 * @param {string} address - the document address (`resourceAddress`).
 * @param {string} [fallback] - used when the address has no basename.
 * @returns {string}
 */
function kmExportBaseName(address, fallback) {
  var name = typeof fallback === 'string' && fallback !== '' ? fallback : KM_TRANSFER_FALLBACK_NAME
  var text = typeof address === 'string' ? address : ''
  if (text === '') return name
  // Strip a query/fragment before looking for the separators, then take the
  // last path segment of either flavour (`/` and `\` both occur on Windows).
  text = text.replace(/[?#].*$/, '')
  var slash = Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\'))
  var base = slash >= 0 ? text.slice(slash + 1) : text
  if (base === '' || base === '.' || base === '..') return name
  var dot = base.lastIndexOf('.')
  if (dot > 0) base = base.slice(0, dot)
  return base === '' ? name : base
}

/**
 * One download name: base name + extension.
 * @param {string} address
 * @param {string} extension - with or without a leading dot.
 * @param {string} [fallback]
 * @returns {string}
 */
function kmExportFileName(address, extension, fallback) {
  var ext = typeof extension === 'string' ? extension.replace(/^\./, '') : ''
  if (ext === '') ext = KM_TRANSFER_EXTENSION
  return kmExportBaseName(address, fallback) + '.' + ext
}

/**
 * Validate a parsed `.km` document. The engine's `importData` walks
 * `root.data`/`root.children`, so a document without a `root` OBJECT breaks it;
 * requiring `root.data` to be an object is the documented shape of every km file
 * this plugin has written and of the reference product.
 *
 * @param {*} doc - the value `JSON.parse` produced.
 * @returns {{ok:boolean, reason:string, doc:object|null}}
 */
function kmValidateDocument(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, reason: 'shape', doc: null }
  var root = doc.root
  if (!root || typeof root !== 'object' || Array.isArray(root)) return { ok: false, reason: 'shape', doc: null }
  if (!root.data || typeof root.data !== 'object' || Array.isArray(root.data)) {
    return { ok: false, reason: 'shape', doc: null }
  }
  return { ok: true, reason: '', doc: doc }
}

/**
 * Parse the text of a picked file into a validated document.
 * @param {string} text
 * @returns {{ok:boolean, reason:string, detail:string, doc:object|null}}
 *   `reason` is `empty` | `json` | `shape` and maps to a `KM_DICT` line.
 */
function kmParseImportText(text) {
  var source = typeof text === 'string' ? text : ''
  if (source.charCodeAt(0) === 0xFEFF) source = source.slice(1)
  if (source.replace(/^\s+|\s+$/g, '') === '') {
    return { ok: false, reason: 'empty', detail: '', doc: null }
  }
  var parsed = null
  try {
    parsed = JSON.parse(source)
  } catch (error) {
    var detail = error && error.message ? String(error.message) : ''
    return { ok: false, reason: 'json', detail: detail, doc: null }
  }
  var checked = kmValidateDocument(parsed)
  if (!checked.ok) return { ok: false, reason: 'shape', detail: '', doc: null }
  return { ok: true, reason: '', detail: '', doc: parsed }
}

/**
 * The markdown outline of one exported subtree list.
 *
 * The readable outline itself is NOT re-implemented: it is the clipboard
 * module's `kmClipOutlineText` (4 spaces per level), which is already the
 * single source of "what a subtree looks like as text". Only the markdown
 * dressing is added here: the root line becomes an H1 and each remaining line
 * becomes a `- ` bullet indented two spaces per level.
 *
 * @param {object[]} items - exported subtrees (`[{data, children}]`).
 * @param {object} [options] - `{fallbackTitle}` used when the root has no text.
 * @returns {string} markdown, newline-terminated.
 */
function kmOutlineMarkdown(items, options) {
  var list = Array.isArray(items) ? items : []
  var settings = options || {}
  var body = ''
  if (typeof kmClipOutlineText === 'function') {
    body = kmClipOutlineText(list)
  } else {
    // Defensive: the bundler always ships both files, but a partial load must
    // not produce an empty download.
    var lines = []
    var walk = function (item, level) {
      if (!item || typeof item !== 'object') return
      var data = item.data && typeof item.data === 'object' ? item.data : {}
      var text = typeof data.text === 'string' ? data.text : ''
      lines.push(kmTransferRepeat('    ', level) + text.replace(/\r\n|\r|\n/g, ' '))
      var children = Array.isArray(item.children) ? item.children : []
      for (var i = 0; i < children.length; i += 1) walk(children[i], level + 1)
    }
    for (var n = 0; n < list.length; n += 1) walk(list[n], 0)
    body = lines.join('\n')
  }
  var rows = body === '' ? [] : body.replace(/\r\n|\r/g, '\n').split('\n')
  var title = ''
  var out = []
  for (var r = 0; r < rows.length; r += 1) {
    var line = rows[r]
    var lead = /^ */.exec(line)[0].length
    var text = line.slice(lead)
    if (r === 0) {
      title = text
      continue
    }
    if (text === '') continue
    var level = Math.floor(lead / 4)
    out.push(kmTransferRepeat('  ', level) + '- ' + text)
  }
  if (title === '') title = typeof settings.fallbackTitle === 'string' ? settings.fallbackTitle : ''
  var head = ['# ' + title, '']
  return head.concat(out).join('\n') + '\n'
}

/**
 * A `data:` URL for one serialized SVG document.
 *
 * `encodeURIComponent` (not `btoa`) because node labels are usually non-ASCII:
 * `btoa` throws on anything above U+00FF, which is exactly the "export PNG does
 * nothing" failure this function exists to avoid.
 *
 * @param {string} markup
 * @returns {string} the URL, or '' when there is nothing to encode.
 */
function kmSvgDataUrl(markup) {
  var text = typeof markup === 'string' ? markup : ''
  if (text === '') return ''
  if (text.indexOf('<?xml') !== 0) text = '<?xml version="1.0" encoding="UTF-8"?>\n' + text
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text)
}

/**
 * The raster scale for one PNG export: 2× by default, reduced until the longer
 * edge fits `KM_PNG_MAX_EDGE` (a canvas larger than that is refused by browsers
 * and would export as a blank image).
 * @param {number} width
 * @param {number} height
 * @returns {number} 1 … 3
 */
function kmPngScale(width, height) {
  var w = typeof width === 'number' && width > 0 ? width : 0
  var h = typeof height === 'number' && height > 0 ? height : 0
  var longest = Math.max(w, h)
  if (longest <= 0) return 1
  var scale = 2
  while (scale > 1 && longest * scale > KM_PNG_MAX_EDGE) scale -= 1
  return scale
}

/**
 * Trigger a browser download for one Blob.
 *
 * Every failure is a `false` return (never a throw): the caller turns it into a
 * readable status line instead of a silent no-op.
 *
 * @param {string} fileName
 * @param {object} blob
 * @returns {boolean}
 */
function kmDownloadBlob(fileName, blob) {
  if (!blob) return false
  var win = typeof window === 'undefined' ? null : window
  var doc = win && win.document ? win.document : null
  if (!doc || typeof doc.createElement !== 'function' || !doc.body) return false
  var urls = win && (win.URL || win.webkitURL)
  if (!urls || typeof urls.createObjectURL !== 'function') return false
  var url = ''
  try {
    url = urls.createObjectURL(blob)
  } catch (error) {
    return false
  }
  var anchor = null
  var clicked = false
  try {
    anchor = doc.createElement('a')
    anchor.href = url
    anchor.download = typeof fileName === 'string' && fileName !== '' ? fileName : 'download'
    anchor.rel = 'noopener'
    doc.body.appendChild(anchor)
    anchor.click()
    clicked = true
  } catch (error) {
    clicked = false
  }
  // The URL must outlive the current task (some engines start the download
  // asynchronously), then be released so the blob is not pinned forever.
  try {
    win.setTimeout(function () {
      try {
        if (anchor && anchor.parentNode) anchor.parentNode.removeChild(anchor)
      } catch (error) {
        // the node may already be gone
      }
      try {
        urls.revokeObjectURL(url)
      } catch (error) {
        // ignore
      }
    }, 0)
  } catch (error) {
    // a window without setTimeout keeps the URL; nothing else can be done
  }
  return clicked
}

/**
 * Trigger a browser download for one text payload.
 * @param {string} fileName
 * @param {string} text
 * @param {string} [mime]
 * @returns {boolean}
 */
function kmDownloadText(fileName, text, mime) {
  var win = typeof window === 'undefined' ? null : window
  var BlobCtor = win && typeof win.Blob === 'function' ? win.Blob : (typeof Blob === 'function' ? Blob : null)
  if (!BlobCtor) return false
  var type = typeof mime === 'string' && mime !== '' ? mime : 'text/plain;charset=utf-8'
  var blob = null
  try {
    blob = new BlobCtor([typeof text === 'string' ? text : String(text === undefined ? '' : text)], { type: type })
  } catch (error) {
    return false
  }
  return kmDownloadBlob(fileName, blob)
}

/**
 * The PNG export's background: the canvas' own computed colour, or the host's
 * `--dsw-alias-bg-base` token when the canvas is transparent.
 *
 * A LITERAL colour is deliberately never written here: this file is gated by
 * build.mjs like every other authored module, and a hard-coded white would be
 * wrong the moment the host switches to a dark theme.
 *
 * @param {object} element - the canvas container (may be null).
 * @returns {string} a CSS colour, or '' (leave the PNG transparent).
 */
function kmExportBackground(element) {
  var win = typeof window === 'undefined' ? null : window
  var style = null
  try {
    style = element && win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle(element) : null
  } catch (error) {
    style = null
  }
  var value = style && typeof style.backgroundColor === 'string' ? style.backgroundColor : ''
  if (value !== '' && value !== 'transparent' && value !== 'rgba(0, 0, 0, 0)') return value
  var root = win && win.document ? win.document.documentElement : null
  if (!root || !win.getComputedStyle) return ''
  var rootStyle = null
  try {
    rootStyle = win.getComputedStyle(root)
  } catch (error) {
    rootStyle = null
  }
  if (!rootStyle || typeof rootStyle.getPropertyValue !== 'function') return ''
  return String(rootStyle.getPropertyValue('--dsw-alias-bg-base') || '').trim()
}

/**
 * Snapshot the engine's SVG so it can be rasterized.
 *
 * WHY A CLONE AND NOT THE LIVE NODE: the live `<svg>` is transformed by the
 * viewport (pan/zoom) and carries page CSS that does not travel into a `data:`
 * image. The clone is pinned to the container's pixel size, given an explicit
 * `viewBox`, and every text run gets its COMPUTED `font-family` written as an
 * attribute — without that, a mind map whose labels are Chinese renders in the
 * browser default font (or, for the SVG-in-canvas path, in nothing at all).
 *
 * Every failure is a reason string (never a throw): the caller turns it into a
 * readable status line instead of a blank canvas.
 *
 * M7 adds an OPTIONAL explicit frame, which is what makes the navigator's
 * mini-map possible: pass a `viewBox` in the SVG's own user coordinates and the
 * clone is cropped to exactly that (the camera pan/zoom still sits INSIDE the
 * clone as a transform on the paper's group, so "the whole map, wherever the
 * viewport happens to be" is a different `viewBox`, not a different picture).
 *
 * @param {object} svg - the engine's `<svg>` element.
 * @param {object} [element] - unused; kept so callers can pass the container.
 * @param {object} [options] - `{viewBox:{x,y,width,height}, width, height}`;
 *   omit it for the PNG export's "what you see" snapshot.
 * @returns {{ok:boolean, reason:string, markup:string, width:number,
 *   height:number, textNodes:number, viewBox:object|null}}
 */
function kmSvgSnapshot(svg, element, options) {
  var settings = options || {}
  var frame = settings.viewBox && isFinite(settings.viewBox.x) && isFinite(settings.viewBox.y) &&
    settings.viewBox.width > 0 && settings.viewBox.height > 0
    ? settings.viewBox
    : null
  var report = { ok: false, reason: '', markup: '', width: 0, height: 0, textNodes: 0 }
  report.viewBox = frame
    ? { x: frame.x, y: frame.y, width: frame.width, height: frame.height }
    : null
  if (!svg || typeof svg.cloneNode !== 'function') {
    report.reason = 'no-svg'
    return report
  }
  var win = typeof window === 'undefined' ? null : window
  var rect = null
  try {
    rect = typeof svg.getBoundingClientRect === 'function' ? svg.getBoundingClientRect() : null
  } catch (error) {
    rect = null
  }
  /*
   * The painted size of the SNAPSHOT: for an explicit frame the caller decides
   * (a 140×120 plate rasterised at 2× = 280×240), otherwise the live box.
   */
  var askedWidth = typeof settings.width === 'number' && settings.width > 0 ? settings.width : 0
  var askedHeight = typeof settings.height === 'number' && settings.height > 0 ? settings.height : 0
  var width = askedWidth > 0 ? askedWidth
    : (rect && rect.width > 0 ? rect.width : (typeof svg.clientWidth === 'number' ? svg.clientWidth : 0))
  var height = askedHeight > 0 ? askedHeight
    : (rect && rect.height > 0 ? rect.height : (typeof svg.clientHeight === 'number' ? svg.clientHeight : 0))
  if (!(width > 0) || !(height > 0)) {
    report.reason = 'no-size'
    return report
  }
  var clone = null
  try {
    clone = svg.cloneNode(true)
  } catch (error) {
    clone = null
  }
  if (!clone) {
    report.reason = 'clone'
    return report
  }
  var roundedWidth = Math.round(width)
  var roundedHeight = Math.round(height)
  if (typeof clone.setAttribute === 'function') {
    clone.setAttribute('width', String(roundedWidth))
    clone.setAttribute('height', String(roundedHeight))
    if (frame) {
      // An explicit frame ALWAYS wins: the live `viewBox` (if any) describes the
      // visible crop, which is precisely what a whole-map thumbnail must not use.
      clone.setAttribute('viewBox', frame.x + ' ' + frame.y + ' ' + frame.width + ' ' + frame.height)
    } else if (!clone.getAttribute || !clone.getAttribute('viewBox')) {
      clone.setAttribute('viewBox', '0 0 ' + roundedWidth + ' ' + roundedHeight)
    }
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')

    var svgStyle = null
    try {
      svgStyle = win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle(svg) : null
    } catch (error) {
      svgStyle = null
    }
    var fallbackFont = svgStyle && typeof svgStyle.fontFamily === 'string' ? svgStyle.fontFamily : ''
    if (fallbackFont !== '') clone.setAttribute('font-family', fallbackFont)

    var sources = typeof svg.querySelectorAll === 'function' ? svg.querySelectorAll('text') : []
    var targets = typeof clone.querySelectorAll === 'function' ? clone.querySelectorAll('text') : []
    var limit = Math.min(sources.length || 0, targets.length || 0, 4000)
    for (var i = 0; i < limit; i += 1) {
      var computed = null
      try {
        computed = win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle(sources[i]) : null
      } catch (error) {
        computed = null
      }
      var family = computed && typeof computed.fontFamily === 'string' ? computed.fontFamily : fallbackFont
      if (family !== '') {
        try {
          targets[i].setAttribute('font-family', family)
        } catch (error) {
          // a node that refuses the attribute keeps the painted default
        }
      }
      var size = computed && typeof computed.fontSize === 'string' ? computed.fontSize : ''
      var hasSize = typeof targets[i].getAttribute === 'function' ? targets[i].getAttribute('font-size') : null
      if (size !== '' && !hasSize) {
        try {
          targets[i].setAttribute('font-size', size)
        } catch (error) {
          // same
        }
      }
      report.textNodes += 1
    }
  }
  var serializer = null
  try {
    if (win && typeof win.XMLSerializer === 'function') serializer = new win.XMLSerializer()
    else if (typeof XMLSerializer === 'function') serializer = new XMLSerializer()
  } catch (error) {
    serializer = null
  }
  if (!serializer || typeof serializer.serializeToString !== 'function') {
    report.reason = 'serializer'
    return report
  }
  try {
    report.markup = serializer.serializeToString(clone)
  } catch (error) {
    report.reason = 'serialize'
    return report
  }
  if (typeof report.markup !== 'string' || report.markup === '') {
    report.reason = 'serialize'
    return report
  }
  report.width = roundedWidth
  report.height = roundedHeight
  report.ok = true
  return report
}
