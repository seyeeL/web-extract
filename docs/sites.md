# 站点兼容清单

web-extract 走默认规则提取正文，大部分文章页不用配置就能抓。这里记的是**实测过**
的站点：哪些验证通过、哪些写了专用规则、哪些还有已知缺口。

## 兼容域名

写了专用规则、并且实测通过的站点。这份编号清单只放站点，加一个站点就加一条。

1. **[微信公众号](#微信公众号)** `mp.weixin.qq.com`：普通图文、纯文字分享、贴图型（图片消息）三种版式，
   正文、配图、作者、时间全部通过。
2. **[微博](#微博)** `weibo.com`、`weibo.cn`：正文、作者、时间、九宫格配图全部通过。
3. **[小红书](#小红书)** `xiaohongshu.com`：正文、作者、时间、九宫格配图全部通过；**要登录态**。
4. **[X（推特）](#x推特)** `x.com`、`twitter.com`：推文正文、配图、视频封面、引用推文、作者、时间
   全部通过；取的是你点开的那一条，互动数字不进正文，回复按需收（`--no-replies` 关掉）。
5. **[知识星球](#知识星球)** `wx.zsxq.com`：主题正文、配图、作者、时间全部通过，独立详情页和星球主页上的
   详情浮层两种入口都行；**要登录态**。
6. **[GitHub Gist](#github-gist)** `gist.github.com`：正文（多文件都收）、作者、创建时间全部通过，静态抓取就行。
7. **[豆瓣广播](#豆瓣广播)** `www.douban.com/people/…/status/…`：正文、配图、作者、时间、转发的原广播全部通过，
   静态抓取就行；回应要 `--browser`。
8. **[豆瓣话题](#豆瓣话题)** `www.douban.com/topic/…`：正文（分段、段内换行）、标题、作者、时间、回应全部通过。

> 不在这张清单上的站点走[默认规则](#验证过但不需要专用规则的站点)，不用配置也能抓。
> 想加新站点看[加一个新站点](#加一个新站点)。

## 写了专用规则的站点

### 微信公众号

`mp.weixin.qq.com`

| 项 | 取法 |
|----|------|
| 正文 | 普通图文和纯文字分享 `#js_content`；贴图型 `#js_image_desc` |
| 配图 | 贴图型 `#page_top_area .swiper_item_img`，排在文字后面 |
| 作者 | `#js_name`，分享型页面退到 `#js_wx_follow_nickname` |
| 时间 | `#publish_time` |

实测三种版式各一条：

| 版式 | 样例 | 结果 |
|------|------|------|
| 普通图文 | [视频译介：简化生活](https://mp.weixin.qq.com/s?__biz=MzUyMjk0NDU4NA==&mid=2247498584&idx=2&sn=8c4884aefbc0c1216e3bba34f9feb53f&scene=142) | 147 字符正文 |
| 纯文字分享 | [一个人状态变差…](https://mp.weixin.qq.com/s/QpoEDH56bWI_7P6WjJu7KQ) | 791 字符正文 |
| 贴图型 | [“1:7:2”法则](https://mp.weixin.qq.com/s/7f0LRUthj0_h_20aaoe_OA) | 文案 + 1 张图 |

前两条实测 2026-08-20，贴图型 2026-08-25。作者和时间三条都对。

踩过的坑：这个站点会把整篇正文放在 `<p class="share_notice_inner">` 里。噪声过滤规则里
有 `share` 这个词，早期版本按类名一刀切，正文从 847 字符掉到 44。现在噪声词分强弱两档，
弱证据的词只在文字量小或链接密度高时才删。

另一个坑：公众号排版大量用 `<div>` / `<section>`，一个 `<p>` 都没有。按段落打分选容器
会得 0 分，转 Markdown 时也会把全文拼成一整行。两处都单独处理过了。

第三个坑：有些文章整篇正文塞在一个 `<h1>` 里（编辑器里选了个「标题样式」的模板就会这样，
实测 [自由职业成功的星盘是什么样的？](https://mp.weixin.qq.com/s/HWErVfc6E3PzopX5jJYDQw)，
2026-08-27）。标题必须压成一行（`#` 后面换行就断了），于是 3000 字挤成一坨。这不是站点
规则能救的 —— 同一个域名下大部分文章的 `<h1>` 就是正常标题，不能按站点一刀切。用
`--plain`（库里是 `htmlToMarkdown(root, { plain: true })`）：标题按普通块渲染，段落分行就回来了。

#### 贴图型（图片消息）

`page_type: 2` / `item_show_type: 8` 那种版式：几张大图配一段文案，正文里一个段落标签都
没有。DOM 和普通图文完全是两套，一条一条对应：

| 坑 | 表现 | 规则 |
|----|------|------|
| 文案和图片分家 | 文案只有 `#js_image_desc` 一段，图片在页面顶部的 swiper 里，两块没有共同的正文容器 | `root` 里分别点名，文字在前 |
| `#js_content` 变了内容 | 这种页面上 `#js_content` 装的是赞赏面板，整块收进来正文会变成「微信扫一扫赞赏作者」 | `#js_content:not(:has(#js_image_content))` |
| 占位 swiper | 顶上还有个 `aria-hidden` 的占位 swiper，装着同一张首图 | 图片选择器限定在 `#page_top_area` 下 |
| 短文案与轮播容器被当噪声 | 文案挂在 `p.share_notice`、轮播挂在 `.share_media`，都命中弱证据词 `share`，字数不够 200 字会被整块删掉 | `keep: ['#js_image_desc', '.share_media']` |
| 远处的图隐藏或未渲染 | 图多时（如 8 张）只给当前前后几张显示 `<img>`，稍远的挂 `display:none`（存 HTML 时会被当不可见删掉），更远的干脆没渲染 `<img>` | `prepare` 从 `.swiper_item[data-src]` 补齐 `<img>` 并去掉 `display:none` |
| 没有 `#js_name` | 分享型页面的号名只在关注条上，`meta author` 还经常是空串 | `author` 补上 `#js_wx_follow_nickname` |

**两条路必须互斥。** `#js_image_desc` 套在 `#js_content` 里，两个选择器都命中的话，`root`
的嵌套去重只会留下最外层的 `#js_content`，文案反而丢了。`:not(:has(#js_image_content))`
就是让普通图文那条路在贴图页上不命中。

**`--html` 纯 CSS 轮播**（2026-12-18）：公众号贴图页用的是自定义 Vue 轮播（`.share_media` 下
一层 flex 轨道加 `.swiper_item`），不是标准 Swiper.js。`snapCarousels` 会把它换成纯 CSS 切换
（当前页序号从原站指示器读出）：整页 PC 版式下左右箭头放在外框 `.share_media_swiper` 两侧留白里不压图，
底部缩略图栏（`.swiper_indicator_wrp_pc`）改成可点切换并保留绿框高亮；`styledDrop` 只删掉原站依赖 JS
的箭头、缩略图滚动按钮和移动端圆点（`.swiper_switch_pc`、`.swiper_indicator_switch_wrp_pc`、`.swiper_indicator_wrp` 等）。

**不用换原图地址。** 页面上的 `src` 带 `tp=webp`，和数据里的 `cdn_url` 是同一张图的两种
编码：实测 1242×1660 完全一致，webp 88 KB、jpeg 145 KB。可见的几张直接用页面上的 webp，
未渲染的几张从 `.swiper_item[data-src]` 补齐。

### 微博

`weibo.com`、`weibo.cn`（子域自动继承）

| 项 | 取法 |
|----|------|
| 正文 + 配图 | `.wbpro-feed-content`，兜底 `[class*="wbtext"]` |
| 作者 | `a[class*="_name_"][href*="/u/"]` |
| 时间 | `a[class*="_time_"]`，两位年份补成四位、月日补零 |
| 标题 | 微博没有标题：`@作者的微博：正文开头 30 字…`（2026-10-11）；取不到作者只留正文开头 |
| 图片 | 缩略图尺寸段换成 `large`（原图） |

实测 2026-08-20 两条：[纯文字](https://weibo.com/1088413295/5113631702256640)483 字符正文；
[带两张配图](https://weibo.com/2954851423/5331427143191023)正文 + 2 张图，作者和时间都对。
两条都不需要登录，headless 直接能渲染。

微博的类名带构建 hash（`_wbtext_1h76l_19`），只匹配稳定的那一段，否则一发版就失效。
时间显示成 `26-8-13 12:19` 这种两位年、月日不补零的格式，规则里补成 `2026-08-13`。
表情是 `<img>`，混进正文会被当成配图，下游转存图片时还会一张张传上去，所以按 `src` 过滤掉。

**配图靠外层容器一起带出来。** 正文块 `[class*="wbtext"]` 和九宫格 `div.picture` 是兄弟节点，
共同的父节点 `.wbpro-feed-content` 不带构建 hash，直接拿它当 `root`，文字和图按页面顺序
一起进正文。`wbtext` 留在 `root` 数组里兜底：外层哪天改名了，至少正文还在——两个选择器
在正常页面上是嵌套关系，只会保留最外层那个，正文不会重复。

**图片要 Referer 才给。** sinaimg 认「浏览器 UA + 没有 Referer」这个组合就 403，跟图片
尺寸无关（`orj360` 一样被拒）。提取本身不下载图片，但下游要转存的话得带 Referer。规则里配了
`imageReferer: 'https://weibo.com/'` 和 `imageHosts: ['sinaimg.cn']` 给下游用（simplenote-clipper
抓图期间临时装一条 declarativeNetRequest 会话规则补上 Referer）。

**九宫格给的是缩略图。** 页面上的 `src` 是 `orj360`（本文那两张各 14 KB），截图缩到 360 宽
根本看不清字。规则里把地址的尺寸段换成 `large` 拿原图（同一张 477 KB）。只认
`orj360` / `mw690` / `bmiddle` 这类已知尺寸段，头像的 `crop.0.0.1080.1080.180` 不在其中，
不会被误改。

### 小红书

`xiaohongshu.com`

| 项 | 取法 |
|----|------|
| 正文 + 配图 | `#detail-desc` + `.media-container`，文字在前图片在后 |
| 标题 | `#detail-title`，没有就取正文开头 40 字 |
| 作者 | `#noteContainer .author-wrapper .name` |
| 时间 | `__INITIAL_STATE__` 里的时间戳，兜底才用 `.bottom-container .date` |

正文排在图片前面：一条笔记最多九张图，图放前面要翻很久才看得到文案。

实测 2026-08-20 五条笔记（图文 / 视频 / 有标题 / 无标题 / 带表情各一条），正文、作者、
时间、九宫格配图都对。

**`--html` 整页存**（2026-10-27）：笔记页是盖在发现页推荐流上的一个浮层，整页存就是这个样子，
和 SingleFile 一样。在这之上多做了三件事：

- 图片轮播换成纯 CSS 的，存下来能左右翻（见 [styled-html.md](styled-html.md#图片轮播)）；小红书自己的
  页码、箭头、圆点（`.fraction`、`.arrow-controller`、`.slider-pagination-container`）在 `styledDrop` 里删掉
- 没登录时盖在页面上的登录框（`.login-modal`）、被风控时的扫码验证框（`.fe-captcha-app`）也删
- `--load-comments` 先把评论往下翻、楼中楼点开（`expand: xhsExpandComments`）。**小红书有风控**，
  翻太快账号会被要求扫码验证，所以默认不开、每步 3–5 秒、弹验证就停，见
  [styled-html.md](styled-html.md#评论区)

图片地址带签名，几天后失效，存 HTML 时配 `--embed-images` 或 `--upload-images`。

#### 把一条笔记存成 HTML

1. 用带调试端口的 Chrome 打开小红书并登录（干净 profile 会被风控挡掉，见上面）：
   `chrome --remote-debugging-port=9222 --user-data-dir=<一个专门的目录>`
2. 在这个浏览器里打开笔记。想多存评论，就**自己**在右边那栏往下滚、点「展开 N 条回复」，滚出来的都会存下
3. 存：

   ```bash
   web-extract parse "<笔记链接>" --attach --html --upload-images -o note.html   # 图片转存图床（先配好，见 image-host.md）
   web-extract parse "<笔记链接>" --attach --html --embed-images -o note.html    # 图片塞进文件，不用图床，文件大
   ```

注意：

- **别指望留远程地址**：不加这两个参数，图片几天后就 403
- **`--load-comments` 慎用**：它替你滚评论、点展开，已经放慢到每步 3–5 秒、弹验证就停，但仍是脚本在点。
  同一个账号别短时间反复跑；被要求扫码验证就停手，用小红书 APP 扫码恢复
- **存下来的是整页**：笔记浮层连同背后的推荐流一起（和 SingleFile 一样）。`--embed-images` 时推荐流的封面、
  几百个评论头像都会塞进去，一条热门笔记 7–8 MB；嫌大用 `--upload-images`
- **视频笔记**只存封面，视频本身不存

**必须在登录态下用。** 干净 profile 打开笔记页会被风控挡掉，跳转到
`website-login/error?error_code=300012`（「IP存在风险，请切换可靠网络环境后重试」）。
`--browser` 起的是一次性的干净 profile，抓小红书只会拿到那张拦截页，得在自己已登录的
浏览器里打开笔记页再 `--attach`（见 [README](../README.md#抓取方式)）。

这个站点一次踩了五个坑，规则里每一条都对应一个：

| 坑 | 表现 | 规则 |
|----|------|------|
| swiper 循环滚动 | 九张图的 DOM 里有 11 个 `<img>`，首尾两张各复制一份 | `drop: .swiper-slide-duplicate` |
| 图区的 UI 文字 | 「1/9」页码、翻页箭头、长按保存提示混进正文 | `drop: .fraction / .arrow-controller / #copy-img-guide` |
| 视频笔记 | 西瓜播放器把「00:00 倍速 2x 1.5x 请刷新试试」写进正文 | `drop: .player-container` |
| 正文表情 | 表情是 `<img>`，混进正文当成配图 | `drop: img.note-content-emoji` |
| 话题标签 | `<a href="/search_result?...">#刘亦菲</a>`，转成 markdown 是一串点不开的相对链接 | `unwrap: a.tag` |

还有两处不是靠删能解决的：

**正文分段靠文本里的换行。** 小红书正文的段落是 `\n` 加 CSS `white-space`，HTML 里既没有
`<p>` 也没有 `<br>`。按通用规则换行只是排版空白，会被压成空格，整篇文案挤成一行。
`keepLineBreaks: ['#detail-desc']` 让这个容器里的换行转成 `<br>`，收口时再变回段落。
别的站点不要开这个：普通 HTML 里的换行确实只是排版。

**话题标签里夹着 `[eoi]`。** 页面上渲染成一个小图标，取 `textContent` 就露出来了，
`#披荆斩棘的哥哥[eoi]#`。它和正文 `<span>` 长得一模一样，选择器区分不了，只能按文本抹掉
（`stripText: [/\[eoi\]/g]`）。

**页面上只有相对时间。** `.date` 显示的是「6天前」「7小时前」，存下来一年后再看毫无意义。
两条弯路都走不通：`.date` 元素没有带绝对时间的 `title` 属性；页面里的 JSON-LD 虽然有标准的
`datePublished` 字段，但那个值是**页面渲染时间**（实测就是当下这一秒），拿来当发布时间是错的。

真正的时间戳在 SSR 塞进 `<script>` 的 `window.__INITIAL_STATE__` 里（`"time":1786632183000`，
毫秒）。规则的 `publishedFrom` 从 script 的 textContent 里正则取，锚到 `"noteDetailMap"` 那段
再往后找第一个 `"time"`，取不到就退一步按 URL 里的笔记 id 定位。不从整段头上找：state 里
还带着推荐流，第一个 `"time"` 未必是这条笔记的。

实测四条对照页面显示：「6天前」→ 2026-08-13、「5天前」→ 2026-08-15、「07-28」→ 2026-07-28、
「7小时前」→ 当天 13:12，全部吻合。

**图片地址不要改。** URL 长这样：

```
https://sns-webpic-qc.xhscdn.com/<时间戳>/<hash>/notes_pre_post/<id>!nd_dft_wlteh_webp_3
```

结尾那段是图片处理参数，横图是 `wgth` 竖图是 `wlteh`。实测换成别的参数、或者去掉整段，
一律 403，签名是绑参数的，只有页面上给的那一个能用。

路径里那段 `202608201652` 是签发时间：**每次重新打开笔记页，同一张图拿到的 URL 都不一样**
（隔 18 分钟再开就变成了 `202608201710`）。旧那条 18 分钟后仍然能取，更长的时效没验证。
这种地址不适合长期保存，要留着得由下游转存。

不需要 Referer（和微博相反），完整 URL 裸请求就是 200。

### X（推特）

`x.com`、`twitter.com`（子域自动继承）

| 项 | 取法 |
|----|------|
| 主推 | 按 URL 里的推文 id 框出那一个 `<article>`（`scope`），后面所有选择器都只在这块里找 |
| 正文 | 普通推文：新版 `div[dir="auto"]`，老版 `[data-testid="tweetText"]`，两条互斥；长文章另取：未登录是 `.x-article-body`，登录后是阅读视图里的 `[data-testid="twitterArticleRichTextView"]`（前面先收正文外的封面图） |
| 配图 | `img[src*="twimg.com/media/"]`，尺寸档换成 `large` |
| 视频 | 存不进 Markdown，留 `<video>` 的封面图（`videoPoster`） |
| 引用推文 | 嵌在主推里的另一个 `<article>`，重排成「抬头 + 正文 + 配图」再套成引用段（`blockquote` + `formatQuote`） |
| 作者 | 主推里指向个人页、有文字、不以 @ 开头的那个链接（`authorFrom`）；框不出主推时退到选择器，老版是 `[data-testid="User-Name"]` |
| 时间 | 主推优先从当前 URL 的 status id（snowflake）换算本地日期 `YYYY-MM-DD`；取不到时退到 `<time datetime>` 等页面绝对时间，不读普通 status 链接上的 Reply / Views 数字 |
| 标题 | 普通推文：`作者 on X: 正文开头 40 字`；长文章优先取主推内的 `h1`（登录后是阅读视图里的 `[data-testid="twitter-article-title"]`），同样经 `titleFormat` 包装为 `作者 on X: 文章标题`，无 `h1` 时退回正文开头 |
| 回复 | 主推底下的串和评论，一条一段引用（`**昵称 @handle** · [日期](链接)` + 正文），CLI 默认收，`--no-replies` 关掉（`replies`） |
| 来源链接 | `/status/…` 自动去掉 query 参数，保留路径和锚点；回复、引用推文的日期链接同样清理 |

实测 2026-08-25，未登录状态（下面「两代前端」那一节说为什么要强调这个）：

| 版式 | 样例 | 结果 |
|------|------|------|
| 视频推 | [发现一个很酷的动效库](https://x.com/yyyole/status/2091554005772321204) | 文案 + 视频封面，205 字符 |
| 图文推 | [DGX Spark 的最大对手](https://x.com/yyyole/status/2092082347391033806) | 文案 + 1 张图 |
| 引用推 | [很多朋友在问如何搞定电商图](https://x.com/yyyole/status/2002724036355240392) | 文案 + 2 张图 + 引用段（引用里还带 4 张图） |
| 串里的一条 | [地址在这里](https://x.com/yyyole/status/2091554008418939048) | 只有这一条，上文那条不进来 |
| 带链接卡片 | [OpenAI 那条](https://x.com/OpenAI/status/2089777845187031262) | 文案 + 外链，卡片不收 |

作者和时间五条都对。`https://twitter.com/...` 和配图页那种 `/status/<id>/photo/1` 的 URL 一起验过，
走的是同一条路。

2026-09-16 补验长文章：[做自媒体怎么用好 Grok bot](https://x.com/kingao476942/status/2099736121781764594)。
未登录 DOM 的普通正文块为空，正文在 `.x-article-body`；旧规则只剪到封面。
补上规则后 111 个正文段落全部保留，独立标题正确；开启、关闭评论均通过，来源链接不带分享参数。
主推发布时间也已补验：文章顶部的 Reply 链接文字是 `17`，排在真正的日期链接前面，旧选择器会误取。
现在从 status id 换算，输出 `2026-09-15`；与回复共用 snowflake 换算和本地时区。

2026-10-29 补验登录后的长文章（扩展里剪的，老版 React 页面）：标题、封面、正文都在主推里嵌着的
`article[data-testid="twitterArticleReadView"]` 里。修之前三处出错：这个 article 被当成引用推文重排，
只剩日期、标题和几张图，正文一段没有；主推没有 `tweetText`，新版那条 `div[dir="auto"]` 生效，
关注悬浮卡片上的「点击 关注 @某人」进了正文和标题；正文的小标题是 `<h2 class="longform-header-two">`，
类名里的 header 让它被当成页头删掉。现在阅读视图从 `article article` 里摘出来、`MODERN_ONLY` 也认它，
正文容器挂在 `keep` 上。验的那篇 130 多段、7 个小标题、6 段引用、3 张图全部保留。

**昵称链接改成了相对地址（2026-10-09）。** 新版页面的昵称、@handle、头像三个链接原来是
`https://x.com/yyyole`，改版后都是 `/yyyole`。旧选择器只认绝对地址，一个都命中不了，于是作者
回退到 `<meta name="author">` 里的个人页地址，标题变成「https://x.com/yyyole on X: …」；回复的
抬头没了昵称，「是不是作者自己的串」也因为 handle 全是空串而一律判成是。CSS 写不出「只有一级
路径的相对链接」，头像链接又和昵称链接 href 一样、只是没有文字，所以改成在 `nameLinks` 里按 href
筛，主推作者走 `authorFrom`。实测 [DGX Spark 那条](https://x.com/yyyole/status/2092082347391033806)
作者、标题、回复抬头都恢复。

**先框出「哪一条是主推」，再谈选择器。** 推文详情页上，上文、主推、回复是一排长得一模一样的
`<article>`，引用推文还会在主推里再嵌一层。光靠选择器分不出哪个是用户点开的那条 —— 早期版本
不框范围，剪出来是整页：登录/注册按钮、三条推、每条的头像和「转推 收藏 Views」全在里面
（1355 字符，其中主推正文只占 100 出头）。

规则里的 `scope` 按 URL 里的推文 id 找那条**时间戳链接指向自己**的 article。两个坑：

- 点开的是串里的第二条时，上文排在它前面，不能按「第一个 article」取。
- 有人引用了主推时，那条回复的引用块里也有一个指向主推的链接。所以只认最外层 article 里
  「自己的」链接（`link.closest('article') === article`），按 `closest` 一路往上找会框到回复上去。

框不出来（改版了、或者剪的是主页/时间线这种没有推文 id 的页面）就退回整页按规则收：剪出来是
当前可见的一串推文，不算对，但比整页走默认规则强。

**两代前端。** 2026 年 8 月的 x.com 是一套服务端渲染的 Tailwind 页面，整页一个 `data-testid`
都没有，正文是 `div[dir="auto"]`；老版 React 页面（`#react-root` + `data-testid="tweetText"`）
的选择器也一并写着兜底。两条路必须互斥：老版页面上 `dir="auto"` 满天飞（昵称、卡片标题都是），
一起收会带进一堆噪声，所以新版那条挂了 `:not(article:has([data-testid="tweetText"]) *)` ——
页面上有 `tweetText` 就说明是老版，这条不生效。

上面那五条都是在未登录的新版页面上验的。**登录态下如果 X 给的还是老版页面，兜底选择器只保正文、
配图、作者、时间，引用推文不会划成引用段**（老版的引用块是 `div[role="link"]` 不是嵌套 article，
会跟主推正文接在一起）。真遇到了照[加一个新站点](#加一个新站点)的步骤把老版的选择器补上。

其余几个坑，规则里每条对应一个：

| 坑 | 表现 | 规则 |
|----|------|------|
| 配图外面套着相对链接 | 图外面是 `<a href="/u/status/123/photo/1">`，`unwrap` 按 textContent 脱会把 `<img>` 一起脱没 | `unwrap` 改成保留子节点，不是保留文字 |
| @某人 / #话题 | 指向站内相对地址，转成 markdown 是一串点不开的链接 | `unwrap: a[href^="/"]` |
| 视频 | `src` 是 `blob:`，html2md 整棵丢掉，正文只剩一段文字 | `videoPoster: true`，换成封面图 |
| 引用推文 | 它的正文接在主推后面，读起来像同一个人说的 | `blockquote: ['article']` |
| 引用推文整块收是碎行 | 昵称、`@handle`、时间各占一行，和评论那边两种版式 | `formatQuote`，拼成和评论一样的抬头 |
| 头像 | 引用推文头上那张 `profile_images` 会当配图存下来 | `drop: img[src*="profile_images"]` |
| 缩略图 | 页面上给的是 `name=small` / `name=medium` | 尺寸档换成 `large` |
| 视频封面进两次 | 底下垫着的占位 `<img>` 和 hydrate 之后 `<video>` 的 poster 是同一张，两个选择器都得留 | `dedupeImages: true` |

**换图只动 `name`，不动 `format`。** 实测同一张图：`format=webp&name=small` 19 KB、`medium`
40 KB、`large` 95 KB，`format=jpg&name=orig` 360 KB —— 但 **`format=webp&name=orig` 直接 404**，
orig 只有 jpg 给。所以只把尺寸档换成 `large`，格式保持页面上那个。不需要 Referer，裸请求就是 200。

**回复默认剪，可以取消。** 推特很多内容是一串（作者接着自己发几条），只剪第一条等于剪了半句话，
所以 CLI 默认收（`--no-replies` 关掉；库里是 `extractArticle` 的 `withReplies`，默认不收）。
回复接在正文后面，中间用 `---` 隔开，抬头一句
`## Comments` 说明底下这串是什么：

```
---

## Comments

> **撸毛吃猪脚饭| 美股合约首选Gate @mnmn94253156337** · [2026-08-07](https://x.com/mnmn94253156337/status/2085627066423406716)  
> 不错 办u卡必备

> **CatNarratives老三 @laosanhemao** · [2026-08-07](https://x.com/laosanhemao/status/2085628970486083659)  
> 老师这个整理真的用心了
> > **蜘蛛侠 | 1000X GEM @zhizhuxia22** · [2026-08-07](https://x.com/zhizhuxia22/status/2085629389279256719)  
> > 谢谢老师
```

一条回复都没有时抬头也不出现，正文末尾不会挂一个空的 `## Comments`。

**版式对齐 Obsidian 官方剪藏器。** 抬头行、日期、嵌套引用这几样跟
[defuddle](https://github.com/kepano/defuddle)（obsidian-clipper 用的提取库）的
`src/extractors/twitter.ts` + `src/utils/comments.ts` 一致：一条评论一段引用，
`**昵称 @handle** · [日期](原推链接)` 一行抬头，正文和配图跟在下面，回复某条评论的那条
套进它的引用段里。同一条推两边剪出来长得一样，换工具不用重排。

抬头和正文之间只换一行（markdown 的硬换行，抬头行尾留两个空格），不另起一段；楼中楼那层
引用段前面也不留空行（`html2md` 里做的）。都是同一个理由：另起一段会在引用段里攒出孤零零
一行 `>`，一条带回复的评论要占五行。引用段本来就能打断段落，不留空行照样是嵌套。

**引用推文用同一套抬头**（`formatQuote`）。整块收进来的话昵称、`@handle`、时间各占一行，
和评论那边是两种版式；现在两处都是「抬头 + 正文 + 配图」。

有一处故意和 defuddle 不一样：**日期挂链接**。defuddle 的引用块日期是纯文字，那条推的
地址就此丢了；这边评论和引用推文的日期都链回原推，点得开。

**一条回复只挑五样东西，不整块收 `<article>`。** 整块收的第一版实测下来不能看：昵称、`@handle`、
时间、正文、阅读数各占一行，一条回复七八行，十几条读下来全是碎片，阅读数（`11K`、`7.2K`）
还混在里面像是正文的一部分。现在只挑昵称、`@handle`、时间、正文、配图五样，规则自己拼出那段引用，
其余（头像、阅读数、转推收藏那排按钮）一概不要。配图各自成段跟在正文后面，多行的回复保留它自己的换行。

拼块的代码在 `src/site-rules.js` 的 `commentBlock`：`replies` 返回的不一定是页面上的现成元素，
自己 `createElement` 拼一个出来也行，引擎照样把它接进正文。正文搬的是子节点不是整块 —— 正文在
页面上是个 `div`，整块塞进来会多套一层。

**日期从推文 id 里算。** 页面上那句时间不能直接存：新版只有「8月7日」这种没有年份的写法，
一年后再看不知道是哪年的，更早的还会显示成「8h」。推文 id 是 snowflake，高位就是发布毫秒数
（`(id >> 22n) + 1288834974657`），算出来的日期和页面显示的对得上（实测
`2085627066423406716` → 2026-08-07，页面上就是「8月7日」；主推那条时间戳写着「15:19 · 2026年8月7日」，
UTC 07:19 加八小时正好）。老版页面有 `<time datetime>` 就直接用它。两条路都算不出来才退回页面上那句原文。

日期按**本机时区**换算 —— 登录态下页面显示的也是本机时区，两边对得上。未登录的 SSR 页面是
服务端渲染的，那上面的日期是 UTC：跨零点的推会比页面上的标签晚一天（实测
`2089777845187031262` 页面写「8月18日」= UTC 18:13，本机 UTC+8 算出来是 2026-08-19）。
主推自己的日期取的是页面上那句文字，所以这种页面上主推和评论的日期可能差一天。

日期后面链回那条回复自己：时间戳链接的 `href` 是站内相对地址（`/handle/status/123`），
补成绝对地址才点得开 —— 顺带躲开 `unwrap: a[href^="/"]`（相对链接一律脱成文字，绝对的
`/status/` 链接留着）。

**作者自己那串按平级排。** 主推底下先是作者接着自己发的几条（串），再是别人的评论。串在
页面结构上是一条条首尾相接的回复，照下面的分组算会一条比一条深一层 —— 实测[沐阳那条电商图的推](https://x.com/yyyole/status/2002724036355240392)
有五条串，套到第五层没法读。串本来就是正文的续集，一律平级。串到第一条别人的评论为止
（和 defuddle 的判法一致）：作者后面回自己评论区的那条算普通回复，该嵌还是嵌。

**嵌套靠页面自己的分组，两代前端各一套。** 老版（React，**登录态下就是这套**）每条推各占一个
`[data-testid="cellInnerDiv"]`：同一串的几条挨着排，串与串之间夹一个不含推文的 cell，
所以连着的 cell 逐级加深、遇到空 cell 归零（判法照搬 defuddle）。新版（SSR，未登录看到的那套）
没有 cell，一串对话包在同一个 `<li>` 里，li 里第一条是顶层评论，后面几条接着它。

两边都在真页面上验过 cell / li 的排法：

| 页面 | 前端 | 实测 |
|------|------|------|
| [蜘蛛侠那条](https://x.com/zhizhuxia22/status/2085626801058127899)（登录态） | React | 45 个 cell 23 条推；「评论 + 楼主回复」是**连着的两个 cell**（2/3、5/6、8/9），彼此之间夹空 cell |
| 同一条（未登录） | SSR | 三条评论各自一个 `li`，一条子回复都不给，出来是平铺的引用段 |
| [songkeys 那条](https://x.com/songkeys/status/2090416137720999992)（登录态） | React | cell 编号 0、2、4…… 全是隔一个，23 条评论没有一条是楼主的回复 —— 这页平铺是对的，不是漏了嵌套 |

层级跳级时按能挂上的最深一层挂，不凭空造中间层。

**只收页面上已经加载出来的回复。** X 的回复列表是滚动加载的，没往下翻就只有头几条；翻得太远的
反过来会被回收出 DOM。想多收几条就先在页面上翻到，再 `--attach` 提取。

**回复只算主推底下的。** 主推之前的是上文（点开串里的第二条时会看到），不收；回复列表底下
接着的「更多推荐」也不进。

「更多推荐」怎么切掉，两代前端不一样：新版（SSR）它在对话容器 `[id^="urt:conversation"]` 外面，
按容器过滤就行；**老版（React）没有这个容器**，推荐推和评论一样是一排 cell，早期版本那句
「不在对话容器里」在登录态下等于没设防。现在照 defuddle 的判法按边界切：cell 按文档顺序收，
收到第一个出现在 cell 之后、又不属于任何推文的 `section` / `h2` 为止。第一个 cell 之前的
不算边界 —— 页面顶上的「Post」标题和包着整个对话的 `section` 排在前面，拿它当边界会一条都收不到。

**链接卡片不收。** 卡片图在 `pbs.twimg.com/card_img/` 下，`root` 里只点名了 `/media/` 和视频封面。
卡片本来就是正文里那条链接的预览，链接还在正文里。

### 知识星球

`wx.zsxq.com`（长文章 `articles.zsxq.com` 是另一套页面，不归这条规则）

| 项 | 取法 |
|----|------|
| 正文 | `app-topic-detail` 下的 `app-talk-content .content`（普通短帖）、`app-answer-content`（问答：`.question` 转引用 + `.answer`）、`app-question-content`（未答提问）、`app-task-content`（作业）、`app-solution-content`（作业提交），分段靠 `\n`（`keepLineBreaks`） |
| 配图 | 上述内容组件内的 `app-image-gallery`，排在对应文字后面 |
| 作者 | `app-topic-header .role`（星主是 `.role.owner`，成员是 `.role.member`） |
| 时间 | `app-topic-header .date`，只留 `YYYY-MM-DD HH:mm`，后面的「阅读人数 32」切掉 |
| 标题 | 主题没有标题，取正文开头（页面标题是正文前二十来个字加「...-知识星球」） |

实测 2026-10-09，登录态（未登录只给前几行预览和「微信扫码加入」）：

| 版式 | 样例 | 结果 |
|------|------|------|
| 纯文字，独立详情页 | [给大家分享一个最快的，最低成本项目出海…](https://wx.zsxq.com/group/28882124248121/topic/45544882888221858) | 7 段正文，作者、时间对 |
| 文字 + 6 张图，主页详情浮层 | Peter的AI秘密基地 2026-09-24 11:09 那条 | 文案 + 6 张图，信息流里别的主题不进来 |
| 带 #话题 和表情，主页详情浮层 | Obsidian星球 2023-06-06 08:40 那条 | 话题脱成文字，表情图片去掉 |

几个坑：

| 坑 | 表现 | 规则 |
|----|------|------|
| 详情有两种入口 | 星球主页上点「查看详情」是浮层，地址栏还是 `/group/<id>`；信息流里每条主题也是 `app-talk-content` | 选择器都挂在 `app-topic-detail` 下，两种入口一套规则；浮层时结果的 `url` 是星球主页地址 |
| 展开按钮 | 「...」「展开全部」是 `.content` 的兄弟节点，走默认规则会进正文 | 只收 `.content` 本身 |
| 点赞头像和评论 | 默认规则会把「觉得很赞」那排头像当配图收进来 | 配图只认 `app-talk-content` 里面的，评论区的图不在里面 |
| #话题 / @某人 | 指向站内标签页、足迹页，笔记里点不开 | `unwrap: a.hashtag, a.noLinkIcon`，正文外链（`a.link-of-topic`）留着 |
| 表情 | `img.emoji_local`，相对地址 `assets_dweb/images/emoji/得意.png` | `drop` |
| `<base href="/">` | 样式表写成 `styles-xxx.css`、表情写成 `assets_dweb/…`，按页面地址补成 `/group/<id>/topic/styles-xxx.css` 就抓不到，`--html` 存出来没样式 | 相对地址按 `<base href>` 补（所有站点通用，不在规则里） |

**配图地址带签名。** `images.zsxq.com/<key>?imageMogr2/.../thumbnail/380x/...&e=<过期时间戳>&token=…`，
页面上给的是 380 宽缩略图，`e` 是过期时间。尺寸参数在签名范围里，改了会失效，所以不像微博那样换原图；
要长期保存的话下游得在过期前把图转存走。

**别直接调它的接口。** `api.zsxq.com` 对页面外的请求返回 `1059 不支持非官方工具访问`，
只在页面里跑 DOM 提取（`--attach`，或者扩展的 content script）。

### GitHub Gist

`gist.github.com`

| 项 | 取法 |
|----|------|
| 正文 | `.js-gist-file-update-container`：所有文件块都在这层里，页头（头像、Download ZIP、Star）和评论区不在 |
| 作者 | 页头 `.gisthead .author a` |
| 时间 | **创建时间**，`YYYY-MM-DD HH:mm`，从文件块的 aria-label 里取（`gistCreatedAt`） |
| 标题 | 默认规则（`og:title`，就是 gist 的描述） |

实测 2026-10-14，静态和 `--browser` 结果一样：

| 版式 | 样例 | 结果 |
|------|------|------|
| Markdown，今年建的 | [LLM Wiki v2](https://gist.github.com/rohitg00/2067ab416f7bbe447c1977edaaa681e2) | 作者 rohitg00，时间 `2026-04-06 10:39`，和 API 的 `created_at` 对得上；正文和默认规则一字不差 |
| 代码，往年建的 | [min-char-rnn.py](https://gist.github.com/karpathy/d4dee566867f8291f086) | 作者 karpathy，时间 `2015-07-26 21:12` |

几个坑：

| 坑 | 表现 | 规则 |
|----|------|------|
| `article:author` 是一串数字 | GitHub 整站填的是它自己 Facebook 主页的 id（`262588213843476`），默认规则以前当成作者名 | 修在默认规则：`article:author` / JSON-LD 作者是纯数字的跳过，和只有地址的一样往下找。github.com 别的页面也受益 |
| 页头的时间不是发布时间 | 唯一的 `<relative-time>` 是「Last active」，评论、改版都会往后推 | 不用它。创建时间只在文件块的 aria-label 里：`… created by rohitg00 on 10:39AM on April 06.` |
| 今年建的不写年份 | 往年的是 `on July 26, 2015.`，今年的只到 `April 06` | 补当前年份（UTC）；补完比现在还晚就是去年（年底存下的页面过了年才提取） |
| 时区 | 未登录的页面按 UTC 写 | 原样给出，不换算。登录后 `--attach` 抓的会不会按个人时区写没验过 |

**代码文件转出来是一张表**：GitHub 把代码按行渲染成「行号 | 代码」的表格，转成 Markdown 就是一张两列表，
不是代码块。默认规则就是这样，加这条规则前后没变；要改得给规则加个把表格换成 `<pre>` 的钩子，还没做。

### 豆瓣广播

`www.douban.com/people/<用户>/status/<广播 id>/`（规则写了 `paths`，豆瓣别的页面不套）

| 项 | 取法 |
|----|------|
| 范围 | 页面上第一条 `.new-status`（`scope`）：侧栏的「赞 / 转发」名单、头部导航都在它外面 |
| 正文 | 普通广播 `.mod > .bd`；转发型是 `.reshared_hd .text`（转发时写的那句话）+ `.status-real-wrapper`（原广播） |
| 分段 | 正文 `<p>` 里靠 `\n` + CSS（`keepLineBreaks`） |
| 配图 | 静态 HTML 里只有一段 `var photos = [...]`，`prepare` 拿 JSON 造 `<img>`；渲染过的页面直接用 `<img>` |
| 作者 / 时间 | `.lnk-people` / `.pubtime`（`2021-12-06 22:36:04`，原样给出） |
| 标题 | 页面标题只有「某某的广播」：`某某的广播：正文开头 30 字…` |
| 原广播 | 重排成「**作者** · [时间](链接)」+ 正文 + 配图，套成引用段（`blockquote` + `formatQuote`），和推特引用推文一个版式 |
| 回应 | `#comments .comment-item`，脚本加载的，`--browser` / `--attach` 才有，只有第一页 |
| 地址 | 分享链接带 `?_dtcc=1&_i=…`，每次打开还换一串，`normalizeUrl` 去掉 |

实测 2026-10-15，未登录：

| 版式 | 样例 | 结果 |
|------|------|------|
| 普通广播 + 1 张图 | [王逅逅：research skills](https://www.douban.com/people/gogotroy/status/3679192024/) | 正文 12 段、1 张图；`--browser` 多出 5 条回应 |
| 转发 | [Isa🌸 转发](https://www.douban.com/people/190081998/status/3680424413/) | 转发的那句话 + 原广播引用段（带图） |

修之前走默认规则：头像、「说：」、`回应 / 转发 / 赞 / 收藏` 那排链接、侧栏的赞和转发名单（一串头像）全进了正文，
正文十几行挤成一段，配图没有（静态 HTML 里是脚本），标题只有「王逅逅的广播」，作者和时间都是空的。

几个坑：

| 坑 | 表现 | 规则 |
|----|------|------|
| 正文套在 `<blockquote>` 里 | 页面上是左边一道竖线，转成 markdown 整篇变引用段 | `unwrap: ['.status-saying > blockquote', '.text > blockquote']` |
| 配图是脚本画的 | 静态 HTML 里没有 `<img>` | 新增的规则钩子 `prepare`：清洗前先把 JSON 补成 `<img>`（下一步就要删 `<script>`） |
| 转发卡片里是缩略图 | `view/status/small/…` 是 180×240 的裁切图 | `upgradeDoubanImage` 换成 `l` 档（1000 多像素宽）；`raw` 是原图，有的十几 MB，不用 |
| 「...(展开)」 | 转发卡片里原广播被 CSS 截断，DOM 里正文是全的 | `drop: ['.quote-expand']` |
| 图片防盗链 | `img*.doubanio.com` 不带 Referer 回 418，带别的站的 Referer 回 403，浏览器里设成 no-referrer 也打不开 | 提取本身不受影响；`--html` 存图要 `--assets`（带豆瓣的 Referer 去下载，实测 200） |

`--html` 整页存时按页面原样存（头像、侧栏、赞和转发名单、回应都在），只去掉广告：豆瓣的广告位都是
`id="dale_…"`（电影条目页七八个，首页右上角一个），登记在 `SITE_ADS` 里，整个豆瓣都生效，不只是广播页。

页面上没写类型标的广播（书影音推荐卡片、链接卡片）还没遇到样例，`.bd` 整块收，卡片会原样进来，
遇到了再补。

### 豆瓣话题

`www.douban.com/topic/<话题 id>/`（长文型的个人话题；小组帖子在 `/group/topic/` 下，不套）

| 项 | 取法 |
|----|------|
| 正文 | `.topic-content .topic-richtext`：头像、「某某 说：」、话题标签、投诉 / 赞 / 转发那排、侧栏的赞和转发名单都在外面 |
| 分段 | 一个 `<p>` 里装好几段，段间 `\n\n`、段内 `\n`，页面靠 `white-space: pre-wrap` 显示（`keepLineBreaks` 点名 `p`、`li`） |
| 标题 | `h1.topic-title` |
| 作者 / 时间 | `.article-meta .author-name` / `.topic-meta .create-time`（后面跟着「已编辑」和 IP 属地，各是一个 span，不带） |
| 回应 | 和广播同一套评论区（`doubanComments`）。话题页「最赞回复」「全部回复」是两份列表，热门的几条两边都有，按 `data-cid` 去重 |
| 地址 | 同广播，`normalizeUrl` 去掉 `?_spm_id=…&_dtcc=1&_i=…` |

实测 2026-10-29，扩展里剪一篇已渲染的长话题（正文六十多段、夹着原文自己打的 `*` 列表和两条 `<ul>`）：
修之前走默认规则，正文整篇挤成一行，侧栏的赞和转发名单、关注按钮、投诉 / 赞那排、话题标签全进了正文。
命令行静态抓取（不加 `--browser`）回应有没有没验过。

原文里用空格缩进的编号（`    1. …`）转出来只剩一个空格，不再嵌在上面那条 `*` 列表里，读起来不受影响，没管。

## 验证过但不需要专用规则的站点

默认规则直接能用，没写站点规则：

| 站点 | 说明 |
|------|------|
| 普通博客 / 文档站 | `<article>`、`main`、`.post-content` 这类语义容器一抓一个准 |
| VuePress / VitePress 文档站（实测 [flomo 101](https://help.flomoapp.com/thinking/pkm.html)，2026-10-09） | 标题里的 `header-anchor`（`#`）和外链后面读屏器专用的 `.sr-only`「(opens new window)」由默认规则去掉，不需要站点规则 |

（这张表还很空，遇到一个验一个往里加。）

## 不在这里管的

域名转成什么标签（`mp.weixin.qq.com` → `公众号`）是下游的事，不在这个仓库。simplenote-clipper 的
映射表在它自己的 `lib/domains.js`。

## 加一个新站点

1. 先看默认规则够不够：

   ```bash
   node bin/web-extract.mjs parse "<url>" --browser --json
   ```

   静态页面可以不加 `--browser`；要登录的站点用 `--attach`（见 README）。标题、作者、
   时间和 `markdown` 都合理就不用写规则，直接记到「验证过但不需要专用规则」那张表。

2. 抓不对就看正文到底在哪：

   ```bash
   node bin/web-extract.mjs dump "<url>" --browser
   ```

   列出页面里文字量最大的容器。和 `parse` 选中的对不上是选容器的问题，选对了但
   `markdown` 很短是被噪声过滤误删了。

3. 往 `src/site-rules.js` 加一条。字段都是可选的，只写默认规则搞不定的那几项：

   ```js
   {
     name: '站点名',
     hosts: ['example.com'],        // 子域自动继承
     paths: [/^\/p\/\d+/],           // 同一个域名下只管某一种页面时写（按 pathname 匹配）
     normalizeUrl: (url) => url,    // 去掉分享链接上的统计参数
     root: '.article-body',         // 也可以传一组选择器
     author: '.byline',
     published: 'time.published',
     titleFromBody: true,           // 站点没有标题时用
     titleLength: 40,               // titleFromBody 截正文开头多少字，默认 40
     normalizePublished: (t) => t,  // 时间格式怪的时候用
     drop: ['.ad-slot'],            // 规则级的额外删除项
     title: '.post-title',          // 标题不在 og:title 里，或者 og:title 带站点名后缀
     publishedFrom: (doc, url) => '',// 页面上只有相对时间、真实时间藏在别处时用
     authorFrom: (doc, url) => '',  // 作者选择器写不出来时用（推特的昵称链接和头像链接长得一样）
     scope: (doc, url) => null,     // 一页上有一堆同构卡片时，先框出「点开的是哪一个」
     replies: (doc, url) => [],     // 主贴底下的回复，withReplies 时才收
     titleFormat: ({ body, author }) => body,  // 独立标题或正文开头选定后再包一层
     rewriteImageSrc: (src) => src, // 改图片地址（缩略图换原图之类）
     imageReferer: 'https://example.com/',  // 图片要防盗链 Referer 时，告诉下游带什么
     imageHosts: ['img.example.com'],       // 上面那个 Referer 补给哪些域名
     unwrap: ['a.tag'],             // 标签脱掉，里面的内容留下
     blockquote: ['article'],       // 点名的块套成引用段（引用推文这种）
     formatQuote: (doc, el) => [],  // 套引用段之前先把那块重排一遍，返回一组节点
     videoPoster: true,             // 视频换成它的封面图
     dedupeImages: true,            // 同一个地址的图只留第一次出现的那张
     stripText: [/\[eoi\]/g],        // 按文本抹掉图标占位这类脏字符
     keep: ['.short-body'],         // 短正文顶着 share / footer 这类弱证据词时豁免
     keepLineBreaks: ['.desc'],     // 正文分段靠 \n + CSS 时才开
     prepare: (clone) => {},        // 清洗前在克隆体上补节点（脚本画出来的内容）
   }
   ```

   `prepare` 拿到正文的克隆体，在删 `<script>` 之前跑：页面靠脚本画出来的内容（豆瓣广播的配图在
   HTML 里只是一段 JSON）在这里补成真节点。抛错就当没补，不拖垮整次提取。

   `scope` 返回一个元素，`root` / `title` / `author` / `published` 的选择器就都只在这块里找；
   返回 null 退回整篇文档。推特详情页上主推、上文、回复是一排同构的 `<article>`，靠选择器
   分不出哪个是用户点开的那条，就是它的用武之地。

   `replies` 返回一组元素，接在正文后面（中间自动插一条 `---`），只在 `withReplies` 时收
   （CLI 默认开）。下游可以用「规则有没有 `replies`」决定要不要露出这个开关。返回的元素不必是页面上现成的，规则可以
   自己 `doc.createElement` 拼（推特就是这么把一条回复拼成一段引用的）。

   `formatQuote` 拿到被 `blockquote` 点名的那个块，返回重排好的一组节点顶替它；返回空
   或者抛错就还用原块，不至于把整块内容弄丢。它跑在 `unwrap` **之前** —— 重排要认昵称
   和时间戳链接，`unwrap` 一跑那些链接就被脱成纯文本了。

   `blockquote` 和 `keepLineBreaks` 的选择器是在**收进正文的那份克隆体**上匹配的：`root` 收了
   哪几块，克隆体里就只有那几块，页面上的祖先节点不在里面（推特收的是引用推那个 `article`，
   所以写 `article` 而不是 `article article`）。

   字段都是可选的。`title` / `titleFromBody` 可以一起写：优先用选择器，取不到再退回
   正文开头（小红书的笔记有的有标题有的没有，就靠这个组合）。

   `root` 传数组时是**并集**：命中的块按顺序拼成一个容器。互相嵌套的只留最外层，
   所以「主选择器 + 兜底选择器」这种写法不会把正文收两遍。

   同一个域名下有几种版式、选择器会互相嵌套时（公众号的贴图页和普通图文），用
   `:not(:has(…))` 把它们写成互斥的：嵌套去重只留最外层，两条路都命中的话里层那块就丢了。

4. 在 `tests/site-rules.test.mjs` 里用 linkedom 搭一份最小 DOM 补回归用例，跑一遍测试，再回来更新这份文档：

   ```bash
   npm ci
   npm test
   ```

## 注意

浏览器模式会把 `src/` 下的几个模块去掉 import / export 拼成一段脚本注进页面，所以 import
只能写单行，几个文件的顶层名字不能重名。拆新模块时要加进 `src/browser.js` 的 `PAGE_MODULES`。

下游扩展（simplenote-clipper）是在页面里动态 `import()` 这几个文件的副本，新增被
`extract.js` 依赖的模块时，下游的 `manifest.json` 里 `web_accessible_resources` 也要一起加，
否则页面取不到文件，直接报 `ReferenceError`。
