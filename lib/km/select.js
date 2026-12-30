/*
 * Selection family (M8) — 全选 / 反选 / 选择兄弟节点 / 选择同级节点 / 选择路径 /
 * 选择子树.
 *
 * WHY THIS FILE EXISTS
 * --------------------
 * The shipped KityMinder core has NO command for any of the six (the only
 * selection shortcut is `Ctrl+A` → the core's own `selectall` module). The
 * reference product implements all six in its SHELL, on top of `traverse` +
 * `select` — read out of the deployed bundle, `.scratch/ux-site/site.js`:
 *
 *   all:      getRoot().traverse(n => push(n)); select(list, true)
 *   revert:   traverse, keep the nodes NOT in getSelectedNodes()
 *   siblings: for each selected, every child of its parent
 *   level:    the set of getLevel() values of the selection, then every node
 *             whose level is in that set
 *   path:     for each selected, itself and every ancestor (`node.parent`)
 *   tree:     for each selected, itself and every descendant (`node.traverse`)
 *
 * That is what this module reproduces, with exactly that shape, so a later diff
 * against the reference lines up. Two deliberate hardenings:
 *
 *   · a failing traversal never yields a half-selection that silently replaces
 *     the user's selection — the collect step is pure and completes before
 *     anything is selected;
 *   · "nothing to select" is a REASON (`needSelection` / `empty`), never a
 *     silent no-op: the body turns it into a status line.
 *
 * Copy: this file has no string literal for the UI. The reasons travel as
 * dictionary keys (./plugin.js), and the caller resolves them.
 */

/**
 * Shell command name → selection kind. The names are the reference's own
 * (`ui/directive/selectAll`), which is why they read `selectsiblings` rather
 * than `select-siblings`: the toolbar button id keeps the dash, the command
 * keeps the reference spelling.
 */
var KM_SELECT_COMMANDS = {
  selectall: 'all',
  selectinvert: 'invert',
  selectsiblings: 'siblings',
  selectlevel: 'level',
  selectpath: 'path',
  selecttree: 'tree',
}

/** The six kinds, in the reference's own order (`items=["revert",…]`). */
var KM_SELECT_KINDS = ['all', 'invert', 'siblings', 'level', 'path', 'tree']

/**
 * Map one command name to its kind.
 * @param {string} name
 * @returns {string|null} `all|invert|siblings|level|path|tree`, or null.
 */
function kmSelectKindOf(name) {
  if (typeof name !== 'string') return null
  return Object.prototype.hasOwnProperty.call(KM_SELECT_COMMANDS, name) ? KM_SELECT_COMMANDS[name] : null
}

/** The node list a Minder reports as selected; always an array. */
function kmSelectSelected(minder) {
  if (!minder || typeof minder.getSelectedNodes !== 'function') return []
  var nodes = null
  try {
    nodes = minder.getSelectedNodes()
  } catch (error) {
    return []
  }
  return Array.isArray(nodes) ? nodes.slice() : []
}

/** The document root, or null when the engine has no document yet. */
function kmSelectRoot(minder) {
  if (!minder || typeof minder.getRoot !== 'function') return null
  try {
    return minder.getRoot() || null
  } catch (error) {
    return null
  }
}

/** Every node of one subtree (the node itself included), via the engine's own `traverse`. */
function kmSelectSubtree(node, push) {
  if (!node) return
  if (typeof node.traverse === 'function') {
    node.traverse(function (each) { push(each) })
    return
  }
  push(node)
}

/** The level of one node, or -1 when the engine does not report one. */
function kmSelectLevelOf(node) {
  if (!node || typeof node.getLevel !== 'function') return -1
  try {
    var level = node.getLevel()
    return typeof level === 'number' && isFinite(level) ? level : -1
  } catch (error) {
    return -1
  }
}

/**
 * Collect the nodes one selection kind means. PURE: it only reads the tree.
 *
 * @param {string} kind - one of `KM_SELECT_KINDS`.
 * @param {object|null} root - the document root node.
 * @param {object[]} selected - the nodes selected right now.
 * @returns {{nodes: object[], reason: string}} `reason` is `ok`, `needSelection`,
 *   `noRoot`, `unknown` or `empty`.
 */
