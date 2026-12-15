# 视频查看器局部字号

视频页以前在浏览器缩放下校准，恢复 100% 后需要同时容纳画面、字幕与工具栏。当前控件字号读[局部样式中的 --video-font 变量](../src/features/file-viewer/components/video-viewer/style.ts)，主画面字幕仍由用户调整，不随工具栏缩放。

其他工作区遵循[显示与可读性基线](ui-display-readability-baseline.md)，不沿用视频页数值作为全局最小字号。检查最窄可用宽度、亮暗主题和长标题下的可读性及点击热区。
