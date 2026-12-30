/*
 * KM mindmap ring hotbox — authored source, concatenated into lib/client.js by
 * lib/km/build.mjs (the single-classic-script constraint is documented in
 * ./Body.js).
 *
 * WHY THIS FILE EXISTS (design Q-004 interaction-spec.md §4.1/§4.2, §6.2
 * M15–M18/M21, §10.1 G3)
 * -------------------------------------------------------------------------
 * The engine only provides command names plus the `contextmenu` arrays of its
 * modules (§4.3); it renders no menu of any kind. The reference product's live
 * build pops a RING menu on Space and on a right click that did not move
 * (§4.1 ①–⑨). This file is that ring: the item table, the greying rules, the
 * geometry and the component. Nothing here is copied from the GPL-2.0 reference
 * shell — the behaviour is (§4.2) and so is the item naming (§0.3 rule 1 allows
 * the Chinese wording).
 *
 * THE ITEM SET — read out of the LIVE bundle (S1), not from memory
 * -----------------------------------------------------------------
 * The live shell registers its ring by calling `hotbox.state("main")` and then
 * `state.button({…})` once per item. Every row below cites its byte offset in
 * the captured live bundle (`.scratch/ux-site/site.js`; the same artifact is
 * S1 of interaction-spec.md), so the table is evidence, not recollection:
 *
 *   main page
 *     top    撤销    Ctrl+Z          enable: history.hasUndo            @881766
 *     top    重做    Ctrl+Y          enable: history.hasRedo            @881849
 *     top    优先级  P   next:priority enable: queryState('priority')!=-1 @890093
 *     top    进度    G   next:progress enable: queryState('progress')!=-1 @890646
 *     center 编辑    F2              enable: queryState('text')!=-1     @883209
 *     ring   前移    Alt+Up          ArrangeUp                          @889068
 *     ring   下级    Tab|Insert      AppendChildNode                    @889068
 *     ring   同级    Enter           AppendSiblingNode                  @889068
 *     ring   后移    Alt+Down        ArrangeDown                        @889068
 *     ring   删除    Delete|Backspace RemoveNode                        @889068
 *     ring   上级    Shift+Tab|Shift+Insert AppendParentNode            @889068
 *     (the live bundle ALSO has bottom 导入节点 Alt+V / 导出节点 Alt+C,
 *      @889673 / @889816. Those two are shell DIALOGS over the GPL editor's own
 *      import/export protocol (S5 src/runtime/node.js:56-78) — the engine has no
 *      command for either. They are therefore NOT re-created here: see
 *      NOTES-M4.md §3 for the decision and the document-level replacement.)
 *
 *   priority page (live @890193 / @890284 / @890354)
 *     top    P1 … P9  keys 1 … 9   action: execCommand("Priority", <that digit>)
 *     center 移除     Del           action: execCommand("Priority", 0)
 *     top    返回     Esc  next:back (i.e. back to main, NOT close)
 *
 *   progress page (live @890745 / @890836 / @890906)
 *     top    G0 … G8  keys 0 … 8   action: execCommand("Progress", key + 1)
 *     center 移除     Del           action: execCommand("Progress", 0)
 *     top    返回     Esc  next:back
 *
 * ⛔ The digit → value mapping is the reference's and is NOT re-designed here:
 * priority 1–9 map to 1–9, progress 0–8 map to 1–9 (the progress ring starts at
 * G0 although the engine's progress value starts at 1). Both commands take a
 * NUMBER: `PriorityCommand.execute` / `ProgressCommand.execute` (vendor
 * @84771 / @86825) store `value || null`, so 0 clears the attribute.
 *
 * KEYBOARD (all of it, per the "keyboard-only must be possible" requirement)
 * -------------------------------------------------------------------------
 * None of this lives here: `./fsm.js` owns the keys through the `hotbox::` half
 * of the route table, so the decisions stay assertable without React —
 *   ← / → / ↑ / ↓     M8: ONE cost function — `hypot / cos(θ)^POWER`, smallest
 *                     wins (`kmHotboxSectorNeighbor`); nothing in the wedge does
 *                     NOT move. Positions come from the measured client rects,
 *                     never from the synthetic layout.
 *   Tab / Shift+Tab   M7: LINEAR walk through the item table (the
 *                     accessibility fallback, and the only order that is not a
 *                     guess about geometry)
 *   Enter / Space     run the highlighted item
 *   Esc               main: close; sub-page: back to main (M24)
 *   1 … 6             main: that ring position; sub-pages: take that value
 *   P / G             open the priority / progress sub-page (main only)
 *   Del               main: 删除; sub-page: clear the value
 *   any other key     hand control back (§6.2 M16), i.e. close
 * Mouse: hover highlights, click runs, clicking the canvas closes (the ring's
 * own layer is `pointer-events:none`, so only the buttons are hittable).
 *
 * M8 removed M7's own wedge rule too: "nearest inside ±45°" could leave a
 * direction with no candidate at all. The arrow keys now minimise
 * `hypot / cos(θ)^POWER` over every candidate in front of them, with no modes
 * and no angle gate.
 *
 * M7 removed the two ORDER-BASED walks that came before it (declaration order,
 * then a clockwise sort about the measured centroid). Both answered "what is
 * next in this sequence", which is not the question an arrow key asks; the
 * user's report — "应该按现实拓扑决定往哪走，而不是给定顺序转圈" — is why the
 * geometric rule is now the only behaviour, and why `hotboxMove` is left with
 * the Tab keys alone.
 *
 * The ring's own buttons never let a press through: `mousedown` is both
 * `stopPropagation()`ed (the canvas must not close the ring, §4.1 ⑨) and
 * `preventDefault()`ed (the keyboard focus must stay on the engine's hidden
 * receiver, so "click chrome then type" keeps working — M4 §6).
 *
 * GEOMETRY. `kmHotboxLayout` is a pure function so the "never overflows the
 * sidebar" requirement is assertable: the ring radius shrinks to fit the canvas
 * (leaving room for the top/bottom rows), the centre is clamped so every button
 * box stays inside, the top/bottom rows are re-centred if the ring is pushed to
 * an edge, and the caption moves above the ring when there is no room below it.
 * Below 420px the stylesheet also drops the button padding and the shortcut
 * caption, so the ring gets smaller rather than wider.
 */

