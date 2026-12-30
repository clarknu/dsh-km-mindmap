/*
 * KM mindmap icon set — authored source, concatenated into lib/client.js by
 * lib/km/build.mjs (before ./Toolbar.js, which is the only consumer).
 *
 * WHAT THIS IS
 * ------------
 * One table of hand-drawn, semantic inline SVG icons, and one tiny renderer.
 * Nothing is downloaded, imported or fonted: the bundle must work offline and
 * inside the host page's CSP, so every icon is a `viewBox="0 0 16 16"` SVG
 * whose paint is `currentColor`. The DSH theme therefore colours them, and they
 * stay legible in both light and dark without a second palette.
 *
 * WHY NOT THE SITE'S SPRITE
 * -------------------------
 * naotu.baidu.com draws its toolbar from `images/icons.png` (a 25×2000 sprite)
 * and `images/{iconpriority,iconprogress,template}.png`. Those are the site's
 * bytes under the site's licence; this plugin does not copy them (see
 * .pipeline/design/Q-004/chrome-inventory.md §A.6 for the evidence and
 * NOTES-M5a.md §2 for the deliberate deviations). Each icon below was drawn to
 * carry the SAME MEANING as the sprite cell the inventory names, in our own
 * geometry, so a user who knows the site recognises every button.
 *
 * DRAWING RULES
 * -------------
 *   · 16×16 viewBox, drawn inside a 1.4-unit stroke on the 1…15 grid;
 *   · stroke = currentColor, fill = none unless the cell means "solid";
 *   · filled shapes state `fill:'currentColor', stroke:'none'` explicitly;
 *   · dashed shapes use `strokeDasharray` (the sprite's "future/branch" cue);
 *   · no <image>, no <use href> to an external file, no <foreignObject>.
 *
 * A cell is `[tag, attrs]` or `[tag, attrs, textContent]`; `text` cells exist
 * for the three letterforms the site draws as letters (B / I / A) and for the
 * "?" of the help button — real glyphs, no font binary shipped.
 */

/** Fallback cell: a dot, so a typo in an icon name is visible but harmless. */
var KM_ICON_FALLBACK = 'dot'

/*
 * M6 — WHY THE ROOT SVG CARRIES ITS OWN PAINT AND ITS OWN SIZE
 * -----------------------------------------------------------
 * The children already paint themselves; a root-level `fill`/`stroke` is the
 * second line of defence for the failure mode "the host resets `svg` paint":
 * with `fill:none` + `stroke:currentColor` ON THE ROOT, a child that only says
 * `d="…"` still draws. The size is stated twice (attributes for the pre-CSS
 * case, inline style for the CSS cascade) because a host rule such as
 * `svg{width:100%}` or a flex parent with `min-width:0` is enough to collapse an
 * attribute-sized icon to zero width — which is exactly what "全是文字" looks
 * like on screen: an icon slot that occupanies 0px.
 * `overflow:visible` keeps stroke bleed at the 1…15 grid from being clipped by
 * the 16-unit viewport (default `overflow` on a root `<svg>` is `hidden`).
 */

/**
 * Icon table. Keys are the semantic names used by ./Toolbar.js `data-km-icon`.
 * The comment on each entry names the inventory cell it equals (§A.6 offset or
 * the directive whose control it decorates).
 */
