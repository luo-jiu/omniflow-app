# Omniflow App

Omniflow App is the desktop client for browsing, collecting, previewing, and managing resources inside Omniflow.

## 资源捕捉

固定目标已完成首轮迁移，不能由此推断真实站点、极端文件或长时间运行均已验收。按[能力清单](docs/cat-catch/capability-map.json)和[验证摘要](docs/cat-catch-migration-audit.md)核对各项状态。离线检查使用 `npm run cat-catch:test-sync`，迁移要求见[执行计划](docs/cat-catch-full-migration-execution-plan.md)。

## Attribution

Some embedded-browser resource-capture logic in this project is adapted from cat-catch:

- Project: [cat-catch](https://github.com/xifangczy/cat-catch)
- License: `GPL-3.0-only`

See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for source, usage, and license details.

## Development

本地开发使用 Node.js 22.12 或更新版本。Electron 43 首次启动时下载运行时，也可以在安装依赖后用 `npm exec -- install-electron` 预先下载。

```bash
npm install
npm run check
```

`npm run check` 执行依赖边界与 ESLint、主题检查、测试和构建。构建前会检查语言包，准备插件、原生程序和 ripgrep。普通构建不签名或打包。脚本以 [package.json](package.json) 为准。

以下命令各自生成对应平台的安装包。

```bash
npm run build:mac
npm run build:win
```

`build:mac` 是底层打包入口，会进入 macOS 代码签名；正式 macOS 发版应使用 `npm run release:mac -- <version> [--publish]`，由发布脚本自动解锁独立签名钥匙串。

macOS 交叉生成的 Windows 安装包仍需在 Windows 10/11 或 Windows 11 ARM 虚拟机中运行验证。

`dist/` 和 `dist-electron/` 是本机构建产物，不纳入版本控制。`npm run dev` 或 `npm run build` 会重新生成 Electron 入口；首次使用源码或切换版本后，先构建再运行打包/稳定模式。

开发模式会通过受版本控制的 `.env.development` 默认连接本机 `http://127.0.0.1:8850/api`，不依赖云端 Tailscale。生产构建继续读取未提交的 `.env.local`，其中可以配置云端 Go；使用 Tailscale Serve 时填写 `https://<machine>.<tailnet>.ts.net/api`，宿主系统需要登录对应 tailnet。未配置任何环境变量时，后端地址也回退为本机地址。

多 MinIO 节点的 renderer CSP 允许列表由 `VITE_STORAGE_ORIGINS` 提供，支持空格或逗号分隔，例如：

```dotenv
VITE_API_BASE_URL=https://<machine>.<tailnet>.ts.net/api
VITE_STORAGE_ORIGINS="http://<windows-minio>:9000 http://<mac-minio>:9000"
```

`vite.config.ts` 会把 API、WebSocket 和存储 origin 同时写入 dev server CSP 与构建后的 HTML；修改网络地址时不要直接手改 `index.html` 中的固定主机名。

本机常用启动脚本在 `~/script/omniflow-app.sh`。默认 `dev` 会随代码修改刷新；`stable` 跑已构建的 `dist`，并通过独立 `userData` 目录和 dev 隔离。

WebStorm 可添加 npm 运行配置，选择项目根目录的 `package.json`、`run` 命令和 `dev` 脚本，Node 运行时与软件包管理器使用本机项目设置。运行按钮会执行 `predev` 并自动启动 Vite 与 Electron，停止按钮用于结束开发进程。Go 后端需另外启动，开发版默认连接本机 `8850` 端口。

## 开发入口

[工程约定](AGENTS.md) · [专题索引](.agent-docs/frontend-handoff.md) · [手工验证](docs/frontend-validation-matrix.md) · [第三方声明](THIRD_PARTY_NOTICES.md)