/**
 * The hotbox pages. `main` is the state the ring opens in; the other two are
 * the reference's sub-rings for its two multi-value commands (live bundle
 * `state("main")` / `state("priority")` / `state("progress")`).
 */
var KM_HOTBOX_PAGES = ['main', 'priority', 'progress']

/**
 * Every ring item of every page, in table order.
 *
 * Fields
 * ------
 *   page      one of `KM_HOTBOX_PAGES`
 *   position  `top` | `center` | `ring` (the reference's four slots; `bottom`
 *             is unused because its two bottom items are dialogs, see header)
 *   labelKey / fullKey   copy keys (KM_DICT in ./plugin.js)
 *   tagKey + tagText     a label composed of a prefix and a digit (`P` + `1`)
 *   chord     the reference's key, printed on the button and used by the help
 *             panel; the ROUTE table in ./fsm.js is what actually binds keys
 *   run       `edit` (shell editor) | `undo` | `redo` | `page` (open a sub-page)
 *             | `back` (sub-page → main) | `value` (write a numeric value)
 *   target    for `run:'page'`: the page to open
 *   command   for `run:'value'`: the engine command name
 *   value     for `run:'value'`: the NUMBER handed to `execCommand`
 *   needs     greying rules, evaluated by `kmHotboxItemDisabled`
 */
var KM_HOTBOX_ITEMS = [
  // ---------------- main page: top row (the reference's four top buttons) ----------------
  {
    id: 'undo',
    page: 'main',
    position: 'top',
    labelKey: 'hotbox.undo',
    fullKey: 'hotbox.undo.full',
    chord: 'Ctrl+Z',
    run: 'undo',
    needs: ['canUndo'],
    spec: 'live @881766',
  },
  {
    id: 'redo',
    page: 'main',
    position: 'top',
    labelKey: 'hotbox.redo',
    fullKey: 'hotbox.redo.full',
    chord: 'Ctrl+Y',
    run: 'redo',
    needs: ['canRedo'],
    spec: 'live @881849',
  },
  {
    id: 'priority',
    page: 'main',
    position: 'top',
    labelKey: 'hotbox.priority',
    fullKey: 'hotbox.priority.full',
    chord: 'P',
    run: 'page',
    target: 'priority',
    // The live enable rule is `queryCommandState('priority') != -1`, i.e.
    // "something is selected". A read-only map cannot store the value either.
    needs: ['selection', 'writable'],
    spec: 'live @890093',
  },
  {
    id: 'progress',
    page: 'main',
    position: 'top',
    labelKey: 'hotbox.progress',
    fullKey: 'hotbox.progress.full',
    chord: 'G',
    run: 'page',
    target: 'progress',
    needs: ['selection', 'writable'],
    spec: 'live @890646',
  },
  // ---------------- main page: centre (the reference's 编辑) ----------------
  {
    id: 'edit',
    page: 'main',
    position: 'center',
    labelKey: 'hotbox.edit',
    fullKey: 'hotbox.edit.full',
    chord: 'F2',
    run: 'edit',
    needs: ['selection', 'writable'],
    spec: 'live @883209',
  },
  // ---------------- main page: the ring, in the reference's own order ----------------
  {
    id: 'up',
    page: 'main',
    position: 'ring',
    labelKey: 'hotbox.up',
    fullKey: 'hotbox.up.full',
    chord: 'Alt+Up',
    command: 'arrangeup',
    needs: ['selection', 'writable', 'siblings'],
    spec: 'live @889068',
  },
  {
    id: 'child',
    page: 'main',
    position: 'ring',
    labelKey: 'hotbox.child',
    fullKey: 'hotbox.child.full',
    chord: 'Tab',
    command: 'appendchildnode',
    needs: ['selection', 'writable'],
    spec: 'live @889068',
  },
  {
    id: 'sibling',
    page: 'main',
    position: 'ring',
    labelKey: 'hotbox.sibling',
    fullKey: 'hotbox.sibling.full',
    chord: 'Enter',
    command: 'appendsiblingnode',
    needs: ['selection', 'writable'],
    spec: 'live @889068',
  },
  {
    id: 'down',
    page: 'main',
    position: 'ring',
    labelKey: 'hotbox.down',
    fullKey: 'hotbox.down.full',
    chord: 'Alt+Down',
    command: 'arrangedown',
    needs: ['selection', 'writable', 'siblings'],
    spec: 'live @889068',
  },
  {
    id: 'remove',
    page: 'main',
    position: 'ring',
    labelKey: 'hotbox.remove',
    fullKey: 'hotbox.remove.full',
    chord: 'Del',
    command: 'removenode',
    needs: ['selection', 'writable', 'notRoot'],
    spec: 'live @889068',
  },
  {
    id: 'parent',
    page: 'main',
    position: 'ring',
    labelKey: 'hotbox.parent',
    fullKey: 'hotbox.parent.full',
    chord: 'Shift+Tab',
    command: 'appendparentnode',
    needs: ['selection', 'writable', 'notRoot'],
    spec: 'live @889068',
  },
]

/** Priority digits, in ring order (live: `"123456789".replace(…)`). */
var KM_HOTBOX_PRIORITY_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

/** Progress digits, in ring order (live: `"012345678".replace(…)`). */
var KM_HOTBOX_PROGRESS_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8']

/**
 * The two sub-pages, generated from the reference's own digit strings so the
 * mapping cannot drift: priority key N ⇒ value N, progress key N ⇒ value N+1.
 */
