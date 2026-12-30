/*
 * KM mindmap inline text editor — authored source, concatenated into
 * lib/client.js by lib/km/build.mjs (single-classic-script constraint: see the
 * header of ./Body.js).
 *
 * WHY this is ours and not the engine's
 * -------------------------------------
 * The shipped core has NO inline editor. Measured on
 * vendor/kityminder-core.js (byte offsets are into that file):
 *
 *   · `textedit` appears ONLY as a guard: `"textedit"==b.lastStatus` (dragtree
 *     statuschange, @63658), `"textedit"!=this.getStatus()` (@66658 expand
 *     keydown), `"textedit"!=a.getStatus()` (@92166 select move).
 *   · `setStatus(` is called with exactly four values in the whole dist:
 *     "readonly" (@34775), "normal" (@35044, @42288 via rollbackStatus),
 *     "dragtree" (@60853), "hand" (@101370). Nothing ever sets "textedit".
 *   · `_startTextEdit` / `startTextEdit` / `contenteditable` / `textarea` /
 *     `TextEdit` / `editText`: 0 hits each.
 *   ⇒ the inline editor lived in the GPL `kityminder-editor` shell, not in the
 *     BSD core. Per design §9 D1 the shell is ours to write, so this overlay is
 *     a shell capability, not a copy of upstream code.
 *
 * REFERENCE BEHAVIOUR this file reproduces (behaviour + constants only; the
 * reference implementation is GPL-2.0 and none of its code is used)
 * ---------------------------------------------------------------------
 *   · kityminder-editor `src/runtime/input.js` `updatePosition()`:
 *     `var box = focusNode.getRenderBox('TextRenderer'); receiverElement.style
 *     .left = Math.round(box.x); …top = Math.round(box.y)` — i.e. the editor is
 *     placed on the TEXT RENDERER's box, recomputed on
 *     `layoutallfinish viewchange viewchanged selectionchange`. The node's
 *     layout box is never used for placement.
 *     NOTE (M6 correction): that code works because ITS overlay is positioned
 *     in the SAME space its `box` is in — the reference's editor container is
 *     page-aligned with the paper. OURS is `position:absolute` inside the
 *     canvas wrapper, i.e. CANVAS-relative, while two of our measurement tiers
 *     (`textbox` / `group`) answer in PAPER coordinates. Copying the reference
 *     formula therefore mixed two spaces and shifted the plate by the canvas'
 *     own page offset (the reported "编辑框比节点右移约 250px"). ⇒ the tiers
 *     below are still useful as a STARTING GUESS, but the placement is only
 *     trustworthy after the M7 CLOSED LOOP (`alignPass` + `loop` in the
 *     component): it measures the node's OUTER FRAME and the plate's own
 *     rectangle every frame and shifts by the difference, so it is
 *     space-agnostic AND works for an empty node (whose glyph box is 0×0).
 *   · `src/runtime/input.js` `enterInputMode()`:
 *     `fontSize = node.getData('font-size') || node.getStyle('font-size')`,
 *     `minWidth = 0; minWidth = receiverElement.clientWidth` (never shrink below
 *     the node's current text width), then the element grows with its content.
 *   · `less/editor.less` `.km-editor > .receiver`: `background: white` (an
 *     OPAQUE plate — the node's glyph is covered, not edited in place),
 *     `box-shadow: 0 0 20px fadeout(black, 50%)` (one soft 20px halo, no
 *     offset), `padding: 3px 5px`, `margin-left: -3px; margin-top: -5px` (the
 *     content box is nudged onto the glyph box), `max-width: 300px`,
 *     `font-size: 14px`, `line-height: 1.4em`, `min-height: 1.4em`,
 *     `word-break: break-all`, `box-sizing: border-box`, `border: none`.
 *     ⇒ F5's growth rule: `width:auto` up to a 300px cap, then wrap, one line
 *     minimum; F2's "no two texts on top of each other" is an opaque plate.
 *   · our own shell does BOTH plate and glyph hiding (below), because the theme
 *     token of the plate may be translucent and the reference's own plate is
 *     only as opaque as `white` — hiding the original glyph is the cheap,
 *     theme-independent guarantee.
 *
 * The `.km-receiver` input the CSS parks off-screen is the KEYBOARD receiver
 * (core/keyreceiver.js), not a text editor: its listener only forwards
 * keydown/keyup/keypress/copy/paste/blur/focus/input into `_firePharse`, and for
 * `input` it does `a.value = null`. It never writes node text.
 *
 * Behaviour implemented here (the one the user expects from a mind map):
 *   double-click / F2 / typing a printable character on the selected node opens
 *   a textarea laid exactly over the node's rendered text; Enter commits AND
 *   EXITS (it never creates a node — that is `normal::Enter`, measured by the
 *   user on the reference product 2026-12-26), Shift+Enter inserts a newline,
 *   Esc cancels and restores the text, blur commits; IME composition never
 *   commits; the commit goes through the engine's `text` command, so it fires
 *   `contentchange` and therefore lands on the undo stack.
 *   The overlay only ever OPENS once the node has a measurable box (see
 *   `kmCreateEditSession`), so it can never cover the canvas at a wrong place
 *   while the node's own glyph is hidden.
 *
 * Key handling is NOT decided here: `./fsm.js` owns the `textedit::` half of the
 * §2 route table, and `kmTextEditIntent` turns one keystroke into one of
 * `cancel-edit | commit-edit | soft-newline | swallow-key | passthrough`.
 */

/**
 * Placement / sizing constants.
 *
 * `MIN_WIDTH`: the reference's own min-width is "the node's current text
 * width", which makes a two-character node's editor ~28px wide (reported as
 * "框只有节点那么宽"). The design instruction is a >= 240px floor, so the
 * floor wins and the reference's *growth* rule (auto width up to the cap) is
 * kept on top of it.
 *
 * `MAX_WIDTH`: the reference cap, `max-width: 300px` (`.km-receiver`), further
 * limited to the canvas width so the plate can never leave the sidebar.
 */
var KM_EDITOR_MIN_WIDTH = 240
var KM_EDITOR_MAX_WIDTH = 300
/** Reference `min-height: 1.4em` at 14px, expressed in px for the measurement pass. */
var KM_EDITOR_MIN_HEIGHT = 22
/** Glyph-hiding class: `visibility:hidden` keeps layout, so measurement still works. */
var KM_EDIT_GLYPH_CLASS = 'km-edit-glyph-hidden'

/**
 * How long a pending editor opening may wait for the layout to become
 * measurable (B2). Beyond it the edit is dropped silently — the node keeps its
 * text and NO overlay appears, which is strictly better than painting the plate
 * somewhere unrelated.
 *
 * WHY a wait is needed at all: the engine's `layout()` applies every node's
 * global transform through an animation timeline and fires `layoutallfinish`
 * from a `setTimeout(…, 0)` (vendor `LayoutModule.layout`, byte @22891, and
 * `applyLayoutResult` right after it). A node created by the same keydown that
 * opens the editor therefore has no settled box yet — measured, not assumed.
 */
var KM_EDIT_OPEN_TIMEOUT_MS = 300

/*
 * M6 (P0) — SELF-CALIBRATION.
 *
 * Why a second mechanism at all: every placement tier answers from a DIFFERENT
 * coordinate space (see the header), and picking "the most trustworthy tier" is
 * exactly the guess that shipped the ~250px offset. The plate is therefore
 * placed by the tiers and then CORRECTED by comparing two measured rectangles —
 * `nodeEl.getBoundingClientRect()` and `editorEl.getBoundingClientRect()` — both
 * in the same (viewport) space by construction. A delta cannot be wrong about
 * which space it is in, so this correction absorbs any tier's systematic error.
 *
 * `KM_EDIT_CALIBRATE_ROUNDS`: how many corrections are allowed before the
 * overlay is dropped. Two is enough for a constant bias and stops a pathological
 * DOM (an element whose painted position does not follow our style) from
 * flapping the plate every frame.
 */
var KM_EDIT_CALIBRATE_ROUNDS = 2

/**
 * Tolerances, in CSS px. Horizontal is the tight axis because the sidebar is
 * narrow and a horizontal slip is what the user sees; four px vertically is
 * inside one line-height, so it is invisible.
 */
var KM_EDIT_CALIBRATE_TOLERANCE_X = 2
var KM_EDIT_CALIBRATE_TOLERANCE_Y = 4

/*
 * M7 (P0) — CLOSED-LOOP ALIGNMENT, TARGETED AT THE NODE'S OUTER FRAME.
 *
 * The diagnosis that survived contact with the real product (2026-12-26):
 * "只要这个节点里头没有内容，它的输入块一定会偏离节点的位置". The core renders
 * an empty node as a single SPACE (`textArr = nodeText ? … : [' ']`, vendor
 * core/text.js), and a space has no glyph: `getBoundingClientRect()` of the
 * `<text>`/`<g>` answers 0×0 (or a 1×fontSize sliver) — measured in Chromium,
 * see `.scratch/km-m7-edit/dbg-zoom.js`:
 *
 *   zoom 50  → text box 0.5×7    at the glyph origin (20px right of the frame)
 *   zoom 100 → text box 1×14     at the glyph origin (20px right of the frame)
 *   zoom 200 → text box 2×28     at the glyph origin (40px right of the frame)
 *
 * The old code measured THAT box as "the node". Two consequences:
 *   · the plate was anchored on the padding edge instead of the node (a
 *     zoom-proportional slip), and
 *   · the calibration round rejected the 0×0 box as "not ready" and therefore
 *     NEVER corrected an empty node at all — it "converged" onto nothing.
 *
 * So the anchor of every measurement below is the node's OUTER FRAME — the
 * rounded rect the user points at when they say "节点" — taken from
 * `OutlineRenderer`'s own SVG element. That element exists for empty and
 * non-empty nodes alike, its `getBoundingClientRect()` already carries zoom and
 * pan, and it is in the same client space as the plate, so the delta between the
 * two cannot be in "the wrong coordinate system".
 *
 * `KM_EDIT_ALIGN_ROUNDS`: how many corrections WITHOUT PROGRESS are tolerated
 *   before the plate is docked (R4). Progress = the measured delta shrinking;
 *   a node that is still animating keeps making progress, so following it never
 *   spends this budget.
 * `KM_EDIT_ALIGN_DEADLINE_MS`: how long an unmeasurable box (0×0 plate on its
 *   first frame, node not laid out yet) may be retried before docking. "0×0 ⇒
 *   skip the correction" is exactly the M6 death cause and is BANNED.
 */
