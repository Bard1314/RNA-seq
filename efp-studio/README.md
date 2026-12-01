# 植物表达图谱 eFP Studio

[打开在线工作台](https://bard1314.github.io/RNA-seq/)

每次打开或刷新页面，工作区都会从空白开始。导入的表达矩阵、SVG 模式图及颜色映射文件只在当前页面内处理。离开或刷新之前，请先导出需要保留的图。

点击「输入文件」，将文件拖入对应区域，或使用文件选择器。应用前可以预览矩阵、SVG 及样本与颜色的对应关系。矩阵支持基因在行或样本在行，SVG 原色支持 HEX 和 RGB。

在单图或全部基因组图的导出设置中，可以选择 A4、A5 或自定义画布宽高（毫米），并调整图形大小。支持 SVG、PDF 和 300 dpi TIFF。

在本目录运行 `node build-offline.mjs` 可生成独立页面 `dist/efp-offline.html`。GitHub Pages 从 `gh-pages` 分支根目录发布。
