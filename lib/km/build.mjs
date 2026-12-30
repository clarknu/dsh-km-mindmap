/*
 * Build the two generated JavaScript artifacts of this bundle:
 *
 *   vendor/*            (upstream dist, byte-identical, pinned by sha256)
 *     └─ lib/km/engine.js   generated: both dists inlined verbatim + KM_CSS
 *
 *   lib/km/engine.js + lib/km/history.js + lib/km/lifecycle.js
 *   + lib/km/fsm.js + lib/km/clipboard.js + lib/km/hotbox.js
 *   + lib/km/canvas.js + lib/km/inline-edit.js + lib/km/icons.js
 *   + lib/km/navigator.js + lib/km/Toolbar.js
 *   + lib/km/help.js + lib/km/Body.js + lib/km/plugin.js   (authored)
 *     └─ lib/client.js      generated: one window.__ModuleLoader__.load({...}) script
 *
 * Run: node lib/km/build.mjs
 *
 * Why a build step at all: a DSH Client plugin reaches the page as ONE classic
 * script (`lib/client.js`). The module loader resolves only shared-table modules
 * ('react', …) and build-emitted same-package chunks named `client.<name>.js`;
 * a hand-written `require('./km/engine.js')` is rejected. The authored modules
 * therefore stay readable on disk and are concatenated into the bundle, exactly
 * as a bundler would do.
 *
 * The upstream dist bodies are NEVER edited: they are concatenated byte for
 * byte, including their original banner comments. Only the wrapper around them
 * is ours, and the pinned digests below make any drift fail loudly.
 *
 * STYLE GATES (M3a). Two mechanical checks run BEFORE anything is written, and
 * a violation aborts the build with a non-zero exit code:
 *   1. every `var(--dsw-…)` in OUR styles must name a token the installed DSH
 *      client theme actually publishes (`Theme.listTokens()`), otherwise the
 *      declaration fails at `var()` resolution time and the surface turns
 *      transparent — that is exactly the M3a defect class;
 *   2. our styles must not carry literal colours (`#rgb`, `#rrggbb`, `rgb()`,
 *      `hsl()`), because a literal cannot follow the light/dark theme.
 * The vendored `kityminder.css` is exempt: it is upstream bytes, pinned below.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const packageName = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')).name

/** Upstream artifacts, pinned. `file` is the vendored path, `dist` the npm path it came from. */
const VENDOR = [
  {
    file: 'vendor/kity.js',
    label: 'kity',
    pkg: 'kity',
    version: '2.0.4',
    dist: 'dist/kity.min.js',
    bytes: 91888,
    sha256: 'FC0B0F7BD112A1A3FFDB3D56944269A4BDD335E45AB4E88FE4E2EA753C087A55',
  },
  {
    file: 'vendor/kityminder-core.js',
    label: 'kityminder-core',
    pkg: 'kityminder-core',
    version: '1.4.50',
    dist: 'dist/kityminder.core.min.js',
    bytes: 131213,
    sha256: 'F2BA5ECA878C0E7198B5B8D45DC77A26B0BE58F22DB5B4E02C7D71543FABB5F7',
  },
]

const CSS_PIN = {
  file: 'vendor/kityminder.css',
  pkg: 'kityminder-core',
  version: '1.4.50',
  dist: 'dist/kityminder.core.css',
  bytes: 3845,
  sha256: '58841C5C732244CB64FA1583EE4DD695019A91135BE610FB755DA08D758DCF8B',
}

/**
 * The ONLY theme tokens our styles may use — measured with
 * `cordis_inspect(platform:'client', provider:'Theme', method:'listTokens')`
 * against the running client (2026-12-25, 14 tokens). A name that is not in this
 * list resolves to nothing, `var()` falls back to the guaranteed-invalid value,
 * and the declaration is dropped: transparent background, invisible text.
 */
const CSS_TOKEN_ALLOWLIST = new Set([
  '--dsw-alias-bg-base',
  '--dsw-alias-bg-layer-1',
  '--dsw-alias-bg-layer-2',
  '--dsw-alias-bg-overlay',
  '--dsw-alias-border-l1',
  '--dsw-alias-border-l2',
  '--dsw-alias-brand-primary',
  '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary',
  '--dsw-alias-state-error-primary',
  '--dsw-alias-state-idle-primary',
  '--dsw-alias-state-success-primary',
  '--dsw-alias-state-warn-primary',
  '--dsw-specific-sidebar-fill',
])

/** Authored modules whose styles are gated (vendor/generated files are not). */
const STYLED_SOURCES = [
  'lib/km/history.js',
  'lib/km/lifecycle.js',
  'lib/km/fsm.js',
  'lib/km/clipboard.js',
  'lib/km/transfer.js',
  'lib/km/hotbox.js',
  'lib/km/canvas.js',
  'lib/km/inline-edit.js',
  'lib/km/icons.js',
  'lib/km/navigator.js',
  'lib/km/search.js',
  'lib/km/select.js',
  'lib/km/style.js',
  'lib/km/Toolbar.js',
  'lib/km/help.js',
  'lib/km/Body.js',
  'lib/km/plugin.js',
]

/** `var(--name)` / `var(--name, fallback)`, captured by name. */
const CSS_VAR_PATTERN = /var\(\s*(--[a-zA-Z0-9-]+)\s*[,)]/g

