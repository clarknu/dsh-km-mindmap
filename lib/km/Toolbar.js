/*
 * KM mindmap toolbar — authored source, concatenated into lib/client.js by
 * lib/km/build.mjs (see the header of ./Body.js for why the bundle is a single
 * classic script).
 *
 * STRUCTURE (M5a, from .pipeline/design/Q-004/chrome-inventory.md §1 / §A.0)
 * ---------------------------------------------------------------------------
 *   div[data-km-mindmap=toolbar]
 *     div.km-top-tab        (32px)  ─ tab strip + the always-on actions
 *       button.km-tab ×3    (思路 / 外观 / 视图, DOM order = the site's)
 *       div.km-top-tab-actions     ─ save, shortcuts (host semantics)
 *     div.km-tab-content    (60px)  ─ the active pane
 *       div.km-tab-pane
 *         div.km-toolbar-group …    ─ dashed separators, one per site directive
 *     div.km-toolbar-panel          ─ the inline text/note/link/image editor
 *
 * Clicking the ALREADY ACTIVE tab collapses the content pane (site behaviour
 * `toggleTopTab`: 92px ↔ 32px); clicking any tab while collapsed expands again.
 * The pane is the only thing that disappears: the canvas lives in ./Body.js as
 * a SIBLING of this component, so folding the pane never re-creates the Minder
 * instance or the undo stack.
 *
 * WHERE THE BUTTONS COME FROM
 * ---------------------------
 * Every command name below was read out of the shipped engine's command
 * registry and is listed in NOTES-M1c.md §1; the site's grouping, order and
 * wording come from chrome-inventory.md §A.1–§A.3. A control that has NO
 * verified engine command is rendered as a greyed placeholder whose title says
 * why (never a silent no-op, never a fabricated capability).
 *
 * Copy: every visible string comes from `KM_DICT` in ./plugin.js (one source
 * for zh+en). This component contains no Chinese literal.
 *
 * Styling: host theme tokens only (`--dsw-alias-*`), no hard-coded colours, and
 * no second design language. Icons come from ./icons.js (`currentColor`, so the
 * theme drives them).
 */

/**
 * Extra CSS for the toolbar, appended to the engine stylesheet by ./Body.js.
 * Hover/focus cannot be expressed as inline styles, so they live here.
 * All colour values are host tokens verified to exist in the installed DSH
 * client theme (see NOTES-M1c.md §3).
 *
 * Sizes: the tab strip is exactly 32px (site: 32px). The content pane is
 * `min-height:60px` rather than the site's fixed `height:60px`, because this
 * toolbar lives in a sidebar 300–420px wide and the site never wraps its 48
 * controls (it lets them overflow a full-width window). A fixed 60px box would
 * clip most of them here; the inventory itself flags "we wrap, the site does
 * not" as a deliberate, recorded deviation (§D.1 #5).
 */
/**
 * The narrow-sidebar rules, written ONCE and emitted twice (M8): once as a
 * container query, once as the media query it replaces when container queries
 * are unavailable. Two literal copies would be two places to drift apart.
 */
var KM_TOOLBAR_NARROW_RULES =
  '.km-toolbar{padding:0;}' +
  '.km-tab-content{padding:3px 4px;gap:3px;}.km-toolbar-group{gap:3px;}' +
  '.km-toolbar-label{display:none;}' +
  '.km-toolbar button{padding:2px 5px;gap:0;}' +
  '.km-toolbar button.km-toolbar-value{min-width:16px;padding:1px 3px;}'

var KM_TOOLBAR_CSS = [
  '.km-toolbar{display:flex;flex-direction:column;flex:0 0 auto;min-width:0;' +
    'font-size:12px;line-height:1.6;font-family:inherit;}',
  // ---- tab strip (32px) ----
  '.km-top-tab{display:flex;align-items:center;gap:2px;flex:0 0 auto;height:32px;padding:0 4px;' +
    'background:var(--dsw-alias-bg-layer-2);border-bottom:1px solid var(--dsw-alias-border-l1);' +
    'overflow-x:auto;overflow-y:hidden;}',
  '.km-tab{display:inline-flex;align-items:center;gap:3px;flex:0 0 auto;height:26px;padding:0 9px;' +
    'font-size:12px;font-family:inherit;line-height:1;color:var(--dsw-alias-label-secondary);' +
    'background:transparent;border:0;border-radius:4px 4px 0 0;cursor:pointer;white-space:nowrap;}',
  '.km-tab:hover{background:color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent);}',
  '.km-tab[aria-selected="true"]{color:var(--dsw-alias-label-primary);font-weight:600;' +
    'background:var(--dsw-alias-bg-overlay);}',
  '.km-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px;}',
  '.km-tab-caret{display:inline-block;width:0;height:0;border-left:3px solid transparent;' +
    'border-right:3px solid transparent;border-top:4px solid currentColor;opacity:.7;}',
  '.km-tab-caret.is-collapsed{transform:rotate(-90deg);}',
  '.km-top-tab-actions{display:flex;align-items:center;gap:3px;margin-left:auto;flex:0 0 auto;}',
  // ---- content pane (60px) ----
  '.km-tab-content{display:flex;flex-wrap:wrap;align-items:flex-start;gap:4px;flex:0 0 auto;' +
    'min-height:60px;max-height:220px;overflow:auto;padding:4px 6px;' +
    'border-bottom:1px solid var(--dsw-alias-border-l1);}',
  '.km-tab-content[data-km-collapsed="true"]{display:none;}',
  '.km-tab-pane{display:flex;flex-wrap:wrap;align-items:center;gap:4px;width:100%;min-width:0;}',
  '.km-toolbar-group{display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;' +
    'padding-right:6px;border-right:1px dashed var(--dsw-alias-border-l1);}',
  '.km-toolbar-group:last-child{border-right:0;padding-right:0;}',
  /*
   * M6: the icon's box is also stated in CSS, not only in the SVG's `width`/
   * `height` attributes. A host rule such as `svg{width:100%}` or a flex parent
   * with `min-width:0` can win over the attributes; it cannot win over an
   * explicit width+height+flex-basis plus the inline style kmIconNode sets.
   * `overflow:visible` keeps a 1.4-unit stroke that reaches the viewport edge
   * from being clipped (root SVG default is `hidden`).
   */
  '.km-icon{display:block;flex:0 0 auto;overflow:visible;color:inherit;}',
  '.km-toolbar-label{color:var(--dsw-alias-label-secondary);white-space:nowrap;}',
  '.km-toolbar button{display:inline-flex;align-items:center;gap:4px;font-size:12px;line-height:1.6;' +
    'font-family:inherit;color:var(--dsw-alias-label-primary);' +
    'background:transparent;border:1px solid var(--dsw-alias-border-l2);border-radius:4px;' +
    'padding:2px 7px;cursor:pointer;white-space:nowrap;}',
  '.km-toolbar button:hover:not(:disabled){' +
    'background:color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent);}',
  '.km-toolbar button:active:not(:disabled){' +
    'background:color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent);}',
  '.km-toolbar button:disabled{color:var(--dsw-alias-state-idle-primary);' +
    'border-color:var(--dsw-alias-border-l1);cursor:default;}',
  '.km-toolbar button:focus-visible,.km-toolbar select:focus-visible,.km-toolbar input:focus-visible,' +
    '.km-toolbar textarea:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
  '.km-toolbar select,.km-toolbar input,.km-toolbar textarea{font-size:12px;line-height:1.6;font-family:inherit;' +
    'color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-overlay);' +
    'border:1px solid var(--dsw-alias-border-l2);border-radius:4px;padding:1px 4px;min-width:0;}',
  /*
   * `max-height` + scroll: the skin picker lists 20 capsules, and a panel that
   * grew to 300px would shove the canvas off the bottom of the sidebar. The
   * panel lives OUTSIDE the 220px-capped content box, so it needs its own cap.
   */
  '.km-toolbar-panel{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px;' +
    'max-height:184px;overflow:auto;' +
    'background:var(--dsw-alias-bg-layer-1);border-bottom:1px solid var(--dsw-alias-border-l1);}',
  '.km-toolbar-panel input{flex:1 1 120px;}',
  '.km-toolbar-panel textarea{flex:1 1 160px;min-height:44px;resize:vertical;}',
  '.km-toolbar-hint{color:var(--dsw-alias-state-error-primary);}',
  // M4: the attribute rows. `1…9` + `0` are one-click value buttons (the old
  // two-stage `<select>` is gone); the current value is the only highlighted
  // one, so "which priority is this topic" is answered without opening anything.
  '.km-toolbar-values{display:inline-flex;flex-wrap:wrap;align-items:center;gap:2px;min-width:0;}',
  /*
   * M6: the illustrated pickers. The site draws its skin list as 70×30 colour
   * capsules and its template list as 50×40 line drawings; both are rendered
   * here (inline, no image files) inside the ordinary panel row, because the
   * content box is `overflow:auto` and an absolutely-positioned overlay would be
   * clipped by it at 300–420px of sidebar width.
   */
  '.km-toolbar-picker{max-height:none;}',
  '.km-toolbar-picker .km-toolbar-picker-title{color:var(--dsw-alias-label-secondary);' +
    'white-space:nowrap;flex:0 0 auto;}',
  '.km-swatch{display:inline-block;flex:0 0 auto;width:26px;height:12px;border-radius:6px;' +
    'border:1px solid var(--dsw-alias-border-l2);}',
  '.km-toolbar-thumb{display:block;flex:0 0 auto;width:33px;height:26px;overflow:visible;color:inherit;}',
  '.km-toolbar button.km-toolbar-option{padding:2px 6px;gap:5px;}',
  '.km-toolbar button.km-toolbar-option.is-active{border-color:var(--dsw-alias-brand-primary);' +
    'background:color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);}',
  '.km-toolbar button.km-toolbar-value{min-width:19px;padding:1px 5px;text-align:center;' +
    'justify-content:center;font-variant-numeric:tabular-nums;}',
  '.km-toolbar button.is-active{color:var(--dsw-alias-label-primary);' +
    'border-color:var(--dsw-alias-brand-primary);' +
    'background:color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent);' +
    'font-weight:600;}',
  '.km-toolbar button.is-active:hover:not(:disabled){' +
    'background:color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent);}',
  /*
   * Narrow sidebars: keep the icon, drop the word, keep the title/aria-label.
   *
   * M8: the trigger is the SIDEBAR's width (`@container`), not the window's
   * (`@media`). The difference is the normal DSH layout — a 1200px window with a
   * 360px sidebar — where the old rule never fired and the pane kept its words
   * and overflowed. `container-type: inline-size` lives on the plugin root
   * (./Body.js), the nearest common ancestor of the strip and the canvas; the
   * `@media` copy is kept inside `@supports not` as the fallback for an engine
   * without container queries.
   */
  '@container (max-width:420px){' + KM_TOOLBAR_NARROW_RULES + '}',
  '@supports not (container-type: inline-size){@media (max-width:420px){' +
    KM_TOOLBAR_NARROW_RULES + '}}',
].join('\n')

