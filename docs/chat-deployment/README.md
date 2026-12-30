# Supabase 网页手动粘贴部署

此目录包含 Chat 多协议支持、供应商独立图片协议与生图配置、供应商模型发现、已撤销代理路由/密钥彻底删除、usage90day 及 Mingshen Harness 下载配置所需的完整后端文件。执行网页部署不需要安装或运行 PowerShell、Supabase CLI、Deno 或构建命令；维护者已生成可全文粘贴的文件。SQL 和函数操作在 Supabase 网页 Dashboard 完成，静态前端另按网站原有方式发布。

## 代理错误详情与官方客户端兼容更新

本节只升级已经部署的对外代理。修复两处代理行为：非 2xx 响应不再丢弃供应商的错误消息；真实客户端的身份、版本、会话和轮次头不再被过窄的白名单删除。**本次只需重新部署 `chat-api-proxy`，无需 SQL、修改 Secret、重新创建路由或密钥，也不需要前端更新。** 下方旧功能的完整安装步骤不适用于本次增量。

1. 在 Supabase Dashboard 打开 **Edge Functions → chat-api-proxy → Code → index.ts**。
2. 用本目录 [chat-api-proxy-dashboard-index.ts](chat-api-proxy-dashboard-index.ts) 的**全部内容**替换原文件，点击 **Deploy updates**，等待成功。共享代码已经内联，不要粘贴含 `../_shared` 相对导入的开发源码。保持已有 Secrets、CORS、函数鉴权及网关 JWT 配置；代理仍由原有 `cap_` 密钥鉴权。
3. 用原客户端、原代理地址和原 `cap_` 密钥重试。上游拒绝时现在会收到其 HTTP 状态，以及脱敏后的 `error.message`、`error.type`、`error.code`、可用的 `param` 和请求 ID；例如 `client_not_allowed` 将直接显示，不再统一变成 `upstream_error`。正常 JSON / SSE 仍逐字节转发。
4. 在 GitHub Desktop 选择网站仓库和实际使用分支，核对变更后 **Commit → Push origin** 保存源码与网页部署包。推送不会自动更新 Supabase Edge Function。前端无需为这次修复重新发布。

针对 `client_not_allowed`，请使用供应商允许的官方交互式客户端及其真实版本。代理现在原样转发 `User-Agent`、`originator`、`version`、新版 `session-id` / `thread-id`、旧版 `session_id` / `conversation_id` 以及受限的 `x-codex-*` 会话和轮次元数据，并把上游 `x-codex-turn-state` 返回客户端，避免正常官方客户端因代理丢头被误判。缺失身份头时不会伪造官方身份或版本，供应商自身的客户端白名单、账户权限和模型限制仍可能返回 403。

支持 Responses 的 HTTP / SSE 传输，另增加原生 `POST /v1/responses/compact` 兼容需要独立压缩接口的客户端；不转换、删减或补造请求字段。官方 Codex 自定义 provider 可按下例使用现有路由，`model` 保留供应商支持的实际 ID，密钥放在本机环境变量中：

```toml
model_provider = "club_proxy"

[model_providers.club_proxy]
name = "Club Proxy"
base_url = "https://<project-ref>.supabase.co/functions/v1/chat-api-proxy/<route-uuid>/v1"
env_key = "CLUB_PROXY_KEY"
wire_api = "responses"
supports_websockets = false
```

