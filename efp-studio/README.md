# 植物表达图谱 eFP Studio

[打开在线工作台](https://bard1314.github.io/RNA-seq/)

首次访问会打开空白工作区。点击「输入文件」可载入表达矩阵、SVG 模式图及样本与 SVG 原色的对照表。矩阵支持基因在行或样本在行，颜色支持 HEX 或 RGB。导入和本地保存均在当前浏览器完成。单图及全部基因组图可以独立设置大小，SVG、PDF 与 300 dpi TIFF 按设置的尺寸导出。

在本目录运行 `node build-offline.mjs` 生成独立页面 `dist/efp-offline.html`。在线站点从 `gh-pages` 分支根目录发布。
