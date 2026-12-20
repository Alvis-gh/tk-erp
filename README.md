# TK-ERP

**项目所有者兼维护者**　[Alvis-gh](https://github.com/Alvis-gh) · [贡献指南](CONTRIBUTING.md) · [安全报告](SECURITY.md) · [MIT License](LICENSE)

[![CI](https://github.com/Alvis-gh/tk-erp/actions/workflows/ci.yml/badge.svg)](https://github.com/Alvis-gh/tk-erp/actions/workflows/ci.yml)

面向 TikTok Shop 运营团队的中文店铺管理系统，基于 [Full Stack FastAPI Template](https://github.com/fastapi/full-stack-fastapi-template) 开发，沿用 [MIT 许可](LICENSE)。

## V0.9 试用指南

无需开通店铺。先在「店铺管理」登记本地店铺，在同一账号下建立商品和 SKU。进入「销售订单 → 模拟订单」可演练发货、签收、退款和退货。模拟单保留操作记录，不改变库存或经营数据。系统不向平台发货、不调用支付接口、不自动查询物流。

- **V0.5 订单**　正式录单前先入库。选择店铺和发货仓，手工录入或下载 Excel 模板，上传后预览并确认。订单号在店铺内唯一，同一批次有重复单号或库存不足时整批拒绝。待发货预占库存，取消释放库存，发货扣减实物。可用库存为实物减预占。
- **V0.6 履约与售后**　手动登记物流商、运单号及签收。每单可登记一次全额或部分退款，仅退款不回补库存。整单退回原仓时按实收确认，已退款不重复登记。暂不支持拆单和部分退货。
- **V0.7 利润**　录单时保存 SKU 档案成本和手填汇率（每单位原币兑换人民币数）。销售和退款分别换算到分，再扣商品成本、平台费和运费。整单退货冲回成本，费用按实际手动修订。这是运营估算，未计税费、广告和汇兑损益。
- **V0.8 经营报表**　按北京时间下单日期筛选，最多 366 天。按日、店铺或原币种汇总，金额均为人民币，可导出 CSV。待发货只计状态，发货后计入收支，售后回算至原订单日期。取消单和模拟单不计入。
- **V0.9 权限与备份**　管理员在成员管理中授予只读权限。只读账号可查看本人范围内的数据，不能通过业务接口写入，不能同时设为管理员。请使用可信局域网或配置 HTTPS，勿将本地 HTTP 服务直接暴露到公网。

### 备份与恢复演练

将 scripts/tk-backup.sh 一并放到轻量部署目录的 scripts 下。在部署根目录执行以下命令，需要有 Docker 权限或可使用 sudo。

```bash
file=$(bash scripts/tk-backup.sh backup) && bash scripts/tk-backup.sh verify "$file"
```

备份保存在 backups 目录。验证会在同一 PostgreSQL 实例中新建临时库、恢复并读取迁移版本，再删除临时库，不覆盖在线库。只验证自己的可信备份，预留足够磁盘。文件含业务和账号数据，未加密，不含 .env.lite。请分别加密保存到异地并按需安排定期备份。灾难恢复时应在隔离环境还原数据库和对应版本的应用，核对数据后再切换。

## 当前能力

- 商品库无需店铺和平台授权。进入「商品库 → 新增商品」，填写名称、分类和规格，按 SKU 录入采购成本（人民币）和重量（克）。可按名称、分类、编码或规格搜索。每款商品支持 1–100 个 SKU，编码自动转大写，同一账号内唯一。变更编码视为替换规格。
- 商品独立于顶部店铺筛选。普通成员只管理自己的商品，管理员可管理全部商品。删除成员前先处理其商品。当前商品库用于本地建档，不会向平台发布。

- 工作台按店铺范围统计档案与市场分布。按 Ctrl / ⌘ + K 搜索店铺或页面，顶部可切换店铺、关闭已打开的标签页。
- 店铺管理支持按市场与关键词筛选、排序、跨页选择和 CSV 导出。列偏好按账号保存在当前浏览器。导出包含店名、市场、编号和备注，请妥善保管文件。
- 暂无店铺时，可从工作台访问[东南亚跨境店入驻](https://seller.tiktokshopglobalselling.com/account/register/sea?channel=newqd01)、[开发者申请](https://partner.tiktokshop.com/docv2/page/6789f73f18828103147a8ca1)和[测试店指南](https://partner.tiktokshop.com/docv2/page/64f199a2dc7f3e028d383538)。自部署实例应独立申请和管理平台凭据。
- 店铺档案支持新增、编辑、分页和删除。同一市场的店铺编号不能重复，市场使用两位字母代码。当前未接入平台授权、商品或订单同步，请勿把密钥填到备注。
- 运营人员管理自己创建的档案，管理员管理全部店铺和成员。删除成员前需先处理其店铺。这里是单一组织的管理员、运营和只读角色，尚未实现多租户隔离。
- 轻量部署关闭公开注册，管理员在成员管理中创建账号并勾选启用。邮件找回密码需要另外配置 SMTP。

## 采购与入库

1. 在商品库建立 SKU，进入「采购管理 → 供应商」登记供货方。普通成员只管理自己的采购资料，管理员可管理全部成员资料。供应商和商品须属于同一账号。
2. 在「采购单」新建单据，可选择多个不同 SKU。单价默认使用商品成本，修改本次采购价不会覆盖商品档案。下单保存当时的供应商名称、商品名称、规格和成交单价。
3. 待收货单可作废。选择入库仓，请在全部到货并核对数量后再确认整单入库。已入库的单据不能撤销或重复收货。商品库按 SKU 显示所有仓库的合计库存。
4. 有采购单的供应商不能删除。有待收货采购单或库存流水的 SKU 不可删除或更换编码。可按单号、供应商、商品、SKU 或状态查询历史单据。

## 多仓库存

- 管理员在「库存管理」新增或重命名仓库。仓库名称组织内共享，普通成员仅能查看和操作自己的 SKU，库存不按店铺筛选。升级后旧采购入库会一次性记入默认仓，保留原单号与收货时间。
- 手动入库、出库填写变动数量，盘点填写实盘总数（允许为零）。若提交时库存已发生变化，请刷新核对。调拨在同一事务内登记两条相同参考号的流水，来源仓不得超量出库。
- 点击每行的「安全库存」设置当前仓库和 SKU 的阈值，设为 0 关闭预警。正阈值下，可用库存小于等于阈值时进入低库存列表。预警仅在页面内展示。
- 在库数量与估值卡片按整仓统计，搜索只过滤明细。估值使用当前商品成本乘以库存量，未计算移动加权成本。正式订单发货自动扣库存。
- 升级前备份数据库。出现多仓、盘点、手工操作或预警设置后，迁移会阻止直接降级，避免丢失库存记录。

## 轻量部署

在构建机安装 Docker，在运行主机安装 Docker Compose 和 OpenSSL。构建机和目标主机的架构必须匹配。若从 Apple Silicon 构建 Linux x86_64 镜像，可以使用以下命令。

```bash
DOCKER_DEFAULT_PLATFORM=linux/amd64 bash scripts/tk-lite.sh build
docker save tk-erp:local | gzip > /tmp/tk-erp.tar.gz
```

把镜像压缩包、compose.lite.yml、scripts/tk-lite.sh 传到运行主机，保留脚本的相对路径。先替换下面的管理员邮箱。若在同一台机器构建和运行，可跳过镜像导出和导入。

```bash
docker load -i /tmp/tk-erp.tar.gz
bash scripts/tk-lite.sh init admin@example.com
bash scripts/tk-lite.sh config
bash scripts/tk-lite.sh up
bash scripts/tk-lite.sh ps
```

初始化仅运行一次。随机生成的管理员密码位于 .env.lite 的 TK_ADMIN_PASSWORD，首次登录后请修改。该文件包含数据库密码和签名密钥，请妥善保管，不要提交或分享。更新镜像前请备份 PostgreSQL 的 tk 数据库以及此文件。

应用默认监听 127.0.0.1:18081，数据库仅在容器网络中访问。可通过 SSH 本地转发试用。公网发布前应先配置 HTTPS 反向代理，将 .env.lite 中的 TK_PUBLIC_URL 设为实际的 HTTPS 站点地址并重新执行 up。运行 logs 查看日志，down 停止并保留数据库卷。

## 本地开发与测试

使用 Python 3.14、uv、Bun 和 PostgreSQL。根目录 .env.example 及 frontend/.env.example 仅提供本地开发示例值。使用独立的开发库并设置 DATABASE_URL、SECRET_KEY 和 FIRST_SUPERUSER_PASSWORD。不要在公网开启 FASTAPI_ENV=development，该模式允许开发专用账号接口。

```bash
cp -n .env.example .env
cp -n frontend/.env.example frontend/.env
uv sync --frozen
bun install --frozen-lockfile
cd backend
uv run alembic upgrade head
uv run python -m app.initial_data
uv run uvicorn app.main:app --reload --host 127.0.0.1
```

在另一个终端从项目根目录运行 bun run dev。前端开发端口默认为 5173。更改 API 后运行 bash scripts/generate-client.sh 并检查生成的客户端差异。

测试必须指向空的临时库，后端测试结束时会清空库存记录、新增仓库、采购单、供应商、用户、商品和店铺。先对测试库执行迁移，再在 backend 运行 uv run pytest tests。前端测试在 frontend 运行 bunx playwright test，邮件测试还需要 Mailpit。可设置 PLAYWRIGHT_CHANNEL=chrome 使用本机 Chrome。

其余模板文档和默认 compose.yml 保留供开发参考。轻量环境请显式使用 compose.lite.yml。

## 归属与致谢

TK-ERP 由 [Alvis-gh](https://github.com/Alvis-gh) 创建并维护。初始框架源于 Sebastián Ramírez 及贡献者的 [Full Stack FastAPI Template](https://github.com/fastapi/full-stack-fastapi-template/tree/19245037d83a87900fa78a23940a315cc98c8cc4)。上游工作流保存在 docs/upstream 供参考，不会自动部署。

本项目独立开发，与 TikTok 或 TikTok Shop 无官方隶属关系。