当前代理没有 WebSocket 桥接，以上配置选择客户端支持的 HTTP / SSE 路径；不要为解决客户端校验错误手工填写假版本或他人的身份/认证头。配置字段见 [官方 Codex 配置参考](https://developers.openai.com/codex/config-reference/)，会话头和轮次路由参照 [官方会话头实现](https://github.com/openai/codex/blob/main/codex-rs/codex-api/src/requests/headers.rs) 与 [官方客户端实现](https://github.com/openai/codex/blob/main/codex-rs/core/src/client.rs)。

错误读取最多 32 KiB、5 秒，并受整条代理请求期限约束；返回消息最多 4096 字符。只提取错误诊断字段，过滤已知供应商/代理密钥、认证信息及 URL，不返回任意 debug 字段、Cookie 或 Location。超大、畸形、空或不可读正文会保留上游 HTTP 状态并使用安全兜底，截断时标记 `truncated`。诊断文本不写日志或数据库。成功正文及 SSE 中已有的供应商错误事件仍按原样转发，不能视为全文脱敏。本地回归完全模拟网络，没有部署线上函数或调用真实供应商；本修复消除代理丢信息造成的问题，不承诺供应商接受所有客户端。

## 本次修复：代码框复制按钮与 OpenCode 会话

本节用于已有 AIChat 的本次增量更新。代码框现在把长行限制在代码正文内横向滚动，复制按钮留在代码框工具栏。供应商表单新增“此供应商为 OpenCode”与可选 Session ID 前缀；后端为 OpenCode 请求补充 `x-opencode-session` 和本站 `User-Agent`。同一用户的同一对话在续聊、重试、编辑重发和压缩时保持会话标识，新建对话会生成另一标识。直接使用 `opencode.ai` 的已有供应商自动识别；中转域名需要手动勾选。这个选项用于供应商管理中的文字 Chat 与小Bru助手，不扩展“对外 API 代理”和“私人自定义模型”的配置。

按 **SQL → chat 函数 → GitHub Desktop 推送前端 → 网站配置与验证** 更新：

1. 在 Supabase 项目的 **SQL Editor → New query**，打开本目录 [chat-opencode-provider-update.sql](chat-opencode-provider-update.sql)，复制全文、粘贴并点击 **Run**。这份增量脚本仅补充供应商的两个 OpenCode 字段、校验约束和注释，可重复执行，保留现有供应商、密钥引用和对话额度。前提是已有当前 Chat 基础结构；若这次还要首次上线下方生图等尚未部署的功能，请按对应小节执行新版完整 [club-chat-schema.sql](club-chat-schema.sql)，它已经包含这次的两列，无需再单独执行增量脚本。
2. 打开 **Edge Functions → chat → Code → index.ts**，把本目录 [chat-dashboard-index.ts](chat-dashboard-index.ts) 的**全部内容**替换进去，点击 **Deploy updates** 并等待成功。共享代码已打包，无需另外建 `_shared` 文件。只完成本次两项修复无需重新部署 `chat-api-proxy` 或 `club-drive`，保留已有函数鉴权、Secrets 和 CORS 设置。网页更新函数的方式见 [Supabase 官方说明](https://supabase.com/docs/guides/functions/quickstart-dashboard)。
3. 打开 **GitHub Desktop**，选择 `SIA-algorithm-club-site` 和网站实际发布的分支，在 **Changes** 核对改动。填写提交说明（例如 `Fix AIChat code toolbar and OpenCode sessions`），点击 **Commit to 当前分支**，再点 **Push origin**。等待网站原有的托管发布流程完成；GitHub 推送不会替代前两步的 Supabase 操作。前端应包含本次 `chat.css`、`chat.js`、`chat-file-bundle.js`、`chat-admin.html`、`chat-admin.js`、`chat-admin-i18n.js`，以及版本化脚本同步更新的 HTML 引用和 `asset-versions.json`；建议一起提交这些配套文件，避免只推一个脚本留下旧缓存。工作区中若还有此前计划一起发布的生图等改动，按相应功能小节检查依赖后一起推送。预生成文件已在仓库，无需你手动运行构建命令。操作对应 [GitHub Desktop 官方提交与推送说明](https://docs.github.com/en/desktop/making-changes-in-a-branch/committing-and-reviewing-changes-to-your-project-in-github-desktop)。
4. 网站更新后，用超级管理员账号打开 `public/chat-admin.html` → **供应商**，编辑 OpenCode 供应商，按下表保存。模型继续使用供应商实际支持的 model ID；此更新不会自动改动你的线上供应商或模型。保存配置本身不调用供应商。

| 配置项 | 此端点的填写方式 |
| --- | --- |
| 基础 URL | `https://opencode.ai/inference/go/openai/v1` |
| Chat 协议 | 可显式选 **Chat Completions**，请求地址为上述 URL 加 `/chat/completions`；若原有 **Responses** 已可用，也可保留 |
| 认证头 | `authorization`；后端自动加 `Bearer` |
| Supabase Secret 名称 | 保留已经存放该供应商 Key 的现有 `CHAT_KEY_*` 名称；真实 Key 仍在 Edge Functions → Secrets |
| 此供应商为 OpenCode | 勾选；直连域名也会自动识别，中转域名依赖此勾选 |
| OpenCode Session ID 前缀 | 推荐留空自动生成；或填 `sia-chat` 等自定前缀，允许 1–80 位 ASCII 字母、数字、`. _ : -`，以字母或数字开头 |

前缀不是要求你从 OpenCode 控制台获取的登录 Session。本站自动追加按供应商、用户和本地对话隔离的标识，最终请求头形如 `sia-chat-<对话标识>`，无需手工为每个对话创建 Session ID。不要在该字段填 API Key。OpenCode 官方要求每个对话有稳定会话头并使用客户端自己的 User-Agent，API 路径支持 Responses 与 Chat Completions，见 [OpenCode Go 会话要求](https://opencode.ai/docs/console/go/#where-can-i-use-it) 与 [API 基础地址](https://opencode.ai/docs/console/harnesses#base-urls)。

最后在网站按 **Ctrl+F5** 刷新，确认供应商编辑后能回读勾选和前缀。生成一段带长行的代码，在 100% 页面缩放下检查“复制”可见、横向滚动仅发生在代码正文；再在同一个 OpenCode 对话中续聊并检查不再报 `missing_session_id`，新建另一对话也应正常。真实测试会消耗你的供应商额度，请按自己的额度安排；本次开发验证使用本地模拟请求，未操作生产 SQL、部署、真实 OpenCode 调用或 GitHub 提交/推送。

## 文件对应关系

| 本目录文件 | 粘贴位置 |
| --- | --- |
| `club-chat-schema.sql` | SQL Editor → 新建查询 → 全文粘贴 → Run，Chat 数据库更新使用 |
| `chat-opencode-provider-update.sql` | 已有当前 Chat 安装只升级 OpenCode 会话时，SQL Editor 全文执行；完整主 SQL 已包含该增量 |
| `site-service-control.sql` | SQL Editor → 新建查询 → 全文粘贴 → Run，Mingshen Harness 下载配置先执行此脚本 |
| `chat-dashboard-index.ts` | Edge Functions → `chat` → Code → `index.ts`，全文替换后 Deploy updates |
| `chat-api-proxy-dashboard-index.ts` | Edge Functions → `chat-api-proxy` → Code → `index.ts`，全文替换后 Deploy updates |
| `club-drive-dashboard-index.ts` | Edge Functions → `club-drive` → Code → `index.ts`，模型只读工具或 Mingshen Harness 下载配置更新需要全文替换并部署 |

三份 TypeScript 文件都是独立的单文件版本，Chat/代理的共享代码及协议适配器已内联，club-drive 为完整函数源码副本。不要改粘带相对 import 的开发源文件，也不要把不同函数文件拼在一起。只替换一小段旧函数会漏掉其他依赖，必须全文替换。不同升级需要的文件见各节；历史模型只读工具升级不改 SQL，新增 Mingshen Harness 下载配置则必须先执行站点 SQL。

`club-chat-schema.sql` 是完整主脚本 `supabase/club-chat-schema.sql` 的同步副本，不是另一套迁移。只执行其中一份，不需要把两个路径的文件各执行一次。已有安装也需要执行新版完整脚本，以更新供应商协议字段、自定义模型地址约束、90 天 usage 报告/清理 RPC 和定时任务；不要删除重建已有表。配置、额度设置和 quota buckets 保留；超过 90 天且符合安全条件的 usage 将按下节自动物理删除，不能承诺永久保留全部历史记录。

`site-service-control.sql` 同样是完整真源 `supabase/site-service-control.sql` 的同步副本，两条路径只执行其中一份。它与 Chat SQL 是不同脚本，不能用 Chat SQL 代替；仅上线 Mingshen Harness 下载配置不需要额外执行 Chat SQL。站点脚本幂等新增默认空的下载字段与专用读写 RPC，重复执行不会重置已有下载地址或服务设置，不要删除重建配置表。

维护者更新真源后运行 `node tools/build-chat-dashboard-bundles.mjs`，统一重建三份函数 bundle、两份完整 SQL 副本和 OpenCode 增量 SQL，再运行 `node tools/build-chat-dashboard-bundles.mjs --check` 核对。副本不是独立修改入口；这些命令只生成或校验本地文件，不会部署。

## AIChat Office 附件（DOCX/PPTX/XLSX）

这是纯前端本地文本提取功能。发布更新的 `public/chat.html`、`public/assistant.html`、`public/chat.js`、`public/chat-core.js`、`public/chat-i18n.js`、`public/chat-file-bundle.js`（由 `node tools/build-chat-file-bundle.mjs` 生成）、`public/i18n-dict.js` 与版本化静态引用。无需 SQL，也无需重新部署 `chat`。

为使原件在社团云盘留档时保留 `.docx/.pptx/.xlsx` 扩展名，维护者已更新 `supabase/functions/club-drive/index.ts`、重建 [club-drive-dashboard-index.ts](club-drive-dashboard-index.ts)，并扩展归档 mock。若要启用命名扩展，在 Supabase Dashboard → Edge Functions → `club-drive` → Code，将此文件全文替换 `index.ts` 后点击 **Deploy updates**；不需要部署 `chat-api-proxy`，也不执行 SQL。若保留旧 `club-drive` 函数，未知扩展仍会以 `.bin` 归档。

部署后可在 Chat 与小Bru助手本地选择 DOCX/PPTX/XLSX，确认提取出的文本参与对话；不要把旧版 DOC/PPT、加密或损坏文件当作支持格式。原始文件仍通过现有 WebDAV/123 云盘归档，不依赖 Supabase Storage bucket。

## AIChat 在线生图上线（当前交付）

本节覆盖本次生图升级，优先于下方各历史更新中“无需 SQL / 只部署某函数”的增量说明。上线顺序为 **完整 Chat 主 SQL → `chat` → 网站前端 → 超管配置与核对**；不因生图单独重部署 `chat-api-proxy` 或 `club-drive`。若同一轮还要启用 Office 原件扩展名归档，再按 Office 小节部署 `club-drive`。暂停旧版本接收新生成并等待在途请求，先确认动态超管名单与现有表、备份策略；不删除重建表。执行 [club-chat-schema.sql](club-chat-schema.sql) 或真源 `supabase/club-chat-schema.sql` 之一，不要重复当成两套迁移。网页粘贴前维护者须统一重建并检查 SQL 副本和 `chat-dashboard-index.ts`；仓库源码变更不会自动更新这些产物。

1. 完整执行主 SQL，核对无错误；按原有配置保留 `SUPABASE_URL`、`SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`、`CHAT_CORS_ORIGINS` 和引用的 `CHAT_KEY_*`，密钥只存服务端 Secrets。将最新 `chat-dashboard-index.ts` 全文替换到 `chat` Edge Function 并部署，维持函数自身鉴权；网关 JWT 设置按原有网页部署步骤核对。只有本轮还要启用 Office 原件扩展名归档时，才需另外确认 `club-drive` 的 `CLUB_SERVICE_ROLE_KEY`、`WEBDAV_BASE_URL`、`WEBDAV_USERNAME`、`WEBDAV_PASSWORD` 并部署 `club-drive-dashboard-index.ts`。
2. 发布本轮所有前端及版本化引用，至少包括 `chat-images.html`、`chat-images.css`、`chat-images.js`、`chat-images-core.js`、`chat-images-store.js`、`chat-images-i18n.js`、重建的 `chat-images-file-bundle.js`、Chat 入口与管理页 HTML/CSS/JS/i18n、相关共享资源及 Service Worker。`file://` 包不消除认证、存储和 Origin 限制；离线壳不提供离线生成，认证接口和图片结果不缓存。
3. 动态超级管理员在 Chat 管理页配置 provider 与 **用途为 image 的 model**，填写供应商真实 model ID、启用状态、成员可见范围及 image 配置；文本 Chat/助手只使用 `chat` 用途，生图只使用 `image` 用途，猜 UUID 不能跨用途或越权调用。图片输入能力 `supports_images` 指的是聊天附件，不等同生图模型。供应商凭据只填写 `CHAT_KEY_*` Secret 名称。按供应商实际接口选择 images、responses、chat 或 custom 的请求格式及能力（尺寸、质量、参考图、透明背景、单批上限等），不要假定所有供应商支持。
4. 地址须为公网 HTTPS 且符合服务端校验。可用供应商精确 endpoint，或版本根 `/v1` 按所选格式追加 `/images/generations`、`/responses` 或 `/chat/completions`；provider 的独立图片协议选 `images_generations` 时，非 custom 图片模型固定走 Images `/v1/images/generations`，不改变文字 Chat 的 `api_protocol`。图片返回格式 `response_format` 可选 `url` 或 `b64_json`，默认 `b64_json`；服务端会在上游 `data` 项中寻找第一个可用图片结果，经过图片校验后统一回传 Base64 供工作台预览/下载。模型表单的“从当前供应商拉取模型”只提交 provider ID，由服务端读该供应商配置与 Secret 后调用 `/v1/models`；响应只返回规范化的模型 ID/name，不接收浏览器 URL/Key，也不会自动保存。编辑图片可单独配置 edit endpoint。生图 Responses 兼容供应商**明确配置的单数 `/v1/response`**，会原样请求，不自动改成复数；这不改变下文普通文本 Chat/对外代理仅支持标准复数 `/responses` 的规则。自定义 URL、返回路径/字段映射均须按实际供应商核实，不能据此声称兼容所有接口。若使用图片 URL 返回，必须在模型 `media_hosts` 明确添加允许抓取的 HTTPS hostname；图片抓取不转发供应商认证头、不跟随重定向，并校验公网 DNS、图片格式/尺寸与响应体积。DNS 预检与实际 fetch 之间仍有 DNS rebinding 残余窗口，当前运行时不能固定连接到已验证地址，故不能声称风险完全消除。优先使用 Base64 图像结果。
5. 在生图额度区设置全站每日与成员默认每日按张上限，必要时按 UUID 配个人覆盖。两项默认均为 **0（禁止生成）**，`null` 为不限；每天北京时间 00:00 重置。它独立于聊天 token 日/周/月额度，不是金额硬上限。批量先按张预留，逐张请求，成功按张计数；供应商明确 4xx 拒绝会立即失败并释放本站额度。已派发但超时、断线或结算不明的请求最多占额 10 分钟，再自动转为失败并释放本站额度；这不代表供应商没有生成或计费，不能作为供应商账单证明。SQL 每次准入也会惰性结算到期槽位，并由 pg_cron 每分钟执行 `select public.chat_image_expire();`；若 pg_cron 无法启用，需设置外部每分钟调度。供应商 HTTP 错误详情仅在当前页面显示有界脱敏文本，不留在审计或本机历史。工作台每分钟查询在途批次状态以更新本地历史。

提示词最多 12000 字符；每批最多 10 张且受模型配置限制；参考图最多 4 张、单张 5 MiB；生成图片单张最多 16 MiB，PNG/JPEG/WebP，最大边 4096、最多 16777216 像素且可被模型配置收紧；请求体上限 32 MiB、读取限时 10 秒，上游约 80 秒与整次约 110 秒限制以及平台限制均可能更早终止。供应商账单与自身限额才是费用核对依据，取消不保证上游停止。

生成记录及**真实图片 Blob**按账号保存在本机 IndexedDB，提示词、参考图与生成图也经 `club-drive` 留档至社团 123 云盘 `Chatdata/<用户目录>/images/`，二进制按哈希保存，JSON 为快照；仅删除本机不删除云盘；删除本机不依赖云盘在线，尚未完成留档的内容删除后无法再从此浏览器自动重试。留档受存储、网络、权限与配额影响，失败显示待留档并可重试，不应承诺必达或跨设备自动恢复。服务端也尝试留档；敏感内容不应提交。生图管理统计窗口为最近 90 天，**只是统计/查询窗口，不自动删除生图记录、额度历史或云盘文件**；下文历史文本 Chat usage 的 pg_cron 物理清理是独立策略，不能套用到生图。

上线后先用 mock 核对隔离、额度、媒体及留档，再在获得单独费用授权后进行最小真实生图并核对供应商账单、图片和 123 盘；本文不声明已经在线执行 SQL、部署、调用真实供应商或确认真实云盘留档。

## Mingshen Harness 产品页与下载配置（历史交付）

部署顺序固定为 **站点 SQL → `club-drive` → 网站前端 → 超管设置下载地址**。这是本次功能的完整范围，不适用后文历史更新中的“不改 SQL”说明；无需仅为本功能重新部署 `chat` 或 `chat-api-proxy`。

1. 在正确项目的 **SQL Editor → 新建查询**，全文粘贴本目录 [site-service-control.sql](site-service-control.sql)，点击 Run。已有站点保留原表、原配置和已有下载地址；若报错，保留错误信息并先解决，不通过删表重建绕过。
2. 在 **Edge Functions → Secrets** 核实 `CLUB_SERVICE_ROLE_KEY` 已配置，及平台已有 `SUPABASE_URL`、`SUPABASE_ANON_KEY`。不能只配置名称不同的 `SUPABASE_SERVICE_ROLE_KEY`，也不要把服务端密钥放入前端或下载地址字段。将完整 [club-drive-dashboard-index.ts](club-drive-dashboard-index.ts) 全文替换到 **Edge Functions → `club-drive` → Code → `index.ts`**，点击 Deploy updates。
3. 在 **`club-drive` 的函数配置**中关闭网关 JWT 验证（通常显示为 **Verify JWT with legacy secret** / **Verify JWT**），保存。产品页公开读必须允许未登录访客进入 handler；若保持网关验证开启，无有效成员 JWT 的公开读取可能在进入函数前被拒绝。关闭的是网关预校验，不是保存权限：handler 仍通过 Auth 验证用户，再调用 `requireSuperAdmin()`；成员、普通管理员与未登录用户均不能写入。不要为此开放浏览器对配置表或下载 RPC 的直接写权限。
4. 按网站原有网页发布方式发布前端资源：新增 `public/mingshen-harness.html`、`public/mingshen-harness.css`、`public/mingshen-harness.js`、`public/assets/mingshen-harness/workspace.webp`，以及本轮更新的 `public/admin-hub.html`、`public/chat.html`、`public/chat.css`、`public/chat-i18n.js`、两份 `public/i18n-dict-*.js` 和重建的 `public/i18n-dict.js` 等关联静态资源。本轮 Chat 仅更新静态入口与词典，没有控制器变化，不需要重建 `public/chat-file-bundle.js`。建议完整发布这一轮站点资源，保留目录和版本化引用，避免遗漏共享依赖。Supabase 函数部署不会自动更新网站。
5. 用超级管理员账号登录网站，打开 **`public/admin-hub.html` → Mingshen Harness** 标签，填入无需登录可访问的 Windows HTTPS 下载直链并保存；点击“清空并使用仓库”则清空配置。地址只允许完整 HTTPS 绝对 URL，最长 2048 字符，不允许凭据、控制字符、反斜杠或内部空白；纯空白 trim 后清空。不要把这项配置填进“网站服务运行”表单，两者独立保存。
6. 退出登录或使用隐身窗口，打开 **`public/mingshen-harness.html`**，确认公开读取后的下载按钮目标正确；只检查链接与响应，无需下载安装包。未配置、读取失败、旧后端或非法返回时，按钮回退到 [GitHub 仓库](https://github.com/SkyH1aa/MingshenHarness)。保存地址不会探测资源、转存文件或强制下载；实际下载行为由资源服务器的响应头决定。

接口均为向 `https://<项目>.supabase.co/functions/v1/club-drive` 发起 JSON POST：

| 用途 | 请求体 | 权限与成功响应 |
| --- | --- | --- |
| 公开读取 | `{"action":"mingshen_harness_download_get"}` | 无需登录，`{"downloadUrl":"..."}`；未配置或配置行缺失时为空字符串 |
| 保存 / 清空 | `{"action":"admin_mingshen_harness_download_set","downloadUrl":"https://..."}`；清空传 `""` | 有效登录且为超级管理员，成功返回 `{"downloadUrl":"..."}`；未登录/非超管为 403，非法字段或 URL 为 400 |

公开读取不返回审计身份或其它站点设置；公开请求只带 `action`，保存只带 `action` 与 `downloadUrl`，额外字段拒绝。保存只更新下载字段及服务端审计时间/已验证用户 ID，不改服务开关，不发送停服广播；缺行时原子补种默认配置。下载 RPC 仅授予 `service_role`，浏览器经 Edge Function 读取，不应直接调用数据库 RPC。若匿名读仍报网关 401，先核对 `club-drive` 的 Verify JWT 开关；若进入 handler 后报读取失败，核对站点 SQL、函数版本和 Secrets，不要扩大数据库权限。

本地已通过真实 Deno handler mock 的 10 项测试（无网络权限）、生产 handler 类型检查及 pglast SQL / PL/pgSQL 解析。它们不能证明目标项目已执行迁移或已正确配置网关；本次只交付本地文件，未执行线上 SQL、部署、真实下载或供应商调用。

## 网页操作顺序（Chat 完整安装）

1. 确认打开的是正确的 Supabase 项目。更新已有服务时，先暂停新请求并等待当前生成结束。
2. 打开 SQL Editor，新建查询，将本目录 `club-chat-schema.sql` 的全部内容粘贴进去并运行。项目需已有社团账号和成员资料表；若 SQL 报错，保留错误信息，不要用删表来解决。
3. 在 Edge Functions 的 Secrets 页面配置或确认已有 Secrets。实际供应商 Key 只能保存在这里，不要粘进 TypeScript、SQL、网站脚本或模型配置。
4. 分别打开 `chat` 和 `chat-api-proxy` 的代码编辑器，将对应单文件全文替换进 `index.ts`，各自点击部署更新；尚不存在的函数可以在网页编辑器创建，名称必须准确。**已有部署仅升级 usage90day 时，只需全文替换 `chat-dashboard-index.ts` 并部署 `chat`**；代理行为未改变，不必仅为此重部署 `chat-api-proxy`。
5. 在两个函数各自的配置中关闭网关 JWT 验证（通常显示为 **Verify JWT with legacy secret** 或类似名称），保存设置。函数自身仍验证身份：`chat` 验证成员 JWT 和权限；代理验证 `cap_` 访问密钥。尤其代理 Key 不是 Supabase JWT，若保留网关验证会在进入函数前被拒绝。
6. 发布网站仓库中已经更新的前端脚本。Supabase 的 SQL / Edge 编辑器不负责更新你的静态网站；这一步按网站原有的网页发布方式完成，不要求使用 CLI。仅升级 usage90day 时发布 `public/chat-admin.html`、`public/chat-admin.js`、`public/chat-admin-i18n.js`，成员页脚本和 `public/chat-file-bundle.js` 不因本功能改变。
7. 打开网站 Chat 管理页配置供应商和模型。保存配置不会自动调用供应商；“测试调用”会产生真实请求，只有你确认后再执行。

## 社团 AI 助手更新

本次助手功能需要同时更新数据库、`chat` Edge Function 和网站静态文件。下节“安全加固更新”中的“不需要执行 SQL”仅指此前那一轮加固，不适用于本次助手更新。

1. 在 SQL Editor 执行本目录最新完整 `club-chat-schema.sql`。保留已有表和记录，不删除重建。助手配置初始关闭，资料导入只产生草稿。
2. 将本目录 `chat-dashboard-index.ts` 全文替换到 Edge Functions → `chat` → `index.ts`，部署更新。共享检索逻辑已内联，不需要在 Dashboard 新建 `_shared` 文件。此次助手不改变对外 API 代理，已有最新版代理不需要仅为助手重新部署。
3. 发布更新的网站静态文件，包含助手页面、启动器、样式、i18n、Chat 共享控制器与存储、重建的 `chat-file-bundle.js`、管理页文件和接入入口的页面。完整发布仓库的站点资源可避免遗漏相对依赖。
4. 使用动态超级管理员账号打开 Chat 管理页的“社团助手”区域，选择已启用、面向全部绑定成员开放的模型。供应商仍由模型关联，真实密钥只在 Edge Secrets 中维护。
5. 选择 [资料种子 seed.json](../assistant/seed.json) 导入草稿，按照 [来源清单](../assistant/source-manifest.json) 核对每条资料与出处，发布资料版本，再启用助手。初始种子含 14 篇中文草稿，尚未在线发布；ECA 时间等静态说明须核实现行安排。导入和保存配置不调用上游；实际问答、压缩及手动测试会使用供应商与共享额度。
6. 用绑定成员账号确认悬浮入口、问答来源、附件、压缩和跳页恢复；再检查未绑定账号不能发送。资料或模型未配置时，成员侧应显示助手暂不可用，不会自行选择其它模型。

助手与普通 Chat 共用账户额度、黑名单和生成并发租约，但本地历史使用独立数据库。收起窗口可继续生成，跳页会请求取消并保留已保存内容。取消通知无法保证供应商立即停止或不再计费。资料草稿不会影响当前发布版本；发布和回滚影响后续请求，历史回复保留当轮来源。

HTTP(S) 是正式运行环境。`file://` 仍受浏览器本地存储、认证、PDF 模块加载以及后端 `Origin: null` 放行条件影响；单文件脚本包不能消除这些平台限制。不应为绕过本地加载问题而放宽正式网站鉴权或消息来源验证。

本地自动化、浏览器实际检查及未覆盖边界见 [助手验证与交付记录](../assistant-validation/README.md)。此轮未自动部署、导入或发布线上资料。

### 已安装助手的资料校准与小Bru预设更新（2026-10-19）

这次更新不改 SQL 表或 RPC，已有助手数据库无需重复执行 SQL。网页方式将最新 `chat-dashboard-index.ts` 全文替换到 `chat` 并部署，以更新服务端小Bru身份、历史资料和导航边界；代理不受影响。然后发布本轮静态改动，尤其是 `chat-admin.js`、`chat-admin.html`、`chat-admin-i18n.js` 和新增依赖 `assistant-preset.js`，以及助手命名、指引、个人中心、首页及字典文件。

管理页超管鉴权成功后自动读取已有助手数据，切换 tab 不重复加载或覆盖未保存草稿；失败和版本冲突仍需显式刷新。点击“填入小Bru预设”，审核欢迎语、建议问题与补充系统指令，再点击“保存助手配置”。按钮保留当前模型和启用状态，不自动保存或发布。预设也提供 [可复制提示词](../assistant/system-prompt.txt) 和 [三字段配置副本](../assistant/config-preset.json)；配置副本不是知识库文档，不要选进“导入 JSON”。

重新导入新版 [seed.json](../assistant/seed.json) 并提交导入，相同 slug 会更新现有 14 篇草稿，其他自建资料不会被删除。检查自建资料是否仍有旧入口，最后“发布不可变版本”才会切换现行知识和已保存配置。仅更新仓库文件、选中文件或保存草稿都不会更新正在使用的发布版本。发布后建议新建对话核对签到入口；旧对话仍保留原回答/来源，但本轮服务端规则要求当前发布资料优先于旧回答和摘要。

逐篇证据、修正文案与复测范围见 [知识校准记录](../assistant-validation/knowledge-refresh.md)。

### 已安装助手的数学排版与实时只读查询更新（2026-10-19）

这一轮不改 SQL，已有当前助手数据库无需重新执行 SQL；只需更新 `chat` 函数、网站静态资源与审核后的助手预设。尚未安装助手的项目仍按上面的首次安装步骤处理。

1. 在 Supabase 网页 Edge Functions → `chat` → Code，将本目录 `chat-dashboard-index.ts` **全文替换**到 `index.ts` 后部署。实时适配器和共享助手规则已内联，不必新建 `_shared` 文件。已有最新版 `chat-api-proxy` 无需为这轮更新重新部署。
2. 按网站原有方式发布静态文件：`public/chat.html`、`public/assistant.html`、`public/chat.js`、`public/chat-core.js`、`public/chat-file-bundle.js`、`public/chat.css`、新增的 `public/chat-math.js`、`public/assistant-i18n.js` 和 `public/assistant-preset.js`。同时完整发布 `public/vendor/chat/katex/`，包括 JS、CSS、LICENSE 和全部字体，保持相对目录；只发布 KaTeX 的 JS 会造成公式或字体缺失。运行时不从外部数学 CDN 加载。
3. 在管理页点击“填入小Bru预设”，审核后保存配置；新版 [seed.json](../assistant/seed.json) 可按原有流程导入并审核草稿，然后发布不可变版本，使提示词与能力说明同步。保留自建资料，检查其中是否仍写着“完全不能实时查询”。[config-preset.json](../assistant/config-preset.json) 仍是三字段配置参考，不能当知识 JSON 导入。重新打开助手会刷新 catalog；保存或发布配置不会改写旧对话。
4. 实时读取复用项目现有 `club-drive` 普通成员只读动作和公开排行榜；使用平台已有 `SUPABASE_URL`、`SUPABASE_ANON_KEY` 及当前已验证成员 JWT，不需要新增管理密钥或扩大权限。适配器固定本仓库项目主机；目标项目不匹配、现有端点未部署或权限不允许时返回不可用，不回退到管理员读取。
5. 部署后用绑定成员核对公式排版、当前公告/活动、姓名积分和六个榜单的来源时间及范围；管理员使用助手时也不得出现额外后台字段。真实问答会调用已配置供应商并使用共享额度，本次本地验收没有执行这一步。

只读范围是已发布公告/活动、姓名与积分、五子棋累计积分、俄罗斯方块普通/人机、贪吃蛇普通/人机和行于无垠总分。普通与人机榜独立；未说明类型时澄清。单榜默认前 20 名、最多 50 名，六榜同查每榜最多 10 名；姓名重名不猜账号。整体读取最多 5 秒，失败、维护、空结果、重名及截断均不得当作完整实时事实。实时读取在额度与租约准入后发生，catalog 与压缩不查询业务数据；来源正文不放入响应头。

本轮精确验证范围、权限及平台限制见 [数学与实时查询验收记录](../assistant-validation/markdown-live-query.md)。`file://` 包仍依赖页面旁边的本地 KaTeX 资源，并保留前述认证、Origin 和模块加载限制；没有把本地文件端到端标为已验收。

### 两阶段语义只读流程（2026-10-19，取代原生工具循环要求）

已批准的流程为：第一次普通模型请求仅生成 JSON 计划 → 服务端严格验证整个计划并执行至多两个固定读取 → 第二次模型请求生成最终回答。服务端在普通 Prompt 中提供固定规则、读取名称、用途和 JSON 参数定义，不要求供应商支持原生函数/工具调用或专用 JSON 模式。供应商必须支持所选协议（Responses、Claude Messages 或 Chat Completions）的普通 SSE，且规划响应必须是有效计划。

计划只能选择 `query`（一次列出1–2个读取）、`clarify` 或 `answer`。未知字段、非法 JSON、未知读取、非法参数或超额读取明确失败，任何读取都须等完整计划验证通过后执行。最终模型不得追加读取。正常完成的助手问答恰好两次模型请求，包括不需要读取或需要澄清的情况；校验失败、超时、取消或预算不足可提前结束，不重试规划或发起第三次请求，不假装查询或自动改用其它 Key。

比如“当前积分榜谁最高”选择积分降序第一页，“五子棋谁分数最低”选择总分升序第一页；最低分在数据库端排序，不是从前20名里选最低。读取范围仍为 `read_member_points`（姓名/积分）、`read_game_leaderboard`（六榜及允许的公开指标）、`read_published_content`（仅已发布公告/活动）。每页最多50条、页码最多100；不遍历全榜，不提供后台隐私或修改权限，不允许模型拼表名、URL、SQL、RPC。管理员使用助手仍只有普通成员级数据范围。

一次提问共用一个 request_id、一次额度准入、一个租约和一条审计；预留覆盖两次输入及有界计划/结果上下文，两次请求共享输出总预算，规划也计费，并须为最终回答留出预算。实际 usage 合并结算；缺失完整 usage、已启动后的失败/取消沿用保守计量，不能只结算较小的部分用量。每日准入仍读取当天 UTC 日桶（北京时间08:00重置），不读取管理页的90天 token 汇总。请求发出前若 `upstream_started` 标记失败，服务端只在数据库确认仍为 `audited` 且没有上游/usage证据时退款。额度保存只更改上限，不会清理此前已经记入日桶的用量或未结算预留。

规划、读取和最终回答共用120秒整体期限，保留更短的平台限制与取消传播。一个计划最多两个读取，每个读取最多5秒、原响应64 KiB、返回 envelope 6000字节，汇总 evidence 最多16000字节；计划 JSON 最多8192字节。请求12 MiB、每次上游 SSE 2 MiB等限制保留。规划请求移除 `reasoning` 和 `include`，Claude Messages 规划阶段显式关闭 thinking；最终回答保留模型配置的 thinking/reasoning，并共享剩余输出预算。因此只需为最终回答保留 Claude enabled thinking 的最低输出空间，不要求双份思考最低预算。静态检索的完整有界资料段落保留到最终回答，而非只传来源卡片或规划摘要。两阶段共用同一份折叠后的多轮历史（旧 assistant 消息作为不可信文本，不再原样重放），避免兼容网关在第二问拒绝历史消息；代码块包裹的单份 JSON 计划可恢复。规划输出非法或超限时不执行任何读取，而是由第二次请求诚实说明本轮无法完成，不再显示成网络故障。

`catalog` 与压缩不查询业务数据。服务端收集来源和最终回答后发送标准 Responses SSE；准备期间界面保持生成状态，首字可能更晚。规划 JSON、文字/分析和内部参数隐藏，不发送给前端或保存到浏览器历史；只保留最终回答及来源，来源响应头不含数据行和原始筛选值。

两阶段运行时已接入 Chat。以下是本轮公告查询和榜单指定姓名过滤修复的增量部署范围：**不改 SQL、不执行 SQL，不更新助手模型/预设配置，也不调用真实供应商。**

1. 在 Supabase Dashboard → Edge Functions → Secrets **明确确认 `CLUB_SERVICE_ROLE_KEY` 这一名称存在**。`club-drive` 仍读取该名称，本轮没有增加回退到 `SUPABASE_SERVICE_ROLE_KEY` 或其它名称的代码；仅有平台的 `SUPABASE_SERVICE_ROLE_KEY` 不满足此检查。缺失时由管理员在 Secrets 安全配置，值不得写进文档、代码、前端或模型配置。流程不引入新的密钥类型，也不扩大权限。
2. 将完整 [chat-dashboard-index.ts](chat-dashboard-index.ts) 替换到 `chat` → `index.ts` 并部署。该 bundle 包含公告规划约束、榜单指定姓名过滤、空答复保底、分类精确过滤和正文校验/截断逻辑。
3. **同时**将完整 [club-drive-dashboard-index.ts](club-drive-dashboard-index.ts) 替换到 `club-drive` → `index.ts` 并部署。`club-drive` 内含独立的只读查询副本；两边必须使用同一轮生成的 bundle，不能只更新 `chat`。保留原有鉴权设置和其它动作。
4. 本轮不需要重新部署 `chat-api-proxy`，不需要执行 SQL，不需要更新助手模型、预设、seed 或重新发布知识版本。若此前环境尚未部署 `assistant_read_query`，先按上方首次只读查询升级步骤完整部署 `club-drive`。
5. 若尚未发布此前的浮窗尺寸修复，还需按网站原有方式发布 `public/assistant-launcher.js` 与 `public/assistant-launcher.css`；本轮公告查询本身不改变这两个文件。
6. 部署后用绑定成员分别验证：无分类查询“社团公告”、五种分类查询、确实无匹配时的空结果、公告正文过长时的正常截断，以及“查询指定昵称的五子棋排行榜”与不带昵称的前几名查询返回一致。真实模型语义、目标项目权限和线上数据仍须独立核对；本地模拟不能证明线上结果。

此前仅切换两阶段后端的部署说明仍适用于只更新 `chat` 的历史场景，但不适用于本轮公告过滤修复，因为本轮同步修改了 `club-drive` 的独立副本。

## AI 聊天归档（管理留档）

AIChat 与 AI 助手会在每次选中附件时、以及每轮回复进入终态（成功、失败、取消、中断）后，把该用户两个本地库的全部会话合并成一份时间戳快照，写入 123 云盘 WebDAV 的 `Chatdata/` 下。附件二进制按 SHA-256 单独存放，快照只保留引用，避免每轮重复上传历史附件。

- 目录：`Chatdata/<Supabase用户uuid>_<登录用户名>_<绑定中文姓名>/<北京时间YYYY-MM-DD>/`；未绑定社员资料时省略姓名段。WebDAV 根目录就是 `clubdata`，因此实际盘内路径为 `clubdata/Chatdata/...`。
- 快照文件名：`<北京时间HHmmss>_<毫秒>_<chat|assistant>[_pNofM]_<4位随机>.json`，秒级时间戳，保留该目录下此前全部快照，不覆盖旧文件。
- 附件：`Chatdata/<目录>/attachments/<哈希前2位>/<sha256>.<扩展名>`，同一用户同一内容只存一份，跨日期共享；服务端会重新计算哈希，不信任客户端声明值。
- 上传失败静默重试于下一次触发，不影响对话；不在界面显示任何归档提示。快照按 6 MiB 分片，单片上限 24 MiB，附件单片上限 6 MiB。
- 服务端只按登录用户推导路径，客户端无法指定目录；归档接口仍要求有效 Supabase 会话，且不读取或改写任何现有业务表。
- 隐私文案已由“仅保存在本机”改为“本机保留，社团存档”，未披露路径与触发细节。

部署范围：**只需更新 `club-drive` 与前端静态文件，不改 SQL、不改 `chat`。**`chat` 函数接收的对话请求与两阶段查询逻辑均未变化，归档由浏览器在本地另发 `club-drive` 请求完成。

1. 将完整 [club-drive-dashboard-index.ts](club-drive-dashboard-index.ts) 替换到 `club-drive` → `index.ts` 并部署；保留既有 `WEBDAV_BASE_URL`、`WEBDAV_USERNAME`、`WEBDAV_PASSWORD`、`CLUB_SERVICE_ROLE_KEY` 配置。
2. 按网站原有方式重新发布 `public/chat.js`、`public/chat-core.js`、`public/chat-i18n.js`、`public/assistant-i18n.js`、`public/chat.html`、`public/assistant.html` 与重建后的 `public/chat-file-bundle.js`。
3. 用绑定成员验证：添加附件后盘内出现 `attachments/` 文件；完成一轮回复后出现当天的 JSON 快照；AIChat 与助手各自触发后，快照同时包含 `store: "chat"` 与 `store: "assistant"` 会话。
4. 首次写入会自动创建 `Chatdata`、用户目录、日期目录和附件子目录；若 123 云盘对 `MKCOL` 返回 405/409 视为已存在，不会中断归档。
5. 本地已通过归档 API 与 UI 触发回归，但没有连接真实 123 云盘或线上 Supabase；实际盘内路径、配额与权限仍须首次上线后核对。

审计 `error_code` 只记录安全类别：计划解析/校验/大小为 `assistant_plan_json`、`assistant_plan_invalid`、`assistant_plan_arguments`、`assistant_plan_size`；规划调用为 `assistant_plan_http`、`assistant_plan_network`、`assistant_plan_stream`、`assistant_plan_usage`；回答调用为 `assistant_answer_http`、`assistant_answer_network`、`assistant_answer_stream`；预算与上限为 `assistant_output_budget`、`assistant_context`、`assistant_request_size`、`assistant_evidence_size`，未分类兜底为 `assistant_plan_failed`。不记录原始计划、参数/结果、供应商正文或密钥，错误类别不证明读取成功或可退款。

契约及错误说明见 [两阶段只读记录](../assistant-validation/semantic-read-tools.md)。本地离线通过193项真实 handler mock 集成用例、126项计划与三协议 SSE 测试、固定只读执行器及保留旧路径回归；类型检查、Dashboard bundle 源码一致性和差异检查通过。浮窗放大尺寸已在本地无头 Chrome 的 1440x900、1920x1080、1024x768 视口实测为 50%x50%（面积 25%）并居中。没有发送真实模型请求或部署，不以本地结果保证供应商语义质量或线上权限。

## 生成租约卡死修复（“请先停止当前生成”）

现象：Claude 调用失败（例如未连 VPN 无法访问上游）后，之后再发任何消息都提示“请先停止当前生成”，刷新页面也无效。

原因在服务端 `chat_generation_leases`：每个账号同一时间只允许一个生成，租约原本固定 15 分钟且不续期也无超时。上游卡住、请求被平台终止或结算失败时租约不被释放，后续请求一律收到 409 `busy`；浏览器刷新只清理本地状态，清不掉数据库租约。

修复：

- 租约基础时长缩短为 **3 分钟**，流式输出每 30 秒按真实进展续期，正常长回答不会丢锁。
- 上游响应头等待设 **90 秒**超时，超时按 `upstream_timeout` 结算并释放租约。
- 流在输出中途静默超过 90 秒时，按 `upstream_idle` 结算并断开，不再无限占用连接与租约。
- 只有审计行已经到达终态时，才允许强制释放租约；**结算失败仍保持原有的保守预留与 fail-closed 语义，不退款、不改额度**。
- 前端新增“等待模型响应超时”提示，不再一律显示笼统的请求失败。

部署范围：需要**重新执行完整 Chat SQL** 并重新部署 `chat`，再发布前端：

1. 在 Supabase SQL Editor 执行 `docs/chat-deployment/club-chat-schema.sql`（幂等，新增两个 RPC 并调整租约时长）。这是本轮唯一需要执行 SQL 的部分。
2. 将 [chat-dashboard-index.ts](chat-dashboard-index.ts) 替换到 `chat` → `index.ts` 并部署。`chat-api-proxy` 与 `club-drive` 本轮不需要重新部署。
3. 重新发布 `public/chat.js`、`public/chat-i18n.js` 和重建后的 `public/chat-file-bundle.js`。
4. 验证：断开 VPN 让 Claude 调用失败，等待错误出现后直接再发一条消息，应能正常发起而不是提示“请先停止当前生成”。若上游 90 秒内不返回响应头，应看到超时提示，且之后仍可继续发送。

已卡住的账号在部署 SQL 后最多等待 3 分钟自动解锁；无需手工清理租约表。

### 整流重启按钮

设置面板的“本对话”分组新增 **整流重启**（仅当前登录账号生效）。用途是当用户遇到“请先停止当前生成”且不想等待时手动恢复：

- 先在浏览器内中止本页所有进行中的生成与上下文压缩，把这些轮次标为已取消并写回本地。
- 再调用服务端 `generation_recover`（仅允许该动作、无参数），由 `chat_recover_generations` 删除**该登录用户自己的**生成租约。若线上尚未执行本轮 SQL，服务端会用 service role 直接删除同一 `user_id` 的租约作为兜底，因此按钮不依赖 SQL 先上线也能生效；两种路径都只按登录用户 UUID 过滤。
- 不删除对话、不修改额度或配额预留、不影响其他账号。尚未结算的请求仍保留原有的保守用量预留。
- 会同步终止当前账号正在生成的对话；已完成的历史不受影响。按钮不受“忙碌”状态禁用，因此卡住时仍可点击。

部署该项同样需要执行本节前面的完整 Chat SQL 并部署 `chat`，再发布前端 `chat.js`、`chat-i18n.js`、`chat.css`、`chat.html`、`assistant.html` 与重建后的 `chat-file-bundle.js`。

## 安全加固更新（Chat 与对外代理）

已有当前三协议/usage90day 版本时，本次只需在 Dashboard **分别全文替换并部署两个 Edge 文件**：`chat-dashboard-index.ts` → `chat`，`chat-api-proxy-dashboard-index.ts` → `chat-api-proxy`。本次未修改 SQL，也不需要为这轮加固重新执行 SQL 或发布前端。尚未安装前述功能的项目仍按完整部署步骤执行。两个 bundle 已包含新的共享请求体读取器，不必另建 `_shared` 文件。

- Chat 管理操作只信任 `club_super_admins` 中匹配已验证用户 UUID 的记录。空表、缺表、读取失败或畸形结果一律拒绝，不再按初始管理员邮箱回退。部署前确认应保留的管理员已经在动态名单中；邮箱本身不再授予 Chat 管理权限。其他站点的管理员引导逻辑不在本次改动范围。
- 两个入口均按实际流入字节限制请求体为 **12 MiB**；省略或低报 `Content-Length` 不能绕过，非法长度也返回 `413 request_too_large`。固定大小聚合块避免大量微小分片长期驻留。
- Chat 读取请求体最多 **10 秒**；客户端取消或读取超时返回 `504 timeout` 并取消读取。该 10 秒只限制上传读取，不是模型生成时间限制。慢速网络上传大型附件可能触发超时。代理读取继续使用原有整条请求最多 120 秒的 deadline，不另加 10 秒限制。
- PowerShell / curl / SDK 携有效成员 JWT 或有效 `cap_` Key 直接调用是设计能力，不是漏洞。CORS 不能防止命令行调用，也不能替代服务端认证。页面维护遮罩不是 API 总闸；需要停止付费调用时，停用供应商/模型或代理路由，必要时撤销代理 Key，并等待在途请求结束。

验证范围与剩余边界见 [安全加固报告](../chat-validation/security-hardening.md)。这只是本地代码和部署材料更新；未自动部署到你的 Supabase 项目。

## 可折叠思考内容的前端更新

已部署当前三协议后端时，本次思考展示只需发布静态文件：`public/chat-core.js`、`public/chat.js`、`public/chat.css`、`public/chat-i18n.js` 和重建后的 `public/chat-file-bundle.js`。页面 HTML 不需要调整；不需要为此执行 SQL 或重新部署 Edge Functions。旧后端若尚未具备三协议思考转发，应先按上述完整部署步骤更新。

折叠区展示供应商实际返回的 thinking / reasoning / reasoning summary，并随浏览器本地会话保存。仅开启模型思考强度不保证上游返回可读内容；没有返回时不会出现空的思考区，也不能从加密推理或签名恢复内部过程。普通正文和搜索结果不会自动归为思考；只有明确的开头 `<think>…</think>` 块会分离。复制答案和后续普通对话上下文不包含展示用思考文本。具体支持范围与本地验证场景见 `../chat-validation/README.md`。

## 90 天 usage 汇总与无人访问时的自动清理

本功能升级顺序是**完整 SQL → `chat` Dashboard 单文件 bundle → 管理页 HTML/JS/i18n**。函数仍在服务端校验成员 JWT 与动态超级管理员，报告和清理 RPC 仅授予 `service_role`；不要把 RPC 或审计表权限开放给浏览器角色。

`admin_usage` 返回原有 `usage,page,pageSize,total`，新增 `summary:{total_records,total_tokens}` 和顶层 `window_start,window_end`。`total` 是日期筛选后的全部记录数；summary 统计整个滚动窗口，翻页、改变每页数量或日期条件都不改变其统计范围。窗口按 `started_at` 的 UTC 时间计算为 `[asof−2160h,asof)`，包含恰好 90 天的起点，排除 as-of 及未来记录；不会按本地日历或月边界取整。`total_records` 为数字，`total_tokens` 为精确十进制字符串，`null` token 不参与求和但真实记录仍计数，没有已知 token 时返回 `"0"`。管理页通过 `admin_usage` 读取汇总，无需新增 `admin_get` 字段。

SQL 安装清理函数与每小时运行的命名任务 **`chat-usage-retention-90d`**，重复执行脚本会幂等更新任务。若 `pg_cron` 扩展可用，脚本会尝试安装/启用并安排任务；扩展不可用、安装失败或 scheduling 失败会在 SQL 结果中给出可见 warning。必须核对任务已安装且 active，并在后续运行记录中检查成功；看到 warning 时不能当成自动清理已经生效，需要先解决扩展/权限/任务配置或提供等价的受控定时调用。管理读取不执行删除，也没有依赖访客的清理兜底。

在同一项目的 **SQL Editor → 新建查询 → Run** 执行以下只读查询，确认恰有一条命名任务、`schedule` 为 `0 * * * *`、`command` 调用 `public.chat_cleanup_usage()`，且 `active` 为 `true`：

```sql
select jobid, schedule, command, active
from cron.job
where jobname = 'chat-usage-retention-90d';
```

等待下一次小时任务后，查询最近执行记录，核对 `status` 为 `succeeded`，失败时查看 `return_message`：

```sql
select r.jobid, r.runid, r.status, r.return_message,
       r.start_time, r.end_time
from cron.job_run_details as r
join cron.job as j on j.jobid = r.jobid
where j.jobname = 'chat-usage-retention-90d'
order by r.start_time desc
limit 10;
```

刚安装还没有执行记录是正常的；任务列表为空、`active=false`、查询报 `cron` 对象不存在或到时仍没有成功记录，都需检查安装 warning、扩展/权限及任务配置，不能据此确认自动清理已生效。

SQL 安装阶段不会立即删除。**部署后的首次定时清理执行时**，符合条件的旧记录会被不可逆地物理删除；这是用户明确要求的保留策略。条件为 `started_at` 超过 90 天、状态已终结、`finished_at` 非空、没有 reservation 或 reservation 已结算，并且没有未过期 lease；删除关联 allocation、已结算 reservation、过期 lease，再删除 usage。未完成或未结算的内部计量记录继续保留以允许迟到结算，即使 lease 已过期也不直接删除，但它们超出窗口后不会出现在列表或汇总中。

任务运行于数据库，没有访问管理页也会自动执行。列表立即限制最近 90 天；每小时任务最多删除 1000 条安全过期记录，没有积压且任务正常时通常在下一小时任务完成清理。积压会跨多个小时批次，等待结算或任务失败时可能更久。清理不改 quota counters、quota buckets 或额度设置，不退款、不重算额度，也不清除浏览器 IndexedDB 的聊天正文。本站清理不控制供应商自己的日志保留。

本地已在 PGlite 的 PostgreSQL WASM runtime 执行完整 schema 和重复安装，验证 1505 条记录的精确汇总/分页/日期/权限，并通过清理外键、保护条件、迟到结算、quota 不变和 1000+1 分批测试。这是单连接运行，尚未验证独立 PostgreSQL 服务器的多连接并发或真实 pg_cron；也没有运行线上 SQL、部署函数或发送付费请求，不能证明目标项目任务已运行。完整保留与额度边界见 `../chat-deployment.md` 第 9 节。

## Secrets

在 Supabase 网页 Secrets 中逐项维护，以下仅是变量名与占位说明，不要原样当作真实值：

- `SUPABASE_URL`：项目 URL，若平台已提供则保留。
- `SUPABASE_ANON_KEY`：项目公开 anon key，若平台已提供则保留。
- `SUPABASE_SERVICE_ROLE_KEY`：Chat 等使用的平台服务端密钥，若平台已提供则保留，不要复制到前端。它不能替代 `club-drive` 所读取的名称。
- `CLUB_SERVICE_ROLE_KEY`：`club-drive` 现有的服务端密钥变量名。部署前在 Secrets 列表明确核实这一名称存在；当前代码没有回退到 `SUPABASE_SERVICE_ROLE_KEY`。缺失时仅由管理员在 Secrets 中安全配置，不在文档、代码、前端、模型配置或验收记录中填写任何实际密钥。
- `CHAT_CORS_ORIGINS`：网站精确 origin，例如 `https://你的账号.github.io`，不包含仓库路径或尾斜杠。多个来源用英文逗号分隔。
- `CHAT_KEY_CLAUDE` 等 `CHAT_KEY_*`：实际供应商 API Key。在管理页的 Secret 名称输入框中只填此变量名。
- `CHAT_PROXY_CORS_ORIGINS`：可选的对外代理浏览器来源白名单，与 `CHAT_CORS_ORIGINS` 分开。未设置时代理允许任意浏览器 origin，但仍要求有效代理访问密钥。

## 在现有管理表单添加 Claude

- API 协议：下拉框选择 **Claude Messages**。
- Base URL：`https://api.anthropic.com/v1`，或供应商实际提供的版本根地址；已有 `/v1/messages` 地址也可保留。
- 认证头：原生 Claude 选择 `x-api-key`；Bearer 中转按其要求选择 `authorization`。
- Secret 名：例如 `CHAT_KEY_CLAUDE`，不填写真实 Key。
- 模型：关联上述供应商，模型 ID 填供应商实际提供的 ID。
- 关闭“保留加密思考内容”。图片/PDF 按该模型实际能力开启。Messages 使用独立的 Claude thinking 配置，初始选择 **omit（不发送，由供应商决定）**；旧通用 effort 仍保存，但不再影响 Messages，也不自动把旧 low/medium/high 转成预算。Responses / Chat Completions 仍使用通用 effort。

### Claude thinking 的四种模式

| 模式 / 配置 | 行为 |
| --- | --- |
| `{"mode":"omit"}` | 不发送 thinking 或 effort，供应商默认行为；不等于明确关闭 |
| `{"mode":"disabled"}` | 明确发送 `thinking.type=disabled` |
| `{"mode":"enabled","budget_tokens":1024}` | 手动预算，原值发送；模型默认输出与每次实际输出必须严格大于 1024 |
| `{"mode":"adaptive"}` | 自适应思考，不发送 effort，使用供应商默认值 |
| `{"mode":"adaptive","efforts":["medium"],"default_effort":"medium"}` | 自适应思考，另发 `output_config.effort=medium` |

JSON 必须是对象，未知键拒绝。只有 enabled 可以有 `budget_tokens`（整数且至少 1024）；只有 adaptive 可以有 `efforts/default_effort`。adaptive 的数组可省略或为 `[]`；默认值可省略或为 `null`，非空值必须在数组内。数组不允许重复，候选值为 low、medium、high、xhigh、max，具体支持范围依模型版本和供应商而变；none 不是 effort，显式关闭请选择 disabled。`output_config.effort` 与 `thinking.type` 各有作用，手动模式不能用 effort 代替预算。

手动模式示例为预算 **1024**、默认输出 **4096**、最大输出至少 **4096**，测试调用输出选 **2048 或 4096**。模型默认输出、管理员测试输出和额度收缩后的实际输出任一小于等于 1024 都拒绝，不自动缩小预算。不要把测试输出降到 128 或 1024 仍期待手动思考工作。新建遗漏专用字段默认 omit，更新遗漏字段保留原值；旧模型迁移也默认 omit，需要管理员按供应商支持重新配置。

原用户的 `claude-haiku-5-5` 是第三方供应商别名，应先保留已知可用的 omit；只有用户明确启用且供应商确认后才尝试 adaptive + medium，不根据名称猜测转发能力。Anthropic 官方已记录原生 Haiku 5.5 的 adaptive 默认、默认 medium、手动预算不兼容与版本相关的 effort 支持，不能外推为该别名的能力。原生模型默认省略 thinking 摘要，因此没有可见推理不等于关闭思考；本次没有新增推理展示。参考 [官方固定版模型说明](https://github.com/anthropics/skills/blob/9d630808e4add0a7146de4af9384155d5dee350a/skills/claude-api/shared/model-migration.md)、[官方固定版 SDK](https://github.com/anthropics/anthropic-sdk-typescript/blob/ca50812ed769a40510bb2f9e5e232e95cdd376f1/src/resources/messages/messages.ts)、[Extended thinking](https://platform.claude.com/docs/en/build-with-claude/extended-thinking)、[Adaptive thinking](https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking)、[Effort](https://platform.claude.com/docs/en/build-with-claude/effort)。没有进行真实供应商验证。

供应商表单现在提供“API 协议”下拉框，保存后关联模型会使用该协议：

| 下拉选项 | 请求端点 |
| --- | --- |
| 自动识别（兼容旧配置） | 根据 URL 后缀识别；裸 `/v1` 默认 Responses |
| Responses | 在版本根地址后使用 `/responses` |
| Claude Messages | 在版本根地址后使用 `/messages` |
| Chat Completions | 在版本根地址后使用 `/chat/completions` |

显式选择优先于 URL 后缀。例如地址保留 `/v1/responses`，选择 Claude Messages 后实际请求 `/v1/messages`，不会拼成 `/responses/messages`。原始地址保存在表单中；版本路径（例如 `/v1`）不会自动添加，按供应商要求填写。认证头仍单独配置，不会随协议自动改动。同一上游有不同协议的模型时，建立多个供应商配置并分别选择协议，再让模型关联相应供应商。

已有供应商默认“自动识别”，保留之前的行为：`/v1/messages` 使用 Messages，`/v1/chat/completions` 使用 Chat Completions。`/v1/message` 作为别名会规范为 `/v1/messages`；Responses 标准路径是复数 `/v1/responses`，不支持 `/v1/response`。

本次新增数据库 `api_protocol` 字段，专用 `claude_thinking` 迁移也必须先运行目录完整 SQL，再部署新版 `chat-dashboard-index.ts`，最后发布管理页与成员页静态资源（包括 file bundle 和 i18n）。只更新前端会导致旧后端拒绝新字段；只更新函数而未运行 SQL 会导致模型读取失败。`chat-api-proxy` 原生转发行为未改变，仅因本次 thinking 字段不必重部署代理。

## 对外代理模型发现更新

此项升级必须按 **完整 Chat SQL → 两个 Edge 函数 `chat` 与 `chat-api-proxy` → 前端** 的顺序进行，不适用上文仅升级 usage90day 的单函数例外。先暂停新请求并等待在途请求结束；执行完整 `supabase/club-chat-schema.sql` 或其经同步核对的目录副本之一，再分别全文部署两个函数，最后发布管理前端。维护者在网页粘贴前须用项目构建流程同步并核对 SQL 副本与两个 standalone bundle 已含本功能；本次 mock 和文档修改不会自动生成这些副本，也没有执行线上部署。

在 Chat 管理页创建或编辑对外代理路由时，在“可发现模型 ID”中每行填写一个供应商实际支持的 ID，保存路由并创建或安全分发其一次明文 `cap_` 访问密钥。`exposed_model_ids` 最多 100 项，每项 1–200 字符，匹配 `^[A-Za-z0-9][A-Za-z0-9._:/-]*$`，完全相同的重复项会拒绝。新建省略时为空，旧客户端更新省略时保留原值，提交空数组可清空；更新须使用当前 `expected_version`。

使用该路由的 OpenAI 客户端将 baseURL 配到 `<路由UUID>/v1`，`models.list()` 访问 `GET <路由UUID>/v1/models`。也可直接请求该地址，使用绑定此路由的 `Authorization: Bearer cap_...` 或 `x-api-key: cap_...`；两者同时提供时必须一致。key 和路由必须启用、未撤销。返回 OpenAI 风格的 `{object:"list",data:[{id,object:"model",created:0,owned_by:"club"}]}`；没有配置时返回空 `data`。只返回管理员配置，不访问上游，也不是 Anthropic 原生列表格式。

这只是发现列表，不是生成接口的模型白名单。模型 ID 和具体协议是否真正可用仍须向供应商确认；已有 Responses、Messages 和 Chat Completions 调用行为不因此改变。保存和查询列表不会调用供应商；真实生成测试可能收费，须先获得单独授权。

## 对外代理

路由中填供应商 HTTPS 版本根地址（例如 `https://api.anthropic.com/v1`）及 Secret 引用名。对外使用以下接口，模型 ID 和请求格式由客户端按原生协议提供：

- `https://<项目>.supabase.co/functions/v1/chat-api-proxy/<路由UUID>/v1/responses`
- `https://<项目>.supabase.co/functions/v1/chat-api-proxy/<路由UUID>/v1/responses/compact`
- `https://<项目>.supabase.co/functions/v1/chat-api-proxy/<路由UUID>/v1/messages`
- `https://<项目>.supabase.co/functions/v1/chat-api-proxy/<路由UUID>/v1/chat/completions`

代理不会把一种原生请求转换成另一种；Claude 上游应使用 Messages 接口。OpenAI SDK 的 baseURL 填到 `/v1`，Anthropic SDK 会自行附加 `/v1/messages`，因此其 baseURL 填到 `<路由UUID>`，不带末尾 `/v1`。

代理访问密钥是管理页生成的一次明文 `cap_…`，不是供应商 Key。以上 POST 接口均可用 Bearer，Messages 还支持 `x-api-key`。默认 Anthropic 版本头为 `2023-06-01`。上线前自行核对上游代理/转授权许可、工具和远程资源权限及预算。

## 已撤销路由与密钥的彻底删除

本次更新仍按上面的网页顺序部署：运行本目录新版完整 SQL，全文替换 `chat-dashboard-index.ts` 到 `chat` 函数，并发布网站的 `public/chat-admin.js` 和 `public/chat-admin-i18n.js`。`chat-api-proxy` 单文件也已同步保存在本目录；本次删除操作不改变三协议转发接口。

- 路由先执行“撤销路由”，失效记录旁会出现“彻底删除”；确认后实际删除该路由、其全部访问密钥及关联租约。
- 密钥先执行“撤销”，记录旁会出现“彻底删除”；确认后实际删除该密钥及其租约。
- 仅暂时停用的记录不能直接彻底删除。删除后刷新列表也不会再次显示，无法恢复，也无法取回旧密钥。
- 代理路由/密钥不会因执行 SQL 或部署函数而自动删除，需超级管理员在页面逐项确认；这与前文自动执行的 usage 保留任务是两种独立操作。上游供应商 Key 所在的 Edge Secret 不会随路由删除。

## 当前验证边界

两阶段运行时已接入，193项真实 handler mock 与126项计划/SSE用例通过，类型检查和 Dashboard bundle 一致性通过；完整命令与边界见两阶段只读记录。usage90day 的历史 PostgreSQL 执行验证使用 PGlite WASM runtime，范围与单连接限制见前文。没有代你登录 Supabase、运行线上 SQL、部署函数或调用真实供应商；本地验证不能证明网页上的旧函数已更新、模型真实语义质量或真实 pg_cron 已成功运行。
