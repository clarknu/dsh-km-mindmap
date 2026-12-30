/*
 * KM navigation cost model — ONE formula, TWO consumers.
 *
 * Authored source, concatenated into lib/client.js by lib/km/build.mjs (the
 * single-classic-script constraint is documented in ./Body.js).
 *
 * WHY THIS FILE EXISTS (design Q-004 nav-cost-model.md, decided 2026-12-26)
 * ------------------------------------------------------------------------
 * The ring hotbox got its directional rule in M8: `cost = hypot / cos(θ)^POWER`,
 * the only rejection being `along <= 0` (the key's 180° half-plane). The canvas's
 * node arrows were still the vendored `KeyboardModule` (vendor @b[51]): a
 * bounding-box side test plus a gap distance, with siblings divided by 10 and a
 * parent by 5 and NO angular preference at all. Two navigators, two feelings.
 *
 * M9 makes the canvas use the hotbox's rule, and — this is the part worth
 * enforcing mechanically — it does so through THE SAME FUNCTION. `navCost` below
 * is the only place in this bundle where a navigation price is computed;
 * ./hotbox.js calls it with `relationWeight: 1` and a centre distance (the ring
 * has no tree, and its M8 behaviour must not change by a single unit), and
 * ./fsm.js calls it with an edge gap and a tree weight.  A second copy of the
 * formula anywhere is a defect, and the two suites assert the numbers, not the
 * intent.
 *
 * THE MODEL (nav-cost-model.md §1/§2)
 * -----------------------------------
 *
 *   cost = gap(pole, candidate) × relationWeight(pole → candidate) ÷ cos^k θ
 *
 *   · `along`  = the candidate's centre offset projected on the key's axis
 *   · `across` = the same offset perpendicular to that axis
 *   · `θ`      = atan2(across, along); `along <= 0` ⇒ NOT a candidate. That is
 *                the ONLY rejection, so every direction covers 180° and a lone
 *                candidate can never be unreachable (the M8 defect class).
 *   · `along == 0` (exactly 90°) belongs to the perpendicular key, not this one,
 *                which is what stops two arrow keys from claiming one node.
 *   · `gap`    = the EDGE gap between the two boxes, not the centre distance:
 *                `dx = max(0, horizontal gap)`, `dy = max(0, vertical gap)`,
 *                `gap = hypot(dx, dy)`, and 0 when the boxes intersect. This is
 *                the half of the kernel's distance that is worth keeping: it
 *                measures what the eye has to cross, and it is fair to a node
 *                that is huge on screen.
 *   · `relationWeight` = the kernel's "the tree is closer than the world" idea,
 *                at a gentler strength (the kernel's ÷10 / ÷5 was measured to
 *                send the selection to a far sibling just because it was a
 *                sibling).
 *
 * Everything tunable is a named constant in the block below, so the next person
 * tuning "手感" has exactly one file to open.
 */

/**
 * The exponent on `cos θ` — the one hand-feel dial (`k`).
 *
 * 4 is the decided default (raised from 2 on 2026-12-26 after real use: at 2 a
 * near-but-42°-off candidate still beat a straight-but-2.7x-farther one, 150 vs
 * 220 in cost; the crossover for that geometry is ≈3.3). Larger = "straightness
 * is worth more", 0 = plain distance. No setting can make a lone candidate
 * unreachable: the cost is finite for every `along > 0` whatever this is.
 */
var KM_NAV_ANGLE_POWER = 4

/** Parent / child / same-parent sibling — the kernel's "sibling ÷10, parent ÷5", softened. */
var KM_NAV_WEIGHT_KIN = 0.5

/** Same branch, not kin: a grandparent, a grandchild, a cousin. */
var KM_NAV_WEIGHT_BRANCH = 0.75