var KM_EDIT_ALIGN_ROUNDS = 5
var KM_EDIT_ALIGN_DEADLINE_MS = 300
var KM_EDIT_ALIGN_TOLERANCE_X = 2
var KM_EDIT_ALIGN_TOLERANCE_Y = 4

/**
 * Where the plate's TEXT starts inside its own border box: `border:1px` +
 * `padding:5px|3px` in `KM_EDITOR_CSS`. Placing the border box directly on the
 * glyph would push the text 6px right / 4px down, which is why the tiers are
 * offset by the same amount (the reference does it with
 * `margin-left:-3px; margin-top:-5px`).
 */
var KM_EDIT_INSET_LEFT = 6
var KM_EDIT_INSET_TOP = 4

/**
 * Where the docked plate sits inside the canvas (R4 fallback): the top of the
 * map, full width, never on top of the node it is editing.
 */
var KM_EDIT_DOCK_OFFSET = 8

/**
 * A composition that never reports `compositionend` would otherwise disable Esc
 * AND Enter for the rest of the session (both are routed as `swallow-key` while
 * composing). Five seconds is far longer than any real preedit, so the watchdog
 * only ever recovers a genuinely stuck flag.
 */
var KM_COMPOSE_STUCK_MS = 5000

/**
 * The §7.3 "the Esc that closed the candidate list must not cancel my edit"
 * lock, as its own object so the policy is assertable without React.
 *
 * The user-visible requirement (B1) is narrower than "swallow every Esc for a
 * while": the lock may swallow exactly ONE Esc per composition. A second press
 * is unambiguously "cancel my edit" — that is the "Esc sometimes does nothing"
 * report.
 *
 * @param {object} [options] - `{now, lockMs}`.
 * @returns {object} `arm/release/armed/check`; `check()` answers "swallow this
 *   Esc" and consumes the lock when it answers true.
 */
function kmCreateEscapeLock(options) {
  var settings = options || {}
  var lockMs = typeof settings.lockMs === 'number' && settings.lockMs >= 0 ? settings.lockMs : KM_COMPOSE_LOCK_MS
  var now = typeof settings.now === 'function' ? settings.now : function () { return Date.now() }
  var armed = false
  var armedAt = 0
  return {
    arm: function () {
      armed = true
      armedAt = now()
    },
    release: function () {
      armed = false
      armedAt = 0
    },
    armed: function () {
      return armed
    },
    check: function () {
      if (!armed) return false
      if (now() - armedAt >= lockMs) {
        armed = false
        armedAt = 0
        return false
      }
      armed = false
      armedAt = 0
      return true
    },
  }
}

/**
 * Overlay styling. Host tokens only — every name here is in the installed DSH
 * client theme's `listTokens()` allow-list (build.mjs fails the build otherwise).
 *
 * The plate is `bg-overlay` over `bg-base`: `bg-overlay` is the design system's
 * popover surface, and the base layer underneath makes the plate opaque even if
 * a theme ever declares the overlay token translucent (F2: no double text).
 */
var KM_EDITOR_CSS = [
  '.km-inline-editor{position:absolute;z-index:6;box-sizing:border-box;margin:0;' +
    'padding:3px 5px;border:1px solid var(--dsw-alias-border-l2);border-radius:4px;' +
    'background-color:var(--dsw-alias-bg-base);' +
    'background-image:linear-gradient(var(--dsw-alias-bg-overlay),var(--dsw-alias-bg-overlay));' +
    'color:var(--dsw-alias-label-primary);outline:none;resize:none;' +
    'white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;' +
    'line-height:1.4;min-height:22px;min-width:240px;max-width:min(300px,calc(100% - 16px));' +
    'overflow-x:hidden;overflow-y:auto;' +
    'box-shadow:0 0 20px color-mix(in srgb,var(--dsw-alias-label-primary) 24%,transparent),' +
    '0 2px 6px color-mix(in srgb,var(--dsw-alias-label-primary) 14%,transparent);}',
  // F2, second layer: while the plate is up the node's own glyph is hidden, so
  // a translucent theme can never show two texts. `!important` beats the inline
  // `visibility` the engine's renderer writes back on every re-render.
  '.km-edit-glyph-hidden{visibility:hidden!important;}',
  /*
   * M7 / R4 — the docking fallback. The plate parks at the top of the canvas and
   * this layer draws an arrow to the node that owns the edit, so "docked" can
   * never be mistaken for "the editor is somewhere unrelated".
   */
  '.km-edit-dock-line{position:absolute;left:0;top:0;width:100%;height:100%;' +
    'pointer-events:none;z-index:5;overflow:visible;}',
  '.km-edit-dock-line line{stroke:var(--dsw-alias-state-warn-primary);stroke-width:2;' +
    'stroke-dasharray:6 4;}',
  '.km-edit-dock-line circle{fill:var(--dsw-alias-state-warn-primary);}',
  '.km-inline-editor[data-km-edit-state="docked"]{z-index:7;}',
].join('\n')

/** Clamp one number into `[min, max]`; non-finite input yields `min`. */
function kmEditClamp(value, min, max) {
  var number = typeof value === 'number' && isFinite(value) ? value : min
  if (!(max >= min)) max = min
  if (number < min) return min
  if (number > max) return max
  return number
}

/** Canvas box in CSS pixels (0×0 when the element is not laid out yet). */
function kmEditCanvasBox(canvasEl) {
  var box = { width: 0, height: 0, left: 0, top: 0 }
  try {
    if (canvasEl && typeof canvasEl.getBoundingClientRect === 'function') {
      var rect = canvasEl.getBoundingClientRect()
      box.width = isFinite(rect.width) ? rect.width : 0
      box.height = isFinite(rect.height) ? rect.height : 0
      box.left = isFinite(rect.left) ? rect.left : 0
      box.top = isFinite(rect.top) ? rect.top : 0
    }
  } catch (error) {
    box = { width: 0, height: 0, left: 0, top: 0 }
  }
  return box
}

/**
 * Offset from the canvas' top-left to the paper's top-left, in canvas pixels.
 *
 * `node.getRenderBox()` / `getRenderBox('TextRenderer')` return PAPER coordinates
 * (see core/node.js `getRenderBox`: `Matrix.getCTM(renderContainer, 'paper')
 * .transformBox(contentBox)`). The paper is mounted at 0,0 of the render target,
 * which is the host div filling the canvas, so this offset is normally (0,0) —
 * measured anyway so a future padding/inset cannot silently shift the plate.
 */
function kmEditPaperOffset(minder, canvasEl) {
  var offset = { left: 0, top: 0 }
  try {
    var canvasRect = canvasEl && canvasEl.getBoundingClientRect ? canvasEl.getBoundingClientRect() : null
    var target = minder && typeof minder.getRenderTarget === 'function' ? minder.getRenderTarget() : null
    var targetRect = target && typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect() : null
    if (canvasRect && targetRect) {
      offset.left = (targetRect.left || 0) - (canvasRect.left || 0)
      offset.top = (targetRect.top || 0) - (canvasRect.top || 0)
    }
  } catch (error) {
    offset = { left: 0, top: 0 }
  }
  return offset
}

/**
 * One measured rectangle, or `null` when the element is not laid out.
 * @param {object} element
 * @returns {{left:number,top:number,width:number,height:number}|null}
 */
function kmEditMeasureRect(element) {
  try {
    if (!element || typeof element.getBoundingClientRect !== 'function') return null
    var rect = element.getBoundingClientRect()
    if (!rect) return null
    if (!isFinite(rect.left) || !isFinite(rect.top)) return null
    /*
     * M6 (P0) — A ZERO-DIMENSION RECT IS "NOT READY", NOT "AT 0,0".
     *
     * This is the direct cause of the doubled offset the user reported: on the
     * frame the plate mounts, `getBoundingClientRect()` can answer
     * `{left:0, top:0, width:0, height:0}`. The calibration then computed
     * `dx = nodeRect.left − (0 + inset)`, i.e. it treated "not measured" as
     * "measured at the canvas origin" and added the node's own coordinates to
     * the plate a second time. Rejecting the box makes the caller SKIP the
     * correction (and try one more frame) instead of poisoning the bias.
     */
    if (!(rect.width > 0) || !(rect.height > 0)) return null
    return {
      left: rect.left,
      top: rect.top,
      width: isFinite(rect.width) ? rect.width : 0,
      height: isFinite(rect.height) ? rect.height : 0,
    }
  } catch (error) {
    return null
  }
}

/**
 * Apply an SVG/`DOMMatrix`-shaped matrix to one point. PURE.
 *
 * `getScreenCTM()` hands back `{a,b,c,d,e,f}` (an `SVGMatrix` in old engines, a
 * `DOMMatrix` in current ones) — this reads the six fields directly instead of
 * calling `transformPoint`, because jsdom and the stub harness have no matrix
 * objects at all and a plain object is what the assertions feed it.
 *
 * @param {{a:number,b:number,c:number,d:number,e:number,f:number}} matrix
 * @param {number} x
 * @param {number} y
 * @returns {{x:number,y:number}|null}
 */
function kmEditMatrixPoint(matrix, x, y) {
  if (!matrix) return null
  var a = matrix.a
  var b = matrix.b
  var c = matrix.c
  var d = matrix.d
  var e = matrix.e
  var f = matrix.f
  if (![a, b, c, d, e, f].every(function (value) { return typeof value === 'number' && isFinite(value) })) {
    return null
  }
  return { x: a * x + c * y + e, y: b * x + d * y + f }
}

