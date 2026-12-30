/*
 * KM mindmap document body — authored source.
 *
 * This file is NOT loaded on its own: the browser bundle of a DSH plugin is a
 * single classic script (window.__ModuleLoader__.load({...})), and the module
 * loader only resolves shared table modules ('react', …) plus build-emitted
 * same-package chunks named client.<name>.js. There is therefore no runtime
 * `require('./km/Body.js')`; `lib/km/build.mjs` concatenates this file into
 * `lib/client.js`. The file is written as a plain-script fragment (no
 * import/export) so that concatenation needs no rewriting, and so that
 * `node --check` accepts it both as a module and as a script.
 *
 * Scope: M1a rendered a `.km` statically; M1b added the save entry and the
 * content identity guard (design §3.3); M1c added the toolbar and the undo
 * stack; M1d added the instance lifecycle (real teardown, no listener residue),
 * the keyboard path into the engine and the inline text editor; M2a added the
 * interaction layer — the five-state FSM, the `state::` key router, the drag
 * gates, the view keys, IME hardening and the shortcut help panel; M2b adds the
 * clipboard bridge (§8) and the ring hotbox (§4.1/§4.2, M15–M18/M21), and keeps
 * the save guard intact; M3a fixes the five acceptance defects (editor plate /
 * glyph hiding / placement chain / hotbox plate / editor growth) and makes the
 * blank-drag marquee legible. M3b applies the 2026-12-26 semantics correction
 * measured by the user (editor Enter = commit-and-exit, selected Enter = create
 * a sibling; Esc cancels on every entry path; typing starts from an empty
 * buffer; the node's data is untouched until commit) and fixes the three
 * placement/loss defects that came with it.
 *
 * engine contract: `installKmEngine()` and `KM_CSS` come from ./engine.js,
 * `createKmHistory`/`KM_HISTORY_LIMIT` from ./history.js,
 * `createKmLifecycle` from ./lifecycle.js, `createKmInlineEditor`/
 * `kmNodeTextRect`/`kmSetNodeTextHidden`/`KM_EDITOR_CSS` from ./inline-edit.js,
 * `kmStrengthenMarquee` from ./canvas.js,
 * `createKmFsm`/`createKmController`/`kmRunTextEditCommit`/`kmSeedClientSize`/
 * `kmSafeSelectedNode` from ./fsm.js, `createKmClipboard` from ./clipboard.js,
 * `KM_HOTBOX_ITEMS`/`kmHotboxItems`/`kmHotboxContext`/`createKmHotbox`/
 * `KM_HOTBOX_CSS` from ./hotbox.js, `kmSelectKindOf`/`kmSelectRun`/
 * `kmSelectSelected`/`kmSelectRoot` from ./select.js, `kmSearchMatches`/
 * `kmSearchStep`/`kmSearchCountText`/`createKmSearchBar`/`KM_SEARCH_CSS` from
 * ./search.js, `createKmHelpPanel`/`KM_HELP_CSS` from ./help.js — one factory
 * body, so they share the same scope.
 *
 * KEYBOARD — why the engine is fed by hand
 * ----------------------------------------
 * Measured on vendor/kityminder-core.js (see NOTES-M1d.md §3):
 *   · NodeModule registers `commandShortcutKeys:{appendsiblingnode:
 *     "normal::Enter", appendchildnode:"normal::Insert|Tab",
 *     appendparentnode:"normal::Shift+Tab|normal::Shift+Insert",
 *     removenode:"normal::Del|Backspace"}` (@78944), and the shortcut layer
 *     (@41401) turns those into `execCommand` calls on `keydown`.
 *   · `keydown` only reaches the engine through the `.km-receiver` <input>
 *     created by `_initKeyReceiver()` (@17341 hook → @17594 body). That hook
 *     listens for `paperrender`, which `_initPaper()` (@31010) fires BEFORE the
 *     hook is registered in this dist ⇒ with the option alone the receiver is
 *     never created (measured: `minder._keyReceiver` stays undefined in both
 *     modes). `enableKeyReceiver` is therefore left at its default TRUE and the
 *     receiver is initialised explicitly right after construction.
 *   · `.km-view .km-receiver{left:-99999px}` (vendor/kityminder.css) parks the
 *     input off-screen; focusing something that far outside the box can make
 *     the scroll container jump, so the input is re-styled to a 1px transparent
 *     box at the canvas origin (invisible, pointer-events:none, aria-hidden) as
 *     soon as it exists.
 *   · The receiver calls `preventDefault()` on every key it sees, so the shell
 *     owns the CAPTURE phase (./fsm.js `createKmController`) for the keys the
 *     core cannot provide — Ctrl/Cmd+S, Ctrl/Cmd+Z, Ctrl+Y/Ctrl+Shift+Z, F2,
 *     Esc, Ctrl+/, Ctrl+arrows, Ctrl+Enter — and lets every other key in
 *     `normal` reach the engine untouched (Enter/Tab/Insert/Delete/arrows/…).
 *   · Outside `normal` the same capture listener refuses every key, so a drag
 *     or an open editor cannot leak a structural command into the engine
 *     (spec §5.3, §6.5 ③).
 *   · A bubble-phase listener runs AFTER the engine and opens the inline editor
 *     on the node a create-key just produced, so "Enter, then type the label"
 *     works in one motion. `Enter` itself is the exception: the shell claims
 *     `normal::Enter` in the CAPTURE phase (it has to, because the editor's own
 *     Enter means commit-and-exit), so it runs `appendsiblingnode` and opens the
 *     editor in `./fsm.js` instead of here.
 */

/**
 * Build the document body component.
 * @param {object} React - the shared React instance from the browser module table.
 * @param {object} dictionary - the plugin's own copy table (`{zh, en}`), passed
 *   in from ./plugin.js so the fallback wording has a single source.
 * @returns {Function} the slot component for `sidebar.right.tab.document`.
 */