/** Literal colour syntaxes our styles must not contain. */
const LITERAL_COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|(?:^|[^a-zA-Z-])(?:rgba?|hsla?)\(/g

/**
 * M10 — files where a literal colour is forbidden OUTRIGHT, not just inside a
 * `KM_*_CSS` block.
 *
 * `lib/km/style.js` is the palette source. Its whole point is that every swatch
 * value comes from the active theme's own dictionary, so the module has no
 * business containing a colour at all; if someone "improves" it by hardcoding a
 * nice-looking hex, that colour can no longer follow the theme and the palette
 * silently stops being theme-derived. The scan is whole-file (comments
 * stripped) precisely because the values live in plain JS, where the CSS-block
 * scan cannot see them.
 *
 * Deliberately NOT applied to every authored file: `transfer.js` legitimately
 * compares against `'rgba(0, 0, 0, 0)'` when deciding whether an imported style
 * value is "empty", which is a string comparison, not a painted colour.
 */
const COLOR_FREE_SOURCES = ['lib/km/style.js']

/** Drop line comments that start a line, so prose about tokens cannot trip the gate. */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
}

/**
 * Every `var KM_*_CSS = [ … ].join(…)` block in one authored module.
 * The bodies are source text (concatenated string literals), which is what the
 * browser eventually sees, minus the JS quoting.
 */
function cssConstantsOf(file, text) {
  const pattern = /var\s+(KM_[A-Z0-9_]+_CSS)\s*=\s*\[([\s\S]*?)\]\s*\.join\(/g
  const out = []
  let match
  while ((match = pattern.exec(text)) !== null) {
    out.push({ file, constant: match[1], body: match[2] })
  }
  return out
}

/** Rule 1 + rule 2. Returns a list of human-readable violations (empty = pass). */
function lintStyles(constants, sources) {
  const violations = []
  for (const entry of constants) {
    let match
    CSS_VAR_PATTERN.lastIndex = 0
    while ((match = CSS_VAR_PATTERN.exec(entry.body)) !== null) {
      const name = match[1]
      if (!name.startsWith('--dsw-')) continue
      if (!CSS_TOKEN_ALLOWLIST.has(name)) {
        violations.push(
          `${entry.file} ${entry.constant}: unknown theme token ${name} ` +
          '(not in Theme.listTokens(); the declaration would silently drop)',
        )
      }
    }
    LITERAL_COLOR_PATTERN.lastIndex = 0
    while ((match = LITERAL_COLOR_PATTERN.exec(entry.body)) !== null) {
      violations.push(
        `${entry.file} ${entry.constant}: literal colour "${match[0].trim()}" ` +
        '(use a --dsw-alias-* token; see NOTES-M3a.md)',
      )
    }
  }
  // Inline React style objects are strings too (e.g. `color: 'var(--dsw-…)'`),
  // and they fail in exactly the same way at var() resolution time.
  for (const [file, text] of sources) {
    const code = stripComments(text)
    let match
    CSS_VAR_PATTERN.lastIndex = 0
    while ((match = CSS_VAR_PATTERN.exec(code)) !== null) {
      const name = match[1]
      if (!name.startsWith('--dsw-')) continue
      if (!CSS_TOKEN_ALLOWLIST.has(name)) {
        violations.push(`${file}: unknown theme token ${name} in an inline style`)
      }
    }
    /*
     * M10 rule 3: the palette module must not own a colour at all (see
     * COLOR_FREE_SOURCES above). Whole file, comments stripped.
     */
    if (COLOR_FREE_SOURCES.includes(file)) {
      LITERAL_COLOR_PATTERN.lastIndex = 0
      while ((match = LITERAL_COLOR_PATTERN.exec(code)) !== null) {
        violations.push(
          `${file}: literal colour "${match[0].trim()}" outside comments ` +
          '(the palette must be read from the active theme; see NOTES-M10.md §2)',
        )
      }
    }
  }
  return violations
}

/** Read one pinned file and fail if it is not the byte-identical upstream artifact. */
function readPinned(entry) {
  const absolute = join(packageRoot, entry.file)
  const buffer = readFileSync(absolute)
  const digest = createHash('sha256').update(buffer).digest('hex').toUpperCase()
  if (buffer.length !== entry.bytes || digest !== entry.sha256) {
    throw new Error(
      `${entry.file}: pinned digest mismatch (bytes ${buffer.length}/${entry.bytes}, sha256 ${digest}/${entry.sha256}); ` +
      're-pin deliberately and re-check the license notes in THIRD-PARTY.md',
    )
  }
  return buffer.toString('utf8')
}

/** Inline one upstream body: verbatim text, forced onto its own lines. */
function inlineBody(text) {
  const trimmed = text.replace(/^\uFEFF/, '')
  return trimmed.endsWith('\n') ? trimmed : `${trimmed}\n`
}

/* ==========================================================================
 * M6 ICON GATE — "every control carries a picture"
 * --------------------------------------------------------------------------
 * WHY THIS EXISTS. M5a shipped with a report that said "every non-digit control
 * is icon + word", backed by assertions on `kmIconNode` producing a node. That
 * proved the RENDERER works, not that any BUTTON asked it to draw. The reverse
 * mistake bit the reviewer a day later: grepping `'data-km-icon':` in the
 * source finds exactly ONE hit (`save`), because every other icon travels as a
 * POSITIONAL ARGUMENT to `button(...)` and the attribute is assembled at run
 * time. Both readings are wrong; only the call sites are evidence.
 *
 * So this gate parses the call sites themselves and fails the build when:
 *   · a `button(...)` has neither an icon nor a printed word (`extra.text`),
 *   · a `placeholder` / `valueRow` / `picker` / tab has no icon at all,
 *   · any of those names a key that is not in `KM_ICONS`,
 *   · an icon has no `KM_ICON_META` entry (so docs/icon-sheet.html cannot drift),
 *   · an icon is drawn but never used (dead art hides the next real gap).
 * ======================================================================== */

/** Remove `//` and block comments, leaving string literals untouched. */
function stripCodeComments(text) {
  let out = ''
  let quote = null
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      out += ch
      if (ch === '\\') { out += text[i + 1] ?? ''; i += 1; continue }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; out += ch; continue }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i += 1
      out += '\n'
      continue
    }
    if (ch === '/' && text[i + 1] === '*') {
      i += 2
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i += 1
      i += 1
      continue
    }
    out += ch
  }
  return out
}