/**
 * M6 (P0) — the node's text box in CONTAINER-LOCAL pixels, through
 * `getScreenCTM()`.
 *
 * WHY THIS ROUTE (the fix for "编辑框跟节点错位"):
 *   · `element.getBBox()` is the text in the element's OWN user units;
 *   · `element.getScreenCTM()` maps those units to the page, already carrying
 *     every ancestor `transform` — the camera pan and the zoom live on SVG
 *     groups, not on our HTML plate, so no tier has to guess which space it is
 *     in;
 *   · the SVG root's own CTM gives the user-space origin in the SAME space, so
 *     subtracting it cancels any page-scroll offset the two matrices share;
 *   · the root's client box minus the container's client box moves the result
 *     into the coordinates the plate's `left`/`top` are expressed in.
 *
 * Neither the container nor the SVG has to be on screen for this to be
 * consistent: everything is a difference of two measurements taken in one pass.
 *
 * @param {Element} element - the node's `<g>`/`<text>` SVG element.
 * @param {Element} containerEl - the positioned wrapper the plate lives in.
 * @returns {{left:number,top:number,width:number,height:number,source:string}|null}
 */
function kmEditScreenCTMRect(element, containerEl) {
  try {
    if (!element || typeof element.getBBox !== 'function' || typeof element.getScreenCTM !== 'function') return null
    if (!containerEl || typeof containerEl.getBoundingClientRect !== 'function') return null
    var root = element.ownerSVGElement || element
    if (!root || typeof root.getScreenCTM !== 'function') return null
    var matrix = element.getScreenCTM()
    var rootMatrix = root.getScreenCTM()
    var origin = kmEditMatrixPoint(rootMatrix, 0, 0)
    if (!matrix || !origin) return null
    var box = element.getBBox()
    if (!box || !(box.width > 0) || !(box.height > 0)) return null
    var corners = [
      [box.x, box.y],
      [box.x + box.width, box.y],
      [box.x, box.y + box.height],
      [box.x + box.width, box.y + box.height],
    ]
    var minX = Infinity
    var minY = Infinity
    var maxX = -Infinity
    var maxY = -Infinity
    for (var i = 0; i < corners.length; i += 1) {
      var point = kmEditMatrixPoint(matrix, corners[i][0], corners[i][1])
      if (!point) return null
      if (point.x < minX) minX = point.x
      if (point.y < minY) minY = point.y
      if (point.x > maxX) maxX = point.x
      if (point.y > maxY) maxY = point.y
    }
    var rootRect = root.getBoundingClientRect()
    var containerRect = containerEl.getBoundingClientRect()
    if (!rootRect || !containerRect) return null
    var width = maxX - minX
    var height = maxY - minY
    if (!(width > 0) || !(height > 0)) return null
    return {
      left: (minX - origin.x) + (rootRect.left - containerRect.left),
      top: (minY - origin.y) + (rootRect.top - containerRect.top),
      width: width,
      height: height,
      source: 'ctm',
    }
  } catch (error) {
    return null
  }
}

/**
 * The node's text box in container-local pixels, or `null` when it cannot be
 * measured through the CTM (no glyph element yet — the caller must treat that as
 * "not ready", never as the origin).
 *
 * @param {object} node - engine node.
 * @param {Element} containerEl - the positioned wrapper the plate lives in.
 * @returns {{left:number,top:number,width:number,height:number,source:string}|null}
 */
function kmEditNodeScreenRect(node, containerEl) {
  var element = kmNodeTextElement(node)
  if (!element) return null
  return kmEditScreenCTMRect(element, containerEl)
}

/**
 * The node's text box as a raw client rect (`getBoundingClientRect`), or `null`.
 *
 * The FALLBACK for hosts where the CTM route cannot answer — a stub DOM without
 * `getBBox`/`getScreenCTM`, or an engine build whose text element is not an SVG
 * node. It is still a *measured* box in one consistent space (the client), so
 * the calibration delta between it and the plate's client rect is valid; what it
 * loses is only the guarantee that ancestors cannot confuse the tier-based
 * placement, which the CTM route provides.
 *
 * @param {object} node
 * @returns {{left:number,top:number,width:number,height:number}|null}
 */
function kmEditNodeClientRect(node) {
  return kmEditMeasureRect(kmNodeTextElement(node))
}

/**
 * Border + padding of the plate, i.e. the distance from its border box to where
 * its text begins. Measured live when the host exposes `getComputedStyle`,
 * otherwise the CSS constants (which the stylesheet guarantees).
 */
function kmEditContentInset(element) {
  var inset = { left: KM_EDIT_INSET_LEFT, top: KM_EDIT_INSET_TOP }
  try {
    var view = typeof window !== 'undefined' ? window : null
    if (!element || !view || typeof view.getComputedStyle !== 'function') return inset
    var computed = view.getComputedStyle(element)
    if (!computed) return inset
    var borderLeft = parseFloat(computed.borderLeftWidth)
    var paddingLeft = parseFloat(computed.paddingLeft)
    var borderTop = parseFloat(computed.borderTopWidth)
    var paddingTop = parseFloat(computed.paddingTop)
    if (isFinite(borderLeft) && isFinite(paddingLeft)) inset.left = borderLeft + paddingLeft
    if (isFinite(borderTop) && isFinite(paddingTop)) inset.top = borderTop + paddingTop
  } catch (error) {
    return inset
  }
  return inset
}

/**
 * One self-calibration step (M6 / P0). PURE: no DOM, no timers, no state — the
 * whole policy is assertable with two rectangles (G1–G4 in NOTES-M5a.md §8).
 *
 * The measurement it trusts is a DELTA between two `getBoundingClientRect()`
 * results, so it does not matter which coordinate space a placement tier
 * answered in: if the plate is painted 250px too far right, `dx` is −250 and
 * adding it lands the plate exactly where the node is. That is the whole reason
 * this exists next to the (kept) tier logic.
 *
 * @param {object} input
 * @param {{left:number,top:number}} input.nodeRect - the node TEXT box, measured.
 * @param {{left:number,top:number}} input.editorRect - the plate's border box.
 * @param {{left:number,top:number}} [input.inset] - content inset (see above).
 * @param {number} [input.attempt] - corrections already applied to this box.
 * @param {number} [input.maxAttempts] - budget before giving up.
 * @param {boolean} [input.ignoreX] - the horizontal placement was clamped to
 *   keep the plate on screen; correcting X would fight that on purpose, so the
 *   horizontal axis is accepted as-is (a visibility compromise, not a defect).
 * @returns {{status:'aligned'|'adjust'|'give-up'|'unknown', dx:number, dy:number,
 *   attempt:number}} `adjust` carries the delta to ADD to left/top.
 */
function kmEditCalibrate(input) {
  var settings = input || {}
  var nodeRect = settings.nodeRect || null
  var editorRect = settings.editorRect || null
  var inset = settings.inset || { left: KM_EDIT_INSET_LEFT, top: KM_EDIT_INSET_TOP }
  var attempt = typeof settings.attempt === 'number' && settings.attempt >= 0 ? settings.attempt : 0
  var maxAttempts = typeof settings.maxAttempts === 'number' && settings.maxAttempts >= 0
    ? settings.maxAttempts
    : KM_EDIT_CALIBRATE_ROUNDS
  var ignoreX = settings.ignoreX === true
  if (!nodeRect || !editorRect) return { status: 'unknown', dx: 0, dy: 0, attempt: attempt }
  /*
   * A glyph that reports a zero-sized box is GONE (the node was deleted while
   * the plate was up, or the renderer unmounted it). It is not a reference
   * position, so this must answer "unknown" — correcting against (0,0) would
   * shove the plate into the corner and then "give up" on an editor the user is
   * still typing into.
   */
  if (typeof nodeRect.width === 'number' && isFinite(nodeRect.width) && nodeRect.width <= 0) {
    return { status: 'unknown', dx: 0, dy: 0, attempt: attempt }
  }
  if (typeof nodeRect.height === 'number' && isFinite(nodeRect.height) && nodeRect.height <= 0) {
    return { status: 'unknown', dx: 0, dy: 0, attempt: attempt }
  }

  var dx = nodeRect.left - (editorRect.left + (inset.left || 0))
  var dy = nodeRect.top - (editorRect.top + (inset.top || 0))
  if (!isFinite(dx) || !isFinite(dy)) return { status: 'unknown', dx: 0, dy: 0, attempt: attempt }

  var alignedX = ignoreX || Math.abs(dx) <= KM_EDIT_CALIBRATE_TOLERANCE_X
  var alignedY = Math.abs(dy) <= KM_EDIT_CALIBRATE_TOLERANCE_Y
  if (alignedX && alignedY) return { status: 'aligned', dx: dx, dy: dy, attempt: attempt }
  if (attempt >= maxAttempts) return { status: 'give-up', dx: dx, dy: dy, attempt: attempt }
  return { status: 'adjust', dx: dx, dy: dy, attempt: attempt }
}

/** The SVG `<g>` that holds one node's text glyphs, or null. */
function kmNodeTextElement(node) {
  if (!node) return null
  try {
    var group = typeof node.getTextGroup === 'function' ? node.getTextGroup() : null
    var element = group && typeof group.getNode === 'function' ? group.getNode() : null
    if (element && element.classList) return element
  } catch (error) {
    // fall through to the renderer lookup
  }
  try {
    var renderer = typeof node.getRenderer === 'function' ? node.getRenderer('TextRenderer') : null
    var shape = renderer && typeof renderer.getRenderShape === 'function' ? renderer.getRenderShape() : null
    var shapeNode = shape && typeof shape.getNode === 'function' ? shape.getNode() : null
    if (shapeNode && shapeNode.classList) return shapeNode
  } catch (error) {
    // no renderer yet
  }
  return null
}

/**
 * M7 (P0) — the node's OUTER FRAME element: the rounded rect (kity renders it
 * as a `<rect>` or, for a circle theme, a `<path>`) that the user calls "the
 * node".
 *
 * WHY this and not the text: an empty node is rendered by the core as a single
 * space, and a space has no glyph, so the text element's box is 0×0 (or a
 * 1×fontSize sliver) while the frame is a perfectly real box. Measuring the
 * text box for an empty node is what produced the "编辑框跟节点错位" report and
 * why the M6 calibration could never fire on it.
 *
 * @param {object} node - engine node.
 * @returns {Element|null} the `OutlineRenderer`'s shape node, or null.
 */