function kmSelectCollect(kind, root, selected) {
  var picked = []
  var has = []
  function push(node) {
    if (!node || has.indexOf(node) >= 0) return
    has.push(node)
    picked.push(node)
  }
  var current = Array.isArray(selected) ? selected : []
  var kinds = KM_SELECT_KINDS
  if (kinds.indexOf(kind) < 0) return { nodes: [], reason: 'unknown' }
  if (!root || typeof root.traverse !== 'function') return { nodes: [], reason: 'noRoot' }
  // Five of the six are defined relative to the selection; only 全选 and 反选 are
  // not. A button pressed with nothing selected must say so, not do nothing.
  if (kind !== 'all' && kind !== 'invert' && current.length === 0) {
    return { nodes: [], reason: 'needSelection' }
  }

  if (kind === 'all') {
    root.traverse(function (node) { push(node) })
  } else if (kind === 'invert') {
    root.traverse(function (node) {
      if (current.indexOf(node) < 0) push(node)
    })
  } else if (kind === 'siblings') {
    for (var s = 0; s < current.length; s += 1) {
      var parent = current[s] && current[s].parent ? current[s].parent : null
      var children = parent && Array.isArray(parent.children) ? parent.children : []
      for (var c = 0; c < children.length; c += 1) push(children[c])
    }
  } else if (kind === 'level') {
    var levels = []
    for (var l = 0; l < current.length; l += 1) {
      var level = kmSelectLevelOf(current[l])
      if (level >= 0 && levels.indexOf(level) < 0) levels.push(level)
    }
    root.traverse(function (node) {
      if (levels.indexOf(kmSelectLevelOf(node)) >= 0) push(node)
    })
  } else if (kind === 'path') {
    for (var p = 0; p < current.length; p += 1) {
      var walk = current[p]
      while (walk && has.indexOf(walk) < 0) {
        push(walk)
        walk = walk.parent || null
      }
    }
  } else if (kind === 'tree') {
    for (var t = 0; t < current.length; t += 1) {
      kmSelectSubtree(current[t], push)
    }
  }

  return { nodes: picked, reason: picked.length === 0 ? 'empty' : 'ok' }
}

/**
 * Run one selection kind on a live Minder.
 *
 * The ONLY way this module changes the document's selection is
 * `minder.select(nodes, true)` followed by `minder.refresh()` — the same call
 * the reference shell makes, so the engine's own `selectionchange`,
 * `renderChangedSelection` and status transitions all still run.
 *
 * @param {object} minder
 * @param {string} kind - one of `KM_SELECT_KINDS`.
 * @returns {{ok: boolean, count: number, reason: string}} never throws.
 */
function kmSelectRun(minder, kind) {
  if (!minder || typeof minder.select !== 'function') return { ok: false, count: 0, reason: 'noRoot' }
  var root = kmSelectRoot(minder)
  var collected = kmSelectCollect(kind, root, kmSelectSelected(minder))
  /*
   * `empty` is a RESULT, not a refusal: 反选 with everything already selected
   * means "select nothing", which is a real answer and must actually clear the
   * selection. `needSelection` / `noRoot` / `unknown` are refusals — nothing is
   * touched and the caller explains why.
   */
  if (collected.reason !== 'ok' && collected.reason !== 'empty') {
    return { ok: false, count: 0, reason: collected.reason }
  }
  try {
    minder.select(collected.nodes, true)
  } catch (error) {
    return { ok: false, count: 0, reason: 'failed' }
  }
  try {
    // `refresh()` re-renders the selection; it is a no-op on engines without it.
    if (typeof minder.refresh === 'function') minder.refresh()
  } catch (error) {
    // the selection is already in place; a failed repaint is not a failed select
  }
  return collected.reason === 'empty'
    ? { ok: false, count: 0, reason: 'empty' }
    : { ok: true, count: collected.nodes.length, reason: 'ok' }
}
