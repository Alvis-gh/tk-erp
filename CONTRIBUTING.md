# 参与 TK-ERP

项目所有者和维护者为 [Alvis-gh](https://github.com/Alvis-gh)。欢迎通过 [Issues](https://github.com/Alvis-gh/tk-erp/issues) 反馈问题、讨论功能或提交中文翻译。安全问题请按 [安全报告指南](SECURITY.md) 私下提交。

1. Fork 仓库，从 main 建立功能分支。按 [开发说明](README.md#本地开发与测试) 安装依赖。
2. 每个 PR 聚焦一个改动。数据库结构变更请提供 Alembic 迁移，API 变更同时更新前端客户端。权限改动需覆盖允许和拒绝两种场景。
3. 对独立测试库运行后端测试，在 frontend 运行 bun run build 和相关 Playwright 测试。界面改动请附脱敏截图。
4. 向 main 提交 PR，说明动机、验证结果、已知限制及迁移方式。请勿提交 .env、生产数据、登录状态或凭据。

提交贡献即表示你有权按本项目的 [MIT 许可](LICENSE) 提供相应内容。
