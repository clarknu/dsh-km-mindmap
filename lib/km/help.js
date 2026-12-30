/*
 * KM mindmap shortcut help panel — authored source, concatenated into
 * lib/client.js by lib/km/build.mjs (single-classic-script constraint: see the
 * header of ./Body.js).
 *
 * WHAT IT IS (design Q-004 interaction-spec.md §2 + §3.2 "帮助")
 * -------------------------------------------------------------
 * The reference product renders its shortcut list from
 * `static/pages/operation.zh-cn.txt` inside the main menu. This plugin has no
 * main menu (the toolbar replaced it in M1c), so the same table is rendered as
 * a small panel toggled by `Ctrl+/` — or by the toolbar's "shortcuts" button,
 * which keeps it reachable without a keyboard.
 *
 * The table lists ONLY keys that actually work in this build:
 *   · the engine's own bindings (vendor shortcut table @78944 plus the module
 *     `*.keydown` handlers) — §2.1–§2.6, and
 *   · the ones the shell provides (./fsm.js `KM_SHELL_KEYMAP` + the engine
 *     `camera`/`move` commands) — §2.6 R28–R30, §2.8 R39/R40/R42, §2.7 R33.
 * As of M2b the ring hotbox (`Space`, §2.7 R32) and the clipboard bridge
 * (`Ctrl+C/X/V`, §8) are live too, so they are listed — a help panel that lists
 * dead keys is worse than a short one, and so is one that hides working keys.
 * Deliberately absent: search/fullscreen/file verbs (§10.1 G7), which the host
 * owns.
 *
 * The panel is NON-MODAL by design ("不阻塞画布"): it is a corner popover, it
 * never takes the keyboard away from the canvas, `Esc` closes it through the
 * FSM escape chain (`./fsm.js` §6.3 priority 4), and it is keyboard reachable
 * (the panel itself is focusable and the close control is a real button).
 */

/** Panel styling: host tokens only, corner popover, never a full-screen sheet. */
var KM_HELP_CSS = [
  '.km-help-panel{position:absolute;z-index:7;right:8px;top:8px;max-width:min(320px,70%);' +
    'max-height:calc(100% - 16px);overflow:auto;box-sizing:border-box;padding:8px 10px;' +
    'font-size:12px;line-height:1.5;font-family:inherit;color:var(--dsw-alias-label-primary);' +
    'background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l1);' +
    'border-radius:6px;' +
    'box-shadow:0 6px 18px color-mix(in srgb, var(--dsw-alias-label-primary) 24%, transparent);' +
    'outline:none;}',
  '.km-help-head{display:flex;align-items:center;gap:8px;margin-bottom:6px;}',
  '.km-help-title{flex:1 1 auto;font-weight:600;}',
  '.km-help-close{font-size:12px;line-height:1.5;font-family:inherit;color:var(--dsw-alias-label-primary);' +
    'background:transparent;border:1px solid var(--dsw-alias-border-l2);border-radius:4px;' +
    'padding:1px 6px;cursor:pointer;}',
  '.km-help-close:hover{' +
    'background:color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent);}',
  '.km-help-body{display:flex;flex-direction:column;gap:6px;}',
  '.km-help-group-label{color:var(--dsw-alias-label-secondary);margin:2px 0;}',
  '.km-help-row{display:flex;align-items:baseline;gap:8px;}',
  '.km-help-chord{flex:0 0 auto;min-width:80px;font:11px/1.5 ui-monospace,monospace;' +
    'color:var(--dsw-alias-label-secondary);}',
  '.km-help-label{flex:1 1 auto;min-width:0;}',
  '.km-help-hint{margin-top:8px;color:var(--dsw-alias-label-secondary);}',
  '.km-help-panel:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
].join('\n')

/**
 * The table, in route-token chords (the same vocabulary as `./fsm.js`) so a test
 * can compare it with `KM_SHELL_KEYMAP` / `KM_ENGINE_KEYMAP` mechanically.
 * `labelKey` values all live in `KM_DICT` (./plugin.js), zh + en.
 */
