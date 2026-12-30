/*
 * KM mindmap interaction core — the five-state machine, the `state::` key
 * router, the drag gates, the view keys and the text-edit key intents.
 *
 * Authored source, concatenated into lib/client.js by lib/km/build.mjs (the
 * single-classic-script constraint is documented in ./Body.js).
 *
 * WHY THIS FILE EXISTS (design Q-004 interaction-spec.md, §6 + §10.1 G2/G6/G7/G8)
 * ------------------------------------------------------------------------------
 * The vendored engine has no state machine worth the name: `status` is one
 * string with `normal|readonly` semantics plus `dragtree|hand`, and `textedit`
 * only ever appears in guards (see ./inline-edit.js for the measured offsets).
 * The shell must therefore own:
 *
 *   · the FSM             — normal / textedit / drag / hotbox / modal (§6.1),
 *                           with the §6.2 migration table as DATA so every
 *                           transition can be asserted (§6.2 M01–M19),
 *   · the key router      — one entry point, `state::chord` (G2),
 *   · the drag gates      — the three gates of §4.4 that stop "right-drag then
 *                           pop a menu" (the bug the user reported),
 *   · the hotbox triggers — `Space` and the "right click that did not move"
 *                           (§4.1, §6.2 M15/M18) plus the `hotbox::` key half
 *                           of the route table that drives the ring menu
 *                           (M16/M17/M21),
 *   · the clipboard keys  — `Ctrl+C/X/V` are claimed ONLY to keep the engine's
 *                           receiver from calling `preventDefault` on them
 *                           (§8.3): the native copy/cut/paste event is what
 *                           actually fills the clipboard (./clipboard.js),
 *   · the view keys       — Ctrl+arrows / Ctrl+Enter (G6), delegating to the
 *                           engine's own `move` / `camera` commands,
 *   · the canvas arrows   — M9: `Left/Right/Up/Down` in `normal` (and while the
 *                           map is read-only) are OURS. They pick the next node
 *                           with the shared cost model in ./nav-cost.js, which
 *                           is the same function the ring menu uses (§Q-004
 *                           nav-cost-model.md). `KM_NAV_SHELL_MODEL = false`
 *                           hands the four keys back to the engine's own
 *                           `KeyboardModule`, untouched,
 *   · IME hardening       — keyCode 229 + composition lock (G8),
 *   · global key layering — only the keys we own are consumed (G7).
 *
 * HARD RULES honoured here (spec §6.5 "红线条")
 * ---------------------------------------------
 *   1. A context menu may only ever be requested from `mouseup`, in state
 *      `normal`, with a byte-identical press/release position. `contextmenu`
 *      itself is ALWAYS `preventDefault()`ed (§4.1 ①, §6.5 ④).
 *   2. While a drag is pending/active no key reaches the engine at all (§5.3).
 *   3. In `textedit` the canvas never sees Enter/Tab/Delete/arrows: those keys
 *      belong to the overlay editor, and the host-level blocker refuses them.
 *   4. `Ctrl+Shift+L` is bound by the engine WITHOUT a `normal::` prefix, so it
 *      fires in edit mode too (§10.2). The router explicitly blocks it outside
 *      `normal` (`textedit::Ctrl+Shift+L` → `block`).
 *   5. `Ctrl+C/X/V` are never `preventDefault()`ed by the shell: cancelling the
 *      keydown also cancels the browser's default action, the native
 *      copy/cut/paste event would never fire, and the clipboard would stay empty
 *      (§8.3, gate A9). They are claimed with `stopPropagation()` only.
 *
 * WHAT IS DELIBERATELY NOT HERE
 * -----------------------------
 *   · The ring VIEW and the clipboard PAYLOAD — ./hotbox.js and ./clipboard.js.
 *     This file owns only the decisions: which key does what in which state.
 *   · Any dialog: no transition row enters `modal`, so M22 is unreachable and
 *     the shortcut panel stays non-modal (§6.3 priority 4, ./help.js).
 *   · `readonly` is a FLAG on the FSM, not a state: the engine owns that
 *     status (`status.js`), and the shell only reads it.
 */

/** The five states of design §6.1. `modal` has no entrance row yet (no dialog). */
var KM_FSM_STATES = ['normal', 'textedit', 'drag', 'hotbox', 'modal']

/**
 * The §6.2 migration table as data: every row is assertable, and `id` is the
 * spec row. `available:false` would declare a row that cannot be entered yet;
 * after M2b every row a user can reach is available (`M22` is reachable only if
 * some future row enters `modal`, and no such row exists).
 */
var KM_FSM_TRANSITIONS = [
  { id: 'M01', from: 'normal', event: 'select-node', to: 'normal', reason: 'select' },
  { id: 'M02', from: 'normal', event: 'select-blank', to: 'normal', reason: 'clear-select' },
  { id: 'M03', from: 'normal', event: 'select-toggle', to: 'normal', reason: 'select-toggle' },
  { id: 'M04', from: 'normal', event: 'type-char', to: 'textedit', reason: 'typing' },
  { id: 'M05', from: 'normal', event: 'edit-shortcut', to: 'textedit', reason: 'shortcut-handle' },
  { id: 'M06', from: 'normal', event: 'dblclick-node', to: 'textedit', reason: 'dblclick' },
  // M07 is COMMIT-EXIT after the 2026-12-26 correction (see KM_SHELL_KEYMAP and
  // `kmEditCommitSequence`): Enter in the editor commits and returns to the
  // selected state. It never creates a node — creating one is `normal::Enter`.
  { id: 'M07', from: 'textedit', event: 'commit-enter', to: 'normal', reason: 'input-commit' },
  { id: 'M08', from: 'textedit', event: 'cancel-esc', to: 'normal', reason: 'input-cancel' },
  { id: 'M09', from: 'textedit', event: 'swallow-tab', to: 'textedit', reason: 'tab-swallowed' },
  { id: 'M10', from: 'textedit', event: 'commit-blur', to: 'normal', reason: 'input-commit' },
  { id: 'M11', from: 'textedit', event: 'commit-outside', to: 'normal', reason: 'input-commit' },
  { id: 'M12', from: 'textedit', event: 'soft-newline', to: 'textedit', reason: 'shift-enter' },
  { id: 'M13', from: 'normal', event: 'drag-start', to: 'drag', reason: 'user-drag' },
  { id: 'M14', from: 'drag', event: 'drag-end', to: 'normal', reason: 'drag-finish' },
  { id: 'M15', from: 'normal', event: 'hotbox-open', to: 'hotbox', reason: 'space-trigger' },
  { id: 'M16', from: 'hotbox', event: 'hotbox-key', to: 'hotbox', reason: 'hotbox-dispatch' },
  { id: 'M17', from: 'hotbox', event: 'wheel', to: 'normal', reason: 'mousemove-blur' },
  { id: 'M18', from: 'normal', event: 'content-menu', to: 'hotbox', reason: 'content-menu' },
  { id: 'M19', from: '*', event: 'readonly', to: '*', reason: 'readonly', flag: 'readonly' },
  // R01 tail: "插入后直接进入文字编辑" — the editor opens on the node a create
  // command just produced, so the state is normal → textedit like F2/dblclick.
  { id: 'M20', from: 'normal', event: 'open-editor', to: 'textedit', reason: 'edit-open' },
  // §6.3 priority 2/3: closing a layer. M21 is the "any key → idle" path of M16
  // collapsed into its end state (also used by Esc and by running an item).
  // M22 keeps the same shape for a dialog; nothing enters `modal` yet, which is
  // why its flag is not observable either way.
  { id: 'M21', from: 'hotbox', event: 'hotbox-idle', to: 'normal', reason: 'hotbox-idle' },
  { id: 'M22', from: 'modal', event: 'modal-close', to: 'normal', reason: 'modal-close' },
  /*
   * M23–M25 (M4): the ring's SUB-PAGES.
   *
   * The reference product's hotbox registers `state("main")`, `state("priority")`
   * and `state("progress")`, and its 返回 button jumps `"back"` (live bundle
   * @890193 / @890745 / @890350). A sub-page is therefore a place INSIDE the
   * ring, not a second state machine: the page rides on the `hotbox` state as a
   * data field. `page` on the row says which page a transition enters; leaving
   * `hotbox` always lands back on `main`.
   */
  { id: 'M23', from: 'hotbox', event: 'hotbox-page-priority', to: 'hotbox', reason: 'hotbox-page', page: 'priority' },
  { id: 'M24', from: 'hotbox', event: 'hotbox-page-progress', to: 'hotbox', reason: 'hotbox-page', page: 'progress' },
  { id: 'M25', from: 'hotbox', event: 'hotbox-page-back', to: 'hotbox', reason: 'hotbox-back', page: 'main' },
]

/** Shell drag threshold (§5.1: the shell switches to `drag` at 20px). */
var KM_DRAG_THRESHOLD_PX = 20

/**
 * The engine's own drag threshold (vendor dragtree, 10px) is NOT re-implemented:
 * the two thresholds coexist by design — the tree starts following at 10px, the
 * shell suppresses keys/menus at 20px (§5.1).
 */

/** IME: how long after `compositionend` a trailing Esc/Enter still counts as composing. */
var KM_COMPOSE_LOCK_MS = 50

/**
 * Spec §6.3 row "仅选中节点 ⇒ 无动作": Esc must NOT clear the selection.
 * Kept as a named constant so the decision is visible and testable rather than
 * implicit; switching it on would contradict §6.3 and is a spec change.
 */
var KM_ESCAPE_CLEARS_SELECTION = false

/**
 * Keys the SHELL owns, keyed by `state::chord` (the §2 route syntax).
 *
 * `Ctrl` also matches Cmd: `kmKeyChord` folds Meta into Ctrl, which is exactly
 * the `Ctrl/Cmd` notation of the spec. Arrow keys are named `Left/Right/Up/Down`
 * (see `KM_KEY_TOKENS`) so the table reads like the spec.
 *
 * Values are shell actions:
 *   save | export-km | import-km | undo | redo | edit | escape | help |
 *   block | clip-keep | search-open |
 *   append-sibling                                          (normal only) |
 *   view-move:left|right|up|down | view-camera |
 *   cancel-edit | commit-edit | soft-newline | swallow-key   (textedit only)
 *   hotbox-open | hotbox-close | hotbox-run | hotbox-prev | hotbox-next |
 *   hotbox-back | hotbox-page:priority|progress | hotbox-remove |
 *   hotbox-sector:left|right|up|down |
 *   hotbox-digit:0…9                                         (hotbox only)
 *   nav-move:left|right|up|down                              (normal/readonly)
 */
