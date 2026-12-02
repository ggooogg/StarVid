# StarVid

基于 **Vue 3 + Vite + Vue Router + Pinia** 的在线视频聚合播放 Web 应用，UI 为项目内自建组件。
通过代理聚合多个资源站（CMS 采集接口）进行搜索，并接入豆瓣热门与推荐数据。

## 功能

- 多源并发搜索、流式结果展示、按「来源 + ID」去重，并严格过滤标题、年份与单集/多集类型。
- 首页热门推荐、短剧片单，以及电影 / 剧集 / 动漫 / 综艺的豆瓣分类与多级筛选。
- ArtPlayer + hls.js 播放，支持选集、换源、画质测速优选、跳过片头片尾和播放进度记忆。
- 自动播放被拦截时先静音起播，首次用户操作后恢复声音。
- 横屏全屏与方向锁定；无法锁定时使用 CSS 旋转兜底，并处理翻转中的异步锁定与验证。
- 可切换的 m3u8 广告分片过滤、豆瓣图片/数据代理、收藏与观看历史。
- 手动浅色 / 深色主题，偏好保存在浏览器 `localStorage`。

## 开发与构建

```bash
npm install
npm run dev
npm run build
npm run preview
```

## 配置

可通过 `.env` 调整 `VITE_API_TIMEOUT`、`VITE_PROXY_MODE`、`VITE_PROXY_URL`、`VITE_FUNC_URL`、`VITE_CDN_PROXY_URL` 与 `VITE_PROXY_UA`。
其中 `VITE_PROXY_MODE` 支持 `proxy` / `function`，未设置时开发环境使用本地代理，生产环境使用云函数。

## 目录

```text
src/
├── main.js                 # 应用入口
├── App.vue                 # 根组件
├── style.scss              # 全局样式与主题变量
├── router/                 # 路由
├── layouts/                # 侧边栏、顶栏与主体布局
├── stores/                 # 设置、收藏、历史与 UI 状态
├── data/apiSites.js        # 资源站同步、选源与代理地址
├── lib/                    # 搜索、短剧、豆瓣、画质、HLS 过滤、方向与记录逻辑
├── composables/            # Vue 播放器全屏/方向编排
├── components/             # 播放器选集、卡片、筛选与列表等组件
└── views/                  # 首页、搜索、豆瓣、播放与免责声明页面
```

## 部署

- 项目可部署为静态站点，并按需配套 EdgeOne Pages 边缘函数。
- 开发环境的资源站 JSON 请求走本地 `/proxy/`，由 `vite.config.js` 中间件转发。
- 生产环境的资源站 JSON 请求走云函数 `/e/`；`buildProxyUrl()` 根据环境与 `VITE_PROXY_MODE` 选择路径。
- 资源站列表直接读取 `https://cnb.cool/opend4/tv-and-iptv/-/git/raw/main/tvbox.json`（cnb.cool 禁止浏览器跨域，经上述代理转发），应用不内置站点列表。
- `/e/` 必须使用协议占位符：先将 `https://` 转为 `ht-tps://`、`http://` 转为 `ht-tp://`，再 `encodeURIComponent` 拼接到路径后，以规避平台对明文协议头的拦截；边缘函数负责还原。
- 当前边缘函数为 `edge-functions/e/[[default]].js`，对应 `/e/*` 路由，部署时需一并发布。
- m3u8 播放列表经代理获取并改写，嵌套列表与 `#EXT-X-KEY` 继续走代理；ts 等分片使用原始绝对地址由浏览器直连，避免视频流量经过云函数。

## 限制与联系

本项目仅供个人学习、研究与技术交流，不存储或提供视频内容，不得用于商业用途、流量变现或面向不特定公众的公开服务。
第三方接口可能随时失效，内容权利归原权利人所有。完整声明见站内 `/disclaimer`。

侵权处理与技术交流：**wanwanhuigui@gmail.com**
