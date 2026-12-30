/*
 * KM mindmap lifecycle — authored source, concatenated into lib/client.js by
 * lib/km/build.mjs (single-classic-script constraint: see ./Body.js header).
 *
 * WHY this file exists
 * -------------------
 * vendor/kityminder-core.js leaks on teardown, and its own destroy() cannot be
 * used at all:
 *
 *   · core/module.js  destroy()  →  this._resetEvents()  →  _initEvents() +
 *     _bindEvents()  ⇒  every destroy() call REBINDS `window.resize` and the
 *     thirteen paper events instead of unbinding them (see km-port-notes §6.2).
 *   · that same destroy() then calls `this._garbage()`, whose first statement is
 *     `this.clearSelect()` — a method this dist does NOT define anywhere (grep
 *     `clearSelect` in vendor/kityminder-core.js: exactly one hit, the call).
 *     ⇒ destroy() throws before any module teardown runs, and leaves the
 *     rebound listeners behind. Measured: window listeners 4 → 5 (resize 1 → 2)
 *     and `_interactScheduled === true` after a single destroy().
 *   · three modules bind anonymous `window mouseup` handlers that no code ever
 *     removes (dragtree, select, view), and core/event.js binds an anonymous
 *     `window resize`.
 *   · ImageViewer binds a `document keydown` and its dispose() removes the wrong
 *     event name (`document.removeEventListener("remove", …)`) ⇒ that listener
 *     is unreachable through the engine's own API.
 *   · `_interactChange()` schedules a 100 ms timer and stores only a BOOLEAN
 *     (`_interactScheduled`), never the timer id ⇒ a pending `interactchange`
 *     fires into a dead component unless someone else remembers the id.
 *
 * The vendor bytes must stay byte-identical (audit + upgrade), so the fix is a
 * RUNTIME capture shim instead of a patch of the dist:
 *
 *   install()  → wrap EventTarget#add/removeEventListener (and the window /
 *                document own methods when they are not the prototype ones)
 *                plus window#setTimeout / clearTimeout, BEFORE the Minder is
 *                constructed.
 *   capture    → every registration whose target is `window`, `document`, our
 *                container, or a node inside our container is recorded
 *                (target, type, original handler, wrapper, capture flag).
 *                Anything else — the host app's listeners, other plugins', the
 *                engine's detached image-viewer widgets — is left alone.
 *   construct  → the Minder is built inside construct(fn) so construction-time
 *                timers are attributed to us as well.
 *   teardown() → remove recorded listeners in reverse order, clear recorded
 *                timers (then the engine's own stored ids), remove the DOM the
 *                engine added to the container, restore the container's class
 *                and inline style, and release the patch when the last
 *                lifecycle goes away.
 *
 * Listener wrappers keep exact `this`/return semantics and the original handler
 * is recoverable, so engine code that removes a DOM listener by its original
 * function still works (our patched removeEventListener unwraps it).
 */

/**
 * One shared patch for every mounted editor, ref-counted. Patching must be
 * idempotent across React StrictMode double mounts and across sibling tabs.
 */
var KM_LIFECYCLE_PATCH = null

/** The engine's own timer fields, read from the dist (see the header table). */
var KM_ENGINE_TIMER_FIELDS = ['_interactScheduled', '_mousewheeltimer', '_wheelZoomTimeout']

/**
 * Describe a listener target for diagnostics (never used for decisions).
 * @param {*} target
 * @returns {string}
 */
function kmDescribeTarget(target) {
  if (target === null || target === undefined) return 'null'
  try {
    var win = typeof window === 'undefined' ? null : window
    if (win && target === win) return 'window'
    if (win && target === win.document) return 'document'
    if (typeof target.tagName === 'string') {
      var cls = target.className
      var text = typeof cls === 'string' ? cls : (cls && typeof cls.baseVal === 'string' ? cls.baseVal : '')
      return '<' + target.tagName.toLowerCase() + (text ? '.' + text.trim().split(/\s+/).join('.') : '') + '>'
    }
  } catch (error) {
    // diagnostics must never throw
  }
  return Object.prototype.toString.call(target)
}

/**
 * Build the shared patch object on first use.
 * @returns {object} patch with `refs`, `targets`, `originalX` handles and the
 *   list of active lifecycles that get first refusal on each registration.
 */
function kmLifecyclePatch() {
  if (KM_LIFECYCLE_PATCH) return KM_LIFECYCLE_PATCH

  var patch = {
    refs: 0,
    active: [],
    targets: [],
    protoObject: null,
    origAdd: null,
    origRemove: null,
    origSetTimeout: null,
    origClearTimeout: null,
    patched: false,
  }
  KM_LIFECYCLE_PATCH = patch
  return patch
}