var KM_SHELL_KEYMAP = {
  // §2.8 / §2.7 / G7 — the keys we claim.
  'normal::Ctrl+S': 'save',
  // M4 §5: the document-level transfer keys. `Ctrl+Shift+S` is "export .km"
  // (the reference's "另存为" slot, §2.8 R43); `Ctrl+O` opens the import picker.
  // `Alt+O` is the same action as a fallback: the host may already own Ctrl+O.
  'normal::Ctrl+Shift+S': 'export-km',
  'normal::Ctrl+O': 'import-km',
  'normal::Alt+O': 'import-km',
  'normal::Ctrl+Z': 'undo',
  'normal::Ctrl+Shift+Z': 'redo',
  'normal::Ctrl+Y': 'redo',
  'normal::F2': 'edit',
  'normal::Escape': 'escape',
  'normal::Ctrl+/': 'help',

  /*
   * M8 — Ctrl+F opens the canvas search bar.
   *
   * The route is claimed only on this controller, and this controller's keydown
   * listener lives on the CANVAS HOST (see `attach`). So the chord is ours only
   * while the canvas has the keyboard: a Ctrl+F typed into a text field, a
   * toolbar input or the host's own UI never reaches this table at all, and the
   * browser's find dialog is suppressed (`blockEvent`) only inside the drawing
   * area. `Ctrl+Shift+F` is deliberately NOT claimed — it is the host's.
   */
  'normal::Ctrl+F': 'search-open',

  // §2.7 R32 / §6.2 M15 — Space opens the ring at the selected node. Claiming it
  // is what keeps the key away from the engine receiver (which would
  // `preventDefault()` it) and stops a scrollable sidebar from scrolling.
  'normal::Space': 'hotbox-open',

  // §8.3 / §10.1 G4 — the clipboard chords. `clip-keep` means
  // "stopPropagation only, NEVER preventDefault": the browser must still run the
  // default action, because the default action is what raises `copy`/`cut`/
  // `paste` for ./clipboard.js. See the header, hard rule 5.
  'normal::Ctrl+C': 'clip-keep',
  'normal::Ctrl+X': 'clip-keep',
  'normal::Ctrl+V': 'clip-keep',

  // §2.6 R28/R29 — view keys (G6). `textedit` deliberately has none.
  'normal::Ctrl+Left': 'view-move:left',
  'normal::Ctrl+Right': 'view-move:right',
  'normal::Ctrl+Up': 'view-move:up',
  'normal::Ctrl+Down': 'view-move:down',
  'normal::Ctrl+Enter': 'view-camera',

  /*
   * M9 — THE CANVAS ARROWS (Q-004 nav-cost-model.md).
   *
   * In `normal` the four bare arrow keys no longer reach the engine's
   * `KeyboardModule` (vendor @b[51]); they run the shell's cost model over the
   * document's visible nodes (`canvasNav` in the controller, `navCost` in
   * ./nav-cost.js — the SAME function the ring uses). The kernel's own rule
   * stays reachable through `KM_NAV_SHELL_MODEL = false`, which disables exactly
   * these rows (see `kmShellActionAvailable`).
   *
   * `readonly` is a FLAG on this FSM, not a state (see the file header), so the
   * `readonly::` aliases below are the read-only half of the same binding: while
   * the engine reports read-only, navigation must still work. They shadow the
   * `normal::` rows only when `fsm.readonly()` is true (`kmChordOwner`).
   *
   * ⛔ `Ctrl+arrow` is deliberately absent: it stays the engine's view pan
   * (`view-move:*` just above). A different chord cannot shadow it, and the
   * canvas navigation never claims it.
   */
  'normal::Left': 'nav-move:left',
  'normal::Right': 'nav-move:right',
  'normal::Up': 'nav-move:up',
  'normal::Down': 'nav-move:down',
  'readonly::Left': 'nav-move:left',
  'readonly::Right': 'nav-move:right',
  'readonly::Up': 'nav-move:up',
  'readonly::Down': 'nav-move:down',

  /*
   * SEMANTICS CORRECTION (user measured on naotu.baidu.com, 2026-12-26):
   *   · Enter in the TEXT EDITOR commits and exits — it does NOT create a node;
   *   · Enter on a SELECTED node creates a sibling and opens the editor on it.
   * So the create action belongs to `normal::Enter` and only to it. Claiming the
   * key here (instead of leaving it to the engine's own `normal::Enter`) keeps
   * the whole motion — create, then edit — in one place, and makes the double
   * action impossible: `textedit::Enter` can no longer reach `appendsiblingnode`.
   */
  'normal::Enter': 'append-sibling',

  // §4.1/§4.2/§6.2 — the ring menu's own keys (M16 "任意键交给热盒派发").
  // `Space` runs the highlighted item as well, so Space-then-Space needs no
  // aiming; `Tab`/`Shift+Tab` never move DOM focus while the ring is open.
  //
  // M4: `Esc` is page-aware. On the main page it closes (M21); inside a
  // sub-page it is the reference's `返回` button (M25) and goes back to main.
  'hotbox::Escape': 'hotbox-back',
  'hotbox::Enter': 'hotbox-run',
  'hotbox::Space': 'hotbox-run',
  /*
   * M7 (P0) — the arrows are DIRECTIONAL again, not sequential. M8 keeps that
   * and replaces the rule inside each direction with one cost function.
   *
   * The user's ruling, verbatim: 「上下左右，就是上边 90°、下边 90°、左边 90°、
   * 右边 90°，各自扇形里找一个离它最近的；应该按现实拓扑决定往哪走，而不是给定
   * 顺序转圈。」 So each arrow now runs `hotbox-sector:<direction>` — the measured
   * button that minimises `kmHotboxAngleCost` (`hypot / cos(θ)^POWER`, see
   * ./hotbox.js) — and an empty candidate set does nothing. M8's own rulings
   * killed the two-level split (「一个标准函数，不要 if-else 换挡」) and the 45°
   * gate (「不能完全拒绝方向不对而距离很近的；尤其只有一个的时候」).
   *
   * `Tab` / `Shift+Tab` keep the old linear motion on purpose: they are the
   * accessibility path ("everything reachable from the keyboard, in order"), and
   * a linear walk is what a screen-reader user expects from Tab. One key family,
   * one meaning, no overlap.
   */
  'hotbox::Left': 'hotbox-sector:left',
  'hotbox::Up': 'hotbox-sector:up',
  'hotbox::Right': 'hotbox-sector:right',
  'hotbox::Down': 'hotbox-sector:down',
  'hotbox::Tab': 'hotbox-next',
  'hotbox::Shift+Tab': 'hotbox-prev',
  // M4: `P` / `G` open the reference's two sub-rings (live @890093 / @890646).
  // They are bound on the `hotbox` state, not on a page, so the action itself
  // decides that they only mean something on the main page.
  'hotbox::P': 'hotbox-page:priority',
  'hotbox::G': 'hotbox-page:progress',
  // `Del` is the sub-pages' 移除 centre key AND the main ring's 删除 key
  // (`Delete|Backspace`, live @889068) — one action, page-aware.
  'hotbox::Del': 'hotbox-remove',
  'hotbox::Backspace': 'hotbox-remove',
  // Digit = direct activation. On the main page the digit is the ring position
  // (its number is printed on the button, which is what makes the menu fully
  // keyboard-operable); inside a sub-page the digit is the VALUE to take, which
  // is the reference's own `key:b` mapping (P1…P9 / G0…G8).
  'hotbox::0': 'hotbox-digit:0',
  'hotbox::1': 'hotbox-digit:1',
  'hotbox::2': 'hotbox-digit:2',
  'hotbox::3': 'hotbox-digit:3',
  'hotbox::4': 'hotbox-digit:4',
  'hotbox::5': 'hotbox-digit:5',
  'hotbox::6': 'hotbox-digit:6',
  'hotbox::7': 'hotbox-digit:7',
  'hotbox::8': 'hotbox-digit:8',
  'hotbox::9': 'hotbox-digit:9',

  // §6.2 M07–M12 — edit-mode routing, evaluated by ./inline-edit.js through
  // `kmTextEditIntent` so the table stays the single source of truth.
  // `textedit::Enter` = COMMIT-EXIT (M07), never "commit + create".
  'textedit::Escape': 'cancel-edit',
  'textedit::Enter': 'commit-edit',
  'textedit::Shift+Enter': 'soft-newline',
  'textedit::Tab': 'swallow-key',
  'textedit::Shift+Tab': 'swallow-key',
  // §10.2 A12: the engine binds `Ctrl+Shift+L` with no state prefix, so it
  // fires while typing. The shell blocks it outside `normal`.
  'textedit::Ctrl+Shift+L': 'block',
}

/**
 * Keys the ENGINE owns, per spec §2 (and the vendor shortcut table @78944 +
 * the module `*.keydown` handlers). Used for two things only:
 *   · `kmChordOwner` answers "who gets this key in `normal`" (assertable),
 *   · the help panel documents them.
 * They are never re-dispatched by the shell: in `normal` the key reaches the
 * engine's own `.km-receiver` untouched.
 *
 * EXCEPTION (2026-12-26 correction): `Enter` is listed here for documentation,
 * but the shell CLAIMS `normal::Enter` (`KM_SHELL_KEYMAP` → `append-sibling`)
 * because the same key must mean "create a sibling and edit it" while the
 * editor's Enter means "commit and exit". The shell runs the engine's own
 * `appendsiblingnode` command, so the behaviour is unchanged.
 */
var KM_ENGINE_KEYMAP = {
  Enter: 'appendsiblingnode',
  Tab: 'appendchildnode',
  Insert: 'appendchildnode',
  'Shift+Tab': 'appendparentnode',
  'Shift+Insert': 'appendparentnode',
  Del: 'removenode',
  Backspace: 'removenode',
  Left: 'keynav',
  Right: 'keynav',
  Up: 'keynav',
  Down: 'keynav',
  'Ctrl+A': 'selectall',
  'Alt+Up': 'arrangeup',
  'Alt+Down': 'arrangedown',
  '/': 'expand/collapse',
  'Alt+`': 'expandtolevel(9999)',
  'Alt+1': 'expandtolevel(1)',
  'Alt+2': 'expandtolevel(2)',
  'Alt+3': 'expandtolevel(3)',
  'Alt+4': 'expandtolevel(4)',
  'Alt+5': 'expandtolevel(5)',
  'Ctrl+B': 'bold',
  'Ctrl+I': 'italic',
  'Ctrl+=': 'zoomin',
  'Ctrl+Shift+=': 'zoomin',
  'Ctrl+-': 'zoomout',
  'Ctrl+Shift+L': 'resetlayout',
}

/** `KeyboardEvent.key` → the token used in the route tables. */
var KM_KEY_TOKENS = {
  Escape: 'Escape',
  Esc: 'Escape',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Del',
  Del: 'Del',
  Insert: 'Insert',
  ' ': 'Space',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  Left: 'Left',
  Right: 'Right',
  Up: 'Up',
  Down: 'Down',
}

/** Legacy `keyCode` fallbacks, for engines/tests that send no `key`. */
var KM_KEY_CODES = {
  27: 'Escape',
  13: 'Enter',
  9: 'Tab',
  8: 'Backspace',
  46: 'Del',
  45: 'Insert',
  113: 'F2',
  37: 'Left',
  38: 'Up',
  39: 'Right',
  40: 'Down',
  32: 'Space',
  191: '/',
  // M4: P / G open the ring's sub-pages; the digit row covers both the main
  // page's ring positions and the sub-pages' values, so the whole 0–9 row is
  // mapped (a keyCode-only event must reach the same decision as `key`).
  80: 'P',
  71: 'G',
  48: '0',
  49: '1',
  50: '2',
  51: '3',
  52: '4',
  53: '5',
  54: '6',
  55: '7',
  56: '8',
  57: '9',
}

