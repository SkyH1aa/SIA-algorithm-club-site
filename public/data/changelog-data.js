// 由 tools/build-changelog-data.mjs 生成，请勿手工编辑；数据源是同目录 changelog.json。
// 作为更新日志页的内置快照：file:// 与离线时兜底渲染，网络可用时页面仍以
// fetch('data/changelog.json') 的最新数据为准。
window.CLUB_CHANGELOG_SNAPSHOT = Object.freeze([
  {
    "date": "2026-12-21",
    "title": "AIChat 生图链接返回与供应商模型发现",
    "enTitle": "AIChat image URL results and provider model discovery",
    "items": [
      "修复 Images /v1/images/generations 返回图片链接时工作台无法显示结果的问题；兼容从 data 数组中读取 URL 或 Base64 图片，并统一校验后回传工作台。",
      "供应商配置新增独立图片协议，模型配置可从当前供应商拉取 /v1/models；图片链接需填写纯主机名白名单，例如 api.image2pro.top，不要填写 https:// 前缀。"
    ],
    "enItems": [
      "Fix image-studio failures when Images /v1/images/generations returns a URL; accept URL or Base64 images from the data array and validate them before returning the result to the studio.",
      "Add an independent image protocol for providers and let model configuration fetch /v1/models from the selected provider. Image URL allowlists must contain a hostname such as api.image2pro.top, without the https:// prefix."
    ]
  },
  {
    "date": "2026-11-28",
    "title": "WordLab 1128：课程管理与后台工具",
    "enTitle": "WordLab 1128: course management and admin tools",
    "items": [
      "接入 WordLab 1128 版，新增教师／学生快捷切换、课程点选移动、AI 生成词导入当前课程，以及作品后台与使用统计。",
      "保留现有默认 API Key、个人配置和学习记录；日志默认关闭且须本机明确开启，余额查询不向课程服务转发 Key，云端保存与摘要按真实结果反馈；独立离线缓存升级到 v6。"
    ],
    "enItems": [
      "Integrate WordLab 1128 with quick teacher/student switching, point-and-click course moves, AI vocabulary imports into the selected course, and project admin tools with local usage statistics.",
      "Preserve the existing default API key, personal settings and learning records. Keep logging off until this device explicitly opts in, never forward keys to the course service for balance checks, report actual cloud-save results and summaries, and update the isolated offline cache to v6."
    ]
  },
  {
    "date": "2026-11-25",
    "title": "WordLab 1124：教师与学生课程门户",
    "enTitle": "WordLab 1124: teacher and student course portal",
    "items": [
      "接入社员提供的 WordLab 1124 版，新增教师／学生入口、分层课程库与选课练习，沿用社团功能入口和返回主页按钮。",
      "保留现有默认 DeepSeek API Key、个人配置优先及学习数据；云端读取失败回退本机，不自动上传词库，教师主动保存时显示真实结果；作品独立离线缓存升级到 v5。"
    ],
    "enItems": [
      "Integrate the member's WordLab 1124 release with teacher and student entry points, a hierarchical course library and course-based practice, while retaining the project entry and homepage link.",
      "Preserve the existing default DeepSeek API key, personal configuration priority and learning data. Fall back locally without automatically uploading vocabulary when cloud reads fail, report the actual result of explicit teacher saves, and update the project's isolated offline cache to v5."
    ]
  },
  {
    "date": "2026-11-24",
    "title": "Mingshen Harness：工作站、生图与桌宠",
    "enTitle": "Mingshen Harness: templates, images and desktop companion",
    "items": [
      "更新项目发布页，完整展示七张真实客户端截图，支持两种布局与日夜主题预览；新增 500+ 模板工作站、WorkAgent 交接、生图与可编辑画布、桌宠 Mingshen 介绍。",
      "区分 1.3.6 源码预览与 V1.3.5 正式发行版，保留管理员下载配置；同步中英文、手机布局与键盘导览，截图无损压缩且可查看大图。"
    ],
    "enItems": [
      "Update the project page with seven actual client screenshots and previews of two layouts in day and night themes. Introduce 500+ workstation templates, WorkAgent handoff, image generation, editable canvases and the Mingshen desktop pet.",
      "Distinguish the 1.3.6 source preview from the published V1.3.5 release while preserving administrator-configured downloads. Update both languages, mobile layouts and keyboard navigation, with lossless full-size screenshot links."
    ]
  },
  {
    "date": "2026-11-23",
    "title": "AIChat 在线生图工作台",
    "enTitle": "AIChat image generation studio",
    "items": [
      "新增仅使用超管配置并授权模型的在线生图工作台，与普通聊天模型隔离；兼容 Images、Responses / Chat 与声明式自定义端点。",
      "生图按张使用独立每日全站及个人额度，并提供近 90 日生成统计；提示词、参数和真实图片按账号保存在本机，同时上传社团 123 云盘留档。"
    ],
    "enItems": [
      "Add an image-generation studio that uses only models configured and authorized by a super administrator, isolated from chat models. Support Images, Responses / Chat, and declarative custom endpoints.",
      "Track image usage separately with site-wide and per-user daily limits and a rolling 90-day generation statistic. Save prompts, settings, and real image files per account locally and archive them to the club's 123 cloud drive."
    ]
  },
  {
    "date": "2026-11-21",
    "title": "WordLab 默认 AI 配置",
    "enTitle": "WordLab default AI configuration",
    "items": [
      "接入 1121 版默认 DeepSeek AI 配置，词表、讲解、对话和题目生成统一读取；保留个人配置优先，并可恢复默认。",
      "默认接口与模型成组使用，个人设置面板同步更新，图片按文本模型与视觉接口区分处理；保留学习数据，作品离线缓存升级到 v4。"
    ],
    "enItems": [
      "Integrate the default DeepSeek AI configuration from the 1121 release across vocabulary generation, explanations, chat and question generation. Personal settings take priority and can be reset to defaults.",
      "Keep the default endpoint and model paired, synchronize the settings panels and handle images according to text or vision support. Preserve learning data and update the project offline cache to v4."
    ]
  },
  {
    "date": "2026-11-21",
    "title": "WordLab 1121 版接入",
    "enTitle": "WordLab 1121 integration",
    "items": [
      "核对并接入社员提供的 WordLab 1121 版，保留原生界面、社团功能入口和返回主页按钮；本版界面、玩法及预置词库与上一版一致。",
      "公开版继续移除默认 AI 凭据，保留个人配置与已有学习进度；离线缓存升级到 v3。"
    ],
    "enItems": [
      "Verify and integrate the member's WordLab 1121 release, retaining its original interface, project directory entry and homepage link. The interface, games and bundled vocabulary are unchanged from the previous release.",
      "Keep default AI credentials out of the public copy while preserving personal configuration and learning progress. Update the offline cache to v3."
    ]
  },
  {
    "date": "2026-11-20",
    "title": "WordLab 社员新版同步",
    "enTitle": "WordLab member project update",
    "items": [
      "同步社员提供的新版 WordLab，保留作品原生界面与功能，沿用社团功能入口和返回主页按钮。",
      "公开版本继续使用个人配置的 AI Key，并保持作品离线缓存与社团缓存分开管理。"
    ],
    "enItems": [
      "Update WordLab from the member's latest source, retaining its original interface and features, the project directory entry and the link back to the club homepage.",
      "Continue to use personal AI key configuration in the public version and keep the project's offline caches separate from the club caches."
    ]
  },
  {
    "date": "2026-11-20",
    "title": "社员作品 WordLab 接入",
    "enTitle": "WordLab member project integration",
    "items": [
      "社团功能的作品目录新增 WordLab，保留作品原有界面、词库、课堂练习和小游戏，增加返回社团主页入口。",
      "公开版移除打包文件中的默认 AI Key，保留自行配置功能；离线缓存独立管理，避免影响社团网站。"
    ],
    "enItems": [
      "Add WordLab to the member project directory, preserving its original interface, vocabulary tools, classroom exercises and games, with a link back to the club homepage.",
      "Remove the bundled default AI key from the public copy while retaining personal configuration. Keep offline caches separate from the club website."
    ]
  },
  {
    "date": "2026-11-13",
    "title": "Mingshen Harness：可探索的产品导览",
    "enTitle": "Mingshen Harness: an interactive product tour",
    "items": [
      "协作流程、代码能力与文档制作新增可选择的演示阶段，图示和说明随操作同步，支持键盘与手机。",
      "增加章节导览、阅读进度、截图标签移动反馈与局部指针光；保留真实截图，能力图示明确标注。",
      "功能交互与可选动效分开管理，切换反馈按组件取消；减少动态效果、隐藏页及离屏时保留可读与可操作的页面。"
    ],
    "enItems": [
      "Explore collaboration, coding and document creation through selectable stages with coordinated illustrations and explanations, including keyboard and mobile support.",
      "Add chapter navigation, reading progress, a moving screenshot-tab indicator and local pointer light. Retain the actual screenshot and clearly label capability illustrations.",
      "Separate functional interactions from optional motion and cancel transitions per component, keeping the page readable and operable with reduced motion or while effects are suspended."
    ]
  },
  {
    "date": "2026-11-13",
    "title": "Mingshen Harness：光轨产品展台与交互动效",
    "enTitle": "Mingshen Harness: Light Trail product exhibit and motion",
    "items": [
      "重编品牌首屏与真实工作台展台，以光轨路径串起目标、协作与交付；可切换查看完整截图及明确标注的局部细节。",
      "协作区增加分支汇合示意，代码、文档和模型连接各有展示构图；支持键盘操作、双语、双主题与手机布局。",
      "专属动效与下载加载器隔离，尊重减少动态效果偏好；离屏和隐藏时停止相关更新，不劫持滚动。"
    ],
    "enItems": [
      "Recompose the brand hero and actual workspace exhibit, connecting goals, collaboration and delivery with a Light Trail; switch between the full screenshot and clearly labeled details.",
      "Add a branching collaboration illustration and distinct compositions for code, documents and model connections, with keyboard support, two languages, both themes and mobile layouts.",
      "Keep authored motion separate from download loading, respect reduced motion, stop related updates offscreen or when hidden, and preserve native scrolling."
    ]
  },
  {
    "date": "2026-11-13",
    "title": "Mingshen Harness 桌面工作台官网与下载入口",
    "enTitle": "Mingshen Harness product page and desktop download",
    "items": [
      "AI Chat 顶栏新增 Windows 桌面端入口，新产品页以真实客户端截图介绍并行 Agent、代码与文档工作流，支持中英切换和日夜主题。",
      "提供 Windows 最新版下载与 GitHub Star 入口；超管可在管理员总览维护 HTTPS 下载直链，留空或读取失败时回退项目仓库。",
      "新增独立下载配置接口与安全校验，并同步 Supabase 网页部署所需的 club-drive 副本、站点配置 SQL 和部署说明。"
    ],
    "enItems": [
      "AI Chat now links to the Windows desktop app. A bilingual, dual-theme product page uses an actual client screenshot to introduce parallel agents, coding and document workflows.",
      "Download the latest Windows app or support it on GitHub. Super admins can maintain an HTTPS direct download URL; blank settings and failed reads fall back to the repository.",
      "Add dedicated download configuration endpoints and validation, with an updated club-drive web-editor bundle, site settings SQL and deployment instructions."
    ]
  },
  {
    "date": "2026-11-04",
    "title": "社团代理支持模型列表发现",
    "enTitle": "Club proxy model discovery",
    "items": [
      "管理员可为每条社团代理路由配置可发现的上游模型 ID；Agent 等兼容客户端可使用路由访问密钥拉取模型列表。",
      "模型列表仅用于发现，不限制生成请求；空列表表示未配置可发现模型，原有代理、密钥权限和转发行为保持不变。"
    ],
    "enItems": [
      "Administrators can configure discoverable upstream model IDs for each club proxy route; compatible clients can fetch the list with a route access key.",
      "The list is for discovery only and does not restrict generation; an empty list means no discoverable models are configured. Existing proxy forwarding and access controls remain intact."
    ]
  },
  {
    "date": "2026-11-02",
    "title": "算法精密展馆：构图、金属与局部玻璃的双主题升级",
    "enTitle": "Precision algorithm gallery: composition, metal and selective glass in both themes",
    "items": [
      "首页品牌与数学场景共同构图，原介绍与操作组成独立金属功能台；实力章围绕可推演算法重排，作品、人物、项目、活动与加入各有展示节奏。",
      "共享材质区分金属实底、凹入阅读面与局部玻璃；普通卡片不再统一模糊，夜间冷冽、日间温暖，按钮与输入保持明确的焦点、按压和禁用状态。",
      "个人中心、功能目录、阅读、管理任务与算法实验室按内容重排；Chat、助手、运行时浮层、错误页和旧游戏外围同步细节与双主题。",
      "保留原 Hero 文字、入口、数学 3D、章节质量及全部业务规则，继续使用按事件运行的局部指针反馈，并检查桌面与手机布局。"
    ],
    "enItems": [
      "Compose the original brand with the mathematical scene, placing the existing introduction and actions on a separate metal plinth; reorganize the interactive algorithm desk and vary the rhythm of works, people, projects, activities and joining.",
      "Separate solid metal, inset reading planes and selective glass; remove universal blur from ordinary cards and refine cold night and warm day materials with clear control focus, press and disabled states.",
      "Refine personal, directory, reading, administration and laboratory layouts, alongside Chat, the assistant, runtime overlays, error pages and legacy game surrounds.",
      "Preserve the original hero copy, destinations, mathematical 3D, chapter quality and business rules, retaining event-driven local pointer feedback and checking desktop and phone layouts."
    ]
  },
  {
    "date": "2026-11-02",
    "title": "液态玻璃质感升级：全宽首屏与主题交互光辉",
    "enTitle": "Liquid glass refinement: full-width hero and theme-aware pointer lighting",
    "items": [
      "首页首屏改为完整横向玻璃面板，左侧突出品牌、右侧承载原有介绍与操作，消除空置的右半列；原文案、入口与按钮顺序保留。",
      "共享卡片与重要面板增加局部磨砂、镜面边缘和结构性投影；按钮统一细腻光泽、圆角、焦点与按压反馈，日夜主题分别适配。",
      "新增按需运行的鼠标局部光照，跟随当前卡片和按钮移动；触屏、减少动态效果和减少透明度时保留静态回退，页面隐藏后停止追光。",
      "Chat、嵌入助手、聊天管理、运行时浮层、错误页与旧版游戏外围同步材质；代码、表格、输入内容和游戏盘面继续保持清楚可读。"
    ],
    "enItems": [
      "Use a complete horizontal glass hero with the brand on the left and existing introduction and actions on the right, removing the empty right column while retaining copy and action order.",
      "Refine selected shared cards and panels with frost, specular rims and structural shadows; coordinate control gloss, corners, focus and press states across both themes.",
      "Add event-driven local pointer lighting for cards and controls, with static touch, reduced-motion and reduced-transparency fallbacks and suspension when the page is hidden.",
      "Align Chat, embedded assistant, administration, runtime overlays, error pages and legacy game surrounds while keeping code, tables, inputs and game boards readable."
    ]
  },
  {
    "date": "2026-11-01",
    "title": "精密算法展厅：全站双主题材质与算法展示升级",
    "enTitle": "Precision algorithm gallery: dual-theme materials and interactive demonstrations",
    "items": [
      "首页在保留原 Hero 文案、按钮和数学星系的基础上调整构图，强化品牌体量与阅读层次；作品仍位于后续章节。",
      "实力章新增五种可逐步操作的算法与工程教学示例，展示最短路径、数据流、剪枝、邻接矩阵与 BFS 队列，提供文本等价结果与中英文切换。",
      "共享界面完善日间明亮层次、夜间局部通透材质、结构性阴影和控件状态，覆盖功能页、实验室、独立聊天界面、错误页与旧版游戏外围。",
      "首页前景编排订阅现有章节进度；有限演示离开后暂停，共享入场支持页面恢复和减少动态效果偏好，保留原 3D 与翻页质量。",
      "活动列表改用有限摘要与清楚的详情入口；修正无框标题色带、个人中心重复背板和亮色次级操作的覆盖冲突。业务、权限、模型与训练数据规则保持不变。"
    ],
    "enItems": [
      "Refine the homepage composition, brand scale and reading hierarchy while retaining the original hero copy, actions and mathematical galaxy; works remain in later chapters.",
      "Add five step-by-step algorithm and engineering examples covering shortest paths, data flow, pruning, adjacency matrices and a BFS queue, with equivalent text and bilingual refresh.",
      "Improve bright daytime layers, selective night transparency, structural shadows and control states across feature pages, laboratories, standalone chat interfaces, error pages and legacy game surrounds.",
      "Drive foreground choreography from existing chapter progress, pause finite demonstrations on departure, and support page restoration and reduced-motion preferences while retaining 3D and transition quality.",
      "Use bounded activity excerpts with clear detail entry points; fix unframed heading strips, duplicate sign-in backing and light secondary-action overrides. Business, permission, model and training policies remain unchanged."
    ]
  },
  {
    "date": "2026-11-01",
    "title": "全站视觉与交互升级：清晰工作台与首页作品展示",
    "enTitle": "Site visual and interaction update: clearer workspaces and homepage showcases",
    "items": [
      "首页按原文保留Hero与按钮，移除建设轨道、深链及统计；真实游戏界面预览放在后续作品章节，保留现有3D和章节翻页精细度。",
      "共享界面采用更清楚的纯色表面、文字层级和小字尺寸，区分阅读、任务与探索页面的密度，减少常驻玻璃和静态光晕。",
      "能力矩阵增加对应图形状态与键盘标签操作，手机菜单补齐开合状态和关闭行为；首页动态列表先呈现本地内容，再独立刷新。",
      "社团功能与实验室目录重新组织入口层级，保留全部原有目的地；模块启动器完善焦点管理，活动列表/日历接入键盘标签。",
      "Chat、助手浮层、聊天管理与行于无垠同步视觉令牌，完善焦点、触摸和短屏布局；业务、模型与训练数据规则不变。"
    ],
    "enItems": [
      "Keep the original hero copy and actions, remove stage tracking, deep links and statistics, and place real game previews in the later works chapter while retaining the existing 3D and chapter transition detail.",
      "Use clearer solid surfaces, type hierarchy and readable small text, with separate reading, task and exploration densities and less persistent glass and glow.",
      "Add capability graph states, keyboard tabs and complete mobile menu state handling; render local homepage content before independent refreshes.",
      "Reorganize feature and laboratory directories while retaining every destination; improve launcher focus and event view keyboard tabs.",
      "Align Chat, assistant panels, chat administration and platformer visual tokens, focus, touch and short viewport behavior without changing business, model or training policies."
    ]
  },
  {
    "date": "2026-11-01",
    "title": "首页启动与渲染调度修复",
    "enTitle": "Homepage startup and render scheduling fixes",
    "items": [
      "首页内容与 3D 运行库解耦加载，导航、语言切换与初始章节不再等待 three.js 下载或首帧回调。",
      "主星系与背景场分阶段编译；取消背景着色器 1.5 秒后强制渲染，避免编译未完成时进入同步等待。",
      "后台、页面返回与显卡上下文恢复统一检查就绪状态，防止提前绘制和重复渲染循环；窗口尺寸变化只保留一次防抖重建。",
      "背景场将光线采样内重复的章节、环与节点计算提前复用，保留原几何、采样步数和翻页视觉参数，并加入数值等价与启动生命周期回归检查。",
      "SceneDirector 与动态加载资源接入内容哈希版本，更新后不再沿用固定的旧资源版本号。"
    ],
    "enItems": [
      "Load homepage content independently of the 3D runtime so navigation, language controls and the initial chapter do not wait for three.js or a first animation frame.",
      "Compile the galaxy and background field in stages; remove the forced render after 1.5 seconds while background shader compilation is still pending.",
      "Guard readiness across background tabs, page return and context restoration to avoid premature drawing and duplicate loops; debounce canvas resizing once.",
      "Reuse repeated chapter, ring and node calculations outside ray samples while preserving geometry, sample budgets and chapter transition parameters, with numerical equivalence and lifecycle regressions.",
      "Version SceneDirector and dynamically loaded runtime assets with content hashes instead of a fixed resource version."
    ]
  },
  {
    "date": "2026-10-31",
    "title": "第五轮质感专项：修复使用指引渲染断裂、display 渐变标题与全站微质感收编",
    "enTitle": "Quality round five: fix broken guide rendering, gradient display titles, and site-wide micro-texture consolidation",
    "items": [
      "修复使用指引页半页渲染断裂：整段属性引号被写成全角弯引号，三步上手卡、八张功能面板、SVG 图标、中英切换与进场动效全部失效——现已恢复（P0）。",
      "修复首页主/次按钮过渡失效：transition 值里混入非法的「0var()」前缀导致整条声明作废，悬停抬升与按压回弹恢复顺滑。",
      "display 标题质感：club 页面主标题新增渐变文字令牌（顶部提亮、底部极轻品牌染色），亮色自动回退保证对比度，不支持的浏览器回退纯色。",
      "亮色状态修复：筛选 chips 的选中态不再被全站亮色覆盖打穿；公告分类/置顶徽章在亮色下恢复语义色。",
      "组件质感层补齐：表格容器、网盘文件列表、管理侧栏、资源卡与六类瓦片统一「渐变面 + 顶缘内高光」；胶囊标签页容器升级半透明模糊；暗色亮色各自成立。",
      "豁免岛对齐：行于无垠接入品牌字体与主按钮渐变、触屏按键日间按压色修正、页内补选区色与滚动条；AI Chat 亮色底对齐全站暖白、键帽改等宽；版本监控页下载按钮补渐变与按压、日期改品牌等宽字。",
      "小件收编：chips 基类上收、徽章补 warn/info 语义、积分表与商城数字列右对齐等宽、kbd/code/hr 全站基类、页脚标识圆角与四处字号归档令牌。",
      "首页亮色缝隙：eyebrow 双线跟随文字色、右侧章节导航刻度补亮色、提示条按钮获得与次级按钮一致的质感语言；语言/主题切换器激活胶囊色相与品牌青紫同源。"
    ],
    "enItems": [
      "Fixed a broken render on the guide page: an entire section's attribute quotes were full-width curly quotes, leaving the three-step cards, eight feature panels, SVG icons, i18n and reveal animations dead — now restored (P0).",
      "Fixed the homepage's primary/secondary button transitions: an illegal “0var()” token prefix invalidated the whole declaration; hover lift and press feedback are smooth again.",
      "Display-title texture: club page h1s gain a gradient-text token (top-lit with a whisper of brand tint at the base); light theme falls back safely and unsupported browsers get solid color.",
      "Light-theme state fixes: filter chips keep their selected style; announcement category/pinned badges regain their semantic colors in light mode.",
      "Component texture completion: table containers, drive file lists, the admin sidebar, resource cards and six tile families now share the gradient-surface + top-inset-highlight language; pill tab containers upgraded to translucent blur; both themes hold.",
      "Island alignment: platformer joins the brand font stack with gradient primary buttons, a fixed light-mode touch-press color, and page-local selection/scrollbar styles; AI Chat's light background follows the site-wide warm white with monospace key caps; appmonitor's download CTA gains gradient/press states and brand mono dates.",
      "Small-part consolidation: a single chip base class, warn/info badge semantics, right-aligned tabular numeric columns, site-wide kbd/code/hr primitives, and tokenized radii and font sizes.",
      "Homepage light gaps: the eyebrow rule follows text color, the right rail dots get a light variant, tip-banner buttons match the secondary-action texture, and switcher active pills now use the brand cyan-to-violet ramp."
    ]
  },
  {
    "date": "2026-10-30",
    "title": "第四轮体验升级：弹层动效闭环、交互反馈零死角与渲染降负",
    "enTitle": "Experience round four: complete overlay motion, gapless interaction feedback, and render-cost trims",
    "items": [
      "弹层动效闭环：模块启动器与通知面板补齐出场动画（与进场成对，重开会取消未完成的出场）；全站确认对话框与撤销条获得进出场动效；AI 助手面板展开/收起不再硬切——减少动效偏好下全部自动跳过。",
      "交互反馈零死角：通知铃铛、管理导航组、面包屑、分享面板、网盘取消按钮、活动日历条目、排行榜翻页（游戏页）与顶栏四控件共 13 组可点元素补齐 hover 过渡与按压反馈。",
      "滚动更省：更新日志 53 条长列表启用 content-visibility 跳过视口外布局绘制；顶栏与 AI Chat 的常驻毛玻璃从 18px+saturate 降为 12px，长页滚动与流式输出时合成开销显著下降。",
      "视图切换与锚点：标签页、活动页列表↔日历切换出现时轻上浮；club 页面锚点跳转平滑滚动并自动预留顶栏高度，不再被吸顶栏遮住目标。",
      "动态列表阶梯显现：积分商城商品卡、活动公告/活动卡、社团盘文件行渲染时 40ms 步进上浮；修复 reveal 观察器在「启动时页面还没有动态列表」的页面上根本不挂载的问题。",
      "一致性修缮与清理：资源卡悬停补阴影层次、主题选项卡位移与描边同步过渡、行级按钮支持加载态；View Transitions 覆盖扩展到 chat 与助手页；删除启动器死样式段约 60 行；社团盘邀请表补移动端横向滚动容器。"
    ],
    "enItems": [
      "Overlay motion closed loop: the module launcher and notification panel gain exit animations paired with their entries (reopening cancels a pending exit); the site-wide confirm dialog and undo bar gain full in/out motion; the AI assistant panel no longer hard-cuts on expand/minimize — all skipped automatically under prefers-reduced-motion.",
      "Gapless interaction feedback: 13 groups of clickable elements — the notify bell, admin navigation groups, breadcrumbs, share panel, drive cancel button, event calendar entries, game leaderboard pagination and the four topbar controls — now all have hover transitions and pressed states.",
      "Cheaper scrolling: the 53-entry changelog enables content-visibility to skip off-screen layout/paint; the permanent backdrop blur on the topbar and AI Chat drops from 18px+saturate to 12px, cutting compositor cost during long scrolls and streaming output.",
      "View switches and anchors: tab panels and the events list↔calendar switch float in on appear; anchors on club pages scroll smoothly and reserve the topbar height so targets are never hidden beneath it.",
      "Staggered dynamic lists: points-mall product cards, events cards and drive file rows float in with a 40ms stagger; also fixes the reveal watcher never mounting on pages whose dynamic lists render only after boot.",
      "Consistency repairs and cleanup: resource cards gain hover shadow depth, theme options transition their transform in sync, row buttons support a loading state; View Transitions now cover chat and assistant pages; ~60 lines of dead launcher styles removed and the drive invite table gains a mobile scroll wrapper."
    ]
  },
  {
    "date": "2026-10-25",
    "title": "模块启动器新增「收藏」置顶分类、最近使用与账号同步",
    "enTitle": "Module launcher gains a pinned Favorites group, recent modules, and account sync",
    "items": [
      "Ctrl/⌘ + K 启动器现在把「收藏」固定为最上面的一个分类，其次是「最近使用」，之后才是学习与资源、AI 与游戏、社员空间、管理后台四个原有分组。",
      "每个条目右侧新增星标：点一下即可收藏到置顶分类，再点取消；键盘按 Ctrl/⌘ + Enter 切换，焦点始终留在搜索框，不影响输入后回车打开的主流程。",
      "收藏与最近使用跟随社团账号：登录后换电脑、换浏览器都能拿回自己的收藏与最近使用；未登录时仍可正常使用，数据暂存在本机，首次登录会自动并入账号。",
      "最近使用会自动记录通过启动器打开的模块，以及直接访问或刷新的功能页；最多保留 6 项，不占位当前页，可一键清除。退出登录会清除本机缓存，避免下一个账号继承。",
      "收藏上限 24 项，支持搜索过滤、空收藏引导，以及触屏设备常显星标；亮色与暗色主题均已适配。",
      "修复历史遗留：旧版仅按链接路径记录最近使用，导致「官网首页」等入口在不同目录下无法复用——现在改用稳定的模块键并在读取时自动迁移旧记录。"
    ],
    "enItems": [
      "The Ctrl/⌘ + K launcher now pins Favorites as its top group, followed by Recent, then the four existing groups: Learn, Play, Member, and Admin.",
      "Every row gains a star: click to add it to the pinned group, click again to remove it; Ctrl/⌘ + Enter does the same from the keyboard while focus stays in the search field.",
      "Favorites and recents now follow the club account: sign in on another computer or browser and they come back. Guests can still use both — data stays on that device and is merged into the account on first sign-in.",
      "Recent automatically records modules opened through the launcher plus pages visited or reloaded directly; up to six entries, the current page is never listed in its own recents, and the list can be cleared in one click. Signing out clears the device cache so the next account cannot inherit it.",
      "Favorites support up to 24 entries, search filtering, an empty-state hint, and always-visible stars on touch devices; both themes are covered.",
      "Legacy fix: the old launcher stored recents as link paths, so entries such as “Home” could not be reused from different directories — entries now use stable module keys and old records migrate automatically."
    ]
  },
  {
    "date": "2026-10-25",
    "title": "前端体验第三轮：模板层收敛、交互四态补全与 chat 岛对齐",
    "enTitle": "Frontend experience round three: template-layer convergence, full interaction states, and chat-island alignment",
    "items": [
      "门禁锁形图标、列表工具栏、表格备注列三块「16/2/2 页各自复制」的页面私有 CSS 全部上收 club-ui.css 成为唯一真源，页面侧零残留（守卫校验通过）。",
      "组件交互四态补全：全部按钮变体获得禁用态与按压反馈，输入框/下拉/文本域获得禁用态与悬停描边，筛选 chips 与标签页补齐悬停/按压/过渡，亮暗双套同步。",
      "主要列表页初始加载从「正在读取…」文字升级为骨架屏（24 处，15 个页面），读屏与语言切换仍保留加载文案；更新日志时间轴收成 760px 阅读列并接入长文模板 club-prose。",
      "修复资源页两个真实缺陷：标题 h2 以错误标签闭合；文档封面条嵌在标题内会被语言切换整体抹掉——封面移出标题层，层级与 i18n 均恢复正常。",
      "标题层级规范化：通知中心与站内搜索的页面主标题从卡片内提升到页面顶层（眉题 + 标题 + 导语的全站节奏）；通知筛选 chips 与「全部已读」并排成标准工具行。",
      "表格表头字号消灭 11.5px 半档（统一 11px 令牌，删除 6 页本地覆盖），徽章/统计/时间等同类标签同步归档；中文标题负字距违例全站归零（含 club 组件层与首页大标题）。",
      "chat 视觉岛与主体系等值对齐：chat 三处语义色与缓动/阴影、chat-admin 整组语义变量、AI 悬浮球亮色从暖奶油系改为全站冷白系——全站语义色现在是同一套值。",
      "数值变化高亮脉冲从死代码变为实际能力：新增 ClubCommon.pulse 工具，积分商城余额变化时自动高亮；club-features/资源中心/上手指南的静态内容接入滚动显现。",
      "首页（不动 3D 背景与翻页）：五处中文标题负字距归零；内联样式里的十余种过渡时长字面值收敛为 140/200/320ms 三档动效令牌，与全站节奏一致。"
    ],
    "enItems": [
      "Three blocks of copy-pasted page CSS — the gate lock icon (16 pages), list toolbars (2), and table description cells (2) — were hoisted into club-ui.css as the single source of truth, with zero page-side copies left (guard-verified).",
      "Interaction states completed across components: every button variant gains disabled and pressed states, inputs/selects/textareas gain disabled and hover states, filter chips and tabs gain hover/press/transition — in both dark and light themes.",
      "Initial list loading upgraded from “loading…” text to skeletons (24 spots across 15 pages), keeping the loading text for screen readers and language switching; the changelog timeline becomes a 760px reading column using the club-prose template.",
      "Two real defects fixed on the resources page: an h2 closed with the wrong tag, and document cover bars nested inside heading elements that language switching would wipe — covers moved out of the headings, restoring both hierarchy and i18n safety.",
      "Heading hierarchy normalized: the notifications and site-search page titles moved from inside cards to the page top level (the site-wide eyebrow + title + lead rhythm); notification filter chips and “mark all read” now form a standard toolbar row.",
      "The 11.5px half-step font size is gone (unified on the 11px token, removing 6 pages' local overrides), with badges/stats/timestamps aligned to the same token; Chinese-heading negative-tracking violations are now zero site-wide, including the component layer and the homepage.",
      "The chat visual island aligned to the main system by exact values: three semantic colors plus easing/shadow in chat, the full semantic variable set in chat-admin, and the assistant launcher's light theme moved from warm cream to the site-wide cool-white family — one set of semantic colors everywhere now.",
      "The numeric highlight pulse went from dead code to a real capability: a new ClubCommon.pulse helper auto-highlights balance changes in the points mall; static content on club-features/resources/guide gained scroll reveal.",
      "Homepage (3D background and page-flip untouched): five Chinese-heading negative-tracking spots zeroed; a dozen transition-duration literals in inline styles converged onto the 140/200/320ms motion tokens, matching the site-wide rhythm."
    ]
  },
  {
    "date": "2026-10-25",
    "title": "全站 UI 体系化收敛（第二轮）：语义令牌、动效体系与实验室收编",
    "enTitle": "Site-wide UI system convergence (round two): semantic tokens, motion system, and lab adoption",
    "items": [
      "设计令牌补齐语义层：字号 7 档阶梯、行高、间距 8 档、圆角中档、z-index 阶梯与容器宽度令牌，全部亮暗双套，全站唯一真源仍是 club-ui.css。",
      "动效令牌全量采纳：全站过渡时长收敛为 140/200/320ms 三档 + 统一缓动；新增页面切换过渡（View Transitions 渐进增强）与数值变化高亮脉冲。",
      "keyframes 收编为全站注册表：club-* 动画名只允许在 club-ui.css 定义，新增守卫工具强制；「减少动效」兜底从 club 页扩展到全站（含实验室/游戏/首页）。",
      "十个实验室与监控页全部收编共享体系：迷宫/排序/数据结构/动态规划/图论/堆/树/实验室选择/Satori 剖析/APPMonitor 挂入 body.club-page，删除页内自绘顶栏、旧变量映射与本地亮色覆盖块，主题真源从 3 处归 1。",
      "Satori 决策剖析实验室按「实验页零后端」契约摘除服务门禁，专用检查器在 main 上首次 file:// 与 HTTP 双侧全绿。",
      "club-shell 新增共享页脚（品牌 + 快速链接 + 版权，随语言切换重建）与滚动显现（data-reveal，无 JS/减少动效时始终可见）；更新日志时间线接入阶梯显现。",
      "中文排版细节：标题不再吃负字距、标题/正文启用 balance/pretty 换行、新增 .club-prose 长文模板（68ch 阅读宽度）与 .club-mono 数据字体工具类。",
      "响应式断点归一为 420/640/720/900/1100 五档，消灭 720/721、760/761、600/601 三胞胎断点；游戏页倒计时等旧时长字面值全部令牌化。",
      "标题语义修复：登录门禁内 h1 降级为 h2，AI Chat 与小Bru 补屏幕阅读器专用 h1；首页补加载 ClubCommon 工具层。",
      "新增 tools/check-ui-tokens.mjs 体系守卫（令牌真源、字体栈、动画注册表、main 骨架硬校验 + 断点/时长软提醒）并纳入 AGENTS.md 变更后检查；新增 docs/design-system.md 设计系统文档。",
      "3D 背景纯性能优化（视觉零变化）：three.js 移至文档末尾解除首屏阻塞；两处 WebGL 场景的首帧渲染推迟到首屏绘制之后（着色器编译不再卡白屏）；新增动态分辨率——持续掉帧的设备逐级降低内部渲染分辨率保流畅、稳定后回升，健康设备逐像素不变；补 WebGL 上下文丢失自动恢复、窗口缩放防抖与 bfcache 返回后星尘层重启。"
    ],
    "enItems": [
      "Design tokens gained a semantic layer: a 7-step type scale, line heights, an 8-step spacing scale, a mid radius, a z-index ladder, and container widths — all in dark and light pairs, with club-ui.css remaining the single source of truth.",
      "Motion tokens adopted everywhere: transition durations converge on 140/200/320 ms plus one shared easing; added page-transition crossfades (View Transitions progressive enhancement) and a numeric-change highlight pulse.",
      "Keyframes became a site-wide registry: club-* animation names may only be defined in club-ui.css, enforced by a new guard tool; the reduced-motion fallback now covers the whole site including labs, games, and the homepage.",
      "All ten lab and monitor pages joined the shared system: maze/sorting/DS/DP/graph/heap/tree/lab-hub/Satori/APPMonitor now run body.club-page with self-drawn topbars, legacy variable mappings, and local light-theme blocks removed — theme sources went from three to one.",
      "The Satori decision-trace lab dropped its service gate per the “labs stay local, zero backend” contract, and its dedicated checker passes both file:// and HTTP sides on main for the first time.",
      "club-shell gained a shared footer (brand + quick links + copyright, rebuilt on language change) and scroll reveal (data-reveal, always visible without JS or under reduced motion); the changelog timeline uses staggered reveals.",
      "Chinese typography details: headings no longer use negative tracking, balance/pretty line breaking is enabled for headings and body, and new .club-prose (68ch reading width) and .club-mono utilities shipped.",
      "Responsive breakpoints converged on the 420/640/720/900/1100 ladder, eliminating the 720/721, 760/761 and 600/601 triplets; legacy duration literals such as game countdowns are tokenized.",
      "Heading semantics fixed: gate headings demoted from h1 to h2, AI Chat and the assistant gained screen-reader-only h1s, and the homepage now loads the ClubCommon utility layer.",
      "Added tools/check-ui-tokens.mjs (token sources, font stacks, animation registry, main skeleton as hard checks; breakpoints and durations as warnings) to the AGENTS.md checklist, plus a docs/design-system.md reference.",
      "Pure performance pass on the 3D background (zero visual change): three.js moved to the end of the document to unblock first paint; both WebGL scenes defer their first frame until after first paint so shader compilation can no longer white-screen the page; added dynamic resolution — devices that keep dropping frames step down internal render resolution to stay smooth and recover when stable, while healthy devices stay pixel-identical; plus WebGL context-loss auto-recovery, debounced window resizing, and a star-dust restart after bfcache restores."
    ]
  },
  {
    "date": "2026-10-25",
    "title": "全站企业级 UI 三轮打磨：品牌字体、设计令牌与全页面翻新",
    "enTitle": "Site-wide enterprise UI polish: brand fonts, design tokens, and a full-page refresh",
    "items": [
      "全站接入自托管品牌字体：MiSans VF 中文变量字体（56 个分块按需加载）+ Inter 西文数字 + JetBrains Mono 等宽，排行榜与倒计时数字等宽对齐。",
      "设计令牌收敛为一套 --club-* 体系：动效时长/缓动、阴影层级、焦点环、精修滚动条统一；新增全局 toast 通知、骨架屏、空状态与按钮加载态（ClubCommon.toast / setBusy）。",
      "主内容统一进场动效（320ms 上浮淡入、逐级阶梯延迟），尊重系统「减少动效」设置。",
      "首页：手机访问提示从全屏弹窗改为底部横幅，页脚升级为品牌块 + 快速链接，成员/项目/时间线卡片补齐悬停细节。",
      "游戏页全面接入统一组件：五子棋执子选择升级为棋子大卡、模型选择按系列分组、木纹棋盘亮暗双主题适配；俄罗斯方块统计卡与 NEXT 面板化；贪吃蛇工具栏分组并补移动端安全区。",
      "八个算法实验室新增统一速度控制（0.5×–4×，跨页记忆）与「算法档案」教学面板：每个算法的核心思想、时间/空间复杂度与适用场景随选择联动。",
      "修复四个真 bug：数据结构实验室切换提示缺变量、迷宫搜索已访问格从不着色、动态规划亮色填表高亮失效、俄罗斯方块排行榜翻页引用未定义变量。",
      "管理后台安全升级：删除公告/活动补确认框与 5 秒撤销，成员/报名/配额删除同样支持撤销；新增搜索过滤与可重试的错误态。",
      "会员页体验补齐：表格手机端不再横向溢出、提交按钮防重复、原生 prompt 全部替换为内联表单、日期随语言切换。",
      "登录门禁统一锁形图标与文案结构，覆盖 15 个页面；错误页（404/502/503）正文获得完整排版。",
      "内容页细节：报名表单字段级校验、站内搜索即时联想与关键词高亮、更新日志按年分组、教学资源卡补文档封面与体积信息、社团盘支持键盘操作。",
      "双语补漏：全站扫描静态中文残留并清零（模型产品名除外），错误提示不再透出英文原始报错。"
    ],
    "enItems": [
      "Rolled out self-hosted brand fonts site-wide: MiSans VF variable Chinese (56 on-demand unicode-range chunks), Inter for Latin and digits, and JetBrains Mono — with tabular numerals for leaderboards and countdowns.",
      "Consolidated design tokens into one --club-* system: motion durations and easing, shadow levels, focus rings, and refined scrollbars; added global toasts, skeletons, empty states, and button loading states (ClubCommon.toast / setBusy).",
      "Added a unified entrance animation for main panels (320ms rise with staggered delays) that respects prefers-reduced-motion.",
      "Homepage: the mobile-visit modal became a bottom banner, the footer gained brand and quick links, and member/project/timeline cards received hover polish.",
      "Game pages moved onto the shared component system: gomoku side-picking became large stone cards with grouped model optgroups and a theme-aware wood board; Tetris gained stat cards and a NEXT panel; Snake got grouped toolbar and mobile safe-area.",
      "All eight algorithm labs gained a shared speed control (0.5×–4×, remembered across pages) and an “Algorithm profile” teaching panel with core idea, time/space complexity, and use cases for every algorithm.",
      "Fixed four real bugs: a missing variable in the DS lab switch log, search-lab visited cells never coloring, DP lab light-theme table highlights wiped out, and an undefined variable in Tetris leaderboard paging.",
      "Admin safety upgrade: deleting announcements/events now requires confirmation with a 5-second undo, member/join/quota deletions support undo too, plus search filters and retryable error states.",
      "Member pages: tables no longer overflow on mobile, submit buttons guard against double clicks, native prompt() calls were replaced with inline forms, and dates follow the UI language.",
      "All 15 sign-in gates share one lock-icon pattern; error pages (404/502/503) received full typography for admin-authored content.",
      "Content pages: field-level form validation, instant search with keyword highlighting, changelog grouped by year, resource cards with document covers and sizes, and keyboard-accessible drive rows.",
      "Localization sweep: scanned and cleared residual static Chinese across pages (model product names excepted), and error messages no longer leak raw English exceptions."
    ]
  },
  {
    "date": "2026-10-18",
    "title": "全站前端体验统一升级与 Chat 管理重组",
    "enTitle": "Site-wide UI overhaul and Chat admin restructure",
    "items": [
      "新增共享设计系统与交互层（club-ui.css / club-shell.js），统一 30 余个页面的面板、按钮、表单、表格、徽章与空状态。",
      "新增模块启动器：Ctrl/⌘+K 搜索并跳转全部功能与后台入口；管理入口按真实超管身份与已授予权限逐项过滤，未登录不显示任何后台入口。",
      "首页顶栏精简为核心导航，修复「实力」点击无反应（吸附定时器竞态）；其他页面顶栏新增首页/实力入口，直达能力矩阵。",
      "语言与主题切换器全站统一为同一款胶囊，修复部分页面被全局 button 规则染成绿色方块、以及首页两行挤压的问题。",
      "个人中心登录/注册改为单卡片双标签，支持互相切换并自动聚焦首个输入框。",
      "管理员总览的超管工具改为标签页，六个工具一次只显示一个；28 个功能开关按四类折叠；只读请求分批执行，避免首屏触发 HTTP 429。",
      "Chat 管理拆成供应商、模型、代理、配额与黑名单、模型授权、测试调用、使用记录七个分区，一次只显示一个。",
      "修复 file:// 本地打开时登录态无法跨来源复用、Chat 页面 ES module 被拦截导致黑屏、以及 Chat 管理超管判定与总览不一致的问题。",
      "补齐全站移动端适配：顶栏单行、切换器窄屏收成当前值、统计卡两列、表格与表单单列不溢出。"
    ],
    "enItems": [
      "Added a shared design system and interaction layer (club-ui.css / club-shell.js) unifying panels, buttons, forms, tables, badges, and empty states across 30+ pages.",
      "Added a module launcher (Ctrl/⌘+K) that searches every feature and admin entry; admin entries are filtered by real super-admin status and granted permissions, and hidden entirely when signed out.",
      "Slimmed the homepage top bar to core navigation, fixed the unresponsive Proof link (snap-timer race), and added Home/Proof entries to subpage headers.",
      "Unified language and theme switchers into one shared pill everywhere, fixing pages where global button rules turned them into green blocks and a two-row squeeze on the homepage.",
      "Rebuilt Member Center sign-in/registration as a single card with two tabs and automatic switching between them.",
      "Turned the super-admin tools into tabs (one tool at a time), collapsed 28 feature switches into four groups, and batched overview requests to avoid HTTP 429 on first paint.",
      "Split Chat administration into seven sections: providers, models, proxy, quota and blocklist, model access, test calls, and usage.",
      "Fixed sign-in state not carrying over under file://, a black screen caused by blocked ES modules on the Chat page, and inconsistent super-admin checks between Chat admin and the main admin hub.",
      "Completed mobile adaptation across the site: single-row headers, collapsed switchers on narrow screens, two-column stat cards, and non-overflowing tables and forms."
    ]
  },
  {
    "date": "2026-10-17",
    "title": "AI Chat 代理、配额与模型授权",
    "enTitle": "AI Chat proxy, quotas, and model access",
    "items": [
      "新增对外 Responses 代理：按路由下发只展示一次的访问密钥，支持启用、停用与永久撤销。",
      "新增全站与单用户每日/每周/每月 token 配额，以及用户黑名单与原因记录。",
      "新增模型用户授权：可设置模型对所有人可见，或仅对指定用户可见。",
      "Chat 管理补齐供应商、模型、用量审计与付费测试调用，并新增一次性明文密钥的复制与清除流程。",
      "代理与 Chat 函数增加 CORS 白名单、并发租约与乐观并发校验，管理操作不会调用供应商。"
    ],
    "enItems": [
      "Added an outward Responses proxy with per-route access keys shown once, plus enable, disable, and permanent revoke.",
      "Added site-wide and per-user daily/weekly/monthly token quotas, along with a user blocklist and reason log.",
      "Added model access control: a model can be visible to everyone or only to assigned users.",
      "Chat admin now covers providers, models, usage audit, and paid test calls, including one-time plaintext key copy and clear flows.",
      "Added CORS allowlists, concurrency leases, and optimistic concurrency checks to the proxy and Chat functions; admin operations never call providers."
    ]
  },
  {
    "date": "2026-10-16",
    "title": "上线社团 AI Chat 与 Chat 管理后台",
    "enTitle": "Club AI Chat and Chat admin console launched",
    "items": [
      "上线成员 AI Chat：多会话管理、模型选择、流式回复、停止生成与重新生成。",
      "支持图片与 PDF 附件、上下文估算与自动压缩，聊天记录仅保存在当前浏览器。",
      "新增自定义模型接入，可填写 Base URL 与密钥，密钥只保存在本机。",
      "新增 Chat 管理后台：供应商连接、模型参数、用量元数据审计，密钥只存在 Supabase Secret 中。",
      "Chat 相关页面接入中英双语与日间/暗色主题。"
    ],
    "enItems": [
      "Launched member AI Chat with multi-conversation management, model selection, streaming replies, stop, and regenerate.",
      "Added image and PDF attachments, context estimation and automatic compaction; conversations stay in the current browser only.",
      "Added custom model endpoints with Base URL and key, stored locally on the device.",
      "Added the Chat admin console for provider connections, model parameters, and usage metadata audits; keys live only in Supabase Secrets.",
      "Wired Chat pages into the bilingual dictionary and light/dark themes."
    ]
  },
  {
    "date": "2026-10-15",
    "title": "Gomoku-Satori 展示版与决策剖析实验室",
    "enTitle": "Gomoku-Satori showcase and decision lab",
    "items": [
      "上线从零自研的纯 JavaScript 五子棋引擎 Gomoku-Satori（版本号 11），不使用 Rapfi、WASM 或训练先验。",
      "Satori 可参与人机对战与模型对战，但不计积分、不上传训练数据、不写排行榜。",
      "上线决策剖析实验室：逐手展示威胁普查、候选评分、迭代加深、搜索树与 VCF/VCT 证明序列。",
      "引擎埋点默认关闭，开启追溯不改变落子结果与耗时，并加入断言校验。"
    ],
    "enItems": [
      "Shipped Gomoku-Satori (version 11), an in-house pure-JavaScript engine with no Rapfi, WASM, or trained priors.",
      "Satori plays both human and model matches but never scores, uploads training data, or writes leaderboards.",
      "Launched the decision lab exposing threat scans, candidate scores, iterative deepening, search trees, and VCF/VCT proofs per move.",
      "Tracing is off by default and provably does not change moves or timings, enforced by assertions."
    ]
  },
  {
    "date": "2026-10-14",
    "title": "V10Bru·我非我Champion 开放与实验页完善",
    "enTitle": "V10Bru Champion released and experiment page polish",
    "items": [
      "V10Bru·我非我Champion（10.6）全面开放，采用 V10Ultra 同款 Rapfi 配置并叠加全量开局先验，胜局 15 分。",
      "Champion 的人机与模型对战均上传自身视角胜负平全部结果。",
      "对战页与实验页同步接入 Champion，并优化模型对战与排行榜展示。",
      "补充多轮换色验收与资源指纹校验，确认黑白双方对局完整。"
    ],
    "enItems": [
      "Released V10Bru Champion (10.6) with the V10Ultra Rapfi configuration plus a full opening book, worth 15 points per win.",
      "Champion uploads all win/loss/draw results from its own perspective in both human and model matches.",
      "Wired Champion into the battle and experiment pages and improved model-match and leaderboard presentation.",
      "Added repeated color-swap acceptance runs with asset fingerprint checks to confirm complete games on both sides."
    ]
  },
  {
    "date": "2026-10-13",
    "title": "V10Thinker 深度验收与对战页优化",
    "enTitle": "V10Thinker depth validation and battle page improvements",
    "items": [
      "完成 V10Thinker 与 V10Flash、V10Exp 的多组换色验收，确认不同深度下的对局完整性。",
      "对战页补充模型对战结果列与黑白胜负展示。",
      "优化训练数据策略校验，覆盖更多模型版本组合。"
    ],
    "enItems": [
      "Completed color-swap acceptance runs for V10Thinker against V10Flash and V10Exp at multiple depths.",
      "Added model-battle result columns and black/white outcome display to the battle page.",
      "Extended training-data policy checks to cover more model version combinations."
    ]
  },
  {
    "date": "2026-10-12",
    "title": "V10Flash 与 V10Thinker 上线",
    "enTitle": "V10Flash and V10Thinker released",
    "items": [
      "上线 V10Flash（10.4）：Rapfi 自由网 + 自研战术层 + 冻结专家系统的三层融合，胜局 15 分。",
      "V10Flash 决策顺序固定为立即连五、VCF 必胜、必防、专家并行、开局先验、强制败招复核。",
      "上线 V10Thinker（10.5）：V10Ultra 同款 Rapfi 配置固定 16 层深度，胜局 16 分。",
      "两者均加入训练数据上传白名单，并生成各自的 file:// 离线包。"
    ],
    "enItems": [
      "Released V10Flash (10.4): a three-layer fusion of the Rapfi free network, an in-house tactical layer, and a frozen expert system, worth 15 points per win.",
      "V10Flash follows a fixed decision order: immediate win, VCF win, forced block, parallel experts, opening book, then forced-loss recheck.",
      "Released V10Thinker (10.5): the V10Ultra Rapfi configuration fixed at 16 plies, worth 16 points per win.",
      "Both joined the training-upload allowlist and ship their own file:// offline packages."
    ]
  },
  {
    "date": "2026-10-11",
    "title": "V10Ultra 与 V10Exp 上线",
    "enTitle": "V10Ultra and V10Exp released",
    "items": [
      "上线 V10Ultra（10.1）：Rapfi 自由网决策，胜局 15 分，支持 HTTP 与 file:// 双路径。",
      "上线 V10Exp（10.3）：Rapfi、V9Thinker 与 V10 专家融合，新增独立证明核心，胜局 15 分。",
      "V9Mesa、V10Mesa 纳入模型列表并各自计分。",
      "完善换色验收工具链，记录资源指纹与棋谱重放结果。"
    ],
    "enItems": [
      "Released V10Ultra (10.1) with Rapfi free-network decisions, 15 points per win, working over both HTTP and file://.",
      "Released V10Exp (10.3), fusing Rapfi with V9Thinker and V10 experts behind an independent proof core, 15 points per win.",
      "Added V9Mesa and V10Mesa to the model list with their own scores.",
      "Improved the color-swap acceptance tooling with asset fingerprints and move-by-move replay."
    ]
  },
  {
    "date": "2026-10-10",
    "title": "五子棋训练模型拆分与历史模型上架",
    "enTitle": "Gomoku training models split and legacy versions published",
    "items": [
      "拆分 V9、V9Pro、V9Thinker 专用训练模型，按数据边界独立生成，避免版本间胜负污染先验。",
      "将 V1、V2、V3、V6、V7、V8 历史模型整理到独立目录并接入对战页。",
      "新增训练数据构建脚本，自动扫描全部期次目录并输出各期局数。"
    ],
    "enItems": [
      "Split dedicated training models for V9, V9Pro, and V9Thinker so priors are not polluted across model versions.",
      "Moved legacy V1, V2, V3, V6, V7, and V8 models into their own folders and wired them into the battle page.",
      "Added a training-data build script that scans every period folder and reports per-period game counts."
    ]
  },
  {
    "date": "2026-10-05",
    "title": "首页 3D 场景与 iPad 兼容性修复",
    "enTitle": "Homepage 3D scene and iPad compatibility fixes",
    "items": [
      "修复 iPad 上全屏透明 Canvas 合成导致的闪烁色块，触屏设备改用稳定的分层绘制。",
      "调整章节飞行模式的层级与绘制边界，避免固定层在触控滚动时残留旧画面。",
      "优化小屏下章节标题、证明带与导航的可读性。"
    ],
    "enItems": [
      "Fixed flashing tiles caused by full-screen transparent canvas compositing on iPad by using stable layered painting on touch devices.",
      "Adjusted chapter-flight stacking and paint boundaries so fixed layers do not retain stale frames during touch scrolling.",
      "Improved readability of chapter headings, the proof band, and navigation on small screens."
    ]
  },
  {
    "date": "2026-09-09",
    "title": "行于无垠完善与后台细节优化",
    "enTitle": "Boundless Run polish and admin refinements",
    "items": [
      "继续完善行于无垠的操作手感、武器表现与关卡节奏。",
      "管理员总览与 APPMonitor 发布页细节调整。",
      "签到与中英词典小幅修正。"
    ],
    "enItems": [
      "Continued polishing Boundless Run controls, weapon feel, and level pacing.",
      "Refined the admin hub and APPMonitor release page details.",
      "Made small corrections to check-in and the bilingual dictionary."
    ]
  },
  {
    "date": "2026-09-06",
    "title": "行于无垠联机 PK 与战斗系统完善",
    "enTitle": "Boundless Run online PK and combat improvements",
    "items": [
      "完善联机 PK：房间创建与加入、邀请码、实时对战与结果结算。",
      "补充武器、敌人与场景素材，优化射击与受击反馈。",
      "增加外部脚本加载监测与错误提示，便于排查 CDN 问题。"
    ],
    "enItems": [
      "Completed online PK with room creation and joining, invite codes, live matches, and result settlement.",
      "Added weapon, enemy, and scene assets and improved shooting and hit feedback.",
      "Added monitoring and error messages for external script loading to diagnose CDN issues."
    ]
  },
  {
    "date": "2026-09-04",
    "title": "行于无垠联机对战上线",
    "enTitle": "Boundless Run online battles launched",
    "items": [
      "新增实时联机 PK 面板：创建房间、输入邀请码加入、下注与对战。",
      "接入 Supabase 实时通道，支持双人对战状态同步。",
      "修复多轮联机中的重连与状态残留问题。"
    ],
    "enItems": [
      "Added a real-time PK panel with room creation, invite-code joining, wagers, and matches.",
      "Connected Supabase realtime channels for two-player state synchronization.",
      "Fixed reconnect and stale-state issues across repeated online matches."
    ]
  },
  {
    "date": "2026-08-29",
    "title": "行于无垠美术升级与玩法扩充",
    "enTitle": "Boundless Run art upgrade and gameplay expansion",
    "items": [
      "替换角色、敌人、金币与武器为正式素材，并做压缩优化。",
      "扩充武器系统与关卡内容，调整难度曲线。",
      "优化页面加载与资源体积。"
    ],
    "enItems": [
      "Replaced placeholder characters, enemies, coins, and weapons with final assets and optimized their size.",
      "Expanded the weapon system and level content and retuned the difficulty curve.",
      "Improved page loading and asset footprint."
    ]
  },
  {
    "date": "2026-08-28",
    "title": "行于无垠横屏闯关游戏上线",
    "enTitle": "Boundless Run side-scrolling game launched",
    "items": [
      "新增横屏闯关射击游戏「行于无垠」，支持移动、瞄准、射击与装备强化。",
      "接入首页作品展示与社团功能入口。",
      "补充游戏素材与基础关卡流程。"
    ],
    "enItems": [
      "Added Boundless Run, a side-scrolling action shooter with movement, aiming, shooting, and upgrades.",
      "Wired it into the homepage showcase and the club features hub.",
      "Added game assets and the core level flow."
    ]
  },
  {
    "date": "2026-08-26",
    "title": "课程签到日统计与签到体验优化",
    "enTitle": "Course check-in daily stats and check-in improvements",
    "items": [
      "新增课程签到日统计：按日期查询当天记录并显示人数。",
      "签到结果与状态提示补充日间主题配色。",
      "优化签到表单在小屏下的排布。"
    ],
    "enItems": [
      "Added daily course check-in statistics with date lookup and attendee counts.",
      "Added light-theme colors for check-in results and status hints.",
      "Improved check-in form layout on small screens."
    ]
  },
  {
    "date": "2026-08-25",
    "titleKey": "changelog.entries.v20260825.title",
    "itemKeys": [
      "changelog.entries.v20260825.item1",
      "changelog.entries.v20260825.item2",
      "changelog.entries.v20260825.item3",
      "changelog.entries.v20260825.item4"
    ],
    "title": "AI 可解释性面板与课程签到入口优化",
    "enTitle": "AI explainability panel and course check-in improvements",
    "enItems": [
      "Added optional AI decision panels to Gomoku, Tetris, and Snake.",
      "Panels show candidate actions, search depth, evaluation, targets, or predicted paths.",
      "Added a course check-in shortcut to the homepage top bar, opening course check-in by default.",
      "Fixed light-theme Gomoku stone colors and AI panel checkbox visibility."
    ],
    "items": [
      "五子棋、俄罗斯方块、贪吃蛇新增可选 AI 决策面板。",
      "面板展示候选动作、搜索深度、评估分、目标落点或预测路径等信息。",
      "首页顶栏新增课程签到快捷入口，进入后默认选择课程签到。",
      "修复日间主题下五子棋黑白棋子颜色和 AI 面板复选框可见性问题。"
    ]
  },
  {
    "date": "2026-08-24",
    "titleKey": "changelog.entries.v20260824.title",
    "itemKeys": [
      "changelog.entries.v20260824.item1",
      "changelog.entries.v20260824.item2",
      "changelog.entries.v20260824.item3",
      "changelog.entries.v20260824.item4"
    ],
    "title": "中英双语与日间/暗色双主题完善",
    "enTitle": "Bilingual dictionary and light/dark themes completed",
    "enItems": [
      "Expanded Chinese and English dictionary switching across the homepage and public pages.",
      "Added light/dark themes with Beijing-time automatic switching.",
      "Built the light theme around warm paper white and cinnabar orange-red accents.",
      "Unified theme adaptation across homepage, admin pages, labs, and AI games."
    ],
    "items": [
      "完善首页和公共页面的中英文词典切换。",
      "增加日间/暗色双主题系统，并支持按北京时间自动切换。",
      "日间主题采用暖白工程纸与朱砂橙红视觉。",
      "统一首页、管理页、实验室和 AI 游戏页面的主题适配。"
    ]
  },
  {
    "date": "2026-08-23",
    "title": "上线 AI 贪吃蛇多模式页",
    "enTitle": "AI Snake multi-mode page launched",
    "enItems": [
      "Added normal play, AI demo, AI assist with dark paths and turn hints, plus two-board versus mode.",
      "The AI sees only the current apple; AI Play and Assist need no nickname and are not ranked.",
      "Versus ranking uses player score minus AI score; surrender is not recorded.",
      "Added Snake to the homepage AI games, flagship works, club features, and project showcase."
    ],
    "items": [
      "新增贪吃蛇成果页：正常游玩、AI 演示、AI 辅助深色轨迹与转向提醒、双窗人机对战",
      "AI 仅感知当前苹果；AI 游玩 / AI 辅助免昵称不记榜；普通与人机对战对齐五子棋昵称流程",
      "人机对战按玩家分减 AI 分记榜，投降不记录，仅撞墙或撞自己结算",
      "首页「AI 博弈」与「旗舰作品」、社团功能与项目沉淀同步接入贪吃蛇"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "修复俄罗斯方块 AI 游玩决策失效",
    "enTitle": "Fixed Tetris AI-play decision failures",
    "enItems": [
      "Fixed AI animation being blocked from rotating or moving and only soft-dropping in the center.",
      "AI Play and AI Assist no longer require a nickname or save scores; only normal and versus modes are ranked.",
      "Added Stop controls for non-ranked AI modes.",
      "Added optional column beams and hard-drop landing outlines, remembered locally.",
      "Compressed the one-screen Tetris layout and scaled the board by viewport height.",
      "Fixed cloud nickname confirmation and made score saving Supabase-only.",
      "Added mutually exclusive AI soft-drop x1.25 and hard-drop x2 options for versus scoring.",
      "Added optional AI hard drop for AI Play.",
      "Updated the project showcase to state that teaching resources and the AI bot platform are live.",
      "Added mobile touch controls for Tetris.",
      "Fixed mobile versus controls being pushed outside the viewport."
    ],
    "items": [
      "修复 AI 游玩动画阶段因 aiBusy 拦截导致无法旋转/平移、只在中间软降的问题",
      "AI 游玩与 AI 辅助改为免昵称、不存档；仅普通游玩与人机对战需要昵称记分",
      "AI 游玩 / AI 辅助新增「停止」按钮，非计分模式可随时结束且不写榜",
      "全模式增加可开关的左右列光束与硬降落点轮廓辅助，偏好本地记忆",
      "压缩俄罗斯方块一屏布局：顶栏控件收紧、得分/NEXT 侧置、棋盘按视口高度缩放",
      "修复俄罗斯方块云端重名确认不弹窗；成绩改为仅写 Supabase",
      "人机对战新增互斥的 AI 软降×1.25 / 硬降×2，记榜乘在最终分差",
      "AI 游玩展示可勾选开启 AI 硬降：对齐后瞬降锁定，关闭则保留逐步下落动画",
      "项目沉淀「教学资源与 AI Bot 对战平台」改为已经上线，并写明四份教材 + 算法可视化、五子棋与俄罗斯方块",
      "俄罗斯方块新增移动端触控操作：十字键移动/软降，右侧旋转与硬降；AI 游玩模式自动隐藏",
      "修复移动端人机对战按键被 AI 盘挤出视口：双盘并排缩小，触控条固定底部，并按实测高度缩放盘面"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "上线 AI 俄罗斯方块多模式页",
    "enTitle": "AI Tetris multi-mode page launched",
    "enItems": [
      "Added normal play, AI demo, AI assist ghosting, and fair versus mode.",
      "Versus players share the same piece sequence; AI soft and hard drop are disabled.",
      "Added Tetris to homepage AI games and flagship works alongside APPMonitor."
    ],
    "items": [
      "新增俄罗斯方块成果页：正常游玩、AI 演示、AI 辅助阴影、公平人机对战",
      "人机对战双方共用同序列方块，AI 禁用软降/硬降；普通榜与对战榜对齐五子棋昵称流程",
      "首页「AI 博弈」与「旗舰作品」接入俄罗斯方块，旗舰作品同步展示 APPMonitor"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "首页导航高亮与移动端提示",
    "enTitle": "Homepage navigation highlight and mobile hint",
    "enItems": [
      "Fixed the scroll-progress navigation incorrectly highlighting Proof on Home and Works.",
      "Added a best-experience-on-PC notice for non-desktop visitors."
    ],
    "items": [
      "修复滚动进度导航在首页/作品误高亮「实力」的问题",
      "非电脑端增加「使用 PC 端浏览获得最佳效果」提示弹窗"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "登录入口统一到个人中心",
    "enTitle": "Sign-in moved to Member Center",
    "enItems": [
      "Moved registration and sign-in to Member Center and connected Club Drive WebDAV after sign-in.",
      "Moved Club Drive into Club Features and removed its standalone top-bar link.",
      "Unified unsigned-user redirects to Member Center."
    ],
    "items": [
      "登录、注册完整迁移到个人中心，登录后自动连接社团盘 WebDAV",
      "社团盘入口改到社团功能页，官网顶栏不再单独放社团盘",
      "各功能页未登录跳转统一改为前往个人中心"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "上线官网报名系统",
    "enTitle": "Website application system launched",
    "enItems": [
      "Added the club_join_applications table and dedicated can_join permission.",
      "The Join Now button opens a public application form for name, class, contact method, and introduction.",
      "Administrators can review and delete applications from Admin Hub."
    ],
    "items": [
      "新增报名表 club_join_applications，并下放独立权限 can_join",
      "首页「立即加入」跳转公开报名页，支持姓名、班级、联系方式类型与选填介绍提交",
      "管理端可查看全部报名记录并逐条删除，入口已接入管理员总览"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "移动端小屏布局修复",
    "enTitle": "Small-screen mobile layout fixes",
    "enItems": [
      "Fixed layout competition among the top brand, identity, and mobile menu.",
      "Added wrapping and shrinking protection for member cards, project status rows, and Hero tags.",
      "Verified narrow layouts avoid notable horizontal overflow."
    ],
    "items": [
      "修复顶部品牌、身份信息与移动菜单在窄屏下的空间竞争",
      "补齐成员卡片、项目状态行与 Hero 技术标签的收缩和换行保护",
      "验证窄屏页面无明显横向溢出，保留原有滚动吸附与动态交互"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "首页动态交互精修",
    "enTitle": "Homepage interaction refinement",
    "enItems": [
      "Added top scroll progress and automatic current-section navigation highlight.",
      "Added subtle card tilt and sheen tracking for precise desktop pointers.",
      "Disabled nonessential interactions on mobile and reduced-motion mode."
    ],
    "items": [
      "新增顶部滚动进度反馈，并让导航自动高亮当前区块",
      "桌面精细指针下加入卡片微倾斜与光泽跟随，保持布局稳定",
      "移动端与减弱动效模式自动关闭非必要交互，保留清晰静态状态"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "上线成员展示后台",
    "enTitle": "Member showcase administration launched",
    "enItems": [
      "Added dedicated can_members permission and an Admin Hub entry.",
      "Administrators can create, edit, remove, sort, and show member cards.",
      "Homepage prefers admin data and falls back to static members.json when needed."
    ],
    "items": [
      "新增独立权限 can_members，并接入管理员总览入口与权限下放",
      "管理端可增删改首页成员卡片：姓名、班级、简介、排序、是否展示与可选图床图片 URL",
      "首页优先读取后台展示数据；接口失败或空表时回退静态 members.json"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "修复 Hero 大招牌挤扁与证明带首屏可见",
    "enTitle": "Fixed compressed Hero title and first-screen proof strip",
    "enItems": [
      "Merged the proof strip into Hero to avoid scroll-snap skipping it.",
      "Changed Hero to a vertical single-screen layout.",
      "Compressed first-screen spacing so the proof strip remains visible."
    ],
    "items": [
      "证明带并入 Hero 区块，避免 scroll-snap 跳过导致不可见",
      "Hero 改为纵向一屏布局，修复大招牌被横向挤成一条的问题",
      "压缩首屏间距并在桌面固定视口高度，保证证明带落在首屏内"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "首页技术感视觉精修",
    "enTitle": "Homepage technical visual refinement",
    "enItems": [
      "Retained the dark cyan-violet neon character while strengthening hierarchy.",
      "Added a precise systems-interface feel to Hero, stages, proof strip, and capability cards.",
      "Protected narrow layouts from decoration and subtitle overflow."
    ],
    "items": [
      "保留深色青紫霓虹基因，强化背景层次、边界线与信息层级",
      "Hero、阶段轨道、证明带与能力卡片增加精密系统界面质感",
      "补齐移动端窄屏保护，确保技术装饰线与英文副标题不产生溢出"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "首页恢复企业级区块吸附滚动",
    "enTitle": "Restored enterprise-style section snap scrolling",
    "enItems": [
      "Restored mandatory desktop scroll snapping between full sections.",
      "Kept the proof strip within its narrative and used proximity snapping on mobile."
    ],
    "items": [
      "桌面端恢复 scroll-snap mandatory：轻微滚动即吸附到下一完整区块",
      "证明带不单独吸附，避免打断叙事；移动端改用 proximity，减少动效偏好下关闭吸附"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "首页企业级深色霓虹外观翻新",
    "enTitle": "Homepage enterprise dark-neon refresh",
    "enItems": [
      "Reorganized the homepage information architecture from Hero to join section.",
      "Refined the dark neon visual language into a restrained enterprise style.",
      "Updated the three-stage club development narrative."
    ],
    "items": [
      "首页信息架构重排：Hero → 实力证明带 → 能力矩阵 → 旗舰作品 → 成员 / 项目 / 活动 → 加入",
      "保留深色霓虹基因，改为克制企业风：单主 CTA「立即加入」、算法实验室次级、APPMonitor 降为文字入口",
      "同步三阶段文案：官网建设 → 五子棋与全套管理系统 → 投入社团正常使用"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "修复绑定列表误显示未绑定",
    "enTitle": "Fixed bindings incorrectly shown as unbound",
    "enItems": [
      "Fixed Admin Hub misclassifying existing name-and-class bindings as unbound.",
      "Built the binding list from all Auth users with profile-table fallbacks.",
      "Kept compatibility with older APIs that omit the bound field."
    ],
    "items": [
      "修复管理员总览把已有姓名班级误判为「未绑定」的问题（表内数据未丢失）",
      "绑定列表改为以 Auth 全量用户为主，并兜底合并 club_profiles / club_member_profiles",
      "前端兼容旧接口：即使未返回 bound，只要有姓名或班级也会正确显示并允许编辑"
    ]
  },
  {
    "date": "2026-08-22",
    "title": "管理员总览支持全量账号绑定编辑",
    "enTitle": "Admin Hub supports editing bindings for all accounts",
    "enItems": [
      "Name, class, and account binding now lists every registered account.",
      "Shows an Unbound state when Chinese name or class is missing.",
      "Super-admins can edit any binding and see bound versus registered totals."
    ],
    "items": [
      "姓名 · 班级 · 账号绑定改为展示全部已注册账号，不再只显示已绑定记录",
      "未绑定中文姓名或班级时，列表中显示「未绑定」状态",
      "超管可直接编辑任意账号的姓名与班级绑定，统计改为「已绑定 / 注册」"
    ]
  },
  {
    "date": "2026-08-21",
    "title": "算法可视化实验室大幅扩容",
    "enTitle": "Algorithm visualization lab greatly expanded",
    "enItems": [
      "Added graph labs for Dijkstra, Bellman-Ford, SPFA, and Floyd-Warshall.",
      "Added dynamic-programming labs for Fibonacci, LIS, and 0-1 Knapsack.",
      "Added binary-tree and heap labs with interactive operations.",
      "Expanded the lab selector to seven entries and updated homepage copy."
    ],
    "items": [
      "新增图论实验室：Dijkstra、Bellman–Ford、SPFA、Floyd–Warshall 最短路可视化",
      "新增动态规划实验室：斐波那契递推、LIS、0-1 背包填表与最优方案回溯",
      "新增二叉树实验室：前中后序 / DFS / 层序遍历，BST 插入删除，字典序二叉树",
      "新增堆实验室：建堆、插入上浮、删除下沉、堆排序，数组与树双视图同步",
      "实验室选择页扩展为七大入口，首页与社团功能文案已同步"
    ]
  },
  {
    "date": "2026-08-21",
    "title": "算法实验室新增数据结构可视化",
    "enTitle": "Data-structure visualizations added to the algorithm lab",
    "enItems": [
      "Added interactive stack, queue, and linked-list demonstrations.",
      "Shows LIFO stack and FIFO queue operations.",
      "Linked lists support insertion, search, deletion, and highlighted pointer traversal.",
      "Updated the selector, homepage, and features copy."
    ],
    "items": [
      "新增数据结构实验室：支持栈、队列与链表的即时操作演示",
      "栈演示 LIFO（push / pop / peek），队列演示 FIFO（enqueue / dequeue / front）",
      "链表支持头插、尾插、按值查找与按值删除，并逐步高亮指针遍历",
      "实验室选择页同步增加第三入口，首页与社团功能文案已更新"
    ]
  },
  {
    "date": "2026-08-21",
    "title": "上线积分兑换商城",
    "enTitle": "Points redemption mall launched",
    "enItems": [
      "Added dedicated can_mall permission and Admin Hub integration.",
      "Administrators can manage item names, descriptions, prices, stock, status, and images.",
      "Members can redeem listed items with club points; stock and points update immediately.",
      "Requires a bound name and class before redemption."
    ],
    "items": [
      "新增独立权限 can_mall，并接入管理员总览与权限下放",
      "管理端可自定义商品名称、说明、价格、库存、上架状态与可选配图 URL；已上架也可编辑",
      "社员端可浏览上架商品并用积分兑换；兑换立即扣分减库存",
      "兑换记录支持「已处理」删除；兑换前需先在个人中心绑定姓名班级"
    ]
  },
  {
    "date": "2026-08-21",
    "title": "活动公告支持再次推送主页",
    "enTitle": "Activities and notices can be promoted again",
    "enItems": [
      "Added a Promote to homepage again action for published items.",
      "Previously dismissed recommendations can be shown once more.",
      "Undismissed users keep their existing behavior."
    ],
    "items": [
      "已发布的活动与公告新增“再次推送主页”按钮",
      "再次推送后，此前点过“不再提醒”的用户会再看到一次首页推荐",
      "未点过“不再提醒”的用户行为不变；未发布项不显示该按钮"
    ]
  },
  {
    "date": "2026-08-21",
    "title": "修复超管名单加载与刷新",
    "enTitle": "Fixed super-admin list loading and refresh",
    "enItems": [
      "Completed super-admin list rendering and dedicated refresh logic.",
      "Added a Refresh super-admin list button.",
      "Disabled revocation for yourself and when only one super-admin remains."
    ],
    "items": [
      "补齐管理员总览超管名单渲染与单独刷新逻辑，解决一直停在“正在读取超管名单”",
      "超管交接区块新增“刷新超管名单”按钮",
      "撤销按钮对本人与仅剩 1 名超管时禁用，并显示原因"
    ]
  },
  {
    "date": "2026-08-21",
    "title": "修复超管入口查询失败",
    "enTitle": "Fixed super-admin access query failure",
    "enItems": [
      "Fixed incorrect PostgREST OR syntax in the club_super_admins query.",
      "Switched to exact user_id and email lookups with an initial-admin fallback.",
      "Still temporarily shows Admin Hub for initial super-admins if the backend does not recognize them."
    ],
    "items": [
      "修复 club_super_admins 查询误用 PostgREST or 语法，导致已部署后仍查不到超管",
      "改为按 user_id / email 精确查询，并保留初始超管临时兜底",
      "前端在后端未识别超管时，对初始超管仍临时显示管理员总览入口"
    ]
  },
  {
    "date": "2026-08-21",
    "title": "超管交接与动态超管名单",
    "enTitle": "Super-admin handover and dynamic roster",
    "enItems": [
      "Moved super-admin management into club_super_admins instead of hard-coded accounts.",
      "Added super-admin-only handover controls in Admin Hub.",
      "Prevents self-revocation and always retains at least one super-admin.",
      "Unified frontend access gates around the staff_access_get result."
    ],
    "items": [
      "超管身份改为 club_super_admins 动态维护，不再在服务器端写死 Haimingadmin / Collen",
      "管理员总览新增仅超管可见的超管交接入口，支持升级与撤销",
      "不能撤销自己的超管权限，且系统至少保留 1 名超管",
      "前端门禁统一以 staff_access_get 服务端结果为准"
    ]
  },
  {
    "date": "2026-08-21",
    "title": "首页推荐弹窗与公告推荐开关",
    "enTitle": "Homepage recommendation modal and notice toggle",
    "enItems": [
      "Added a homepage recommendation toggle for published notices.",
      "Homepage automatically opens only recommended notices and activities.",
      "Close skips the current item and continues to the next recommendation.",
      "Do-not-remind applies only to the current item."
    ],
    "items": [
      "发布/编辑公告新增首页推荐开关，与活动推荐设置保持一致",
      "首页只自动弹出已勾选首页推荐的公告和活动",
      "关闭叉号只跳过当前推荐，并继续展示下一条推荐",
      "显示不再提醒仅永久关闭当前条，返回首页时其他推荐仍会显示"
    ]
  },
  {
    "date": "2026-08-20",
    "title": "权限下放与活动公告系统",
    "enTitle": "Delegated permissions and events-notices system",
    "enItems": [
      "Haimingadmin and Collen can assign five operational permissions.",
      "Password resets and binding review remain super-admin-only.",
      "Management panels now follow staff_access instead of hard-coded email gates.",
      "Added event and notice publishing, registration lists, and homepage updates.",
      "Added Events and Notices links to Club Features and site navigation."
    ],
    "items": [
      "仅 Haimingadmin / Collen 可分配签到、积分、留言、邀请码、活动公告五项管理权限",
      "密码重置申请、直接改密、姓名班级账号绑定查看仍为超管专属",
      "签到/积分/留言/邀请码管理面板按 staff_access 权限显示，不再写死超管邮箱",
      "新增活动与公告系统：后台发布、报名名单、首页最新公告动态接入",
      "社团功能页与官网导航加入活动公告入口"
    ]
  },
  {
    "date": "2026-08-20",
    "title": "密码重置：申请秘钥 + 管理员直接改密",
    "enTitle": "Password reset: request secret and direct admin reset",
    "enItems": [
      "Members can submit reset requests and administrators can issue unique 24-hour secrets.",
      "Applicants can set a new password without deleting accounts or data.",
      "Administrators can review requests and reset a selected account directly.",
      "The system never stores or exposes plaintext passwords."
    ],
    "items": [
      "支持社员提交重置申请，管理员生成 24 小时唯一秘钥",
      "申请者凭秘钥直接设置新密码，不删除账号、不丢失数据",
      "管理员总览可查看申请并直接给指定账号改密",
      "系统不保存、也不展示任何明文密码"
    ]
  },
  {
    "date": "2026-08-20",
    "title": "官网导航精简与社团功能页",
    "enTitle": "Simplified site navigation and Club Features page",
    "enItems": [
      "Simplified the homepage top bar to core navigation.",
      "Added Club Features as a central entry for labs, Gomoku, teaching resources, check-in, and inbox.",
      "Moved the changelog entry to Member Center.",
      "Shows Admin Hub only to super-admins or authorized managers."
    ],
    "items": [
      "首页顶栏精简为核心导航，减少拥挤与垂直堆叠",
      "新增社团功能页，集中算法实验室、五子棋、教学资源、签到兑换、社员留言箱",
      "更新日志入口移入个人中心",
      "管理员总览仅在超管或已授权管理账号登录后显示"
    ]
  },
  {
    "date": "2026-08-20",
    "title": "管理员总览、更新日志与绑定查看",
    "enTitle": "Admin Hub, changelog, and binding review",
    "enItems": [
      "Added an Admin Hub for Haimingadmin and Collen.",
      "Grouped check-in, points, inbox, and Club Drive invite management.",
      "Administrators can inspect name, class, and login-account bindings.",
      "Launched a public website changelog."
    ],
    "items": [
      "新增管理员后台总览，仅 Haimingadmin 与 Collen 可访问",
      "汇总签到、积分、留言、社团盘邀请码等管理入口",
      "管理员可查看中文姓名、班级与登录账号绑定情况",
      "新增对所有人开放的网站更新维护日志"
    ]
  },
  {
    "date": "2026-08-20",
    "title": "个人中心与社员资料绑定",
    "enTitle": "Member Center and member profile binding",
    "enItems": [
      "Added Member Center using existing Club Drive accounts.",
      "Supports Chinese name and class binding with the points leaderboard.",
      "Check-in redemption and inbox prefill bound identity details.",
      "Added an independent profile-binding table without changing old schemas."
    ],
    "items": [
      "新增个人中心，复用现有社团盘账号",
      "支持绑定中文姓名与班级，并关联积分榜",
      "签到兑换自动填写已绑定姓名",
      "社团留言箱自动填写已绑定姓名和班级",
      "新建独立资料绑定表，不修改旧表结构"
    ]
  },
  {
    "date": "2026-08-19",
    "title": "五子棋训练数据与课程签到",
    "enTitle": "Gomoku training data and course check-in",
    "enItems": [
      "Uploads complete move data to WebDAV gomokudata when the AI loses.",
      "Added an independent gomoku-training Edge Function without Club Drive access.",
      "Added course check-in and administrator review to check-in redemption.",
      "Changed Restart to Surrender during matches and records losses."
    ],
    "items": [
      "AI 失败时上传完整落子数据到 WebDAV gomokudata 目录",
      "独立 gomoku-training Edge Function，不开放社团盘权限",
      "签到兑换新增课程签到与管理员审核流程",
      "对局中“重新开始”改为“投降”，并记录负场"
    ]
  },
  {
    "date": "2026-08-18",
    "title": "签到兑换与积分系统",
    "enTitle": "Check-in redemption and points system",
    "enItems": [
      "Administrators can generate check-in codes with points, usage, and expiry settings.",
      "Members can redeem points with Chinese names and check-in codes.",
      "Added pending-name lists and usage-record refresh.",
      "Launched the member points leaderboard."
    ],
    "items": [
      "管理员可生成签到码、设置积分、用量和有效期",
      "普通社员可凭中文姓名与签到码兑换积分",
      "新增待处理姓名列表与使用记录刷新",
      "社员积分公示页上线"
    ]
  },
  {
    "date": "2026-08-17",
    "title": "官网基础能力完善",
    "enTitle": "Core website capabilities completed",
    "enItems": [
      "Connected algorithm visualization lab entries to the homepage projects section.",
      "Unified teaching-resource downloads through 123 Cloud links.",
      "Improved search-maze path and wall contrast.",
      "Kept Club Drive and Member Inbox available."
    ],
    "items": [
      "算法可视化实验室入口接入首页项目展示",
      "教学资源下载统一替换为 123 云盘链接",
      "搜索迷宫道路与墙体对比度优化",
      "社团盘与社员留言箱持续可用"
    ]
  }
]);
