/*
 * KM mindmap clipboard bridge — authored source, concatenated into lib/client.js
 * by lib/km/build.mjs (the single-classic-script constraint is documented in
 * ./Body.js).
 *
 * WHY THIS FILE EXISTS (design Q-004 interaction-spec.md §8 + §10.1 G4)
 * ---------------------------------------------------------------------
 * The vendored engine ships the copy/cut/paste COMMANDS but, on every browser
 * that has `ClipboardEvent` and is not Gecko, deliberately registers no keys
 * and mounts no native listeners. Measured in vendor/kityminder-core.js:
 *
 *   · `supportClipboardEvent:function(a){return!!a.ClipboardEvent}(window)`
 *     (@41245) — true in Chromium, so the module takes the FIRST branch:
 *     `{commands:{copy,cut,paste}, clipBoardEvents:{copy,cut,paste},
 *       sendToClipboard}` and NO `commandShortcutKeys` (@57793…@58160).
 *     The other branch would register `copy:"normal::ctrl+c|"`, `cut`, `paste`
 *     (@58130). ⇒ in Chrome there is no key binding at all.
 *   · `clipBoardEvents` — the object that carries the module's own native
 *     handlers — is never mounted: `core/module.js` has that wiring commented
 *     out in this dist (`clipboard暂时全权交由玩不托管`).
 *   · the paste command reads a module-private buffer (`d`) that only the copy
 *     command fills, so it cannot be driven from outside the module either.
 *   · `.km-receiver` (the hidden input the engine listens on) binds
 *     `keydown keyup keypress copy paste blur focus input` and calls
 *     `event.preventDefault()` on EVERY one of them (@17490…@17920). That is
 *     why `Ctrl+C/X/V` cannot simply be left to bubble: the receiver would
 *     cancel the keydown, Chrome would then never fire the native `copy` /
 *     `cut` / `paste` event, and the clipboard would stay empty.
 *     `./fsm.js` therefore claims those three chords and does
 *     `stopPropagation()` ONLY — never `preventDefault()` —
 *     which keeps the receiver out of the path while leaving the browser's
 *     default action (the one that raises the clipboard event) intact.
 *
 * WHAT THE PAYLOAD IS (§8.1)
 * --------------------------
 * The internal format is a FACT of the reference product and may be reproduced:
 * a `\uFEFF`-prefixed JSON array of exported node subtrees, written under the
 * `application/km` type. Paste dispatches on it in this order:
 *
 *   1. `application/km` (or the same envelope arriving as text) → each item is
 *      imported as a child of every selected node, with FRESH node ids;
 *   2. an image (`items[].type` starts with `image/`) → a data URL through the
 *      engine's own `image` command; if that is unavailable the paste is
 *      ignored and the status bar says so (§8.2);
 *   3. plain text → the engine's own outline protocol `Text2Children`
 *      (vendor @10334), which is exactly what the spec means by "按大纲缩进解析
 *      成子节点树";
 *   4. anything else → ignored.
 *
 * ONE DELIBERATE DEVIATION, and why (gate A9)
 * -------------------------------------------
 * The reference writes the `\uFEFF`+JSON envelope into the `text/plain` slot, so
 * pasting into Notepad shows raw JSON. Gate A9 requires the opposite: pasting
 * into an external editor must give READABLE text with no envelope prefix. So
 * this bridge writes TWO payloads: `application/km` (the envelope, for another
 * mind map) and `text/plain` (a 4-space-indented outline, readable anywhere).
 * Round-tripping through a text editor therefore yields a correct node tree in
 * both directions (the outline parser below re-reads it).
 *
 * Chromium only persists the "standard" clipboard types to the OS clipboard, so
 * `application/km` may be dropped between apps. To keep copy→paste inside the
 * same page lossless (node ids, priorities, notes, not just text), the last copy
 * made here is remembered for a few minutes and used when the incoming
 * `text/plain` is byte-identical to the outline that copy produced.
 */

/** The internal type marker (§8.1). */
var KM_CLIP_MIME = 'application/km'

/** The prefix the envelope carries (§8.1: marker + `\uFEFF` + JSON). */
var KM_CLIP_MARK = '\uFEFF'