/**
 * The three panes, in the site's DOM order (chrome-inventory.md §A.0).
 * `id` is the site's internal tab id — including its own misspelling of
 * `appearence`, kept verbatim so a later diff against the site lines up.
 * The visible names come from `tab.*` dictionary keys, never from here.
 */
var KM_TABS = ['idea', 'appearence', 'view']

/**
 * M6 — one icon per tab. The site's `<tabset>` is text-only (chrome-inventory
 * §A.0), which is exactly why the tabs read as "全都是文字" next to the icon-rich
 * panes below them. Adding the glyph here is a recorded deviation from the site
 * in favour of recognisability (NOTES-M6.md §1).
 */
var KM_TAB_ICONS = {
  idea: 'tab-idea',
  appearence: 'tab-appearance',
  view: 'tab-view',
}

/**
 * Icon edge length in the toolbar. 16 is deliberate: the art is drawn on a
 * 16-unit viewBox, so a 16px box renders every coordinate at 1:1 and the
 * 1.4-unit stroke survives as 1.4 CSS px. At 14px the same stroke lands on
 * 1.225px and antialiasing eats roughly a third of its contrast — the M6
 * "icons are hard to see" report.
 */
var KM_ICON_PX = 16

/**
 * Skin key → capsule tint. The engine registers 20 themes (km-port-notes §4.9)
 * but only publishes paint strings, not swatch colours, so the six fresh hues
 * named by the inventory (red/soil/green/blue/purple/pink, §A.2) are mapped to
 * the nearest CSS colour NAME. A name — not a hex/rgb/hsl literal — because the
 * build's style gate forbids literal colour syntax in our sources and because
 * these tints describe the DOCUMENT's skin (data), not host chrome.
 * Unknown keys fall back to the neutral label colour, never to a fake hue.
 */
var KM_SKIN_TINTS = [
  ['red', 'indianred'],
  ['soil', 'peru'],
  ['green', 'mediumseagreen'],
  ['blue', 'steelblue'],
  ['purple', 'mediumpurple'],
  ['pink', 'hotpink'],
  ['snow', 'gainsboro'],
  ['wire', 'silver'],
  ['tianpan', 'plum'],
  ['fish', 'tan'],
  ['classic', 'slategray'],
]

/**
 * Template line drawings (the site ships six 50×40 PNG cells, §A.2): drawn here
 * as inline SVG on a 50×40 viewBox — same six structures, our own geometry.
 */
var KM_TEMPLATE_THUMBS = {
  default: [
    ['path', { d: 'M11 20H23M23 8v24M23 8h12M23 20h12M23 32h12' }],
    ['rect', { x: 3, y: 16, width: 8, height: 8, rx: 1.5 }],
    ['rect', { x: 35, y: 4.5, width: 9, height: 7, rx: 1.5 }],
    ['rect', { x: 35, y: 16.5, width: 9, height: 7, rx: 1.5 }],
    ['rect', { x: 35, y: 28.5, width: 9, height: 7, rx: 1.5 }],
  ],
  right: [
    ['path', { d: 'M9 20h8M17 8v24M17 8h14M17 20h14M17 32h14' }],
    ['rect', { x: 3, y: 16, width: 6, height: 8, rx: 1.2 }],
    ['rect', { x: 31, y: 4.5, width: 12, height: 7, rx: 1.5 }],
    ['rect', { x: 31, y: 16.5, width: 12, height: 7, rx: 1.5 }],
    ['rect', { x: 31, y: 28.5, width: 12, height: 7, rx: 1.5 }],
  ],
  structure: [
    ['path', { d: 'M25 9v6M11 21h28M11 15v6M25 15v6M39 15v6M11 21v4M25 21v4M39 21v4' }],
    ['rect', { x: 20, y: 2, width: 10, height: 7, rx: 1.5 }],
    ['rect', { x: 4, y: 25, width: 14, height: 7, rx: 1.5 }],
    ['rect', { x: 18, y: 25, width: 14, height: 7, rx: 1.5 }],
    ['rect', { x: 32, y: 25, width: 14, height: 7, rx: 1.5 }],
  ],
  filetree: [
    ['path', { d: 'M3 6h10M3 14h16M3 22h10M3 30h16' }],
    ['path', { d: 'M17 9v13M13 18h4' }],
    ['circle', { cx: 1.6, cy: 6, r: 0.9, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 1.6, cy: 14, r: 0.9, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 1.6, cy: 22, r: 0.9, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 1.6, cy: 30, r: 0.9, fill: 'currentColor', stroke: 'none' }],
  ],
  'fish-bone': [
    ['path', { d: 'M8 20h34M8 20l-4-5v10z' }],
    ['path', { d: 'M16 20 24 8M16 20l8 12M26 20l8-12M26 20l8 12M36 20l6-6M36 20l6 6' }],
  ],
  tianpan: [
    ['circle', { cx: 25, cy: 20, r: 6 }],
    ['circle', { cx: 25, cy: 20, r: 14, strokeDasharray: '2 2.5' }],
    ['circle', { cx: 25, cy: 6, r: 3 }],
    ['circle', { cx: 38, cy: 27, r: 3 }],
    ['circle', { cx: 12, cy: 27, r: 3 }],
    ['path', { d: 'M25 12v2M31 24l1.8 1M19 24l-1.8 1' }],
  ],
}

/** Swatch colour for one theme key; unknown keys get the neutral label colour. */
function kmSkinTint(themeName) {
  var key = typeof themeName === 'string' ? themeName.toLowerCase() : ''
  for (var i = 0; i < KM_SKIN_TINTS.length; i += 1) {
    if (key.indexOf(KM_SKIN_TINTS[i][0]) !== -1) return KM_SKIN_TINTS[i][1]
  }
  return 'var(--dsw-alias-label-secondary)'
}

/** Render one template thumbnail; unknown names fall back to the default tree. */
function kmTemplateThumb(h, templateName) {
  var key = typeof templateName === 'string' && Object.prototype.hasOwnProperty.call(KM_TEMPLATE_THUMBS, templateName)
    ? templateName
    : 'default'
  var spec = KM_TEMPLATE_THUMBS[key]
  var children = []
  for (var i = 0; i < spec.length; i += 1) {
    var cell = spec[i]
    var props = {
      key: 'c' + i,
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.4,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }
    var attrs = cell[1] || {}
    for (var name in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, name)) props[name] = attrs[name]
    }
    children.push(h(cell[0], props))
  }
  return h('svg', {
    className: 'km-toolbar-thumb',
    viewBox: '0 0 50 40',
    width: 33,
    height: 26,
    focusable: 'false',
    'aria-hidden': 'true',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.4,
    overflow: 'visible',
    style: { width: '33px', height: '26px', flex: '0 0 33px' },
    'data-km-thumb': key,
  }, children)
}

