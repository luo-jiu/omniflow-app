# 资源监测控制台

更新时间：2026-09-23

适用范围：仓库页 / 资料库页 system workspace 中的资源监测入口、前端展示、后端快照 API 对接和后续探针扩展。

## 1. 概述

资源监测控制台用于观察 OmniFlow 当前用户可见资料库范围内的资源占用和物理存储分布；在资料库详情页打开时，会按当前 `libraryId` 收敛为单资料库快照。它不是存储配置页：存储配置负责增删改 provider，资源监测负责只读统计、诊断和后续探针展示。

当前已交付只读快照和只读探针：

- 总物理占用
- 对象数
- 文件引用数
- provider / bucket 分布
- 按资料库、业务集合、基础文件类型、集合内部构成和资源状态拆分的统计仪表盘
- 资源状态维度中的可见资源、回收站关联资源、孤儿对象占用细分
- 未匹配当前 provider 配置的历史位置提示
- 历史 provider 类型值提示，例如 `MINIO` 兼容映射到唯一 provider alias
- 对象存储、Postgres、Redis 的只读可用性探针
- 探针可用性图谱：登录后由前端应用级 runtime 立即探测一次，之后每 5 分钟自动探测；页面只订阅展示，离开页面后仍继续采样；内存中只保留最近 60 次，不持久化，退出登录 / 切换账号 / 重启后清空
- 资源组成主图使用 `echarts` 渲染；图表封装只存在于 `features/resource-monitor` 内，消费当前只读主题快照，负责初始化、resize 和释放实例
- 资源组成主图支持「冠军分离」：当第一名占比达到 `60%` 且可展示项不少于 3 个时，冠军项单独渲染通栏条，其余项以自身最大值作为坐标上限放大展示；条上标签与 tooltip 仍展示真实占比和容量，不满足条件时保持普通线性条形图
- 到存储设置、迁移任务、回收站的快捷跳转
- 用户显式触发的历史样本记录

统计划分、探针状态和诊断标题由前端按稳定键从语言包读取。图表、日期、比例和计数采用当前窗口语言。资料库名称、存储桶名、provider 别名以及原始探针诊断从数据源原样展示。

## 2. 入口

当前入口：

- 仓库页左下角设置按钮旁边的资源监测按钮。
- system workspace overview 中的“资源监测”卡片。

当前不新增 legacy 全屏路由。后续新增主入口仍应优先进入 system workspace，不应扩展独立全屏页面。

## 3. 前端边界

实现位置：

- 入口：`src/views/library/components/quick-access-sidebar/index.tsx`
- system view 注册：`src/features/system-workspace/registry.tsx`
- system view 懒加载壳：`src/features/system-workspace/views/resource-monitor/index.tsx`
- 页面组件：`src/features/resource-monitor/components/ResourceMonitorWorkspace.tsx`
- 图表封装：`src/features/resource-monitor/components/ResourceMonitorCharts.tsx`
- 请求封装：`src/features/resource-monitor/services/resource-monitor.api.ts`

职责规则：

- `views/library` 只负责打开 `resource-monitor` system view。
- `features/system-workspace` 只负责 system view 的宿主和注册；资源监测实际页面通过懒加载壳进入，避免图表库成本扩散到设置、上传中心等其他 system view。
- `features/resource-monitor` 负责资源监测自己的请求、格式化、加载态、错误态和展示。
- `ResourceMonitorCharts`从`AppearanceViewContext.colors`直接派生轴、文字、网格和tooltip目标色；不从WAAPI动画中的computed CSS采样，也不维护第二份主题状态或观察body变化。预览、取消和迟到快照都会更新既有图表实例；类别palette与数据不变。Canvas更新到目标色，不承诺与DOM统一动效逐帧同步；缺少主题provider时才使用内部fallback。
- 资源探针历史由 `features/resource-monitor/services/resource-monitor-runtime.ts` 维护，生命周期跟随登录后的应用进程，不归属页面组件。
- storage provider 的写入门禁复用同一 runtime。新建文件可采用一分钟内的探针结果。上传确认每次点击「上传」都等待本次刷新取得的结果，当前进行中的探活请求可以合并。确认通过后按整个批次入队。
- 写入门禁采用失败关闭：只有选中 provider 的新鲜探针状态为 `ok` 才允许创建节点或把上传批次加入队列；`error`、`unknown`、探活请求失败或 provider 列表缺失都必须停止写入。探活只是前置门禁，不能移除实际写入失败后的节点 / 临时文件清理。
- 资源监测通过已有管理入口打开存储设置、回收站和迁移任务。在资料库内点击「迁移任务」，打开当前库上传工作区的「存储迁移」分段。
- 页面层不得直接拼 `/v1/resource-monitor/snapshot`。