/**
 * One outline level. Tabs and this many spaces are what the engine's own
 * protocol strips (`/^(\t|\x20{4})/`, vendor @10410), so the readable text this
 * bridge writes is directly re-readable by `Text2Children`.
 */
var KM_CLIP_INDENT = '    '

/** How long a copy made in this page is kept as the fidelity fallback. */
var KM_CLIP_MEMORY_MS = 5 * 60 * 1000

/** Last copy produced here: `{km, text, at}`. Clipboard is page-global by nature. */
var KM_CLIP_MEMORY = null

/** Monotonic suffix for regenerated node ids (never reused inside a page). */
var KM_CLIP_ID_SERIAL = 0

/** `n` copies of one string (no `String.prototype.repeat` in this bundle). */
function kmClipRepeat(text, count) {
  var out = ''
  for (var i = 0; i < count; i += 1) out += text
  return out
}

/** True only for a non-array object. */
function kmClipIsObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A fresh node id: unique per page, never derived from the source data. */
function kmClipNextId() {
  KM_CLIP_ID_SERIAL += 1
  return 'km' + Date.now().toString(36) + '-' + KM_CLIP_ID_SERIAL.toString(36)
}

/**
 * One exported subtree as readable outline lines.
 * @param {object} item - `{data, children}` (the shape `exportNode` returns).
 * @param {number} level - 0-based indentation level.
 * @param {string[]} out - accumulator.
 */
function kmClipPushLines(item, level, out) {
  if (!kmClipIsObject(item)) return
  var data = kmClipIsObject(item.data) ? item.data : {}
  var text = typeof data.text === 'string' ? data.text : ''
  // A line-based format cannot carry a soft newline; the km envelope keeps it.
  out.push(kmClipRepeat(KM_CLIP_INDENT, level) + text.replace(/\r\n|\r|\n/g, ' '))
  var children = Array.isArray(item.children) ? item.children : []
  for (var i = 0; i < children.length; i += 1) kmClipPushLines(children[i], level + 1, out)
}

/**
 * The readable `text/plain` payload for one clipboard set.
 * @param {object[]} items - exported subtrees.
 * @returns {string} one line per node, 4 spaces per level.
 */
function kmClipOutlineText(items) {
  var lines = []
  if (Array.isArray(items)) {
    for (var i = 0; i < items.length; i += 1) kmClipPushLines(items[i], 0, lines)
  }
  return lines.join('\n')
}

/**
 * The `application/km` payload: marker + JSON array of exported subtrees.
 * @param {object[]} items
 * @returns {string}
 */
function kmClipEnvelope(items) {
  return KM_CLIP_MARK + JSON.stringify(Array.isArray(items) ? items : [])
}

/**
 * Decode an `application/km` payload (or the same envelope seen as text).
 *
 * Lenient in exactly one way: the marker may be missing (a text editor or a
 * clipboard round trip can eat it), in which case the shape must still be an
 * array of `{data:{…}}`. Anything else is `null`, i.e. "not a mind map" — that
 * is what keeps ordinary text out of this path.
 *
 * @param {string} raw
 * @returns {object[]|null} exported subtrees.
 */
function kmClipParseEnvelope(raw) {
  var text = typeof raw === 'string' ? raw : ''
  if (text === '') return null
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1)
  text = text.replace(/^\s+/, '')
  if (text === '' || text.charAt(0) !== '[') return null
  var parsed = null
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return null
  }
  if (!Array.isArray(parsed) || parsed.length === 0) return null
  for (var i = 0; i < parsed.length; i += 1) {
    var item = parsed[i]
    if (!kmClipIsObject(item) || !kmClipIsObject(item.data)) return null
  }
  return parsed
}

/** True when a string carries the mind-map envelope (used to REJECT it in the editor). */
function kmClipLooksLikeEnvelope(raw) {
  return kmClipParseEnvelope(raw) !== null
}

/**
 * Deep copy one exported subtree with regenerated ids.
 *
 * `importNode` copies every data field — including `id` — into the new node, so
 * reusing the source ids would create two nodes with the same id. Ids are
 * therefore rewritten here, on a copy, so the remembered payload stays reusable.
 *
 * @param {object} item - `{data, children}`.
 * @returns {object} a detached subtree with fresh ids.
 */
