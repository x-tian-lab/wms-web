# WMS Web · 智能仓储工作台

面向日常仓储作业的 Web 工作台。把基础资料、业务单据、库存流水、预警看板和 Agent 对话放在同一个界面，支持仓管、审核员与管理者按权限协作。

基于 **Vue 3 + Vite + Pinia**，通过同源 `/api` 和 `/agent` 连接业务服务与 Agent 服务。

## 项目仓库

| 仓库 | 作用 |
| --- | --- |
| [wms-agent](https://github.com/x-tian-lab/wms-agent) | 项目总览、多 Agent 协作、流式对话与草稿方案 |
| [wms-business](https://github.com/x-tian-lab/wms-business) | 用户权限、主数据、单据审核与库存事务，提供完整部署指南 |
| **[wms-web](https://github.com/x-tian-lab/wms-web)** | 当前仓库：仓储操作界面、数据看板与 Agent 工作台 |

## 运行截图

以下为实际运行画面，使用模拟仓储数据；Agent 使用默认离线模式查询业务 API。

### 总览看板

![库存批次、待审核单据、预警和库存变动趋势](docs/images/dashboard.png)

### 业务单据

![按业务类型与状态管理单据、提交和审核](docs/images/documents.png)

### 库存与流水

![商品批次、库位库存、冻结量与库存变动记录](docs/images/inventory.png)

### 仓储 Agent

![流式查询、执行时间线与调用用量](docs/images/agent.png)

## 工作台能做什么

- **看经营状态**：库存指标、待审核单据、预警列表和库存变动趋势。
- **管基础资料**：商品、分类、供应商、客户及仓库层级；常用字段表单与 Excel 导入导出。
- **办仓储单据**：出入库、移库、调整、盘点、冻结与解冻；支持单据关联、组合筛选、分页和明细查看。
- **按权限审核**：按钮与入口跟随当前用户权限，审核通过后刷新实际库存与流水。
- **和 Agent 协作**：会话历史、流式回答、专家与工具时间线、用量展示、中断生成，以及草稿方案核对与确认。
- **配置协作权限**：用户、角色权限和已有菜单入口配置；切换账号时清空工作区并隔离旧请求的迟到响应。

## 快速体验完整系统

按[业务仓库的 Docker Compose 指南](https://github.com/x-tian-lab/wms-business#完整系统启动)将三仓放在同一父目录，生成随机配置并启动四个服务。浏览器打开 `http://127.0.0.1:8090`，即可体验前端、业务 API、Agent 与 MySQL 的完整流程。

建议先创建商品和库位，审核一张入库单，再查看库存、看板与 Agent 查询。默认无需模型密钥；在线模型配置见[Agent 仓库](https://github.com/x-tian-lab/wms-agent#快速体验)。

## 本地开发

需要 Node.js 22，以及已启动的业务服务和 Agent 服务。

```bash
npm ci
npm run dev
```

打开 **http://127.0.0.1:5173**。开发服务器默认代理如下：

| 浏览器路径 | 默认后端 | 负责什么 |
| --- | --- | --- |
| `/api` | `http://127.0.0.1:8080` | 登录、权限和所有仓储业务 |
| `/agent` | `http://127.0.0.1:8000` | 会话、流式聊天与草稿确认 |

可通过 `BUSINESS_PROXY` 和 `AGENT_PROXY` 修改开发代理地址。启动两个后端的命令见各自仓库 README。

## 构建与部署

```bash
npm run build
```

构建产物在 `dist/`。仓库的 `Dockerfile` 使用 Node.js 构建、Nginx 提供静态资源，并通过 `nginx.conf` 同源代理双后端；推荐使用完整 Compose 配置启动。

也可以使用内置 Node.js 静态服务与流式代理：

```bash
npm run serve
```

默认监听 `127.0.0.1:8090`，代理目标默认 `127.0.0.1:18080` 和 `127.0.0.1:18000`；可通过 `BUSINESS_PROXY`、`AGENT_PROXY` 及 `WEB_PORT` 调整。与 Vite 开发代理的默认端口不同，启动前按后端实际端口配置。

## 交互与安全设计

- SSE 解析支持跨网络分片，界面展示生成中、完成与中断状态。
- Agent 方案先展示商品、数量和库位，用户确认后仅创建草稿，库存变更由业务审核完成。
- Markdown 禁用 HTML；提供 CSP、安全响应头、内部路径与敏感文件阻断、请求大小限制和登录限流。
- 登录 Token 保存在当前标签页的 `sessionStorage`；每次切换身份清理业务和会话状态。

## 测试

```bash
npm test
npm run build
```

当前 7 项基础测试覆盖 SSE 解析和 Node 代理边界；另有 4 段连接实际双后端的 Chromium 验收，覆盖建单审核、库存看板、草稿确认与账号切换。端到端测试需要隔离测试数据及 `E2E_*` 配置，脚本位于 `e2e/`。

[CI 运行记录](https://github.com/x-tian-lab/wms-web/actions) · [安全说明](SECURITY.md)