## 4. API 契约

当前使用：

```text
GET /api/v1/resource-monitor/snapshot
GET /api/v1/resource-monitor/snapshot?libraryId=123
GET /api/v1/resource-monitor/distribution
GET /api/v1/resource-monitor/distribution?libraryId=123
GET /api/v1/resource-monitor/breakdown
GET /api/v1/resource-monitor/breakdown?libraryId=123
GET /api/v1/resource-monitor/dashboard
GET /api/v1/resource-monitor/dashboard?libraryId=123
GET /api/v1/resource-monitor/probes
POST /api/v1/resource-monitor/samples
POST /api/v1/resource-monitor/samples?libraryId=123
POST /api/v1/resource-monitor/samples?libraryId=123&dryRun=true
```

前端展示默认并行请求 `/distribution`、`/dashboard` 和 `/probes`，让资源分布、V2 统计仪表盘和资源探针独立加载、独立错误、谁先返回谁先展示。`/snapshot` 继续保留为兼容聚合接口，并作为采样写链路内部生成完整快照的语义参考。

`/dashboard` 是 V2 仪表盘接口，当前前端主展示优先使用它的 `collections / fileTypes / collectionFileTypeMatrix`。业务集合视角回答 ASMR、漫画、普通资源等用户认知分类；基础文件类型视角回答视频、图片、音频等真实对象形态；集合构成视角解释业务集合内部由哪些基础类型组成。旧 `/breakdown` 暂时保留为兼容接口，探针仍通过 `/probes` 独立加载。

响应 `data`：

```ts
type ResourceMonitorSnapshot = {
  generatedAt: string;
  summary: {
    providerCount: number;
    bucketCount: number;
    objectCount: number;
    fileRefCount: number;
    physicalBytes: number;
    visibleObjectCount: number;
    visibleFileRefCount: number;
    visibleBytes: number;
    recycleObjectCount: number;
    recycleFileRefCount: number;
    recycleBytes: number;
    orphanObjectCount: number;
    orphanBytes: number;
    unmatchedCount: number;
    legacyProviderCount: number;
  };
  storage: Array<{
    provider: string;
    sourceProvider?: string;
    providerType?: string;
    providerLabel?: string;
    endpoint?: string;
    bucket: string;
    isDefault: boolean;
    isLegacyProvider: boolean;
    objectCount: number;
    fileRefCount: number;
    physicalBytes: number;
    visibleObjectCount: number;
    visibleFileRefCount: number;
    visibleBytes: number;
    recycleObjectCount: number;
    recycleFileRefCount: number;
    recycleBytes: number;
    orphanObjectCount: number;
    orphanBytes: number;
    percent: number;
    matchedConfig: boolean;
  }>;
  distributionError?: string;
  probeSummary: {
    total: number;
    ok: number;
    error: number;
    unknown: number;
  };
  probes: Array<{
    key: string;
    kind: 'object_storage' | 'postgres' | 'redis' | string;
    label: string;
    provider?: string;
    providerType?: string;
    endpoint?: string;
    bucket?: string;
    isDefault?: boolean;
    status: 'ok' | 'error' | 'unknown';
    latencyMs: number;
    error?: string;
    checkedAt: string;
  }>;
};
```

`GET /breakdown` 返回 `ResourceMonitorBreakdown`：