/**
 * Point one object's method at a replacement, remembering how to undo it.
 * Only own/prototype-resolved values are replaced; a surface that does not have
 * the method is skipped (e.g. a stubbed document without setTimeout).
 */
function kmPatchMethod(patch, object, name, replacementFactory) {
  if (!object) return false
  var original
  try {
    original = object[name]
  } catch (error) {
    return false
  }
  if (typeof original !== 'function') return false
  for (var i = 0; i < patch.targets.length; i += 1) {
    if (patch.targets[i].object === object && patch.targets[i].name === name) return false
  }
  var replacement = replacementFactory(original)
  try {
    object[name] = replacement
  } catch (error) {
    return false
  }
  patch.targets.push({ object: object, name: name, original: original })
  return true
}

/** Undo every replacement, newest first. */
function kmRestoreMethods(patch) {
  for (var i = patch.targets.length - 1; i >= 0; i -= 1) {
    var entry = patch.targets[i]
    try {
      entry.object[entry.name] = entry.original
    } catch (error) {
      // a frozen surface keeps our wrapper; nothing better is available
    }
  }
  patch.targets.length = 0
}

/** True when a captured registration belongs to one of the active editors. */
function kmLifecycleOwnerOf(patch, target) {
  for (var i = 0; i < patch.active.length; i += 1) {
    if (patch.active[i].accepts(target)) return patch.active[i]
  }
  return null
}

/**
 * The ORIGINAL (pre-shim) method to use when binding for one surface.
 *
 * This is what keeps the shim from ever binding through its own wrapper: the
 * replaced method is looked up per surface (window, document, the prototype),
 * and the prototype's original is the inherited fallback. Reaching for
 * `patch.origAdd` or `target.addEventListener` instead would re-enter the shim
 * when the page's surface differs from the prototype (measured: unbounded
 * recursion until the stack overflowed).
 *
 * @returns {Function|null} the original method, or null when unsupported.
 */
function kmOriginalMethod(patch, target, name) {
  if (!patch) return null
  for (var i = 0; i < patch.targets.length; i += 1) {
    var entry = patch.targets[i]
    if (entry.name === name && entry.object === target) return entry.original
  }
  for (var j = 0; j < patch.targets.length; j += 1) {
    var prototypeEntry = patch.targets[j]
    if (prototypeEntry.name === name && prototypeEntry.object === patch.protoObject) return prototypeEntry.original
  }
  return null
}

/** Install the shared patch (idempotent). */
function kmInstallLifecyclePatch(patch) {
  if (patch.patched) return
  patch.patched = true

  var proto = null
  try {
    proto = typeof EventTarget !== 'undefined' ? EventTarget.prototype : null
  } catch (error) {
    proto = null
  }

  /** Wrap one addEventListener: record it, then delegate unchanged. */
  function wrapAdd(original) {
    return function (type, handler, options) {
      try {
        if (handler && (typeof handler === 'function' || typeof handler === 'object')) {
          var owner = kmLifecycleOwnerOf(patch, this)
          if (owner) {
            // The owner binds a timer-attributing WRAPPER through the original
            // method, so this call must not also bind the raw handler — that
            // would register the same listener twice.
            owner.capture(this, String(type), handler, options)
            return undefined
          }
        }
      } catch (error) {
        // recording must never break the caller's registration
      }
      return original.call(this, type, handler, options)
    }
  }

  /** Wrap one removeEventListener: unwrap our handler, then delegate. */
  function wrapRemove(original) {
    return function (type, handler, options) {
      try {
        var owner = kmLifecycleOwnerOf(patch, this)
        if (owner) {
          var resolved = owner.unwrap(this, String(type), handler, options)
          if (resolved !== handler) return original.call(this, type, resolved, options)
        }
      } catch (error) {
        // fall through to the unmodified call
      }
      return original.call(this, type, handler, options)
    }
  }

  patch.protoObject = proto
  patch.origAdd = proto && proto.addEventListener
  patch.origRemove = proto && proto.removeEventListener
  if (proto && typeof proto.addEventListener === 'function') {
    kmPatchMethod(patch, proto, 'addEventListener', wrapAdd)
    kmPatchMethod(patch, proto, 'removeEventListener', wrapRemove)
  }

  var win = typeof window === 'undefined' ? null : window
  var doc = win && win.document
  // A page may own its window/document methods (or a previous shim may have
  // replaced them); wrap those surfaces only when they are not the prototype's.
  if (win && win.addEventListener !== (proto && proto.addEventListener)) {
    kmPatchMethod(patch, win, 'addEventListener', wrapAdd)
    kmPatchMethod(patch, win, 'removeEventListener', wrapRemove)
  }
  if (doc && doc.addEventListener !== (proto && proto.addEventListener)) {
    kmPatchMethod(patch, doc, 'addEventListener', wrapAdd)
    kmPatchMethod(patch, doc, 'removeEventListener', wrapRemove)
  }

  // Timers: only ids created while one of our lifecycles is "inside" engine
  // code (construction or a recorded listener) are attributed to us.
  if (win && typeof win.setTimeout === 'function') {
    patch.origSetTimeout = win.setTimeout
    kmPatchMethod(patch, win, 'setTimeout', function (original) {
      return function (callback, delay) {
        var id = original.apply(this, arguments)
        try {
          for (var i = 0; i < patch.active.length; i += 1) {
            if (patch.active[i].timerDepth > 0) patch.active[i].captureTimer(id)
          }
        } catch (error) {
          // ignore
        }
        return id
      }
    })
    patch.origClearTimeout = win.clearTimeout
    kmPatchMethod(patch, win, 'clearTimeout', function (original) {
      return function (id) {
        try {
          for (var i = 0; i < patch.active.length; i += 1) patch.active[i].forgetTimer(id)
        } catch (error) {
          // ignore
        }
        return original.apply(this, arguments)
      }
    })
  }
}