function kmClipFreshItem(item) {
  var source = kmClipIsObject(item) ? item : {}
  var data = kmClipIsObject(source.data) ? source.data : {}
  var next = { data: {}, children: [] }
  for (var key in data) {
    if (!Object.prototype.hasOwnProperty.call(data, key)) continue
    var value = data[key]
    // `imageSize` and friends are plain objects: copy them, never share them.
    next.data[key] = kmClipIsObject(value) ? JSON.parse(JSON.stringify(value)) : value
  }
  next.data.id = kmClipNextId()
  var children = Array.isArray(source.children) ? source.children : []
  for (var i = 0; i < children.length; i += 1) next.children.push(kmClipFreshItem(children[i]))
  return next
}

/**
 * Deep copy a whole clipboard set with fresh ids.
 * @param {object[]} items
 * @returns {object[]}
 */
function kmClipFreshItems(items) {
  var out = []
  if (!Array.isArray(items)) return out
  for (var i = 0; i < items.length; i += 1) out.push(kmClipFreshItem(items[i]))
  return out
}

/**
 * Top-most subset of a selection: a node is dropped when another selected node
 * is its ancestor (spec §8.1 "多选去重"). Root is kept when it was selected.
 * @param {object[]} nodes - engine nodes.
 * @returns {object[]}
 */
function kmClipTopNodes(nodes) {
  var list = Array.isArray(nodes) ? nodes : []
  var out = []
  for (var i = 0; i < list.length; i += 1) {
    var node = list[i]
    if (!node) continue
    var covered = false
    for (var j = 0; j < list.length && !covered; j += 1) {
      if (i === j || !list[j]) continue
      for (var parent = node.parent; parent; parent = parent.parent) {
        if (parent === list[j]) {
          covered = true
          break
        }
      }
    }
    if (!covered) out.push(node)
  }
  return out
}

/**
 * Normalize an external outline into something the engine's protocol accepts.
 *
 * `Text2Children` throws `Invalid local format` when a line jumps more than one
 * level (vendor @10420: `if(!j[k-1])throw new Error("Invalid local format")`), and
 * a half-applied throw would leave a partial tree behind. So the indentation is
 * normalized FIRST — unit inferred from the first indented line (tab counts as
 * four spaces, a 2-space document stays a 2-space document), every level clamped
 * to at most one deeper than the previous line.
 *
 * @param {string} text - arbitrary text from the system clipboard.
 * @returns {{lines:{level:number,text:string}[], text:string, count:number}}
 *   `text` is re-indented with tabs, which the engine's regex always accepts.
 */
function kmClipOutline(text) {
  var source = typeof text === 'string' ? text : ''
  var raw = source.replace(/\r\n|\r/g, '\n').split('\n')
  var scanned = []
  var unit = 0
  for (var i = 0; i < raw.length; i += 1) {
    var line = raw[i]
    var lead = /^[ \t]*/.exec(line)[0]
    var width = 0
    for (var c = 0; c < lead.length; c += 1) width += lead.charAt(c) === '\t' ? 4 : 1
    var body = line.slice(lead.length).replace(/[ \t]+$/, '')
    scanned.push({ width: width, body: body })
    if (unit === 0 && width > 0) unit = width
  }
  if (unit <= 0) unit = 4
  var lines = []
  var raw_levels = []
  for (var s = 0; s < scanned.length; s += 1) {
    if (scanned[s].body === '') continue
    var level = Math.floor(scanned[s].width / unit)
    if (!isFinite(level) || level < 0) level = 0
    raw_levels.push({ level: level, text: scanned[s].body })
  }
  // A block that was copied with its own indentation starts at level N, not 0.
  // Re-base on the shallowest line: otherwise the first line would need a parent
  // that does not exist and the engine's protocol would reject the whole paste.
  var base = 0
  for (var b = 0; b < raw_levels.length; b += 1) {
    if (b === 0 || raw_levels[b].level < base) base = raw_levels[b].level
  }
  var previous = 0
  for (var r = 0; r < raw_levels.length; r += 1) {
    var next = raw_levels[r].level - base
    if (next < 0) next = 0
    // Clamp a jump of more than one level: the protocol throws on it, and a
    // half-applied throw would leave a partial tree behind.
    if (next > previous + 1) next = previous + 1
    previous = next
    lines.push({ level: next, text: raw_levels[r].text })
  }
  var normalized = []
  for (var n = 0; n < lines.length; n += 1) {
    normalized.push(kmClipRepeat('\t', lines[n].level) + lines[n].text)
  }
  return { lines: lines, text: normalized.join('\n'), count: lines.length }
}