function kmNodeOutlineElement(node) {
  if (!node) return null
  try {
    var renderer = typeof node.getRenderer === 'function' ? node.getRenderer('OutlineRenderer') : null
    var shape = renderer && typeof renderer.getRenderShape === 'function' ? renderer.getRenderShape() : null
    var element = shape && typeof shape.getNode === 'function' ? shape.getNode() : null
    if (element) return element
  } catch (error) {
    // fall through: a renderer that is not drawn yet
  }
  return null
}

/**
 * The element to MEASURE for one node, in order of authority:
 *
 *   1. the outline/body shape (`kmNodeOutlineElement`) — real for empty nodes;
 *   2. the node's render container `<g>` — its bbox still has the node's size;
 *   3. the text glyph group — LAST, and only because a stub host (the unit
 *      harness) has no renderers at all. On a real engine it is never reached
 *      for an empty node, which is the whole point of this file's M7 note.
 *
 * @param {object} node
 * @returns {Element|null}
 */
function kmNodeFrameElement(node) {
  var outline = kmNodeOutlineElement(node)
  if (outline) return outline
  try {
    var container = typeof node.getRenderContainer === 'function' ? node.getRenderContainer() : null
    var containerNode = container && typeof container.getNode === 'function' ? container.getNode() : null
    if (containerNode && containerNode.classList) return containerNode
  } catch (error) {
    // no render container yet
  }
  return kmNodeTextElement(node)
}

/**
 * The node's OUTER FRAME as a raw CLIENT rect (`getBoundingClientRect`), or
 * `null` when it cannot be measured (not laid out yet).
 *
 * A client rect is deliberate: the plate is also measured with
 * `getBoundingClientRect()`, so the difference between the two is a pure screen
 * delta that needs no knowledge of which coordinate space any tier answered in
 * — and no assumption about the pan, the zoom or the containing block.
 *
 * @param {object} node
 * @returns {{left:number,top:number,width:number,height:number}|null}
 */
function kmNodeFrameRect(node) {
  return kmEditMeasureRect(kmNodeFrameElement(node))
}

/**
 * Hide/restore the edited node's own glyph (F2).
 *
 * `visibility:hidden` (not `display:none`) keeps the SVG layout, so every
 * placement tier keeps measuring the real text box while the plate is up, and
 * the engine's own `setVisible(true)` on the next re-render cannot undo it
 * because the stylesheet rule is `!important`.
 *
 * @param {object} node - engine node.
 * @param {boolean} hidden - true while the editor is open.
 * @returns {boolean} whether a glyph element was found (assertable).
 */
function kmSetNodeTextHidden(node, hidden) {
  var element = kmNodeTextElement(node)
  if (!element) return false
  try {
    if (hidden === true) element.classList.add(KM_EDIT_GLYPH_CLASS)
    else element.classList.remove(KM_EDIT_GLYPH_CLASS)
    return true
  } catch (error) {
    return false
  }
}

/**
 * Screen rectangle of one node's rendered text, relative to `canvasEl`.
 *
 * Four tiers, in the reference's own order of authority (see the file header):
 *
 *   1a `glyph`   — the real DOM box of the text glyph `<g>`: follows zoom/pan by
 *                  construction. Rejected for empty/space-only text, whose SVG
 *                  box is 0–1px wide.
 *   1b `textbox` — `node.getRenderBox('TextRenderer')` in paper coordinates,
 *                  exactly what the reference editor positions itself on. The
 *                  core renders `''` as `' '` (core text.js: `textArr = nodeText
 *                  ? nodeText.split('\n') : [' ']`) and floors the box at
 *                  1 × fontSize, so this tier always has a real box.
 *   2  `layout`  — `node.getLayoutBox()` through `Matrix.getCTM(renderContainer,
 *                  'paper')`. NOTE: the paper's viewport matrix alone does NOT
 *                  include the pan (the camera translate lives on the render
 *                  container), so using it by itself lands a node at the
 *                  canvas' top-left after a pan — that was the reported
 *                  "编辑框跑到左上角" bug.
 *   3  `group`   — `node.getRenderBox()` (the node's whole content box, paper
 *                  coordinates) when the text renderer alone is missing.
 *   4  `center`  — the canvas' visual centre. NEVER (0,0): the old code clamped
 *                  a rejected measurement to `Math.max(2, …)` and painted the
 *                  plate in the corner.
 *
 * ⚠️ KNOWN MIXED SPACE (M6): 1a answers in CANVAS-relative pixels while 1b/3
 * add `kmEditPaperOffset` to PAPER coordinates, and 2 answers through the CTM.
 * Those three are not guaranteed to share a space, and in the shipped product
 * they did not: whichever tier won decided where the plate landed, which is how
 * one node's editor ended up ~250px to the right of its node.
 *
 * M7 therefore added tier -1 (`frame`): the node's OutlineRenderer element
 * measured with `getBoundingClientRect()`, i.e. a real client box that exists
 * for EMPTY nodes too (their `<text>` box is 0×0 and was the reason the M6
 * calibration never fired on them). Every tier below it is only a fallback for
 * a host without a renderer tree, and a returning caller must treat the result
 * as a STARTING GUESS: the inline editor measures the real box after mount
 * (`alignPass`, every frame) and moves the plate by the measured delta.
 *
 * @param {object} minder
 * @param {object} node - a kityminder node (must expose getLayoutBox()/getRenderBox()).
 * @param {object} canvasEl - the positioned wrapper the editor is rendered into.
 * @param {object} [options] - `{strict:true}` refuses the tier-4 centre fallback
 *   and answers `null` instead: the editor must not open on an invented
 *   position (B2/B3). Callers that only need "somewhere sensible" (the ring
 *   anchor) keep the default.
 * @returns {{left:number,top:number,width:number,height:number,fontSize:number,
 *   source:string,clamped:boolean}|null} always a usable rect, or `null` in
 *   strict mode when no node-derived box exists.
 */
function kmNodeTextRect(minder, node, canvasEl, options) {
  var settings = options || {}
  var strict = settings.strict === true
  var canvas = kmEditCanvasBox(canvasEl)
  var width = canvas.width
  var height = canvas.height
  var offset = kmEditPaperOffset(minder, canvasEl)
  var box = null
  var source = 'center'

  /**
   * Reject a candidate that cannot be a node box; keep the first usable one.
   * `allowOrigin` exempts the (0,0) rejection for tiers that measured a real
   * client box (a node may legitimately sit at the canvas origin).
   */
  function take(candidate, tier, allowOrigin) {
    if (box || !candidate) return
    var w = isFinite(candidate.width) ? candidate.width : 0
    var h = isFinite(candidate.height) ? candidate.height : 0
    var left = isFinite(candidate.left) ? candidate.left : 0
    var top = isFinite(candidate.top) ? candidate.top : 0
    // Degenerate: an empty glyph (width 0) or a translated-but-empty box.
    if (w <= 0 || h <= 0) return
    // A box as large as the whole canvas is the paper/group, not the text.
    if (width > 0 && w >= width - 1 && h >= height - 1) return
    // The origin of the paper is NOT a node position: if a tier only produced
    // (0,0) it failed to carry the pan, so it must not win.
    if (allowOrigin !== true && left === 0 && top === 0) return
    box = { left: left, top: top, width: w, height: h }
    source = tier
  }

  if (node && typeof node === 'object') {
    /*
     * ---- tier -1 (M7): the node's OUTER FRAME, measured in CLIENT space ----
     *
     * Highest authority, above every coordinate-space tier below, because it is
     * the only one that answers for an EMPTY node: the core renders `''` as a
     * single space whose glyph box is 0×0, while the outline keeps the node's
     * real size. The box is expressed in the same space as the canvas rect, so
     * the subtraction is a pure screen delta (pan and zoom are already inside
     * both measurements).
     */
    try {
      var frameRect = kmNodeFrameRect(node)
      var frameBase = canvasEl && typeof canvasEl.getBoundingClientRect === 'function'
        ? canvasEl.getBoundingClientRect()
        : null
      if (frameRect && frameBase && isFinite(frameBase.left) && isFinite(frameBase.top)) {
        take({
          left: frameRect.left - frameBase.left,
          top: frameRect.top - frameBase.top,
          width: frameRect.width,
          height: frameRect.height,
        }, 'frame', true)
      }
    } catch (error) {
      // the tiers below still produce a usable guess
    }

    /*
     * ---- tier 0 (M6): the node's text box through `getScreenCTM()` ----
     * Highest authority because it is the only tier that CANNOT be in the wrong
     * space: it asks the browser for the element's transform to the page and
     * subtracts the same-origin measurement of the SVG root, so pan, zoom and
     * any ancestor transform are already inside the answer, and the result is
     * expressed in exactly the coordinates the plate's `left`/`top` use.
     */
    try {
      var ctmBox = kmEditNodeScreenRect(node, canvasEl)
      if (ctmBox) take(ctmBox, 'ctm')
    } catch (error) {
      // tier 1a
    }

    // ---- tier 1a: the glyph's own DOM box ----
    try {
      var element = kmNodeTextElement(node)
      var canvasRect = canvasEl && canvasEl.getBoundingClientRect ? canvasEl.getBoundingClientRect() : null
      if (element && canvasRect) {
        var glyphRect = element.getBoundingClientRect()
        take({
          left: glyphRect.left - canvasRect.left,
          top: glyphRect.top - canvasRect.top,
          width: glyphRect.width,
          height: glyphRect.height,
        }, 'glyph')
      }
    } catch (error) {
      // tier 1b
    }

    // ---- tier 1b: the text renderer's box, in paper coordinates ----
    try {
      var textBox = typeof node.getRenderBox === 'function' ? node.getRenderBox('TextRenderer') : null
      if (textBox) {
        take({
          left: textBox.x + offset.left,
          top: textBox.y + offset.top,
          width: textBox.width,
          height: textBox.height,
        }, 'textbox')
      }
    } catch (error) {
      // tier 2
    }

    // ---- tier 2: layout box through the render container's CTM ----
    try {
      var layout = typeof node.getLayoutBox === 'function' ? node.getLayoutBox() : null
      if (layout) {
        var kity = typeof window !== 'undefined' ? window.kity : null
        var matrix = null
        if (kity && kity.Matrix && typeof kity.Matrix.getCTM === 'function' && typeof node.getRenderContainer === 'function') {
          matrix = kity.Matrix.getCTM(node.getRenderContainer(), 'paper')
        }
        /*
         * NO fallback to `paper.getViewPortMatrix()` on purpose: the camera
         * translate lives on the RENDER CONTAINER (core `ViewDragger.moveTo`),
         * so the paper matrix alone maps layout coordinates to a pan-less
         * position — the exact defect class behind "编辑框跑到左上角". If the
         * CTM is unavailable this tier is skipped and tier 3 answers instead.
         */
        // Without the CTM the layout box cannot be mapped at all; handing the
        // raw layout coordinates to `take()` would be the same pan-less error.
        var mapped = matrix && typeof matrix.transformBox === 'function' ? matrix.transformBox(layout) : null
        if (mapped) {
          take({
            left: mapped.x + offset.left,
            top: mapped.y + offset.top,
            width: mapped.width,
            height: mapped.height,
          }, 'layout')
        }
      }
    } catch (error) {
      // tier 3
    }

    // ---- tier 3: the node's whole content box, in paper coordinates ----
    try {
      var groupBox = typeof node.getRenderBox === 'function' ? node.getRenderBox() : null
      if (groupBox) {
        take({
          left: groupBox.x + offset.left,
          top: groupBox.y + offset.top,
          width: groupBox.width,
          height: groupBox.height,
        }, 'group')
      }
    } catch (error) {
      // tier 4
    }
  }

  // ---- tier 4: the canvas' visual centre (never the top-left corner) ----
  if (!box) {
    /*
     * Strict callers (the inline editor) must NOT get an invented position.
     * A layout that has not settled yet used to fall through to the centre and
     * the plate appeared "somewhere weird" (B2); refusing is the honest answer,
     * because the caller can wait for the next frame and try again.
     */
    if (strict) return null
    var centresW = width > 0 ? width : 320
    var centresH = height > 0 ? height : 240
    var centreWidth = Math.min(KM_EDITOR_MIN_WIDTH, Math.max(80, centresW - 16))
    box = {
      left: Math.max(4, Math.round((centresW - centreWidth) / 2)),
      top: Math.max(4, Math.round(centresH / 2 - KM_EDITOR_MIN_HEIGHT / 2)),
      width: centreWidth,
      height: KM_EDITOR_MIN_HEIGHT,
    }
    source = 'center'
  }

  // Keep the plate reachable, and never return a box that starts at the origin.
  // Alignment with the node WINS over fitting (the reference does no clamping
  // at all): only a node that is panned out of the canvas is pulled back, and it
  // keeps ~120px / ~72px of the plate on screen while doing so.
  var clamped = false
  if (width > 0 && height > 0) {
    var maxLeft = width > 160 ? width - 120 : Math.max(4, width - 40)
    var maxTop = height > 96 ? height - 72 : Math.max(4, height - 24)
    var left = kmEditClamp(box.left, 4, maxLeft)
    var top = kmEditClamp(box.top, 4, maxTop)
    if (left !== box.left || top !== box.top) clamped = true
    box.left = left
    box.top = top
  }

  // Font: the node's own computed size, then the engine's style value, then 14.
  // Weight/style follow the node data, exactly what the reference does
  // (`input.js` `enterInputMode`: fontSize = getData('font-size') ||
  // getStyle('font-size'), plus fontWeight/fontStyle from the same node).
  var fontSize = 0
  try {
    var textElement = kmNodeTextElement(node)
    if (textElement && typeof window !== 'undefined' && window.getComputedStyle) {
      var computed = window.getComputedStyle(textElement)
      var parsed = parseFloat(computed && computed.fontSize)
      if (isFinite(parsed) && parsed > 0) fontSize = parsed
    }
  } catch (error) {
    fontSize = 0
  }
  if (!fontSize) {
    try {
      var themed = node && node.getStyle ? node.getStyle('font-size') : null
      var value = typeof themed === 'number' ? themed : parseFloat(themed)
      if (isFinite(value) && value > 0) fontSize = value
    } catch (error) {
      fontSize = 0
    }
  }
  if (!fontSize) fontSize = 14

  var fontWeight = ''
  var fontStyle = ''
  try {
    var weight = node && node.getData ? node.getData('font-weight') : null
    if (typeof weight === 'string' && weight !== '') fontWeight = weight
  } catch (error) {
    fontWeight = ''
  }
  try {
    var style = node && node.getData ? node.getData('font-style') : null
    if (typeof style === 'string' && style !== '') fontStyle = style
  } catch (error) {
    fontStyle = ''
  }

  box.fontSize = fontSize
  box.fontWeight = fontWeight
  box.fontStyle = fontStyle
  box.source = source
  box.clamped = clamped
  return box
}