;(function buildHotboxPages() {
  var pages = [
    {
      page: 'priority',
      tagKey: 'hotbox.priority.tag',
      fullKey: 'hotbox.priority.value',
      digits: KM_HOTBOX_PRIORITY_DIGITS,
      offset: 0,
      command: 'priority',
      spec: 'live @890193',
    },
    {
      page: 'progress',
      tagKey: 'hotbox.progress.tag',
      fullKey: 'hotbox.progress.value',
      digits: KM_HOTBOX_PROGRESS_DIGITS,
      offset: 1,
      command: 'progress',
      spec: 'live @890745',
    },
  ]
  for (var p = 0; p < pages.length; p += 1) {
    var spec = pages[p]
    // top: 返回 (Esc) — "back to main", which is why the FSM has a sub-page
    // transition instead of treating Esc as "close".
    KM_HOTBOX_ITEMS.push({
      id: spec.page + '-back',
      page: spec.page,
      position: 'top',
      labelKey: 'hotbox.back',
      fullKey: 'hotbox.back.full',
      chord: 'Esc',
      run: 'back',
      spec: spec.spec,
    })
    // center: 移除 (Del) — the documented "unset" form of both commands.
    KM_HOTBOX_ITEMS.push({
      id: spec.page + '-clear',
      page: spec.page,
      position: 'center',
      labelKey: 'hotbox.clear',
      fullKey: 'hotbox.clear.full',
      chord: 'Del',
      run: 'value',
      command: spec.command,
      value: 0,
      needs: ['selection', 'writable'],
      spec: spec.spec,
    })
    for (var d = 0; d < spec.digits.length; d += 1) {
      var digit = spec.digits[d]
      KM_HOTBOX_ITEMS.push({
        id: spec.page + '-' + digit,
        page: spec.page,
        position: 'ring',
        tagKey: spec.tagKey,
        tagText: digit,
        fullKey: spec.fullKey,
        // The tag already prints the key ("P1"), so no separate key line and no
        // corner digit badge are needed.
        chord: '',
        digit: '',
        run: 'value',
        command: spec.command,
        value: parseInt(digit, 10) + spec.offset,
        needs: ['selection', 'writable'],
        spec: spec.spec,
      })
    }
  }
}())

/**
 * What the greying rules look at. Built from the toolbar's own `collectUi`
 * snapshot so the ring and the toolbar can never disagree about "expanded" or
 * "has siblings".
 * @param {object} ui - `collectUi(record)` output.
 * @param {boolean} readonly - the FSM's read-only flag.
 * @param {object} [extra] - `{canUndo, canRedo}` from the undo stack.
 * @returns {object}
 */
function kmHotboxContext(ui, readonly, extra) {
  var view = ui || {}
  var more = extra || {}
  return {
    hasSelection: view.hasSelection === true,
    isRoot: view.isRoot === true,
    hasChildren: view.hasChildren === true,
    canArrange: view.canArrange === true,
    expanded: view.expanded === true,
    canUndo: more.canUndo === true,
    canRedo: more.canRedo === true,
    readonly: readonly === true || view.readonly === true,
  }
}

/**
 * Is one item greyed out in this context?
 * @param {object} item - one `KM_HOTBOX_ITEMS` row.
 * @param {object} ctx - `kmHotboxContext` output.
 * @returns {boolean}
 */
function kmHotboxItemDisabled(item, ctx) {
  if (!item) return true
  var needs = Array.isArray(item.needs) ? item.needs : []
  for (var i = 0; i < needs.length; i += 1) {
    var need = needs[i]
    if (need === 'selection' && ctx.hasSelection !== true) return true
    if (need === 'writable' && ctx.readonly === true) return true
    if (need === 'notRoot' && ctx.isRoot === true) return true
    if (need === 'siblings' && ctx.canArrange !== true) return true
    if (need === 'children' && ctx.hasChildren !== true) return true
    if (need === 'canUndo' && ctx.canUndo !== true) return true
    if (need === 'canRedo' && ctx.canRedo !== true) return true
  }
  return false
}

/** One item by id, or null. */
function kmHotboxItemById(id) {
  for (var i = 0; i < KM_HOTBOX_ITEMS.length; i += 1) {
    if (KM_HOTBOX_ITEMS[i].id === id) return KM_HOTBOX_ITEMS[i]
  }
  return null
}

/** Is this a known page name? */
function kmHotboxIsPage(page) {
  return KM_HOTBOX_PAGES.indexOf(page) >= 0
}

/**
 * The rows of one page as the view consumes them: resolved labels, digits,
 * disabled flags, and the position each row is painted at.
 *
 * `digit` is the number printed on a ring button. On the main page it is the
 * ring ordinal (1–6) — the number the `1…6` keys press. On a sub-page the tag
 * itself is the digit (`P1`), so the badge is empty there.
 *
 * @param {object} ctx - `kmHotboxContext` output.
 * @param {string} [page] - one of `KM_HOTBOX_PAGES`; defaults to `main`.
 * @returns {object[]} one row per item of that page, in table order.
 */
function kmHotboxItems(ctx, page) {
  var context = ctx || {}
  var name = kmHotboxIsPage(page) ? page : 'main'
  var out = []
  var ringDigit = 1
  for (var i = 0; i < KM_HOTBOX_ITEMS.length; i += 1) {
    var item = KM_HOTBOX_ITEMS[i]
    if (item.page !== name) continue
    var digit = ''
    if (item.position === 'ring') {
      // An explicit empty `digit` means "no badge" (the sub-pages print the key
      // in the label itself); `undefined` means "use the ring ordinal".
      digit = item.digit === '' ? '' : String(ringDigit)
      ringDigit += 1
    }
    out.push({
      id: item.id,
      page: name,
      position: item.position,
      index: out.length,
      digit: digit,
      labelKey: item.labelKey || '',
      fullKey: item.fullKey || '',
      tagKey: item.tagKey || '',
      tagText: item.tagText || '',
      chord: item.chord || '',
      chordLabel: item.chord && typeof kmHelpChordLabel === 'function' ? kmHelpChordLabel(item.chord) : (item.chord || ''),
      run: item.run || '',
      target: item.target || '',
      command: item.command || '',
      value: typeof item.value === 'number' ? item.value : null,
      spec: item.spec || '',
      disabled: kmHotboxItemDisabled(item, context),
    })
  }
  return out
}

/** Clamp one number into `[min, max]` (and never return NaN). */
function kmHotboxClamp(value, min, max) {
  var number = typeof value === 'number' && isFinite(value) ? value : min
  if (number < min) return min
  if (number > max) return max
  return number
}

