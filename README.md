# 云效助手

一个面向 Windows 的本地云效桌面助手。界面由 Electron 承载，本机 Node.js 服务负责连接云效 API，并可选接入企业微信机器人。

## 功能

- 使用个人访问令牌连接云效
- 查询任务、创建任务和填写工时
- 管理任务模板与工时模板
- 查询最近工时记录并进行本地提醒
- 可选接入企业微信机器人
- 支持 JSON 本地存储，也可配置 MySQL
- 支持 Windows 托盘和开机启动

## 本地运行

需要已安装 Node.js 和 npm。

```powershell
npm ci
Copy-Item .env.local.example .env.local
npm run start:desktop
```

也可以直接执行 `npm run start:desktop`，启动后在界面中填写个人访问令牌。需要 Region 实例、自定义端口或 MySQL 时，再编辑 `.env.local`。

## 常用命令

```powershell
npm run start:desktop
npm run test:task-fields
npm run build:desktop
```

- 页面和样式：`public/`
- 服务与接口：`src/`
- 桌面窗口与托盘：`desktop/main.cjs`
- 构建脚本：`scripts/`

## 配置与数据安全

- `.env.local`、`runtime/`、日志、构建产物和数据库导出均被 Git 忽略。
- `config/` 中仅保留空白或脱敏的初始配置。
- 不要提交真实 PAT、机器人 Secret、MySQL 密码、成员映射、聊天状态或工时数据。
- 建议仅监听 `127.0.0.1`；如需局域网访问，应另外配置身份验证和网络访问控制。

## 构建

```powershell
npm run build:desktop
```

构建产物默认写入 `dist/`，不会纳入版本控制。

## 许可证

当前仓库尚未添加开源许可证。公开可见不代表自动授予复制、修改或分发权限。