/**
 * Create the clipboard bridge for one mounted editor.
 *
 * Listeners go on `document` (the clipboard events are raised there, and a
 * listener inside the canvas would never see them). `./lifecycle.js` captures
 * document registrations for the active editor, so `detach()`/teardown still
 * takes the listener count back to zero (the M1d/M2a baseline).
 *
 * @param {object} options
 * @param {object} options.minder - the live Minder instance.
 * @param {object} [options.fsm] - the shell state machine (`state()`/`readonly()`).
 * @param {object} [options.actions] - `{status(patch), afterChange()}`.
 * @returns {object} bridge: `attach/detach/handlers/readClipboard/enabled/stats`.
 */
function createKmClipboard(options) {
  var settings = options || {}
  var minder = settings.minder || null
  var fsm = settings.fsm || null
  var actions = settings.actions || {}
  var win = typeof window === 'undefined' ? null : window
  var doc = win && win.document ? win.document : (typeof document === 'undefined' ? null : document)
  var attached = false

  var stats = {
    copy: 0,
    cut: 0,
    pasteKm: 0,
    pasteText: 0,
    pasteImage: 0,
    refused: 0,
    ignored: 0,
  }

  /** One listener, through the surface so the lifecycle shim records it. */
  function on(target, type, handler, capture) {
    if (!target || typeof target.addEventListener !== 'function') return
    try {
      target.addEventListener(type, handler, capture === true)
    } catch (error) {
      // a refusing surface simply gets no listener
    }
  }

  function off(target, type, handler, capture) {
    if (!target || typeof target.removeEventListener !== 'function') return
    try {
      target.removeEventListener(type, handler, capture === true)
    } catch (error) {
      // ignore
    }
  }

  function status(patch) {
    if (typeof actions.status !== 'function') return
    try {
      actions.status(patch)
    } catch (error) {
      // the status bar is best-effort
    }
  }

  function stateOf() {
    try {
      return fsm && typeof fsm.state === 'function' ? String(fsm.state()) : 'normal'
    } catch (error) {
      return 'normal'
    }
  }

  function isReadonly() {
    try {
      return fsm && typeof fsm.readonly === 'function' ? fsm.readonly() === true : false
    } catch (error) {
      return false
    }
  }

  /**
   * The clipboard belongs to the canvas only in `normal`. `textedit` never
   * reaches these handlers through a text field (see `isOwnTextField`), and
   * `drag`/`hotbox` must not reshape the tree (§8.2 last row).
   */
  function canvasOwnsClipboard() {
    return stateOf() === 'normal'
  }

  /** True for the overlay editor and the toolbar fields: their paste is native. */
  function isOwnTextField(event) {
    var target = event ? event.target : null
    if (!target) return false
    if (kmIsEngineReceiverNode(target)) return false
    return kmIsTextEntryNode(target)
  }

  function selectedNodes() {
    if (!minder || typeof minder.getSelectedNodes !== 'function') return []
    try {
      var list = minder.getSelectedNodes()
      return Array.isArray(list) ? list : []
    } catch (error) {
      return []
    }
  }

  function runCommand(name) {
    if (!minder || typeof minder.execCommand !== 'function') return false
    try {
      return minder.execCommand(name) !== false
    } catch (error) {
      return false
    }
  }

  /**
   * Re-layout and announce the change. `refresh()` is the engine's own
   * "document changed" path and it fires `contentchange`, which is what puts the
   * paste on the undo stack and flips the dirty flag.
   */
  function afterChange() {
    try {
      if (minder && typeof minder.refresh === 'function') minder.refresh()
    } catch (error) {
      // a refusing engine keeps the tree as it is; the caller still reports
    }
    if (typeof actions.afterChange === 'function') {
      try {
        actions.afterChange()
      } catch (error) {
        // ignore
      }
    }
  }

  /** Build the two payloads for the current selection, or null. */
  function buildPayload(nodes) {
    if (!minder || typeof minder.exportNode !== 'function') return null
    var items = []
    for (var i = 0; i < nodes.length; i += 1) {
      try {
        items.push(minder.exportNode(nodes[i]))
      } catch (error) {
        // one unexportable node must not lose the rest
      }
    }
    if (items.length === 0) return null
    return { items: items, km: kmClipEnvelope(items), text: kmClipOutlineText(items) }
  }

  /** Write both payloads into one ClipboardEvent. `false` when impossible. */
  function writeClipboard(event, payload) {
    var data = event && event.clipboardData ? event.clipboardData : (win && win.clipboardData ? win.clipboardData : null)
    if (!data || typeof data.setData !== 'function') return false
    var wrote = false
    try {
      // `text/plain` FIRST: it is the one every other application can read, and
      // it is what gate A9's "paste into an external editor" assertion checks.
      data.setData('text/plain', payload.text)
      wrote = true
    } catch (error) {
      wrote = false
    }
    try {
      data.setData(KM_CLIP_MIME, payload.km)
      wrote = true
    } catch (error) {
      // Chromium keeps only the standard types; `text/plain` still carries the
      // readable outline, and KM_CLIP_MEMORY covers same-page fidelity.
    }
    return wrote
  }

  /** `getData` without the SecurityError a locked clipboard can throw. */
  function safeGet(data, type) {
    if (!data || typeof data.getData !== 'function') return ''
    try {
      var value = data.getData(type)
      return typeof value === 'string' ? value : ''
    } catch (error) {
      return ''
    }
  }

  /**
   * Classify one clipboard (§8.2). Order is the spec's: our own format first,
   * then images, then plain text.
   * @returns {{type:'km',items:object[]}|{type:'image',file:object}|{type:'text',text:string}|{type:'empty'}}
   */
  function readClipboard(data) {
    if (!data) return { type: 'empty' }
    var envelope = safeGet(data, KM_CLIP_MIME)
    if (envelope !== '') {
      var parsed = kmClipParseEnvelope(envelope)
      if (parsed) return { type: 'km', items: parsed }
    }
    var items = data.items
    if (items && typeof items.length === 'number') {
      for (var i = 0; i < items.length; i += 1) {
        var entry = items[i]
        if (!entry || entry.kind !== 'file' || typeof entry.type !== 'string') continue
        if (entry.type.indexOf('image/') !== 0) continue
        var file = typeof entry.getAsFile === 'function' ? entry.getAsFile() : null
        if (file) return { type: 'image', file: file }
      }
    }
    var text = safeGet(data, 'text/plain')
    if (text !== '') {
      var fromText = kmClipParseEnvelope(text)
      if (fromText) return { type: 'km', items: fromText }
      if (
        KM_CLIP_MEMORY &&
        KM_CLIP_MEMORY.text === text &&
        Date.now() - KM_CLIP_MEMORY.at <= KM_CLIP_MEMORY_MS
      ) {
        var remembered = kmClipParseEnvelope(KM_CLIP_MEMORY.km)
        if (remembered) return { type: 'km', items: remembered }
      }
      return { type: 'text', text: text }
    }
    return { type: 'empty' }
  }

  /** §8.2 row 1: each item becomes a child of every selected node, with new ids. */
  function applyKm(items) {
    var targets = selectedNodes()
    if (targets.length === 0) {
      status({ kind: 'error', key: 'clip.noTarget' })
      return false
    }
    var created = []
    var failed = false
    for (var i = 0; i < items.length; i += 1) {
      for (var t = 0; t < targets.length; t += 1) {
        try {
          // `createNode(id, parent)` appends a new, empty child; `importNode`
          // then fills it from the exported subtree (public engine API only).
          var node = minder.createNode(null, targets[t])
          minder.importNode(node, kmClipFreshItem(items[i]))
          created.push(node)
        } catch (error) {
          failed = true
        }
      }
    }
    if (created.length === 0) {
      status({ kind: 'error', key: 'clip.pasteFailed' })
      return false
    }
    try {
      // Replace the selection with what was just pasted (the reference's
      // "并选中新节点"): `select(nodes, add)` with add=true would UNION the old
      // selection in, which is not what a paste means.
      if (typeof minder.select === 'function') minder.select(created, false)
    } catch (error) {
      // selection is cosmetic here
    }
    afterChange()
    stats.pasteKm += 1
    if (failed) status({ kind: 'error', key: 'clip.pasteFailed' })
    return true
  }

  /** §8.2 row 3: outline text → `Text2Children` on every selected node. */
  function applyText(text) {
    var targets = selectedNodes()
    if (targets.length === 0) {
      status({ kind: 'error', key: 'clip.noTarget' })
      return false
    }
    if (!minder || typeof minder.Text2Children !== 'function') {
      status({ kind: 'error', key: 'clip.pasteFailed' })
      return false
    }
    // Normalize first: the engine throws on a level jump and would half-apply.
    var outline = kmClipOutline(text)
    if (outline.count === 0) {
      status({ kind: 'error', key: 'clip.invalidText' })
      return false
    }
    var created = []
    var failed = false
    for (var t = 0; t < targets.length; t += 1) {
      var target = targets[t]
      var before = target && target.children ? target.children.slice() : []
      try {
        minder.Text2Children(target, outline.text)
      } catch (error) {
        failed = true
      }
      var after = target && target.children ? target.children : []
      for (var i = 0; i < after.length; i += 1) {
        if (before.indexOf(after[i]) < 0) created.push(after[i])
      }
    }
    if (failed && created.length === 0) {
      status({ kind: 'error', key: 'clip.pasteFailed' })
      return false
    }
    if (created.length > 0) {
      try {
        if (typeof minder.select === 'function') minder.select(created, false)
      } catch (error) {
        // ignore
      }
    }
    afterChange()
    stats.pasteText += 1
    return true
  }

  /** §8.2 row 2: an image becomes a node image, or the paste is refused out loud. */
  function applyImage(file) {
    var supported = false
    try {
      // `ImageCommand.queryState` dereferences the selection without a guard,
      // so it is only probed while a node is selected (we already checked).
      supported = minder && typeof minder.queryCommandState === 'function' && minder.queryCommandState('image') !== -1
    } catch (error) {
      supported = false
    }
    if (!supported || typeof FileReader !== 'function' || !file) {
      status({ kind: 'error', key: 'clip.imageUnsupported' })
      stats.refused += 1
      return false
    }
    var reader = new FileReader()
    reader.onload = function () {
      var url = typeof reader.result === 'string' ? reader.result : ''
      if (url === '') {
        status({ kind: 'error', key: 'clip.imageUnsupported' })
        return
      }
      var ok = false
      try {
        // The engine's own command: it loads the URL, sizes it against the
        // node's max image box and writes `image`/`imageTitle`/`imageSize`.
        ok = minder.execCommand('image', url, null) !== false
      } catch (error) {
        ok = false
      }
      if (!ok) {
        status({ kind: 'error', key: 'clip.imageUnsupported' })
        stats.refused += 1
        return
      }
      stats.pasteImage += 1
      afterChange()
      /*
       * `ImageCommand.execute` applies the node data from the `<img>` onload
       * callback, i.e. AFTER `execCommand` has already fired `contentchange`
       * (vendor @73700). One short re-announcement therefore catches the moment
       * the image really landed, so the dirty flag and the undo stack see it.
       * The timer is created inside a recorded listener, so ./lifecycle.js
       * remembers it and clears it on unmount.
       */
      setTimeout(function () {
        afterChange()
      }, 120)
    }
    reader.onerror = function () {
      status({ kind: 'error', key: 'clip.imageUnsupported' })
      stats.refused += 1
    }
    try {
      reader.readAsDataURL(file)
    } catch (error) {
      status({ kind: 'error', key: 'clip.imageUnsupported' })
      stats.refused += 1
      return false
    }
    return true
  }

  /**
   * `copy` — never `preventDefault`ed away from the canvas, and only claimed
   * when there is a selection (a plain text copy inside the sidebar keeps
   * working because those targets are excluded by `isOwnTextField`).
   */
  function onCopy(event) {
    if (!event) return
    if (isOwnTextField(event)) return
    if (!canvasOwnsClipboard()) {
      event.preventDefault()
      stats.refused += 1
      return
    }
    var nodes = kmClipTopNodes(selectedNodes())
    if (nodes.length === 0) return
    var payload = buildPayload(nodes)
    if (!payload || !writeClipboard(event, payload)) return
    event.preventDefault()
    KM_CLIP_MEMORY = { km: payload.km, text: payload.text, at: Date.now() }
    stats.copy += 1
  }

  /** `cut` — the same payload, then the engine's own `cut` command removes it. */
  function onCut(event) {
    if (!event) return
    if (isOwnTextField(event)) return
    if (!canvasOwnsClipboard()) {
      event.preventDefault()
      stats.refused += 1
      return
    }
    if (isReadonly()) {
      event.preventDefault()
      status({ kind: 'error', key: 'clip.readonly' })
      return
    }
    var nodes = kmClipTopNodes(selectedNodes())
    if (nodes.length === 0) return
    var payload = buildPayload(nodes)
    if (!payload || !writeClipboard(event, payload)) return
    event.preventDefault()
    KM_CLIP_MEMORY = { km: payload.km, text: payload.text, at: Date.now() }
    stats.cut += 1
    // The engine's CutCommand drops the root from its list, so cutting the root
    // copies without deleting — exactly the reference behaviour.
    runCommand('cut')
  }

  /** `paste` — dispatch on the payload (§8.2). */
  function onPaste(event) {
    if (!event) return
    var data = event.clipboardData ? event.clipboardData : (win && win.clipboardData ? win.clipboardData : null)
    if (isOwnTextField(event)) {
      // §8.2: a mind-map payload must never be pasted into the text editor.
      if (stateOf() === 'textedit' && kmClipLooksLikeEnvelope(safeGet(data, 'text/plain'))) {
        event.preventDefault()
        status({ kind: 'error', key: 'clip.editKm' })
        stats.refused += 1
      }
      return
    }
    if (!canvasOwnsClipboard()) {
      event.preventDefault()
      stats.refused += 1
      return
    }
    if (isReadonly()) {
      event.preventDefault()
      status({ kind: 'error', key: 'clip.readonly' })
      stats.refused += 1
      return
    }
    if (selectedNodes().length === 0) {
      event.preventDefault()
      status({ kind: 'error', key: 'clip.noTarget' })
      stats.refused += 1
      return
    }
    var payload = readClipboard(data)
    if (payload.type === 'empty') {
      stats.ignored += 1
      return
    }
    event.preventDefault()
    if (payload.type === 'km') {
      applyKm(payload.items)
      return
    }
    if (payload.type === 'image') {
      applyImage(payload.file)
      return
    }
    var text = payload.text
    if (text === '' || /^\s*$/.test(text)) {
      stats.ignored += 1
      return
    }
    applyText(text)
  }

  var bridge = {
    /** Install the three clipboard listeners on `document`. Idempotent. */
    attach: function () {
      if (attached) return bridge
      attached = true
      // CAPTURE phase: the engine's `.km-receiver` also listens for `copy` and
      // `paste` and calls preventDefault() on them (@17490); running first keeps
      // the outcome ours without depending on listener order inside the target.
      on(doc, 'copy', onCopy, true)
      on(doc, 'cut', onCut, true)
      on(doc, 'paste', onPaste, true)
      return bridge
    },

    /** Remove every listener. Idempotent. */
    detach: function () {
      if (!attached) return bridge
      attached = false
      off(doc, 'copy', onCopy, true)
      off(doc, 'cut', onCut, true)
      off(doc, 'paste', onPaste, true)
      return bridge
    },

    isAttached: function () {
      return attached
    },

    stats: function () {
      return {
        copy: stats.copy,
        cut: stats.cut,
        pasteKm: stats.pasteKm,
        pasteText: stats.pasteText,
        pasteImage: stats.pasteImage,
        refused: stats.refused,
        ignored: stats.ignored,
        remembers: KM_CLIP_MEMORY !== null,
      }
    },

    /* Test seams: the very handlers the listeners run. */
    handlers: {
      copy: onCopy,
      cut: onCut,
      paste: onPaste,
    },

    /** Pure classifier, exposed so the dispatch table can be asserted. */
    readClipboard: readClipboard,
  }

  return bridge
}