var KM_HELP_GROUPS = [
  {
    id: 'node',
    labelKey: 'help.group.node',
    rows: [
      { chord: 'Space', labelKey: 'key.hotbox' },
      { chord: 'Enter', labelKey: 'key.insertSibling' },
      { chord: 'Tab', labelKey: 'key.insertChild' },
      { chord: 'Shift+Tab', labelKey: 'key.insertParent' },
      { chord: 'Del', labelKey: 'key.removeNode' },
      { chord: 'Backspace', labelKey: 'key.removeNode' },
      { chord: 'F2', labelKey: 'key.editNode' },
      { chord: 'A-Z', labelKey: 'key.typeToEdit' },
    ],
  },
  {
    id: 'nav',
    labelKey: 'help.group.nav',
    rows: [
      { chord: 'Left', labelKey: 'key.navigate' },
      { chord: 'Ctrl+A', labelKey: 'key.selectAll' },
      { chord: 'Alt+Up', labelKey: 'key.arrangeUp' },
      { chord: 'Alt+Down', labelKey: 'key.arrangeDown' },
      { chord: '/', labelKey: 'key.toggleExpand' },
      { chord: 'Alt+`', labelKey: 'key.expandAll' },
      { chord: 'Alt+1', labelKey: 'key.expandLevel' },
    ],
  },
  {
    id: 'view',
    labelKey: 'help.group.view',
    rows: [
      { chord: 'Ctrl+Left', labelKey: 'key.panView' },
      { chord: 'Ctrl+Right', labelKey: 'key.panView' },
      { chord: 'Ctrl+Up', labelKey: 'key.panView' },
      { chord: 'Ctrl+Down', labelKey: 'key.panView' },
      { chord: 'Ctrl+Enter', labelKey: 'key.centerRoot' },
      { chord: 'DblClick', labelKey: 'key.centerRootDouble' },
      { chord: 'Alt+Drag', labelKey: 'key.handPan' },
      { chord: 'Wheel', labelKey: 'key.wheelPan' },
      { chord: 'Ctrl+=', labelKey: 'key.zoomIn' },
      { chord: 'Ctrl+-', labelKey: 'key.zoomOut' },
    ],
  },
  {
    id: 'format',
    labelKey: 'help.group.format',
    rows: [
      { chord: 'Ctrl+B', labelKey: 'key.bold' },
      { chord: 'Ctrl+I', labelKey: 'key.italic' },
    ],
  },
  {
    id: 'edit',
    labelKey: 'help.group.edit',
    rows: [
      { chord: 'Escape', labelKey: 'key.cancelEdit' },
      { chord: 'Shift+Enter', labelKey: 'key.softNewline' },
    ],
  },
  {
    id: 'file',
    labelKey: 'help.group.file',
    rows: [
      { chord: 'Ctrl+C', labelKey: 'key.copy' },
      { chord: 'Ctrl+X', labelKey: 'key.cut' },
      { chord: 'Ctrl+V', labelKey: 'key.paste' },
      { chord: 'Ctrl+Z', labelKey: 'key.undo' },
      { chord: 'Ctrl+Y', labelKey: 'key.redo' },
      { chord: 'Ctrl+Shift+Z', labelKey: 'key.redo' },
      { chord: 'Ctrl+S', labelKey: 'key.save' },
      // M4 §5: the document-level transfer keys (the Alt+O alias is documented
      // in NOTES-M4 and is deliberately not a second row: one action, one line).
      { chord: 'Ctrl+Shift+S', labelKey: 'key.exportKm' },
      { chord: 'Ctrl+O', labelKey: 'key.importKm' },
    ],
  },
  {
    id: 'help',
    labelKey: 'help.group.help',
    rows: [
      { chord: 'Ctrl+/', labelKey: 'key.shortcuts' },
    ],
  },
]

/** Chord tokens → what a person reads on screen (never a locale string). */
var KM_HELP_CHORD_DISPLAY = {
  Del: 'Delete',
  Left: '\u2190 / \u2192 / \u2191 / \u2193',
  'Ctrl+Left': 'Ctrl+\u2190',
  'Ctrl+Right': 'Ctrl+\u2192',
  'Ctrl+Up': 'Ctrl+\u2191',
  'Ctrl+Down': 'Ctrl+\u2193',
  'Alt+Up': 'Alt+ \u2191',
  'Alt+Down': 'Alt+ \u2193',
  'Alt+`': 'Alt+`',
  'Alt+Drag': 'Alt + drag / right-drag',
  DblClick: 'Dbl-click',
  Wheel: 'Wheel',
  'A-Z': 'A\u2013Z',
}

