# WMS Web

Vue 3 + Vite 7 + Pinia 独立实现。`npm ci`（首次无锁文件时 `npm install`），然后 `npm run dev`。默认本地地址 `http://127.0.0.1:5173`，`/api` 代理到 8080，`/agent` 代理到 8000。

功能：可配置角色/权限/菜单、主数据常用字段与Excel、7类单据及出入库子类型、仓库/供应商/客户关联、组合筛选与分页、人工审核、库存流水与预警、Agent会话与原生流时间线。按钮按服务端当前权限显示，换账号时清空缓存并拦截旧身份响应。部署时用Nginx同源转发，浏览器不直接暴露后端。

页面是独立设计，未逐像素复制视频。Markdown 禁用 HTML，Token 只保留当前标签页的 sessionStorage。生产应启用 HTTPS，并按实际风险改用受保护的 Cookie / 网关会话。

`npm test` 校验SSE跨网络分片解析；`npm run build` 校验生产构建。供应商/客户与商品已有常用字段表单，额外属性仍保留可选JSON入口。角色菜单只配置现有功能入口，尚未支持任意组件与多层目录。

## Pre-release security verification

Known vulnerable dependency versions were updated after an OSV scan of the resolved Python, Maven and npm inventory. Recheck before deployment; a clean dependency scan is not a complete security assessment. Sensitive files are blocked by the local pre-commit hook and release packaging, and CI performs secret, regression and container checks. Container checks have to pass on the target runtime or CI before production deployment.
