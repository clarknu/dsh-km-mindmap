/*
 * KM mindmap undo/redo stack — authored source, concatenated into lib/client.js
 * by lib/km/build.mjs (see the header of ./Body.js for why the bundle is a
 * single classic script).
 *
 * Why this file exists (design §6.1): kityminder-core ships NO history module —
 * the `history` you may remember lives in kityminder-editor, which is GPL-2.0
 * and therefore cannot be copied. So the stack is ours, built only on two
 * documented engine methods:
 *
 *   minder.exportJson()  → { root, template, theme, version }   (snapshot)
 *   minder.importJson(d) → replaces root/template/theme, refreshes, and fires
 *                          `contentchange` + `interactchange`   (replay)
 *
 * Evidence for the trigger event (all in vendor/kityminder-core.js, which is
 * the code that actually runs):
 *   · execCommand fires `contentchange` **synchronously** after `execute()`,
 *     but only when the command reports `isContentChanged()` — camera/hand/move
 *     set that to false, so pure view moves never pollute the stack.
 *   · importJson fires `contentchange` itself ⇒ replay MUST be suppressed or
 *     undo would record itself as a new step (design §6.1 `suppressHistory`).
 *   · refresh() also fires `contentchange`.
 *
 * Snapshot format: canonical JSON (keys sorted recursively) so that
 * "same document, different key order" is never pushed twice. The text is what
 * importJson receives back, so nothing else has to be normalised.
 */

/** Design §6.1: at most 50 steps (including the baseline). */
var KM_HISTORY_LIMIT = 50

/** Design §6.1: one snapshot 300 ms after the last change. */
var KM_HISTORY_DEBOUNCE_MS = 300

/**
 * Per-tab buckets: tab identity → history controller. The stack itself is
 * owned by the controller (and by the per-container Minder record); this map
 * exists so that a tab's stack is released when the tab unmounts, and so that
 * the bucketing can be asserted without reaching into React internals.
 */
var KM_HISTORY_BUCKETS = typeof Map === 'function' ? new Map() : null

/**
 * Stable JSON text with recursively sorted keys: the identity used to decide
 * whether a snapshot differs from the one on top of the stack.
 * @param {*} value - any JSON value from `exportJson()`.
 * @returns {string} canonical text.
 */
function kmHistoryCanonical(value) {
  if (Array.isArray(value)) {
    var items = []
    for (var i = 0; i < value.length; i += 1) items.push(kmHistoryCanonical(value[i]))
    return '[' + items.join(',') + ']'
  }
  if (typeof value === 'object' && value !== null) {
    var keys = Object.keys(value).filter(function (key) { return value[key] !== undefined }).sort()
    var pairs = []
    for (var j = 0; j < keys.length; j += 1) {
      pairs.push(JSON.stringify(keys[j]) + ':' + kmHistoryCanonical(value[keys[j]]))
    }
    return '{' + pairs.join(',') + '}'
  }
  var text = JSON.stringify(value)
  return text === undefined ? 'null' : text
}

/**
 * Create the undo stack for one Minder instance (one document tab).
 *
 * @param {object} options
 * @param {object} options.minder - the live Minder instance (design §6.3).
 * @param {string} options.key - tab identity; the bucketing key (design §6.1).
 * @param {number} [options.limit] - stack depth, default `KM_HISTORY_LIMIT`.
 * @param {number} [options.debounceMs] - coalescing window, default
 *   `KM_HISTORY_DEBOUNCE_MS`.
 * @param {Function} [options.onChange] - called with `state()` whenever the
 *   stack moves, so a toolbar can re-render its disabled states.
 * @returns {object} controller: `reset/undo/redo/flush/state/dispose`.
 */