/**
 * One inline-edit session: open (deferred until the node's own geometry is
 * measurable), re-measure once the layout settles, commit, cancel.
 *
 * WHY this exists as its own object (B2/B3)
 * -----------------------------------------
 * The user-reported defects are all about *ordering*, and ordering cannot be
 * asserted when it is spread over React callbacks:
 *
 *   · a node created by the key that opens the editor has no settled box yet
 *     (engine `layout()` animates the global transform and fires
 *     `layoutallfinish` from a `setTimeout`, vendor bytes @22891) ⇒ the open is
 *     DEFERRED until a node-derived box exists, with a hard
 *     `KM_EDIT_OPEN_TIMEOUT_MS` budget; on expiry nothing opens at all;
 *   · once open, the box is re-measured at least once (next animation frame)
 *     and again on every engine layout/render signal the caller forwards;
 *   · the node's text is READ on open and never written: the pre-edit value
 *     lives in `originalText`, `commit` replaces it, `cancel` restores it.
 *
 * The object has no DOM/React dependency: `measure`, `readText`, `writeText`,
 * `schedule` and `timer` are injected, so the whole policy is assertable
 * against the real source file (see `.scratch/km-m3b/verify.mjs` in the report).
 *
 * @param {object} options
 * @param {Function} options.measure - `(node) => rect|null`, rect must be
 *   node-derived (callers pass `kmNodeTextRect(…, {strict:true})`).
 * @param {Function} options.readText - `(node) => string`.
 * @param {Function} [options.writeText] - `(node, text) => void`; the only
 *   place this object can mutate the document.
 * @param {Function} [options.onOpen] - `(node, rect, info)`.
 * @param {Function} [options.onMove] - `(rect, node)` after a re-measure.
 * @param {Function} [options.onClose] - `(node, info)` exactly once per session.
 * @param {Function} [options.schedule] - frame scheduler, returns an id.
 * @param {Function} [options.unschedule] - cancels a `schedule` id.
 * @param {Function} [options.timer] - `(fn, ms) => id` for the hard deadline.
 * @param {Function} [options.cancelTimer] - cancels a `timer` id.
 * @param {Function} [options.now] - clock, defaults to `Date.now`.
 * @param {number} [options.timeout] - open budget, defaults to 300 ms.
 * @returns {object} `open/commit/cancel/remeasure/isOpen/isPending/stats/
 *   originalText/draft/dispose`.
 */