/**
 * Bare modifier keydowns. They are never a command and never a reason to close
 * the ring: Chrome sends one for every Shift/Ctrl press, and closing on it would
 * make the menu unusable the moment a capital letter is typed nearby.
 */
var KM_MODIFIER_TOKENS = ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'OS', 'AltGraph']

/** One key as the route token (`Left`, `F2`, `/`, `A`). */
function kmKeyToken(event) {
  if (!event) return ''
  var key = typeof event.key === 'string' ? event.key : ''
  if (key !== '' && key !== 'Unidentified' && key !== 'Process') {
    if (Object.prototype.hasOwnProperty.call(KM_KEY_TOKENS, key)) return KM_KEY_TOKENS[key]
    if (key.length === 1) return /[a-z]/i.test(key) ? key.toUpperCase() : key
    return key
  }
  var code = typeof event.keyCode === 'number' ? event.keyCode : 0
  return Object.prototype.hasOwnProperty.call(KM_KEY_CODES, code) ? KM_KEY_CODES[code] : ''
}

/**
 * One key as a route chord: `Ctrl+Shift+Z`, `Alt+Up`, `Shift+Tab`, `F2`.
 * Meta (Cmd) folds into `Ctrl`, matching the `Ctrl/Cmd` notation of the spec.
 */
function kmKeyChord(event) {
  if (!event) return ''
  var token = kmKeyToken(event)
  if (token === '') return ''
  var parts = []
  if (event.ctrlKey === true || event.metaKey === true) parts.push('Ctrl')
  if (event.altKey === true) parts.push('Alt')
  if (event.shiftKey === true) parts.push('Shift')
  parts.push(token)
  return parts.join('+')
}

/**
 * Is one route row live? ONE predicate, so a rollback switch can never be
 * honoured by some call sites and not by others.
 *
 * `nav-move:*` is the only conditional family (M9): `KM_NAV_SHELL_MODEL = false`
 * disables exactly those rows, which is what makes the canvas arrows fall back
 * to the engine's own `KeyboardModule` — still listed in `KM_ENGINE_KEYMAP`, so
 * `kmChordOwner` answers `'engine'`, the event is neither consumed nor
 * `preventDefault()`ed, and the pre-M9 behaviour is restored byte for byte (E5).
 *
 * @param {string} action - a `KM_SHELL_KEYMAP` value.
 * @returns {boolean}
 */
function kmShellActionAvailable(action) {
  if (typeof action !== 'string') return false
  if (action.indexOf('nav-move:') === 0) {
    // `typeof` on an undeclared name is safe: this file stays loadable without
    // ./nav-cost.js (older harnesses), and a missing model means "not ours".
    return typeof kmNavModelEnabled === 'function' ? kmNavModelEnabled() === true : false
  }
  return true
}

/**
 * Resolve one chord for one state: the shell's action, `'engine'`, or null.
 *
 * @param {string} state - one of `KM_FSM_STATES`.
 * @param {string} chord - from `kmKeyChord`.
 * @param {boolean} [readonly] - the FSM's read-only FLAG. When it is set, the
 *   `readonly::` family is consulted first (M9: the canvas arrows work in
 *   read-only too), then the state's own row.
 * @returns {string|null}
 */
function kmChordOwner(state, chord, readonly) {
  if (!chord) return null
  var shell = null
  if (readonly === true) {
    var alias = KM_SHELL_KEYMAP['readonly::' + chord]
    if (alias && kmShellActionAvailable(alias)) shell = alias
  }
  if (!shell) {
    var own = KM_SHELL_KEYMAP[state + '::' + chord]
    if (own && kmShellActionAvailable(own)) shell = own
  }
  if (shell) return shell
  // The engine's own table is only consulted in `normal`: everything it binds
  // is `normal::`-prefixed except `Ctrl+Shift+L`, which we take over explicitly.
  if (state === 'normal' && Object.prototype.hasOwnProperty.call(KM_ENGINE_KEYMAP, chord)) return 'engine'
  return null
}

/** True when the chord is one the shell must keep away from the engine. */
function kmIsEngineChord(chord) {
  return Object.prototype.hasOwnProperty.call(KM_ENGINE_KEYMAP, chord)
}

/**
 * Create the five-state machine.
 *
 * @param {object} [options]
 * @param {string} [options.state] - initial state (tests only).
 * @param {boolean} [options.allowUnavailable] - let `available:false` rows run
 *   (tests only; the product never does this).
 * @returns {object} fsm: `state/can/owner/canGo/go/setReadonly/history/
 *   lastTransition/onTransition/reset`.
 */
function createKmFsm(options) {
  var settings = options || {}
  var current = KM_FSM_STATES.indexOf(settings.state) >= 0 ? settings.state : 'normal'
  /*
   * M4: which page of the ring is showing. It is a FIELD of the `hotbox` state
   * (not a state of its own — see the M23–M25 rows), and it can only be
   * anything but `main` while `current === 'hotbox'`. `go()` keeps the two in
   * step from the row's own `page`, so the decision stays in the DATA table.
   */
  var page = 'main'
  var readonly = settings.readonly === true
  var allowUnavailable = settings.allowUnavailable === true
  var listeners = []
  var history = []
  var refused = []

  function findTransition(from, event) {
    for (var i = 0; i < KM_FSM_TRANSITIONS.length; i += 1) {
      var row = KM_FSM_TRANSITIONS[i]
      if (row.flag) continue
      if (row.event !== event) continue
      if (row.from !== from && row.from !== '*') continue
      return row
    }
    return null
  }

  function record(entry) {
    history.push(entry)
    for (var i = 0; i < listeners.length; i += 1) {
      try {
        listeners[i](entry)
      } catch (error) {
        // A listener must never break a transition.
      }
    }
  }

  var api = {
    states: KM_FSM_STATES.slice(),

    /** The current state. */
    state: function () {
      return current
    },

    /** True while the engine reports `readonly` (M19 is a flag, not a state). */
    readonly: function () {
      return readonly
    },

    /** Which ring page is showing (`main` | `priority` | `progress`). */
    page: function () {
      return page
    },

    /** Is this chord routable at all in the current state? */
    can: function (chord) {
      return kmChordOwner(current, chord, readonly) !== null
    },

    /** Who gets this chord in the current state (`engine` / an action / null). */
    owner: function (chord) {
      return kmChordOwner(current, chord, readonly)
    },

    /** Would this event migrate somewhere (or is it a self-transition)? */
    canGo: function (event) {
      var row = findTransition(current, event)
      if (!row) return false
      return row.available !== false || allowUnavailable
    },

    /**
     * Apply one migration.
     * @param {string} event - a §6.2 event name (`drag-start`, `commit-enter`, …).
     * @param {string} [reason] - overrides the row's spec reason.
     * @returns {boolean} whether the state machine moved.
     */
    go: function (event, reason) {
      var row = findTransition(current, event)
      if (!row) {
        refused.push({ from: current, event: String(event), why: 'no-transition' })
        return false
      }
      if (row.available === false && !allowUnavailable) {
        refused.push({ from: current, event: String(event), why: 'unavailable' })
        return false
      }
      var from = current
      current = row.to === '*' ? current : row.to
      /*
       * A row that names a page enters that page; every row that leaves the
       * ring (`hotbox-idle`, `wheel`, `hotbox-run`, …) resets to `main`, so a
       * reopened ring can never come back on a sub-page.
       */
      if (typeof row.page === 'string') page = row.page
      else if (current !== 'hotbox') page = 'main'
      record({
        id: row.id,
        from: from,
        to: current,
        event: String(event),
        reason: typeof reason === 'string' && reason !== '' ? reason : row.reason,
        page: page,
      })
      return true
    },

    /** M19: the readonly flag, recorded like a transition so it can be asserted. */
    setReadonly: function (on) {
      var next = on === true
      if (next === readonly) return false
      readonly = next
      record({ id: 'M19', from: current, to: current, event: 'readonly', reason: 'readonly' })
      return true
    },

    /** Every accepted migration, oldest first (a fresh copy). */
    history: function () {
      return history.slice()
    },

    /** Every refused migration attempt — used to prove the guards hold. */
    refusals: function () {
      return refused.slice()
    },

    /** The newest migration, or null. */
    lastTransition: function () {
      return history.length ? history[history.length - 1] : null
    },

    /**
     * Subscribe to migrations.
     * @param {Function} listener - receives `{id,from,to,event,reason}`.
     * @returns {Function} unsubscribe.
     */
    onTransition: function (listener) {
      if (typeof listener !== 'function') return function () {}
      listeners.push(listener)
      return function () {
        for (var i = listeners.length - 1; i >= 0; i -= 1) if (listeners[i] === listener) listeners.splice(i, 1)
      }
    },

    /** Back to `normal`, with a cleared history (tests / reloads). */
    reset: function () {
      current = 'normal'
      page = 'main'
      readonly = false
      history.length = 0
      refused.length = 0
      return api
    },
  }

  return api
}

/**
 * The text-edit key router (spec §6.2 M07–M12, §7.2, §7.3).
 *
 * This is the `textedit::` half of the single entry point: ./inline-edit.js
 * asks, the table answers, and the DOM action is only the interpretation of the
 * answer. Keeping the decision pure is what makes A4/A5/A6/A12 assertable.
 *
 * @param {object} input - `{key, keyCode, shiftKey, ctrlKey, metaKey, altKey,
 *   composing, escapeLocked}`. `composing` is the live composition flag;
 *   `escapeLocked` additionally covers the short window right after
 *   `compositionend`, where the closing Esc must not cancel the edit (§7.3).
 * @returns {string} one of
 *   `cancel-edit` | `commit-edit` | `soft-newline` | `swallow-key` | `passthrough`.
 */
function kmTextEditIntent(input) {
  var event = input || {}
  var chord = kmKeyChord(event)
  if (chord === '') return 'passthrough'
  var action = KM_SHELL_KEYMAP['textedit::' + chord]
  if (action === undefined) return 'passthrough'
  // While the IME is composing, nothing is a command: the composition owns the
  // key. Esc closes the candidate window, Enter picks a candidate (§7.3, A5).
  if (event.composing === true) return 'swallow-key'
  // The lock only has to protect Esc: it is the key the IME and the editor both
  // want, and it arrives right after `compositionend`.
  if (action === 'cancel-edit' && event.escapeLocked === true) return 'swallow-key'
  if (action === 'block') return 'swallow-key'
  return action
}

/**
 * Which steps one commit/cancel runs (spec M07 vs M10/M11).
 * @param {string} intent - from `kmTextEditIntent`.
 * @returns {string[]} `['commit-text']`, or `[]` for a cancel.
 *
 * SEMANTICS CORRECTION (user measured on naotu.baidu.com, 2026-12-26):
 * `Enter` in the editor = commit and exit. It does NOT create a sibling. The
 * old sequence was `['commit-text','append-sibling','edit-new-node']`, i.e. one
 * keystroke did two things — which is exactly what the user reported. Creating
 * a node is `normal::Enter` (`KM_SHELL_KEYMAP` → `append-sibling`), and it is
 * the only place a keystroke may create one.
 */