/** Split the arguments of the call whose `(` sits at `openIndex`. */
function callArguments(text, openIndex) {
  const args = []
  let current = ''
  let depth = 0
  let quote = null
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      current += ch
      if (ch === '\\') { current += text[i + 1] ?? ''; i += 1; continue }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; current += ch; continue }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1
      if (depth > 1) current += ch
      continue
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      depth -= 1
      if (depth === 0) { args.push(current.trim()); return args }
      current += ch
      continue
    }
    if (ch === ',' && depth === 1) { args.push(current.trim()); current = ''; continue }
    current += ch
  }
  return args
}

/** Load icons.js / Toolbar.js / plugin.js in a bare context (no DOM needed). */
function loadTables(sources) {
  const context = vm.createContext({ console: { warn() {} } })
  for (const [file, text] of Object.entries(sources)) {
    vm.runInContext(text, context, { filename: file })
  }
  return {
    icons: vm.runInContext('KM_ICONS', context),
    meta: vm.runInContext('typeof KM_ICON_META === "undefined" ? {} : KM_ICON_META', context),
    defaults: vm.runInContext('KM_ICON_DEFAULTS', context),
    fallback: vm.runInContext('KM_ICON_FALLBACK', context),
    tabs: vm.runInContext('KM_TABS', context),
    tabIcons: vm.runInContext('typeof KM_TAB_ICONS === "undefined" ? {} : KM_TAB_ICONS', context),
    thumbs: vm.runInContext('typeof KM_TEMPLATE_THUMBS === "undefined" ? {} : KM_TEMPLATE_THUMBS', context),
    dict: vm.runInContext('KM_DICT', context),
  }
}

/**
 * Every icon-carrying call site in the component sources.
 *
 * M10 adds two families to `ICON_CALL_FUNCTIONS`: `choiceRow` (the 字号 ladder
 * built with `choiceRow('font-size-14', 'cmd.fontsize', 'fontsize', …)`) and
 * `optionPicker` (the 字体族 / 颜色 picker triggers). Both take the SAME
 * positional shape as `button` — id, copy key, icon name — so the parser reads
 * them unchanged; only the list of names it looks for grows.
 *
 * M7: this used to read ONE file (Toolbar.js). The navigator strip is a second
 * component with controls of its own, and a gate that only looked at the
 * toolbar would happily let "the new buttons have no pictures" through — the
 * exact defect class the gate exists for. Both files use the same
 * `button(id, labelKey, iconName, …)` shape, so the parser does not change: it
 * just runs per source.
 *
 * @param {Array<[string, string]>} sources - `[label, text]` pairs.
 * @param {object} iconKeys - `KM_ICONS`.
 * @returns {{calls: Array, violations: string[]}}
 */
/** The control factories whose first three positional arguments are id/copy/icon. */
const ICON_CALL_FUNCTIONS = ['button', 'placeholder', 'valueRow', 'picker', 'choiceRow', 'optionPicker']

