## Context
用户要求修复生图失败仍占用次数、让供应商报错更容易定位，并支持删除本机生图历史；还需处理生成记录选择模式下复选框盖住标题文字的布局问题。当前请求会在约 80 秒中止上游调用、约 110 秒中止 Edge action、浏览器约 125 秒结束等待；已派发但结果不明的槽位会记为 `uncertain` 并持续占用当天额度。历史删除目前先重新写云盘快照再删本机数据，因此云盘不可用时会阻止本机删除，且可能重复写快照。

## 实施
1. **10 分钟到期与额度释放**
   - 在主 SQL `supabase/club-chat-schema.sql` 将已 claim 的未派发槽位与已派发槽位的到期时间统一设为 10 分钟；到期时把未 claim 的 queued 槽位取消，把已 claim/派发但未成功结算的槽位转为 `failed`，让现有额度统计释放其预留次数，并记录固定 `timeout` 错误码。
   - 新增受限的过期结算 RPC，并用 `pg_cron` 每分钟触发，保证页面关闭后也能处理；若目标 Supabase 未提供 pg_cron，文档写明需要外部每分钟执行该 RPC。现有 quota/RPC 调用也继续触发 lazy expiry，覆盖定时器不可用时的后续访问。
   - 增加按账号读取指定批次槽位状态的 RPC 和 Edge action。工作台在历史加载、回到页面及额度刷新时同步仍处于 `uncertain` 的本地记录，使十分钟后显示的本地状态与服务器结算一致；请求本身继续使用平台可承受的短执行上限，超过该上限的未知结果等待 SQL 十分钟结算，不让 Edge Function 空等十分钟。
   - 计数规则按用户指定执行：到期后即释放平台额度，即使供应商实际上已生成但响应丢失，也不再继续占用本站次数；这无法撤销供应商可能产生的费用。明确供应商拒绝的错误按失败结算，网络断开、超时和其他结果不明情况先保留到期状态。

2. **供应商错误详情**
   - 在 `supabase/functions/_shared/chat-images.ts` 读取非成功响应的供应商错误正文，保留 HTTP 状态及 JSON/纯文本错误信息；为读取和展示设上限，去除控制字符并脱敏密钥、认证值及带签名 URL，超限时明确标注截断。
   - 在 `supabase/functions/chat/index.ts` 将有界详情仅作为当前请求的响应字段返回，并按失败类别执行结算。错误详情不写入 SQL 审计或 IndexedDB。
   - 在 `public/chat-images.html`、`public/chat-images.js` 和中英文 `public/chat-images-i18n.js` 增加错误详情显示；仅用 `textContent` 渲染，并将详情保存在页面内存中，语言刷新时仍从原始错误字段重新格式化。

3. **仅删本机历史与重叠修复**
   - 调整 `public/chat-images.js` 的删除流程：确认后直接调用现有 `imageStore.deleteMany()`，不再先调用云盘归档；IndexedDB 现有事务继续同时移除该账号的记录及其图片/参考图 Blob。已有云盘归档不变；未完成留档的记录删本机后不会再有本地重试来源，需在确认文案中说明。
   - 在 `public/chat-images.css` 为选择模式的记录按钮预留复选框空间，并限制窄侧栏中的元信息换行/溢出；通过明确的选择态 class 处理桌面窄栏与移动抽屉，避免复选框遮住标题和状态。

4. **生成产物、文档与回归**
   - 用 `node tools/build-chat-dashboard-bundles.mjs` 更新 SQL 副本和 Supabase 网页部署用 `chat-dashboard-index.ts`；用 `node tools/build-chat-images-file-bundle.mjs` 重建离线图片工作台包，再运行静态资源版本脚本同步引用。
   - 更新 `docs/chat-deployment.md` 和 `docs/chat-deployment/README.md`，说明十分钟超时结算、额度释放语义、pg_cron 无法启用时的外部调度要求、供应商详情脱敏边界、本机删除范围，以及部署顺序。
   - 扩展 `tools/test-chat-images.ts` 与 `tools/test-chat-image-backend.ts` 覆盖供应商 JSON/文本错误、状态/正文上限、脱敏、明确拒绝释放和超时待结算；扩展 `tools/test-chat-images-sql.py` 覆盖十分钟到期释放、未 claim 取消、过期后晚到结算不可覆盖和定时 RPC；更新 `tools/test-chat-images-controller.mjs`、`tools/test-chat-images-store.mjs` 覆盖错误详情纯文本显示、不落盘、状态同步、待留档记录也能本机删除、账号隔离和云盘不受调用。

## 验证与部署交付
- 运行仓库要求的生图 adapter、Edge mock、前端 controller/store 和 SQL 集成测试；运行 `node tools/check-gomoku-sql-syntax.mjs` 做真实 PostgreSQL 语法校验（当前环境此前缺少 `pglast`，若仍不可用会如实报告）；运行 dashboard/file bundle `--check`、`node tools/test-asset-versions.mjs`、`node tools/version-static-assets.mjs`、`git diff --check`。
- 通过本地页面验证窄桌面侧栏和移动抽屉的选择/删除布局，并用 mock 供应商错误确认详情以纯文本展示；不调用真实供应商、不执行线上 SQL、不部署 Edge Function、不写云盘、不提交或推送。
- 完成后给出 Supabase 网页部署清单：在 SQL Editor 执行更新后的完整 `supabase/club-chat-schema.sql`；将生成的完整 `docs/chat-deployment/chat-dashboard-index.ts` 粘贴到 Edge Functions 的 `chat` 并部署；发布更新后的静态网页资源。