/**
 * Different top-level branch, or no tree relation at all.
 *
 * 1.4 — the converged value of a mechanical sweep (`.scratch/km-m9/sweep.mjs`,
 * results in `nav-compare.md` §5 and `sweep-results.json`), not a guess.
 *
 * WHY 1.4, and why not higher: on the 80-press comparison (20 sampled nodes × 4
 * directions on the real `demo.km`) the cross-branch count is
 *
 *   1.0 → 16 | 1.4 → 14 | 1.6 → 14 | 1.8 → 14 | 2.0 → 14 | 2.5 → 14
 *
 * i.e. **1.4 is the smallest weight that reaches the observed minimum**, and
 * everything above it buys nothing. `KM_NAV_ANGLE_POWER` stays at 4 (the user's
 * ruling); `KIN` / `BRANCH` stay at 0.5 / 0.75.
 *
 * ⚠️ HONEST READING: criterion 2 of the spec ("cross-branch jumps must not exceed
 * the kernel's") is still NOT met — 14 against the kernel's 13. The plateau is
 * structural, not a tuning shortfall:
 *   · 4 of those 14 presses have **no non-cross-branch candidate at all** in that
 *     half-plane, so refusing would turn them into dead corners (criterion 1);
 *   · the other 10 would each need an absurd weight — the cheapest needs
 *     FAR ≥ 306, the worst needs FAR > 6.6e9 — because their in-branch
 *     alternative is 300–6e9 times more off-axis (`.scratch/km-m9/analyze-far.mjs`,
 *     `far-analysis.json`). A weight that large would effectively disable
 *     cross-branch navigation.
 * ⇒ 1.4 is where the WEIGHT lever ends, not where the criterion is satisfied.
 * Rolling back to the originally approved 1.0 is a one-line change here.
 */
var KM_NAV_WEIGHT_FAR = 1.4

/**
 * The rollback switch (§3 of the spec). `false` ⇒ the shell does not claim the
 * canvas arrow keys at all: they fall through to the engine's `KeyboardModule`,
 * byte-identically to the pre-M9 behaviour (E5). Read through
 * `kmNavModelEnabled` and nowhere else, so "which navigator is live" has a
 * single answer.
 */
var KM_NAV_SHELL_MODEL = true

/** Is the shell's cost model driving the canvas arrows (as opposed to the kernel's)? */
function kmNavModelEnabled() {
  return KM_NAV_SHELL_MODEL === true
}

/** The four arrow directions as unit vectors in SCREEN space (y grows down). */
var KM_NAV_DIRECTIONS = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
}

/** The unit vector of one direction name, or null (unknown directions never move). */
function kmNavAxis(direction) {
  var name = typeof direction === 'string' ? direction.toLowerCase() : ''
  return Object.prototype.hasOwnProperty.call(KM_NAV_DIRECTIONS, name) ? KM_NAV_DIRECTIONS[name] : null
}

