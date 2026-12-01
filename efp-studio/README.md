# 植物表达图谱 eFP Studio

[打开在线工作台](https://bard1314.github.io/RNA-seq/) · [单文件离线版](../index.html)

在浏览器中打开 `dist/index.html` 即可使用分文件版本。将基因表达矩阵与 SVG 组织区域关联后，可为不同基因绘制表达图并导出。若 SVG 已用颜色区分区域，可导入样本名称与 RGB 或 HEX 色值对照表进行匹配。页面底部提供虚构数据示例。

修改 `dist/` 中的网页、样式或脚本后，在本目录运行 `node build-offline.mjs`。生成的 `dist/efp-offline.html` 是离线版。网站入口 `/index.html` 使用此文件的完整内容，GitHub Pages 从 `gh-pages` 分支根目录发布。
