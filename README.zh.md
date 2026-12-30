# dsh-km-mindmap · DSH 思维导图插件

**在 DeepSeek Harness 右侧文档预览里查看、编辑并保存 KityMinder（`.km`）思维导图。**

![在 DeepSeek Harness 右侧文档预览里编辑 .km 思维导图](docs/preview/shot-dsh-real.png)

`dsh-km-mindmap` 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web 端的一个插件：在工作区文件树里点开 `.km` 文件（KityMinder / 百度脑图使用的 JSON 格式），右侧文档预览会出现「脑图」渲染器和一条完整工具栏——结构、优先级、进度、备注、链接、图片、文字样式、主题、布局、模板、资源标签都能改，改动写回同一个 `.km` 文件，写盘前自动备份并带乐观并发保护。

English documentation: [README.md](README.md).

## 主要能力

- **在侧栏里直接编辑**：插入下级 / 同级 / 上级主题、上移下移、删除；双击节点或按 `F2` 就地改文字，新增节点后可直接接着打字。
- **`.km` 里能带的都能改**：20 套主题、10 种布局（+ 继承）、6 种模板；优先级 1–9；进度 1–9；备注；超链接；图片；折叠状态。
- **节点级文字样式**：字号（7 档）、6 种字体族、加粗、斜体、字色与背景色（两套色板取自当前主题）。样式写进节点自己的 `data`，保存 → 重开依然保留。
- **资源标签**：画在节点右侧的彩色胶囊短标签（是标签列表，不是附件上传）。
- **撤销 / 重做**：每个标签页最多 50 步，连续输入或拖动合并为一步。
- **安全保存**：工具栏「保存」在覆盖原文件前先写同目录的 `<name>.km.bak`；带版本号 + 内容摘要双重校验，文件被外部改过会返回 `409` 并显示冲突条，不会静默覆盖；内容没有语义变化时不写盘。
- **导入 / 导出**：导入 `.km`，导出 `.km` / PNG / 大纲，也可以从磁盘重新载入。
- **纯文本永远可切回**：插件故意不声明二进制后缀，预览标题栏的渲染器下拉随时能切回原始 JSON。
- **不认识的字段原样保留**：例如 `icon` / `markers` 本版不显示，但写回时不会被丢弃或改写。

## 安装

### 从 DSH 插件市场

在 DeepSeek Harness 中打开 **插件 → 发现**，搜索 `dsh-km-mindmap`，点「安装」。

### 从 npm（命令行）

```sh
dsh plugin --profile web add dsh-km-mindmap
```

按插件管理器提示重启 DSH Host 即可。本包**没有原生依赖，也没有安装期脚本**。

### 运行要求

- DeepSeek Harness Web 端，`^0.3.0-rc.4 || ^0.4.0-rc.2`（见 `engines.dsh`）。
- 不需要其他依赖、账号、API Key 或配置。

`0.1.0` 发布前在隔离 profile 的 **DSH 0.4.0-rc.2 Web** 真实页面上做过端到端验证：渲染、就地编辑、保存并生成 `.km.bak`、重新打开回读、外部改动冲突条的两条分支、切换标签页保留草稿且不误报冲突。更早的里程碑在 0.3.0-rc.4 内核的浏览器夹具里验证。

## 使用

1. 打开含 `.km` 文件的工作区，在文件树里点击该文件。
2. 右侧文档预览会把它画成脑图；若当前是别的渲染器，在预览标题栏的下拉里选「脑图 / Mind map」。
3. 直接改画布，或用工具栏三个页签：**思路**（结构与节点属性）、**外观**（布局、主题、模板、文字样式）、**视图**（缩放与视图）。
4. 按 `Ctrl/Cmd+S` 或点「保存」写回文件；首次保存会在同目录生成 `<name>.km.bak`。若文件在外部被改过，会出现冲突条，由你选择重载或保留本地改动。
5. `Esc` 把键盘交回宿主。画布获得焦点时：`Enter` 加同级主题、`Tab` 加下级主题、`Shift+Tab` 加上级主题、方向键移动选中、`F2` 改文字、`Ctrl/Cmd+Z` 撤销、`Ctrl/Cmd+Shift+Z`（或 `Ctrl+Y`）重做。

完整行为与边界见 [docs/DETAIL.zh.md](docs/DETAIL.zh.md)，英文版见 [docs/DETAIL.md](docs/DETAIL.md)。

## 配置、数据访问与隐私

- **没有设置项、API Key 或配置文件。**
- 读取走宿主的 workspace 文件 API；本插件只注册一个 Host 路由 `POST /km-mindmap/save`，仅限 owner 调用，拒绝会话工作区之外的路径以及非 `.km` 文件。
- 插件自身**不发起网络请求、不收集遥测**。若脑图节点里写了外部图片 URL，是否加载取决于宿主与文件内容。
- 内存里只保留打开标签页的编辑器状态；标签页关闭即释放撤销历史。

## 已知限制

- `icon` / `markers` 不显示（但文件里原样保留）；没有右键菜单，也没有连线样式面板。
- 文字颜色来自当前主题发布的固定色板，不提供自由取色器。
- 字体族是固定 6 种；目标机器缺字体时浏览器会静默回退到默认字体。
- 只接管 `.km` 文件。
- 内置渲染内核 `kity` 用 `eval` 建立类，宿主页面需允许 `unsafe-eval`（当前 DSH 允许）。如果将来收紧，预览会显示一行明确错误而不是空白。

## 开发

可读源码在 `lib/km/*.js`；`lib/client.js` 与 `docs/icon-sheet.html` 是生成物并已入库。

```sh
cd dsh-km-mindmap
npm run build        # node lib/km/build.mjs —— 样式闸 + 图标闸 + 打包
npm pack --dry-run   # 看一眼将发布哪些文件
```

`npm pack` / `npm publish` 会经 `prepack` 再跑一次构建，闸门不过就出不了包。目录分工：`index.js` 是 Host 半侧（保存路由）；`lib/km/plugin.js` 注册文档预览与槽位；`lib/km/Body.js` 是 React 编辑器；`vendor/` 是按字节钉死的上游引擎。

## 许可

- **本插件自写代码：MIT** —— 见 [LICENSE](LICENSE)。Copyright (c) 2026 Clark Nu。
- **随包分发的第三方代码：** `kity@2.0.4` 与 `kityminder-core@1.4.50`，均为 **BSD-3-Clause**，逐字节未改。版权声明、条件与免责声明完整复述在 [THIRD-PARTY.md](THIRD-PARTY.md) 以及 `vendor/LICENSE-kity.txt` / `vendor/LICENSE-kityminder-core.txt`。本插件不以百度或 KityMinder 的名义背书——它是 `.km` 文件格式的 DSH 文档预览适配器，不是百度产品。
