# 编码工具设计归档

2026-09-03 的独立 `apply_patch` 提案已被统一文件工具方案取代。现行入口是 `file.patch` 和 `file.write`，按 scope 区分资料库与宿主。核对[已保存文件、版本冲突与 Diff](../built-in-agent-architecture.md#内外文件工具与独立改动记录2026-10-22)及[补丁协议](../agent-file-editing-reliability-plan.md)。

保留原决策依据：模型需要能表达小范围修改，宿主负责绑定已读版本、权限和提交结果。外部文本替换不能证明修改作用于已核对的版本。未保存草稿、提交结果未知和并行写入仍需分别验证。