function kmEditCommitSequence(intent) {
  if (intent === 'commit-enter') return ['commit-text']
  if (intent === 'commit-blur' || intent === 'commit-outside') return ['commit-text']
  return []
}

/**
 * Run one commit against the engine: the text goes through the engine's `text`
 * command, which is what fires `contentchange` and therefore lands on the undo
 * stack. Every commit intent is commit-EXIT (§6.2 M07/M10/M11) — no node is
 * created here (see `kmEditCommitSequence`).
 *
 * @param {object} context - `{minder, fsm, node, intent, value, originalText,
 *   writeText, flushHistory}`. `originalText` is the value captured when the
 *   editor opened; when the caller does not pass it the node's current text is
 *   read instead (nothing is written on open, so they are the same).
 * @returns {{steps:string[], committed:boolean, text:string, previous:string}}
 */
function kmRunTextEditCommit(context) {
  var ctx = context || {}
  var minder = ctx.minder || null
  var fsm = ctx.fsm || null
  var node = ctx.node || null
  var intent = typeof ctx.intent === 'string' ? ctx.intent : 'commit-blur'
  var result = { steps: kmEditCommitSequence(intent), committed: false, text: '', previous: '' }

  if (intent === 'cancel-esc') {
    if (fsm) fsm.go('cancel-esc', 'input-cancel')
    return result
  }

  if (fsm) {
    if (intent === 'commit-enter') fsm.go('commit-enter', 'input-commit')
    else fsm.go('commit-blur', 'input-commit')
  }

  var next = ctx.value === undefined || ctx.value === null ? '' : String(ctx.value)
  result.text = next
  if (!minder || !node) return result

  var previous = ''
  if (typeof ctx.originalText === 'string') {
    previous = ctx.originalText
  } else {
    try {
      previous = typeof node.getText === 'function' && node.getText() !== null ? String(node.getText()) : ''
    } catch (error) {
      previous = ''
    }
  }
  result.previous = previous

  if (next !== previous) {
    var wrote = false
    if (typeof ctx.writeText === 'function') {
      try {
        ctx.writeText(node, next)
        wrote = true
      } catch (error) {
        wrote = false
      }
    } else {
      // `text` answers the current selection, so the edited node is selected first.
      try {
        if (typeof minder.select === 'function') minder.select(node, true)
      } catch (error) {
        // selecting is best-effort; `text` then falls back to the selection
      }
      try {
        if (typeof minder.execCommand === 'function') minder.execCommand('text', next)
        wrote = true
      } catch (error) {
        // a refusing engine leaves the text unchanged; the caller keeps its draft
      }
    }
    result.committed = wrote
    if (typeof ctx.flushHistory === 'function') {
      try {
        ctx.flushHistory()
      } catch (error) {
        // ignore
      }
    }
  }

  return result
}

/**
 * Give the engine the size its `move` command dereferences.
 *
 * WHY: vendor `MoveCommand` reads `a._lastClientSize.height/2` with no guard,
 * and the only code that ever assigns that field is the `paperrender
 * finishInitHook` — a hook that does NOT run in this dist (the same init-hook
 * ordering problem that stops `_initKeyReceiver`, see NOTES-M1d §3.1). So
 * `Ctrl+arrows` would throw on the first press. Seeding the field once (and
 * keeping it on every view move) restores the engine's own path without
 * touching the vendored bytes.
 *
 * @param {object} minder
 * @param {object} [element] - fallback measurement source (the container).
 * @param {boolean} [force] - re-measure even when the field is already set, so a
 *   container that was resized keeps the engine's numbers honest.
 * @returns {{width:number,height:number}|null} the size now in the field.
 */
function kmSeedClientSize(minder, element, force) {
  if (!minder) return null
  var existing = null
  try {
    existing = minder._lastClientSize || null
  } catch (error) {
    existing = null
  }
  if (force !== true && existing && isFinite(existing.width) && isFinite(existing.height)) return existing
  var target = null
  try {
    target = typeof minder.getRenderTarget === 'function' ? minder.getRenderTarget() : null
  } catch (error) {
    target = null
  }
  if (!target) target = element || null
  if (!target) return null
  var width = typeof target.clientWidth === 'number' ? target.clientWidth : 0
  var height = typeof target.clientHeight === 'number' ? target.clientHeight : 0
  if (!width || !height) return null
  var size = { width: width, height: height }
  try {
    minder._lastClientSize = size
  } catch (error) {
    return null
  }
  return size
}

/** One node from the engine, or null (never throws). */
function kmSafeSelectedNode(minder) {
  if (!minder) return null
  try {
    return typeof minder.getSelectedNode === 'function' ? minder.getSelectedNode() : null
  } catch (error) {
    return null
  }
}

/** The engine's status string, or '' when unavailable. */
function kmEngineStatus(minder) {
  if (!minder) return ''
  try {
    return typeof minder.getStatus === 'function' ? String(minder.getStatus()) : ''
  } catch (error) {
    return ''
  }
}

/** True for a DOM node that owns its keystrokes (toolbar fields, the editor). */
function kmIsTextEntryNode(node) {
  if (!node || typeof node !== 'object') return false
  var tag = typeof node.tagName === 'string' ? node.tagName.toUpperCase() : ''
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') return true
  return node.isContentEditable === true
}

/** True for the engine's hidden `.km-receiver` input (canvas input, not a field). */
function kmIsEngineReceiverNode(node) {
  if (!node) return false
  var className = node.className
  var text = typeof className === 'string'
    ? className
    : (className && typeof className.baseVal === 'string' ? className.baseVal : '')
  return text.split(/\s+/).indexOf('km-receiver') >= 0
}

/**
 * Build the interaction controller for one mounted editor.
 *
 * Every listener is installed on the container or on `window` from inside a
 * mounted editor, so ./lifecycle.js captures and removes it: the "0 / 0
 * listeners after unmount" baseline of M1d must not regress.
 *
 * @param {object} options
 * @param {object} options.host - the container the engine renders into.
 * @param {object} options.minder - the live Minder instance.
 * @param {object} [options.fsm] - defaults to a fresh `createKmFsm()`.
 * @param {object} options.actions - the shell's capabilities:
 *   `{save, undo, redo, openEditor(node,text,fsmEvent), cancelEditor(),
 *    commitEditor(intent), canEdit(), toggleHelp(), closeLayer(), afterView(),
 *    hotboxItems(page), setHotboxPage({page,items,index}), openHotbox(anchor),
 *    closeHotbox(refocus), hotboxHighlight(index), hotboxActivate(id),
 *    hotboxRefuse(id), hotboxValue({command,value}),
 *    exportKm(), importKm()}`.
 * @returns {object} controller: `attach/detach/fsm/stats/isComposing/
 *   enterText/canEdit/hotboxMove/hotboxActivate/hotboxHighlight/hotboxClose`.
 */