function auditIconCallSites(sources, iconKeys) {
  const calls = []
  const violations = []
  for (const [label, text] of sources) {
    const code = stripCodeComments(text)
    /*
     * M10: the list of control factories is DATA, not a literal in the regex.
     * A new factory whose icon is a positional argument is exactly the shape the
     * gate exists to read — leaving one out would let its icons fall out of the
     * "drawn but never used" check and out of docs/icon-sheet.html. Adding a
     * name here is therefore part of adding a control family, and the count in
     * the build report ("N control(s) checked") moves with it.
     */
    const pattern = new RegExp('\\b(' + ICON_CALL_FUNCTIONS.join('|') + ')\\(', 'g')
    let match
    while ((match = pattern.exec(code)) !== null) {
      const before = code.slice(Math.max(0, match.index - 12), match.index)
      if (/function\s+$/.test(before)) continue
      const open = match.index + match[0].length - 1
      const args = callArguments(code, open)
      const fn = match[1]
      const id = /^'([^']*)'$/.exec(args[0] || '')
      if (!id) continue
      const where = label + ' ' + fn + '(' + id[1] + ')'
      const iconArg = args[2] || ''
      const iconLiteral = /^'([^']*)'$/.exec(iconArg)
      const rest = args.slice(3).join(',')
      if (!iconLiteral) {
        /*
         * A state-dependent icon (`expanded ? 'collapse-level' : 'expand-level'`)
         * is legitimate — but then EVERY branch must be a known icon, so the gate
         * still proves the control has a picture in every state.
         */
        const branches = [...iconArg.matchAll(/'([^']*)'/g)].map((branch) => branch[1])
        if (!/\?/.test(iconArg) || branches.length < 2) {
          violations.push(`${where}: icon argument is not a string literal (${iconArg.slice(0, 40)})`)
          continue
        }
        for (const branch of branches) {
          if (!Object.prototype.hasOwnProperty.call(iconKeys, branch)) {
            violations.push(`${where}: icon "${branch}" is not in KM_ICONS`)
          }
          calls.push({ fn, id: id[1], icon: branch })
        }
        continue
      }
      calls.push({ fn, id: id[1], icon: iconLiteral[1] })
      const icon = iconLiteral[1]
      if (icon === '') {
        // Only the printed-word buttons may go without a picture, and they must
        // actually print the word (otherwise the control has no label at all).
        if (!/\btext:/.test(rest)) {
          violations.push(`${where}: no icon and no printed word (extra.text)`)
        }
        continue
      }
      if (!Object.prototype.hasOwnProperty.call(iconKeys, icon)) {
        violations.push(`${where}: icon "${icon}" is not in KM_ICONS`)
      }
    }
  }
  return { calls, violations }
}

/** Rules 3–5: meta coverage, dictionary coverage, no dead art. */
function auditIconTables(tables, calls, iconKeys) {
  const violations = []
  const used = new Set()
  for (const call of calls) if (call.icon !== '') used.add(call.icon)
  for (const tab of tables.tabs) {
    const icon = tables.tabIcons[tab]
    if (!icon) violations.push(`tab "${tab}": KM_TAB_ICONS has no entry (the tab renders text only)`)
    else if (!Object.prototype.hasOwnProperty.call(iconKeys, icon)) {
      violations.push(`tab "${tab}": icon "${icon}" is not in KM_ICONS`)
    } else used.add(icon)
  }
  for (const key of Object.keys(iconKeys)) {
    const meta = tables.meta[key]
    if (!meta || !meta.label) {
      violations.push(`icon "${key}": no KM_ICON_META entry (docs/icon-sheet.html would lose it)`)
      continue
    }
    if (!tables.dict.zh || !Object.prototype.hasOwnProperty.call(tables.dict.zh, meta.label)) {
      violations.push(`icon "${key}": copy key ${meta.label} is missing from KM_DICT.zh`)
    }
    if (!tables.dict.en || !Object.prototype.hasOwnProperty.call(tables.dict.en, meta.label)) {
      violations.push(`icon "${key}": copy key ${meta.label} is missing from KM_DICT.en`)
    }
    if (meta.pane && !Object.prototype.hasOwnProperty.call(tables.dict.zh, meta.pane)) {
      violations.push(`icon "${key}": pane key ${meta.pane} is missing from KM_DICT.zh`)
    }
    if (!used.has(key) && key !== tables.fallback) {
      violations.push(`icon "${key}": drawn but never used by a control (dead art)`)
    }
  }
  for (const key of Object.keys(tables.thumbs)) {
    if (!tables.dict.zh || !Object.prototype.hasOwnProperty.call(tables.dict.zh, 'template.' + key)) {
      violations.push(`template thumbnail "${key}": copy key template.${key} is missing from KM_DICT.zh`)
    }
  }
  return violations
}