/**
 * Build the toolbar component.
 * @param {object} React - the shared React instance from the browser module table.
 * @param {object} dictionary - `KM_DICT` (`{zh, en}`) from ./plugin.js.
 * @returns {Function} the toolbar component.
 */
function createKmToolbar(React, dictionary) {
  var h = React.createElement
  var FALLBACK = dictionary && dictionary.zh ? dictionary : { zh: {}, en: {} }

  /** A group is a dashed-bordered cluster; the border is in KM_TOOLBAR_CSS. */
  var GROUP_STYLE = {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '4px',
    minWidth: '0',
  }

  var LABEL_STYLE = { color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap' }

  /** Resolve one copy line; the `t` seat wins when it is present. */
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

  /** Priority/progress values travel as numbers; `null` means "not set". */
  function numberValue(value) {
    var number = typeof value === 'number' ? value : parseInt(value, 10)
    if (!isFinite(number) || number < 0 || number > 9) return 0
    return number
  }

  /**
   * The toolbar.
   * @param {object} props - `{t, ui, lists, history, saving, dirty, onSave,
   *   onReload, onCommand, onUndo, onRedo, onHelp}`; `onReload` is null when the
   *   document content has no reload entry point.
   */
  function KmToolbar(props) {
    var tr = function (key) { return textOf(props.t, key) }
    var ui = props.ui || {}
    var lists = props.lists || {}
    var history = props.history || {}
    var themes = Array.isArray(lists.themes) ? lists.themes : []
    var templates = Array.isArray(lists.templates) ? lists.templates : []

    var panelState = React.useState(null)
    var panel = panelState[0]
    var setPanel = panelState[1]
    var draftState = React.useState({ text: '', url: '', title: '' })
    var draft = draftState[0]
    var setDraft = draftState[1]
    var hintState = React.useState('')
    var hint = hintState[0]
    var setHint = hintState[1]
    /*
     * M10: the 资源 panel's input. Separate from `draft` (text/note/url) on
     * purpose — adding one resource must not disturb a half-typed note, and the
     * panel stays open across adds so several can be entered in a row.
     */
    var resState = React.useState('')
    var resDraft = resState[0]
    var setResDraft = resState[1]
    /*
     * M5a: the two pieces of skeleton state. They are LOCAL to this component
     * and never travel to ./Body.js, so folding or switching a pane cannot
     * remount the canvas, the Minder instance or its history.
     */
    var tabState = React.useState(KM_TABS[0])
    var activeTab = tabState[0]
    var setActiveTab = tabState[1]
    var foldState = React.useState(false)
    var collapsed = foldState[0]
    var setCollapsed = foldState[1]
    /** M6: the node the icon self-check measures (see the effect before `return`). */
    var rootRef = React.useRef(null)

    var ready = ui.ready === true
    var hasSelection = ui.hasSelection === true
    var isRoot = ui.isRoot === true

    function command(name) {
      var args = Array.prototype.slice.call(arguments, 1)
      if (typeof props.onCommand === 'function') props.onCommand(name, args)
    }

    /**
     * Click on a tab: a different tab switches, the ACTIVE tab folds/unfolds
     * the content pane (site `toggleTopTab`; the guard in the directive is what
     * makes switching not collapse — see chrome-inventory.md §1).
     */
    function chooseTab(id) {
      if (id === activeTab) {
        setCollapsed(!collapsed)
        return
      }
      setActiveTab(id)
      setCollapsed(false)
    }

    function openPanel(next) {
      if (panel === next) {
        setPanel(null)
        return
      }
      setHint('')
      if (next === 'resource') setResDraft('')
      setDraft({
        text: next === 'text'
          ? (typeof ui.nodeText === 'string' ? ui.nodeText : '')
          : (typeof ui.note === 'string' ? ui.note : ''),
        url: next === 'image'
          ? (typeof ui.image === 'string' ? ui.image : '')
          : (typeof ui.link === 'string' ? ui.link : ''),
        title: next === 'image'
          ? (typeof ui.imageTitle === 'string' ? ui.imageTitle : '')
          : (typeof ui.linkTitle === 'string' ? ui.linkTitle : ''),
      })
      setPanel(next)
    }

    function submitPanel() {
      if (panel === 'text') {
        // kityminder-core has NO inline editor (`textedit` status is never set),
        // so node text is set through the documented `text` command.
        command('text', String(draft.text === undefined ? '' : draft.text))
        setPanel(null)
        return
      }
      if (panel === 'note') {
        command('note', draft.text === '' ? null : draft.text)
        setPanel(null)
        return
      }
      var url = String(draft.url || '').trim()
      if (url === '') {
        // Removing without a URL is the documented "unset" form of both commands.
        setHint(tr('toolbar.panelRequired'))
        return
      }
      var title = String(draft.title || '').trim()
      command(panel === 'image' ? 'image' : 'hyperlink', url, title === '' ? null : title)
      setPanel(null)
    }

    function removeValue() {
      if (panel === 'text') command('text', '')
      else if (panel === 'note') command('note', null)
      else if (panel === 'image') command('image', null, null)
      else command('hyperlink', null, null)
      setPanel(null)
    }

    /**
     * One button: icon + word. `title` and `aria-label` always carry the same
     * dictionary line, which is also what the narrow layout (<420px) relies on
     * once the word is hidden.
     *
     * @param {string} id - `data-km-action`.
     * @param {string} labelKey - the dictionary key for the word/title.
     * @param {string} iconName - a ./icons.js key ('' for a digit-only button).
     * @param {Function} onClick
     * @param {boolean} disabled
     * @param {object} [extra] - overrides merged last (title, className, text…).
     */
    function button(id, labelKey, iconName, onClick, disabled, extra) {
      var title = tr(labelKey)
      /*
       * `extra.text` is the VISIBLE word, not an attribute: the level buttons
       * ("展开到三级节点" as a title) must print just `3` to stay one line in a
       * 60px strip. Everything else in `extra` overrides a DOM prop.
       */
      var word = extra && typeof extra.text === 'string' ? extra.text : title
      var base = {
        type: 'button',
        key: id,
        'data-km-action': id,
        className: 'km-toolbar-button',
        title: title,
        'aria-label': title,
        disabled: !!disabled,
        onClick: disabled ? undefined : onClick,
      }
      if (iconName) base['data-km-icon'] = iconName
      if (extra) {
        for (var key in extra) {
          if (Object.prototype.hasOwnProperty.call(extra, key)) base[key] = extra[key]
        }
        // …but never as a literal `text` attribute on the <button>.
        delete base.text
      }
      var kids = []
      if (iconName) kids.push(kmIconNode(h, iconName, KM_ICON_PX))
      kids.push(h('span', { key: 'word', className: 'km-toolbar-label', style: LABEL_STYLE }, word))
      return h('button', base, kids)
    }

    /*
     * M10 — the placeholder helper is GONE, together with its last five users
     * (资源 / 字体族 / 字号 / 字色 / 背景色). All five turned out to be engine
     * commands writing one node `data` key each (vendor @68149 fontmodule,
     * @90124 ResourceCommand — see ./style.js), so there is nothing left to
     * grey out. A control that the engine cannot back must not be drawn at all;
     * the reason belongs in docs/DETAIL*.md, not in a button that does nothing.
     */

    /**
     * A picker trigger for a VALUE LIST (M10): 字号 / 字体族 / 字色 / 背景色 / 资源.
     *
     * WHY A TRIGGER + PANEL, and not a row of buttons in the strip: the 外观
     * pane must keep the site's twelve slots (M5a P2.1), and a seven-step 字号
     * ladder printed inline would push a 300–420px pane from two rows to four.
     * One trigger per property keeps the pane's shape and puts the ladder where
     * there is room for it. The CURRENT value still shows on the trigger
     * (number / family name / colour capsule / resource count), so "what is set
     * now" is answerable without opening anything — same contract as the M6
     * skin/template pickers.
     *
     * Positional shape is deliberately the same as `button(...)`, because
     * lib/km/build.mjs reads id/copy-key/icon from these very call sites (the
     * icon gate: a control with no picture is a build failure).
     *
     * @param {string} id - `data-km-action` of the trigger AND the panel id.
     * @param {string} labelKey - copy key for the control's name (title).
     * @param {string} iconName - a ./icons.js key.
     * @param {string} current - the closed-state value label (already copy).
     * @param {Function} decorate - `(h, current) => node|null` value preview.
     * @param {boolean} disabled
     * @param {string} disabledKey - the copy key that says WHY it is disabled.
     */
    function optionPicker(id, labelKey, iconName, current, decorate, disabled, disabledKey) {
      var open = panel === id
      var title = disabled === true && disabledKey
        ? tr(labelKey) + ' \u2014 ' + tr(disabledKey)
        : tr(labelKey)
      var kids = []
      if (iconName) kids.push(kmIconNode(h, iconName, KM_ICON_PX))
      var preview = typeof decorate === 'function' ? decorate(h, current) : null
      if (preview) kids.push(preview)
      kids.push(h('span', { key: 'value', className: 'km-toolbar-label', style: LABEL_STYLE }, current))
      kids.push(h('span', { key: 'caret', className: 'km-tab-caret' }))
      return h('button', {
        key: id,
        type: 'button',
        'data-km-action': id,
        'data-km-control': id,
        'data-km-icon': iconName || undefined,
        'data-km-picker': id,
        className: 'km-toolbar-button' + (open ? ' is-active' : ''),
        title: title,
        'aria-label': title,
        'aria-haspopup': 'listbox',
        'aria-expanded': open ? 'true' : 'false',
        disabled: disabled === true,
        onClick: disabled === true ? undefined : function () { openPanel(id) },
      }, kids)
    }

    /*
     * The closed-state labels. Every one of them answers "what is set now?" in
     * a bounded width: a number, a family name, a colour NAME (the capsule next
     * to it carries the colour itself), or a count. An unknown value from a
     * hand-written `.km` is never relabelled — it is shown as 自定义 and the
     * exact string travels in the title.
     */
    function fontSizeValue() {
      var size = typeof ui.fontSize === 'number' ? ui.fontSize : parseInt(ui.fontSize, 10)
      return isFinite(size) && size > 0 ? size : 0
    }

    function fontFamilyValue() {
      return typeof ui.fontFamily === 'string' ? ui.fontFamily : ''
    }

    /** The family's own name in the user's language; unknown ids verbatim. */
    function fontFamilyLabel() {
      var value = fontFamilyValue()
      if (value === '') return tr('style.default')
      var families = kmFontFamilyOptions()
      for (var i = 0; i < families.length; i += 1) {
        if (families[i].value === value) return tr(families[i].labelKey)
      }
      return value
    }

    /** 资源: "3 个" — the names themselves live in the panel and the pills. */
    function resourceLabel() {
      var count = kmResourceList(ui.resource).length
      if (count === 0) return tr('toolbar.valueNone')
      return tr('resource.count').replace(/\{n\}/g, String(count))
    }

    /** The palette of one kind, from `ui.swatches` (./Body.js computes it). */
    function swatchesOf(id) {
      var table = ui.swatches
      var kind = id === 'fore-color' ? 'forecolor' : 'background'
      if (!table || typeof table !== 'object') return []
      var list = table[kind]
      return Array.isArray(list) ? list : []
    }

    function colorValue(id) {
      return id === 'fore-color'
        ? (typeof ui.color === 'string' ? ui.color : '')
        : (typeof ui.background === 'string' ? ui.background : '')
    }

    function colorLabelOf(id, value) {
      if (typeof value !== 'string' || value === '') return tr('style.default')
      if (value === 'mixed') return tr('style.mixed')
      var list = swatchesOf(id)
      for (var i = 0; i < list.length; i += 1) {
        if (list[i] && list[i].value === value) return tr(list[i].labelKey)
      }
      return tr('style.custom')
    }

    /*
     * Why a colour trigger is disabled. Three different reasons, three different
     * titles — "why can I not press this" must never be one generic word.
     */
    function colorBlocked(id) {
      return !hasSelection || ui.readonly === true || swatchesOf(id).length === 0
    }

    function colorDisabledKey(id) {
      if (!hasSelection) return 'toolbar.needSelection'
      if (ui.readonly === true) return 'toolbar.readonly'
      if (swatchesOf(id).length === 0) return 'style.paletteEmpty'
      return ''
    }

    /**
     * A colour capsule for the closed state, or null when there is nothing to
     * show.
     *
     * NOTE the argument: the VALUE (`ui.color`), not the label `optionPicker`
     * will be given. The colour label is the theme role's NAME ("提示色"), and
     * painting a capsule with a sentence instead of a colour is exactly the bug
     * the stub suite found (W3.29 — `background: '提示色'`, an invalid colour a
     * browser silently drops, so the capsule rendered empty).
     */
    function colorChip(value) {
      var current = typeof value === 'string' ? value : ''
      return function () {
        if (current === '' || current === 'mixed') return null
        return h('span', { key: 'chip', className: 'km-swatch', style: { background: current } })
      }
    }

    /** "Aa" drawn in the current family — the same proof the option rows give. */
    function familyChip(value) {
      var current = typeof value === 'string' ? value : ''
      return function () {
        if (current === '') return null
        return h('span', { key: 'preview', 'data-km-preview': 'family', style: { fontFamily: current, opacity: '0.72' } }, 'Aa')
      }
    }

    /**
     * A picker trigger: icon + (swatch | nothing) + current value + caret.
     *
     * WHY NOT A `<select>` (M6): a native select can list names but cannot show
     * what the site shows — a colour capsule per skin, a line drawing per
     * template. The trigger stays ONE control (one `data-km-action`, one icon),
     * and the choices open in the ordinary panel row below, because the content
     * box is `overflow:auto` and an overlay would be clipped inside a 300–420px
     * sidebar (recorded deviation, NOTES-M6.md §1).
     *
     * @param {string} id - `data-km-action` of the trigger AND the engine command.
     * @param {string} labelKey - dictionary key for the group label/title.
     * @param {string} iconName - a ./icons.js key.
     * @param {string} current - the current value (may be '').
     * @param {Array} names - every value the engine reports.
     * @param {Function} decorate - `(h, value) => node` preview for one value.
     */
    function picker(id, labelKey, iconName, current, names, decorate) {
      var hasValue = typeof current === 'string' && current !== ''
      var open = panel === id
      var unavailable = names.length === 0 || !ready
      var kids = []
      if (iconName) kids.push(kmIconNode(h, iconName, KM_ICON_PX))
      if (hasValue && typeof decorate === 'function') kids.push(decorate(h, current))
      kids.push(h('span', { key: 'value', className: 'km-toolbar-label', style: LABEL_STYLE },
        hasValue ? current : tr('toolbar.valueNone')))
      kids.push(h('span', { key: 'caret', className: 'km-tab-caret' }))
      var title = tr(labelKey) + (names.length === 0 ? ' \u2014 ' + tr('toolbar.nextBatch') : '')
      return h('button', {
        key: id,
        type: 'button',
        'data-km-action': id,
        'data-km-control': id,
        'data-km-icon': iconName || undefined,
        'data-km-picker': id,
        className: 'km-toolbar-button' + (open ? ' is-active' : ''),
        title: title,
        'aria-label': title,
        'aria-haspopup': 'listbox',
        'aria-expanded': open ? 'true' : 'false',
        disabled: unavailable,
        onClick: unavailable ? undefined : function () { openPanel(id) },
      }, kids)
    }

    /**
     * The illustrated list one picker trigger opens: one row per value, each
     * carrying its preview (capsule / thumbnail) and its name. Choosing one runs
     * the same engine command the old `<select>` ran and closes the panel.
     */
    function pickerPanel(id) {
      var isTheme = id === 'theme'
      var names = isTheme ? themes : templates
      var current = isTheme ? (typeof ui.theme === 'string' ? ui.theme : '') : (typeof ui.template === 'string' ? ui.template : '')
      var decorate = isTheme
        ? function (h2, value) {
          return h('span', { key: 'sw', className: 'km-swatch', style: { background: kmSkinTint(value) } })
        }
        : function (h2, value) { return kmTemplateThumb(h2, value) }
      var rows = []
      for (var i = 0; i < names.length; i += 1) {
        var value = names[i]
        rows.push(h('button', {
          key: value,
          type: 'button',
          'data-km-option': id + ':' + value,
          'aria-pressed': value === current ? 'true' : 'false',
          className: 'km-toolbar-option' + (value === current ? ' is-active' : ''),
          title: templateLabel(id, value),
          'aria-label': templateLabel(id, value),
          onClick: (function (target) {
            return function () {
              setPanel(null)
              command(id, target)
            }
          })(value),
        },
        decorate(h, value),
        h('span', { key: 'name', className: 'km-toolbar-label', style: LABEL_STYLE }, templateLabel(id, value))))
      }
      return h('div', {
        className: 'km-toolbar-panel km-toolbar-picker',
        'data-km-panel': id,
        role: 'group',
        'aria-label': tr('cmd.' + id),
      },
      h('span', { className: 'km-toolbar-picker-title' }, tr('cmd.' + id)),
      rows,
      h('button', {
        type: 'button',
        'data-km-field': 'cancel',
        title: tr('panel.cancel'),
        'aria-label': tr('panel.cancel'),
        onClick: function () { setPanel(null) },
      }, tr('panel.cancel')))
    }

    /**
     * A template value is an engine id (`fish-bone`); its own copy line names it
     * in the user's language, and an unknown id is shown verbatim rather than
     * silently relabelled.
     */
    function templateLabel(id, value) {
      if (id !== 'template') return value
      var key = 'template.' + value
      var text = tr(key)
      return text === key ? value : text
    }

    /* ------------------------------------------------------------------ M10
     * The five panels behind the five new triggers. They all speak the same
     * shape (title · choices · hint · 取消) so that "how do I get out of this"
     * is answered by the same button in every one of them.
     */

    /** The panel shell: title, whatever the caller passes, the hint, 取消. */
    function panelShell(id, titleKey, children) {
      return h('div', {
        className: 'km-toolbar-panel km-toolbar-picker',
        'data-km-panel': id,
        role: 'group',
        'aria-label': tr(titleKey),
      },
      h('span', { className: 'km-toolbar-picker-title' }, tr(titleKey)),
      children,
      hint === '' ? null : h('span', { className: 'km-toolbar-hint', role: 'status' }, hint),
      h('button', {
        type: 'button',
        'data-km-field': 'cancel',
        title: tr('panel.cancel'),
        'aria-label': tr('panel.cancel'),
        onClick: function () { setPanel(null) },
      }, tr('panel.cancel')))
    }

    /**
     * One choice in a M10 panel: the current value is the only one pressed, and
     * the option id (`<control>:<value>`) is what the probes click.
     *
     * @param {string} id - the control id (`font-size`, `fore-color`, …).
     * @param {string} optionKey - the value in `data-km-option` (never empty).
     * @param {string} label - the visible word (also the default title).
     * @param {boolean} chosen
     * @param {Function} onClick
     * @param {object} [extra] - props merged last (className, title, data-…).
     * @param {Array} [kids] - custom children (a colour capsule, a family preview).
     */
    function choiceButton(id, optionKey, label, chosen, onClick, extra, kids) {
      var props = {
        key: id + ':' + optionKey,
        type: 'button',
        'data-km-option': id + ':' + optionKey,
        'aria-pressed': chosen ? 'true' : 'false',
        className: 'km-toolbar-option' + (chosen ? ' is-active' : ''),
        title: label,
        'aria-label': label,
        onClick: onClick,
      }
      if (extra) {
        for (var name in extra) {
          if (Object.prototype.hasOwnProperty.call(extra, name)) props[name] = extra[name]
        }
      }
      // The visible word is the caller's `label`, never `props.title` (a title
      // may be longer than what fits, and the two must not drift).
      return h('button', props, kids && kids.length ? kids : label)
    }

    /** 字号: 默认 then the ladder, one press each, current one pressed. */
    function fontSizePanel() {
      var current = fontSizeValue()
      var buttons = []
      buttons.push(choiceButton('font-size', 'default', tr('style.default'), current === 0, function () {
        setPanel(null)
        // No argument = `setData('font-size', undefined)` = the key is dropped.
        command('fontsize')
      }, { 'data-km-value': '0' }))
      for (var i = 0; i < KM_FONT_SIZES.length; i += 1) {
        buttons.push((function (size) {
          return choiceButton('font-size', String(size), String(size), current === size, function () {
            setPanel(null)
            command('fontsize', size)
          }, { className: 'km-toolbar-value' + (current === size ? ' is-active' : ''), 'data-km-value': String(size) })
        })(KM_FONT_SIZES[i]))
      }
      return panelShell('font-size', 'cmd.fontsize', h('span', { className: 'km-toolbar-values' }, buttons))
    }

    /** 字体族: 默认 then the six families, each row drawn in its own family. */
    function fontFamilyPanel() {
      var current = fontFamilyValue()
      var rows = []
      rows.push(choiceButton('font-family', 'default', tr('style.default'), current === '', function () {
        setPanel(null)
        command('fontfamily')
      }))
      var families = kmFontFamilyOptions()
      for (var i = 0; i < families.length; i += 1) {
        rows.push((function (option) {
          var text = tr(option.labelKey)
          /*
           * The row prints BOTH names — 楷体 and KaiTi — because that is the
           * honest pair: the user picks by the word they know, and the raw CSS
           * family is what travels into the `.km` file and into every other
           * machine. `data-km-font` carries just the value for the probes.
           */
          var shown = text + ' \u2014 ' + option.value
          return choiceButton('font-family', option.value, shown, current === option.value, function () {
            setPanel(null)
            command('fontfamily', option.value)
          }, {
            // The row IS the preview: the name is painted in the family it sets,
            // so a family the machine does not have looks different from one it
            // does, before anything is applied to the node.
            style: { fontFamily: option.value },
            title: shown,
            'aria-label': shown,
            'data-km-font': option.value,
          })
        })(families[i]))
      }
      return panelShell('font-family', 'cmd.fontfamily', rows)
    }

    /**
     * 字色 / 背景色: the theme's own colours as a swatch grid.
     *
     * `data-km-color` carries the exact value that will be written into the node
     * (so a probe can compare the panel against `getThemeItems()` and prove the
     * palette is the theme's, not a list we invented), `data-km-slot` names the
     * theme key it came from.
     */
    function colorPanel(id) {
      var current = colorValue(id)
      var commandName = id === 'fore-color' ? 'forecolor' : 'background'
      var cells = []
      cells.push(choiceButton(id, 'default', tr('style.default'), current === '', function () {
        setPanel(null)
        command(commandName)
      }))
      var list = swatchesOf(id)
      for (var i = 0; i < list.length; i += 1) {
        cells.push((function (swatch) {
          var text = tr(swatch.labelKey)
          return choiceButton(id, swatch.value, text, current === swatch.value, function () {
            setPanel(null)
            command(commandName, swatch.value)
          }, {
            title: text + ' \u2014 ' + swatch.value,
            'aria-label': text,
            'data-km-color': swatch.value,
            'data-km-slot': swatch.key,
          }, [
            h('span', { key: 'chip', className: 'km-swatch', style: { background: swatch.value } }),
            h('span', { key: 'name', className: 'km-toolbar-label', style: LABEL_STYLE }, text),
          ])
        })(list[i]))
      }
      var body = cells.length === 0
        ? h('span', { className: 'km-toolbar-hint' }, tr('style.paletteEmpty'))
        : h('span', { style: { display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px' } }, cells)
      return panelShell(id, 'cmd.' + (id === 'fore-color' ? 'forecolor' : 'background'), body)
    }

    /**
     * 资源: the node's resource LIST, as the engine stores it.
     *
     * WHAT THIS IS NOT: attachment upload. The engine's `resource` command takes
     * `string | string[]`, stores the strings on the node and its renderer draws
     * one tinted capsule per string to the right of the node (vendor @90124 /
     * @91972). There is no file, no upload endpoint and no link metadata in the
     * field — a link is stored as its own text, and a real attachment belongs in
     * the note/link fields. The note line below says so in the panel itself.
     */
    function resourcePanel() {
      var list = kmResourceList(ui.resource)
      var chips = []
      for (var i = 0; i < list.length; i += 1) {
        chips.push((function (name) {
          return h('span', {
            key: 'res' + i,
            'data-km-field': 'resource',
            'data-km-resource': name,
            style: {
              display: 'inline-flex', alignItems: 'center', gap: '3px',
              border: '1px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '0 4px',
            },
          },
          h('span', { key: 'name', className: 'km-toolbar-label', style: LABEL_STYLE }, name),
          h('button', {
            key: 'rm',
            type: 'button',
            'data-km-field': 'resource-remove',
            'data-km-resource': name,
            title: tr('panel.resource.remove'),
            'aria-label': tr('panel.resource.remove'),
            onClick: function () {
              var result = kmResourceRemove(list, name)
              // Removing the last one drops the key entirely (no `resource: []`
              // left behind in the file).
              if (result.list.length === 0) command('resource')
              else command('resource', result.list)
            },
          }, '\u00d7'))
        })(list[i]))
      }

      function addResource() {
        var result = kmResourceAdd(list, resDraft)
        if (!result.added) {
          setHint(result.reason === 'full'
            ? tr('panel.resource.full')
            : (result.reason === 'duplicate' ? tr('panel.resource.duplicate') : tr('toolbar.panelRequired')))
          return
        }
        setResDraft('')
        setHint('')
        command('resource', result.list)
      }

      var field = h('input', {
        type: 'text',
        'data-km-field': 'resource-input',
        'aria-label': tr('panel.resource.input'),
        placeholder: tr('panel.resource.input'),
        value: resDraft,
        onChange: function (event) { setResDraft(event && event.target ? event.target.value : '') },
        onKeyDown: function (event) {
          if (event && event.key === 'Enter') addResource()
        },
      })

      return panelShell('resource', 'cmd.resource', [
        h('span', {
          key: 'note',
          'data-km-field': 'resource-note',
          style: { flex: '1 1 100%', color: 'var(--dsw-alias-label-secondary)' },
        },
          tr('panel.resource.note')),
        chips.length === 0
          ? h('span', { key: 'empty', className: 'km-toolbar-hint' }, tr('panel.resource.empty'))
          : h('span', { key: 'chips', style: { display: 'inline-flex', flexWrap: 'wrap', gap: '4px' } }, chips),
        field,
        h('button', {
          type: 'button',
          'data-km-field': 'resource-add',
          title: tr('panel.resource.add'),
          'aria-label': tr('panel.resource.add'),
          onClick: addResource,
        }, tr('panel.resource.add')),
        h('button', {
          type: 'button',
          'data-km-field': 'resource-clear',
          title: tr('panel.resource.clear'),
          'aria-label': tr('panel.resource.clear'),
          onClick: function () {
            setResDraft('')
            setHint('')
            command('resource')
          },
        }, tr('panel.resource.clear')),
      ])
    }

    /**
     * One attribute as a ONE-CLICK row: `1 … 9` and then `0` (the documented
     * "unset" value).
     *
     * WHY (M4 §2, the user's "你必须点两下才能选"): a native `<select>` needs a
     * click to open and a second click to choose, and it shows nothing about the
     * current value until it is opened. Ten buttons answer both in one press.
     * No `<select>` remains for either attribute.
     *
     * The value handed to `onChange` is always a NUMBER: both engine commands
     * store `value || null` (vendor @84771 / @86825), so `0` clears the
     * attribute and 1–9 set it. Nothing is stringified on the way out.
     *
     * The digits are the label (a badge is M5a's P3 work, not this batch), so
     * these are the one button family that carries no icon.
     */
    function valueRow(id, labelKey, iconName, value, onChange, disabled, disabledKey) {
      var current = numberValue(value)
      var buttons = []
      /*
       * One button per value, built by a FUNCTION call so the handler closes
       * over its own number. A `for (var i…)` closure here would send the last
       * value (10) for every button — the stub suite catches that (T1.6).
       */
      function makeButton(entry) {
        var chosen = current === entry
        var label = entry === 0 ? tr('toolbar.valueNone') : String(entry)
        var title = disabled === true
          ? tr(labelKey) + ' \u2014 ' + tr(disabledKey)
          : tr(labelKey) + ' ' + label
        return h('button', {
          key: String(entry),
          type: 'button',
          'data-km-action': id + '-' + String(entry),
          'data-km-value': String(entry),
          'data-km-value-active': chosen ? 'true' : 'false',
          className: 'km-toolbar-value' + (chosen ? ' is-active' : ''),
          'aria-pressed': chosen ? 'true' : 'false',
          'aria-label': title,
          title: title,
          disabled: disabled === true,
          onClick: disabled === true ? undefined : function () {
            if (typeof onChange === 'function') onChange(entry)
          },
        }, label)
      }
      for (var i = 0; i <= 9; i += 1) {
        buttons.push(makeButton(i))
      }
      var labelKids = []
      if (iconName) labelKids.push(kmIconNode(h, iconName, KM_ICON_PX))
      labelKids.push(h('span', { key: 'word', className: 'km-toolbar-label', style: LABEL_STYLE }, tr(labelKey)))
      return h('span', {
        key: id,
        role: 'group',
        'data-km-group': id,
        'aria-label': tr(labelKey),
        style: { display: 'inline-flex', alignItems: 'center', gap: '3px', minWidth: '0' },
      },
      h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '3px' } }, labelKids),
      h('span', { className: 'km-toolbar-values' }, buttons))
    }

    /** One dashed-separated group; `id` doubles as the `group.*` copy key. */
    function group(id, children) {
      return h('div', {
        key: id,
        role: 'group',
        'data-km-group': id,
        'aria-label': tr('group.' + id),
        className: 'km-toolbar-group',
        style: GROUP_STYLE,
      }, children)
    }

    /* ------------------------------------------------------------------ 思路
     * Site order (§A.1): undoRedo → appendNode → arrange → operation →
     * hyperLink → imageBtn → noteBtn → priorityEditor → progressEditor →
     * resourceEditor. The transfer entries are host semantics (the site keeps
     * them in its file menu), so they ride at the end of this pane.
     */
    var ideaChildren = [
      group('undoRedo', [
        button('undo', 'cmd.undo', 'undo', function () { props.onUndo() }, !history.canUndo),
        button('redo', 'cmd.redo', 'redo', function () { props.onRedo() }, !history.canRedo),
      ]),
      group('appendNode', [
        button('add-child', 'cmd.appendchildnode', 'append-child', function () {
          command('appendchildnode', tr('node.new'))
        }, !hasSelection),
        button('add-parent', 'cmd.appendparentnode', 'append-parent', function () {
          command('appendparentnode', tr('node.new'))
        }, !hasSelection || isRoot),
        button('add-sibling', 'cmd.appendsiblingnode', 'append-sibling', function () {
          command('appendsiblingnode', tr('node.new'))
        }, !hasSelection),
      ]),
      group('arrange', [
        button('arrange-up', 'cmd.arrangeup', 'arrange-up', function () {
          command('arrangeup')
        }, !hasSelection || ui.canArrange !== true),
        button('arrange-down', 'cmd.arrangedown', 'arrange-down', function () {
          command('arrangedown')
        }, !hasSelection || ui.canArrange !== true),
      ]),
      group('operation', [
        button('text', 'cmd.text', 'edit', function () { openPanel('text') }, !hasSelection),
        button('remove', 'cmd.removenode', 'remove', function () {
          command('removenode')
        }, !hasSelection || isRoot),
      ]),
      group('hyperLink', [
        button('link', 'cmd.hyperlink', 'hyperlink', function () { openPanel('link') }, !hasSelection),
      ]),
      group('imageBtn', [
        button('image', 'cmd.image', 'image', function () { openPanel('image') }, !hasSelection),
      ]),
      group('noteBtn', [
        button('note', 'cmd.note', 'note', function () { openPanel('note') }, !hasSelection),
      ]),
      group('priorityEditor', [
        valueRow('priority', 'cmd.priority', 'priority', ui.priority, function (value) {
          command('priority', value)
        }, !hasSelection || ui.readonly === true, hasSelection ? 'toolbar.readonly' : 'toolbar.needSelection'),
      ]),
      group('progressEditor', [
        valueRow('progress', 'cmd.progress', 'progress', ui.progress, function (value) {
          command('progress', value)
        }, !hasSelection || ui.readonly === true, hasSelection ? 'toolbar.readonly' : 'toolbar.needSelection'),
      ]),
      group('resourceEditor', [
        /*
         * M10: real, but deliberately minimal. The engine's `resource` command
         * takes `string | string[]` (NOT the `[{name, selected}]` shape M5a
         * feared — see vendor @90124) and its renderer draws one tinted capsule
         * per string. So the panel is a list with add / remove / clear, and the
         * pill row on the canvas is the engine's. What it is NOT is attachment
         * upload; the note inside the panel says that in the user's language.
         */
        optionPicker('resource', 'cmd.resource', 'resource', resourceLabel(),
          null, !hasSelection || ui.readonly === true || !ready,
          hasSelection ? 'toolbar.readonly' : 'toolbar.needSelection'),
      ]),
      group('transfer', [
        typeof props.onReload === 'function'
          ? button('reload', 'toolbar.reload', 'reload', function () { props.onReload() }, props.saving === true || !ready)
          : null,
        button('export-km', 'toolbar.exportKm', 'download', function () {
          if (typeof props.onExportKm === 'function') props.onExportKm()
        }, !ready, {
          title: tr('toolbar.exportKm') + ' (Ctrl+Shift+S)',
          'aria-label': tr('toolbar.exportKm') + ' (Ctrl+Shift+S)',
        }),
        button('export-png', 'toolbar.exportPng', 'image', function () {
          if (typeof props.onExportPng === 'function') props.onExportPng()
        }, !ready),
        button('export-outline', 'toolbar.exportOutline', 'outline', function () {
          if (typeof props.onExportOutline === 'function') props.onExportOutline()
        }, !ready),
        button('import-km', 'toolbar.importKm', 'upload', function () {
          if (typeof props.onImportKm === 'function') props.onImportKm()
        }, !ready, {
          title: tr('toolbar.importKm') + ' (Ctrl+O / Alt+O)',
          'aria-label': tr('toolbar.importKm') + ' (Ctrl+O / Alt+O)',
        }),
      ]),
    ]

    /* ---------------------------------------------------------------- 外观
     * Site order (§A.2): templateList → themeList → layout → styleOperator →
     * fontOperator. `layout` here is the SITE's 整理布局 (resetlayout), not a
     * layout-style picker — the site has no such picker (inventory §A.2 note).
     * What is proven to exist in the engine is wired; what needs a picker or a
     * value list that this batch does not have is a stated placeholder.
     */
    var appearanceChildren = [
      group('templateList', [
        picker('template', 'cmd.template', 'template', ui.template, templates, kmTemplateThumb),
      ]),
      group('themeList', [
        picker('theme', 'cmd.theme', 'theme', ui.theme, themes, function (h2, value) {
          return h('span', { key: 'sw', className: 'km-swatch', style: { background: kmSkinTint(value) } })
        }),
      ]),
      group('layout', [
        button('reset-layout', 'cmd.resetlayout', 'resetlayout', function () {
          command('resetlayout')
        }, !ready),
      ]),
      group('styleOperator', [
        button('clear-style', 'cmd.clearstyle', 'clearstyle', function () {
          command('clearstyle')
        }, !hasSelection),
        button('copy-style', 'cmd.copystyle', 'copystyle', function () {
          command('copystyle')
        }, !hasSelection),
        button('paste-style', 'cmd.pastestyle', 'pastestyle', function () {
          command('pastestyle')
        }, !hasSelection),
      ]),
      group('fontOperator', [
        /*
         * M10: all four are engine commands writing one node `data` key each
         * (vendor @68149). The lists are OURS, not the site's unrecovered ones
         * (§E.2): a six-family menu of real CSS families and a seven-step size
         * ladder, both of which the renderer honours (probe-render.json), rather
         * than names copied from a source we never saw.
         */
        optionPicker('font-family', 'cmd.fontfamily', 'fontfamily', fontFamilyLabel(),
          familyChip(fontFamilyValue()), !hasSelection || ui.readonly === true || !ready,
          hasSelection ? 'toolbar.readonly' : 'toolbar.needSelection'),
        optionPicker('font-size', 'cmd.fontsize', 'fontsize',
          fontSizeValue() === 0 ? tr('style.default') : String(fontSizeValue()),
          null, !hasSelection || ui.readonly === true || !ready,
          hasSelection ? 'toolbar.readonly' : 'toolbar.needSelection'),
        button('bold', 'cmd.bold', 'bold', function () {
          command('bold')
        }, !hasSelection || ui.readonly === true, {
          className: 'km-toolbar-button' + (ui.bold === true ? ' is-active' : ''),
          'aria-pressed': ui.bold === true ? 'true' : 'false',
          'data-km-toggle': 'bold',
        }),
        button('italic', 'cmd.italic', 'italic', function () {
          command('italic')
        }, !hasSelection || ui.readonly === true, {
          className: 'km-toolbar-button' + (ui.italic === true ? ' is-active' : ''),
          'aria-pressed': ui.italic === true ? 'true' : 'false',
          'data-km-toggle': 'italic',
        }),
        /*
         * M10: a PRESET palette, not a free colour picker. Every swatch value is
         * read out of the active theme's own dictionary, so the palette follows
         * the skin and this source owns no colour at all (the build gate forbids
         * a literal colour in ./style.js). A free picker would have to invent
         * values — which cannot follow a theme and cannot be checked.
         */
        optionPicker('fore-color', 'cmd.forecolor', 'forecolor', colorLabelOf('fore-color', colorValue('fore-color')),
          colorChip(colorValue('fore-color')),
          colorBlocked('fore-color'), colorDisabledKey('fore-color')),
        optionPicker('back-color', 'cmd.background', 'background', colorLabelOf('back-color', colorValue('back-color')),
          colorChip(colorValue('back-color')),
          colorBlocked('back-color'), colorDisabledKey('back-color')),
      ]),
    ]

    /* ---------------------------------------------------------------- 视图
     * Site order (§A.3): expandLevel → selectAll → searchBtn.
     *
     * M8: 全选 family and 搜索 have no ENGINE command (inventory §D.2 #19/#20 —
     * the site implements them in its shell too), so they are wired to the
     * shell's own command names. `handleCommand` in ./Body.js recognises these
     * seven names and runs traverse+select / the search bar; the engine is never
     * asked for a command it does not have, and the button is a real control
     * rather than a stated placeholder.
     *
     * M8 also REMOVES the `viewport` group (放大 / 缩小 / 允许拖拽 / 定位根节点):
     * they were the M5a stand-in for the site's bottom-left navigator, and M7
     * built that navigator. Two entry points for one meaning is one source of
     * truth too many, and the user asked for the duplicate gone. The four are
     * still reachable — in the navigator strip, where the site keeps them (§B).
     *
     * The select family is deliberately NOT disabled without a selection: the
     * site has no such condition, and "press it and the status bar explains"
     * beats "press it and nothing happens" (the shell answers with
     * `toolbar.needSelection`).
     */
    var viewChildren = [
      group('expandLevel', [
        button('toggle-expand', ui.expanded ? 'toolbar.collapse' : 'toolbar.expand',
          ui.expanded ? 'collapse-level' : 'expand-level', function () {
            command(ui.expanded ? 'collapse' : 'expand')
          }, ui.canToggleExpand !== true),
        button('expand-all', 'cmd.expandtoleaf', 'expand-all', function () {
          command('expandtolevel', 9999)
        }, !ready),
        button('collapse-all', 'toolbar.collapseAll', 'collapse-all', function () {
          command('expandtolevel', 1)
        }, !ready),
        button('expand-level-1', 'cmd.expandtolevel1', '', function () { command('expandtolevel', 1) }, !ready, {
          text: '1', className: 'km-toolbar-value',
        }),
        button('expand-level-2', 'cmd.expandtolevel2', '', function () { command('expandtolevel', 2) }, !ready, {
          text: '2', className: 'km-toolbar-value',
        }),
        button('expand-level-3', 'cmd.expandtolevel3', '', function () { command('expandtolevel', 3) }, !ready, {
          text: '3', className: 'km-toolbar-value',
        }),
        button('expand-level-4', 'cmd.expandtolevel4', '', function () { command('expandtolevel', 4) }, !ready, {
          text: '4', className: 'km-toolbar-value',
        }),
        button('expand-level-5', 'cmd.expandtolevel5', '', function () { command('expandtolevel', 5) }, !ready, {
          text: '5', className: 'km-toolbar-value',
        }),
        button('expand-level-6', 'cmd.expandtolevel6', '', function () { command('expandtolevel', 6) }, !ready, {
          text: '6', className: 'km-toolbar-value',
        }),
      ]),
      group('selectAll', [
        button('select-all', 'cmd.selectall', 'select-all', function () {
          command('selectall')
        }, !ready),
        // Same picture for the five variants: they are one family of
        // selection commands, and the word (or its title) says which.
        button('select-invert', 'cmd.selectinvert', 'select-all', function () {
          command('selectinvert')
        }, !ready),
        button('select-siblings', 'cmd.selectsiblings', 'select-all', function () {
          command('selectsiblings')
        }, !ready),
        button('select-level', 'cmd.selectlevel', 'select-all', function () {
          command('selectlevel')
        }, !ready),
        button('select-path', 'cmd.selectpath', 'select-all', function () {
          command('selectpath')
        }, !ready),
        button('select-tree', 'cmd.selecttree', 'select-all', function () {
          command('selecttree')
        }, !ready),
      ]),
      group('searchBtn', [
        button('search', 'cmd.search', 'search', function () {
          command('search')
        }, !ready),
      ]),
    ]

    var panes = { idea: ideaChildren, appearence: appearanceChildren, view: viewChildren }

    /* ---- tab strip: the three tabs, then the always-on host actions ---- */
    var tabItems = []
    for (var t = 0; t < KM_TABS.length; t += 1) {
      var tabId = KM_TABS[t]
      var selected = tabId === activeTab
      var caretStyle = {}
      tabItems.push(h('button', {
        key: tabId,
        type: 'button',
        'data-km-tab': tabId,
        'data-km-top-tab': tabId,
        className: 'km-tab',
        role: 'tab',
        'aria-selected': selected ? 'true' : 'false',
        // Only the active tab owns the fold state, because only it folds.
        'aria-expanded': selected ? (collapsed ? 'false' : 'true') : undefined,
        'aria-controls': 'km-tab-pane-' + tabId,
        title: selected
          ? tr('tab.' + tabId) + ' \u2014 ' + tr(collapsed ? 'tab.unfold' : 'tab.fold')
          : tr('tab.' + tabId),
        onClick: (function (target) {
          return function () { chooseTab(target) }
        })(tabId),
      },
      /*
       * M6: the glyph first. The site's tabs are text-only; ours were too, and
       * that is the one place the user's "全都是文字" is literally true.
       */
      kmIconNode(h, KM_TAB_ICONS[tabId], KM_ICON_PX),
      h('span', { key: 'word', className: 'km-tab-label' }, tr('tab.' + tabId)),
      selected ? h('span', { key: 'caret', className: 'km-tab-caret' + (collapsed ? ' is-collapsed' : '') }) : null))
    }

    var storeDirty = props.dirty === true
    var stripActions = [
      /*
       * Built through the same `button(...)` helper as every other control so
       * the icon gate can see it (M6: this call used to be a raw `h('button')`,
       * which is why a source scan found "only save has an icon" — it was the
       * one button nobody's parser could read).
       */
      button('save', storeDirty ? 'save.dirty' : 'toolbar.save', 'save', function () {
        if (typeof props.onSave === 'function') props.onSave()
      }, props.saving === true || !ready, {
        'data-km-mindmap': 'save',
        'data-km-dirty': storeDirty ? 'true' : 'false',
        text: tr(props.saving ? 'save.saving' : 'toolbar.save') + (storeDirty && !props.saving ? ' *' : ''),
      }),
      // §3.2 帮助: the shortcut table also has a pointer entry point, so the
      // panel is reachable without knowing Ctrl+/.
      button('shortcuts', 'toolbar.shortcuts', 'help', function () {
        if (typeof props.onHelp === 'function') props.onHelp()
      }, !ready),
    ]

    var panelNode = null
    if (panel === 'template' || panel === 'theme') {
      panelNode = pickerPanel(panel)
    } else if (panel === 'font-size') {
      panelNode = fontSizePanel()
    } else if (panel === 'font-family') {
      panelNode = fontFamilyPanel()
    } else if (panel === 'fore-color' || panel === 'back-color') {
      panelNode = colorPanel(panel)
    } else if (panel === 'resource') {
      panelNode = resourcePanel()
    } else if (panel !== null) {
      var multiline = panel === 'note' || panel === 'text'
      var panelLabelKey = panel === 'text'
        ? 'cmd.text'
        : (panel === 'note' ? 'cmd.note' : (panel === 'link' ? 'cmd.hyperlink' : 'cmd.image'))
      panelNode = h('div', {
        className: 'km-toolbar-panel',
        'data-km-panel': panel,
        role: 'group',
        'aria-label': tr(panelLabelKey),
      },
      multiline
        ? h('textarea', {
          'data-km-field': panel === 'text' ? 'text' : 'note',
          'aria-label': tr(panel === 'text' ? 'panel.text' : 'panel.note'),
          placeholder: tr(panel === 'text' ? 'panel.text.placeholder' : 'panel.note.placeholder'),
          value: draft.text,
          onChange: function (event) { setDraft({ text: event.target.value, url: draft.url, title: draft.title }) },
        })
        : h('input', {
          type: 'text',
          'data-km-field': 'url',
          'aria-label': tr(panel === 'image' ? 'panel.image.url' : 'panel.link.url'),
          placeholder: tr(panel === 'image' ? 'panel.image.url' : 'panel.link.url'),
          value: draft.url,
          onChange: function (event) { setDraft({ text: draft.text, url: event.target.value, title: draft.title }) },
        }),
      multiline ? null : h('input', {
        type: 'text',
        'data-km-field': 'title',
        'aria-label': tr(panel === 'image' ? 'panel.image.title' : 'panel.link.title'),
        placeholder: tr(panel === 'image' ? 'panel.image.title' : 'panel.link.title'),
        value: draft.title,
        onChange: function (event) { setDraft({ text: draft.text, url: draft.url, title: event.target.value }) },
      }),
      h('button', { type: 'button', 'data-km-field': 'ok', onClick: submitPanel, title: tr('panel.ok'), 'aria-label': tr('panel.ok') }, tr('panel.ok')),
      h('button', { type: 'button', 'data-km-field': 'remove', onClick: removeValue, title: tr('panel.remove'), 'aria-label': tr('panel.remove') }, tr('panel.remove')),
      h('button', { type: 'button', 'data-km-field': 'cancel', onClick: function () { setPanel(null) }, title: tr('panel.cancel'), 'aria-label': tr('panel.cancel') }, tr('panel.cancel')),
      hint === '' ? null : h('span', { className: 'km-toolbar-hint', role: 'status' }, hint))
    }

    /*
     * M6 — the runtime icon self-check. The M5a defect class ("the button is
     * there, the glyph is not") cannot be caught by a source assertion: the node
     * can exist, carry the right name, and still measure 0px inside the host.
     * So when `data-km-debug` is on (on this root or on <html>), measure once per
     * tab state and warn instead of staying silent. Off by default: a plugin
     * must not chat in the user's console.
     */
    React.useEffect(function () {
      var host = rootRef.current
      if (!host || !kmIconAuditEnabled(host)) return
      kmIconAudit(host, activeTab + ':' + (collapsed ? 'folded' : 'open'))
    }, [activeTab, collapsed])

    return h('div', {
      ref: rootRef,
      'data-km-mindmap': 'toolbar',
      'data-km-debug': kmDebugEnabled() ? 'true' : undefined,
      /*
       * `km-toolbar` is the column shell AND the ancestor every other rule in
       * KM_TOOLBAR_CSS hangs off (`.km-toolbar button`, `.km-toolbar-label`,
       * `.km-toolbar-values`…). Without it the buttons lose all of their
       * styling, which no stub assert on the tree alone would notice — the
       * suite now checks that every class we style is actually rendered
       * (C1.x in .scratch/km-m5a/verify.mjs).
       */
      className: 'km-toolbar',
      'data-km-top-tab': activeTab,
      'data-km-collapsed': collapsed ? 'true' : 'false',
      /*
       * M4 §6 (the "clicked it and nothing happened" report): a press on one
       * of our own buttons must NOT take DOM focus away from the engine's
       * hidden `.km-receiver`. The selection itself is a model value and is
       * not touched by a press outside the paper (the engine binds its
       * mousedown on the SVG only — vendor @14080/@93168), but the FOCUS is
       * real: without this guard the next key would land on a `<button>`
       * instead of the canvas.
       *
       * Only `BUTTON` is guarded on purpose: a `<select>` needs the default
       * action of mousedown or its native dropdown never opens, and a text
       * field needs it to be focusable. The tab strip and the actions are both
       * covered because the guard sits on this root.
       */
      onMouseDown: function (event) {
        if (!event) return
        var target = event.target
        var tag = target && typeof target.tagName === 'string' ? target.tagName.toUpperCase() : ''
        if (tag !== 'BUTTON') return
        if (typeof event.preventDefault === 'function') event.preventDefault()
      },
    },
    h('div', {
      className: 'km-top-tab',
      role: 'tablist',
      'aria-label': tr('tab.label'),
      'aria-orientation': 'horizontal',
    },
    tabItems,
    h('div', { className: 'km-top-tab-actions' }, stripActions)),
    h('div', {
      className: 'km-tab-content',
      'data-km-tab-content': activeTab,
      'data-km-collapsed': collapsed ? 'true' : 'false',
      id: 'km-tab-pane-' + activeTab,
      role: 'tabpanel',
      'aria-label': tr('tab.' + activeTab),
      /*
       * M6 a11y: a folded pane keeps its buttons in the DOM (the CSS only sets
       * `display:none`), so anything that re-shows or partially shows the box
       * would put 30+ unlabelled controls back in the Tab order. `inert` removes
       * the subtree from focus/hit-testing outright; `aria-hidden` is the
       * fallback for browsers that do not know the attribute yet. Both are
       * declared here, next to the state that controls them.
       */
      inert: collapsed ? '' : undefined,
      'aria-hidden': collapsed ? 'true' : undefined,
    },
    h('div', {
      className: 'km-tab-pane',
      'data-km-pane': activeTab,
      role: 'toolbar',
      'aria-orientation': 'horizontal',
      'aria-label': tr('toolbar.label'),
    }, panes[activeTab] || [])),
    panelNode)
  }

  return KmToolbar
}

/*
 * Commands that were checked and DO NOT exist in the shipped engine — kept as
 * a record so a later milestone does not re-introduce them (see NOTES-M1c §1):
 *   arrange / arrangenode (up|down are `arrangeup` / `arrangedown` /
 *   `arrange <index>`), expandall, collapseall, settheme, settemplate,
 *   upnode, downnode, view, fit / fittoscreen, selectall, search.
 * "Expand all" is `expandtolevel` with 9999 (the engine's own Alt+` shortcut);
 * "collapse all" is `expandtolevel` with 1. 全选 and 搜索 are SHELL features in
 * the site too (chrome-inventory.md §D.2 #19/#20) — M8 implements them in
 * ./Body.js (`handleCommand` intercepts those seven names before the engine).
 */