function kmCreateEditSession(options) {
  var settings = options || {}
  var timeout = typeof settings.timeout === 'number' && settings.timeout > 0
    ? settings.timeout
    : KM_EDIT_OPEN_TIMEOUT_MS
  var measure = typeof settings.measure === 'function' ? settings.measure : function () { return null }
  var readText = typeof settings.readText === 'function' ? settings.readText : function () { return '' }
  var writeText = typeof settings.writeText === 'function' ? settings.writeText : null
  var onOpen = typeof settings.onOpen === 'function' ? settings.onOpen : null
  var onMove = typeof settings.onMove === 'function' ? settings.onMove : null
  var onClose = typeof settings.onClose === 'function' ? settings.onClose : null
  var now = typeof settings.now === 'function' ? settings.now : function () { return Date.now() }
  var schedule = typeof settings.schedule === 'function'
    ? settings.schedule
    : function (fn) { return setTimeout(fn, 16) }
  var unschedule = typeof settings.unschedule === 'function'
    ? settings.unschedule
    : function (id) { clearTimeout(id) }
  var timer = typeof settings.timer === 'function'
    ? settings.timer
    : function (fn, ms) { return setTimeout(fn, ms) }
  var cancelTimer = typeof settings.cancelTimer === 'function'
    ? settings.cancelTimer
    : function (id) { clearTimeout(id) }

  /** The open session: `{node, originalText, draft, event, rect}`. */
  var live = null
  /** A pending open: `{node, draft, event, startedAt, attemptId, deadlineId}`. */
  var waiting = null
  var disposed = false
  var stats = { opens: 0, moves: 0, giveUps: 0, writes: 0, restores: 0 }

  /** Read one node's text without ever throwing. */
  function textOf(node) {
    var value = ''
    try {
      value = readText(node)
    } catch (error) {
      value = ''
    }
    if (value === null || value === undefined) return ''
    return String(value)
  }

  function clearWaiting() {
    if (!waiting) return null
    var pending = waiting
    waiting = null
    if (pending.attemptId !== null) {
      try {
        unschedule(pending.attemptId)
      } catch (error) {
        // ignore
      }
    }
    if (pending.deadlineId !== null) {
      try {
        cancelTimer(pending.deadlineId)
      } catch (error) {
        // ignore
      }
    }
    return pending
  }

  /**
   * One opening attempt: measure; open on success, re-arm on "not yet", give up
   * once the budget is spent.
   * @returns {boolean} whether the editor is open NOW.
   */
  function attempt() {
    if (!waiting || disposed) return false
    var pending = waiting
    var rect = null
    try {
      rect = measure(pending.node)
    } catch (error) {
      rect = null
    }
    if (!rect) {
      if (now() - pending.startedAt >= timeout) {
        // 静默放弃：drop the pending open, touch nothing (B2 ②/B3 ③).
        stats.giveUps += 1
        clearWaiting()
        return false
      }
      try {
        pending.attemptId = schedule(attempt)
      } catch (error) {
        pending.attemptId = null
      }
      return false
    }
    var node = pending.node
    var event = pending.event
    var draft = pending.draft === null || pending.draft === undefined ? textOf(node) : String(pending.draft)
    clearWaiting()
    live = {
      node: node,
      originalText: textOf(node), // read BEFORE any write; never written on open
      draft: draft,
      event: event,
      rect: rect,
      remeasureId: null,
    }
    stats.opens += 1
    var opening = live
    try {
      if (onOpen) onOpen(node, rect, { originalText: opening.originalText, draft: draft, event: event })
    } catch (error) {
      // a broken host callback must not corrupt the session bookkeeping
    }
    // At least one re-measure after the layout settles (B2 ①).
    if (live === opening) {
      try {
        opening.remeasureId = schedule(function () { remeasure() })
      } catch (error) {
        opening.remeasureId = null
      }
    }
    return true
  }

  /** Re-measure the open session and report the corrected rect. */
  function remeasure() {
    if (!live || disposed) return null
    var session = live
    if (session.remeasureId !== null) {
      try {
        unschedule(session.remeasureId)
      } catch (error) {
        // ignore
      }
      session.remeasureId = null
    }
    var rect = null
    try {
      rect = measure(session.node)
    } catch (error) {
      rect = null
    }
    if (!rect || live !== session) return null
    session.rect = rect
    stats.moves += 1
    try {
      if (onMove) onMove(rect, session.node)
    } catch (error) {
      // same: the host owns its own failures
    }
    return rect
  }

  function finish(info) {
    var session = live
    live = null
    if (!session) return null
    if (session.remeasureId !== null) {
      try {
        unschedule(session.remeasureId)
      } catch (error) {
        // ignore
      }
      session.remeasureId = null
    }
    try {
      if (onClose) onClose(session.node, info)
    } catch (error) {
      // a broken close callback must still leave the session closed
    }
    return session
  }

  var api = {
    /**
     * Ask for an editor on one node.
     * @param {object} node
     * @param {string|number|null} draft - initial textarea value: the trigger
     *   character for "type to edit" (B3: is NOT '' and NOT the old text), or
     *   null for "keep the node's text" (F2 / double click).
     * @param {string} [event] - the §6.2 row that asked (`type-char` / …).
     * @returns {boolean} whether the editor is open RIGHT NOW. `false` also
     *   covers "still waiting for layout" — call `isPending()` to tell them
     *   apart; either way the caller must not write anything.
     */
    open: function (node, draft, event) {
      if (disposed || !node) return false
      var value = draft === undefined || draft === null ? null : String(draft)
      var nextEvent = typeof event === 'string' && event !== '' ? event : 'open-editor'
      /*
       * A keystroke that lands while the open is still WAITING for geometry must
       * join the draft instead of replacing it: the user is already typing into
       * an editor they asked for, and "accumulate from an empty buffer" (C4) has
       * to hold across the wait window too. Only "type to edit" accumulates —
       * F2/double-click still open with the node's text.
       */
      if (waiting && waiting.node === node && value !== null && waiting.draft !== null &&
          waiting.event === 'type-char' && nextEvent === 'type-char') {
        waiting.draft = waiting.draft + value
        return false
      }
      // One editor at a time: a second request supersedes a waiting one.
      clearWaiting()
      if (live) finish({ intent: 'superseded' })
      var startedAt = now()
      waiting = {
        node: node,
        draft: value,
        event: nextEvent,
        startedAt: startedAt,
        attemptId: null,
        deadlineId: null,
      }
      var opened = attempt()
      if (!opened && waiting) {
        /*
         * Hard deadline: `schedule` may be a `requestAnimationFrame`, which a
         * backgrounded document can throttle indefinitely. The give-up must not
         * depend on a frame ever arriving.
         */
        try {
          waiting.deadlineId = timer(function () {
            if (!waiting || disposed) return
            stats.giveUps += 1
            clearWaiting()
          }, Math.max(0, timeout))
        } catch (error) {
          waiting.deadlineId = null
        }
      }
      return opened
    },

    /** Write the draft over the node (`commit-enter` / `commit-blur`), then close. */
    commit: function (value, intent) {
      if (!live || disposed) return { committed: false, text: '', restored: false, closed: false }
      var session = live
      var text = value === undefined || value === null ? session.draft : String(value)
      var committed = false
      if (text !== session.originalText && writeText) {
        try {
          writeText(session.node, text)
          committed = true
          stats.writes += 1
        } catch (error) {
          committed = false
        }
      }
      finish({
        intent: typeof intent === 'string' ? intent : 'commit-blur',
        committed: committed,
        text: text,
        originalText: session.originalText,
      })
      return { committed: committed, text: text, restored: false, closed: true }
    },

    /**
     * Drop the draft (Esc). The node was never written, so this is a no-op
     * unless something else changed the text meanwhile; then the pre-edit value
     * is written back (B1/B3: "Esc 取消 ⇒ 脚本化恢复 originalText").
     */
    cancel: function () {
      if (!live || disposed) return { committed: false, text: '', restored: false, closed: false }
      var session = live
      var current = textOf(session.node)
      var restored = false
      if (current !== session.originalText && writeText) {
        try {
          writeText(session.node, session.originalText)
          restored = true
          stats.restores += 1
        } catch (error) {
          restored = false
        }
      }
      finish({
        intent: 'cancel-esc',
        committed: false,
        text: session.originalText,
        originalText: session.originalText,
        restored: restored,
      })
      return { committed: false, text: session.originalText, restored: restored, closed: true }
    },

    /** Forwarded by the host on every engine layout/render signal. */
    remeasure: remeasure,

    isOpen: function () {
      return live !== null
    },

    isPending: function () {
      return waiting !== null
    },

    originalText: function () {
      return live ? live.originalText : null
    },

    draft: function () {
      return live ? live.draft : null
    },

    /** Assertable counters (tests read these; the product never does). */
    stats: function () {
      return {
        opens: stats.opens,
        moves: stats.moves,
        giveUps: stats.giveUps,
        writes: stats.writes,
        restores: stats.restores,
        pending: waiting !== null,
      }
    },

    /** Unmount: drop timers and the open session without any callback. */
    dispose: function () {
      disposed = true
      clearWaiting()
      live = null
    },
  }

  return api
}

/**
 * Build the inline editor component.
 * @param {object} React
 * @param {object} dictionary - `KM_DICT`
 * @returns {Function} component taking `{edit, t, canvas, onCommit, onCancel}`.
 */