/** One `<svg>` string for the documentation sheet (same geometry as runtime). */
function svgOf(spec, defaults, size) {
  const escape = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  const kebab = (name) => name.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())
  const body = spec.map(([tag, attrs = {}, text]) => {
    const merged = { ...defaults, ...attrs }
    const attributes = Object.keys(merged)
      .map((name) => `${kebab(name)}="${escape(merged[name])}"`)
      .join(' ')
    return text === undefined
      ? `<${tag} ${attributes}/>`
      : `<${tag} ${attributes}>${escape(text)}</${tag}>`
  }).join('')
  return `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" ` +
    `stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
}

/** Build `docs/icon-sheet.html`: every icon, its name, meaning, keys, controls. */
function buildIconSheet(tables, calls) {
  const byIcon = new Map()
  for (const call of calls) {
    if (call.icon === '') continue
    if (!byIcon.has(call.icon)) byIcon.set(call.icon, [])
    byIcon.get(call.icon).push(call.id)
  }
  for (const tab of tables.tabs) {
    const icon = tables.tabIcons[tab]
    if (!icon) continue
    if (!byIcon.has(icon)) byIcon.set(icon, [])
    byIcon.get(icon).push('tab:' + tab)
  }
  const zh = tables.dict.zh || {}
  const rows = Object.keys(tables.icons).map((key) => {
    const meta = tables.meta[key] || {}
    const label = zh[meta.label] || meta.label || key
    const pane = zh[meta.pane] || meta.pane || ''
    const controls = (byIcon.get(key) || []).join(', ') || '（兜底，仅名称写错时出现）'
    return `    <tr>
      <td class="art"><span class="big">${svgOf(tables.icons[key], tables.defaults, 32)}</span><span class="small">${svgOf(tables.icons[key], tables.defaults, 16)}</span></td>
      <td class="name"><code>${key}</code></td>
      <td class="zh">${label}</td>
      <td class="pane">${pane}</td>
      <td class="keys">${meta.keys ? `<kbd>${meta.keys}</kbd>` : '—'}</td>
      <td class="use"><code>${controls}</code></td>
    </tr>`
  }).join('')
  const templateRows = Object.keys(tables.thumbs).map((key) => {
    const spec = tables.thumbs[key]
    const body = spec.map(([tag, attrs = {}, text]) => {
      const kebab = (name) => name.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())
      const merged = { ...tables.defaults, ...attrs }
      const attributes = Object.keys(merged).map((name) => `${kebab(name)}="${merged[name]}"`).join(' ')
      return text === undefined ? `<${tag} ${attributes}/>` : `<${tag} ${attributes}>${text}</${tag}>`
    }).join('')
    const label = zh['template.' + key] || key
    return `    <tr>
      <td class="art"><svg viewBox="0 0 50 40" width="66" height="52" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${body}</svg></td>
      <td class="name"><code>${key}</code></td>
      <td class="zh">${label}</td>
      <td class="pane">外观 · 模板</td>
      <td class="keys">—</td>
      <td class="use"><code>template:${key}</code></td>
    </tr>`
  }).join('')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>KM 脑图 · 图标对照表</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; padding: 24px; font: 13px/1.6 -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  p.lede { margin: 0 0 18px; opacity: .72; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid; border-color: color-mix(in srgb, currentColor 14%, transparent); vertical-align: middle; }
  th { font-size: 12px; opacity: .7; font-weight: 600; }
  td.art { white-space: nowrap; color: inherit; }
  td.art .big { display: inline-block; vertical-align: middle; margin-right: 10px; }
  td.art .small { display: inline-block; vertical-align: middle; opacity: .85; }
  code { font: 12px/1.4 ui-monospace, Consolas, monospace; }
  kbd { font: 11px/1.4 ui-monospace, Consolas, monospace; padding: 1px 5px; border-radius: 4px;
        border: 1px solid color-mix(in srgb, currentColor 26%, transparent); }
  section { margin-top: 26px; }
  h2 { font-size: 14px; margin: 0 0 8px; }
</style>
</head>
<body>
<h1>KM 脑图 · 图标对照表（${Object.keys(tables.icons).length} 个图标）</h1>
<p class="lede">由 <code>node lib/km/build.mjs</code> 从 <code>lib/km/icons.js</code> 生成，请勿手改。
左列是 32px 放大图，右列是 16px 实际尺寸（侧栏里看到的就是这个大小）。</p>
<section>
  <h2>工具条与页签图标</h2>
  <table>
    <thead><tr><th>图形（32px / 16px）</th><th>键名</th><th>含义</th><th>所属</th><th>键位</th><th>绑定控件</th></tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>
</section>
<section>
  <h2>模板缩略图（外观 · 模板选择器）</h2>
  <table>
    <thead><tr><th>图形</th><th>键名</th><th>名称</th><th>所属</th><th>键位</th><th>绑定控件</th></tr></thead>
    <tbody>
${templateRows}
    </tbody>
  </table>
</section>
</body>
</html>
`
}

