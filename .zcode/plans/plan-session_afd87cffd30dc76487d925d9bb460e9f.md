## Context
用户要求继续优化在线生图工作台：供应商配置支持仅用于生图的 OpenAI Images `/v1/images/generations` 协议；模型配置可对当前选中的供应商拉取 `/v1/models`；同时修复返回链接型图片时图片无法回到工作台的问题。用户已确认同一供应商可以同时承载聊天与生图，因此新增独立图片协议字段，不改变既有聊天 `api_protocol`；用户也同意按模型配置的 HTTPS 域名白名单抓取返回图片 URL（不转发供应商凭据、禁重定向、严格校验内容与尺寸）。

## 实施
1. **供应商协议与模型发现**
   - 在 `supabase/club-chat-schema.sql` 增加可空/默认自动的独立 image protocol 字段及约束，幂等迁移既有数据，并保持原 `api_protocol` 只控制文字 Chat。
   - 更新 `supabase/functions/chat/index.ts` Provider 类型、管理员读写、`admin_save_provider` 和新建 admin-only `/v1/models` 拉取动作；动作只接受选中 provider ID，动态超管鉴权后服务端读取该 provider 对应 Secret/认证头，在经过现有 `publicHttpsUrl` 验证的同一 provider base 下请求 `/models`，禁止浏览器传入 URL 或 Secret，禁止跨供应商 fallback、重定向，限制响应字节/模型项数并仅返回规范化 model ID/name。disabled provider 默认不发起上游请求，失败信息不回显上游内容或密钥。
   - 在 `public/chat-admin.html/js` 增加独立图片协议选择和“从当前供应商拉取模型”操作；结果仅填入模型 ID/名称等可审阅字段，保存仍沿用现有显式模型保存流程。模型拉取控件只对当前选中供应商生效，加载/切换/失败时清理过期列表，避免误把其他供应商的结果写入。

2. **生图协议与返回图片兼容**
   - 在 `supabase/functions/_shared/chat-images.ts` 对 `image_config` 增加 `images_generations`（或清晰独立等价枚举）请求格式，模型的默认端点为 provider `/v1/images/generations`；请求按用户给出的形状发送 `model/prompt/n/size/response_format`，`response_format:'url'` 或 `b64_json` 明确由安全配置决定，默认优先 b64；仅 Images 协议使用此路径，不改变 Chat Responses/Messages/Chat Completions。
   - URL 返回解析支持 `{created,data:[{url}]}`；Base64 解析支持 `{created,data:[{b64_json}]}`，并选择第一个带可用字段的图像结果，而非固定只检查第一个空对象；最终仍由 Edge 校验并归一化为 PNG/JPEG/WebP base64 再回前端，前端仍用 `generatedImage` → Blob → IndexedDB / 云盘留档链路。
   - 支持按模型 image config 设置 response format；配置严格校验且不接受未声明扩展参数。将 URL fetch 改为当前用户选择的显式 HTTPS `media_hosts` 白名单：仍拒绝凭据、端口、fragment、非 HTTPS 和重定向；对 DNS 结果逐一阻止私网/保留地址，限制响应时间/体积，验证魔数/MIME/像素尺寸，不转发供应商认证头。**文档与风险说明保留：DNS 预检与 fetch 解析之间仍存在 rebinding 残余风险；这是用户明确选定的域名可用性与 SSRF 防护折衷，不宣称 DNS 连接已 pin。**
   - 生图失败仍沿用现有保守 uncertain 结算：不自动重试，不伪造回放；补充可区分的安全错误类别（协议格式/下载 URL/下载失败/无效图片），仅提供非敏感提示，不展示供应商正文或 URL 中潜在签名 query。

3. **部署资料与维护测试**
   - 更新 `public/chat-admin-i18n.js`、`public/chat-images-i18n.js`，保持中英配置与帮助文案一致；维护完整 Dashboard 单文件包 `docs/chat-deployment/chat-dashboard-index.ts`，使用 `node tools/build-chat-dashboard-bundles.mjs` 生成并 `--check`。
   - 更新 `docs/chat-deployment.md` 与 `docs/chat-deployment/README.md`：网页部署需完整执行更新后的 Chat 主 SQL、部署 `chat` Edge Function，再发布静态资源；不部署 `chat-api-proxy`/`club-drive`，除非实现实际修改到其代码。
   - 扩展 `tools/test-chat-images.ts`（Images generations 请求 body、response_format、常见 URL/base64 shape、空第一项/多项、异常 JSON/HTTP、model/provider 字段隔离、host allowlist/redirect/私网/DNS 错误/响应体上限/无凭据转发/取消），`tools/test-chat-image-backend.ts`（真实 handler action path、URL与base64归一化/uncertain），`tools/test-chat-admin-image.mjs`/`tools/test-chat-admin.mjs`（UI 与 backend provider-list parity、只列当前 provider）；必要时为 schema/协议校验更新专项 SQL 测试。

## 验证与部署交付
- `node tools/test-chat-admin-image.mjs`、`node tools/test-chat-admin.mjs`、`node --experimental-transform-types tools/test-chat-images.ts`（或仓库推荐 Deno 命令）、`deno run --allow-env --allow-read tools/test-chat-image-backend.ts`、`deno run --allow-env --allow-read tools/test-chat-backend.ts`；执行 SQL 解析器检查 `node tools/check-gomoku-sql-syntax.mjs`，检查 Dashboard bundle 一致、静态资源哈希和 `git diff --check`。
- 浏览器实测管理页只对选中的 provider 拉取模型、协议分离、图片生成结果卡片/下载预览/移动端、链接型与 Base64 型模拟响应；真实供应商测试只在另获费用授权后执行。
- 最终部署清单：Supabase Dashboard SQL Editor 执行更新后的完整 `club-chat-schema.sql`；Edge Functions → `chat` → Code 全文替换由 `tools/build-chat-dashboard-bundles.mjs` 生成的 `docs/chat-deployment/chat-dashboard-index.ts` 并 Deploy updates；前端通过网站原有静态发布流程更新 HTML/JS/i18n 与 `?v=` 资源引用。无需更新 Supabase Storage、`chat-api-proxy`、`club-drive`（除非实施中发现实际调用到它们）。本轮不执行线上部署、不使用真实供应商凭据或发起付费请求。