function createKmHistory(options) {
  var settings = options || {}
  var minder = settings.minder || null
  var key = typeof settings.key === 'string' && settings.key !== '' ? settings.key : 'km'
  var limit = typeof settings.limit === 'number' && settings.limit > 1 ? Math.floor(settings.limit) : KM_HISTORY_LIMIT
  var debounceMs = typeof settings.debounceMs === 'number' && settings.debounceMs >= 0
    ? settings.debounceMs
    : KM_HISTORY_DEBOUNCE_MS
  var onChange = typeof settings.onChange === 'function' ? settings.onChange : null

  /** Snapshots, oldest first; the entry at `index` is what the editor shows. */
  var snapshots = []
  var index = -1
  var timer = null
  var suppress = false
  var disposed = false

  /** The current document as canonical text, or null when the engine cannot export. */
  function exportSnapshot() {
    if (!minder || typeof minder.exportJson !== 'function') return null
    try {
      return kmHistoryCanonical(minder.exportJson())
    } catch (error) {
      return null
    }
  }

  function state() {
    return {
      key: key,
      canUndo: !disposed && index > 0,
      canRedo: !disposed && index >= 0 && index < snapshots.length - 1,
      depth: snapshots.length,
      position: index,
      limit: limit,
    }
  }

  function notify() {
    if (disposed || !onChange) return
    try {
      onChange(state())
    } catch (ignored) {
      // A listener failure must never break the engine's dispatch.
    }
  }

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  /** Push one snapshot, dropping the redo tail and the oldest entry past the limit. */
  function push(snapshot) {
    if (disposed || snapshot === null) return false
    if (index >= 0 && snapshots[index] === snapshot) return false
    if (index < snapshots.length - 1) snapshots = snapshots.slice(0, index + 1)
    snapshots.push(snapshot)
    if (snapshots.length > limit) snapshots = snapshots.slice(snapshots.length - limit)
    index = snapshots.length - 1
    notify()
    return true
  }

  /** Debounced snapshot: one entry 300 ms after the last content change. */
  function schedule() {
    if (disposed || suppress) return
    clearTimer()
    timer = setTimeout(function () {
      timer = null
      push(exportSnapshot())
    }, debounceMs)
  }

  /** Write a pending coalesced change into the stack before undoing/redoing. */
  function flush() {
    if (timer !== null) {
      clearTimer()
      push(exportSnapshot())
    }
  }

  /** Replay one snapshot; the suppressed flag stops the echo from re-entering the stack. */
  function replay(snapshot) {
    if (!minder || typeof minder.importJson !== 'function') return false
    var doc = null
    try {
      doc = JSON.parse(snapshot)
    } catch (error) {
      return false
    }
    suppress = true
    try {
      // importJson refreshes and fires contentchange/interactchange itself.
      minder.importJson(doc)
    } catch (error) {
      return false
    } finally {
      suppress = false
    }
    return true
  }

  /** Seed the stack with the document as it now stands (opened, reloaded, or discarded). */
  function reset() {
    if (disposed) return state()
    clearTimer()
    snapshots = []
    index = -1
    var baseline = exportSnapshot()
    if (baseline !== null) {
      snapshots.push(baseline)
      index = 0
    }
    notify()
    return state()
  }

  function undo() {
    if (disposed) return false
    flush()
    if (index <= 0) return false
    index -= 1
    if (!replay(snapshots[index])) {
      index += 1
      return false
    }
    notify()
    return true
  }

  function redo() {
    if (disposed) return false
    flush()
    if (index < 0 || index >= snapshots.length - 1) return false
    index += 1
    if (!replay(snapshots[index])) {
      index -= 1
      return false
    }
    notify()
    return true
  }

  function dispose() {
    if (disposed) return
    disposed = true
    clearTimer()
    if (minder && typeof minder.off === 'function') {
      try {
        minder.off('contentchange', schedule)
      } catch (ignored) {
        // Leaving one listener behind on a discarded instance is harmless.
      }
    }
    if (KM_HISTORY_BUCKETS && KM_HISTORY_BUCKETS.get(key) === api) KM_HISTORY_BUCKETS.delete(key)
    snapshots = []
    index = -1
  }

  var api = {
    key: key,
    reset: reset,
    undo: undo,
    redo: redo,
    flush: flush,
    state: state,
    dispose: dispose,
  }

  if (minder && typeof minder.on === 'function') {
    try {
      minder.on('contentchange', schedule)
    } catch (ignored) {
      // Without the listener the stack simply stays at its baseline.
    }
  }
  if (KM_HISTORY_BUCKETS) KM_HISTORY_BUCKETS.set(key, api)

  return api
}