function buildEngine(sources, css) {
  const provenance = VENDOR.map(entry => ` *   - ${entry.pkg}@${entry.version} ${entry.dist} → vendor/${entry.file.split('/').pop()}
 *     ${entry.bytes} bytes, sha256 ${entry.sha256}`).join('\n')

  return `/*
 * KM mindmap engine — GENERATED by lib/km/build.mjs; do not edit by hand.
 *
 * Upstream code (unmodified, BSD-3-Clause; see THIRD-PARTY.md and vendor/LICENSE-*.txt):
${provenance}
 *   - kityminder-core@${CSS_PIN.version} ${CSS_PIN.dist} → vendor/kityminder.css
 *     ${CSS_PIN.bytes} bytes, sha256 ${CSS_PIN.sha256}
 *
 * What this file does — and does NOT do
 * -------------------------------------
 * Both dists are self-invoking IIFEs (\`!function(){ … }()\`). They are pasted
 * here byte for byte, banner comments included, and executed one after the
 * other INSIDE THE SAME function body. Nothing in them is rewritten: no eval,
 * no \`new Function\`, no injected \`<script>\`, no ESM \`import\`. That is the only
 * way to load them, because:
 *   · kity's dist publishes itself as a page global —
 *     its \`expose-kity\` module ends with \`c.exports = window.kity = _p.r(77)\`;
 *   · kityminder-core reads that global — its \`core/kity\` module is
 *     \`c.exports = window.kity\` and its \`expose-kityminder\` module ends with
 *     \`d.exports = window.kityminder = b.r(35)\`, i.e. it also writes a page global
 *     and takes NO Node-style \`module\`/\`exports\`/\`define\` branch.
 * ⇒ ORDER IS A HARD CONSTRAINT (kity first), and the two tails assign to
 *   \`window\`, not to a CommonJS export. Because there is no UMD/AMD branch to
 *   satisfy, no shim was added: the wrappers just run in the page's \`window\`
 *   and the result is read back from it. Their internal \`module.exports\` wording
 *   belongs to each dist's own mini module registry, not to Node.
 *
 * Other runtime facts worth knowing (see NOTES-M1a.md):
 *   · kity's class system calls \`eval(...)\` inside \`inherit()\` ⇒ loading the
 *     engine requires a CSP that permits eval; the DSH page ships no CSP header
 *     today, but a future restrictive CSP would break this engine.
 *   · this code must stay in SLOPPY mode: do not add "use strict" around it.
 *   · kityminder-core materializes \`window.ClipboardEvent\` / \`window.location\`
 *     at first module materialization, so it must run in a real page window.
 *
 * \`installKmEngine()\` is idempotent: the dists are executed once per page and
 * later calls return the existing \`window.kityminder\`.
 */

/** Provenance of the inlined engines, exposed for diagnostics. */
var KM_ENGINE_META = Object.freeze({
  license: 'BSD-3-Clause',
  kity: Object.freeze({ package: 'kity', version: '2.0.4', dist: 'dist/kity.min.js', bytes: ${VENDOR[0].bytes}, sha256: '${VENDOR[0].sha256}' }),
  kityminderCore: Object.freeze({ package: 'kityminder-core', version: '${VENDOR[1].version}', dist: 'dist/kityminder.core.min.js', bytes: ${VENDOR[1].bytes}, sha256: '${VENDOR[1].sha256}' }),
})

/**
 * Install the vendored KityMinder engine into the page, once.
 * @returns {object} \`window.kityminder\`, whose \`Minder\` constructor renders a map into a container.
 * @throws {Error} when the bundle runs outside a browser page or the dists did not publish their globals.
 */
function installKmEngine() {
  if (typeof window === 'undefined') throw new Error('the KityMinder engine needs a browser window')
  var installed = window.kityminder
  if (installed && typeof installed.Minder === 'function' && window.kity) return installed

  /* ===== BEGIN vendor/kity.js — byte-identical upstream kity@2.0.4 dist/kity.min.js ===== */
${inlineBody(sources[0])}  /* ===== END vendor/kity.js ===== */

  /* ===== BEGIN vendor/kityminder-core.js — byte-identical upstream kityminder-core@1.4.50 dist/kityminder.core.min.js ===== */
${inlineBody(sources[1])}  /* ===== END vendor/kityminder-core.js ===== */

  if (!window.kity) throw new Error('kity did not publish window.kity')
  if (!window.kityminder || typeof window.kityminder.Minder !== 'function') {
    throw new Error('kityminder-core did not publish window.kityminder.Minder')
  }
  return window.kityminder
}

/**
 * Upstream kityminder-core stylesheet, inlined as a string so the body component
 * can render it as a React \`<style>\` element (removed with the component).
 * FUNCTIONAL PARTS: \`.km-view\` (position: relative — without it every node is
 * misplaced) and \`.km-view .km-receiver\` (parks the hidden key input off-screen).
 */
var KM_CSS = ${JSON.stringify(css)}
`
}