/** The centre of one rect, or null. */
function kmNavRectCenter(rect) {
  if (!rect) return null
  if (!isFinite(rect.left) || !isFinite(rect.top)) return null
  if (!(rect.width > 0) || !(rect.height > 0)) return null
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

/**
 * The EDGE gap between two boxes (§2).
 *
 * The sign convention is the kernel's (`j = max(left) - min(right) - wa - wb`
 * collapses to exactly this), but the overlap case is CLAMPED to 0 here instead
 * of being carried as a negative number: the model wants "how far do I have to
 * cross", and two boxes that intersect are separated by nothing.
 *
 * @param {object} a - `{left, top, width, height}`
 * @param {object} b - same shape
 * @returns {{dx:number, dy:number, gap:number}|null} `null` when a box is unusable.
 */
function kmNavEdgeGap(a, b) {
  if (!a || !b) return null
  var corners = [a.left, a.top, a.width, a.height, b.left, b.top, b.width, b.height]
  for (var i = 0; i < corners.length; i += 1) if (!isFinite(corners[i])) return null
  if (!(a.width > 0) || !(a.height > 0) || !(b.width > 0) || !(b.height > 0)) return null
  var dx = Math.max(0, Math.max(a.left, b.left) - Math.min(a.left + a.width, b.left + b.width))
  var dy = Math.max(0, Math.max(a.top, b.top) - Math.min(a.top + a.height, b.top + b.height))
  return { dx: dx, dy: dy, gap: Math.sqrt(dx * dx + dy * dy) }
}

/**
 * THE cost function. Lower wins; `Infinity` means "not a candidate".
 *
 * @param {object} input
 * @param {number} input.along - projection on the key's axis (signed).
 * @param {number} input.across - signed offset perpendicular to that axis.
 * @param {number} [input.relationWeight] - tree weight, ≥ 0 (default 1 = none).
 * @param {number} [input.distance] - the base distance; DEFAULTS to the centre
 *   distance `hypot(along, across)` (the hotbox's model). The canvas passes the
 *   edge gap from `kmNavEdgeGap`.
 * @param {number} [input.power] - the `cos θ` exponent; defaults to
 *   `KM_NAV_ANGLE_POWER`.
 * @returns {number} `distance × relationWeight ÷ cos(θ)^power`, or `Infinity`
 *   only when the candidate is behind the key (or on the 90° boundary).
 *
 * ⛔ The ONLY rejection is `along <= 0`. There is no angle gate and no distance
 * cap: a candidate 89° off-axis is expensive, never impossible, which is exactly
 * the property M8 established for the ring and M9 needed for the canvas.
 */
function navCost(input) {
  var options = input || {}
  var along = typeof options.along === 'number' ? options.along : NaN
  var across = typeof options.across === 'number' ? options.across : NaN
  if (!isFinite(along) || !isFinite(across)) return Infinity
  if (!(along > 0)) return Infinity
  var lateral = Math.abs(across)
  var hypot = Math.sqrt(along * along + lateral * lateral)
  if (!(hypot > 0)) return Infinity
  var distance = typeof options.distance === 'number' ? options.distance : hypot
  if (!isFinite(distance) || !(distance >= 0)) return Infinity
  var weight = typeof options.relationWeight === 'number' ? options.relationWeight : 1
  if (!isFinite(weight) || !(weight > 0)) return Infinity
  var power = typeof options.power === 'number' ? options.power : KM_NAV_ANGLE_POWER
  if (!isFinite(power) || !(power >= 0)) return Infinity
  // `cos θ > 0` for every survivor, so the cost is always finite here: the
  // penalty can grow without bound but can never reach "refuse".
  var cosT = along / hypot
  return (distance * weight) / Math.pow(cosT, power)
}

/**
 * Is `ancestor` a proper ancestor of `node`? (The node itself does not count.)
 * @returns {boolean}
 */
function kmNavIsAncestor(ancestor, node) {
  if (!ancestor || !node) return false
  var cursor = null
  try {
    cursor = node.parent || null
  } catch (error) {
    cursor = null
  }
  var guard = 0
  while (cursor && guard < 4096) {
    if (cursor === ancestor) return true
    try {
      cursor = cursor.parent || null
    } catch (error) {
      cursor = null
    }
    guard += 1
  }
  return false
}

/**
 * Which top-level branch a node belongs to: the child of the root it descends
 * from (itself for a level-1 node), or null for the root and for detached nodes.
 */
function kmNavBranchKey(node) {
  if (!node) return null
  var cursor = node
  var guard = 0
  while (cursor && guard < 4096) {
    var parent = null
    try {
      parent = cursor.parent || null
    } catch (error) {
      parent = null
    }
    if (!parent) return null
    var grandparent = null
    try {
      grandparent = parent.parent || null
    } catch (error) {
      grandparent = null
    }
    if (!grandparent) return cursor
    cursor = parent
    guard += 1
  }
  return null
}

/**
 * The relation between the pole and one candidate, as the weight table's key:
 * `kin` (parent / child / same-parent sibling), `branch` (same branch but not
 * kin: ancestor, descendant, cousin), or `far` (another branch / unrelated).
 *
 * @returns {'kin'|'branch'|'far'}
 */
function kmNavRelationKind(pole, candidate) {
  if (!pole || !candidate || pole === candidate) return 'far'
  var poleParent = null
  var candidateParent = null
  try {
    poleParent = pole.parent || null
  } catch (error) {
    poleParent = null
  }
  try {
    candidateParent = candidate.parent || null
  } catch (error) {
    candidateParent = null
  }
  if (candidateParent === pole) return 'kin'
  if (poleParent === candidate) return 'kin'
  if (poleParent && candidateParent && poleParent === candidateParent) return 'kin'
  if (kmNavIsAncestor(pole, candidate) || kmNavIsAncestor(candidate, pole)) return 'branch'
  var poleBranch = kmNavBranchKey(pole)
  var candidateBranch = kmNavBranchKey(candidate)
  if (poleBranch && candidateBranch && poleBranch === candidateBranch) return 'branch'
  return 'far'
}

/** The weight of one relation (§2's table), from the three named constants. */
function kmNavRelationWeight(pole, candidate) {
  var kind = kmNavRelationKind(pole, candidate)
  if (kind === 'kin') return KM_NAV_WEIGHT_KIN
  if (kind === 'branch') return KM_NAV_WEIGHT_BRANCH
  return KM_NAV_WEIGHT_FAR
}

/**
 * Is one node collapsed? `isExpanded()` is the engine's own answer and wins when
 * it exists; `expandState` is the data field it is derived from, and is the
 * fallback for a stub tree.
 * @returns {boolean}
 */
function kmNavIsCollapsed(node) {
  if (!node) return false
  try {
    if (typeof node.isExpanded === 'function') return node.isExpanded() === false
  } catch (error) {
    // fall through to the data field
  }
  try {
    if (typeof node.getData === 'function') return node.getData('expandState') === 'collapse'
  } catch (error) {
    // a node without data is treated as expanded
  }
  return false
}

/**
 * Is one node VISIBLE — i.e. is every ancestor expanded?
 *
 * ⛔ A collapsed ancestor hides its whole subtree: those nodes are not painted,
 * so they must never be candidates. The kernel does not do this (it builds its
 * nearest-node table with `traverse()` over every node and lets the layout box
 * of a hidden node answer), which is one of the honest differences the M9
 * comparison table records.
 *
 * The node's OWN expand state does not hide it: a collapsed node is still on
 * screen (with its marker), and is still a legal destination.
 *
 * @returns {boolean}
 */
function kmNavIsVisible(node) {
  if (!node) return false
  var cursor = null
  try {
    cursor = node.parent || null
  } catch (error) {
    cursor = null
  }
  var guard = 0
  while (cursor && guard < 4096) {
    if (kmNavIsCollapsed(cursor)) return false
    try {
      cursor = cursor.parent || null
    } catch (error) {
      cursor = null
    }
    guard += 1
  }
  return true
}

/**
 * The node's box on screen, in CLIENT coordinates, or null when it is not
 * painted. This is the single measurement seam for the canvas arrows: it
 * delegates to ./inline-edit.js `kmNodeFrameRect`, the M7-edit measurement that
 * reads the outline renderer's real `<rect>`/`<path>` through
 * `getBoundingClientRect()` and therefore already carries the pan and the zoom.
 * ⛔ No synthetic layout coordinate is ever used for the angle (§6 of the spec).
 *
 * @param {object} node - engine node.
 * @returns {{left:number,top:number,width:number,height:number}|null}
 */
function kmNavNodeRect(node) {
  if (!node) return null
  if (typeof kmNodeFrameRect !== 'function') return null
  try {
    return kmNodeFrameRect(node) || null
  } catch (error) {
    return null
  }
}

/**
 * Pick the candidate an arrow key should go to: the smallest `navCost`.
 *
 * PURE by construction: it takes already-measured rectangles and touches no DOM,
 * so the geometry can be asserted in the stub suite and against the live page
 * with the same numbers.
 *
 * Ties are broken the way M8's ring breaks them — smaller gap, then smaller
 * `|across|`, then the earlier candidate order — so the answer is never decided
 * by floating-point noise.
 *
 * ⛔ An empty candidate set returns `null`. The caller must treat that as "stay
 * put", never as "take the next node in the tree order": silently circling is
 * the behaviour the user rejected for the ring (M8 §1.1) and it is no less wrong
 * on the canvas.
 *
 * @param {object} input
 * @param {{node:object, rect:object}} input.pole - the current node and its box.
 * @param {Array<{node:object, rect:object}>} input.candidates - every other
 *   visible, measured node.
 * @param {string} input.direction - `left` | `right` | `up` | `down`.
 * @param {Function} [input.relationWeight] - `(poleNode, candidateNode) => number`;
 *   defaults to `kmNavRelationWeight`.
 * @param {number} [input.power] - overrides `KM_NAV_ANGLE_POWER` (tests only).
 * @returns {{node:object, rect:object, cost:number, gap:number, along:number,
 *   across:number, weight:number, relation:string}|null}
 */
function kmNavPick(input) {
  var options = input || {}
  var pole = options.pole || null
  var candidates = Array.isArray(options.candidates) ? options.candidates : []
  var axis = kmNavAxis(options.direction)
  if (!axis || !pole || !pole.node) return null
  var poleCenter = kmNavRectCenter(pole.rect)
  if (!poleCenter) return null
  var weightOf = typeof options.relationWeight === 'function' ? options.relationWeight : kmNavRelationWeight
  var best = null
  var bestCost = Infinity
  var bestGap = Infinity
  var bestLateral = Infinity
  var bestAlong = 0
  var bestAcross = 0
  var bestWeight = 1
  for (var i = 0; i < candidates.length; i += 1) {
    var candidate = candidates[i]
    if (!candidate || !candidate.node || candidate.node === pole.node) continue
    var center = kmNavRectCenter(candidate.rect)
    if (!center) continue
    var gap = kmNavEdgeGap(pole.rect, candidate.rect)
    if (!gap) continue
    var dx = center.x - poleCenter.x
    var dy = center.y - poleCenter.y
    var along = dx * axis.x + dy * axis.y
    var across = dx * -axis.y + dy * axis.x
    var weight = 1
    try {
      weight = weightOf(pole.node, candidate.node)
    } catch (error) {
      weight = 1
    }
    var cost = navCost({
      along: along,
      across: across,
      distance: gap.gap,
      relationWeight: weight,
      power: options.power,
    })
    if (!isFinite(cost)) continue
    var lateral = Math.abs(across)
    if (cost < bestCost - 1e-12) {
      best = candidate
      bestCost = cost
      bestGap = gap.gap
      bestLateral = lateral
      bestAlong = along
      bestAcross = across
      bestWeight = weight
      continue
    }
    if (Math.abs(cost - bestCost) <= 1e-12) {
      if (gap.gap < bestGap - 1e-9) {
        best = candidate
        bestGap = gap.gap
        bestLateral = lateral
        bestAlong = along
        bestAcross = across
        bestWeight = weight
        continue
      }
      if (Math.abs(gap.gap - bestGap) <= 1e-9 && lateral < bestLateral - 1e-9) {
        best = candidate
        bestLateral = lateral
        bestAlong = along
        bestAcross = across
        bestWeight = weight
      }
      // Still tied: the earlier candidate already won, because this loop only
      // replaces on a strict win.
    }
  }
  if (!best) return null
  return {
    node: best.node,
    rect: best.rect,
    cost: bestCost,
    gap: bestGap,
    along: bestAlong,
    across: bestAcross,
    weight: bestWeight,
    relation: kmNavRelationKind(pole.node, best.node),
  }
}