function createKmInlineEditor(React, dictionary) {
  var h = React.createElement
  var FALLBACK = dictionary && dictionary.zh ? dictionary : { zh: {}, en: {} }
  // React 18 has `useLayoutEffect`; measuring in an effect (not during render)
  // keeps the first paint from flashing a wrong width.
  var useMeasureEffect = typeof React.useLayoutEffect === 'function' ? React.useLayoutEffect : React.useEffect

  function textOf(t, key) {
    if (typeof t === 'function') {
      try {
        var translated = t(key)
        if (typeof translated === 'string' && translated !== key) return translated
      } catch (error) {
        // fall through
      }
    }
    var table = FALLBACK.zh
    return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : key
  }

  /**
   * The overlay textarea.
   * @param {object} props - `edit` = `{key, rect, text, label}`; `t`;
   *   `canvas` = `{width, height}`; `onCommit(text, intent)`; `onCancel()`.
   */
  function KmInlineEditor(props) {
    var edit = props.edit || {}
    var tr = function (key) { return textOf(props.t, key) }
    var valueState = React.useState(typeof edit.text === 'string' ? edit.text : '')
    var value = valueState[0]
    var setValue = valueState[1]
    var areaRef = React.useRef(null)
    /** One commit/cancel per edit session, whatever order the events arrive in. */
    var settledRef = React.useRef(false)
    /** IME composition: Enter must reach the input method, never commit. */
    var composingRef = React.useRef(false)
    /**
     * §7.3 lock: the `Esc` that closes the candidate window arrives right after
     * `compositionend` and must not be read as "cancel my edit". One shot only —
     * see `kmCreateEscapeLock` (B1).
     */
    var escapeLockRef = React.useRef(null)
    if (escapeLockRef.current === null) escapeLockRef.current = kmCreateEscapeLock()
    /** B1: recover from a `compositionstart` whose `compositionend` never came. */
    var composeWatchdogRef = React.useRef(null)
    /*
     * A new edit session is a NEW component instance: the caller renders this
     * with `key={edit.key}`, so the draft and both guards start clean without
     * any setState-during-render dance.
     */

    var rect = edit.rect || { left: 4, top: 4, width: KM_EDITOR_MIN_WIDTH, height: KM_EDITOR_MIN_HEIGHT, fontSize: 14 }
    var canvas = props.canvas || {}
    var canvasWidth = typeof canvas.width === 'number' && canvas.width > 0 ? canvas.width : 0
    var canvasHeight = typeof canvas.height === 'number' && canvas.height > 0 ? canvas.height : 0

    /*
     * M7 (P0) — CLOSED-LOOP PLACEMENT STATE.
     *
     * `pos` is the plate's own border-box position in the positioning layer's
     * coordinates. It is written by the loop, not derived from a tier, so once
     * the first measurement lands nothing can move the plate except a measured
     * delta.
     *
     * `phase.kind`:
     *   'pending' — the plate exists but has NOT yet been proven to cover the
     *               node; it is painted with `opacity:0`, so a wrong first frame
     *               is never a frame the user can see (R2);
     *   'aligned' — measured within 2px / 4px of the node's frame;
     *   'docked'  — the closed loop could not converge; the plate parks at the
     *               top of the canvas with an arrow pointing at the node (R4).
     */
    var posRef = React.useRef({ left: null, top: null })
    var phaseState = React.useState({ kind: 'pending', rounds: 0, dx: 0, dy: 0 })
    var phase = phaseState[0]
    var setPhase = phaseState[1]
    var phaseRef = React.useRef('pending')
    /** Consecutive corrections that did NOT shrink the delta (R2's 5-frame budget). */
    var noProgressRef = React.useRef(0)
    /** Total corrections issued for this edit session (assertable read-out). */
    var correctionsRef = React.useRef(0)
    /** Consecutive frames where the style write moved nothing at all (a hostile DOM). */
    var stuckRef = React.useRef(0)
    /** The rect the plate had when the last correction was written. */
    var appliedRef = React.useRef(null)
    var frameRef = React.useRef(null)
    var deadlineRef = React.useRef(0)
    /** Node centre in layer coordinates, for the dock arrow. */
    var dockTargetRef = React.useRef(null)
    /** Which edit session the counters above belong to. */
    var sessionKeyRef = React.useRef(null)

    function setPhaseKind(kind, info) {
      phaseRef.current = kind
      setPhase({
        kind: kind,
        rounds: correctionsRef.current,
        dx: info && isFinite(info.dx) ? info.dx : 0,
        dy: info && isFinite(info.dy) ? info.dy : 0,
      })
    }

    /**
     * F5: grow with the content, cap at the reference's 300px (or the canvas),
     * then wrap; grow in height up to the canvas and scroll beyond that.
     *
     * `white-space:pre` for the measurement pass is what makes `scrollWidth`
     * report the unwrapped line width — with `pre-wrap` the content is already
     * wrapped at the current width, so `scrollWidth` would only echo that width.
     */
    function fit() {
      var area = areaRef.current
      if (!area || typeof area.getBoundingClientRect !== 'function') return
      var maxWidth = KM_EDITOR_MAX_WIDTH
      if (canvasWidth > 0) maxWidth = Math.min(maxWidth, Math.max(120, canvasWidth - 16))
      var minWidth = Math.min(KM_EDITOR_MIN_WIDTH, maxWidth)
      var natural = 0
      try {
        area.style.whiteSpace = 'pre'
        area.style.width = '0px'
        natural = area.scrollWidth || 0
      } catch (error) {
        natural = 0
      } finally {
        area.style.whiteSpace = ''
      }
      var width = kmEditClamp(natural, minWidth, maxWidth)
      area.style.width = Math.round(width) + 'px'
      var maxHeight = canvasHeight > 0 ? Math.max(KM_EDITOR_MIN_HEIGHT * 2, canvasHeight - 24) : 320
      var contentHeight = 0
      try {
        area.style.height = '0px'
        contentHeight = area.scrollHeight || 0
      } catch (error) {
        contentHeight = 0
      }
      var height = kmEditClamp(contentHeight, KM_EDITOR_MIN_HEIGHT, maxHeight)
      area.style.height = Math.round(height) + 'px'
      area.style.overflowY = contentHeight > height + 1 ? 'auto' : 'hidden'
    }

    /** The box the plate is absolutely positioned against (R1: same origin as the node). */
    function plateLayer() {
      if (props.layer && typeof props.layer.getBoundingClientRect === 'function') return props.layer
      var area = areaRef.current
      return area && area.offsetParent ? area.offsetParent : null
    }

    /** The plate's current border-box position, read back from its style. */
    function readPlate(area) {
      var left = parseFloat(area.style.left)
      var top = parseFloat(area.style.top)
      if (!isFinite(left)) left = posRef.current.left === null ? 0 : posRef.current.left
      if (!isFinite(top)) top = posRef.current.top === null ? 0 : posRef.current.top
      return { left: left, top: top }
    }

    /** Move the plate NOW (imperative: the same frame must paint the right place). */
    function writePlate(area, next) {
      posRef.current = { left: next.left, top: next.top }
      area.style.left = Math.round(next.left * 100) / 100 + 'px'
      area.style.top = Math.round(next.top * 100) / 100 + 'px'
    }

    /**
     * ONE measurement of the closed loop (R2).
     *
     * Reads the node's outer frame and the plate's own border box, both with
     * `getBoundingClientRect()`, and answers:
     *   aligned      — |dx| ≤ 2 and |dy| ≤ 4: nothing to do;
     *   adjust       — the delta was added to `left`/`top`;
     *   stuck        — the previous correction moved nothing (a DOM that does
     *                  not paint where we point it): dock;
     *   unmeasurable — one of the boxes is not on screen yet (a 0×0 plate on
     *                  its first frame): retry, NEVER "skip because it is 0".
     */
    function alignPass(apply) {
      var area = areaRef.current
      if (!area) return { status: 'unmeasurable' }
      var layer = plateLayer()
      if (!layer) return { status: 'unmeasurable' }
      var layerRect = null
      try { layerRect = layer.getBoundingClientRect() } catch (error) { layerRect = null }
      if (!layerRect || !isFinite(layerRect.left) || !isFinite(layerRect.top)) return { status: 'unmeasurable' }
      var nodeRect = edit.node ? kmNodeFrameRect(edit.node) : null
      var areaRect = kmEditMeasureRect(area)
      if (!nodeRect || !areaRect) return { status: 'unmeasurable', layerRect: layerRect, nodeRect: nodeRect }

      var dx = nodeRect.left - areaRect.left
      var dy = nodeRect.top - areaRect.top
      var info = {
        status: 'aligned',
        dx: dx,
        dy: dy,
        nodeRect: nodeRect,
        layerRect: layerRect,
        areaRect: areaRect,
      }
      if (Math.abs(dx) <= KM_EDIT_ALIGN_TOLERANCE_X && Math.abs(dy) <= KM_EDIT_ALIGN_TOLERANCE_Y) return info
      if (apply === false) return { status: 'adjust', dx: dx, dy: dy, nodeRect: nodeRect, layerRect: layerRect }

      /*
       * Progress, not rounds, is what buys more frames: following a node through
       * the engine's 600ms layout animation spends corrections every frame, and
       * that must never be read as "not converging". A plate whose position does
       * not change at all after a write, or whose delta does not shrink, is the
       * real failure mode.
       */
      var previous = appliedRef.current
      if (previous) {
        var ignoredX = Math.abs(previous.dx) > KM_EDIT_ALIGN_TOLERANCE_X && Math.abs(areaRect.left - previous.from.left) < 0.5
        var ignoredY = Math.abs(previous.dy) > KM_EDIT_ALIGN_TOLERANCE_Y && Math.abs(areaRect.top - previous.from.top) < 0.5
        stuckRef.current = ignoredX || ignoredY ? stuckRef.current + 1 : 0
        var shrank = Math.abs(dx) + Math.abs(dy) < Math.abs(previous.dx) + Math.abs(previous.dy) - 0.5
        noProgressRef.current = shrank ? 0 : noProgressRef.current + 1
        if (stuckRef.current >= 2 || noProgressRef.current > KM_EDIT_ALIGN_ROUNDS) {
          return { status: 'stuck', dx: dx, dy: dy, nodeRect: nodeRect, layerRect: layerRect }
        }
      }

      var current = readPlate(area)
      writePlate(area, { left: current.left + dx, top: current.top + dy })
      correctionsRef.current += 1
      appliedRef.current = { dx: dx, dy: dy, from: { left: areaRect.left, top: areaRect.top } }
      return { status: 'adjust', dx: dx, dy: dy, nodeRect: nodeRect, layerRect: layerRect }
    }

    /**
     * R4 — the honest fallback. The plate parks at the top of the canvas, the
     * node keeps a pointer to itself, and the status bar says so. Nothing is
     * ever painted "roughly over" the node, and the keyboard is never swallowed
     * by an invisible editor.
     */
    function dock(info) {
      stopLoop()
      var area = areaRef.current
      if (info && info.nodeRect && info.layerRect) {
        dockTargetRef.current = {
          x: info.nodeRect.left - info.layerRect.left + info.nodeRect.width / 2,
          y: info.nodeRect.top - info.layerRect.top + info.nodeRect.height / 2,
        }
      }
      posRef.current = { left: KM_EDIT_DOCK_OFFSET, top: KM_EDIT_DOCK_OFFSET }
      if (area) {
        area.style.left = KM_EDIT_DOCK_OFFSET + 'px'
        area.style.top = KM_EDIT_DOCK_OFFSET + 'px'
        area.style.right = KM_EDIT_DOCK_OFFSET + 'px'
        area.style.width = 'auto'
        area.style.maxWidth = 'none'
      }
      setPhaseKind('docked', info)
      if (typeof props.onDock === 'function') {
        try {
          props.onDock()
        } catch (error) {
          // a broken host callback must not leave the plate hidden
        }
      }
    }

    function requestFrame(fn) {
      if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(fn)
      return setTimeout(fn, 16)
    }

    function stopLoop() {
      var frame = frameRef.current
      frameRef.current = null
      if (frame === null) return
      try {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
        else clearTimeout(frame)
      } catch (error) {
        // a host without rAF cancellation leaks one callback
      }
    }

    /**
     * The loop (R2): measure every frame while the editor is open.
     *
     * It runs past convergence on purpose — a layout animation, a wheel zoom or a
     * pan moves the node while the plate stays put, and the only way to stay on
     * it is to keep measuring. The cost is two `getBoundingClientRect()` calls
     * per frame for the lifetime of an edit.
     */
    function loop() {
      frameRef.current = null
      if (phaseRef.current === 'docked') return
      var out = alignPass(true)
      if (out.status === 'aligned') {
        noProgressRef.current = 0
        stuckRef.current = 0
        appliedRef.current = null
        if (phaseRef.current !== 'aligned') setPhaseKind('aligned', out)
        frameRef.current = requestFrame(loop)
        return
      }
      if (out.status === 'adjust') {
        // Keep measuring: the node may still be animating into place.
        frameRef.current = requestFrame(loop)
        return
      }
      if (out.status === 'stuck') {
        dock(out)
        return
      }
      // unmeasurable: retry until the deadline, then dock (never "skip").
      var now = Date.now()
      if (deadlineRef.current === 0) deadlineRef.current = now + KM_EDIT_ALIGN_DEADLINE_MS
      if (now >= deadlineRef.current) {
        dock(out)
        return
      }
      frameRef.current = requestFrame(loop)
    }

    // Fit the plate to its content whenever the draft or the canvas changes.
    useMeasureEffect(function () {
      fit()
    }, [value, edit.key, canvasWidth, canvasHeight])

    /**
     * Placement: one pass BEFORE the first paint (so a correct position never
     * even flashes), then the loop. `edit.rect` changing means the shell
     * re-measured the node (layout, render, zoom, pan): the loop restarts with a
     * fresh budget and keeps following.
     */
    useMeasureEffect(function () {
      if (sessionKeyRef.current !== edit.key) {
        sessionKeyRef.current = edit.key
        correctionsRef.current = 0
      }
      noProgressRef.current = 0
      stuckRef.current = 0
      appliedRef.current = null
      deadlineRef.current = 0
      if (phaseRef.current === 'docked') return undefined
      var area = areaRef.current
      // The tiers' guess is only the starting point: the pass below replaces it
      // with a measured position before the browser paints.
      if (area && posRef.current.left === null) {
        writePlate(area, {
          /*
           * M7: NO content-inset nudge here. The plate's BORDER box is the thing
           * that must sit on the node's OUTER FRAME (that is what the user calls
           * "节点", and it is what R3 asserts), so subtracting the 6/4 content
           * inset would leave a 6px/4px error on exactly the frames where the
           * tier was already right. The nudge belonged to the old policy in
           * which the plate's CONTENT box had to sit on the node's TEXT box.
           */
          left: Math.max(2, rect.left),
          top: Math.max(2, rect.top),
        })
      }
      var immediate = alignPass(true)
      if (immediate.status === 'aligned') setPhaseKind('aligned', immediate)
      else if (immediate.status === 'stuck') {
        dock(immediate)
        return undefined
      }
      stopLoop()
      frameRef.current = requestFrame(loop)
      return stopLoop
    }, [edit.key, edit.rect])

    // Focus and select everything as soon as the overlay exists.
    React.useEffect(function () {
      // The shell needs the draft even if the user never touches the keyboard
      // (Esc/Enter can arrive from the canvas path — see B1).
      publishDraft(typeof edit.text === 'string' ? edit.text : '')
      var area = areaRef.current
      if (!area || typeof area.focus !== 'function') return
      try {
        area.focus()
        if (typeof area.select === 'function') area.select()
        else if (typeof area.setSelectionRange === 'function') area.setSelectionRange(0, area.value.length)
      } catch (error) {
        // a host that refuses focus leaves the editor usable by pointer
      }
    }, [edit.key])

    function settle(text, intent) {
      if (settledRef.current) return
      settledRef.current = true
      if (typeof props.onCommit === 'function') props.onCommit(text, typeof intent === 'string' ? intent : 'commit-blur')
    }

    function cancel() {
      if (settledRef.current) return
      settledRef.current = true
      if (typeof props.onCancel === 'function') props.onCancel()
    }

    /** True while an IME composition owns the keyboard (§7.3). */
    function isComposing(event) {
      if (composingRef.current === true) return true
      if (event && event.isComposing === true) return true
      if (event && event.keyCode === 229) return true
      return false
    }

    /**
     * Esc gets an extra window after `compositionend`: the keystroke that closes
     * the candidate list is the same key that would cancel the edit (§7.3, A5).
     * The window swallows AT MOST ONE Esc (B1).
     */
    function isEscapeLocked(event) {
      if (isComposing(event)) return true
      var lock = escapeLockRef.current
      return !!lock && lock.check() === true
    }

    function armEscapeLock() {
      if (escapeLockRef.current) escapeLockRef.current.arm()
    }

    /** Publish the live draft, so the shell can commit/cancel without the textarea. */
    function publishDraft(text) {
      if (typeof props.onDraft !== 'function') return
      try {
        props.onDraft(typeof text === 'string' ? text : '')
      } catch (error) {
        // a broken host callback must not break typing
      }
    }

    function updateValue(next) {
      setValue(next)
      publishDraft(next)
    }

    /*
     * A stranded composition flag disables BOTH Esc and Enter for the rest of
     * the session (`swallow-key`), which is exactly the "Esc doesn't cancel"
     * report. The watchdog is the only way back if `compositionend` was lost
     * (e.g. the candidate window was closed by clicking another window).
     */
    function clearComposing() {
      composingRef.current = false
      if (composeWatchdogRef.current !== null) {
        clearTimeout(composeWatchdogRef.current)
        composeWatchdogRef.current = null
      }
    }

    function beginComposing() {
      composingRef.current = true
      // A fresh composition invalidates any leftover candidate-closing lock.
      if (escapeLockRef.current) escapeLockRef.current.release()
      if (composeWatchdogRef.current !== null) clearTimeout(composeWatchdogRef.current)
      composeWatchdogRef.current = setTimeout(function () {
        composeWatchdogRef.current = null
        composingRef.current = false
      }, KM_COMPOSE_STUCK_MS)
    }

    // Timers belong to this instance; drop them with it.
    React.useEffect(function () {
      return function () {
        if (composeWatchdogRef.current !== null) clearTimeout(composeWatchdogRef.current)
        composeWatchdogRef.current = null
      }
    }, [])

    /**
     * One keystroke, routed through the shared table (see ./fsm.js).
     *
     *   cancel-edit   → Esc outside a composition: drop the draft (§6.2 M08)
     *   commit-edit   → Enter: commit and EXIT (M07). It never creates a node —
     *                   creating one is `normal::Enter` (2026-12-26 correction)
     *   soft-newline  → Shift+Enter: a `\n` inside the node (M12)
     *   swallow-key   → Tab / Shift+Tab / block rows: consumed, no effect (M09)
     *   passthrough   → the textarea's own editing keys
     */
    function handleKeyDown(event) {
      if (!event) return
      // Only Esc may consume the one-shot IME lock; computing it for every key
      // would let an Enter spend it and make the next Esc cancel a live preedit.
      var isEscapeKey = event.key === 'Escape' || event.key === 'Esc' || event.keyCode === 27
      var intent = kmTextEditIntent({
        key: event.key,
        keyCode: event.keyCode,
        shiftKey: event.shiftKey === true,
        ctrlKey: event.ctrlKey === true,
        metaKey: event.metaKey === true,
        altKey: event.altKey === true,
        composing: isComposing(event),
        escapeLocked: isEscapeKey ? isEscapeLocked(event) : false,
      })
      if (intent === 'cancel-edit') {
        event.preventDefault()
        event.stopPropagation()
        cancel()
        return
      }
      if (intent === 'commit-edit') {
        event.preventDefault()
        event.stopPropagation()
        settle(value, 'commit-enter')
        return
      }
      if (intent === 'soft-newline') {
        // The textarea inserts the newline itself; the canvas must not see it.
        event.stopPropagation()
        return
      }
      if (intent === 'swallow-key') {
        // §6.2 M09: Tab inserts no tab character, creates no node, moves no focus.
        event.preventDefault()
        event.stopPropagation()
        return
      }
      // Every other key belongs to the textarea; keep the canvas out of it.
      event.stopPropagation()
    }

    function handleBlur() {
      // Losing focus commits, the way the reference editors behave. A blur also
      // ends any composition this instance was tracking: after that its
      // `compositionend` may never arrive here, and a stranded flag would make
      // both Esc and Enter no-ops (B1).
      clearComposing()
      settle(value, 'commit-blur')
    }

    /*
     * Position (M7): the plates's border box is placed EXACTLY on the node's
     * outer frame — the same box the loop measures and the user calls "节点".
     * The tiers only supply the first guess, and that frame is painted with
     * `opacity:0` until the loop has proven the alignment (R2), so a wrong guess
     * is never a visible frame.
     *
     * The old "keep 60% of the plate on screen" clamp stays GONE: it pulled the
     * plate away from its node, which is the reported defect. A node that is
     * panned out of the canvas therefore takes its plate with it (the canvas
     * clips both) instead of leaving the plate misaligned in view.
     */
    var docked = phase.kind === 'docked'
    var pending = phase.kind === 'pending'
    var pos = posRef.current
    var plateStyle = {
      left: (pos.left === null ? Math.max(2, rect.left) : pos.left) + 'px',
      top: (pos.top === null ? Math.max(2, rect.top) : pos.top) + 'px',
      // R2: the first frame must never be a frame the user can see misaligned.
      opacity: pending ? 0 : 1,
      // Longhands, not the `font` shorthand: `font: 14px/1.4 inherit` is
      // invalid CSS (a shorthand family cannot be `inherit`), so the whole
      // declaration would be dropped and the editor would ignore the node's
      // size — that was part of F5.
      fontSize: (rect.fontSize || 14) + 'px',
      lineHeight: '1.4',
      fontFamily: 'inherit',
      fontWeight: rect.fontWeight || 'inherit',
      fontStyle: rect.fontStyle || 'inherit',
    }
    if (docked) {
      // R4: full width at the top of the canvas, never near the node.
      plateStyle.left = KM_EDIT_DOCK_OFFSET + 'px'
      plateStyle.top = KM_EDIT_DOCK_OFFSET + 'px'
      plateStyle.right = KM_EDIT_DOCK_OFFSET + 'px'
      plateStyle.width = 'auto'
      plateStyle.maxWidth = 'none'
    }
    var plate = h('textarea', {
      'data-km-mindmap': 'editor',
      // Observable state for the real-browser test (and for support tickets).
      'data-km-edit-state': phase.kind,
      'data-km-edit-rounds': String(phase.rounds || 0),
      'data-km-edit-dx': String(Math.round((phase.dx || 0) * 10) / 10),
      'data-km-edit-dy': String(Math.round((phase.dy || 0) * 10) / 10),
      'aria-label': edit.label || tr('panel.text'),
      className: 'km-inline-editor',
      ref: areaRef,
      value: value,
      spellCheck: false,
      style: plateStyle,
      onChange: function (event) { updateValue(event.target.value) },
      onInput: function (event) { updateValue(event.target.value) },
      onKeyDown: handleKeyDown,
      onBlur: handleBlur,
      onCompositionStart: function () { beginComposing() },
      onCompositionEnd: function (event) {
        clearComposing()
        armEscapeLock()
        if (event && typeof event.target.value === 'string') updateValue(event.target.value)
      },
    })
    /*
     * R4's second half: a docked plate draws a dashed pointer to the node it
     * belongs to, so "docked" can never look like "the editor went somewhere
     * unrelated". The layer is the canvas, so its coordinates are the plate's.
     */
    var target = dockTargetRef.current
    if (!docked || !target || typeof React.Fragment === 'undefined') return plate
    var line = h('svg', { className: 'km-edit-dock-line', 'aria-hidden': 'true' },
      h('line', {
        x1: KM_EDIT_DOCK_OFFSET + 6,
        y1: KM_EDIT_DOCK_OFFSET + 24,
        x2: String(Math.round(target.x)),
        y2: String(Math.round(target.y)),
      }),
      h('circle', { cx: String(Math.round(target.x)), cy: String(Math.round(target.y)), r: '4' }))
    return h(React.Fragment, null, line, plate)
  }

  return KmInlineEditor
}