var KM_ICONS = {
  // ---- 思路 pane ---------------------------------------------------------
  /** §A.6 `-1240` · 撤销: left-curving arrow. */
  undo: [
    ['path', { d: 'M6.2 3.6 2.8 7l3.4 3.4' }],
    ['path', { d: 'M2.8 7h6.4a3.3 3.3 0 0 1 0 6.6H6.6' }],
  ],
  /** §A.6 `-1220` · 重做: right-curving arrow. */
  redo: [
    ['path', { d: 'M9.8 3.6 13.2 7l-3.4 3.4' }],
    ['path', { d: 'M13.2 7H6.8a3.3 3.3 0 0 0 0 6.6h2.6' }],
  ],
  /** §A.6 `0` · 插入下级主题: solid block, dashed guide, second solid block. */
  'append-child': [
    ['rect', { x: 2.2, y: 2.2, width: 5.2, height: 5.2, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M4.8 7.6V9H9', strokeDasharray: '1.5 1.5' }],
    ['rect', { x: 9, y: 9, width: 4.8, height: 4.8, fill: 'currentColor', stroke: 'none' }],
  ],
  /** §A.6 `-40` · 插入上级主题: dashed block above, solid block below, wire. */
  'append-parent': [
    ['rect', { x: 5.2, y: 1.6, width: 5.6, height: 4.4, strokeDasharray: '1.6 1.6' }],
    ['path', { d: 'M8 6.2v3.2' }],
    ['rect', { x: 5.2, y: 9.4, width: 5.6, height: 4.6, fill: 'currentColor', stroke: 'none' }],
  ],
  /** §A.6 `-20` · 插入同级主题: one solid block above three dashed blocks. */
  'append-sibling': [
    ['rect', { x: 5.4, y: 1.6, width: 5.2, height: 4.2, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M8 5.8V8.6M2.6 8.6h10.8', strokeDasharray: '1.6 1.6' }],
    ['rect', { x: 1.4, y: 9.4, width: 3.9, height: 4.4, strokeDasharray: '1.6 1.6' }],
    ['rect', { x: 6.05, y: 9.4, width: 3.9, height: 4.4, strokeDasharray: '1.6 1.6' }],
    ['rect', { x: 10.7, y: 9.4, width: 3.9, height: 4.4, strokeDasharray: '1.6 1.6' }],
  ],
  /** §A.6 `-280` · 上移: solid upward arrow. */
  'arrange-up': [
    ['path', { d: 'M8 2.4 12.4 8.2H9.4v5.4H6.6V8.2H3.6z', fill: 'currentColor', stroke: 'none' }],
  ],
  /** §A.6 `-300` · 下移: solid downward arrow. */
  'arrange-down': [
    ['path', { d: 'M8 13.6 3.6 7.8h3V2.4h2.8v5.4h3z', fill: 'currentColor', stroke: 'none' }],
  ],
  /** §A.6 `-60` · 编辑: frame plus a slanted pencil. */
  edit: [
    ['rect', { x: 1.8, y: 4.2, width: 8.6, height: 9.4, rx: 1 }],
    ['path', { d: 'M11.4 2.2 13 3.8 7.6 9.2 5.2 9.9 5.9 7.5z' }],
  ],
  /** §A.6 `-80` · 移除: bin with lid and handle. */
  remove: [
    ['path', { d: 'M2.6 4.4h10.8' }],
    ['path', { d: 'M6.2 4.4V2.9h3.6v1.5' }],
    ['path', { d: 'M4.2 4.6 4.9 13.2h6.2l.7-8.6' }],
    ['path', { d: 'M6.7 6.8v4.2M9.3 6.8v4.2' }],
  ],
  /** §A.6 `-100` · 链接: two interlocking rings. */
  hyperlink: [
    ['path', { d: 'M6.6 5.2H5.2a2.8 2.8 0 0 0 0 5.6h1.4' }],
    ['path', { d: 'M9.4 10.8h1.4a2.8 2.8 0 0 0 0-5.6H9.4' }],
    ['path', { d: 'M6.2 8h3.6' }],
  ],
  /** §A.6 `-125` · 图片: frame, mountain, sun. */
  image: [
    ['rect', { x: 1.8, y: 3, width: 12.4, height: 10, rx: 1 }],
    ['circle', { cx: 5.6, cy: 6.2, r: 1.15, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M2.6 12.2 6.2 8l2.4 2.6 1.9-2 3.1 3.6' }],
  ],
  /** §A.6 `-1150` · 备注: ruled document page. */
  note: [
    ['path', { d: 'M4 1.9h5.6L12 4.3v9.8H4z' }],
    ['path', { d: 'M9.4 1.9v2.5H12' }],
    ['path', { d: 'M6 8.2h4M6 10.6h4' }],
  ],
  /** `iconpriority.png` · 优先级: rounded badge with an italic digit. */
  priority: [
    ['rect', { x: 3, y: 3, width: 10, height: 10, rx: 2.2 }],
    ['path', { d: 'M7.2 6.5 8.8 5.5v5' }],
  ],
  /** `iconprogress.png` · 进度: ring with a filled sector. */
  progress: [
    ['circle', { cx: 8, cy: 8, r: 5.4 }],
    ['path', { d: 'M8 8V2.6A5.4 5.4 0 0 1 13.4 8z', fill: 'currentColor', stroke: 'none' }],
  ],
  /** resourceEditor · 资源: tag with an eyelet. */
  resource: [
    ['path', { d: 'M7.6 2.2 13.8 8.4 8.4 13.8 2.2 7.6V2.2z' }],
    ['circle', { cx: 4.9, cy: 4.9, r: 1.1, fill: 'currentColor', stroke: 'none' }],
  ],

  // ---- 外观 pane ---------------------------------------------------------
  /** `template.png` default cell · 模板: centre spine with branches. */
  template: [
    ['path', { d: 'M8 1.9v12.2' }],
    ['path', { d: 'M8 4.6H4.4M8 8H4.4M8 11.4H4.4M8 4.6h3.6M8 11.4h3.6' }],
    ['rect', { x: 1.4, y: 3.9, width: 2.9, height: 1.5, fill: 'currentColor', stroke: 'none' }],
    ['rect', { x: 11.7, y: 3.9, width: 2.9, height: 1.5, fill: 'currentColor', stroke: 'none' }],
    ['rect', { x: 1.4, y: 10.7, width: 2.9, height: 1.5, fill: 'currentColor', stroke: 'none' }],
    ['rect', { x: 11.7, y: 10.7, width: 2.9, height: 1.5, fill: 'currentColor', stroke: 'none' }],
  ],
  /** themeList · 皮肤: coloured capsule with a root-colour dot. */
  theme: [
    ['rect', { x: 1.8, y: 4.6, width: 12.4, height: 6.8, rx: 3.4 }],
    ['circle', { cx: 4.9, cy: 8, r: 1.2, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M8.2 8h5.2' }],
  ],
  /** §A.6 `-150` · 整理布局: solid frame, dashed frame, corner arrow. */
  resetlayout: [
    ['rect', { x: 1.6, y: 5.6, width: 6.8, height: 6, rx: 1 }],
    ['rect', { x: 7, y: 2, width: 7, height: 6, rx: 1, strokeDasharray: '1.6 1.6' }],
    ['path', { d: 'M11.4 9.6 13.4 11.6 11.4 13.6' }],
  ],
  /** §A.6 `-175` · 清除样式: brush over a baseline. */
  clearstyle: [
    ['path', { d: 'M10.8 2.4 7.8 5.4' }],
    ['path', { d: 'M8.6 4.4 11.2 7 8 10.2 5.4 7.6z' }],
    ['path', { d: 'M2.4 13.2h11.2' }],
  ],
  /** §A.6 `-200` · 复制样式: palette with pigment dots. */
  copystyle: [
    ['path', { d: 'M8 1.9a6.1 6.1 0 0 0 0 12.2c1.1 0 1.5-.8 1.5-1.5 0-.9-.7-1.3-.7-2 0-.8.6-1.3 1.4-1.3h1.2a2.7 2.7 0 0 0 2.7-2.7C14.1 3.9 11.4 1.9 8 1.9z' }],
    ['circle', { cx: 5.2, cy: 6, r: 1, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 8.6, cy: 4.9, r: 1, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 4.6, cy: 9.4, r: 1, fill: 'currentColor', stroke: 'none' }],
  ],
  /** §A.6 `-220` · 粘贴样式: paint roller. */
  pastestyle: [
    ['rect', { x: 1.8, y: 2.6, width: 7.2, height: 3.4, rx: 0.8 }],
    ['path', { d: 'M9 4.3h4.4v3.6H8.4' }],
    ['path', { d: 'M10.6 7.9v3.2' }],
    ['rect', { x: 9.8, y: 11.1, width: 1.7, height: 2.7, rx: 0.4 }],
  ],
  /** fontOperator · 字体族: two letterforms (small above large). */
  fontfamily: [
    ['text', { x: 7.4, y: 10.4, textAnchor: 'middle', fontSize: 9.5, fontWeight: 700, fill: 'currentColor', stroke: 'none' }, 'A'],
    ['text', { x: 12.2, y: 13.4, textAnchor: 'middle', fontSize: 6.5, fontWeight: 700, fill: 'currentColor', stroke: 'none' }, 'a'],
  ],
  /** fontOperator · 字号: one letterform being scaled. */
  fontsize: [
    ['text', { x: 6.2, y: 12.4, textAnchor: 'middle', fontSize: 11, fontWeight: 700, fill: 'currentColor', stroke: 'none' }, 'A'],
    ['path', { d: 'M11.4 3.2v9.4M9.4 5.2 11.4 3.2l2 2' }],
  ],
  /** §A.6 `-240` · 加粗: the letter B. */
  bold: [
    ['text', { x: 8, y: 12.4, textAnchor: 'middle', fontSize: 11.5, fontWeight: 700, fill: 'currentColor', stroke: 'none' }, 'B'],
  ],
  /** §A.6 `-260` · 斜体: a slanted letter I. */
  italic: [
    ['text', { x: 8, y: 12.4, textAnchor: 'middle', fontSize: 11.5, fontWeight: 700, fontStyle: 'italic', fill: 'currentColor', stroke: 'none' }, 'I'],
  ],
  /** fontOperator · 字体颜色: letter A with a colour bar underneath. */
  forecolor: [
    ['text', { x: 8, y: 10.2, textAnchor: 'middle', fontSize: 10.5, fontWeight: 700, fill: 'currentColor', stroke: 'none' }, 'A'],
    ['rect', { x: 3, y: 12, width: 10, height: 1.8, fill: 'currentColor', stroke: 'none' }],
  ],
  /** §A.6 `-1260` · 背景色: solid fill block. */
  background: [
    ['rect', { x: 2.2, y: 3, width: 11.6, height: 10, rx: 1.4, fill: 'currentColor', stroke: 'none' }],
    ['rect', { x: 4.6, y: 5.4, width: 6.8, height: 5.2, rx: 1 }],
  ],

  // ---- 视图 pane ---------------------------------------------------------
  /** §A.6 `-995` · 展开到叶子: stack of blocks. */
  'expand-level': [
    ['rect', { x: 1.8, y: 2.4, width: 12.4, height: 2.8, rx: 1 }],
    ['rect', { x: 3.4, y: 6.6, width: 9.2, height: 2.6, rx: 1 }],
    ['rect', { x: 5, y: 10.6, width: 5.6, height: 2.6, rx: 1 }],
  ],
  /*
   * 展开全部 / 全部折叠: the site reuses the SAME stacked-blocks cell (`-995`)
   * for its single 展开 button, so a second identical glyph beside it would be
   * unreadable at 16px. Two chevrons (down = spread, up = gather) carry the
   * "all" direction instead. Recorded deviation: NOTES-M6.md §1.
   */
  'expand-all': [
    ['path', { d: 'M3.4 3.4 8 8l4.6-4.6' }],
    ['path', { d: 'M3.4 8.6 8 13.2l4.6-4.6' }],
  ],
  'collapse-all': [
    ['path', { d: 'M3.4 12.6 8 8l4.6 4.6' }],
    ['path', { d: 'M3.4 7.4 8 2.8l4.6 4.6' }],
  ],
  /** expandLevel · 折叠: the same stack with an upward chevron. */
  'collapse-level': [
    ['rect', { x: 1.6, y: 2.4, width: 9, height: 2.8, rx: 1 }],
    ['rect', { x: 1.6, y: 7, width: 9, height: 2.8, rx: 1 }],
    ['path', { d: 'M11.2 13.4 13.2 11.4 15.2 13.4' }],
  ],
  /** §A.6 `-1175` · 全选: dashed selection box with a pointer. */
  'select-all': [
    ['rect', { x: 1.8, y: 1.8, width: 12.4, height: 9.6, rx: 1, strokeDasharray: '2 2' }],
    ['path', { d: 'M7.4 7 12.6 9.2 10.2 10 9.2 12.4z', fill: 'currentColor', stroke: 'none' }],
  ],
  /** §A.6 `-345` · 搜索: magnifier. */
  search: [
    ['circle', { cx: 6.8, cy: 6.8, r: 4.4 }],
    ['path', { d: 'M10.2 10.2 13.6 13.6' }],
  ],
  /** §A.6 `-730` · 放大: ring with a plus. */
  'zoom-in': [
    ['circle', { cx: 8, cy: 8, r: 5.8 }],
    ['path', { d: 'M8 5.4v5.2M5.4 8h5.2' }],
  ],
  /** §A.6 `-750` · 缩小: ring with a minus. */
  'zoom-out': [
    ['circle', { cx: 8, cy: 8, r: 5.8 }],
    ['path', { d: 'M5.4 8h5.2' }],
  ],
  /** §A.6 `-770` · 允许拖拽: four-way arrow cross. */
  hand: [
    ['path', { d: 'M8 2.2v11.6M2.2 8h11.6' }],
    ['path', { d: 'M6.5 3.7 8 2.2l1.5 1.5M6.5 12.3 8 13.8l1.5-1.5M3.7 6.5 2.2 8l1.5 1.5M12.3 6.5 13.8 8l-1.5 1.5' }],
  ],
  /** §A.6 `-870` · 定位根节点: viewfinder ring with corner ticks. */
  camera: [
    ['circle', { cx: 8, cy: 8, r: 2.6 }],
    ['path', { d: 'M2 5.6V2h3.6M14 5.6V2h-3.6M2 10.4V14h3.6M14 10.4V14h-3.6' }],
  ],
  /**
   * §A.6 `-845` · 导航器（鹰眼）: the site draws a white eye. Ours is a framed
   * MINI-MAP with a dashed viewport rectangle, because that is what the control
   * opens (a 140×120 thumbnail), and because an eye is already the 视图 tab's
   * glyph — two identical pictures for two different controls is exactly the
   * ambiguity the icon set exists to avoid.
   */
  navigator: [
    ['rect', { x: 1.6, y: 3, width: 12.8, height: 10, rx: 1.6 }],
    ['rect', { x: 4.2, y: 5.4, width: 5.2, height: 4, rx: 0.8, strokeDasharray: '1.6 1.4' }],
    ['circle', { cx: 11.8, cy: 6.2, r: 0.9, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 11.4, cy: 9.8, r: 0.9, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M7 9.8h4.4' }],
  ],

  // ---- 常驻 actions (host semantics: the site puts these in its file menu) --
  /** 保存: floppy. */
  save: [
    ['path', { d: 'M2.6 3.8a1.2 1.2 0 0 1 1.2-1.2h7.4l2.2 2.2v7.4a1.2 1.2 0 0 1-1.2 1.2H3.8a1.2 1.2 0 0 1-1.2-1.2z' }],
    ['path', { d: 'M5.4 2.6h4.2v3.2H5.4z' }],
    ['path', { d: 'M4.8 13.4v-3.8h6.4v3.8' }],
  ],
  /** 重新载入: circular arrow. */
  reload: [
    ['path', { d: 'M13.2 8a5.2 5.2 0 1 1-1.7-3.8' }],
    ['path', { d: 'M13.4 2.6v3.2h-3.2' }],
  ],
  /** 导出: tray plus a downward arrow. */
  download: [
    ['path', { d: 'M2.6 9.8v2.4a1.2 1.2 0 0 0 1.2 1.2h8.4a1.2 1.2 0 0 0 1.2-1.2V9.8' }],
    ['path', { d: 'M8 1.9v6.4' }],
    ['path', { d: 'M5.4 5.9 8 8.5l2.6-2.6' }],
  ],
  /** 导入: tray plus an upward arrow. */
  upload: [
    ['path', { d: 'M2.6 9.8v2.4a1.2 1.2 0 0 0 1.2 1.2h8.4a1.2 1.2 0 0 0 1.2-1.2V9.8' }],
    ['path', { d: 'M8 8.8V2.4' }],
    ['path', { d: 'M5.4 5 8 2.4 10.6 5' }],
  ],
  /** 导出大纲: bulleted lines. */
  outline: [
    ['circle', { cx: 2.6, cy: 3.6, r: 0.9, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 2.6, cy: 8, r: 0.9, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 2.6, cy: 12.4, r: 0.9, fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M5.4 3.6h8M5.4 8h8M5.4 12.4h8' }],
  ],
  /** 快捷键: circled question mark. */
  help: [
    ['circle', { cx: 8, cy: 8, r: 6.1 }],
    ['text', { x: 8, y: 11.6, textAnchor: 'middle', fontSize: 9, fontWeight: 700, fill: 'currentColor', stroke: 'none' }, '?'],
  ],
  /** Fallback cell (never used unless an icon name is misspelled). */
  dot: [
    ['circle', { cx: 8, cy: 8, r: 2.2, fill: 'currentColor', stroke: 'none' }],
  ],

  // ---- the search bar's three buttons (M8) --------------------------------
  /*
   * The reference's search box is `glyphicon-chevron-up` / `-down` / `-remove`
   * (`ui/directive/searchBox/searchBox.html`, chrome-inventory §A.3). These are
   * drawn as chevrons rather than full arrows so they never read as 上移/下移
   * (those two already own solid arrows) and never as 删除 (`remove` is a bin).
   */
  'chevron-up': [
    ['path', { d: 'M3.4 10.2 8 5.4l4.6 4.8' }],
  ],
  'chevron-down': [
    ['path', { d: 'M3.4 5.8 8 10.6l4.6-4.8' }],
  ],
  /** 关闭: an X, not a bin — closing the bar deletes nothing. */
  close: [
    ['path', { d: 'M4 4l8 8M12 4l-8 8' }],
  ],

  // ---- the three top tabs (M6: the one surface that really was text-only) ---
  /** 思路页签: a light bulb. */
  'tab-idea': [
    ['path', { d: 'M8 1.9a4.3 4.3 0 0 1 2.6 7.7c-.5.4-.8.9-.8 1.5v.4H6.2v-.4c0-.6-.3-1.1-.8-1.5A4.3 4.3 0 0 1 8 1.9z' }],
    ['path', { d: 'M6.4 13.2h3.2M7.1 14.6h1.8' }],
  ],
  /** 外观页签: a paint drop (the site's theme picker is a colour capsule). */
  'tab-appearance': [
    ['path', { d: 'M8 1.9c2.6 3.1 4.2 5.2 4.2 7.3a4.2 4.2 0 0 1-8.4 0c0-2.1 1.6-4.2 4.2-7.3z' }],
    ['path', { d: 'M6.1 9.6a2 2 0 0 0 2 2' }],
  ],
  /** 视图页签: an eye. */
  'tab-view': [
    ['path', { d: 'M1.6 8S4.2 3.2 8 3.2 14.4 8 14.4 8 11.8 12.8 8 12.8 1.6 8 1.6 8z' }],
    ['circle', { cx: 8, cy: 8, r: 2.1 }],
  ],
}

/**
 * Copy + key binding for every icon, so `docs/icon-sheet.html` and any future
 * tooltip read ONE table instead of a hand-maintained second list.
 *
 * Shape: `{ label, keys, pane }` where `label` is a `KM_DICT` key (never a
 * Chinese literal — ./plugin.js owns copy), `keys` is the keyboard binding or
 * `''`, and `pane` is the dictionary key of the tab the control lives in.
 */
var KM_ICON_META = {
  undo: { label: 'icon.undo', keys: 'Ctrl+Z', pane: 'tab.idea' },
  redo: { label: 'icon.redo', keys: 'Ctrl+Y', pane: 'tab.idea' },
  'append-child': { label: 'icon.appendChild', keys: 'Tab', pane: 'tab.idea' },
  'append-parent': { label: 'icon.appendParent', keys: 'Shift+Tab', pane: 'tab.idea' },
  'append-sibling': { label: 'icon.appendSibling', keys: 'Enter', pane: 'tab.idea' },
  'arrange-up': { label: 'icon.arrangeUp', keys: 'Alt+\u2191', pane: 'tab.idea' },
  'arrange-down': { label: 'icon.arrangeDown', keys: 'Alt+\u2193', pane: 'tab.idea' },
  edit: { label: 'icon.edit', keys: 'F2', pane: 'tab.idea' },
  remove: { label: 'icon.remove', keys: 'Delete', pane: 'tab.idea' },
  hyperlink: { label: 'icon.hyperlink', keys: '', pane: 'tab.idea' },
  image: { label: 'icon.image', keys: '', pane: 'tab.idea' },
  note: { label: 'icon.note', keys: '', pane: 'tab.idea' },
  priority: { label: 'icon.priority', keys: '', pane: 'tab.idea' },
  progress: { label: 'icon.progress', keys: '', pane: 'tab.idea' },
  resource: { label: 'icon.resource', keys: '', pane: 'tab.idea' },
  template: { label: 'icon.template', keys: '', pane: 'tab.appearence' },
  theme: { label: 'icon.theme', keys: '', pane: 'tab.appearence' },
  resetlayout: { label: 'icon.resetlayout', keys: '', pane: 'tab.appearence' },
  clearstyle: { label: 'icon.clearstyle', keys: '', pane: 'tab.appearence' },
  copystyle: { label: 'icon.copystyle', keys: '', pane: 'tab.appearence' },
  pastestyle: { label: 'icon.pastestyle', keys: '', pane: 'tab.appearence' },
  fontfamily: { label: 'icon.fontfamily', keys: '', pane: 'tab.appearence' },
  fontsize: { label: 'icon.fontsize', keys: '', pane: 'tab.appearence' },
  bold: { label: 'icon.bold', keys: 'Ctrl+B', pane: 'tab.appearence' },
  italic: { label: 'icon.italic', keys: 'Ctrl+I', pane: 'tab.appearence' },
  forecolor: { label: 'icon.forecolor', keys: '', pane: 'tab.appearence' },
  background: { label: 'icon.background', keys: '', pane: 'tab.appearence' },
  'expand-level': { label: 'icon.expandLevel', keys: 'Alt+`', pane: 'tab.view' },
  'collapse-level': { label: 'icon.collapseLevel', keys: 'Alt+`', pane: 'tab.view' },
  'expand-all': { label: 'icon.expandAll', keys: 'Alt+`', pane: 'tab.view' },
  'collapse-all': { label: 'icon.collapseAll', keys: '', pane: 'tab.view' },
  'select-all': { label: 'icon.selectAll', keys: 'Ctrl+A', pane: 'tab.view' },
  search: { label: 'icon.search', keys: '', pane: 'tab.view' },
  'zoom-in': { label: 'icon.zoomIn', keys: 'Ctrl+=', pane: 'tab.view' },
  'zoom-out': { label: 'icon.zoomOut', keys: 'Ctrl+-', pane: 'tab.view' },
  hand: { label: 'icon.hand', keys: 'Alt+drag', pane: 'tab.view' },
  camera: { label: 'icon.camera', keys: 'Ctrl+Enter', pane: 'tab.view' },
  navigator: { label: 'icon.navigator', keys: '', pane: 'tab.view' },
  save: { label: 'icon.save', keys: 'Ctrl+S', pane: 'tab.label' },
  reload: { label: 'icon.reload', keys: '', pane: 'tab.idea' },
  download: { label: 'icon.download', keys: 'Ctrl+Shift+S', pane: 'tab.idea' },
  upload: { label: 'icon.upload', keys: 'Ctrl+O', pane: 'tab.idea' },
  outline: { label: 'icon.outline', keys: '', pane: 'tab.idea' },
  help: { label: 'icon.help', keys: 'Ctrl+/', pane: 'tab.label' },
  dot: { label: 'icon.dot', keys: '', pane: 'tab.label' },
  'tab-idea': { label: 'icon.tabIdea', keys: '', pane: 'tab.label' },
  'tab-appearance': { label: 'icon.tabAppearance', keys: '', pane: 'tab.label' },
  'tab-view': { label: 'icon.tabView', keys: '', pane: 'tab.label' },
  // M8: the search bar's own controls (they live on the canvas, not in a pane).
  'chevron-up': { label: 'icon.chevronUp', keys: 'Shift+Enter', pane: 'tab.view' },
  'chevron-down': { label: 'icon.chevronDown', keys: 'Enter', pane: 'tab.view' },
  close: { label: 'icon.close', keys: 'Esc', pane: 'tab.view' },
}

/**
 * The paint defaults every cell starts from. `currentColor` is the whole point:
 * one icon file serves both themes, and the host may recolour it at will.
 */
var KM_ICON_DEFAULTS = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
}

/*
 * ------------------------------------------------------------------ self-check
 * "The button is there but the picture is not" is the one M5a defect class that
 * no source-level assertion can see: the `<svg>` can exist, carry the right
 * name, and still be 0px wide in the host. These helpers measure the real box
 * after paint — and only when somebody asked for it, because a plugin must not
 * write to the user's console uninvited.
 *
 * Turn it on with any one of:
 *   · `data-km-debug="true"` on <html> (devtools: document.documentElement.setAttribute(…))
 *   · `?km-debug=1` in the page URL
 *   · `localStorage['km-mindmap-debug'] = '1'`
 */
var KM_ICON_AUDIT_SEEN = {}

/** @returns {boolean} whether the icon self-check should run in this page. */
function kmDebugEnabled() {
  try {
    if (typeof document !== 'undefined' && document && document.documentElement &&
      document.documentElement.hasAttribute('data-km-debug')) return true
    if (typeof window !== 'undefined' && window) {
      var search = window.location && window.location.search ? String(window.location.search) : ''
      if (/(?:^|[?&])km-debug=1(?:&|$)/.test(search)) return true
      if (window.localStorage && window.localStorage.getItem('km-mindmap-debug') === '1') return true
    }
  } catch (error) {
    // A sandboxed frame can throw on `localStorage`; "off" is the safe answer.
  }
  return false
}

/** @returns {boolean} true when THIS root opted in (root attribute or the page). */
function kmIconAuditEnabled(root) {
  if (root && typeof root.getAttribute === 'function' && root.getAttribute('data-km-debug') === 'true') return true
  return kmDebugEnabled()
}

/**
 * Measure every icon under `root` once per `signature` and warn about the three
 * failures that matter: no icon at all, an icon that occupies no space, and a
 * command button that has no icon child.
 *
 * @param {Element} root - the toolbar root.
 * @param {string} signature - `tab:folded|open`, the state being measured.
 * @returns {object|null} the report, or null when it was skipped.
 */
function kmIconAudit(root, signature) {
  if (KM_ICON_AUDIT_SEEN[signature]) return null
  var paint = typeof window !== 'undefined' && window && typeof window.requestAnimationFrame === 'function'
    ? window.requestAnimationFrame
    : function (run) { return setTimeout(run, 16) }
  paint(function () {
    if (KM_ICON_AUDIT_SEEN[signature]) return
    var report = kmIconAuditReport(root, signature)
    if (!report) return
    KM_ICON_AUDIT_SEEN[signature] = true
    var warn = typeof console !== 'undefined' && console && console.warn
    if (!warn) return
    console.warn('[km-mindmap] icon self-check failed for ' + signature, report)
  })
  return null
}

/**
 * The pure half of the self-check (no timers): count icons, find zero-sized
 * ones, and find command buttons without an icon child. Returns `null` when
 * everything is fine so the caller has nothing to print.
 *
 * @param {Element} root
 * @param {string} signature
 * @returns {object|null}
 */
function kmIconAuditReport(root, signature) {
  if (!root || typeof root.querySelectorAll !== 'function') return null
  var icons = root.querySelectorAll('svg[data-km-icon]')
  var zero = []
  for (var i = 0; i < icons.length; i += 1) {
    var rect = icons[i].getBoundingClientRect ? icons[i].getBoundingClientRect() : null
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) zero.push(icons[i].getAttribute('data-km-icon'))
  }
  var buttons = root.querySelectorAll('button[data-km-action]')
  var bare = []
  for (var j = 0; j < buttons.length; j += 1) {
    // The 0…9 attribute grids are word buttons by design (see `valueRow`).
    if (buttons[j].getAttribute('data-km-value') !== null) continue
    if (!buttons[j].querySelector('svg[data-km-icon]')) bare.push(buttons[j].getAttribute('data-km-action'))
  }
  if (icons.length > 0 && zero.length === 0 && bare.length === 0) return null
  return {
    signature: signature,
    icons: icons.length,
    zeroSized: zero,
    buttonsWithoutIcon: bare,
  }
}

/** Look one icon up; unknown names fall back to the visible dot. */
function kmIconSpec(name) {
  var key = typeof name === 'string' ? name : ''
  if (Object.prototype.hasOwnProperty.call(KM_ICONS, key)) return KM_ICONS[key]
  return KM_ICONS[KM_ICON_FALLBACK]
}

/**
 * Render one icon as a React element.
 *
 * @param {Function} h - `React.createElement`.
 * @param {string} name - a `KM_ICONS` key.
 * @param {number} [size] - edge length in px (default 14, the sidebar's control size).
 * @returns {object} an `<svg aria-hidden focusable=false data-km-icon=…>` node.
 */
function kmIconNode(h, name, size) {
  var resolved = typeof name === 'string' && Object.prototype.hasOwnProperty.call(KM_ICONS, name)
    ? name
    : KM_ICON_FALLBACK
  var spec = kmIconSpec(resolved)
  var px = typeof size === 'number' && size > 0 ? size : 14
  var children = []
  for (var i = 0; i < spec.length; i += 1) {
    var cell = spec[i]
    var tag = cell[0]
    var attrs = cell[1] || {}
    var props = { key: 'i' + i }
    var name2
    for (name2 in KM_ICON_DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(KM_ICON_DEFAULTS, name2)) props[name2] = KM_ICON_DEFAULTS[name2]
    }
    for (name2 in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, name2)) props[name2] = attrs[name2]
    }
    children.push(tag === 'text' ? h('text', props, cell[2]) : h(tag, props))
  }
  return h('svg', {
    className: 'km-icon',
    viewBox: '0 0 16 16',
    width: px,
    height: px,
    focusable: 'false',
    'aria-hidden': 'true',
    // Root paint is explicit so nothing depends on inheritance (see the header).
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: KM_ICON_DEFAULTS.strokeWidth,
    strokeLinecap: KM_ICON_DEFAULTS.strokeLinecap,
    strokeLinejoin: KM_ICON_DEFAULTS.strokeLinejoin,
    overflow: 'visible',
    // Size stated twice: attributes for the pre-CSS cascade, inline style to win
    // over any host rule that would otherwise squash the box to 0.
    style: { width: px + 'px', height: px + 'px', flex: '0 0 ' + px + 'px' },
    // The attribute names what was DRAWN, so a misspelling is visible in the
    // DOM too instead of claiming an icon that does not exist.
    'data-km-icon': resolved,
  }, children)
}
