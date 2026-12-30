# dsh-km-mindmap

**View, edit and save KityMinder (`.km`) mind maps inside the DeepSeek Harness right-sidebar document preview.**

![dsh-km-mindmap editing a .km mind map in the DeepSeek Harness document preview](docs/preview/shot-dsh-real.png)

`dsh-km-mindmap` is a plugin for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) web surface. When you open a `.km` file (KityMinder / Baidu Naotu's JSON format) from the workspace file tree, the document preview gets a **Mind map** renderer with a full editing toolbar: structure, priorities, progress, notes, links, images, text styles, themes, layouts, templates and resource tags. Changes are written back to the same `.km` file, with a backup and optimistic-concurrency protection.

中文说明见 [README.zh.md](README.zh.md)。

## Highlights

- **Edit in the sidebar.** Insert child / sibling / parent nodes, move nodes up or down, delete, and edit text in place (double-click or `F2`).
- **Everything a `.km` file can carry.** Themes (20), layouts (10 + inherit) and templates (6); priority 1–9; progress 1–9; notes; hyperlinks; images; collapsed state.
- **Per-node text styles.** Font size (7 steps), six font families, bold, italic, text colour and background colour — the two colour palettes come from the active theme. Styles live in the node's own `data`, so they survive save → reopen.
- **Resource tags.** Short labels drawn as coloured capsules to the right of a node (a label list, not attachment upload).
- **Undo / redo** (up to 50 steps per tab, typing and dragging coalesce into one step).
- **Save safely.** The toolbar's Save writes the original file after writing `<name>.km.bak`. A version + content digest check rejects stale writes with `409` and shows a conflict bar instead of silently overwriting. Unchanged documents are not rewritten.
- **Import / export.** Import `.km`, export `.km` / PNG / outline, and reload from disk.
- **Plain text is always one click away.** The plugin deliberately declares no binary suffix, so the preview's renderer dropdown can always switch back to the raw JSON.
- **Unknown fields are preserved.** Fields the engine does not understand (for example `icon` / `markers`) are not displayed but are kept verbatim when the document is written back.

## Install

### From the DSH plugin market

Open **Plugins → Discover** in DeepSeek Harness, search for `dsh-km-mindmap`, and click Install.

### From npm (CLI)

```sh
dsh plugin --profile web add dsh-km-mindmap
```

Restart the DSH host (or follow the plugin manager's prompt) when it asks you to. There are **no native dependencies and no install scripts** in this package.

### Requirements

- DeepSeek Harness web surface, `^0.3.0-rc.4 || ^0.4.0-rc.2` (declared in `engines.dsh`).
- No other packages, accounts, API keys or configuration are needed.

Release `0.1.0` was exercised end-to-end on DSH **0.4.0-rc.2** Web in an isolated profile: render, in-place edit, save + `.km.bak`, reopen, external-change conflict branches and draft retention across tab switches. Earlier milestones were tested on the 0.3.0-rc.4 engine inside a browser harness.

## Usage

1. Open any workspace containing a `.km` file and click that file in the workspace file tree.
2. The right-hand document preview renders it as a mind map. If another renderer is selected, pick **脑图 / Mind map** from the renderer dropdown.
3. Edit directly on the canvas or use the toolbar's three tabs — **思路** (structure and node attributes), **外观** (layout, theme, template, text style) and **视图** (zoom and view).
4. Press `Ctrl/Cmd+S` or click **保存** to write the file. The first save creates `<name>.km.bak` next to it. If the file changed on disk meanwhile, the editor shows a conflict bar and lets you decide between reloading and keeping your local edits.
5. `Esc` returns keyboard focus to the host. With the canvas focused: `Enter` adds a sibling, `Tab` adds a child, `Shift+Tab` adds a parent, arrow keys move the selection, `F2` edits text, `Ctrl/Cmd+Z` undoes and `Ctrl/Cmd+Shift+Z` (or `Ctrl+Y`) redoes.

Full behaviour and limitations are documented in [docs/DETAIL.md](docs/DETAIL.md) (English) and [docs/DETAIL.zh.md](docs/DETAIL.zh.md) (中文).

## Configuration, data access and privacy

- **No settings, no API key, no configuration file.**
- Reading goes through the host's workspace-file API; the only Host route this plugin registers is `POST /km-mindmap/save`, which is owner-only and refuses paths outside the session workspace and files that are not `.km`.
- The plugin itself makes **no network requests and collects no telemetry**. If a map contains external image URLs, displaying them depends on the host and the map content.
- In memory it keeps only the editor state for open tabs (undo history is dropped when a tab closes).

## Known limits

- `icon` / `markers` are not rendered (but are preserved in the file). There is no context menu and no connector-style panel.
- Text colours come from a fixed palette published by the active theme rather than a free colour picker.
- Font families are a fixed set of six; on a machine that lacks one of those fonts the browser silently falls back to a default family.
- Only `.km` files are claimed.
- The bundled rendering engine (`kity`) builds classes with `eval`. The host page must allow `unsafe-eval` (DSH currently does). If it ever forbids it, the preview shows an explicit error line rather than a blank pane.

## Development

The readable sources live in `lib/km/*.js`; `lib/client.js` and `docs/icon-sheet.html` are generated and committed.

```sh
cd dsh-km-mindmap
npm run build        # node lib/km/build.mjs — style gate + icon gate + bundle
npm pack --dry-run   # inspect what would be published
```

`npm pack` / `npm publish` re-run the build through `prepack`, so a broken gate blocks packaging. The repository layout: `index.js` is the Host half (save route); `lib/km/plugin.js` registers the document preview and slot; `lib/km/Body.js` is the React editor; `vendor/` holds the byte-pinned upstream engine.

## License

- **This plugin's own code: MIT** — see [LICENSE](LICENSE). Copyright (c) 2026 Clark Nu.
- **Bundled third-party code:** `kity@2.0.4` and `kityminder-core@1.4.50`, both **BSD-3-Clause**, vendored unmodified. Their copyright notices, conditions and disclaimers are reproduced in [THIRD-PARTY.md](THIRD-PARTY.md) and `vendor/LICENSE-kity.txt` / `vendor/LICENSE-kityminder-core.txt`. No Baidu or KityMinder name is used to endorse this plugin; it is a DSH document-preview adapter for the `.km` file format, not a Baidu product.