```ts
type ResourceMonitorBreakdown = {
  generatedAt: string;
  summary: {
    libraryCount: number;
    archiveDirectoryCount: number;
    physicalBytes: number;
    referencedBytes: number;
    objectCount: number;
    fileRefCount: number;
    visibleObjectCount: number;
    visibleFileRefCount: number;
    visibleBytes: number;
    recycleObjectCount: number;
    recycleFileRefCount: number;
    recycleBytes: number;
    orphanObjectCount: number;
    orphanBytes: number;
    multiRefObjectCount: number;
    multiRefPhysicalBytes: number;
  };
  libraries: Array<{
    libraryId: number;
    libraryName: string;
    physicalBytes: number;
    referencedBytes: number;
    objectCount: number;
    fileRefCount: number;
    archiveDirectoryCount: number;
    visibleBytes: number;
    recycleBytes: number;
    orphanBytes: number;
    topProvider?: string;
    topBucket?: string;
    percent: number;
  }>;
  categories: Array<{
    key: 'DEF' | 'COMIC' | 'ASMR' | 'VIDEO' | 'AUDIO' | 'UNKNOWN' | 'UNCLASSIFIED' | string;
    label: string;
    builtInType?: string;
    physicalBytes: number;
    referencedBytes: number;
    objectCount: number;
    fileRefCount: number;
    archiveDirectoryCount: number;
    visibleBytes: number;
    recycleBytes: number;
    orphanBytes: number;
    percent: number;
  }>;
  statuses: Array<{
    key: 'visible' | 'recycle' | 'orphan' | string;
    label: string;
    physicalBytes: number;
    objectCount: number;
    fileRefCount: number;
    percent: number;
  }>;
  anomalies: Array<{
    key: string;
    severity: 'info' | 'warning' | 'danger' | string;
    title: string;
    message: string;
    libraryId?: number;
    provider?: string;
    bucket?: string;
    physicalBytes?: number;
    objectCount?: number;
  }>;
  breakdownError?: string;
};
```

`POST /samples` 返回 `ResourceMonitorSample`，用于确认样本已写入：

```ts
type ResourceMonitorSample = {
  id: number;
  dryRun: boolean;
  actorId: string;
  scope: 'global' | 'library' | string;
  libraryId: number;
  generatedAt: string;
  physicalBytes: number;
  objectCount: number;
  fileRefCount: number;
  recycleBytes: number;
  orphanBytes: number;
  probeTotal: number;
  probeOk: number;
  probeError: number;
  createdAt: string;
};
```

统计口径：

- 不带 `libraryId` 时统计当前用户可见的全部资料库；带 `libraryId` 时只统计该用户拥有的指定资料库。
- `physicalBytes`：按 distinct `storage_objects` 聚合的真实对象容量。
- `referencedBytes`：按 `node_files` 引用展开后的容量，可能重复，用于解释一个对象被多处业务结构使用。
- `objectCount`：distinct `storage_objects` 数量。
- `fileRefCount`：`node_files` 引用数量。
- `visible*`：存在未删除节点引用的对象及其文件引用数 / 容量；对象有可见引用时优先归入此类。
- `recycle*`：没有可见引用、但存在已删除节点引用的对象及其文件引用数 / 容量。
- `orphan*`：没有任何 `node_files` 引用的对象及其容量。
- `unmatchedCount`：没有匹配到当前 provider 配置的 provider / bucket 行数。
- `legacyProviderCount`：仍使用历史 provider 类型值、但已兼容映射到唯一 alias 的存储位置数。
- `sourceProvider` / `isLegacyProvider`：展示历史 provider 类型值与当前 alias 的兼容关系。
- `distributionError`：资源分布统计失败时的脱敏错误摘要；此时探针仍可正常返回。
- `probeSummary`：当前快照内探针数量和状态汇总。
- `probes`：只读探针结果；对象存储探针只检查 bucket 可访问性，不创建 bucket 或写入对象。
- `dryRun`：采样写链路支持的标准 dry-run 参数；返回样本预览但不持久化。
- `/distribution` 只返回分布相关字段；`/probes` 只返回探针相关字段；两者都沿用同一 `ResourceMonitorSnapshot` 外形，未加载的分区保持空 summary / 空数组。
- `/dashboard` 返回 V2 统计仪表盘字段；`collections / fileTypes / collectionFileTypeMatrix / libraries / statuses / anomalies` 分别对应业务集合、基础文件类型、集合内部构成、资料库排行、资源状态和只读诊断摘要。内置类型按内容集合统计：从引用节点向上寻找最外层非 `DEF` 内置类型，集合内部文件都归属该外层类型；归档模式允许嵌套，分类统计不按 `archiveMode` 递归聚合。
- `/breakdown` 仍保留为旧统计接口，后续等 V2 页面验证稳定后再决定废弃或兼容映射。
- `/dashboard` 只返回 V2 统计字段；`fileTypes` 表示基础文件类型分布，`collections` 表示业务集合分布，`collectionFileTypeMatrix` 表示业务集合 x 基础文件类型。基础文件类型优先使用后端 MIME / content type，扩展名只做兜底，避免 `.ts` 等冲突后缀只靠后缀误判。

## 仓库卡片的单库概览