/**
 * One chord as it is shown in the panel.
 * @param {string} chord - route token chord (`Ctrl+Left`, `Enter`, …).
 * @returns {string} display text; empty when the row is a continuation row.
 */
function kmHelpChordLabel(chord) {
  if (typeof chord !== 'string') return ''
  if (Object.prototype.hasOwnProperty.call(KM_HELP_CHORD_DISPLAY, chord)) return KM_HELP_CHORD_DISPLAY[chord]
  return chord
}

/**
 * Flatten the table for assertions and for the component.
 * @returns {{group:string, groupKey:string, chord:string, chordLabel:string,
 *   labelKey:string}[]}
 */
function kmHelpRows() {
  var rows = []
  for (var g = 0; g < KM_HELP_GROUPS.length; g += 1) {
    var group = KM_HELP_GROUPS[g]
    for (var r = 0; r < group.rows.length; r += 1) {
      var row = group.rows[r]
      rows.push({
        group: group.id,
        groupKey: group.labelKey,
        chord: row.chord,
        chordLabel: kmHelpChordLabel(row.chord),
        labelKey: row.labelKey,
      })
    }
  }
  return rows
}

/**
 * Build the panel component.
 * @param {object} React
 * @param {object} dictionary - `KM_DICT` (`{zh, en}`) from ./plugin.js.
 * @returns {Function} component taking `{t, onClose}`.
 */
function createKmHelpPanel(React, dictionary) {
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

  function KmHelpPanel(props) {
    var tr = function (key) { return textOf(props.t, key) }
    var panelRef = React.useRef(null)

    // Keyboard reachability: the panel takes focus when it opens (and the close
    // control inside is a real button), but it never traps focus — Tab leaves.
    React.useEffect(function () {
      var panel = panelRef.current
      if (panel && typeof panel.focus === 'function') {
        try {
          panel.focus({ preventScroll: true })
        } catch (error) {
          // a host that refuses focus leaves the panel readable
        }
      }
    }, [])

    var blocks = []
    for (var g = 0; g < KM_HELP_GROUPS.length; g += 1) {
      var group = KM_HELP_GROUPS[g]
      var rows = []
      for (var r = 0; r < group.rows.length; r += 1) {
        var row = group.rows[r]
        var label = kmHelpChordLabel(row.chord)
        rows.push(h('div', { key: group.id + ':' + row.chord + ':' + r, className: 'km-help-row' },
          h('span', { className: 'km-help-chord' }, label),
          h('span', { className: 'km-help-label' }, tr(row.labelKey))))
      }
      blocks.push(h('div', { key: group.id, className: 'km-help-group', role: 'group', 'aria-label': tr(group.labelKey) },
        h('div', { className: 'km-help-group-label' }, tr(group.labelKey)),
        rows))
    }

    return h('div', {
      className: 'km-help-panel',
      'data-km-help': 'panel',
      role: 'dialog',
      // Non-modal on purpose: the canvas keeps working behind the panel.
      'aria-modal': 'false',
      'aria-label': tr('help.title'),
      tabIndex: -1,
      ref: panelRef,
      // The panel lives outside the canvas host, so the FSM's key router never
      // sees its keys: Esc has to be handled here (§6.3 priority 4).
      onKeyDown: function (event) {
        if (!event) return
        if (event.key === 'Escape' || event.keyCode === 27) {
          event.preventDefault()
          event.stopPropagation()
          if (typeof props.onClose === 'function') props.onClose()
        }
      },
    },
    h('div', { className: 'km-help-head' },
      h('span', { className: 'km-help-title' }, tr('help.title')),
      h('button', {
        type: 'button',
        className: 'km-help-close',
        'data-km-help': 'close',
        title: tr('help.close'),
        'aria-label': tr('help.close'),
        onClick: function () {
          if (typeof props.onClose === 'function') props.onClose()
        },
      }, tr('help.close'))),
    h('div', { className: 'km-help-body' }, blocks),
    h('div', { className: 'km-help-hint' }, tr('help.hint')))
  }

  return KmHelpPanel
}