function buildClient(engineSource, historySource, lifecycleSource, navCostSource, fsmSource, clipboardSource, transferSource, hotboxSource, canvasSource, inlineEditSource, iconsSource, navigatorSource, searchSource, selectSource, styleSource, toolbarSource, helpSource, bodySource, pluginSource) {
  return `/*
 * KM mindmap — Client bundle. GENERATED by lib/km/build.mjs; do not edit by hand.
 *
 * Sources concatenated into this single classic-script module (the loader gives
 * a DSH Client plugin exactly one entry script):
 *   lib/km/engine.js  — vendored kity + kityminder-core, inlined verbatim
 *   lib/km/history.js — undo/redo snapshot stack (design §6.1)
 *   lib/km/lifecycle.js   — listener/timer capture shim + real teardown (M1d)
 *   lib/km/nav-cost.js    — THE navigation cost model: one formula shared by the
 *                           ring menu and the canvas node arrows (M9, Q-004)
 *   lib/km/fsm.js         — FSM + state:: key router + drag gates + view keys (M2a)
 *   lib/km/clipboard.js   — document-level copy/cut/paste bridge (M2b, §8)
 *   lib/km/transfer.js    — import/export helpers: names, validation, outline, SVG snapshot (M4 §5)
 *   lib/km/hotbox.js      — ring menu: items, greying rules, geometry (M2b, §4.2)
 *   lib/km/canvas.js      — the blank-drag marquee made legible (M3a, F1)
 *   lib/km/inline-edit.js — overlay text editor (the core has none)
 *   lib/km/icons.js   — the hand-drawn SVG icon set (M5a, P2)
 *   lib/km/navigator.js   — the bottom-left strip: zoom rail, pan mode, centre,
 *                           mini-map (M7, chrome-inventory §B)
 *   lib/km/search.js      — the canvas search bar: matching, wrapping cursor,
 *                           the floating bar itself (M8)
 *   lib/km/select.js      — the selection family the core has no command for
 *                           (全选 / 反选 / 兄弟 / 同级 / 路径 / 子树; M8)
 *   lib/km/style.js       — node style: 字号/字体族/字色/背景色 ladders and the
 *                           theme-derived colour palette, plus 资源 list helpers
 *                           (M10; every field is one the engine itself renders)
 *   lib/km/Toolbar.js — self-written toolbar (design §5)
 *   lib/km/help.js    — shortcut help panel (design §2 / §3.2)
 *   lib/km/Body.js    — React document body for \`sidebar.right.tab.document\`
 *   lib/km/plugin.js  — documentPreviews + slot registrations
 *
 * The loader id equals the package name (\`dsh-km-mindmap\`), as the
 * browser module table requires. No "use strict": the inlined KityMinder dists
 * rely on sloppy-mode global semantics.
 */
window.__ModuleLoader__.load({
  id: '${packageName}',
  factory(require) {
    var React = require('react')

    /* ===== BEGIN lib/km/engine.js (generated) ===== */
${engineSource}
    /* ===== END lib/km/engine.js ===== */

    /* ===== BEGIN lib/km/history.js (authored) ===== */
${historySource}
    /* ===== END lib/km/history.js ===== */

    /* ===== BEGIN lib/km/lifecycle.js (authored) ===== */
${lifecycleSource}
    /* ===== END lib/km/lifecycle.js ===== */

    /* ===== BEGIN lib/km/nav-cost.js (authored) ===== */
${navCostSource}
    /* ===== END lib/km/nav-cost.js ===== */

    /* ===== BEGIN lib/km/fsm.js (authored) ===== */
${fsmSource}
    /* ===== END lib/km/fsm.js ===== */

    /* ===== BEGIN lib/km/clipboard.js (authored) ===== */
${clipboardSource}
    /* ===== END lib/km/clipboard.js ===== */

    /* ===== BEGIN lib/km/transfer.js (authored) ===== */
${transferSource}
    /* ===== END lib/km/transfer.js ===== */

    /* ===== BEGIN lib/km/hotbox.js (authored) ===== */
${hotboxSource}
    /* ===== END lib/km/hotbox.js ===== */

    /* ===== BEGIN lib/km/canvas.js (authored) ===== */
${canvasSource}
    /* ===== END lib/km/canvas.js ===== */

    /* ===== BEGIN lib/km/inline-edit.js (authored) ===== */
${inlineEditSource}
    /* ===== END lib/km/inline-edit.js ===== */

    /* ===== BEGIN lib/km/icons.js (authored) ===== */
${iconsSource}
    /* ===== END lib/km/icons.js ===== */

    /* ===== BEGIN lib/km/navigator.js (authored) ===== */
${navigatorSource}
    /* ===== END lib/km/navigator.js ===== */

    /* ===== BEGIN lib/km/search.js (authored) ===== */
${searchSource}
    /* ===== END lib/km/search.js ===== */

    /* ===== BEGIN lib/km/select.js (authored) ===== */
${selectSource}
    /* ===== END lib/km/select.js ===== */

    /* ===== BEGIN lib/km/style.js (authored) ===== */
${styleSource}
    /* ===== END lib/km/style.js ===== */

    /* ===== BEGIN lib/km/Toolbar.js (authored) ===== */
${toolbarSource}
    /* ===== END lib/km/Toolbar.js ===== */

    /* ===== BEGIN lib/km/help.js (authored) ===== */
${helpSource}
    /* ===== END lib/km/help.js ===== */

    /* ===== BEGIN lib/km/Body.js (authored) ===== */
${bodySource}
    /* ===== END lib/km/Body.js ===== */

    /* ===== BEGIN lib/km/plugin.js (authored) ===== */
${pluginSource}
    /* ===== END lib/km/plugin.js ===== */

    return createKmPlugin(React)
  },
})
`
}

const [kitySource, coreSource] = VENDOR.map(readPinned)
const cssSource = readPinned(CSS_PIN)

const enginePath = join(packageRoot, 'lib', 'km', 'engine.js')
const clientPath = join(packageRoot, 'lib', 'client.js')

const bodyText = readFileSync(join(packageRoot, 'lib', 'km', 'Body.js'), 'utf8')
const historyText = readFileSync(join(packageRoot, 'lib', 'km', 'history.js'), 'utf8')
const lifecycleText = readFileSync(join(packageRoot, 'lib', 'km', 'lifecycle.js'), 'utf8')
const navCostText = readFileSync(join(packageRoot, 'lib', 'km', 'nav-cost.js'), 'utf8')
const fsmText = readFileSync(join(packageRoot, 'lib', 'km', 'fsm.js'), 'utf8')
const clipboardText = readFileSync(join(packageRoot, 'lib', 'km', 'clipboard.js'), 'utf8')
const transferText = readFileSync(join(packageRoot, 'lib', 'km', 'transfer.js'), 'utf8')
const hotboxText = readFileSync(join(packageRoot, 'lib', 'km', 'hotbox.js'), 'utf8')
const canvasText = readFileSync(join(packageRoot, 'lib', 'km', 'canvas.js'), 'utf8')
const inlineEditText = readFileSync(join(packageRoot, 'lib', 'km', 'inline-edit.js'), 'utf8')
const iconsText = readFileSync(join(packageRoot, 'lib', 'km', 'icons.js'), 'utf8')
const navigatorText = readFileSync(join(packageRoot, 'lib', 'km', 'navigator.js'), 'utf8')
const searchText = readFileSync(join(packageRoot, 'lib', 'km', 'search.js'), 'utf8')
const selectText = readFileSync(join(packageRoot, 'lib', 'km', 'select.js'), 'utf8')
const styleText = readFileSync(join(packageRoot, 'lib', 'km', 'style.js'), 'utf8')
const toolbarText = readFileSync(join(packageRoot, 'lib', 'km', 'Toolbar.js'), 'utf8')
const helpText = readFileSync(join(packageRoot, 'lib', 'km', 'help.js'), 'utf8')
const pluginText = readFileSync(join(packageRoot, 'lib', 'km', 'plugin.js'), 'utf8')

