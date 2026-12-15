# 资料库文档工具

[资料库文档工具](../electron/service/agent/tools/library-document-tools.ts)按 `nodeId` 或资料库绝对路径定位 PDF、DOCX、XLSX、PPTX。主进程校验账号、资料库、会话和节点，读取期间核对大小和版本。物理 URL 与本机路径不交给模型。

- `inspect` 读取文档结构。`read` 读取文字，PDF/PPTX 可指定页，XLSX 可指定工作表和范围。`query` 用于 XLSX 筛选统计。元数据可见不代表正文可读。
- `read` 和 `query` 续读依赖已交付页面及版本。版本改变后从头读取，正文投影不完整时停止沿用续读位置。
- `view` 提供 PDF/PPTX 页图，仅对支持图片的模型开放。引用的图像仍需通过会话授权。

格式与限制见[任务类型](../electron/service/agent/documents/document.types.ts)和[统一引擎](../electron/service/agent/documents/document-engine.ts)。