/**
 * Create the lifecycle for one mounted editor.
 * @param {object} options - `{host}`: the container the engine renders into.
 * @returns {object} lifecycle with `install/construct/adopt/teardown/stats`.
 */
function createKmLifecycle(options) {
  var host = options && options.host ? options.host : null
  var win = typeof window === 'undefined' ? null : window
  var doc = win && win.document

  var entries = []        // captured DOM listeners, in registration order
  var timers = []         // engine timer ids created while we were "inside"
  var installed = false
  var released = false

  var lifecycle = {
    /** >0 while engine code is running on our behalf (construction / dispatch). */
    timerDepth: 0,
    captured: entries,
    rememberedTimers: timers,
    host: host,
    minder: null,
    baseline: null,

    /**
     * Whether a registration target belongs to this editor: the page's window
     * or document, our container, or any node inside our container.
     */
    accepts: function (target) {
      if (!target) return false
      if (win && target === win) return true
      if (doc && target === doc) return true
      if (!host) return false
      if (target === host) return true
      try {
        if (typeof host.contains === 'function' && target.nodeType) return host.contains(target)
      } catch (error) {
        return false
      }
      return false
    },

    /** Record one registration and the wrapper that will actually be bound. */
    capture: function (target, type, handler, options) {
      var captureFlag = typeof options === 'object' && options !== null ? options.capture === true : options === true
      var self = lifecycle
      var wrapper
      if (typeof handler === 'function') {
        wrapper = function (event) {
          self.timerDepth += 1
          try {
            return handler.call(this, event)
          } finally {
            self.timerDepth -= 1
          }
        }
      } else {
        // handleEvent-style listener objects: no wrapper available, record as-is
        wrapper = handler
      }
      entries.push({
        target: target,
        type: type,
        handler: handler,
        wrapper: wrapper,
        capture: captureFlag,
        options: options,
      })
      lifecycle.bind(target, type, wrapper, options)
    },

    /** Actually bind the wrapper through the ORIGINAL method (no re-capture). */
    bind: function (target, type, wrapper, options) {
      try {
        var add = kmOriginalMethod(KM_LIFECYCLE_PATCH, target, 'addEventListener')
        if (typeof add === 'function') add.call(target, type, wrapper, options)
      } catch (error) {
        // a refusing target simply gets no listener
      }
    },

    /** Map an engine-side removeEventListener(original) back to our wrapper. */
    unwrap: function (target, type, handler, options) {
      var captureFlag = typeof options === 'object' && options !== null ? options.capture === true : options === true
      for (var i = 0; i < entries.length; i += 1) {
        var entry = entries[i]
        if (entry.target === target && entry.type === type && entry.handler === handler && entry.capture === captureFlag) {
          return entry.wrapper
        }
      }
      return handler
    },

    captureTimer: function (id) {
      if (id === null || id === undefined) return
      timers.push(id)
    },

    forgetTimer: function (id) {
      for (var i = timers.length - 1; i >= 0; i -= 1) if (timers[i] === id) timers.splice(i, 1)
    },

    /** Start recording; must run BEFORE the Minder is constructed. */
    install: function () {
      if (installed) return lifecycle
      installed = true
      var patch = kmLifecyclePatch()
      patch.refs += 1
      patch.active.push(lifecycle)
      kmInstallLifecyclePatch(patch)
      return lifecycle
    },

    /**
     * Build something (the Minder) with construction-time timers attributed to
     * this lifecycle.
     * @param {Function} factory
     * @returns {*} whatever the factory returns
     */
    construct: function (factory) {
      lifecycle.timerDepth += 1
      try {
        return factory()
      } finally {
        lifecycle.timerDepth -= 1
      }
    },

    /**
     * Remember the container's pre-engine appearance and bind the instance.
     * @param {object} minder
     */
    adopt: function (minder) {
      lifecycle.minder = minder
      if (!host) return lifecycle
      lifecycle.baseline = {
        className: host.className,
        style: typeof host.getAttribute === 'function' ? host.getAttribute('style') : (host.style ? host.style.cssText : null),
        html: typeof host.innerHTML === 'string' ? host.innerHTML : null,
      }
      return lifecycle
    },

    /** Reverse-order listener removal + timer cleanup + DOM restore. */
    teardown: function () {
      if (released) return
      released = true

      // 1. Engine timers first: they can otherwise fire during the removal loop.
      clearEngineTimers()
      for (var t = timers.length - 1; t >= 0; t -= 1) {
        try {
          if (win && typeof win.clearTimeout === 'function') win.clearTimeout(timers[t])
          else if (typeof clearTimeout === 'function') clearTimeout(timers[t])
        } catch (error) {
          // ignore
        }
      }
      timers.length = 0

      // 2. Listeners, newest first (the engine's own destroy() would rebind).
      for (var i = entries.length - 1; i >= 0; i -= 1) {
        var entry = entries[i]
        try {
          var remove = kmOriginalMethod(KM_LIFECYCLE_PATCH, entry.target, 'removeEventListener')
          if (typeof remove === 'function') remove.call(entry.target, entry.type, entry.wrapper, entry.capture)
        } catch (error) {
          // ignore
        }
      }
      entries.length = 0

      // 3. DOM the engine appended to the container (svg tree, key receiver).
      try {
        if (host) {
          if (lifecycle.baseline && lifecycle.baseline.html !== null) host.innerHTML = lifecycle.baseline.html
          if (lifecycle.baseline && lifecycle.baseline.html === null && host.childNodes) host.textContent = ''
        }
      } catch (error) {
        // ignore
      }

      // 4. Container appearance the engine wrote (km-view / km-theme-* / background).
      try {
        if (host && lifecycle.baseline) {
          if (lifecycle.baseline.className !== undefined) host.className = lifecycle.baseline.className
          var style = lifecycle.baseline.style
          if (style === null || style === undefined) {
            if (host.removeAttribute) host.removeAttribute('style')
          } else if (host.setAttribute) {
            host.setAttribute('style', style)
          }
        }
        if (host && host.removeAttribute) host.removeAttribute('data-km-mounted')
      } catch (error) {
        // ignore
      }

      // 5. Release the shared patch when the last editor is gone.
      var shared = KM_LIFECYCLE_PATCH
      if (shared) {
        var at = shared.active.indexOf(lifecycle)
        if (at >= 0) shared.active.splice(at, 1)
        shared.refs -= 1
        if (shared.refs <= 0) {
          kmRestoreMethods(shared)
          shared.patched = false
          shared.refs = 0
        }
      }
      lifecycle.minder = null
    },

    /** Diagnostics: what this lifecycle still holds. */
    stats: function () {
      return {
        installed: installed,
        released: released,
        captured: entries.length,
        timers: timers.length,
        activeEditors: KM_LIFECYCLE_PATCH ? KM_LIFECYCLE_PATCH.active.length : 0,
      }
    },
  }

  /**
   * Clear the timers the engine scheduled and forgot the id of. `destroy()` is
   * NOT called: it would rebind listeners and then throw (see the header).
   */
  function clearEngineTimers() {
    var minder = lifecycle.minder
    if (!minder) return
    for (var i = 0; i < KM_ENGINE_TIMER_FIELDS.length; i += 1) {
      var field = KM_ENGINE_TIMER_FIELDS[i]
      var value = null
      try {
        value = minder[field]
      } catch (error) {
        value = null
      }
      if (typeof value === 'number') {
        try {
          if (win && typeof win.clearTimeout === 'function') win.clearTimeout(value)
          else if (typeof clearTimeout === 'function') clearTimeout(value)
        } catch (error) {
          // ignore
        }
      }
      try {
        // `_interactScheduled` is a boolean flag in this dist; leaving it true
        // would suppress every later interaction timer on a reused instance.
        if (field === '_interactScheduled') minder[field] = false
      } catch (error) {
        // ignore
      }
    }
  }

  return lifecycle
}
