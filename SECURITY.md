# 安全报告

维护者为 [Alvis-gh](https://github.com/Alvis-gh)。请使用 [GitHub 私密漏洞报告](https://github.com/Alvis-gh/tk-erp/security/advisories/new) 提交安全问题，附上受影响的提交、最小复现步骤、影响和建议修复。请勿在公开 Issue 中发布漏洞细节。

仅使用虚构数据。请移除服务器地址、访问令牌、登录 Cookie、私钥、店铺资料和买家信息。发现密钥泄露时，请先撤销并轮换密钥。

目前维护 main 分支。开发模式包含测试专用接口，不应对外开放。生产环境请配置 HTTPS、独立的随机密钥及数据库备份，并在导入真实数据前测试恢复流程。