function createKmController(options) {
  var settings = options || {}
  var host = settings.host || null
  var minder = settings.minder || null
  var fsm = settings.fsm || createKmFsm()
  var actions = settings.actions || {}
  var win = typeof window === 'undefined' ? null : window
  /**
   * The document, when there is one. The `contextmenu` gate is registered on
   * BOTH the canvas host and the document (M6, P1), because the two failure
   * modes have different shapes: a listener that got detached, and a right click
   * whose target is not inside the host (the ring, the note drawer, a future
   * overlay). A capture listener on the document sees both.
   */
  var doc = null
  try {
    if (settings.document) doc = settings.document
    else if (win && win.document) doc = win.document
    else if (typeof document !== 'undefined') doc = document
  } catch (error) {
    doc = null
  }

  /** Press/release bookkeeping for the §4.4 gates. */
  var gesture = null
  /** IME: set on `compositionstart`, cleared (after a short lock) on `compositionend`. */
  var composing = false
  var composingReleasedAt = 0
  var attached = false
  var releaseTimer = null
  /**
   * The open ring as the controller sees it: `{items, index}` or null.
   * The highlight index lives HERE (not in React) because arrow keys and the
   * pointer both move it, and a keyboard-driven menu must not depend on state
   * that lands asynchronously.
   */
  var hotboxView = null

  var stats = {
    contextmenuBlocked: 0,
    engineKeysBlocked: 0,
    hotboxRequests: 0,
    hotboxOpens: 0,
    hotboxRuns: 0,
    hotboxRefusals: 0,
    hotboxPages: 0,
    hotboxBacks: 0,
    hotboxValues: [],
    // M7: the sector search's own two counters — a move that found a target,
    // and a key press whose sector was empty (which is NOT an error).
    hotboxSectors: [],
    hotboxSectorMisses: 0,
    /*
     * M9: the canvas arrows' own record. `navMoves` keeps one row per move
     * (`{direction, from, to, cost, relation}`) so the cost model can be
     * asserted end-to-end without re-reading the engine, and `navMisses` counts
     * the presses whose direction was empty — which is a legal outcome, not an
     * error.
     */
    navMoves: [],
    navMisses: 0,
    clipboardKeysPassed: 0,
    engineKeysSeen: 0,
    shellActions: [],
    viewMoves: [],
    lastGesture: null,
  }

  /** The container's own add/remove, so the lifecycle shim records both. */
  function on(target, type, handler, capture) {
    if (!target || typeof target.addEventListener !== 'function') return
    try {
      target.addEventListener(type, handler, capture === true)
    } catch (error) {
      // a refusing target simply gets no listener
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

  function isComposing() {
    return composing === true
  }

  /**
   * Esc arrives right after `compositionend`; for that short window it still
   * belongs to the IME, so it must not cancel the edit (§7.3, gate A5).
   */
  function isEscapeLocked() {
    if (composing) return true
    if (composingReleasedAt === 0) return false
    return Date.now() - composingReleasedAt < KM_COMPOSE_LOCK_MS
  }

  function canEdit() {
    if (typeof actions.canEdit === 'function') {
      try {
        return actions.canEdit() === true
      } catch (error) {
        return false
      }
    }
    return false
  }

  function requestHotbox(event) {
    stats.hotboxRequests += 1
    // §4.1 ⑥: no selection, no menu. Checked here so the caller's gates stay
    // about *positions*, not about what is selected.
    if (!kmSafeSelectedNode(minder)) return false
    var anchor = null
    if (event && typeof event.clientX === 'number' && typeof event.clientY === 'number') {
      anchor = { clientX: event.clientX, clientY: event.clientY }
    }
    if (!hotboxOpen(anchor)) return false
    if (!fsm.go('content-menu', 'content-menu')) {
      hotboxCloseView(false)
      return false
    }
    stats.hotboxOpens += 1
    return true
  }

  /** Call one of the shell's hotbox capabilities, swallowing a broken one. */
  function callAction(name, argument) {
    if (typeof actions[name] !== 'function') return undefined
    try {
      return actions[name](argument)
    } catch (error) {
      return undefined
    }
  }

  /** The ring's item list for one page and the CURRENT selection. */
  function readHotboxItems(page) {
    var list = callAction('hotboxItems', page)
    return Array.isArray(list) ? list : []
  }

  /** Index of one row in the open ring, or -1. */
  function findItemIndex(id) {
    if (!hotboxView) return -1
    for (var i = 0; i < hotboxView.items.length; i += 1) {
      if (hotboxView.items[i].id === id) return i
    }
    return -1
  }

  /** Index of the row that prints one ring digit, or -1 (main page only). */
  function findDigitIndex(digit) {
    if (!hotboxView) return -1
    for (var i = 0; i < hotboxView.items.length; i += 1) {
      if (hotboxView.items[i].digit !== '' && hotboxView.items[i].digit === digit) return i
    }
    return -1
  }

  /** First selectable item, so the ring never opens on a greyed button. */
  function firstEnabled(items) {
    for (var i = 0; i < items.length; i += 1) if (items[i].disabled !== true) return i
    return 0
  }

  /**
   * M7 (P0): adopt the rects the shell measured for the painted buttons.
   *
   * Called by the shell after `openHotbox` / a page change / a resize, once per
   * frame, and AGAIN for every new opening — the rects are never cached across
   * openings, because the next ring can open somewhere else on screen.
   *
   * The rects ARE the navigation model now: `hotboxSector` reads them directly,
   * so there is no intermediate "order" to keep in sync (M6's `order` field is
   * gone with the sequential walk it existed for).
   *
   * @param {Array<{left:number,top:number,width:number,height:number}|null>} rects
   *   one client rect per item, index-aligned with `hotboxView.items`.
   * @returns {number} how many rects were accepted, or -1 when nothing changed.
   */
  function hotboxMeasure(rects) {
    if (!hotboxView || !Array.isArray(rects)) return -1
    if (rects.length !== hotboxView.items.length) return -1
    var usable = 0
    var copy = []
    for (var i = 0; i < rects.length; i += 1) {
      var rect = rects[i]
      if (!rect || !isFinite(rect.left) || !isFinite(rect.top) || !(rect.width > 0) || !(rect.height > 0)) {
        copy.push(null)
        continue
      }
      copy.push({ left: rect.left, top: rect.top, width: rect.width, height: rect.height })
      usable += 1
    }
    if (usable < 2) return -1
    hotboxView.rects = copy
    hotboxView.measured = true
    return usable
  }

  /**
   * M7 (P0): one arrow key = the nearest item inside its 90° sector.
   *
   * ⛔ No fallback of any kind. If the rects are missing (the shell has not
   * measured this opening yet) or the sector is empty, the highlight does not
   * move: guessing a target from the synthetic layout would put the ring back
   * on the model geometry the user explicitly rejected, and walking the table
   * would be the "转圈" behaviour itself.
   *
   * @param {string} direction - `left` | `right` | `up` | `down`.
   * @returns {boolean} whether the highlight moved.
   */
  function hotboxSector(direction) {
    if (!hotboxView || hotboxView.items.length === 0) return false
    var rects = hotboxView.rects
    if (!Array.isArray(rects) || rects.length !== hotboxView.items.length) {
      stats.hotboxSectorMisses += 1
      return false
    }
    if (typeof kmHotboxSectorNeighbor !== 'function') {
      stats.hotboxSectorMisses += 1
      return false
    }
    var target = -1
    try {
      target = kmHotboxSectorNeighbor(hotboxView.items, rects, hotboxView.index, direction)
    } catch (error) {
      target = -1
    }
    if (!(target >= 0) || target === hotboxView.index) {
      // An empty sector: the key is consumed, the highlight stays put.
      stats.hotboxSectorMisses += 1
      return false
    }
    hotboxView.index = target
    stats.hotboxSectors.push(String(direction) + ':' + String(target))
    callAction('hotboxHighlight', target)
    return true
  }

  /**
   * The item the ring starts on: CENTRE first, then the ring, then the top row.
   *
   * This is the reference library's own rule (`l()` does
   * `D||q(B.center||B.ring[0]||B.top[0]||B.bottom[0])`), and it matters: on a
   * sub-page the centre slot is 移除, so "open the page and press Enter" runs
   * 移除 (clear), not the first value — which is what the reference does.
   */
  function preferredIndex(items) {
    var order = ['center', 'ring', 'top', 'bottom']
    for (var slot = 0; slot < order.length; slot += 1) {
      for (var i = 0; i < items.length; i += 1) {
        if (items[i].position === order[slot] && items[i].disabled !== true) return i
      }
    }
    return firstEnabled(items)
  }

  /**
   * Open the ring view and adopt its item list.
   * @param {object|null} anchor - `{clientX, clientY}` for a right click, null to
   *   centre the ring on the selected node (the Space path).
   * @returns {boolean} whether the view opened.
   */
  function hotboxOpen(anchor) {
    var items = readHotboxItems('main')
    if (items.length === 0) return false
    var index = preferredIndex(items)
    /*
     * `page` is the FSM's sub-page field (M23–M25) as the CONTROLLER sees it;
     * `returnIndex` remembers which main-page item opened the sub-page, so 返回
     * lands back on 优先级/进度 instead of on the first button.
     */
    hotboxView = {
      page: 'main',
      items: items,
      index: index,
      anchor: anchor || null,
      returnIndex: -1,
      // M7: the rects arrive from the shell one frame later (`hotboxMeasure`);
      // until then the arrow keys deliberately do nothing.
      rects: null,
      measured: false,
    }
    var opened = callAction('openHotbox', anchor) === true
    if (!opened) {
      hotboxView = null
      return false
    }
    callAction('hotboxHighlight', index)
    return true
  }

  /**
   * Swap the ring to one of the reference's sub-pages, in place (M23/M24).
   *
   * The ring does NOT close: the page is a place inside the ring. The anchor is
   * kept, so the sub-ring appears where the main ring was — the reference's
   * library jumps its sub-ring to the container centre (its `active(next,
   * position)` passes a POSITION STRING as a coordinate), which reads as a bug
   * worth not copying. See NOTES-M4 §3.
   *
   * @param {string} page - `priority` | `progress`.
   * @returns {boolean} whether the page changed.
   */
  function hotboxPageOpen(page) {
    if (fsm.state() !== 'hotbox' || !hotboxView) return false
    // P/G are main-page buttons; from a sub-page the same key is unbound and the
    // caller closes the ring (§6.2 M16).
    if (hotboxView.page !== 'main') return false
    if (page !== 'priority' && page !== 'progress') return false
    var items = readHotboxItems(page)
    if (items.length === 0) return false
    if (!fsm.go('hotbox-page-' + page, 'hotbox-page')) return false
    // 返回 goes back to the button that opened the page, which is the item whose
    // id is the page name (`priority` / `progress`).
    var returnIndex = findItemIndex(page)
    if (returnIndex < 0) returnIndex = hotboxView.index
    var index = preferredIndex(items)
    hotboxView = {
      page: page,
      items: items,
      index: index,
      anchor: hotboxView.anchor,
      returnIndex: returnIndex,
      // A new page paints new buttons: the previous page's rects are stale.
      rects: null,
      measured: false,
    }
    callAction('setHotboxPage', { page: page, items: items, index: index })
    stats.hotboxPages += 1
    return true
  }

  /** M25: 返回 — sub-page → main; on the main page Esc still closes (M21). */
  function hotboxBack() {
    if (fsm.state() !== 'hotbox' || !hotboxView) return false
    if (hotboxView.page === 'main') return hotboxClose('hotbox-idle')
    var items = readHotboxItems('main')
    if (items.length === 0) return hotboxClose('hotbox-idle')
    if (!fsm.go('hotbox-page-back', 'hotbox-back')) return false
    var index = hotboxView.returnIndex
    if (!(index >= 0 && index < items.length) || items[index].disabled === true) index = preferredIndex(items)
    hotboxView = {
      page: 'main',
      items: items,
      index: index,
      anchor: hotboxView.anchor,
      returnIndex: -1,
      rects: null,
      measured: false,
    }
    callAction('setHotboxPage', { page: 'main', items: items, index: index })
    stats.hotboxBacks += 1
    return true
  }

  /** Close the view (never touches the FSM: the caller owns the transition). */
  function hotboxCloseView(refocus) {
    hotboxView = null
    callAction('closeHotbox', refocus !== false)
  }

  /**
   * Move the highlight by `delta` in TABLE order, skipping greyed items.
   *
   * M7: this is now the TAB path only. Tab is the accessibility fallback — "walk
   * every item once, in a predictable order" — so it must be linear and
   * geometric-independent; the arrow keys no longer use it (they are the 90°
   * sector search in `hotboxSector`).
   */
  function hotboxMove(delta) {
    if (!hotboxView || hotboxView.items.length === 0) return false
    var total = hotboxView.items.length
    var cursor = hotboxView.index
    if (!(cursor >= 0 && cursor < total)) cursor = 0
    var next = hotboxView.index
    for (var step = 0; step < total; step += 1) {
      cursor = (cursor + delta + total) % total
      if (hotboxView.items[cursor].disabled !== true) {
        next = cursor
        break
      }
    }
    hotboxView.index = next
    callAction('hotboxHighlight', next)
    return true
  }

  /**
   * Run one item. The `hotbox` state is LEFT FIRST, because a command may open
   * the inline editor, which needs `normal` as its starting state (M20).
   * @param {number|null} index - a ring position, or null for the highlight.
   * @returns {boolean} whether an item was run (or refused).
   */
  function hotboxActivate(index) {
    if (fsm.state() !== 'hotbox' || !hotboxView) return false
    var view = hotboxView
    var at = typeof index === 'number' && index >= 0 && index < view.items.length ? index : view.index
    var item = view.items[at]
    if (!item) return false
    if (item.disabled === true) {
      stats.hotboxRefusals += 1
      callAction('hotboxRefuse', item.id)
      return true
    }
    /*
     * M4: the two kinds of item that do NOT close the ring. 优先级/进度 swap the
     * page; 返回 swaps it back. Everything else leaves `hotbox` first, because a
     * command may open the inline editor, which needs `normal` to start (M20).
     */
    if (item.run === 'page') return hotboxPageOpen(item.target)
    if (item.run === 'back') return hotboxBack()
    if (item.run === 'value') return hotboxSetValue(item.command, item.value)
    if (!fsm.go('hotbox-idle', 'hotbox-run')) return false
    hotboxCloseView(true)
    stats.hotboxRuns += 1
    callAction('hotboxActivate', item.id)
    return true
  }

  /**
   * Write one numeric attribute and close the ring (the reference's P1…P9 /
   * G0…G8 / 移除). The value is a NUMBER because both commands store
   * `value || null`: `0` is the documented "unset" form (vendor @84771/@86825).
   * @param {string} command - `priority` | `progress`.
   * @param {number} value - 0 … 9.
   * @returns {boolean}
   */
  function hotboxSetValue(command, value) {
    if (fsm.state() !== 'hotbox') return false
    var name = typeof command === 'string' ? command.toLowerCase() : ''
    if (name !== 'priority' && name !== 'progress') return false
    var number = typeof value === 'number' ? value : parseInt(value, 10)
    if (!isFinite(number) || number < 0 || number > 9) return false
    if (!fsm.go('hotbox-idle', 'hotbox-value')) return false
    hotboxCloseView(true)
    stats.hotboxRuns += 1
    stats.hotboxValues.push(name + ':' + number)
    callAction('hotboxValue', { command: name, value: number })
    return true
  }

  /**
   * `Del` / `Backspace`: page-aware.
   *   · main page — it is the 删除 ring item's own key (`Delete|Backspace`, live
   *     @889068), so it runs that item instead of closing the ring;
   *   · sub-page  — it is the centre 移除 button: write 0 (clear) and close.
   * @returns {boolean} whether it was handled.
   */
  function hotboxRemove() {
    if (fsm.state() !== 'hotbox' || !hotboxView) return false
    if (hotboxView.page === 'main') {
      var at = findItemIndex('remove')
      if (at < 0) return false
      return hotboxActivate(at)
    }
    return hotboxSetValue(hotboxView.page, 0)
  }

  /**
   * A digit key: on the main page it is the ring position printed on the
   * button; inside a sub-page it is the value (priority 1–9, progress 0–8,
   * whose row id carries the digit and whose `value` is digit + 1).
   * @param {string} digit - `'0'` … `'9'`.
   * @returns {boolean} whether the ring handled it.
   */
  function hotboxDigit(digit) {
    if (fsm.state() !== 'hotbox' || !hotboxView) return false
    var text = String(digit === undefined || digit === null ? '' : digit)
    if (hotboxView.page === 'main') {
      var at = findDigitIndex(text)
      if (at < 0) return false
      return hotboxActivate(at)
    }
    var index = findItemIndex(hotboxView.page + '-' + text)
    if (index < 0) return false
    return hotboxActivate(index)
  }

  /** Pointer hover: highlight only, no command. */
  function hotboxHighlight(index) {
    if (!hotboxView) return false
    if (typeof index !== 'number' || index < 0 || index >= hotboxView.items.length) return false
    if (hotboxView.items[index].disabled === true) return false
    hotboxView.index = index
    callAction('hotboxHighlight', index)
    return true
  }

  /** Close from outside (Esc chain / item click / unmount), keeping the FSM honest. */
  function hotboxClose(reason) {
    if (fsm.state() !== 'hotbox') return false
    if (!fsm.go('hotbox-idle', typeof reason === 'string' ? reason : 'hotbox-idle')) return false
    hotboxCloseView(true)
    return true
  }

  /** Stop an event dead: neither the engine nor anything above us sees it. */
  function blockEvent(event) {
    if (!event) return
    try {
      if (typeof event.preventDefault === 'function') event.preventDefault()
      if (typeof event.stopPropagation === 'function') event.stopPropagation()
      if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation()
    } catch (error) {
      // ignore
    }
  }

  /** Is this keydown a "start editing with this character" intent (§7.1 M04)? */
  function isTypeIntent(event) {
    if (!event) return false
    if (event.ctrlKey === true || event.metaKey === true || event.altKey === true) return false
    if (isComposing() || event.isComposing === true) return true
    if (event.keyCode === 229) return true
    var key = typeof event.key === 'string' ? event.key : ''
    if ((key === '' || key === 'Unidentified' || key === 'Process') && (event.keyCode === 0 || event.keyCode === 229)) return true
    if (key.length !== 1) return false
    // Space is the hotbox key (§2 R32) and `/` belongs to the engine: neither
    // may open the editor.
    if (key === ' ' || key === '/' || key === '\u00a0') return false
    if (key < ' ') return false
    return true
  }

  /** §2.6 R28: pan half a screen through the engine, then clear the selection. */
  function panView(direction) {
    if (!minder) return false
    stats.viewMoves.push(direction)
    // `move` pans by half of `_lastClientSize`, so the number has to be current.
    kmSeedClientSize(minder, host, true)
    var ok = false
    try {
      if (typeof minder.execCommand === 'function') ok = minder.execCommand('move', direction) !== false
    } catch (error) {
      ok = false
    }
    try {
      if (typeof minder.removeAllSelectedNodes === 'function') minder.removeAllSelectedNodes()
    } catch (error) {
      // selection clearing is best-effort
    }
    if (typeof actions.afterView === 'function') {
      try {
        actions.afterView()
      } catch (error) {
        // ignore
      }
    }
    return ok !== false
  }

  /** §2.6 R29: centre on the root through the engine's own `camera` command. */
  function centerRoot() {
    if (!minder) return false
    var ok = false
    try {
      if (typeof minder.execCommand === 'function') ok = minder.execCommand('camera') !== false
    } catch (error) {
      ok = false
    }
    if (typeof actions.afterView === 'function') {
      try {
        actions.afterView()
      } catch (error) {
        // ignore
      }
    }
    return ok !== false
  }

  /**
   * M9 — one node's box on screen, in CLIENT pixels (the same space the pointer
   * uses, so pan and zoom are already applied).
   *
   * The measurement is NOT re-implemented here: `kmNavNodeRect` (./nav-cost.js)
   * delegates to ./inline-edit.js `kmNodeFrameRect`, the M7-edit tier that reads
   * the outline renderer's real `<rect>`/`<path>` with `getBoundingClientRect()`.
   * `actions.nodeRect` exists as a seam for the stub suite (no DOM there); the
   * product never passes it.
   *
   * @param {object} node
   * @returns {{left:number,top:number,width:number,height:number}|null}
   */
  function nodeRectOf(node) {
    if (!node) return null
    if (typeof actions.nodeRect === 'function') {
      try {
        var custom = actions.nodeRect(node)
        if (custom) return custom
      } catch (error) {
        // fall through to the real measurement
      }
    }
    return typeof kmNavNodeRect === 'function' ? kmNavNodeRect(node) : null
  }

  /**
   * M9 — WHAT AN ARROW KEY DOES ON THE CANVAS.
   *
   * The candidate pool is every VISIBLE node of the document (`traverse` minus
   * the nodes a collapsed ancestor hides, §Q-004 nav-cost-model.md §2), the pole
   * is the selected node, and the winner is the smallest `navCost` from
   * ./nav-cost.js — parent/child/sibling weighted 0.5, same branch 0.75,
   * cross-branch 1.0, with the edge gap as the distance and `1/cos^k θ` as the
   * direction penalty. The ring menu calls the same function.
   *
   * RETURN VALUE IS THE CONTRACT, and it has three cases:
   *   · `true`  — the shell moved, or the direction was empty. The key is
   *               consumed either way: an empty direction means "nothing that
   *               way", and falling back to the tree order (or to the kernel)
   *               would silently walk somewhere the user did not point at.
   *   · `false` — there is no pole to move FROM (nothing selected, or the
   *               selected node is not painted yet). The event is then left
   *               alone, so the engine's own keynav keeps its "first press
   *               selects the root" behaviour instead of the key going dead.
   *
   * @param {string} direction - `left` | `right` | `up` | `down`.
   * @returns {boolean} whether the shell consumed the keystroke.
   */
  function canvasNav(direction) {
    if (!minder) return false
    if (typeof kmNavPick !== 'function' || typeof kmNavAxis !== 'function') return false
    if (!kmNavAxis(direction)) return false
    /*
     * Multi-selection: the engine's `getSelectedNode()` answers the FIRST
     * selected node, and that is the pole. The move then collapses the selection
     * to the node it lands on, which is what a direction key means — asserting
     * "multi-select must not throw" is N4's job.
     */
    var pole = kmSafeSelectedNode(minder)
    if (!pole) return false
    var poleRect = nodeRectOf(pole)
    if (!poleRect) return false
    var root = null
    try {
      root = typeof minder.getRoot === 'function' ? minder.getRoot() : null
    } catch (error) {
      root = null
    }
    if (!root || typeof root.traverse !== 'function') return false
    var candidates = []
    try {
      root.traverse(function (node) {
        if (!node || node === pole) return
        // A collapsed ancestor hides this node: it is not on screen, so it is not
        // a legal destination (N2).
        if (typeof kmNavIsVisible === 'function' && kmNavIsVisible(node) !== true) return
        var rect = nodeRectOf(node)
        if (!rect) return
        candidates.push({ node: node, rect: rect })
      })
    } catch (error) {
      return false
    }
    var hit = null
    try {
      hit = kmNavPick({
        pole: { node: pole, rect: poleRect },
        candidates: candidates,
        direction: direction,
      })
    } catch (error) {
      hit = null
    }
    if (!hit || !hit.node) {
      // Nothing in that half-plane: consumed, highlight (selection) stays put.
      stats.navMisses += 1
      return true
    }
    var moved = false
    try {
      if (typeof minder.select === 'function') {
        minder.select(hit.node, true)
        moved = true
      }
    } catch (error) {
      moved = false
    }
    if (!moved) return false
    stats.navMoves.push({
      direction: direction,
      from: textOfNode(pole),
      to: textOfNode(hit.node),
      cost: hit.cost,
      relation: hit.relation,
    })
    // The toolbar/status read the selection; `refresh` is Body.js's own.
    callAction('afterNav')
    return true
  }

  /**
   * §6.3: Esc priority chain. Order is the spec's, and the first consumer wins:
   *   1 textedit (cancel)      — reached from the overlay, listed for completeness
   *   2 hotbox (close)
   *   3 modal  (close)
   *   4 shell layers (the shortcut panel)
   *   5 selection              — spec §6.3: NO action
   * @returns {boolean} whether Esc was consumed.
   */
  function escapeChain() {
    if (fsm.state() === 'textedit') {
      if (typeof actions.cancelEditor === 'function') {
        try {
          actions.cancelEditor()
        } catch (error) {
          return false
        }
        return true
      }
      return false
    }
    if (fsm.state() === 'hotbox') return hotboxClose('hotbox-idle')
    if (fsm.state() === 'modal') return fsm.go('modal-close', 'modal-close')
    if (typeof actions.closeLayer === 'function') {
      var closed = false
      try {
        closed = actions.closeLayer() === true
      } catch (error) {
        closed = false
      }
      if (closed) return true
    }
    if (KM_ESCAPE_CLEARS_SELECTION && !fsm.readonly()) {
      try {
        if (minder && typeof minder.removeAllSelectedNodes === 'function') {
          minder.removeAllSelectedNodes()
          return true
        }
      } catch (error) {
        return false
      }
    }
    return false
  }

  /** Open the editor for whatever is selected; `initialText` = null keeps the text. */
  function enterText(fsmEvent, initialText) {
    if (!canEdit()) return false
    var node = kmSafeSelectedNode(minder)
    if (!node) return false
    if (typeof actions.openEditor !== 'function') return false
    var opened = false
    try {
      opened = actions.openEditor(node, initialText === undefined ? null : initialText, fsmEvent || 'open-editor') === true
    } catch (error) {
      opened = false
    }
    return opened
  }

  /** Text of one node, or '' (never throws). */
  function textOfNode(node) {
    if (!node) return ''
    try {
      var value = typeof node.getText === 'function' ? node.getText() : ''
      return value === null || value === undefined ? '' : String(value)
    } catch (error) {
      return ''
    }
  }

  /**
   * `normal::Enter` — create a sibling and open the editor on it (the corrected
   * semantics: the CREATE action lives only in the selected state).
   *
   * Delegates to the engine's own command, so the root-falls-back-to-child
   * behaviour, the selection change, `contentchange` and the undo entry are all
   * the engine's, not a re-implementation.
   *
   * @returns {boolean} whether the shell acted. `false` means "leave the key
   *   alone": no selection, a read-only map, or a refusing engine — then the
   *   event reaches the engine exactly as before.
   */
  function appendSibling() {
    if (!minder || !canEdit()) return false
    if (!kmSafeSelectedNode(minder)) return false
    var ok = false
    try {
      if (typeof minder.execCommand === 'function') ok = minder.execCommand('appendsiblingnode', '') !== false
    } catch (error) {
      ok = false
    }
    if (!ok) return false
    // "…and start editing it": only an empty, freshly created node gets the
    // editor, which is the same rule the bubble path applies to Tab/Insert.
    var created = kmSafeSelectedNode(minder)
    if (created && textOfNode(created) === '' && typeof actions.openEditor === 'function') {
      try {
        actions.openEditor(created, '', 'open-editor')
      } catch (error) {
        // an opener that refuses just leaves the node selected
      }
    }
    return true
  }

  /** Run one shell action from the route table. */
  function runShellAction(action, event) {
    stats.shellActions.push(action)
    if (action === 'save') {
      blockEvent(event)
      if (typeof actions.save === 'function') actions.save()
      return
    }
    if (action === 'undo' || action === 'redo') {
      blockEvent(event)
      if (typeof actions[action] === 'function') actions[action]()
      return
    }
    if (action === 'edit') {
      // F2 opens the editor and selects the whole text (§6.2 M05).
      if (enterText('edit-shortcut', null)) blockEvent(event)
      return
    }
    if (action === 'escape') {
      if (escapeChain()) blockEvent(event)
      return
    }
    if (action === 'help') {
      blockEvent(event)
      if (typeof actions.toggleHelp === 'function') actions.toggleHelp()
      return
    }
    if (action === 'search-open') {
      /*
       * M8: the key is consumed ONLY when a bar really opened. With no document
       * there is nothing to search, so the keystroke is left alone rather than
       * silently eaten (the same rule `hotbox-open` follows).
       */
      var opened = false
      try {
        opened = typeof actions.openSearch === 'function' && actions.openSearch() === true
      } catch (error) {
        opened = false
      }
      if (opened) blockEvent(event)
      return
    }
    if (action.indexOf('view-move:') === 0) {
      blockEvent(event)
      panView(action.slice('view-move:'.length))
      return
    }
    if (action.indexOf('nav-move:') === 0) {
      /*
       * M9 — the canvas arrows. Consume the key when the shell decided something
       * (a move, or "nothing that way"); leave it alone when there is no pole,
       * so the engine's own keynav still selects the root on the first press.
       */
      var navigated = false
      try {
        navigated = canvasNav(action.slice('nav-move:'.length))
      } catch (error) {
        navigated = false
      }
      if (navigated) blockEvent(event)
      return
    }
    if (action === 'view-camera') {
      blockEvent(event)
      centerRoot()
      return
    }
    if (action === 'block') {
      // §10.2 A12: `Ctrl+Shift+L` must not reach the engine outside `normal`.
      blockEvent(event)
      return
    }
    /*
     * B1: the `textedit::` decisions, executed here too.
     *
     * The overlay handles its own Esc/Enter, but those keys reach this capture
     * layer whenever the focus is NOT inside the textarea — e.g. focus stayed on
     * the engine's `.km-receiver`, a focus attempt was refused, or the pointer
     * moved focus back to the canvas while the plate is still up. Before, this
     * branch only called `blockEvent`, so Esc was swallowed and the edit stayed
     * open forever: the "Esc sometimes does not work" report.
     */
    if (action === 'cancel-edit') {
      blockEvent(event)
      if (typeof actions.cancelEditor === 'function') {
        try {
          actions.cancelEditor()
        } catch (error) {
          // the overlay is gone either way; the caller's cleanup owns the rest
        }
      }
      return
    }
    if (action === 'commit-edit') {
      blockEvent(event)
      if (typeof actions.commitEditor === 'function') {
        try {
          actions.commitEditor('commit-enter')
        } catch (error) {
          // same
        }
      }
      return
    }
    if (action === 'append-sibling') {
      // The key is consumed ONLY when the shell really created something;
      // otherwise it falls through to the engine (which is where it used to go).
      if (appendSibling()) blockEvent(event)
      return
    }
    if (action === 'clip-keep') {
      // §8.3: stop the engine's receiver from seeing the chord (it calls
      // preventDefault on everything, which would cancel the browser's default
      // action and therefore the clipboard event itself), but do NOT cancel the
      // default action ourselves — that is what fills the clipboard (A9).
      try {
        if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
      } catch (error) {
        // ignore
      }
      stats.clipboardKeysPassed += 1
      return
    }
    if (action === 'hotbox-open') {
      // §2.7 R32 / M15. Without a selected node there is nothing to ring around:
      // the key is then left alone instead of being swallowed.
      if (!kmSafeSelectedNode(minder)) return
      if (!hotboxOpen(null)) return
      if (!fsm.go('hotbox-open', 'space-trigger')) {
        hotboxCloseView(false)
        return
      }
      stats.hotboxOpens += 1
      blockEvent(event)
      return
    }
    if (action === 'hotbox-close') {
      if (hotboxClose('hotbox-idle')) blockEvent(event)
      return
    }
    if (action === 'hotbox-back') {
      // M4: Esc is page-aware (sub-page → main, main → close). The decision is
      // `hotboxBack`, so there is exactly one place that knows about pages.
      if (hotboxBack()) blockEvent(event)
      return
    }
    if (action.indexOf('hotbox-page:') === 0) {
      blockEvent(event)
      var page = action.slice('hotbox-page:'.length)
      // A key that means nothing on the current page hands control back, which
      // is the same rule as "any other key closes the ring" (§6.2 M16).
      if (!hotboxPageOpen(page)) hotboxClose('hotbox-page')
      return
    }
    if (action.indexOf('hotbox-digit:') === 0) {
      blockEvent(event)
      var digit = action.slice('hotbox-digit:'.length)
      if (!hotboxDigit(digit)) hotboxClose('hotbox-idle')
      return
    }
    if (action === 'hotbox-remove') {
      blockEvent(event)
      if (!hotboxRemove()) hotboxClose('hotbox-idle')
      return
    }
    if (action === 'export-km') {
      blockEvent(event)
      callAction('exportKm')
      return
    }
    if (action === 'import-km') {
      blockEvent(event)
      callAction('importKm')
      return
    }
    if (action === 'hotbox-run') {
      blockEvent(event)
      hotboxActivate(null)
      return
    }
    if (action === 'hotbox-prev') {
      blockEvent(event)
      hotboxMove(-1)
      return
    }
    if (action === 'hotbox-next') {
      blockEvent(event)
      hotboxMove(1)
      return
    }
    if (action.indexOf('hotbox-sector:') === 0) {
      /*
       * M7: an empty sector is NOT a failure of the ring — it means "there is
       * nothing that way", so the key is swallowed and the highlight stays put.
       * Closing the ring here would be the "silently circling" bug in a new
       * costume, and falling back to a linear walk would be worse.
       */
      blockEvent(event)
      hotboxSector(action.slice('hotbox-sector:'.length))
      return
    }
    // The `textedit::` actions are interpreted by the overlay editor itself.
    blockEvent(event)
  }

  /**
   * CAPTURE-phase keydown: the single entry point of the §2 route table.
   *
   * Order is deliberate:
   *   1. keys that belong to a real text field are never touched;
   *   2. `state::chord` — the shell's own bindings;
   *   3. any other key outside `normal` is blocked before it can reach the
   *      engine's hidden receiver (§5.3 drag, §6.5 ③ textedit);
   *   4. in `normal`, a printable character with a node selected starts the
   *      inline editor (§7.1 M04);
   *   5. everything else is left alone so the engine and the host keep their
   *      shortcuts (§10.1 G7 — `Ctrl+P` must still bubble).
   */
  function onKeyDownCapture(event) {
    if (!event) return
    var target = event.target
    if (kmIsTextEntryNode(target) && !kmIsEngineReceiverNode(target)) return
    if (event.defaultPrevented === true) return

    var state = fsm.state()
    var chord = kmKeyChord(event)
    var owner = kmChordOwner(state, chord, fsm.readonly())

    if (owner !== null && owner !== 'engine') {
      runShellAction(owner, event)
      return
    }

    if (isComposing()) {
      // §7.3: while an IME composition is open, no character may be matched as a
      // command. The composition owns the key; the engine must not see it.
      stats.engineKeysBlocked += 1
      blockEvent(event)
      return
    }

    if (state === 'hotbox') {
      // §6.2 M16: every key belongs to the ring. A bare modifier is not a
      // command; anything else hands control back (the ring goes idle).
      if (KM_MODIFIER_TOKENS.indexOf(kmKeyToken(event)) >= 0) {
        stats.engineKeysBlocked += 1
        blockEvent(event)
        return
      }
      stats.engineKeysBlocked += 1
      hotboxClose('hotbox-idle')
      blockEvent(event)
      return
    }

    if (state !== 'normal') {
      // Not a shell binding and the FSM is not `normal` ⇒ the engine must not
      // see it either (spec §5.3, §6.5 ③). Blocks even chords the engine does
      // not know, which is exactly the "keyboard is dead while dragging" rule.
      stats.engineKeysBlocked += 1
      blockEvent(event)
      return
    }

    if (isTypeIntent(event)) {
      var isIme = isComposing() || event.isComposing === true || event.keyCode === 229
      var initial = isIme ? '' : (typeof event.key === 'string' ? event.key : '')
      if (enterText('type-char', initial)) blockEvent(event)
      return
    }

    // `normal` + an engine chord: let it through untouched. This is the only
    // path on which the engine's own shortcut table runs.
    if (owner === 'engine') stats.engineKeysSeen += 1
  }

  /**
   * BUBBLE-phase keydown, after the engine: a create key (Enter/Tab/Insert)
   * leaves an empty, selected node behind, so the editor opens on it —
   * "press Enter, then type the label" in one motion (R01 tail).
   */
  function onKeyDownBubble(event) {
    if (!event || !minder) return
    if (fsm.state() !== 'normal') return
    if (kmIsTextEntryNode(event.target) && !kmIsEngineReceiverNode(event.target)) return
    var code = typeof event.keyCode === 'number' ? event.keyCode : 0
    if (code !== 13 && code !== 9 && code !== 45) return
    var created = kmSafeSelectedNode(minder)
    if (!created) return
    var text = ''
    try {
      text = typeof created.getText === 'function' && created.getText() !== null ? String(created.getText()) : ''
    } catch (error) {
      text = ''
    }
    if (text === '') enterText('open-editor', '')
  }

  /** M06: double click on a node opens the editor with the current text. */
  function onEditorRequest(event) {
    if (!event) return
    if (fsm.state() !== 'normal') return
    if (!canEdit()) return
    var node = event.node || null
    if (!node) return
    var opened = false
    try {
      opened = actions.openEditor(node, null, 'dblclick-node') === true
    } catch (error) {
      opened = false
    }
    return opened
  }

  /** mousedown: remember the press point for the §4.4 gates and the drag threshold. */
  function onMouseDown(event) {
    if (!event) return
    var button = typeof event.button === 'number' ? event.button : 0
    gesture = {
      button: button,
      x: typeof event.clientX === 'number' ? event.clientX : 0,
      y: typeof event.clientY === 'number' ? event.clientY : 0,
      alt: event.altKey === true,
      candidate: false,
    }
    stats.lastGesture = gesture
    // §4.1 ⑦: a fresh press anywhere on the canvas closes an open ring first, and
    // the `mouseup` below may then open it again at the new position. Without
    // this, a right click while the ring is open would be swallowed by GATE 1.
    if (fsm.state() === 'hotbox') hotboxClose('blur')
    if (fsm.state() !== 'normal' || button !== 0) return
    var node = kmSafeSelectedNode(minder)
    var isRoot = false
    try {
      isRoot = !!(node && typeof node.isRoot === 'function' && node.isRoot())
    } catch (error) {
      isRoot = true
    }
    gesture.candidate = !!node && !isRoot
  }

  /** mousemove: the shell switches to `drag` at 20px (§5.1, §6.2 M13). */
  function onMouseMove(event) {
    if (!event || !gesture) return
    if (fsm.state() !== 'normal') return
    if (gesture.button !== 0 || gesture.candidate !== true) return
    if (gesture.alt === true || event.altKey === true) return
    var status = kmEngineStatus(minder)
    // `hand` = the engine is panning (Alt/right drag), `readonly` = no editing.
    if (status === 'hand' || status === 'readonly') return
    var dx = Math.abs((typeof event.clientX === 'number' ? event.clientX : 0) - gesture.x)
    var dy = Math.abs((typeof event.clientY === 'number' ? event.clientY : 0) - gesture.y)
    if (dx < KM_DRAG_THRESHOLD_PX && dy < KM_DRAG_THRESHOLD_PX) return
    fsm.go('drag-start', 'user-drag')
  }

  /**
   * mouseup — the §4.4 gates, in the order the spec lists them.
   *
   * GATE 1 (state) is the first decision: while a drag is active there is no
   * path to a menu at all. GATE 2 (coordinates) rejects a 1px difference, so a
   * press that moved is a drag even before the 20px threshold. GATE 3 (context)
   * is `onContextMenu` below, which blocks the browser menu unconditionally.
   */
  function onMouseUp(event) {
    var pending = gesture
    gesture = null
    // ---- GATE 1: the state gate, literally the first thing that is asked ----
    if (fsm.state() !== 'normal') {
      if (fsm.state() === 'drag') fsm.go('drag-end', 'drag-finish')
      return
    }
    if (!pending || !event) return
    if (pending.button !== 2) return
    if (event.button !== 2) return
    // ---- GATE 2: press and release must be the same pixel ----
    var x = typeof event.clientX === 'number' ? event.clientX : 0
    var y = typeof event.clientY === 'number' ? event.clientY : 0
    if (pending.x !== x || pending.y !== y) return
    if (!kmSafeSelectedNode(minder)) return
    // ---- GATE 3 lives in onContextMenu: the native menu never appears ----
    // Only a zero-movement right click can reach this line, which is the whole
    // point of §4.4: a right DRAG pans the view and pops nothing.
    requestHotbox(event)
  }

  /**
   * GATE 3 (§4.1 ①): the browser's own menu never appears — over a node, over
   * blank canvas, or over anything else inside this page.
   *
   * It is registered TWICE on purpose (M6, P1): on the canvas host and on the
   * document, both in the capture phase. The host listener covers the canvas;
   * the document listener also covers a target that is NOT inside the host (the
   * ring, the note drawer, any future overlay) and still fires if the host
   * listener was ever removed. `preventDefault` is idempotent, so the pair costs
   * one no-op call and removes a whole class of "原生右键菜单弹出来了".
   *
   * Deliberately NO `stopPropagation`: the engine has its own `contextmenu`
   * handler on the paper (vendor @14080) and blocking propagation at the
   * document would silently switch off whatever it does. Suppressing the native
   * menu is `preventDefault`'s job, and only that.
   */
  function onContextMenu(event) {
    if (!event) return
    stats.contextmenuBlocked += 1
    if (typeof event.preventDefault === 'function') event.preventDefault()
  }

  /**
   * §4.1 ⑧ / §6.2 M17: a wheel closes the ring. Nothing else is done here — the
   * engine still pans (its own `mousewheel` handler), and a wheel DURING A DRAG
   * must not reset the state (spec §5.3 lists that as a reference-product defect
   * we deliberately do not reproduce), so `drag` is not touched.
   */
  function onWheel() {
    if (fsm.state() !== 'hotbox') return
    // M17 is its own row (`hotbox --wheel--> normal`), so it is recorded as such
    // rather than as a generic M21 close.
    if (!fsm.go('wheel', 'mousemove-blur')) return
    hotboxCloseView(true)
  }

  function onCompositionStart() {
    composing = true
  }

  function onCompositionEnd() {
    composing = false
    composingReleasedAt = Date.now()
    if (releaseTimer !== null) {
      try {
        clearTimeout(releaseTimer)
      } catch (error) {
        // ignore
      }
    }
    var current = Date.now()
    releaseTimer = setTimeout(function () {
      releaseTimer = null
      if (Date.now() - current >= KM_COMPOSE_LOCK_MS) composingReleasedAt = 0
    }, KM_COMPOSE_LOCK_MS + 10)
  }

  /** A window blur can strand an unfinished gesture (drag state with no mouseup). */
  function onWindowBlur() {
    gesture = null
    composing = false
    composingReleasedAt = 0
    // A ring that outlives the window would keep the keyboard captured; close it
    // on the way out, and do not steal focus back (§6.3 priority 2).
    if (fsm.state() === 'hotbox') {
      if (fsm.go('hotbox-idle', 'blur')) hotboxCloseView(false)
    }
    if (fsm.state() === 'drag') fsm.go('drag-end', 'drag-cancel')
  }

  var controller = {
    fsm: fsm,

    /** Install every listener. Idempotent. */
    attach: function () {
      if (attached) return controller
      attached = true
      on(host, 'keydown', onKeyDownCapture, true)
      on(host, 'keydown', onKeyDownBubble, false)
      on(host, 'mousedown', onMouseDown, true)
      on(host, 'contextmenu', onContextMenu, true)
      /*
       * M6 (P1): the second layer of the same gate. It is part of attach/detach
       * so it can never be left behind by a remount — and because it lives on
       * the document it also covers right clicks whose target is outside the
       * canvas host (the ring, the drawer, an overlay).
       */
      if (doc && doc !== host) on(doc, 'contextmenu', onContextMenu, true)
      on(host, 'compositionstart', onCompositionStart, true)
      on(host, 'compositionend', onCompositionEnd, true)
      on(host, 'wheel', onWheel, true)
      on(win, 'mousemove', onMouseMove, true)
      on(win, 'mouseup', onMouseUp, true)
      on(win, 'blur', onWindowBlur, false)
      return controller
    },

    /** Remove every listener (also recorded by the lifecycle shim). */
    detach: function () {
      if (!attached) return controller
      attached = false
      off(host, 'keydown', onKeyDownCapture, true)
      off(host, 'keydown', onKeyDownBubble, false)
      off(host, 'mousedown', onMouseDown, true)
      off(host, 'contextmenu', onContextMenu, true)
      if (doc && doc !== host) off(doc, 'contextmenu', onContextMenu, true)
      off(host, 'compositionstart', onCompositionStart, true)
      off(host, 'compositionend', onCompositionEnd, true)
      off(host, 'wheel', onWheel, true)
      off(win, 'mousemove', onMouseMove, true)
      off(win, 'mouseup', onMouseUp, true)
      off(win, 'blur', onWindowBlur, false)
      // A detach must never leave the ring on screen with a captured keyboard.
      hotboxView = null
      callAction('closeHotbox', false)
      if (releaseTimer !== null) {
        try {
          clearTimeout(releaseTimer)
        } catch (error) {
          // ignore
        }
        releaseTimer = null
      }
      gesture = null
      return controller
    },

    isAttached: function () {
      return attached
    },

    stats: function () {
      return {
        contextmenuBlocked: stats.contextmenuBlocked,
        engineKeysBlocked: stats.engineKeysBlocked,
        hotboxRequests: stats.hotboxRequests,
        hotboxOpens: stats.hotboxOpens,
        hotboxRuns: stats.hotboxRuns,
        hotboxRefusals: stats.hotboxRefusals,
        hotboxPages: stats.hotboxPages,
        hotboxBacks: stats.hotboxBacks,
        hotboxValues: stats.hotboxValues.slice(),
        hotboxPage: hotboxView ? hotboxView.page : 'main',
        hotboxMeasured: !!(hotboxView && hotboxView.measured === true),
        hotboxRects: hotboxView && Array.isArray(hotboxView.rects) ? hotboxView.rects.length : 0,
        hotboxSectors: stats.hotboxSectors.slice(),
        hotboxSectorMisses: stats.hotboxSectorMisses,
        navMoves: stats.navMoves.slice(),
        navMisses: stats.navMisses,
        clipboardKeysPassed: stats.clipboardKeysPassed,
        hotboxOpen: hotboxView !== null,
        engineKeysSeen: stats.engineKeysSeen,
        shellActions: stats.shellActions.slice(),
        viewMoves: stats.viewMoves.slice(),
        lastGesture: stats.lastGesture,
      }
    },

    isComposing: isComposing,
    isEscapeLocked: isEscapeLocked,
    canEdit: canEdit,
    enterText: enterText,
    escapeChain: escapeChain,
    panView: panView,
    centerRoot: centerRoot,
    onEditorRequest: onEditorRequest,
    canvasNav: canvasNav,
    hotboxMove: hotboxMove,
    hotboxMeasure: hotboxMeasure,
    hotboxSector: hotboxSector,
    hotboxActivate: hotboxActivate,
    hotboxHighlight: hotboxHighlight,
    hotboxClose: hotboxClose,
    hotboxPageOpen: hotboxPageOpen,
    hotboxBack: hotboxBack,
    hotboxDigit: hotboxDigit,
    hotboxRemove: hotboxRemove,
    hotboxSetValue: hotboxSetValue,
    hotboxPage: function () {
      return hotboxView ? hotboxView.page : 'main'
    },
    hotboxItems: function () {
      return hotboxView ? hotboxView.items.slice() : []
    },
    hotboxIndex: function () {
      return hotboxView ? hotboxView.index : -1
    },

    /* Test seams: the same handlers the listeners run, callable directly. */
    handlers: {
      keydownCapture: onKeyDownCapture,
      keydownBubble: onKeyDownBubble,
      mousedown: onMouseDown,
      mousemove: onMouseMove,
      mouseup: onMouseUp,
      contextmenu: onContextMenu,
      wheel: onWheel,
      compositionStart: onCompositionStart,
      compositionEnd: onCompositionEnd,
      windowBlur: onWindowBlur,
    },
  }

  return controller
}