/** The position of one item row (`ring` when the row does not say). */
function kmHotboxPositionOf(item) {
  return item && typeof item.position === 'string' ? item.position : 'ring'
}

/**
 * The four arrow directions, as unit vectors in SCREEN space (y grows down).
 *
 * M7: the arrow keys are no longer a sequence — each one is a 90° sector search
 * around this axis (see `kmHotboxSectorNeighbor`).
 */
var KM_HOTBOX_SECTORS = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
}

/** The unit vector of one direction name, or null. */
function kmHotboxSectorAxis(direction) {
  var name = typeof direction === 'string' ? direction.toLowerCase() : ''
  return Object.prototype.hasOwnProperty.call(KM_HOTBOX_SECTORS, name) ? KM_HOTBOX_SECTORS[name] : null
}

/** The centre of one client rect, or null when it was never laid out. */
function kmHotboxPointOfRect(rect) {
  if (!rect) return null
  if (!isFinite(rect.left) || !isFinite(rect.top)) return null
  if (!(rect.width > 0) || !(rect.height > 0)) return null
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

/**
 * M8 — the arrow keys pick by ONE standard cost function. No tiers, no if/else
 * gear changes, no lateral-penalty λ, and NO ANGLE GATE.
 *
 * THE USER'S RULINGS, in order (2026-12-26):
 *   1. 「按两级分类：第一级还是按上下左右的 90 度角划分…」 — rejected: two levels.
 *   2. 「一个标准函数，不要 if-else 换挡」 — became the 45°-gate version.
 *   3. 「按下去永远选不到某个方向上的那一个，因为它角度偏得厉害；周围也没有可
 *      中转的路径。我们可以在意方向正确性，但不能完全拒绝方向不对而距离很近的；
 *      尤其只有一个的时候。」— THIS version: the 45° gate is gone.
 *
 * THE DEFINITION, with `v` the vector from the current item's centre to a
 * candidate's centre and `d` the key's unit direction:
 *
 *   along  = v·d                    how far ahead the candidate is
 *   out    ⇔  along <= 0            the ONLY rejection: it is behind the key
 *   across = |v × d|                how far off the axis
 *   hypot  = √(along² + across²)    the plain distance
 *   cosθ   = along / hypot          ∈ (0, 1], positive for every survivor
 *   cost   = hypot / cosθ^POWER
 *
 * The winner is the SMALLEST cost. Reading it aloud: "the nearest button in that
 * general direction" — distance is the base term, and the divisor charges extra
 * for being off-axis. Because `along > 0` makes `cosθ > 0`, EVERY surviving
 * candidate gets a FINITE cost. That is the property the previous version got
 * wrong: a hard `across > along` gate could leave a direction with no candidate
 * at all even though a button was sitting right there, and a lone off-axis
 * button in a 300px sidebar could be unreachable no matter what the user pressed.
 *
 * Two consequences worth stating, because both were live bugs in earlier attempts:
 *
 *   · a button dead ahead (across = 0) is ranked by raw distance, so pressing →
 *     from the left-most of three in a row steps to the next one, not the last;
 *   · a very lateral but very near button still BEATS nothing — it is selectable.
 *     It loses to anything straighter at a comparable distance, which is the
 *     "在意方向正确性" half of the ruling, but it can never be excluded.
 *
 * ⛔ An empty candidate set means NO MOVE. It must never fall back to "the next
 * item in some order" — silently circling is the behaviour the user rejected.
 * ⛔ Greyed/unavailable items are never candidates, and an unmeasured item is not
 * a candidate either (its position is unknown, so it cannot be "nearest").
 */

/**
 * The ring's exponent on `cos θ` — it must equal `KM_NAV_ANGLE_POWER`
 * (./nav-cost.js), and the M9 suite asserts that; the literal below is what the
 * M8 POWER-sensitivity harness rewrites, which is why it is not an alias.
 *
 * 4 is the user's chosen default (raised from 2 on 2026-12-26 after real use:
 * "2 is not enough, dial it up"). At 2 a near-but-42°-off item (81px) still beat
 * a straight-but-2.7x-farther one (220px) — 150 vs 220 in cost — which is the
 * opposite of what the user asked for. The crossover for that very geometry is
 * ≈3.3, so 4 is the smallest integer that reliably prefers straightness.
 *
 * Larger = "straightness is worth more", smaller = "closeness is worth more";
 * 0 would be plain Euclidean distance. No setting can make a lone candidate
 * unreachable: the cost is finite for every `along > 0`, whatever the exponent —
 * coverage is fixed at the 180° half-plane and never depends on this number.
 */
var KM_HOTBOX_ANGLE_POWER = 4

/**
 * The cost of one ring candidate. Lower wins; `Infinity` means "not a candidate".
 *
 * M9: the FORMULA moved to `navCost` in ./nav-cost.js, because the canvas node
 * arrows now use the same one (Q-004 nav-cost-model.md). This function is a thin
 * ADAPTER, not a second implementation — it is the ring's two settings of the
 * shared model:
 *
 *   · `relationWeight: 1` — the ring is a set of buttons, not a tree, so there
 *     is no kin/branch/far preference to apply;
 *   · `distance = hypot(along, across)` — the ring ranks by CENTRE distance, as
 *     it always has. The canvas passes the EDGE gap instead; that is a property
 *     of the canvas document, not of the formula.
 *
 * ⇒ M8's behaviour is unchanged to the last bit: with those two settings
 * `navCost` returns `hypot / cos(θ)^KM_HOTBOX_ANGLE_POWER`, which is the old
 * expression. The M8 suite re-runs and its POWER sweep still flips the winner at
 * POWER 1 / 2 / 3, so the adapter really is wired to the constant.
 *
 * ⛔ `KM_HOTBOX_ANGLE_POWER` is kept as its own `var` with a numeric literal —
 * NOT aliased to `KM_NAV_ANGLE_POWER` — because the M8 suite's POWER-sensitivity
 * harness rewrites this exact declaration to re-run the sweep at 1, 2 and 3. The
 * two constants are therefore asserted to be EQUAL in `.scratch/km-m9/verify-m9.mjs`
 * (arity: one value, two names, a mechanical drift check).
 *
 * ⛔ The ONLY rejection is `along <= 0` (the candidate is behind the key). There
 * is no angle gate: a candidate 72° off-axis but 40px away is still reachable,
 * because a finite cost means "worse", never "impossible".
 *
 * @param {number} along - projection on the key's axis (signed).
 * @param {number} across - signed offset perpendicular to the axis.
 * @returns {number} `hypot / cos(θ)^POWER`, or `Infinity` only when behind.
 */
function kmHotboxAngleCost(along, across) {
  var hypot = isFinite(along) && isFinite(across)
    ? Math.sqrt(along * along + across * across)
    : NaN
  return navCost({
    along: along,
    across: across,
    relationWeight: 1,
    distance: hypot,
    power: KM_HOTBOX_ANGLE_POWER,
  })
}

/**
 * M8 — WHICH item an arrow key goes to: the smallest `kmHotboxAngleCost`.
 *
 * WHY (the user's words across the four attempts, and what each rejected):
 *   「上下左右，就是上边 90°、下边 90°、左边 90°、右边 90°，各自扇形里找一个离它
 *     最近的；应该按现实拓扑决定往哪走，而不是给定顺序转圈。」
 *   「45 度角里能找到的就优先找 45 度角；找不到，再去找 90 度角里边离得比较近的。」
 *   「一个标准函数，不要 if-else 换挡。」
 *   「按下去永远选不到某个方向上的那一个，因为它角度偏得厉害…尤其只有一个的时候。」
 * Attempt 1 answered "what comes next in this list?" (declaration order);
 * attempt 2 answered "what is next on the ring, clockwise?" (synthetic geometry);
 * attempt 3 (M7) answered "what is nearest in that 90° wedge?"; attempt 4 was a
 * single function but still refused anything beyond 45°, which left directions
 * with no answer at all. This one keeps the single formula and drops the gate.
 *
 * THE RULE, exactly:
 *   · the pole is the CURRENT item's centre, taken from its real
 *     `getBoundingClientRect()` (never from the synthetic layout — a 300px
 *     sidebar clamps and wraps the ring, so the painted boxes are not the
 *     modelled circle);
 *   · every enabled, measured candidate gets a cost (`kmHotboxAngleCost`);
 *     `Infinity` means only "behind the key" — nothing else is refused;
 *   · the winner is the smallest cost;
 *   · ties: smaller raw distance, then smaller `|across|`, then the earlier DOM
 *     order (the loop only replaces on a strict win).
 *
 * @param {object[]} items - rows from `kmHotboxItems`; `disabled` is read.
 * @param {Array<{left:number,top:number,width:number,height:number}|null>} rects
 *   one client rect per item, index-aligned (null/zero-sized = not laid out).
 * @param {number} fromIndex - the pole.
 * @param {string} direction - `left` | `right` | `up` | `down`.
 * @returns {number} the chosen row index, or `-1` when nothing qualifies.
 */
function kmHotboxSectorNeighbor(items, rects, fromIndex, direction) {
  var list = Array.isArray(items) ? items : []
  var boxes = Array.isArray(rects) ? rects : []
  var axis = kmHotboxSectorAxis(direction)
  if (!axis || list.length === 0 || boxes.length !== list.length) return -1
  var from = typeof fromIndex === 'number' && fromIndex >= 0 && fromIndex < list.length ? fromIndex : -1
  if (from < 0) return -1
  var pole = kmHotboxPointOfRect(boxes[from])
  if (!pole) return -1
  var best = -1
  var bestCost = Infinity
  var bestDistance = Infinity
  var bestLateral = Infinity
  for (var i = 0; i < list.length; i += 1) {
    if (i === from) continue
    if (list[i] && list[i].disabled === true) continue
    var at = kmHotboxPointOfRect(boxes[i])
    if (!at) continue
    var dx = at.x - pole.x
    var dy = at.y - pole.y
    // Project onto the axis and onto the perpendicular: `along` is how far the
    // candidate is in the pressed direction, `across` how far off-centre.
    var along = dx * axis.x + dy * axis.y
    var across = dx * -axis.y + dy * axis.x
    var cost = kmHotboxAngleCost(along, across)
    if (!isFinite(cost)) continue
    var distance = dx * dx + dy * dy
    var lateral = Math.abs(across)
    if (cost < bestCost - 1e-12) {
      best = i
      bestCost = cost
      bestDistance = distance
      bestLateral = lateral
      continue
    }
    if (Math.abs(cost - bestCost) <= 1e-12) {
      if (distance < bestDistance - 1e-9) {
        best = i
        bestDistance = distance
        bestLateral = lateral
        continue
      }
      if (Math.abs(distance - bestDistance) <= 1e-9 && lateral < bestLateral - 1e-9) {
        best = i
        bestLateral = lateral
      }
      // Still tied: the earlier DOM order already won, because this loop runs
      // in DOM order and only replaces on a strict win.
    }
  }
  return best
}

/**
 * Place every button of one page.
 *
 * Pure: same inputs, same output, no DOM.
 *
 * Slots (the reference's own layout):
 *   · `ring`   — on a circle of `radius`, starting at 12 o'clock, clockwise;
 *   · `center` — on the anchor itself (the reference paints 编辑 over the node);
 *   · `top`    — a horizontal row above the ring, re-centred when the ring is
 *                pushed sideways;
 *   · `bottom` — the mirror row below it (unused today, supported so adding the
 *                reference's two bottom items later is a data change).
 *
 * @param {object} input - `{items, width, height, anchorX, anchorY, radius,
 *   itemWidth, itemHeight, pad}`; `items` is the row list from
 *   `kmHotboxItems` (only `position` is read). `count` is accepted as the
 *   pre-M4 "N ring items" form.
 * @returns {{center:{x:number,y:number}, radius:number, itemWidth:number,
 *   itemHeight:number, positions:{x:number,y:number}[], ring:object[],
 *   top:object[], bottom:object[], hint:{x:number,y:number,below:boolean}}}
 */
function kmHotboxLayout(input) {
  var options = input || {}
  var positions = []
  if (Array.isArray(options.items)) {
    for (var i = 0; i < options.items.length; i += 1) positions.push(kmHotboxPositionOf(options.items[i]))
  } else {
    var legacy = typeof options.count === 'number' && options.count > 0 ? Math.floor(options.count) : 8
    for (var j = 0; j < legacy; j += 1) positions.push('ring')
  }
  if (positions.length === 0) positions.push('ring')

  var width = typeof options.width === 'number' && options.width > 0 ? options.width : 360
  var height = typeof options.height === 'number' && options.height > 0 ? options.height : 260
  // Defaults mirror `KM_HOTBOX_CSS` (62×40): the geometry must describe the box
  // that is actually painted, or "every button stays inside the canvas" would
  // be a claim about a box nobody renders.
  var itemWidth = typeof options.itemWidth === 'number' && options.itemWidth > 0 ? options.itemWidth : 62
  var itemHeight = typeof options.itemHeight === 'number' && options.itemHeight > 0 ? options.itemHeight : 40
  var pad = typeof options.pad === 'number' && options.pad >= 0 ? options.pad : 8
  var baseRadius = typeof options.radius === 'number' && options.radius > 0 ? options.radius : 88
  var halfWidth = itemWidth / 2
  var halfHeight = itemHeight / 2

  var ringCount = 0
  var topCount = 0
  var bottomCount = 0
  for (var c = 0; c < positions.length; c += 1) {
    if (positions[c] === 'ring') ringCount += 1
    else if (positions[c] === 'top') topCount += 1
    else if (positions[c] === 'bottom') bottomCount += 1
  }

  // A top/bottom row needs 1.5 item heights of vertical room above/below the
  // centre (row centre = radius + 2·halfHeight + 4 away from the centre).
  var rowRoom = itemHeight * 1.5 + 4
  var vertical = height / 2 - halfHeight - pad - (topCount > 0 ? rowRoom : 0) - (bottomCount > 0 ? rowRoom : 0)
  var horizontal = width / 2 - halfWidth - pad
  var radius = Math.min(baseRadius, horizontal, vertical)
  if (!(radius > 0)) radius = 6

  // The centre must leave room for the ring plus half a button on every side.
  var minX = Math.min(width / 2, radius + halfWidth + pad)
  var maxX = Math.max(width / 2, width - radius - halfWidth - pad)
  var minY = Math.min(height / 2, radius + halfHeight + pad)
  var maxY = Math.max(height / 2, height - radius - halfHeight - pad)
  var centerX = kmHotboxClamp(typeof options.anchorX === 'number' ? options.anchorX : width / 2, minX, maxX)
  var centerY = kmHotboxClamp(typeof options.anchorY === 'number' ? options.anchorY : height / 2, minY, maxY)

  var out = []
  var ring = []
  var top = []
  var bottom = []
  var ringIndex = 0

  // Horizontal rows first: their boxes are independent of the ring angle.
  function layRow(count, y, sink) {
    if (count <= 0) return
    var gap = 6
    // A four-button row is wider than a 240px canvas, so the boxes SHRINK until
    // the row fits. The painted width comes back with each point (the component
    // applies it), otherwise the geometry would describe a box nobody renders.
    var boxWidth = itemWidth
    var available = Math.max(0, width - 2 * pad)
    var total = count * boxWidth + (count - 1) * gap
    if (total > available && count > 1) {
      // Shrink the gaps first, then the boxes (never below a legible 30px).
      gap = Math.max(0, Math.floor((available - count * boxWidth) / (count - 1)))
      total = count * boxWidth + (count - 1) * gap
      while (total > available && boxWidth > 30) {
        boxWidth -= 2
        total = count * boxWidth + (count - 1) * gap
      }
      if (total > available) boxWidth = Math.max(24, Math.floor((available - (count - 1) * gap) / count))
      total = count * boxWidth + (count - 1) * gap
    }
    var startX = kmHotboxClamp(centerX - total / 2, pad, Math.max(pad, width - total - pad))
    var rowY = kmHotboxClamp(y, halfHeight + pad, Math.max(halfHeight + pad, height - halfHeight - pad))
    for (var k = 0; k < count; k += 1) {
      var point = {
        x: Math.round(startX + boxWidth / 2 + k * (boxWidth + gap)),
        y: Math.round(rowY),
        width: boxWidth,
      }
      sink.push(point)
    }
  }

  // Count first, then emit: rows are laid out in `positions` order below.
  var topY = centerY - radius - halfHeight * 2 - 4
  var bottomY = centerY + radius + halfHeight * 2 + 4
  layRow(topCount, topY, top)
  layRow(bottomCount, bottomY, bottom)

  var topCursor = 0
  var bottomCursor = 0
  for (var p = 0; p < positions.length; p += 1) {
    var slot = positions[p]
    if (slot === 'top') {
      out.push(top[topCursor] || { x: centerX, y: centerY })
      topCursor += 1
    } else if (slot === 'bottom') {
      out.push(bottom[bottomCursor] || { x: centerX, y: centerY })
      bottomCursor += 1
    } else if (slot === 'center') {
      out.push({ x: Math.round(centerX), y: Math.round(centerY) })
    } else {
      // Start at 12 o'clock and go clockwise, so ring item 1 is the top.
      var angle = ringCount > 0 ? -Math.PI / 2 + (ringIndex * 2 * Math.PI) / ringCount : 0
      var point = {
        x: Math.round(centerX + Math.cos(angle) * radius),
        y: Math.round(centerY + Math.sin(angle) * radius),
      }
      ring.push(point)
      out.push(point)
      ringIndex += 1
    }
  }

  // Caption: under the lowest row (or the ring) when it fits, else above.
  var lowest = centerY + radius + halfHeight
  if (bottomCount > 0) lowest = bottomY + halfHeight
  var highest = centerY - radius - halfHeight
  if (topCount > 0) highest = topY - halfHeight
  var belowY = lowest + 6
  var below = belowY <= height - 18
  var hintY = below ? belowY : Math.max(2, highest - 18)
  var hintX = kmHotboxClamp(centerX, Math.min(width / 2, 90), Math.max(width / 2, width - 90))

  return {
    center: { x: centerX, y: centerY },
    radius: radius,
    itemWidth: itemWidth,
    itemHeight: itemHeight,
    positions: out,
    ring: ring,
    top: top,
    bottom: bottom,
    hint: { x: hintX, y: hintY, below: below },
  }
}

/**
 * Ring styling. Host tokens only (`--dsw-alias-*`, all in the installed theme's
 * `listTokens()` allow-list — build.mjs fails the build on any other name), and
 * the layer itself is `pointer-events:none` so a click on the canvas still
 * reaches the canvas (which is what closes the ring, §4.1 ⑨/§6.4).
 *
 * REFERENCE CONSTANTS (behaviour/visual facts only, no GPL code:
 * fex-team/hotbox `hotbox.css`, the ring library the reference product ships)
 * ----------------------------------------------------------------------------
 *   `.hotbox .state .ring .button` 70×70, `border-radius:100%`,
 *                                  `margin:-35px 0 0 -35px`,
 *                                  `box-shadow:0 0 30px rgba(0,0,0,.3)`
 *   `.hotbox .state .button`        `background:#F9F9F9` (OPAQUE; `white` when
 *                                  enabled) — a disabled item is *dimmed by the
 *                                  text opacity*, never by a transparent plate
 *   `.label` 16px `margin-top:17px`, `.key` 12px (`opacity:.3` when disabled)
 *   `.state .bottom .button`        `padding:8px 15px; margin:0 10px;
 *                                  border-radius:15px` (=> 20px between items)
 *
 * Mapped onto a 300px sidebar: the plate stays OPAQUE (`bg-overlay` over
 * `bg-base`, so even a translucent theme token cannot show the node through
 * it — this is F4's "背景透明、文字叠在一起"), the shadow keeps the reference's
 * 0-offset 20–30px halo plus a small drop shadow, and the item's text runs get
 * explicit line boxes and a 2px gap so they can never overlap each other. The
 * digit moves out of the flow into a corner badge. Top-row buttons are pills
 * (the reference's `border-radius:15px`), which is what tells "a page row"
 * apart from "the ring".
 */
/**
 * The narrow-sidebar rules, written ONCE and emitted twice (M8): as a container
 * query, and — for an engine without container queries — as the media query it
 * replaces. Two copies of the rules would be two places to drift apart.
 */
var KM_HOTBOX_NARROW_RULES =
  '.km-hotbox-item{width:58px;min-height:36px;padding:4px 4px;' +
  'border-radius:8px;font-size:11px;}.km-hotbox-chord{display:none;}' +
  '.km-hotbox-item.is-top,.km-hotbox-item.is-bottom{width:auto;min-height:22px;padding:2px 7px;' +
  'border-radius:999px;}.km-hotbox-hint{max-width:92%;font-size:10px;}'

var KM_HOTBOX_CSS = [
  '.km-hotbox{position:absolute;left:0;top:0;right:0;bottom:0;z-index:5;pointer-events:none;' +
    'font-size:12px;line-height:1.25;font-family:inherit;}',
  '.km-hotbox-item{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;' +
    'box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
    'gap:2px;width:62px;min-height:40px;padding:4px 5px;overflow:hidden;white-space:nowrap;' +
    'font-size:12px;line-height:1.2;font-family:inherit;color:var(--dsw-alias-label-primary);' +
    'background-color:var(--dsw-alias-bg-base);' +
    'background-image:linear-gradient(var(--dsw-alias-bg-overlay),var(--dsw-alias-bg-overlay));' +
    'border:1px solid var(--dsw-alias-border-l2);' +
    'border-radius:10px;cursor:pointer;' +
    'box-shadow:0 0 20px color-mix(in srgb,var(--dsw-alias-label-primary) 18%,transparent),' +
    '0 2px 6px color-mix(in srgb,var(--dsw-alias-label-primary) 16%,transparent);}',
  // Top/bottom rows are pills, exactly like the reference's `.state .top .button`.
  '.km-hotbox-item.is-top,.km-hotbox-item.is-bottom{flex-direction:row;gap:4px;width:auto;' +
    'min-width:44px;max-width:96px;min-height:24px;padding:2px 9px;border-radius:999px;}',
  '.km-hotbox-item.is-center{border-color:var(--dsw-alias-brand-primary);}',
  '.km-hotbox-item:hover:not(:disabled){' +
    'background-image:linear-gradient(color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,var(--dsw-alias-bg-overlay)),' +
    'color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,var(--dsw-alias-bg-overlay)));}',
  '.km-hotbox-item:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
  '.km-hotbox-item.is-active{border-color:var(--dsw-alias-brand-primary);' +
    'box-shadow:0 0 0 2px var(--dsw-alias-brand-primary),' +
    '0 0 20px color-mix(in srgb,var(--dsw-alias-label-primary) 18%,transparent);}',
  '.km-hotbox-item.is-disabled,.km-hotbox-item:disabled{color:var(--dsw-alias-label-secondary);' +
    'border-color:var(--dsw-alias-border-l1);box-shadow:none;cursor:default;}',
  '.km-hotbox-item.is-page{border-style:dashed;}',
  // Out of the flow: the digit sits in the corner instead of stealing a line.
  '.km-hotbox-digit{position:absolute;left:4px;top:3px;font:9px/1 ui-monospace,monospace;' +
    'color:var(--dsw-alias-label-secondary);pointer-events:none;}',
  '.km-hotbox-item:disabled .km-hotbox-digit{color:var(--dsw-alias-state-idle-primary);}',
  '.km-hotbox-label{display:block;line-height:1.2;font-weight:600;}' +
    '.km-hotbox-chord{display:block;line-height:1.2;font:10px/1.2 ui-monospace,monospace;' +
    'color:var(--dsw-alias-label-secondary);}',
  '.km-hotbox-hint{position:absolute;transform:translateX(-50%);pointer-events:none;' +
    'max-width:min(280px,92%);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;' +
    'padding:2px 8px;border-radius:999px;font-size:11px;line-height:1.5;font-family:inherit;' +
    'color:var(--dsw-alias-label-secondary);' +
    'background-color:var(--dsw-alias-bg-base);' +
    'background-image:linear-gradient(var(--dsw-alias-bg-overlay),var(--dsw-alias-bg-overlay));' +
    'border:1px solid var(--dsw-alias-border-l1);}',
  /*
   * Narrow sidebar: a smaller ring rather than a wider one.
   *
   * M8: the trigger is the SIDEBAR's width (`@container`), not the window's
   * (`@media`). A 1200px window with a 360px sidebar is the normal DSH layout,
   * and under `@media` the ring stayed full-size there. `container-type:
   * inline-size` is declared once, on the plugin root in ./Body.js — the common
   * ancestor of the ring, the toolbar and the canvas — because a container query
   * resolves against the nearest ancestor container and the toolbar is a
   * SIBLING of the canvas. The `@media` copy is kept, wrapped in `@supports not`,
   * as the fallback for an engine without container queries.
   */
  '@container (max-width:420px){' + KM_HOTBOX_NARROW_RULES + '}',
  '@supports not (container-type: inline-size){@media (max-width:420px){' +
    KM_HOTBOX_NARROW_RULES + '}}',
].join('\n')

/**
 * Build the ring component.
 * @param {object} React
 * @param {object} dictionary - `KM_DICT` (`{zh, en}`) from ./plugin.js.
 * @returns {Function} component taking `{t, page, anchor, index, items, width,
 *   height, onActivate(index), onHover(index)}`.
 */
function createKmHotbox(React, dictionary) {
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

  function KmHotbox(props) {
    var tr = function (key) { return textOf(props.t, key) }
    var items = Array.isArray(props.items) ? props.items : []
    var active = typeof props.index === 'number' ? props.index : 0
    var page = kmHotboxIsPage(props.page) ? props.page : 'main'
    var layout = kmHotboxLayout({
      items: items,
      width: props.width,
      height: props.height,
      anchorX: props.anchor && typeof props.anchor.x === 'number' ? props.anchor.x : undefined,
      anchorY: props.anchor && typeof props.anchor.y === 'number' ? props.anchor.y : undefined,
    })

    var buttons = []
    for (var i = 0; i < items.length; i += 1) {
      var item = items[i]
      var position = layout.positions[i] || layout.center
      // A tag row composes its own label from a prefix and a digit ("P" + "1"),
      // so every visible character still comes from KM_DICT.
      var label = item.tagKey
        ? tr(item.tagKey) + String(item.tagText === undefined ? '' : item.tagText)
        : tr(item.labelKey)
      var full = tr(item.fullKey || item.labelKey)
      var chord = typeof item.chordLabel === 'string' ? item.chordLabel : ''
      var title = chord === '' ? full : full + ' (' + chord + ')'
      var classes = 'km-hotbox-item is-' + (item.position || 'ring')
      if (i === active) classes += ' is-active'
      if (item.disabled === true) classes += ' is-disabled'
      if (item.run === 'page' || item.run === 'back') classes += ' is-page'
      // A top/bottom row may have been narrowed so the row fits the canvas; the
      // painted box must be the one the geometry promised.
      var style = { left: position.x + 'px', top: position.y + 'px' }
      if (typeof position.width === 'number' && (item.position === 'top' || item.position === 'bottom')) {
        style.width = position.width + 'px'
      }
      buttons.push(h('button', {
        key: item.id,
        type: 'button',
        role: 'menuitem',
        'data-km-hotbox-item': item.id,
        // M6: the index lets the shell measure the buttons in ITEM order after
        // paint (a `querySelectorAll` result is DOM order, which is the same
        // today but is not a contract worth relying on).
        'data-km-hotbox-index': String(i),
        'data-km-hotbox-page': page,
        'data-km-hotbox-position': item.position || 'ring',
        'data-km-hotbox-digit': item.digit,
        'data-km-hotbox-active': i === active ? 'true' : 'false',
        'aria-label': title,
        'aria-disabled': item.disabled === true ? 'true' : 'false',
        // `menuitem` is not a selectable role, so the highlight is announced
        // with `aria-current` (valid on any element) rather than `aria-selected`.
        'aria-current': i === active ? 'true' : undefined,
        className: classes,
        disabled: item.disabled === true,
        title: title,
        style: style,
        /*
         * §4.1 ⑨ (the ring must not close on its own press) AND the M4 focus
         * rule: the press must not move DOM focus off the engine's hidden
         * receiver, otherwise "click an item, then keep typing" would send the
         * next keys to a `<button>` instead of the canvas.
         */
        onMouseDown: function (event) {
          if (!event) return
          if (typeof event.stopPropagation === 'function') event.stopPropagation()
          if (typeof event.preventDefault === 'function') event.preventDefault()
        },
        onMouseEnter: function () {
          if (typeof props.onHover === 'function') props.onHover(i)
        },
        onClick: function (event) {
          if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
          if (typeof props.onActivate === 'function') props.onActivate(i)
        },
      },
      item.digit === '' || item.digit === undefined
        ? null
        : h('span', { className: 'km-hotbox-digit', 'aria-hidden': 'true' }, item.digit),
      h('span', { className: 'km-hotbox-label' }, label),
      chord === '' ? null : h('span', { className: 'km-hotbox-chord', 'aria-hidden': 'true' }, chord)))
    }

    return h('div', {
      className: 'km-hotbox',
      'data-km-hotbox': 'ring',
      'data-km-hotbox-page': page,
      role: 'menu',
      'aria-label': tr('hotbox.label'),
      // Not a modal: the canvas keeps its keys (the FSM owns them) and the ring
      // never takes DOM focus, which is why `Tab` is a ring movement key.
      'aria-modal': 'false',
      onMouseDown: function (event) {
        if (!event) return
        if (typeof event.stopPropagation === 'function') event.stopPropagation()
        if (typeof event.preventDefault === 'function') event.preventDefault()
      },
    },
    buttons,
    h('div', {
      className: 'km-hotbox-hint',
      'data-km-hotbox': 'hint',
      role: 'note',
      style: { left: layout.hint.x + 'px', top: layout.hint.y + 'px' },
    }, tr(page === 'main' ? 'hotbox.hint' : 'hotbox.valueHint')))
  }

  return KmHotbox
}
