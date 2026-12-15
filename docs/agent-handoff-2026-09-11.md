# 2026-09-11 Agent 故障注入记录

此轮交接已结束。当时的工作树、模型窗口与待办不再作为开发依据。当前行为查[执行架构](built-in-agent-architecture.md)、[模型上下文](agent-model-context-and-reliability.md)和[写入核对](agent-run-reliability.md)。

## 故障注入

开发环境支持一次性、精确匹配的 HTTP 故障注入：

```text
drop-response:POST:/api/v1/nodes/<nodeId>/copy
timeout:PATCH:/api/v1/nodes/<nodeId>/tags
```

仅匹配 localhost、开发环境和成功的 2xx 响应，每条规则只生效一次。专项测试位于 `electron/service/http-fault.test.ts` 和 `electron/service/agent/tools/operation-verify-tool.test.ts`。