仓库首页从卡片右键或「更多」选择「仓库概览」后立即打开弹框。受保护的仓库或列表未返回锁定标记时，先核对访问状态，获准后才读取 `GET /v1/libraries/:libraryId/overview`。等待统计时显示「正在计算…」。验证、计算和刷新期间加载圈持续旋转，启用系统的减少动态效果时保留静态加载提示。重新锁定会关闭弹框。

概览显示总用量、文件数和各存储桶的用量、文件数、可达状态。不可达或待核实的文件有数量时才显示提示。用量按对象去重，包含回收站和无引用对象。文件数只计可见引用。悬停桶用量可查看该桶占比，悬停刷新按钮可查看统计时间。刷新会重新读取统计并检查桶状态，空仓库和失败各有简短提示。

## 5. 当前限制

- 不做资源分布自动刷新；资源探针会在登录后由应用级 runtime 每 5 分钟自动探测一次。
- 探针历史只保留在当前 renderer 内存中，每个探针最多 60 次；不写 localStorage，不写后端，退出登录 / 切换账号 / 应用重启后清空。
- 不做历史曲线；当前只支持用户点击“记录样本”写入单次历史样本。
- 不提供清理、迁移或修复动作。
- 只提供到存储设置、迁移任务、当前资料库回收站的跳转，不在资源监测内直接执行变更；仓库页没有具体 `libraryId` 时点击回收站会提示先进入具体资料库。
- 暂不做 MySQL / 外部资源探针。

## 6. 验证方式

常规验证：

- `npm run lint`
- `npm run build`

手工验证：

- 在非首库卡片上打开「仓库概览」，延迟统计响应并核对弹框先显示计算状态。核对桶用量、状态、文件数及刷新悬停的统计时间，再刷新同一个库。锁库验证期间只显示等待状态，取消或重新锁定关闭弹框。自动化覆盖加载、失败重试、空库和重新锁定。
- 2026-12-11 在 macOS Electron 从第三个仓库 Win 打开概览，以 2.65 秒的隔离统计响应验证中文暗色和英文亮色。点击后约 35–37 毫秒已显示弹框和加载状态。刷新期间保留原表，返回后同步更新数据和统计时间。模拟锁库验证期间未发起统计请求。

- 仓库页左下角点击资源监测入口，右侧进入资源监测 system view。
- system overview 中点击资源监测卡片可进入同一视图。
- 分布加载成功时展示总览和分布表；细分仪表盘和探针加载成功后分别展示资源拆分、对象存储、Postgres、Redis 状态、耗时和错误摘要，三者不互相等待。
- 统计仪表盘加载成功时展示关键指标块、可按业务集合 / 基础类型 / 集合构成 / 资料库 / 物理存储 / 资源状态切换的资源组成主图、资料库排行、业务集合和诊断摘要；主图右侧独立明细列提供物理去重、引用展开和状态主归属口径提示；失败时只在仪表盘区展示错误和重试入口，不阻塞分布和探针。
- 探针可用性图谱每 5 分钟自动追加一次历史；绿色竖胶囊表示可用，红色竖胶囊表示异常，并展示最近一次错误或服务信息。
- 资源状态维度展示可见资源、回收站关联资源、孤儿对象占用。
- 资源组成主图冠军分离：至少有 3 个正值项且第一名占比达到 60% 时展示通栏冠军条，其余项放大展示且标签为真实占比；正值项不足或分布均匀时保持普通条形图。
- 历史 provider 类型值行展示“历史”标记和兼容映射关系。
- 顶部「存储设置」进入设置页存储分区。资料库内的「迁移任务」进入当前库的「上传 → 存储迁移」。
- 点击“记录样本”可写入一条历史采样并显示样本 ID；资料库详情页样本携带当前 `libraryId`，仓库页样本为全局范围；采样 API 支持 `dryRun=true`。
- 资料库详情页中，分布统计和采样请求携带当前 `libraryId`；`/probes` 是 provider / 基础设施级只读探针，不按资料库过滤。回收站关联卡片的“回收站”可进入当前资料库 system workspace 回收站；仓库页入口下该按钮只提示先进入具体资料库，不直接打开回收站。
- 分布统计失败时分布表展示错误摘要，同时保留探针结果。
- 无资源对象时展示空态。
- API 失败时展示错误态和 Toast。
- 预览配色/明暗后，轴、标签、网格与tooltip到达当前主题色；取消恢复，数据和分类色不变。自动测试覆盖computed CSS仍停旧动画帧、迟到快照、取消反向及实例释放；锁屏期间未进行图表真机视觉验收。