function createKmBody(React, dictionary) {
  var h = React.createElement

  /** The self-written toolbar (design §5). Same bundle scope, no import. */
  var Toolbar = createKmToolbar(React, dictionary)

  /** Overlay editor: the core has no inline editing at all (see ./inline-edit.js). */
  var KmInlineEditor = createKmInlineEditor(React, dictionary)

  /** Shortcut panel (design §2/§3.2 "帮助"), toggled by Ctrl+/ or the toolbar. */
  var KmHelpPanel = createKmHelpPanel(React, dictionary)

  /** Ring hotbox (design §4.2): the engine supplies command names, no menu. */
  var KmHotbox = createKmHotbox(React, dictionary)

  /**
   * M7: the bottom-left control strip (chrome-inventory.md §B) — zoom rail,
   * pan-mode toggle, "centre the root", and the mini-map.
   */
  var KmNavigator = createKmNavigator(React, dictionary)

  /**
   * M8: the canvas search bar (Ctrl+F / 视图→搜索). Like the ring and the strip
   * it is a sibling of the canvas host inside the positioned canvas box.
   */
  var KmSearchBar = createKmSearchBar(React, dictionary)

  /**
   * M8 — shell commands that the engine does NOT have. `handleCommand` answers
   * these itself (the reference product does the same in its own shell); the
   * names are the ones the toolbar emits and the reference uses.
   */
  var KM_SHELL_COMMANDS = [
    'selectall', 'selectinvert', 'selectsiblings', 'selectlevel', 'selectpath', 'selecttree',
    'search',
  ]

  /**
   * M10 — the five node-style commands.
   *
   * These are NOT shell commands: the engine registers all five itself
   * (`fontmodule` vendor @68149: forecolor / background / fontfamily / fontsize;
   * `Resource` vendor @90124: resource) and each one writes a single node `data`
   * key plus `render()` (+ `layout()` where the geometry moves). What the shell
   * adds is only what the engine cannot know: a status line that says whether
   * the value was SET or CLEARED, and the "nothing is selected" refusal — the
   * engine's own `queryState` returns -1 there, so without this the press would
   * be a silent no-op.
   */
  var KM_STYLE_COMMANDS = ['fontsize', 'fontfamily', 'forecolor', 'background', 'resource']

  /** Per-container Minder records. Keyed by the container node so a StrictMode
   * remount reuses the instance instead of building a second one (design §6.3). */
  var INSTANCES = typeof WeakMap === 'function' ? new WeakMap() : null

  /**
   * Unsaved drafts kept across a host-initiated unmount.
   *
   * DSH 0.4's `bytes-complete` reload drops the whole `content` object while
   * it re-reads a changed file, which unmounts this component. Without this
   * stash the fresh mount only sees the new bytes and the local edits vanish
   * before the conflict bar can ever appear. A draft is remembered only while
   * it differs from its accepted baseline; it is taken back on the next mount
   * of the same address, cleared on save/discard, and bounded to 20 entries.
   * Value: `{ draftText, baseText }` — the serialized local document and the
   * text it was edited from. Comparing `baseText` with the new file text is
   * how a real external change is told apart from a plain tab switch.
   */
  var KM_DRAFTS = typeof Map === 'function' ? new Map() : null

  function rememberDraft(address, draftText, baseText) {
    if (!KM_DRAFTS || !address || typeof draftText !== 'string' || typeof baseText !== 'string') return
    KM_DRAFTS.delete(address)
    KM_DRAFTS.set(address, { draftText: draftText, baseText: baseText })
    while (KM_DRAFTS.size > 20) KM_DRAFTS.delete(KM_DRAFTS.keys().next().value)
  }

  function takeDraft(address) {
    if (!KM_DRAFTS || !address) return null
    var draft = KM_DRAFTS.get(address) || null
    if (draft) KM_DRAFTS.delete(address)
    return draft
  }

  function forgetDraft(address) {
    if (KM_DRAFTS && address) KM_DRAFTS.delete(address)
  }

  /** The one route the Host half registers (index.js). */
  var SAVE_ROUTE = '/km-mindmap/save'

  /**
   * Copy used when the framework `t` seat is absent (defensive only): the
   * plugin always registers this namespace, so the normal path is `t(key)`.
   * The table itself lives in ./plugin.js — one source for all wording; the
   * fallback below is the Chinese half because a missing `t` seat also hides
   * which language the UI is in.
   */
  var FALLBACK = dictionary && dictionary.zh ? dictionary : { zh: {}, en: {} }

  /*
   * Canvas host style: the engine positions nodes relative to this box and
   * React never renders inside it (the engine owns those children).
   * `minHeight:'0'` on the wrapper is load-bearing — without it a flex item
   * refuses to shrink below its content height, the SVG keeps growing, and the
   * scrollport/pointer coordinates drift (design §5 container).
   */
  var CANVAS_STYLE = {
    position: 'relative',
    flex: '1 1 auto',
    minHeight: '0',
    width: '100%',
    overflow: 'hidden',
  }

  var HOST_STYLE = {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
    outline: 'none',
  }

  /**
   * Column shell: toolbar (top) / canvas (flex:1) / status bar (bottom).
   *
   * M8: `containerType:'inline-size'` makes THIS box the query container for the
   * narrow-sidebar rules in ./Toolbar.js, ./navigator.js and ./hotbox.js
   * (`@container (max-width:420px)`). It has to be the root and not the canvas
   * box, for two reasons: the toolbar is a SIBLING of the canvas, so a container
   * query in its stylesheet would have no container to resolve against; and the
   * canvas box's style is shared with the inline editor's positioning, which
   * must not acquire containment. Inline-size containment means "this box's
   * inline size does not depend on its contents" — true here, the sidebar gives
   * the width — and it is what makes the rules follow the SIDEBAR (360px) rather
   * than the window (1200px), which is the DSH layout the old `@media` missed.
   */
  var ROOT_STYLE = {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: '240px',
    minWidth: '0',
    overflow: 'hidden',
    containerType: 'inline-size',
  }

  var STATUS_BAR_STYLE = {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flex: '0 0 auto',
    padding: '6px 8px',
    borderTop: '1px solid var(--dsw-alias-border-l1)',
    fontSize: '12px', lineHeight: '1.4', fontFamily: 'inherit',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
  }

  var STATUS_TEXT_STYLE = {
    flex: '1 1 auto',
    minWidth: '0',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    color: 'var(--dsw-alias-label-secondary)',
  }

  var BUTTON_STYLE = {
    flex: '0 0 auto',
    padding: '2px 10px',
    fontSize: '12px', lineHeight: '1.6', fontFamily: 'inherit',
    color: 'var(--dsw-alias-label-primary)',
    background: 'var(--dsw-alias-bg-overlay)',
    border: '1px solid var(--dsw-alias-border-l2)',
    borderRadius: '4px',
    cursor: 'pointer',
  }

  var CONFLICT_BAR_STYLE = {
    flex: '0 0 auto',
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 8px',
    fontSize: '12px', lineHeight: '1.4', fontFamily: 'inherit',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    background:
      'color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, var(--dsw-alias-bg-overlay))',
    borderBottom: '1px solid var(--dsw-alias-border-l1)',
  }

  var FALLBACK_BOX_STYLE = {
    padding: '12px 14px',
    fontSize: '13px', lineHeight: '1.5', fontFamily: 'inherit',
    color: 'var(--dsw-alias-label-secondary)',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  }

  /** One-line readable message plus the raw error text, never a blank pane. */
  function failureNode(message, detail) {
    return h('div', { 'data-km-mindmap': 'failure', style: FALLBACK_BOX_STYLE },
      h('div', null, message),
      detail ? h('div', { style: { marginTop: '4px', opacity: 0.75 } }, detail) : null)
  }

  /** Render a thrown value as one readable line. */
  function describe(error) {
    if (error === null || error === undefined) return 'unknown error'
    if (typeof error === 'string') return error
    var name = error.name ? String(error.name) + ': ' : ''
    return name + (error.message ? String(error.message) : String(error))
  }

  /** Bad `.km` files may start with a byte-order mark; JSON.parse rejects it. */
  function stripBom(text) {
    return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text
  }

  /**
   * Normalize the owner-supplied content into text plus the raw bytes it came from.
   * `bytes-complete` hands us all bytes; `text` is accepted too so the body
   * keeps working if the registration moves to `text-pages` later.
   */
  function contentToText(content) {
    if (!content || typeof content !== 'object') return { ok: false, reason: 'empty' }
    if (content.kind === 'bytes') {
      var data = content.data
      if (!data || typeof data.length !== 'number') return { ok: false, reason: 'empty' }
      try {
        return { ok: true, text: stripBom(new TextDecoder('utf-8').decode(data)), bytes: data }
      } catch (error) {
        return { ok: false, reason: 'decode', detail: describe(error) }
      }
    }
    if (content.kind === 'text') {
      var text = stripBom(String(content.text === undefined ? '' : content.text))
      return { ok: true, text: text, bytes: utf8(text) }
    }
    if (content.kind === 'renderer') return { ok: false, reason: 'renderer' }
    return { ok: false, reason: 'empty' }
  }

  /** Parse decoded text into a KM document; `root` is the only hard requirement. */
  function textToDocument(text) {
    if (!text || text.trim() === '') return { ok: false, reason: 'empty' }
    try {
      var doc = JSON.parse(text)
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, reason: 'shape', detail: 'top level is not an object' }
      if (!doc.root || typeof doc.root !== 'object') return { ok: false, reason: 'shape', detail: 'missing "root"' }
      return { ok: true, doc: doc }
    } catch (error) {
      return { ok: false, reason: 'json', detail: describe(error) }
    }
  }

  /** Resolve the copy line for a key; the `t` seat is used when present. */
  function failureText(t, key) {
    if (typeof t === 'function') {
      var translated = t(key)
      if (typeof translated === 'string' && translated !== key) return translated
    }
    var table = FALLBACK.zh
    return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : key
  }

  /**
   * A dictionary line with its `{n}` slot filled in.
   *
   * The slot exists because "已选中 3 个主题" cannot be a single dictionary
   * string, and building it by concatenating a prefix and a suffix would break
   * the moment a language ordered it differently. Same idea as
   * `kmSearchCountText` (`{n}` / `{m}`).
   */
  function countText(t, key, count) {
    var template = failureText(t, key)
    var value = typeof count === 'number' && isFinite(count) ? Math.max(0, Math.floor(count)) : 0
    return String(template).replace(/\{n\}/g, String(value))
  }

  /**
   * The same idea for a one-word slot: `已设置：{label}`.
   *
   * A separate helper from `countText` because `{label}` is not a number and a
   * language may need it in a different place; sharing one replacer would tie
   * the two shapes together for no reason.
   */
  function styleText(t, key, label) {
    return String(failureText(t, key)).replace(/\{label\}/g, String(label))
  }

  /** UTF-8 bytes of one string. */
  function utf8(text) {
    try {
      return new TextEncoder().encode(text)
    } catch (error) {
      return null
    }
  }

  /** Lowercase hex of a byte array. */
  function hexOf(bytes) {
    var out = ''
    for (var i = 0; i < bytes.length; i += 1) {
      var part = bytes[i].toString(16)
      out += part.length === 1 ? '0' + part : part
    }
    return out
  }

  /**
   * sha256 of the bytes the editor opened, used as the fallback concurrency
   * token when the `file` resource has not reported a version yet.
   * @returns {Promise<string|null>} hex digest, or null when WebCrypto is unavailable.
   */
  function sha256Hex(bytes) {
    try {
      if (!bytes || typeof bytes.length !== 'number') return null
      if (typeof crypto === 'undefined' || !crypto.subtle || typeof crypto.subtle.digest !== 'function') return null
      return crypto.subtle.digest('SHA-256', bytes).then(function (buffer) {
        return hexOf(new Uint8Array(buffer))
      }, function () {
        return null
      })
    } catch (error) {
      return null
    }
  }

  /** Deep clone a JSON document (the engine mutates what `importJson` receives). */
  function cloneJson(value) {
    return JSON.parse(JSON.stringify(value))
  }

  /** True only for a non-array object (the shapes a `.km` document may have). */
  function isPlainObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
  }

  /**
   * Design §4.2: replace only `root`/`template`/`theme`; keep every other
   * top-level key — including `version` — exactly as it was opened.
   */
  function mergeTopLevel(original, exported) {
    var next = {}
    if (isPlainObject(original)) {
      for (var key in original) {
        if (Object.prototype.hasOwnProperty.call(original, key)) next[key] = original[key]
      }
    }
    var source = isPlainObject(exported) ? exported : {}
    if (source.root !== undefined) next.root = source.root
    if (source.template !== undefined) next.template = source.template
    if (source.theme !== undefined) next.theme = source.theme
    return next
  }

  /** The one documented text encoding: UTF-8, LF, 2 spaces, one trailing newline. */
  function serialize(document) {
    return JSON.stringify(document, null, 2) + '\n'
  }

  /** Stable JSON text with recursively sorted keys, for semantic (not byte) equality. */
  function canonicalJson(value) {
    if (Array.isArray(value)) {
      var items = []
      for (var i = 0; i < value.length; i += 1) items.push(canonicalJson(value[i]))
      return '[' + items.join(',') + ']'
    }
    if (isPlainObject(value)) {
      var keys = Object.keys(value).filter(function (key) { return value[key] !== undefined }).sort()
      var pairs = []
      for (var j = 0; j < keys.length; j += 1) pairs.push(JSON.stringify(keys[j]) + ':' + canonicalJson(value[keys[j]]))
      return '{' + pairs.join(',') + '}'
    }
    var text = JSON.stringify(value)
    return text === undefined ? 'null' : text
  }

  /**
   * The document the editor currently holds: the opened original with the
   * engine's `root`/`template`/`theme` on top.
   */
  function currentDocument(record) {
    var exported = null
    try {
      exported = record.minder.exportJson()
    } catch (error) {
      return null
    }
    return mergeTopLevel(record.original, exported)
  }

  /**
   * Whether the draft differs from what was last accepted (design §3.3
   * `draftDirty`). Comparing canonical JSON keeps formatting and key order out
   * of the answer, so an untouched file is never reported as dirty.
   */
  function isDirty(record) {
    if (record.acceptedCanonical === null) return false
    var next = currentDocument(record)
    if (next === null) return true
    try {
      return canonicalJson(next) !== record.acceptedCanonical
    } catch (error) {
      // An export we cannot even serialize must not be treated as clean.
      return true
    }
  }

  /** Map a save failure onto readable copy; the code is the contract, this is the message. */
  function saveFailureText(t, data, response) {
    var code = data && typeof data.code === 'string' ? data.code : ''
    var byCode = {
      KM_NOT_OWNER: 'save.notOwner',
      KM_BAD_BODY: 'save.badBody',
      KM_NO_SESSION: 'save.noSession',
      KM_POLICY_UNAVAILABLE: 'save.policy',
      KM_DEPENDENCY_MISSING: 'save.dependency',
      KM_PATH_DENIED: 'save.pathDenied',
      KM_STALE: 'save.stale',
      KM_BACKUP_FAILED: 'save.backupFailed',
      FS_SANDBOX_DENIED: 'save.sandbox',
      KM_WRITE_FAILED: 'save.writeFailed',
    }
    if (code !== '' && Object.prototype.hasOwnProperty.call(byCode, code)) return failureText(t, byCode[code])
    if (data && typeof data.message === 'string' && data.message !== '') return failureText(t, 'save.failed') + data.message
    return failureText(t, 'save.failed') + 'HTTP ' + (response && response.status ? response.status : '?')
  }

  /** Priority/progress travel as numbers 1-9; anything else means "not set" (0). */
  function numberValue(value) {
    var number = typeof value === 'number' ? value : parseInt(value, 10)
    if (!isFinite(number) || number < 0 || number > 9) return 0
    return number
  }

  /**
   * One plain finite number, or 0.
   *
   * WHY NOT `numberValue`: the clamp above is the priority/progress contract
   * (0…9). Zoom percentages (10…200), client pixels and matrix coefficients are
   * all outside that range, so reusing it would silently turn 100% into 0 —
   * precisely the kind of silent default this batch is not allowed to add. The
   * navigator's geometry therefore reads numbers through this.
   */
  function finiteNumber(value) {
    var number = typeof value === 'number' ? value : parseFloat(value)
    return isFinite(number) ? number : 0
  }

  /**
   * Everything the toolbar needs to render, read through documented engine
   * queries only (`queryCommandValue` / `queryCommandState` / `getTheme` /
   * `getTemplate`). Nothing here reaches into node internals except the two
   * public predicates `isRoot()` and `parent.children.length`.
   *
   * Guard note: `hyperlink`/`image`/`note` answer `queryValue` by dereferencing
   * `getSelectedNode()` without a null check, so every query below runs only
   * while a node is actually selected — otherwise the engine would throw.
   */
  function collectUi(record) {
    var ui = {
      ready: false,
      hasSelection: false,
      isRoot: false,
      hasChildren: false,
      canArrange: false,
      canToggleExpand: false,
      // M4 §3: the attribute rows disable themselves in a read-only map. The
      // engine owns that status (`status.js`), so it is read, never set here.
      readonly: false,
      priority: 0,
      progress: 0,
      expanded: false,
      // M5a: the two text-style toggles the 外观 pane paints as pressed.
      bold: false,
      italic: false,
      // M5a: `hand` is a view-level toggle (the site keeps it in the navigator).
      hand: false,
      nodeText: '',
      note: '',
      link: '',
      linkTitle: '',
      image: '',
      imageTitle: '',
      theme: '',
      template: '',
      layout: '',
      // M10: the five node-style properties, all read back through the engine's
      // own `queryCommandValue` (never mirrored in React).
      fontSize: 0,
      fontFamily: '',
      color: '',
      background: '',
      resource: [],
      // …and the palette each colour picker offers: the ACTIVE theme's colours.
      swatches: { forecolor: [], background: [] },
      canZoomIn: false,
      canZoomOut: false,
      /*
       * M7: the navigator's rail position. The engine keeps the authoritative
       * value (`getZoomValue()`), so it is read here like every other piece of
       * state — never mirrored in React and never guessed from our own clicks.
       */
      zoom: 100,
      lists: { themes: [], templates: [], layouts: [] },
    }
    if (!record || !record.minder) return ui
    var minder = record.minder
    ui.ready = true
    if (record.lists) ui.lists = record.lists
    ui.readonly = kmEngineStatus(minder) === 'readonly'

    function valueOf(name) {
      try {
        return minder.queryCommandValue(name)
      } catch (error) {
        return undefined
      }
    }

    function stateOf(name) {
      try {
        return minder.queryCommandState(name)
      } catch (error) {
        return -1
      }
    }

    var node = null
    try {
      node = typeof minder.getSelectedNode === 'function' ? minder.getSelectedNode() : null
    } catch (error) {
      node = null
    }
    ui.hasSelection = !!node
    ui.isRoot = !!(node && typeof node.isRoot === 'function' && node.isRoot())
    ui.hasChildren = !!(node && node.children && node.children.length > 0)
    ui.canArrange = !!(node && node.parent && node.parent.children && node.parent.children.length > 1)
    ui.canToggleExpand = ui.hasSelection && !ui.isRoot && ui.hasChildren
    /*
     * M5a: 允许拖拽 is a view-level toggle, answerable with or without a
     * selection (`queryCommandState('hand') === 1` while the hand mode is on —
     * the navigator directive reads it exactly this way).
     */
    ui.hand = stateOf('hand') === 1

    if (node) {
      ui.priority = numberValue(valueOf('priority'))
      ui.progress = numberValue(valueOf('progress'))
      // `text` answers {text} or null; the inline editor and the toolbar panel
      // are the two ways to change it (the core has no editor of its own).
      var nodeText = valueOf('text')
      ui.nodeText = typeof nodeText === 'string' ? nodeText : ''
      // `collapse` is answerable only while the node is expanded, `expand` only
      // while it is collapsed — the pair therefore also carries the current state.
      ui.expanded = stateOf('collapse') === 0 && stateOf('expand') !== 0
      /*
       * M5a: `bold` / `italic` answer 1 when the selection already carries the
       * attribute and -1 when nothing is selected (vendor @55699 / @56101), so
       * the pane can show a pressed state instead of an always-off button.
       */
      ui.bold = stateOf('bold') === 1
      ui.italic = stateOf('italic') === 1

      var note = valueOf('note')
      ui.note = typeof note === 'string' ? note : ''
      var link = valueOf('hyperlink')
      if (link && typeof link === 'object') {
        ui.link = typeof link.url === 'string' ? link.url : ''
        ui.linkTitle = typeof link.title === 'string' ? link.title : ''
      }
      var image = valueOf('image')
      if (image && typeof image === 'object') {
        ui.image = typeof image.url === 'string' ? image.url : ''
        ui.imageTitle = typeof image.title === 'string' ? image.title : ''
      }
      var layout = valueOf('layout')
      ui.layout = typeof layout === 'string' ? layout : ''
      /*
       * M10. Every read below happens only WITH a selection, because two of the
       * five answer "mixed" when the selection is empty (forecolor/background
       * count the selected nodes and answer `mixed` for anything but exactly
       * one) — reading them unconditionally would paint 多个值 on a fresh map.
       */
      var fontSize = valueOf('fontsize')
      ui.fontSize = typeof fontSize === 'number' ? fontSize : (parseInt(fontSize, 10) || 0)
      var fontFamily = valueOf('fontfamily')
      ui.fontFamily = typeof fontFamily === 'string' ? fontFamily : ''
      var foreColor = valueOf('forecolor')
      ui.color = typeof foreColor === 'string' ? foreColor : ''
      var backColor = valueOf('background')
      ui.background = typeof backColor === 'string' ? backColor : ''
      /*
       * `resource` answers the union across the selection (vendor @90234), as an
       * array; the shape is normalised here so a hand-written `.km` that stores a
       * bare string or a repeated name cannot reach the panel raw.
       */
      ui.resource = kmResourceList(valueOf('resource'))
    }

    /*
     * The colour palettes. They are read from the ACTIVE theme's dictionary —
     * the same table `getStyle` reads — so every swatch is a colour the running
     * theme actually uses. No literal colour exists in this bundle (the build
     * gate forbids one in ./style.js), which is also why a theme we do not know
     * cannot produce a made-up palette: it produces none, and the picker says so.
     */
    try {
      var themeStyles = kmThemeStyleMap(minder)
      ui.swatches = {
        forecolor: kmThemeSwatches(themeStyles, 'forecolor'),
        background: kmThemeSwatches(themeStyles, 'background'),
      }
    } catch (error) {
      // An engine without a theme table simply has no palette.
    }

    try {
      ui.theme = String(minder.getTheme() || '')
    } catch (error) {
      ui.theme = ''
    }
    try {
      ui.template = String(minder.getTemplate() || '')
    } catch (error) {
      ui.template = ''
    }
    ui.canZoomIn = stateOf('zoomin') === 0
    ui.canZoomOut = stateOf('zoomout') === 0
    try {
      var zoomValue = typeof minder.getZoomValue === 'function' ? Number(minder.getZoomValue()) : NaN
      ui.zoom = isFinite(zoomValue) && zoomValue > 0 ? zoomValue : 100
    } catch (error) {
      ui.zoom = 100
    }
    return ui
  }

  /** The engine's three static list APIs return `{name: definition}` maps, never arrays. */
  function listKeys(engine, name) {
    try {
      var Minder = engine && engine.Minder
      if (!Minder || typeof Minder[name] !== 'function') return []
      var table = Minder[name]()
      if (!table || typeof table !== 'object') return []
      return Object.keys(table)
    } catch (error) {
      return []
    }
  }

  /**
   * Create (or re-style) the engine's hidden keyboard receiver.
   *
   * `_initKeyReceiver()` appends `<input class="km-receiver">` to the render
   * target and binds keydown/keyup/keypress/copy/paste/blur/focus/input on it;
   * the engine's `_firePharse()` then feeds its shortcut table, which is where
   * Enter/Tab/Delete/arrows become real commands (@78944 + @41401 in the dist).
   *
   * The vendor CSS parks the input at `left:-99999px`. Focusing an element that
   * far outside the box can scroll its container, so it is re-styled into an
   * invisible 1px box at the canvas origin: still focusable (the engine needs
   * DOM focus for its listener), never visible, never clickable, and out of the
   * tab order.
   *
   * @param {object} minder - the freshly constructed instance.
   * @returns {object|null} the receiver input, or null when unavailable.
   */
  function ensureKeyReceiver(minder) {
    if (!minder) return null
    try {
      var existing = minder._keyReceiver
      if (!existing && typeof minder._initKeyReceiver === 'function') {
        // Private by name, but there is no public equivalent in this dist: the
        // public option can no longer reach it after construction.
        minder._initKeyReceiver()
      }
      var input = minder._keyReceiver || null
      if (!input) return null
      if (input.style) {
        input.style.position = 'absolute'
        input.style.left = '0'
        input.style.top = '0'
        input.style.width = '1px'
        input.style.height = '1px'
        input.style.opacity = '0'
        input.style.border = '0'
        input.style.padding = '0'
        input.style.margin = '0'
        input.style.background = 'transparent'
        input.style.color = 'transparent'
        input.style.pointerEvents = 'none'
        input.style.caretColor = 'transparent'
      }
      if (input.setAttribute) {
        input.setAttribute('tabindex', '-1')
        input.setAttribute('aria-hidden', 'true')
        input.setAttribute('autocomplete', 'off')
        input.setAttribute('data-km-receiver', 'true')
      }
      return input
    } catch (error) {
      return null
    }
  }

  /** The document body. */
  function KmBody(props) {
    var owner = props || {}
    var t = owner.t
    var normalized = contentToText(owner.content)
    var text = normalized.ok ? normalized.text : null
    var documentState = React.useMemo(function () {
      return text === null ? normalized : textToDocument(text)
    }, [text])
    var hostRef = React.useRef(null)
    var canvasRef = React.useRef(null)
    /** The hidden `<input type=file>` the import entry clicks (M4 §5). */
    var importInputRef = React.useRef(null)
    var failureState = React.useState(null)
    var failure = failureState[0]
    var setFailure = failureState[1]
    var statusState = React.useState({ kind: 'idle', key: 'save.idle' })
    var status = statusState[0]
    var setStatus = statusState[1]
    var dirtyState = React.useState(false)
    var dirty = dirtyState[0]
    var setDirty = dirtyState[1]
    var savingState = React.useState(false)
    var saving = savingState[0]
    var setSaving = savingState[1]
    var conflictState = React.useState(null)
    var conflict = conflictState[0]
    var setConflict = conflictState[1]
    var uiState = React.useState(function () { return collectUi(null) })
    var ui = uiState[0]
    var setUi = uiState[1]
    var historyState = React.useState({ key: '', canUndo: false, canRedo: false, depth: 0, position: -1, limit: KM_HISTORY_LIMIT })
    var historyInfo = historyState[0]
    var setHistoryInfo = historyState[1]
    var editingState = React.useState(null)
    var editing = editingState[0]
    var setEditing = editingState[1]
    /**
     * R4: true while the overlay is DOCKED at the top of the canvas because the
     * closed loop could not converge. Only ever shown next to a live editor —
     * a stale notice after the edit closed would be a lie.
     */
    var dockState = React.useState(false)
    var editDocked = dockState[0]
    var setEditDocked = dockState[1]
    /** The shortcut panel (§3.2 "帮助") — non-modal, toggled by Ctrl+/ or the toolbar. */
    var helpState = React.useState(false)
    var helpOpen = helpState[0]
    var setHelpOpen = helpState[1]
    /**
     * The ring hotbox (§4.2). `null` when closed, otherwise
     * `{key, anchor, index, items, width, height}`. `key` remounts the ring on
     * every opening, so its hover state never survives between openings.
     */
    var hotboxState = React.useState(null)
    var hotbox = hotboxState[0]
    var setHotbox = hotboxState[1]
    /** Synchronous "is the ring on screen" flag for the native (non-React) paths. */
    var hotboxOpenRef = React.useRef(false)
    var hotboxSeqRef = React.useRef(0)
    /** Mirrors `helpOpen` for the native (non-React) key handler. */
    var helpOpenRef = React.useRef(false)
    /**
     * M8 — the search bar. `null` when closed, otherwise `{query,index,count}`.
     *
     * The React state is only what gets PAINTED; every decision (is it open,
     * which match is current) reads `searchRef`, which the handlers update
     * synchronously. Otherwise a fast Enter-Enter would step from a stale index,
     * because React batches and the handler would still close over the last
     * rendered value.
     */
    var searchState = React.useState(null)
    var searchbar = searchState[0]
    var setSearchbar = searchState[1]
    var searchRef = React.useRef({ open: false, query: '', index: -1, count: 0 })
    /** The live match list (node references), index-aligned with `searchRef.index`. */
    var searchMatchesRef = React.useRef([])
    /** The selection that was in force when the bar opened — Esc puts it back. */
    var searchRestoreRef = React.useRef(null)
    /** Last dirty answer we published, so "已保存" is not wiped by a no-op change. */
    var dirtyRef = React.useRef(false)
    /** Mirrors `editing !== null` for the native (non-React) key handler. */
    var editingRef = React.useRef(false)

    /** Save target identity: the address the tab opened, and the session it belongs to. */
    var address = typeof owner.resourceAddress === 'string' ? owner.resourceAddress : ''
    var sessionId = typeof owner.sessionId === 'string' ? owner.sessionId : ''
    /**
     * Design §5 "重新载入": only the `renderer` content kind carries a reload
     * entry point. `bytes-complete` (what this plugin registers) has none, so
     * the button is not rendered at all rather than rendered dead.
     * Evidence: documentpreview `contract.d.ts` — `reload` exists only on the
     * `{kind:'renderer'}` arm of `DocumentContent`.
     */
    var reloadFn = owner.content && typeof owner.content.reload === 'function'
      ? owner.content.reload
      : (typeof owner.reload === 'function' ? owner.reload : null)

    /**
     * The file's live metadata. Its `version` is `WorkspaceFileStat.version`,
     * whose source on the Host is `ctx.fs.stat().version` — the very value the
     * Host's write guard compares, so the token is the same string on both
     * sides. `address` is constant for one mounted body, so the hook order is
     * stable across renders.
     */
    var resource = null
    if (typeof owner.useResource === 'function' && address !== '') {
      resource = owner.useResource(address)
    }
    var baseVersion = resource && resource.status === 'live' && resource.value && typeof resource.value.version === 'string'
      ? resource.value.version
      : null

    /** Per-container record lookup: the WeakMap entry or the DOM marker left by a remount. */
    function recordOf(host) {
      if (!host) return null
      return host.__kmMinder || (INSTANCES ? INSTANCES.get(host) : null)
    }

    /**
     * Create the Minder for this container once; a remount of the same DOM node
     * (React StrictMode runs mount → cleanup → mount) reuses it instead of
     * building a second engine instance (design §6.3 + task M1d-3).
     */
    function ensureRecord(host) {
      var record = recordOf(host)
      if (record && record.destroyed !== true) {
        // A remount cancels the deferred teardown scheduled by the cleanup.
        if (record.pendingTeardown !== null) {
          try {
            clearTimeout(record.pendingTeardown)
          } catch (error) {
            // ignore
          }
          record.pendingTeardown = null
        }
        return record
      }
      var engine = installKmEngine()
      var Minder = engine && engine.Minder
      if (typeof Minder !== 'function') throw new Error('window.kityminder.Minder is unavailable')
      /*
       * The shim must be live BEFORE construction: it records the listener set
       * the engine installs (window resize, three window mouseups, the paper's
       * DOM events, the image viewer's document keydown) and any timer the
       * constructor schedules, so teardown can undo exactly those.
       */
      var lifecycle = createKmLifecycle({ host: host }).install()
      var minder
      try {
        minder = lifecycle.construct(function () {
          // Default `enableKeyReceiver` is true; it is passed explicitly so the
          // intent survives a future default change.
          var instance = new Minder({ renderTo: host, enableKeyReceiver: true, enableAnimation: false })
          // The core's own `paperrender` hook never runs for this dist (see the
          // file header), so create the keyboard receiver here — still inside
          // `construct`, so its seven listeners are captured by the shim.
          ensureKeyReceiver(instance)
          // The engine's `move` command dereferences `_lastClientSize` with no
          // guard, and the hook that assigns it never runs in this dist either
          // (./fsm.js `kmSeedClientSize`). Seed it while we are still inside
          // `construct`, so even the engine's own `resize` handler is safe.
          kmSeedClientSize(instance, host)
          /*
           * M7: the navigator's rail is the SITE's nine-stop ladder
           * (`[10,20,30,50,80,100,120,150,200]`, chrome-inventory.md §B), but
           * the engine ships a five-stop default (`[10,20,50,100,200]`). The
           * option is what `zoomin`/`zoomout` step through AND what
           * `queryCommandState` consults, so pointing it at the same table the
           * rail draws is what keeps the buttons, the shortcut keys and the
           * slider describing one ladder. A copy, never the module array.
           */
          try {
            if (typeof instance.setOption === 'function') {
              instance.setOption('zoom', KM_NAV_ZOOM_STOPS.slice())
            }
          } catch (error) {
            // an engine that refuses the option keeps its own stops; the rail
            // then snaps to them, because every zoom it asks for is explicit
          }
          return instance
        })
      } catch (error) {
        // A failed construction must not leave the patch installed.
        lifecycle.teardown()
        throw error
      }
      lifecycle.adopt(minder)
      record = {
        host: host,
        minder: minder,
        lifecycle: lifecycle,
        hint: null,
        text: null,
        original: null,
        acceptedText: null,
        acceptedCanonical: null,
        bytes: null,
        listening: false,
        watching: false,
        bump: null,
        history: null,
        // Interaction layer (M2a): the five-state machine lives with the engine
        // instance; the controller is (re)created by the wiring effect.
        fsm: null,
        interaction: null,
        clipboard: null,
        pendingTeardown: null,
        destroyed: false,
        editNode: null,
        editSeq: 0,
        // Inline-edit session (B1/B2/B3): created lazily per mount, disposed with
        // the tab so no pending open, frame callback or engine listener survives.
        editSession: null,
        editOriginalText: null,
        editDraft: '',
        editLayout: null,
        lists: {
          themes: listKeys(engine, 'getThemeList'),
          templates: listKeys(engine, 'getTemplateList'),
          layouts: listKeys(engine, 'getLayoutList'),
        },
      }
      host.__kmMinder = record
      if (INSTANCES) INSTANCES.set(host, record)
      host.setAttribute('data-km-mounted', 'true')
      record.fsm = createKmFsm()
      return record
    }

    /**
     * Real teardown. `minder.destroy()` is deliberately NOT called: in this
     * dist it re-binds every event and then throws on `clearSelect` (see the
     * header of ./lifecycle.js), so the shim removes what the engine bound.
     */
    function destroyRecord(record) {
      if (!record || record.destroyed === true) return
      /*
       * Keep the draft BEFORE tearing the engine down: a DSH 0.4 refresh
       * unmounts the body first and re-reads the file afterwards.
       */
      try {
        if (record.address && record.acceptedText !== null && isDirty(record)) {
          var exportedDraft = record.minder.exportJson()
          var draftDocument = mergeTopLevel(record.original, exportedDraft)
          rememberDraft(record.address, serialize(draftDocument), record.acceptedText)
        }
      } catch (error) {
        // a draft that cannot be exported cannot be stashed
      }
      record.destroyed = true
      try {
        if (record.minder && typeof record.minder.off === 'function') {
          if (record.onContent) record.minder.off('contentchange', record.onContent)
          if (record.onSelection) record.minder.off('selectionchange', record.onSelection)
          if (record.onInteract) {
            record.minder.off('interactchange', record.onInteract)
            record.minder.off('import', record.onInteract)
          }
          if (record.onDblClick) record.minder.off('dblclick', record.onDblClick)
          if (record.onTheme) record.minder.off('themechange', record.onTheme)
          if (record.onZoomChange) record.minder.off('zoom', record.onZoomChange)
        }
      } catch (error) {
        // a refusing engine only leaks one listener
      }
      try {
        if (record.editNode) kmSetNodeTextHidden(record.editNode, false)
      } catch (error) {
        // the node may already be gone with the engine
      }
      record.editNode = null
      try {
        if (record.editSession) record.editSession.dispose()
      } catch (error) {
        // the session only holds timers
      }
      record.editSession = null
      record.editOriginalText = null
      record.editDraft = ''
      record.editLayout = null
      try {
        record.lifecycle.teardown()
      } catch (error) {
        // never throw at unmount
      }
      try {
        if (record.interaction) record.interaction.detach()
      } catch (error) {
        // a controller that refuses to detach only leaks its own listeners
      }
      record.interaction = null
      try {
        if (record.clipboard) record.clipboard.detach()
      } catch (error) {
        // same: the lifecycle teardown above already removed the document ones
      }
      record.clipboard = null
      try {
        if (record.host) {
          delete record.host.__kmMinder
          if (INSTANCES) INSTANCES.delete(record.host)
        }
      } catch (error) {
        // ignore
      }
    }

    /**
     * Defer teardown by one task so a StrictMode remount (same container,
     * immediate re-run of the effect) can cancel it; a real unmount lets it
     * fire, which is what keeps the listener counts at zero.
     */
    function scheduleTeardown(record) {
      if (!record || record.destroyed === true || record.pendingTeardown !== null) return
      record.pendingTeardown = setTimeout(function () {
        record.pendingTeardown = null
        destroyRecord(record)
      }, 0)
    }

    /** Import one document and make it the accepted baseline (design §3.3). */
    function accept(record, incomingText, doc, bytes) {
      record.original = cloneJson(doc)
      record.minder.importJson(doc)
      if (typeof record.minder.refresh === 'function') record.minder.refresh()
      record.text = incomingText
      record.acceptedText = incomingText
      record.acceptedCanonical = canonicalJson(record.original)
      record.bytes = bytes || utf8(incomingText)
      dirtyRef.current = false
      setDirty(false)
      // A reloaded/discarded document starts a fresh undo chain: the previous
      // stack describes a document that is no longer on screen (design §6.1).
      if (record.history) setHistoryInfo(record.history.reset())
    }

    // Mount / content effect. Every branch below is one row of design §3.3.
    React.useEffect(function () {
      if (!documentState.ok) return undefined
      var host = hostRef.current
      if (!host) return undefined
      try {
        var record = ensureRecord(host)
        if (record.acceptedText === null) {
          // First load. If the host remounted us after an unsaved draft was
          // stashed (0.4 drops `bytes-complete` content while it refreshes),
          // put the local draft back and treat the new file text as its
          // baseline. If the text equals `baseText` this was only a tab
          // switch; otherwise it is a real external change ⇒ conflict bar.
          var stashed = takeDraft(address)
          var restored = false
          if (stashed) {
            var stashedDocument = textToDocument(stashed.draftText)
            if (stashedDocument.ok && canonicalJson(stashedDocument.doc) !== canonicalJson(documentState.doc)) {
              accept(record, stashed.draftText, stashedDocument.doc, utf8(stashed.draftText))
              record.original = cloneJson(documentState.doc)
              record.acceptedCanonical = canonicalJson(record.original)
              record.acceptedText = text
              record.bytes = normalized.bytes
              dirtyRef.current = true
              setDirty(true)
              setConflict(text === stashed.baseText
                ? null
                : { text: text, doc: documentState.doc, bytes: normalized.bytes })
              setStatus({ kind: 'idle', key: 'save.dirty' })
              restored = true
            }
          }
          if (!restored) {
            accept(record, text, documentState.doc, normalized.bytes)
            setConflict(null)
            setStatus({ kind: 'idle', key: 'save.idle' })
          }
          return undefined
        }
        if (text === record.acceptedText) {
          // §3.3 row 1: identical text ⇒ completely ignored (no reset, no re-import).
          return undefined
        }
        if (!isDirty(record)) {
          // §3.3 row 2: external change with no local edits ⇒ accept and reload.
          accept(record, text, documentState.doc, normalized.bytes)
          setConflict(null)
          setStatus({ kind: 'idle', key: 'save.idle' })
          return undefined
        }
        // §3.3 row 3: external change against unsaved edits ⇒ never overwrite silently.
        setConflict({ text: text, doc: documentState.doc, bytes: normalized.bytes })
        return undefined
      } catch (error) {
        setFailure({ message: failureText(t, 'error.render'), detail: describe(error) })
        return undefined
      }
    }, [text])

    /*
     * M6 (P0): re-order the ring's arrow walk from the REAL painted buttons —
     * once after every opening / page change (the ring is never cached across
     * openings), and once more when the window resizes or anything scrolls
     * while it is still open, because both move the buttons on screen.
     */
    React.useEffect(function () {
      if (!hotbox) return undefined
      var request = typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : function (run) { return setTimeout(run, 16) }
      var abort = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : clearTimeout
      var frame = null
      try {
        frame = request(function () {
          frame = null
          measureHotboxRects()
        })
      } catch (error) {
        frame = null
      }
      function remeasure() {
        measureHotboxRects()
      }
      if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
        window.addEventListener('resize', remeasure)
        window.addEventListener('scroll', remeasure, true)
      }
      return function () {
        if (frame !== null) {
          try {
            abort(frame)
          } catch (error) {
            // a host without cancelAnimationFrame leaks one frame callback
          }
          frame = null
        }
        if (typeof window !== 'undefined' && window && typeof window.removeEventListener === 'function') {
          window.removeEventListener('resize', remeasure)
          window.removeEventListener('scroll', remeasure, true)
        }
      }
    }, [hotbox && hotbox.key, hotbox && hotbox.page, hotbox && hotbox.items])

    // Wiring effect (once per mount): engine listeners, native DOM listeners,
    // undo stack, toolbar refresh. Every branch is undone in the cleanup, and
    // the instance itself is torn down unless a remount claims it first.
    React.useEffect(function () {
        var host = hostRef.current
        var record = recordOf(host)
        if (!record) return undefined

        var minder = record.minder
        record.address = address

      // `contentchange` is the engine's "document changed" signal; it drives the
      // dirty flag, the undo stack debounce and the save button marker.
      record.onContent = function () {
        if (typeof record.bump !== 'function') return
        try {
          record.bump()
        } catch (error) {
          // a failed re-render must never escape into the engine's dispatch
        }
      }
      if (typeof minder.on === 'function' && record.listening !== true) {
        record.listening = true
        minder.on('contentchange', record.onContent)
      }

      record.bump = function () {
        var nextDirty = isDirty(record)
        if (nextDirty !== dirtyRef.current) {
          dirtyRef.current = nextDirty
          setDirty(nextDirty)
          setStatus({ kind: 'idle', key: nextDirty ? 'save.dirty' : 'save.idle' })
        }
      }

      // Undo stack for this document (design §6.1): one bucket per tab, keyed by
      // the tab's own identity — the address it opened.
      if (!record.history) {
        record.history = createKmHistory({
          key: address !== '' ? address : (sessionId !== '' ? sessionId : 'km'),
          minder: minder,
          onChange: function (next) {
            setHistoryInfo(next)
          },
        })
        record.history.reset()
        setHistoryInfo(record.history.state())
      }

      // Toolbar state refresh: selection and interaction changes only. Refresh
      // on `contentchange` as well would re-render the toolbar on every drag
      // frame; `interactchange` is the engine's 100 ms-coalesced signal.
      var refresh = function () {
        try {
          setUi(collectUi(record))
        } catch (error) {
          // a state reader that throws must never escape into engine dispatch
        }
        if (editingRef.current) repositionEditor(record)
      }

      if (typeof minder.on === 'function' && record.watching !== true) {
        record.watching = true
        record.onSelection = function () {
          if (typeof record.bump === 'function') record.bump()
          refresh()
        }
        record.onInteract = refresh
        minder.on('selectionchange', record.onSelection)
        minder.on('interactchange', record.onInteract)
        minder.on('import', record.onInteract)
      }

      /*
       * M7: the navigator's rail follows the ENGINE, not our own clicks — a
       * wheel zoom, a theme switch or the engine's own Ctrl+= must move the dot
       * and re-derive the two arrow buttons' disabled states. Only the toolbar
       * state is recomputed here: `refresh()` would also reposition an open
       * inline editor, and a zoom is not a text-layout event.
       */
      if (typeof minder.on === 'function' && record.onZoomChange == null) {
        record.onZoomChange = function () {
          try {
            setUi(collectUi(record))
          } catch (error) {
            // a state reader that throws must never escape into engine dispatch
          }
        }
        try {
          minder.on('zoom', record.onZoomChange)
        } catch (error) {
          record.onZoomChange = null
        }
      }

      /*
       * Double click on a node ⇒ inline editor. This listens on the engine's own
       * event so the target node comes from the engine's hit test
       * (`event.getTargetNode()`), which is the only reliable way to map a
       * pointer position back to a node.
       */
      record.onDblClick = function (event) {
        try {
          var shape = event && event.kityEvent ? event.kityEvent.targetShape : null
          // An image node opens the engine's image viewer, not a text editor.
          if (shape && shape.__KityClassName === 'Image') return
          var node = typeof event.getTargetNode === 'function' ? event.getTargetNode() : null
          if (!node) return
          // §6.2 M06. The state gate matters here too: a double click that lands
          // while a drag is pending must not open an editor.
          if (record.fsm && record.fsm.state() !== 'normal') return
          openEditor(record, node, null, 'dblclick-node')
        } catch (error) {
          // a hit test that throws must not break the canvas
        }
      }
      if (typeof minder.on === 'function') minder.on('dblclick', record.onDblClick)

      /*
       * Interaction layer (M2a). All keyboard/mouse policy lives in ./fsm.js:
       *   · capture keydown — the `state::` route table, the engine blocker and
       *     the "type a character to edit" intent,
       *   · bubble keydown  — opens the editor on the node a create key made,
       *   · mousedown/mousemove/mouseup — the §4.4 gates and the 20px drag
       *     threshold,
       *   · contextmenu — unconditionally `preventDefault()`ed,
       *   · compositionstart/end — the IME lock of §7.3.
       * Everything the shell does not own falls through to the engine's own
       * `.km-receiver`, which is why `Ctrl+P` still reaches the host.
       */
      record.onMouseDownNative = function () {
        // Capture phase: the canvas takes the keyboard before the engine's own
        // mousedown handler runs, which means the receiver is the event target
        // for every later key.
        focusCanvas()
      }
      if (host && typeof host.addEventListener === 'function') {
        host.addEventListener('mousedown', record.onMouseDownNative, true)
        record.nativeTarget = host
      }

      if (!record.fsm) record.fsm = createKmFsm()

      /*
       * F1: the engine's blank-left-drag rubber band (§5 / core select.js) is
       * themed by the map theme, and the default `fresh-blue` marquee is a
       * 10%-alpha pale fill plus a 1px pale outline — effectively invisible on
       * the light canvas, which is why the gesture read as "no response". See
       * ./canvas.js for the evidence and the theme-native recolour.
       */
      record.marquee = null
      record.onTheme = function () {
        try {
          record.marquee = kmStrengthenMarquee(minder)
        } catch (error) {
          record.marquee = null
        }
      }
      record.onTheme()
      if (typeof minder.on === 'function') minder.on('themechange', record.onTheme)

      record.interaction = createKmController({
        host: host,
        minder: minder,
        fsm: record.fsm,
        actions: {
          save: handleSave,
          undo: handleUndo,
          redo: handleRedo,
          openEditor: function (node, initialText, fsmEvent) {
            return openEditor(record, node, initialText, fsmEvent)
          },
          canEdit: function () {
            return canEnterText(record)
          },
          cancelEditor: cancelEditor,
          commitEditor: commitEditor,
          toggleHelp: toggleHelp,
          closeLayer: closeTopLayer,
          /*
           * M8: Ctrl+F. The ROUTE lives in ./fsm.js (`normal::Ctrl+F`), which is
           * the only place that knows a key is ours; whether a bar can open is
           * decided here, and the `true` return is what tells the FSM to consume
           * the keystroke instead of letting the browser's find dialog appear.
           */
          openSearch: openSearch,
          afterView: refresh,
          /*
           * M9: after a canvas arrow key moved the selection, the toolbar and
           * the status line read the new node. This is the same refresh the
           * engine's own `selectionchange` triggers; asking for it explicitly
           * keeps the keyboard path from depending on that event's timing.
           */
          afterNav: refresh,
          /*
           * The ring hotbox (§4.2). `./fsm.js` owns WHEN it opens, moves and
           * closes (the `hotbox::` route table, the §4.4 gates, M15–M18/M21);
           * this side owns WHAT it looks like and what an item does.
           */
          hotboxItems: function () {
            return hotboxItemsNow(record, arguments[0])
          },
          openHotbox: openHotbox,
          closeHotbox: closeHotbox,
          hotboxHighlight: highlightHotbox,
          hotboxActivate: runHotboxItem,
          hotboxRefuse: refuseHotboxItem,
          // M4 §2: the ring's sub-page swap and its numeric writes.
          setHotboxPage: setHotboxPage,
          hotboxValue: applyHotboxValue,
          // M4 §5: the keyboard entries of the transfer feature.
          exportKm: handleExportKm,
          importKm: handleImportKm,
        },
      }).attach()

      /*
       * The clipboard bridge (§8, gate A9). The engine binds no Ctrl+C/X/V in
       * Chromium and mounts none of its own clipboard handlers (§8.3), so the
       * three native events are handled here, on `document` — the only surface
       * that sees them wherever the focus sits. ./lifecycle.js captures those
       * registrations, so unmounting still returns the listener count to zero.
       */
      record.clipboard = createKmClipboard({
        minder: minder,
        fsm: record.fsm,
        actions: {
          status: function (patch) {
            setStatus(patch)
          },
          afterChange: function () {
            // Make the paste undoable immediately instead of after the 300 ms
            // debounce (same intent as the editor commit's flush).
            if (record.history && typeof record.history.flush === 'function') {
              try {
                record.history.flush()
              } catch (error) {
                // ignore
              }
            }
            try {
              setUi(collectUi(record))
            } catch (error) {
              // a state refresh must never break a paste
            }
          },
        },
      }).attach()

      refresh()

      return function () {
        // Leave no glyph hidden behind: a StrictMode remount re-runs the wiring,
        // and a stranded `visibility:hidden` would look like a lost node.
        unwatchEditorLayout(record)
        if (record.editSession) {
          try {
            record.editSession.dispose()
          } catch (error) {
            // the session only holds timers
          }
          record.editSession = null
        }
        if (record.editNode) {
          try {
            kmSetNodeTextHidden(record.editNode, false)
          } catch (error) {
            // best effort
          }
          record.editNode = null
        }
        try {
          if (typeof minder.off === 'function' && record.onTheme) minder.off('themechange', record.onTheme)
        } catch (error) {
          // a refusing engine only leaks one listener
        }
        record.onTheme = null
        try {
          if (typeof minder.off === 'function' && record.onZoomChange) minder.off('zoom', record.onZoomChange)
        } catch (error) {
          // same: a refusing engine only leaks one listener
        }
        record.onZoomChange = null
        record.marquee = null
        record.bump = null
        record.watching = false
        hotboxOpenRef.current = false
        setHotbox(null)
        if (record.clipboard) {
          try {
            record.clipboard.detach()
          } catch (error) {
            // ignore
          }
          record.clipboard = null
        }
        if (record.interaction) {
          try {
            record.interaction.detach()
          } catch (error) {
            // ignore
          }
          record.interaction = null
        }
        try {
          if (record.nativeTarget && typeof record.nativeTarget.removeEventListener === 'function') {
            record.nativeTarget.removeEventListener('mousedown', record.onMouseDownNative, true)
          }
        } catch (error) {
          // ignore
        }
        record.nativeTarget = null
        record.onMouseDownNative = null
        if (typeof minder.off === 'function') {
          try {
            if (record.onSelection) minder.off('selectionchange', record.onSelection)
            if (record.onInteract) {
              minder.off('interactchange', record.onInteract)
              minder.off('import', record.onInteract)
            }
          } catch (error) {
            // a refusing engine only leaks one listener
          }
        }
        record.onSelection = null
        record.onInteract = null
        // The tab's undo bucket is released with the tab (design §6.1).
        if (record.history) {
          record.history.dispose()
          record.history = null
        }
        editingRef.current = false
        setEditing(null)
        // A remount may reuse this instance: if the FSM was left in `textedit`
        // (or `drag`) the next keyboard handler would block every key. Reset it
        // so an unmount never strands the keyboard.
        if (record.fsm && record.fsm.state() !== 'normal') record.fsm.reset()
        // The engine instance survives a StrictMode remount (this cleanup is
        // followed immediately by the same effect again); a real unmount lets
        // the deferred teardown run.
        scheduleTeardown(record)
      }
    }, [])

    /** True while the inline editor should own the keyboard. */
    function markEditing(on) {
      editingRef.current = on
    }

    /**
     * Give the canvas the keyboard. The keys are delivered to the engine's
     * hidden `.km-receiver` input, so that input is what must hold DOM focus;
     * `minder.focus()` is called only for the engine's own focus styling.
     */
    function focusCanvas() {
      var host = hostRef.current
      var record = recordOf(host)
      var receiver = record && record.minder ? record.minder._keyReceiver || null : null
      try {
        if (receiver && typeof receiver.focus === 'function') {
          receiver.focus({ preventScroll: true })
          if (typeof receiver.select === 'function') receiver.select()
        } else if (host && typeof host.focus === 'function') {
          host.focus({ preventScroll: true })
        }
      } catch (error) {
        try {
          if (receiver && typeof receiver.focus === 'function') receiver.focus()
          else if (host && typeof host.focus === 'function') host.focus()
        } catch (ignored) {
          // a host that refuses focus simply keeps the keyboard unbound
        }
      }
      try {
        if (record && record.minder && typeof record.minder.focus === 'function') record.minder.focus()
      } catch (error) {
        // focus styling is best-effort
      }
    }

    /**
     * Whether this document may be edited at all (spec §7.4: `readonly` forbids
     * F2, double click and type-to-edit alike; gate A10).
     */
    function canEnterText(record) {
      if (!record || !record.minder) return false
      return kmEngineStatus(record.minder) !== 'readonly'
    }

    /** One node's live text, or '' (never throws). Read-only by design. */
    function nodeTextOf(node) {
      try {
        var value = node && typeof node.getText === 'function' ? node.getText() : ''
        return value === null || value === undefined ? '' : String(value)
      } catch (error) {
        return ''
      }
    }

    /** The ONLY writer of node text in the editor lifecycle (B3). */
    function writeNodeText(record, node, value) {
      if (!record || !record.minder || !node) return false
      try {
        // `text` answers the current selection, so the edited node is selected first.
        if (typeof record.minder.select === 'function') record.minder.select(node, true)
      } catch (error) {
        // selecting is best-effort; `text` then falls back to the selection
      }
      try {
        if (typeof record.minder.execCommand !== 'function') return false
        record.minder.execCommand('text', value)
      } catch (error) {
        return false
      }
      try {
        // Make the step undoable now instead of after the 300 ms debounce.
        if (record.history && typeof record.history.flush === 'function') record.history.flush()
      } catch (error) {
        // the undo stack is best-effort
      }
      return true
    }

    /** Next animation frame, or a 16 ms timer where rAF is unavailable. */
    function scheduleFrame(fn) {
      var win = typeof window === 'undefined' ? null : window
      if (win && typeof win.requestAnimationFrame === 'function') return win.requestAnimationFrame(fn)
      return setTimeout(fn, 16)
    }

    function cancelFrame(id) {
      var win = typeof window === 'undefined' ? null : window
      if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(id)
      clearTimeout(id)
    }

    /**
     * The editor populates as soon as the node has real geometry. Anything else
     * (an unmeasurable node, a layout that has not settled) makes the open WAIT
     * — never "paint somewhere plausible" (B2/B3).
     */
    function ensureEditSession(record) {
      if (record.editSession) return record.editSession
      record.editSession = kmCreateEditSession({
        timeout: KM_EDIT_OPEN_TIMEOUT_MS,
        measure: function (node) {
          try {
            return kmNodeTextRect(record.minder, node, canvasRef.current, { strict: true })
          } catch (error) {
            return null
          }
        },
        readText: function (node) {
          return nodeTextOf(node)
        },
        writeText: function (node, value) {
          return writeNodeText(record, node, value)
        },
        schedule: scheduleFrame,
        unschedule: cancelFrame,
        onOpen: function (node, rect, info) {
          openEditorOverlay(record, node, rect, info)
        },
        onMove: function (rect) {
          applyEditorRect(record, rect)
        },
        onClose: function (node) {
          closeEditorOverlay(record, node)
        },
      })
      return record.editSession
    }

    /** The overlay is up: hide the glyph, tell the FSM, publish the draft. */
    function openEditorOverlay(record, node, rect, info) {
      var detail = info || {}
      // The node's text is READ here and stored; nothing is written (B3).
      record.editOriginalText = typeof detail.originalText === 'string' ? detail.originalText : nodeTextOf(node)
      record.editDraft = typeof detail.draft === 'string' ? detail.draft : ''
      record.editNode = node
      record.editSeq += 1
      markEditing(true)
      if (record.fsm) record.fsm.go(typeof detail.event === 'string' ? detail.event : 'open-editor')
      /*
       * F2: the plate is drawn over the node, and the node's own glyph is hidden
       * for the duration. This now happens ONLY after a node-derived box was
       * measured, so the glyph is never hidden while the plate sits elsewhere.
       * `visibility` (not `display`) keeps the layout, so measurement works.
       */
      try {
        kmSetNodeTextHidden(node, true)
      } catch (error) {
        // a node without a text renderer still gets the plate
      }
      // A new edit session starts undocked; the plate may dock later (R4).
      setEditDocked(false)
      setEditing({
        key: 'edit-' + record.editSeq,
        rect: rect,
        text: record.editDraft,
        label: failureText(t, 'panel.text'),
        canvas: canvasBox(),
        // M6: the overlay needs the NODE, not only its box, so it can measure
        // the glyph it must cover and self-calibrate against it.
        node: node,
      })
      watchEditorLayout(record)
    }

    /** Move the plate to a freshly measured box. */
    function applyEditorRect(record, rect) {
      if (!rect) return
      // A re-render may replace the text shape; re-assert the F2 hide.
      try {
        if (record.editNode) kmSetNodeTextHidden(record.editNode, true)
      } catch (error) {
        // best effort
      }
      setEditing(function (previous) {
        if (!previous) return previous
        return {
          key: previous.key,
          rect: rect,
          text: previous.text,
          label: previous.label,
          canvas: canvasBox(),
          node: previous.node,
        }
      })
    }

    /** The session closed: restore the glyph and drop the overlay. */
    function closeEditorOverlay(record, node) {
      unwatchEditorLayout(record)
      markEditing(false)
      setEditDocked(false)
      try {
        if (node) kmSetNodeTextHidden(node, false)
      } catch (error) {
        // best effort
      }
      record.editNode = null
      record.editOriginalText = null
      record.editDraft = ''
      setEditing(null)
    }

    /**
     * B2 ①: the engine tells us when the layout it was still animating has
     * finished (`layoutallfinish`), when it re-rendered, and when the document
     * changed. Each one is a chance to correct the plate's position.
     */
    function watchEditorLayout(record) {
      unwatchEditorLayout(record)
      if (!record.minder || typeof record.minder.on !== 'function') return
      var remeasure = function () {
        var session = record.editSession
        if (session && typeof session.remeasure === 'function') {
          try {
            session.remeasure()
          } catch (error) {
            // a refusing measurement keeps the previous position
          }
        }
      }
      var handler = function () { remeasure() }
      /*
       * `layoutapply` carries the node whose transform just moved, so the plate
       * can follow the 150 ms layout animation instead of jumping when it ends.
       * Every other node's `layoutapply` is ignored — on a large map this event
       * fires once per node per layout.
       */
      var follow = function (event) {
        var node = event && event.node
        if (!node || node === record.editNode) remeasure()
      }
      var events = [
        ['layoutallfinish', handler],
        ['layoutapply', follow],
        ['render', handler],
        ['contentchange', handler],
      ]
      var bound = []
      for (var i = 0; i < events.length; i += 1) {
        try {
          record.minder.on(events[i][0], events[i][1])
          bound.push(events[i])
        } catch (error) {
          // an engine without that event simply gets one listener fewer
        }
      }
      record.editLayout = { events: bound }
    }

    function unwatchEditorLayout(record) {
      var bound = record ? record.editLayout : null
      if (record) record.editLayout = null
      if (!bound || !record.minder || typeof record.minder.off !== 'function') return
      for (var i = 0; i < bound.events.length; i += 1) {
        try {
          record.minder.off(bound.events[i][0], bound.events[i][1])
        } catch (error) {
          // a refusing engine only leaks one listener
        }
      }
    }

    /**
     * Open the inline editor over one node.
     *
     * @param {object} record
     * @param {object} node - the engine node to edit.
     * @param {string|null} initialText - `null` keeps the node text (F2 /
     *   dblclick); a string becomes the textarea's INITIAL VALUE and replaces
     *   the node on commit (type-to-edit, spec §7.1 M04 + correction C4).
     * @param {string} [fsmEvent] - which §6.2 row opened the editor.
     * @returns {boolean} whether the overlay is open RIGHT NOW. `false` covers
     *   "refused" and "waiting for layout"; either way nothing was written.
     */
    function openEditor(record, node, initialText, fsmEvent) {
      if (!record || !node || record.destroyed === true) return false
      if (!canEnterText(record)) return false
      var session = ensureEditSession(record)
      var draft = typeof initialText === 'string' ? initialText : nodeTextOf(node)
      return session.open(
        node,
        draft,
        typeof fsmEvent === 'string' && fsmEvent !== '' ? fsmEvent : 'open-editor'
      ) === true
    }

    /** Re-measure the overlay after a pan/zoom/layout change. */
    function repositionEditor(record) {
      if (!record || !record.editNode) return
      var session = record.editSession
      if (!session || typeof session.remeasure !== 'function') return
      try {
        session.remeasure()
      } catch (error) {
        // keep the last good box
      }
    }

    /**
     * Commit the inline editor — COMMIT-EXIT after the 2026-12-26 correction:
     * the draft replaces the node's text and the editor closes. Nothing is
     * appended here; a sibling is only ever created by `normal::Enter`
     * (./fsm.js `append-sibling`).
     *
     * The session is the single writer (`kmCreateEditSession.commit`), so the
     * document is touched exactly once, and only when the text really changed.
     *
     * @param {string} value - the draft text.
     * @param {string} [intent] - `commit-enter` | `commit-blur` | `commit-outside`.
     * @returns {boolean} whether an open session was committed.
     */
    function commitEditor(value, intent) {
      var record = recordOf(hostRef.current)
      var session = record ? record.editSession : null
      if (!record || !session || typeof session.isOpen !== 'function' || session.isOpen() !== true) {
        // Nothing is open: never create the "wrote something nobody sees" state.
        markEditing(false)
        setEditing(null)
        return false
      }
      var node = record.editNode
      var original = typeof record.editOriginalText === 'string' ? record.editOriginalText : nodeTextOf(node)
      var text = typeof value === 'string'
        ? value
        : (typeof record.editDraft === 'string' ? record.editDraft : '')
      // Writes once (if it changed) and closes: `onClose` restores the glyph.
      var closed = session.commit(text, intent)
      kmRunTextEditCommit({
        minder: record.minder,
        fsm: record.fsm,
        node: node,
        intent: intent,
        value: text,
        originalText: original,
        // The session already wrote; telling the helper avoids a second write.
        written: closed && closed.committed === true,
        // Make the new step available immediately instead of after the 300 ms
        // debounce, so Ctrl+Z right after typing undoes the typing.
        flushHistory: function () {
          if (record.history && typeof record.history.flush === 'function') record.history.flush()
        },
      })
      focusCanvas()
      return true
    }

    /**
     * Cancel the inline editor (§6.2 M08). The node was never written while the
     * editor was open, so this is a no-op on the document; if something else
     * changed the text meanwhile the pre-edit value is written back.
     *
     * Reaching this from ANY entry path is what B1 asks for: the overlay's own
     * keydown, the shell's `textedit::Escape`, and `normal::Escape`'s Esc chain
     * all end here.
     */
    function cancelEditor() {
      var record = recordOf(hostRef.current)
      var session = record ? record.editSession : null
      if (record && session && typeof session.isOpen === 'function' && session.isOpen() === true) {
        session.cancel()
      } else {
        markEditing(false)
        setEditing(null)
      }
      if (record && record.fsm && record.fsm.state() === 'textedit') {
        record.fsm.go('cancel-esc', 'input-cancel')
      }
      focusCanvas()
      return true
    }

    /**
     * M6 (P0): the overlay could not be placed on its node even after the
     * self-calibration rounds (e.g. a host whose painted geometry ignores our
     * style). Close it WITHOUT writing anything — the node keeps its text, which
     * is the same "宁可不编辑" rule B3 applies to an unsettled layout — and SAY
     * so, because a plate that disappears silently is a dead end for the user.
     */
    function abandonEditor() {
      var record = recordOf(hostRef.current)
      var session = record ? record.editSession : null
      if (record && session && typeof session.isOpen === 'function' && session.isOpen() === true) {
        // `cancel` writes the pre-edit text back ONLY if something else changed
        // it; typing lives in the textarea, so the document is untouched here.
        session.cancel()
      } else {
        markEditing(false)
        setEditing(null)
      }
      if (record && record.fsm && record.fsm.state() === 'textedit') {
        record.fsm.go('cancel-esc', 'input-cancel')
      }
      setStatus({ kind: 'error', key: 'edit.gaveUp' })
      focusCanvas()
      return true
    }

    /* ---------------- ring hotbox (§4.1/§4.2, §6.2 M15–M18/M21) ---------------- */

    /** The canvas box in CSS pixels; a sane default before the first layout. */
    function canvasBox() {
      var canvas = canvasRef.current
      var rect = null
      try {
        rect = canvas && typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null
      } catch (error) {
        rect = null
      }
      return {
        width: rect && rect.width > 0 ? rect.width : 320,
        height: rect && rect.height > 0 ? rect.height : 240,
        left: rect ? rect.left : 0,
        top: rect ? rect.top : 0,
      }
    }

    /**
     * The ring's items for one page and the live selection: the labels come
     * from `KM_DICT`, the greying rules from `./hotbox.js`, the numbers from the
     * same toolbar snapshot the toolbar reads (so the two can never disagree),
     * and undo/redo from the tab's own stack.
     *
     * @param {object} record
     * @param {string} [page] - `main` | `priority` | `progress` (M4 §2).
     */
    function hotboxItemsNow(record, page) {
      var snapshot = null
      try {
        snapshot = collectUi(record)
      } catch (error) {
        snapshot = null
      }
      var readonly = record && record.fsm && typeof record.fsm.readonly === 'function' ? record.fsm.readonly() : false
      var stack = null
      try {
        stack = record && record.history && typeof record.history.state === 'function' ? record.history.state() : null
      } catch (error) {
        stack = null
      }
      return kmHotboxItems(kmHotboxContext(snapshot, readonly, {
        canUndo: !!(stack && stack.canUndo),
        canRedo: !!(stack && stack.canRedo),
      }), page)
    }

    /** Centre of the selected node's rendered text, in canvas coordinates. */
    function hotboxNodeAnchor(record) {
      var box = canvasBox()
      var node = record ? kmSafeSelectedNode(record.minder) : null
      var rect = null
      try {
        rect = node ? kmNodeTextRect(record.minder, node, canvasRef.current) : null
      } catch (error) {
        rect = null
      }
      if (!rect) return { x: box.width / 2, y: box.height / 2 }
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    }

    /**
     * Open the ring.
     * @param {object|null} anchor - `{clientX, clientY}` from a right click (the
     *   ring appears at the pointer), or null to centre it on the node (Space).
     * @returns {boolean} whether it opened.
     */
    function openHotbox(anchor) {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) return false
      if (!kmSafeSelectedNode(record.minder)) return false
      var box = canvasBox()
      var point = null
      if (anchor && typeof anchor.clientX === 'number' && typeof anchor.clientY === 'number') {
        point = { x: anchor.clientX - box.left, y: anchor.clientY - box.top }
      } else {
        point = hotboxNodeAnchor(record)
      }
      hotboxSeqRef.current += 1
      hotboxOpenRef.current = true
      setHotbox({
        key: 'hotbox-' + hotboxSeqRef.current,
        // M4: every opening starts on the main page; the sub-pages are entered
        // from its 优先级/进度 buttons (or the P/G keys).
        page: 'main',
        anchor: point,
        index: 0,
        items: hotboxItemsNow(record, 'main'),
        width: box.width,
        height: box.height,
      })
      return true
    }

    /**
     * Swap the ring to a sub-page in place (the controller's M23/M24 path). The
     * anchor is kept, so the sub-ring is painted where the main ring was.
     * @param {{page:string, items:object[], index:number}} next
     * @returns {boolean}
     */
    function setHotboxPage(next) {
      if (hotboxOpenRef.current !== true || !next) return false
      var page = kmHotboxIsPage(next.page) ? next.page : 'main'
      var items = Array.isArray(next.items) ? next.items : []
      setHotbox(function (previous) {
        if (!previous) return previous
        return {
          key: previous.key,
          page: page,
          anchor: previous.anchor,
          index: typeof next.index === 'number' ? next.index : 0,
          items: items,
          width: previous.width,
          height: previous.height,
        }
      })
      return true
    }

    /** Close the ring; `refocus` hands the keyboard back to the canvas (§6.3). */
    function closeHotbox(refocus) {
      if (hotboxOpenRef.current !== true) return false
      hotboxOpenRef.current = false
      setHotbox(null)
      if (refocus !== false) focusCanvas()
      return true
    }

    /**
     * M6 (P0) — hand the FSM the order the buttons are PAINTED in.
     *
     * The ring's arrow order used to come from `kmHotboxLayout`'s synthetic
     * circle; inside a 300px sidebar the real overlay clamps and wraps its rows,
     * so that circle is not what the eye reads. This measures each button's real
     * client rect and lets `fsm.hotboxMeasure` re-sort by the CENTROID of the
     * buttons that actually exist.
     *
     * @returns {number[]|null} the order now in force, or `null` when the boxes
     *   are not all there yet (the caller keeps the previous order rather than
     *   inventing one).
     */
    function measureHotboxRects() {
      var record = recordOf(hostRef.current)
      /*
       * ⚠️ M7 DEFECT FIXED HERE: this used to read `record.fsm.hotboxMeasure`,
       * but `record.fsm` is the pure state machine (`createKmFsm()`), which has
       * no hotbox view at all — `hotboxMeasure` lives on the CONTROLLER
       * (`record.interaction`). So the lookup returned `undefined`, the function
       * returned null every time, and the shell's measurement never reached the
       * ring: the "real rects" path was dead code and the arrows kept walking
       * the model geometry. (M6's own suite could not see it because it called
       * `controller.hotboxMeasure` directly.) The controller is the owner of
       * `hotboxView`; that is what gets the boxes.
       */
      var controller = record && record.interaction
      if (!controller || typeof controller.hotboxMeasure !== 'function') return null
      var canvas = canvasRef.current
      if (!canvas || typeof canvas.querySelectorAll !== 'function') return null
      var nodes = canvas.querySelectorAll('[data-km-hotbox-item]')
      if (!nodes || nodes.length === 0) return null
      var boxes = []
      for (var i = 0; i < nodes.length; i += 1) {
        var raw = nodes[i].getAttribute('data-km-hotbox-index')
        var index = raw === null ? i : parseInt(raw, 10)
        if (!isFinite(index) || index < 0) return null
        var rect = nodes[i].getBoundingClientRect()
        if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null
        boxes[index] = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      }
      for (var j = 0; j < boxes.length; j += 1) if (!boxes[j]) return null
      return controller.hotboxMeasure(boxes)
    }

    /** Highlight one ring position (pointer hover, or the FSM's arrow keys). */
    function highlightHotbox(index) {
      setHotbox(function (previous) {
        if (!previous || previous.index === index) return previous
        return {
          key: previous.key,
          page: previous.page,
          anchor: previous.anchor,
          index: index,
          items: previous.items,
          width: previous.width,
          height: previous.height,
        }
      })
    }

    /**
     * Run one ring item.
     *
     * The FSM has already left `hotbox` for `normal` (the ring must be closed
     * before a command runs, because "插入…" opens the editor, which needs
     * `normal` as its starting state). Create commands then put the editor on the
     * node they just made — the same "insert, then type" motion the create KEYS
     * have (§2.1 R01).
     */
    function runHotboxItem(id) {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) return false
      var item = typeof kmHotboxItemById === 'function' ? kmHotboxItemById(id) : null
      if (!item) return false
      /*
       * M4: the reference's top-row 撤销/重做 and the sub-pages' numeric items
       * are not node commands — they are the tab's undo stack and a NUMBER
       * written straight into `priority` / `progress`.
       */
      if (item.run === 'undo') {
        handleUndo()
        focusCanvas()
        return true
      }
      if (item.run === 'redo') {
        handleRedo()
        focusCanvas()
        return true
      }
      if (item.run === 'value') {
        runCommandOn(record, item.command, [typeof item.value === 'number' ? item.value : Number(item.value)])
        focusCanvas()
        return true
      }
      if (item.run === 'edit') {
        var node = kmSafeSelectedNode(record.minder)
        if (!node) return false
        return openEditor(record, node, null, 'edit-shortcut') === true
      }
      var command = item.command
      if (command === 'expand-toggle') {
        var expanded = false
        try {
          expanded = collectUi(record).expanded === true
        } catch (error) {
          expanded = false
        }
        command = expanded ? 'collapse' : 'expand'
      }
      runCommandOn(record, command)
      if (command === 'appendchildnode' || command === 'appendsiblingnode' || command === 'appendparentnode') {
        var created = kmSafeSelectedNode(record.minder)
        if (created) {
          var text = ''
          try {
            text = typeof created.getText === 'function' ? String(created.getText() === null ? '' : created.getText()) : ''
          } catch (error) {
            text = ''
          }
          if (text === '' && openEditor(record, created, '', 'open-editor') === true) return true
        }
      }
      focusCanvas()
      return true
    }

    /** A greyed item was asked for by keyboard: say so instead of doing nothing. */
    function refuseHotboxItem() {
      setStatus({ kind: 'hint', key: 'hotbox.refused' })
      return true
    }

    /* ------------------------------------------------------------------------
     * M7 — the bottom-left navigator's view model (chrome-inventory.md §B).
     *
     * Everything here is a READ of the engine or a call into it; ./navigator.js
     * owns only pixels and pointer arithmetic. That split is what lets the
     * rail's mapping be asserted without a browser, and it is why the
     * thumbnail's lifetime is a lease rather than remembered state.
     * --------------------------------------------------------------------- */

    /** The union of every node's layout box, in graph (SVG user) coordinates. */
    function navGraphBox(minder) {
      if (!minder || typeof minder.getRoot !== 'function') return null
      var root = null
      try {
        root = minder.getRoot()
      } catch (error) {
        root = null
      }
      if (!root || typeof root.traverse !== 'function') return null
      var minX = Infinity
      var minY = Infinity
      var maxX = -Infinity
      var maxY = -Infinity
      try {
        root.traverse(function (node) {
          if (!node || typeof node.getLayoutBox !== 'function') return
          var box = null
          try {
            box = node.getLayoutBox()
          } catch (error) {
            box = null
          }
          if (!box || !isFinite(box.x) || !isFinite(box.y)) return
          var width = isFinite(box.width) && box.width > 0 ? box.width : 0
          var height = isFinite(box.height) && box.height > 0 ? box.height : 0
          if (width === 0 && height === 0) return
          if (box.x < minX) minX = box.x
          if (box.y < minY) minY = box.y
          if (box.x + width > maxX) maxX = box.x + width
          if (box.y + height > maxY) maxY = box.y + height
        })
      } catch (error) {
        return null
      }
      if (!isFinite(minX) || !isFinite(minY) || !isFinite(maxX) || !isFinite(maxY)) return null
      // A degenerate box has no aspect ratio, so there is nothing to fit a
      // thumbnail to (a single-node map still has one, and is kept).
      if (!(maxX - minX > 1e-6) || !(maxY - minY > 1e-6)) return null
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
    }

    /**
     * The SVG-space rectangle that shows the WHOLE map with the live camera
     * applied — the `viewBox` the mini-map is photographed through.
     *
     * HOW (and why not the matrix): the painted position of a graph point in
     * this engine is `viewportMatrix(point) + dragOffset`, and both of those sit
     * INSIDE the cloned `<svg>`, so the crop has to be expressed in the pixels
     * they produce. `ViewDragger.getView()` already answers the same question
     * the other way round — "which graph box occupies the screen" — and the
     * mapping between the two is a similarity: graph `view` → screen
     * `0…clientWidth`. Hence
     *
     *     screen(g) = (g − view.x) · (clientWidth / view.width)
     *
     * with no matrix coefficient read by hand (this dist's kity Matrix does not
     * expose `a…f` as readable fields; `getViewPortMatrix()` returns an object
     * whose numbers JSON cannot even see, which is exactly the silent-zero trap
     * a thumbnail must not fall into). See ./transfer.js
     * `kmSvgSnapshot(svg, element, {viewBox})`.
     */
    function navSnapshotFrame(minder) {
      var graph = navGraphBox(minder)
      if (!graph) return null
      var view = navViewBox(minder)
      if (!view) return null
      var target = null
      try {
        target = typeof minder.getRenderTarget === 'function' ? minder.getRenderTarget() : null
      } catch (error) {
        target = null
      }
      var screenWidth = target && finiteNumber(target.clientWidth) > 0 ? finiteNumber(target.clientWidth) : view.width
      var screenHeight = target && finiteNumber(target.clientHeight) > 0 ? finiteNumber(target.clientHeight) : view.height
      var scaleX = view.width > 0 ? screenWidth / view.width : 0
      var scaleY = view.height > 0 ? screenHeight / view.height : 0
      if (!(scaleX > 0) || !(scaleY > 0)) return null
      return {
        x: (graph.x - view.x) * scaleX,
        y: (graph.y - view.y) * scaleY,
        width: graph.width * scaleX,
        height: graph.height * scaleY,
      }
    }

    /** The engine viewport box, in graph coordinates (`ViewDragger.getView`). */
    function navViewBox(minder) {
      if (!minder || typeof minder.getViewDragger !== 'function') return null
      var dragger = null
      try {
        dragger = minder.getViewDragger()
      } catch (error) {
        dragger = null
      }
      if (!dragger || typeof dragger.getView !== 'function') return null
      var view = null
      try {
        view = dragger.getView()
      } catch (error) {
        view = null
      }
      if (!view) return null
      // kity's Box exposes both `x/y` and `left/top`; accept either shape so a
      // future engine cannot turn this into a silent null.
      var x = isFinite(view.x) ? view.x : (isFinite(view.left) ? view.left : NaN)
      var y = isFinite(view.y) ? view.y : (isFinite(view.top) ? view.top : NaN)
      var width = isFinite(view.width) ? view.width : (isFinite(view.right) && isFinite(x) ? view.right - x : NaN)
      var height = isFinite(view.height) ? view.height : (isFinite(view.bottom) && isFinite(y) ? view.bottom - y : NaN)
      if (!isFinite(x) || !isFinite(y) || !(width > 0) || !(height > 0)) return null
      return { x: x, y: y, width: width, height: height }
    }

    /** `measureGraph()` for the mini-map: `{ok, graph}` or null. */
    function navMeasureGraph() {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) return null
      var graph = navGraphBox(record.minder)
      if (!graph) return null
      return { ok: true, graph: graph }
    }

    /**
     * `measureSnapshot(width, height)` for the mini-map: one whole-map SVG
     * snapshot, cropped to the graph box and painted at the requested size.
     * @returns {{ok:boolean, reason:string, markup:string}|null}
     */
    function navMeasureSnapshot(width, height) {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder || !record.host) return null
      var svg = null
      try {
        svg = typeof record.host.querySelector === 'function' ? record.host.querySelector('svg') : null
      } catch (error) {
        svg = null
      }
      if (!svg) return { ok: false, reason: 'no-svg', markup: '' }
      var frame = navSnapshotFrame(record.minder)
      if (!frame) return { ok: false, reason: 'no-frame', markup: '' }
      return kmSvgSnapshot(svg, canvasRef.current, {
        viewBox: frame,
        width: finiteNumber(width) > 0 ? finiteNumber(width) : 140,
        height: finiteNumber(height) > 0 ? finiteNumber(height) : 120,
      })
    }

    /** `currentView()` for the mini-map's viewport rectangle. */
    function navCurrentView() {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) return null
      return navViewBox(record.minder)
    }

    /**
     * `subscribe(fn)` for the mini-map: every engine signal that moves the
     * viewport, or re-lays the map (which changes the graph box). The returned
     * function removes exactly these handlers, so a closed or unmounted
     * navigator leaves no engine listener behind.
     */
    function navSubscribe(callback) {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder || typeof callback !== 'function') return null
      var minder = record.minder
      if (typeof minder.on !== 'function') return null
      var names = ['zoom', 'viewchange', 'viewchanged', 'layoutallfinish']
      var bound = []
      var handler = function () {
        try {
          callback()
        } catch (error) {
          // a subscriber that throws must never break engine dispatch
        }
      }
      for (var i = 0; i < names.length; i += 1) {
        try {
          minder.on(names[i], handler)
          bound.push(names[i])
        } catch (error) {
          // an unknown event name simply gets no binding
        }
      }
      return function () {
        if (typeof minder.off !== 'function') return
        for (var j = 0; j < bound.length; j += 1) {
          try {
            minder.off(bound[j], handler)
          } catch (error) {
            // ignore
          }
        }
        bound = []
      }
    }

    /**
     * `onPan(point)` for the mini-map: put that graph point in the middle of the
     * canvas. The motion goes through the engine's OWN drag path
     * (`ViewDragger.moveTo`), so the wheel, the hand tool and the mini-map all
     * end up in one state — including the `viewchange` event everything else
     * listens to.
     */
    function navPanTo(point) {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder || !point) return false
      var minder = record.minder
      if (typeof minder.getViewDragger !== 'function') return false
      var dragger = null
      try {
        dragger = minder.getViewDragger()
      } catch (error) {
        dragger = null
      }
      if (!dragger || typeof dragger.moveTo !== 'function' || typeof dragger.getMovement !== 'function') return false
      var view = navViewBox(minder)
      if (!view) return false
      var delta = kmNavPanDelta(view, point)
      if (!delta) return false
      var movement = dragger.getMovement()
      var kity = typeof window === 'undefined' ? null : window.kity
      var Point = kity && typeof kity.Point === 'function' ? kity.Point : null
      if (!Point) return false
      var target = null
      try {
        target = new Point(finiteNumber(movement.x) + delta.x, finiteNumber(movement.y) + delta.y)
      } catch (error) {
        target = null
      }
      if (!target) return false
      try {
        dragger.moveTo(target)
      } catch (error) {
        return false
      }
      return true
    }

    /** One zoom stop from the rail: an explicit `zoom` command (percent). */
    function handleZoomPercent(percent) {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) return false
      var value = finiteNumber(percent)
      if (!(value > 0)) return false
      runCommandOn(record, 'zoom', [value])
      return true
    }

    /**
     * One step from the rail's buttons / ↑↓. The target comes from the LADDER
     * (never "current ± 10"), and the ends are sticky: at 200% there is no
     * command at all, which is what makes the disabled states of the two
     * buttons agree with what the keys do.
     */
    function handleZoomStep(delta) {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) return false
      var current = finiteNumber(ui && typeof ui.zoom === 'number' ? ui.zoom : 100)
      if (!(current > 0)) current = 100
      var target = kmNavZoomStep(current, finiteNumber(delta) >= 0 ? 1 : -1)
      if (kmNavZoomIndex(target) === kmNavZoomIndex(current)) return false
      runCommandOn(record, 'zoom', [target])
      return true
    }

    /** 允许拖拽: the engine's own toggle, read back by `queryCommandState('hand')`. */
    function handleHand() {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) return false
      runCommandOn(record, 'hand', [])
      return true
    }

    /** 定位根节点: the site's own call — `execCommand('camera', root, 600)`. */
    function handleCamera() {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) return false
      var root = null
      try {
        root = typeof record.minder.getRoot === 'function' ? record.minder.getRoot() : null
      } catch (error) {
        root = null
      }
      if (!root) return false
      runCommandOn(record, 'camera', [root, 600])
      return true
    }

    /**
     * A sub-page item chose a numeric value (M4 §2). The controller has already
     * normalised the digit into a NUMBER (priority 1–9, progress 1–9 with 0 for
     * "clear"), so this only guards the range and hands it to the engine.
     * @param {{command:string, value:number}} payload
     * @returns {boolean}
     */
    function applyHotboxValue(payload) {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) return false
      var detail = payload || {}
      var command = typeof detail.command === 'string' ? detail.command.toLowerCase() : ''
      if (command !== 'priority' && command !== 'progress') return false
      var value = typeof detail.value === 'number' ? detail.value : parseInt(detail.value, 10)
      if (!isFinite(value) || value < 0 || value > 9) return false
      runCommandOn(record, command, [value])
      focusCanvas()
      return true
    }

    /** Open/close the shortcut panel (Ctrl+/ or the toolbar button). */
    function toggleHelp() {
      helpOpenRef.current = helpOpenRef.current !== true
      setHelpOpen(helpOpenRef.current)
    }

    /** Close the panel if it is open; `true` means Esc was consumed (§6.3 4). */
    function closeTopLayer() {
      // M8: the search bar is the most transient layer on the canvas, so Esc
      // closes it before the shortcut panel (which is a docked, persistent help
      // surface).
      if (searchRef.current.open) {
        closeSearch(false)
        return true
      }
      if (helpOpenRef.current !== true) return false
      helpOpenRef.current = false
      setHelpOpen(false)
      return true
    }

    /** Save: export → merge → serialize → POST (design §4.1/§4.2). */
    function handleSave() {
      if (saving) return
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) {
        setStatus({ kind: 'error', key: 'save.notReady' })
        return
      }
      var exported
      try {
        exported = record.minder.exportJson()
      } catch (error) {
        setStatus({ kind: 'error', key: 'save.writeFailed', detail: describe(error) })
        return
      }
      var next = mergeTopLevel(record.original, exported)
      var nextText = serialize(next)
      setSaving(true)
      setStatus({ kind: 'saving', key: 'save.saving' })

      var digestPromise
      try {
        digestPromise = sha256Hex(record.bytes)
      } catch (error) {
        digestPromise = null
      }
      Promise.resolve(digestPromise).then(function (digest) {
        if (baseVersion === null && digest === null) {
          setSaving(false)
          setStatus({ kind: 'error', key: 'save.noToken' })
          return null
        }
        var payload = {
          sessionId: sessionId,
          address: address,
          document: next,
          backup: 'bak',
        }
        // Both tokens are optional on the wire; the Host verifies every one it receives.
        if (baseVersion !== null) payload.baseVersion = baseVersion
        if (digest !== null) payload.baseDigest = digest
        return fetch(SAVE_ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          credentials: 'same-origin',
        }).then(function (response) {
          return response.json().then(function (data) {
            return { response: response, data: data }
          }, function () {
            return { response: response, data: null }
          })
        }).then(function (result) {
          var data = result.data
          if (result.response.ok && data && data.ok === true) {
            if (data.unchanged === true) {
              // The file on disk already meant this: keep the baseline as it was.
              setStatus({ kind: 'saved', key: 'save.unchanged' })
            } else {
              // The refresh that follows a successful save echoes this text
              // back through `content`; `acceptedText` makes that echo a no-op
              // (design §3.3 row 1) instead of rebuilding the editor.
              record.text = nextText
              record.acceptedText = nextText
              record.original = cloneJson(next)
              record.acceptedCanonical = canonicalJson(record.original)
              record.bytes = utf8(nextText)
              setStatus({ kind: 'saved', key: 'save.saved' })
            }
            forgetDraft(address)
            setDirty(false)
            setConflict(null)
            return
          }
          setStatus({ kind: 'error', key: null, text: saveFailureText(t, data, result.response) })
        })
      }).catch(function (error) {
        setStatus({ kind: 'error', key: 'save.network', detail: describe(error) })
      }).then(function () {
        setSaving(false)
      })
    }

    /** Conflict bar: discard the local draft and take the file that is on disk. */
    function discardLocal() {
      if (!conflict) return
      var record = recordOf(hostRef.current)
      if (record) {
        try {
          accept(record, conflict.text, conflict.doc, conflict.bytes)
          forgetDraft(address)
          setStatus({ kind: 'idle', key: 'save.idle' })
        } catch (error) {
          setFailure({ message: failureText(t, 'error.render'), detail: describe(error) })
        }
      }
      setConflict(null)
    }

    /** Conflict bar: keep the local draft and never write it over the external change. */
    function keepLocal() {
      setConflict(null)
      setStatus({ kind: 'error', key: 'save.keptLocal' })
    }

    /**
     * One engine command on a record, with the guard that a broken engine never
     * breaks the UI.
     *
     * WHY `{ok, value}` and not the engine's own return: `Minder.execCommand`
     * answers **null when the command's `execute()` returns undefined**, which is
     * what most commands do (`fontsize`, `forecolor`, …). So "null" from the
     * engine means "ran fine, nothing to report", while null from THIS function
     * used to mean "could not run at all" — one value, two meanings. M10 needs
     * the distinction (a status line is only written when the command really
     * ran), so the two are separated here instead of guessed at each call site.
     *
     * @returns {{ok: boolean, value: *}} `ok:false` only when the command could
     *   not be attempted or threw (the failure line is already on screen).
     */
    function runCommandOn(record, name, args) {
      if (!record || !record.minder) {
        setStatus({ kind: 'error', key: 'save.notReady' })
        return { ok: false, value: null }
      }
      if (typeof record.minder.execCommand !== 'function') return { ok: false, value: null }
      var result = null
      try {
        result = record.minder.execCommand.apply(record.minder, [name].concat(args || []))
      } catch (error) {
        setStatus({ kind: 'error', key: null, text: failureText(t, 'toolbar.commandFailed') + describe(error) })
        return { ok: false, value: null }
      }
      try {
        setUi(collectUi(record))
      } catch (error) {
        // state refresh is best-effort
      }
      return { ok: true, value: result }
    }

    /* ------------------- M8: the selection family (shell commands) ---------- */

    /**
     * One of the six selection commands.
     *
     * The engine has no command for any of them (chrome-inventory §D.2 #19), so
     * the shell does what the reference shell does: traverse + select. The
     * collect/apply pair lives in ./select.js, which is pure where it can be.
     *
     * ⛔ A press with nothing selected is answered in the STATUS BAR, never with
     * silence: "请先选中一个主题" for the four selection-relative kinds, and
     * "没有可选的节点" when the result is legitimately empty (反选 with
     * everything selected).
     */
    function runSelectionCommand(record, name) {
      var kind = kmSelectKindOf(name)
      if (!kind || !record || !record.minder) return false
      var result = kmSelectRun(record.minder, kind)
      try {
        setUi(collectUi(record))
      } catch (error) {
        // the selection already happened; a failed state read is not a failure
      }
      if (result.ok) {
        setStatus({ kind: 'notice', key: null, text: countText(t, 'select.count', result.count) })
        return true
      }
      if (result.reason === 'needSelection') setStatus({ kind: 'error', key: 'toolbar.needSelection' })
      else if (result.reason === 'empty') setStatus({ kind: 'notice', key: 'select.empty' })
      else setStatus({ kind: 'error', key: 'save.notReady' })
      return true
    }

    /* ---------------------- M10: the five node-style commands -------------- */

    /**
     * One M10 style command: engine call + a status line that says which of the
     * two things happened.
     *
     * The engine owns the field, the re-render, the re-layout and the
     * `contentchange` that the undo stack listens to (vendor @68149); this adds
     * only the two things it cannot know:
     *   · no selection   ⇒ the engine's `queryState` is -1 and `execCommand`
     *                      silently does nothing, so the shell answers instead;
     *   · set vs cleared ⇒ an argument means SET, an empty argument list means
     *                      CLEAR (no argument = `setData(key, undefined)` = the
     *                      key leaves the `.km` file, which is what 默认 means).
     */
    function runStyleCommand(record, name, args) {
      if (!record || !record.minder) {
        setStatus({ kind: 'error', key: 'save.notReady' })
        return false
      }
      var node = null
      try {
        node = typeof record.minder.getSelectedNode === 'function' ? record.minder.getSelectedNode() : null
      } catch (error) {
        node = null
      }
      if (!node) {
        setStatus({ kind: 'error', key: 'toolbar.needSelection' })
        return false
      }
      var result = runCommandOn(record, name, args)
      // `runCommandOn` already put a failure line up; do not paint over it.
      if (result.ok !== true) return false
      var wrote = Array.isArray(args) && args.length > 0
      setStatus({
        kind: 'notice',
        key: null,
        text: styleText(t, wrote ? 'style.applied' : 'style.cleared', failureText(t, 'cmd.' + name)),
      })
      return true
    }

    /* ------------------------ M8: the search bar (Ctrl+F) ------------------ */

    /**
     * Select one match and bring it into view.
     *
     * Exactly the reference's motion: `select(node, true)` + `camera`, with the
     * node expanded first when it sits behind a collapsed parent (otherwise
     * "found it, but you cannot see it" is the result).
     */
    function searchFocusMatch(record, node) {
      if (!record || !record.minder || !node) return false
      try {
        var collapsed = typeof node.isExpanded === 'function' && node.isExpanded() === false
        var hasChildren = typeof node.getChildren === 'function' && node.getChildren().length > 0
        if (collapsed && hasChildren) runCommandOn(record, 'expand', [true])
      } catch (error) {
        // an engine that cannot expand still gets the camera move below
      }
      try {
        if (typeof record.minder.select === 'function') record.minder.select(node, true)
      } catch (error) {
        // selecting is best-effort
      }
      try {
        if (typeof record.minder.refresh === 'function') record.minder.refresh()
      } catch (error) {
        // repainting is best-effort
      }
      // 居中: the site's own call, 50 ms — `execCommand('camera', node, 50)`.
      runCommandOn(record, 'camera', [node, 50])
      return true
    }

    /** Recompute the match list from the current query and focus the first hit. */
    function searchApply(query) {
      var record = recordOf(hostRef.current)
      var matches = record && record.minder ? kmSearchMatches(kmSelectRoot(record.minder), query) : []
      searchMatchesRef.current = matches
      var index = matches.length > 0 ? 0 : -1
      searchRef.current = {
        open: true,
        seq: searchRef.current.seq,
        query: query,
        index: index,
        count: matches.length,
      }
      setSearchbar({ seq: searchRef.current.seq, query: query, index: index, count: matches.length })
      if (index >= 0) searchFocusMatch(record, matches[index])
      return matches.length
    }

    /**
     * Open the bar (Ctrl+F on the canvas, or 视图→搜索).
     *
     * Returns `false` when there is no document to search — the caller then
     * leaves the keystroke alone instead of swallowing it.
     */
    function openSearch() {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) {
        setStatus({ kind: 'error', key: 'save.notReady' })
        return false
      }
      var seq = (searchRef.current.seq || 0) + 1
      if (searchRef.current.open) {
        // Already open: re-focus and re-select the keyword (the reference's `d()`),
        // which `seq` forces by remounting the bar.
        searchRef.current = {
          open: true, seq: seq, query: searchRef.current.query,
          index: searchRef.current.index, count: searchRef.current.count,
        }
        setSearchbar({
          seq: seq, query: searchRef.current.query,
          index: searchRef.current.index, count: searchRef.current.count,
        })
        return true
      }
      /*
       * Remember the selection BEFORE anything is selected: Esc puts it back, so
       * "searching" never costs the user their place in the document.
       */
      searchRestoreRef.current = kmSelectSelected(record.minder)
      searchMatchesRef.current = []
      searchRef.current = { open: true, seq: seq, query: '', index: -1, count: 0 }
      setSearchbar({ seq: seq, query: '', index: -1, count: 0 })
      return true
    }

    /** Move the cursor one match forward (+1) or back (−1); wraps at both ends. */
    function stepSearch(delta) {
      var record = recordOf(hostRef.current)
      var matches = searchMatchesRef.current
      if (!record || !record.minder || !Array.isArray(matches) || matches.length === 0) return false
      var next = kmSearchStep(matches.length, searchRef.current.index, delta)
      if (!(next >= 0)) return false
      searchRef.current = {
        open: true,
        seq: searchRef.current.seq,
        query: searchRef.current.query,
        index: next,
        count: matches.length,
      }
      setSearchbar({
        seq: searchRef.current.seq,
        query: searchRef.current.query,
        index: next,
        count: matches.length,
      })
      searchFocusMatch(record, matches[next])
      return true
    }

    /**
     * Close the bar and restore the selection that was in force when it opened.
     *
     * `refocus:false` is used by the Esc chain (the canvas already has the
     * keyboard, and stealing focus back would fight the key that closed it).
     */
    function closeSearch(refocus) {
      if (!searchRef.current.open) return false
      var record = recordOf(hostRef.current)
      var restore = searchRestoreRef.current
      var seq = searchRef.current.seq
      searchRef.current = { open: false, seq: seq, query: '', index: -1, count: 0 }
      searchMatchesRef.current = []
      searchRestoreRef.current = null
      setSearchbar(null)
      if (record && record.minder && Array.isArray(restore)) {
        try {
          if (typeof record.minder.select === 'function') record.minder.select(restore, true)
          if (typeof record.minder.refresh === 'function') record.minder.refresh()
          setUi(collectUi(record))
        } catch (error) {
          // restoring is best-effort; the bar is closed either way
        }
      }
      setStatus({ kind: 'idle', key: 'save.idle' })
      if (refocus !== false) focusCanvas()
      return true
    }

    /** Toolbar command entry point (kept for M1c's Toolbar contract). */
    function handleCommand(name, args) {
      var record = recordOf(hostRef.current)
      if (!record) {
        setStatus({ kind: 'error', key: 'save.notReady' })
        return
      }
      /*
       * M8: the seven names the engine does not have. Answered here so the
       * toolbar keeps ONE contract (`onCommand(name, args)`) and the engine is
       * never asked for a command that does not exist.
       */
      if (typeof name === 'string' && KM_SHELL_COMMANDS.indexOf(name) >= 0) {
        if (name === 'search') {
          // The bar takes the keyboard; handing it straight back to the canvas
          // here is what makes the input un-typeable.
          openSearch()
          return
        }
        runSelectionCommand(record, name)
        focusCanvas()
        return
      }
      /*
       * M10: these five ARE engine commands, but they get a shell status line
       * (set vs cleared, and the no-selection refusal) around the same call.
       */
      if (typeof name === 'string' && KM_STYLE_COMMANDS.indexOf(name) >= 0) {
        runStyleCommand(record, name, args)
        focusCanvas()
        return
      }
      runCommandOn(record, name, args)
      /*
       * M4 §6: hand the keyboard back to the canvas. A press on our own chrome
       * never moves DOM focus (see the toolbar's `onMouseDown` guard), and this
       * keeps that promise even for paths that do take focus (a panel field
       * submitting, a `<select>` closing) — the next shortcut must reach the
       * engine's hidden receiver, not a button.
       */
      focusCanvas()
    }

    function handleUndo() {
      var record = recordOf(hostRef.current)
      if (!record || !record.history) return
      record.history.undo()
      try {
        setUi(collectUi(record))
      } catch (error) {
        // best-effort
      }
    }

    function handleRedo() {
      var record = recordOf(hostRef.current)
      if (!record || !record.history) return
      record.history.redo()
      try {
        setUi(collectUi(record))
      } catch (error) {
        // best-effort
      }
    }

    /** Design §5 "重新载入" — only wired when the content exposes a reload. */
    function handleReload() {
      if (typeof reloadFn !== 'function') return
      try {
        reloadFn()
        setStatus({ kind: 'idle', key: 'save.idle' })
      } catch (error) {
        setStatus({ kind: 'error', key: null, text: failureText(t, 'toolbar.commandFailed') + describe(error) })
      }
    }

    /* ---------------- import / export (M4 §5) ---------------- */

    /** A readable failure line for one transfer step; never a silent no-op. */
    function transferFailure(key, detail) {
      setStatus({ kind: 'error', key: key, detail: typeof detail === 'string' ? detail : '' })
    }

    /** The download base name: the basename of the address the tab opened. */
    function exportName(extension) {
      return kmExportFileName(address, extension, KM_TRANSFER_FALLBACK_NAME)
    }

    /** The document Save would write right now (export + the file's other keys). */
    function exportableDocument(record) {
      var exported = null
      try {
        exported = record.minder.exportJson()
      } catch (error) {
        return null
      }
      if (!exported) return null
      return mergeTopLevel(record.original, exported)
    }

    /**
     * M4 §5 — export the current graph as `.km`.
     *
     * The payload is exactly what Save writes (`mergeTopLevel(original,
     * exportJson)`), so the downloaded file can be re-opened or imported without
     * losing attributes the panel does not show.
     */
    function handleExportKm() {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) {
        transferFailure('save.notReady')
        return false
      }
      var doc = exportableDocument(record)
      if (!doc) {
        transferFailure('export.kmFailed')
        return false
      }
      var text = ''
      try {
        text = serialize(doc)
      } catch (error) {
        transferFailure('export.kmFailed', describe(error))
        return false
      }
      if (!kmDownloadText(exportName('km'), text, 'application/json;charset=utf-8')) {
        transferFailure('export.noDownload')
        return false
      }
      setStatus({ kind: 'saved', key: 'export.done' })
      return true
    }

    /**
     * M4 §5 — export the readable outline as markdown.
     *
     * The outline body is the clipboard module's own generator, so "what a
     * subtree looks like as text" stays one implementation.
     */
    function handleExportOutline() {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) {
        transferFailure('save.notReady')
        return false
      }
      var doc = exportableDocument(record)
      if (!doc || !doc.root) {
        transferFailure('export.kmFailed')
        return false
      }
      var markdown = kmOutlineMarkdown([doc.root], { fallbackTitle: failureText(t, 'export.untitled') })
      if (!kmDownloadText(exportName('md'), markdown, 'text/markdown;charset=utf-8')) {
        transferFailure('export.noDownload')
        return false
      }
      setStatus({ kind: 'saved', key: 'export.done' })
      return true
    }

    /**
     * M4 §5 — export the canvas as PNG.
     *
     * Path: live `<svg>` → clone with computed fonts (`kmSvgSnapshot`) → `data:`
     * image → canvas at 2× (or less, for a very large map) → `toBlob` →
     * download. Every step has a named failure so the user never gets a blank
     * screen and no reason; a tainted canvas (an external image inside the map)
     * surfaces as `toBlob`'s exception, which is caught here.
     */
    function handleExportPng() {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) {
        transferFailure('save.notReady')
        return false
      }
      var host = record.host
      var svg = null
      try {
        svg = host && typeof host.querySelector === 'function' ? host.querySelector('svg') : null
      } catch (error) {
        svg = null
      }
      if (!svg) {
        transferFailure('export.noCanvas')
        return false
      }
      var snapshot = kmSvgSnapshot(svg, canvasRef.current)
      if (!snapshot.ok) {
        transferFailure('export.pngFailed', snapshot.reason)
        return false
      }
      var win = typeof window === 'undefined' ? null : window
      var doc = win && win.document ? win.document : null
      if (!win || !doc || typeof win.Image !== 'function' || typeof doc.createElement !== 'function') {
        transferFailure('export.pngFailed', 'no-dom')
        return false
      }
      var canvas = null
      try {
        canvas = doc.createElement('canvas')
      } catch (error) {
        canvas = null
      }
      if (!canvas || typeof canvas.getContext !== 'function') {
        transferFailure('export.pngFailed', 'no-canvas')
        return false
      }
      var scale = kmPngScale(snapshot.width, snapshot.height)
      canvas.width = Math.max(1, Math.round(snapshot.width * scale))
      canvas.height = Math.max(1, Math.round(snapshot.height * scale))
      var context = null
      try {
        context = canvas.getContext('2d')
      } catch (error) {
        context = null
      }
      if (!context) {
        transferFailure('export.pngFailed', 'no-context')
        return false
      }
      var background = kmExportBackground(canvasRef.current)
      var image = new win.Image()
      var settled = false
      function finish(key, detail) {
        if (settled) return
        settled = true
        if (key === null) setStatus({ kind: 'saved', key: 'export.done' })
        else transferFailure(key, detail)
      }
      image.onload = function () {
        try {
          if (background !== '') {
            context.fillStyle = background
            context.fillRect(0, 0, canvas.width, canvas.height)
          }
          context.drawImage(image, 0, 0, canvas.width, canvas.height)
        } catch (error) {
          finish('export.pngFailed', describe(error))
          return
        }
        try {
          if (typeof canvas.toBlob !== 'function') {
            finish('export.pngFailed', 'no-toBlob')
            return
          }
          canvas.toBlob(function (blob) {
            if (!blob) {
              finish('export.pngFailed', 'empty-blob')
              return
            }
            if (!kmDownloadBlob(exportName('png'), blob)) {
              finish('export.noDownload')
              return
            }
            finish(null)
          }, 'image/png')
        } catch (error) {
          // A tainted canvas (an external image inside the map) lands here.
          finish('export.pngFailed', describe(error))
        }
      }
      image.onerror = function () {
        finish('export.pngFailed', 'decode')
      }
      try {
        image.src = kmSvgDataUrl(snapshot.markup)
      } catch (error) {
        finish('export.pngFailed', describe(error))
      }
      return true
    }

    /** M4 §5 — open the hidden file picker. */
    function handleImportKm() {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) {
        setStatus({ kind: 'error', key: 'import.notReady' })
        return false
      }
      var input = importInputRef.current
      if (!input || typeof input.click !== 'function') {
        transferFailure('import.readFailed')
        return false
      }
      // Clearing first makes picking the SAME file twice still fire `change`.
      try {
        input.value = ''
      } catch (error) {
        // a refusing input keeps its value; the picker still opens
      }
      try {
        input.click()
      } catch (error) {
        transferFailure('import.readFailed', describe(error))
        return false
      }
      return true
    }

    /**
     * M4 §5 — import a `.km` into THIS editor.
     *
     * ⛔ It never writes to disk: the picked document replaces the graph in the
     * mounted editor and the status bar says "已导入，需保存才会写回文件". Only
     * `handleSave` reaches the Host route. The accepted BASELINE
     * (`acceptedText` / `acceptedCanonical`) is deliberately not moved, which is
     * exactly what makes `isDirty()` answer true, the Save button show `*` and
     * the status bar warn — the file on disk still holds the old document.
     *
     * The imported file's own top-level metadata (`theme`, `template`, …)
     * becomes what "this document" means, so a later Save writes it too.
     *
     * @param {string} incomingText - the picked file's text.
     * @returns {boolean} whether the graph was replaced.
     */
    function applyImportText(incomingText) {
      var record = recordOf(hostRef.current)
      if (!record || !record.minder) {
        setStatus({ kind: 'error', key: 'import.notReady' })
        return false
      }
      var parsed = kmParseImportText(incomingText)
      if (!parsed.ok) {
        transferFailure('import.' + parsed.reason, parsed.detail)
        return false
      }
      try {
        record.minder.importJson(parsed.doc)
        if (typeof record.minder.refresh === 'function') record.minder.refresh()
      } catch (error) {
        transferFailure('import.failed', describe(error))
        return false
      }
      record.original = cloneJson(parsed.doc)
      record.imported = true
      // The replaced document starts a fresh undo chain: the old stack describes
      // a graph that is no longer on screen.
      if (record.history) {
        try {
          setHistoryInfo(record.history.reset())
        } catch (error) {
          // the stack is best-effort; the import itself already happened
        }
      }
      var nextDirty = isDirty(record)
      dirtyRef.current = nextDirty
      setDirty(nextDirty)
      setStatus({ kind: 'imported', key: nextDirty ? 'import.dirty' : 'import.same' })
      try {
        setUi(collectUi(record))
      } catch (error) {
        // a state reader that throws must never undo a finished import
      }
      focusCanvas()
      return true
    }

    /** The `<input type=file>` handler: read as UTF-8 text, then import. */
    function handleImportPick(event) {
      var input = event && event.target ? event.target : null
      var file = null
      try {
        file = input && input.files && input.files.length > 0 ? input.files[0] : null
      } catch (error) {
        file = null
      }
      if (!file) return
      var reader = null
      try {
        reader = typeof FileReader === 'function' ? new FileReader() : null
      } catch (error) {
        reader = null
      }
      if (!reader) {
        transferFailure('import.readFailed')
        return
      }
      reader.onerror = function () {
        transferFailure('import.readFailed')
      }
      reader.onload = function () {
        var result = typeof reader.result === 'string' ? reader.result : ''
        applyImportText(result)
      }
      try {
        reader.readAsText(file, 'utf-8')
      } catch (error) {
        transferFailure('import.readFailed', describe(error))
      }
    }

    if (!documentState.ok) {
      var key = 'error.' + (documentState.reason === 'renderer' ? 'renderer' : documentState.reason)
      return failureNode(failureText(t, key), documentState.detail)
    }

    var statusText = status.key === null
      ? String(status.text === undefined ? '' : status.text)
      : failureText(t, status.key)
    if (status.detail) statusText += ' ' + status.detail
    if (status.kind === 'idle') statusText = failureText(t, dirty ? 'save.dirty' : 'save.idle')
    /*
     * R4: a docked editor says so, and it says it LAST — the docking notice is
     * a statement about the overlay that is on screen right now, so a routine
     * "已保存" refresh must not bury it while the user is still typing.
     */
    if (editing && editDocked) statusText = failureText(t, 'edit.docked')

    return h('div', { 'data-km-mindmap': 'root', style: ROOT_STYLE },
      h('style', { 'data-km-mindmap': 'css' }, KM_CSS + '\n' + KM_TOOLBAR_CSS + '\n' + KM_EDITOR_CSS + '\n' + KM_HELP_CSS + '\n' + KM_HOTBOX_CSS + '\n' + KM_NAV_CSS + '\n' + KM_SEARCH_CSS),
      failure ? failureNode(failure.message, failure.detail) : null,
      /*
       * M4 §5: the import picker. It lives in the DOM (hidden) instead of being
       * created on demand, so the toolbar and Ctrl+O open the SAME element and
       * the change event always reaches one handler.
       */
      h('input', {
        ref: importInputRef,
        type: 'file',
        accept: '.km,application/json',
        'data-km-mindmap': 'import',
        'aria-hidden': 'true',
        tabIndex: -1,
        style: { display: 'none' },
        onChange: handleImportPick,
      }),
      h(Toolbar, {
        t: t,
        ui: ui,
        lists: ui.lists,
        history: historyInfo,
        saving: saving,
        dirty: dirty,
        onSave: handleSave,
        onReload: typeof reloadFn === 'function' ? handleReload : null,
        onCommand: handleCommand,
        onUndo: handleUndo,
        onRedo: handleRedo,
        onHelp: toggleHelp,
        // M4 §5: the document-level transfer entries (file group).
        onExportKm: handleExportKm,
        onExportPng: handleExportPng,
        onExportOutline: handleExportOutline,
        onImportKm: handleImportKm,
      }),
      conflict
        ? h('div', { 'data-km-mindmap': 'conflict', role: 'alert', style: CONFLICT_BAR_STYLE },
          // A language-neutral separator: every visible word comes from KM_DICT.
          h('span', { style: STATUS_TEXT_STYLE }, failureText(t, 'conflict.title') + ' \u2014 ' + failureText(t, 'conflict.body')),
          h('button', { type: 'button', style: BUTTON_STYLE, onClick: discardLocal }, failureText(t, 'conflict.discard')),
          h('button', { type: 'button', style: BUTTON_STYLE, onClick: keepLocal }, failureText(t, 'conflict.keep')))
        : null,
      h('div', { 'data-km-mindmap': 'canvas', ref: canvasRef, style: CANVAS_STYLE },
        h('div', {
          'data-km-mindmap': 'host',
          className: 'km-mindmap-host',
          ref: hostRef,
          style: HOST_STYLE,
          tabIndex: 0,
          role: 'application',
          'aria-label': failureText(t, 'toolbar.label'),
        }),
      editing
          ? h(KmInlineEditor, {
            key: editing.key,
            edit: editing,
            t: t,
            canvas: editing.canvas,
            /*
             * R1: the positioning layer the plate (and therefore every `left`/
             * `top` it writes) is expressed in. It is the SAME `position:relative`
             * canvas box the engine renders the nodes into, so the editor's
             * containing block and the node's measurements share one origin.
             */
            layer: canvasRef.current,
            onCommit: commitEditor,
            onCancel: cancelEditor,
            // M6: refuse to paint an editor that cannot be aligned on its node.
            onAbandon: abandonEditor,
            /*
             * R4: the closed loop could not converge, so the overlay docked at
             * the top of the canvas. The plate stays usable (it never swallows
             * keys invisibly), and the status bar says where it went.
             */
            onDock: function () {
              setEditDocked(true)
              setStatus({ kind: 'notice', key: 'edit.docked' })
            },
            /*
             * B1: the shell can commit/cancel without the textarea (the key may
             * arrive on the canvas), so it needs the live draft, not a mirror of
             * the text the editor opened with.
             */
            onDraft: function (text) {
              var record = recordOf(hostRef.current)
              if (record) record.editDraft = typeof text === 'string' ? text : ''
            },
          })
          : null,
        helpOpen
          ? h(KmHelpPanel, {
            key: 'help',
            t: t,
            onClose: closeTopLayer,
          })
          : null,
        /*
         * M8 — the search bar (Ctrl+F / 视图→搜索). A sibling of the canvas host
         * like the ring and the strip, so it floats over the drawing area. It is
         * keyed by `seq`, so "open again while already open" remounts it and its
         * focus effect runs (re-focus + select the keyword) instead of a bar that
         * is on screen but cannot be typed into.
         */
        searchbar
          ? h(KmSearchBar, {
            key: 'search-' + String(searchbar.seq || 0),
            t: t,
            query: searchbar.query,
            index: searchbar.index,
            count: searchbar.count,
            onQuery: function (text) {
              searchApply(typeof text === 'string' ? text : '')
            },
            onStep: function (delta) {
              stepSearch(delta)
            },
            onClose: function () {
              closeSearch(true)
            },
          })
          : null,
        /*
         * The ring (§4.2). It is a sibling of the canvas host, inside the
         * positioned canvas box, so its pixel coordinates are canvas
         * coordinates. Mouse activation goes through the CONTROLLER, not through
         * a local handler: the ring must leave `hotbox` through the same M21
         * transition the keyboard uses.
         */
        hotbox
          ? h(KmHotbox, {
            key: hotbox.key,
            t: t,
            page: hotbox.page,
            anchor: hotbox.anchor,
            index: hotbox.index,
            items: hotbox.items,
            width: hotbox.width,
            height: hotbox.height,
            onActivate: function (index) {
              var record = recordOf(hostRef.current)
              if (record && record.interaction) record.interaction.hotboxActivate(index)
            },
            onHover: function (index) {
              var record = recordOf(hostRef.current)
              if (record && record.interaction) record.interaction.hotboxHighlight(index)
            },
          })
          : null,
        /*
         * M7 — the bottom-left strip (chrome-inventory.md §B). Like the ring it
         * is a sibling of the canvas host inside the positioned canvas box, so
         * `left:10px; bottom:10px` means the corner of the DRAWING AREA, not of
         * the sidebar. The engine calls are passed in rather than reached for,
         * which is what keeps the component testable without a Minder.
         */
        h(KmNavigator, {
          key: 'navigator',
          t: t,
          zoom: ui.zoom,
          hand: ui.hand,
          canZoomIn: ui.canZoomIn,
          canZoomOut: ui.canZoomOut,
          onZoom: handleZoomPercent,
          onZoomStep: handleZoomStep,
          onHand: handleHand,
          onCamera: handleCamera,
          measureGraph: navMeasureGraph,
          measureSnapshot: navMeasureSnapshot,
          currentView: navCurrentView,
          subscribe: navSubscribe,
          onPan: navPanTo,
        })),
      h('div', { 'data-km-mindmap': 'status', style: STATUS_BAR_STYLE },
        h('span', { role: 'status', style: STATUS_TEXT_STYLE }, statusText)))
  }

  return KmBody
}