/*
 * M6 ICON GATE — run before the style gate and before anything is written.
 * See the header of `auditIconCallSites` for why a source grep is not enough.
 */
const iconTables = loadTables({
  'lib/km/icons.js': iconsText,
  'lib/km/Toolbar.js': toolbarText,
  'lib/km/plugin.js': pluginText,
})
const iconAudit = auditIconCallSites([
  ['lib/km/Toolbar.js', toolbarText],
  ['lib/km/navigator.js', navigatorText],
  ['lib/km/search.js', searchText],
], iconTables.icons)
const iconViolations = iconAudit.violations.concat(auditIconTables(iconTables, iconAudit.calls, iconTables.icons))
if (iconViolations.length > 0) {
  console.error(`[km-mindmap] ICON GATE FAILED (${iconViolations.length} violation(s)); nothing written:`)
  for (const violation of iconViolations) console.error(`  - ${violation}`)
  process.exitCode = 1
  throw new Error(`icon gate failed: ${iconViolations.length} violation(s)`)
}

/*
 * Gate first, write second: a token/colour violation must abort the build
 * before lib/client.js is replaced, so the last good bundle stays on disk.
 */
const styledSources = STYLED_SOURCES.map(file => [file, readFileSync(join(packageRoot, file), 'utf8')])
const cssConstants = styledSources.flatMap(([file, text]) => cssConstantsOf(file, text))
const styleViolations = lintStyles(cssConstants, styledSources)
if (styleViolations.length > 0) {
  console.error(`[km-mindmap] STYLE GATE FAILED (${styleViolations.length} violation(s)); nothing written:`)
  for (const violation of styleViolations) console.error(`  - ${violation}`)
  process.exitCode = 1
  throw new Error(`style gate failed: ${styleViolations.length} violation(s)`)
}

const engineText = buildEngine([kitySource, coreSource], cssSource)
writeFileSync(enginePath, engineText, 'utf8')

// Authored sources are checked out with the platform line ending (CRLF on
// Windows). The generated bundle is a `-text` drop-in artifact, so normalize
// it to LF: builds on every platform must produce the same bytes, and the
// pinned vendor bodies concatenated above are already LF.
const clientText = buildClient(engineText, historyText, lifecycleText, navCostText, fsmText, clipboardText, transferText, hotboxText, canvasText, inlineEditText, iconsText, navigatorText, searchText, selectText, styleText, toolbarText, helpText, bodyText, pluginText).replace(/\r\n/g, '\n')
writeFileSync(clientPath, clientText, 'utf8')

/*
 * The icon sheet is generated from the SAME tables the runtime renders, so a
 * new glyph (or a renamed key) can never leave the documentation stale.
 */
const sheetPath = join(packageRoot, 'docs', 'icon-sheet.html')
writeFileSync(sheetPath, buildIconSheet(iconTables, iconAudit.calls), 'utf8')

const report = [
  ['lib/km/engine.js', engineText],
  ['lib/km/history.js', historyText],
  ['lib/km/lifecycle.js', lifecycleText],
  ['lib/km/fsm.js', fsmText],
['lib/km/clipboard.js', clipboardText],
['lib/km/transfer.js', transferText],
['lib/km/hotbox.js', hotboxText],
  ['lib/km/canvas.js', canvasText],
  ['lib/km/inline-edit.js', inlineEditText],
  ['lib/km/icons.js', iconsText],
  ['lib/km/navigator.js', navigatorText],
  ['lib/km/style.js', styleText],
  ['lib/km/Toolbar.js', toolbarText],
  ['lib/km/help.js', helpText],
  ['lib/km/Body.js', bodyText],
  ['lib/km/plugin.js', pluginText],
  ['lib/client.js', clientText],
  ['docs/icon-sheet.html', readFileSync(sheetPath, 'utf8')],
].map(([name, text]) => `  ${name.padEnd(22)} ${String(Buffer.byteLength(text, 'utf8')).padStart(7)} bytes`)
console.log(`[km-mindmap] style gate: ${cssConstants.length} CSS constant(s), ${[...CSS_TOKEN_ALLOWLIST].length} allowed tokens, 0 violations`)
console.log(`[km-mindmap] icon gate: ${Object.keys(iconTables.icons).length} icon(s), ` +
  `${iconAudit.calls.length} control(s) checked, ` +
  `${iconAudit.calls.filter((call) => call.icon !== '').length} with an icon, 0 violations`)
console.log(`[km-mindmap] built:\n${report.join('\n')}`)
