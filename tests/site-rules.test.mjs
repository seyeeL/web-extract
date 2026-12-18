import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { extractArticle } from '../src/extract.js';

import {
	SITE_RULES,
	gistCreatedAt,
	ruleFor,
	timeFromStatusId,
	upgradeDoubanImage,
	upgradeSinaImage,
	xhsExpandComments,
	upgradeTwimgImage,
} from '../src/site-rules.js';
// 回复那一段的版式是最终落进笔记的样子，直接按 markdown 断言
import { htmlToMarkdown } from '../src/html2md.js';
// 推特页面上的时间戳最后要落成笔记里的日期，这一段是跨模块的约定，一起测
import { el, fakeDoc } from './fake-dom.mjs';

const wx = SITE_RULES.find((r) => r.name === '微信公众号');
const weibo = SITE_RULES.find((r) => r.name === '微博');
const xhs = SITE_RULES.find((r) => r.name === '小红书');
const x = SITE_RULES.find((r) => r.name === 'X（推特）');

test('按 hostname 命中规则', () => {
	assert.equal(ruleFor('https://mp.weixin.qq.com/s/abc')?.name, '微信公众号');
	assert.equal(ruleFor('https://weibo.com/1088413295/5113631702256640')?.name, '微博');
});

test('子域继承', () => {
	assert.equal(ruleFor('https://m.weibo.cn/detail/1')?.name, '微博');
	assert.equal(ruleFor('https://www.weibo.com/x')?.name, '微博');
});

test('没配的站点走默认规则，不返回站点规则', () => {
	assert.equal(ruleFor('https://example.com/a'), null);
	// qq.com 下别的子域不该被公众号规则吃掉
	assert.equal(ruleFor('https://news.qq.com/a'), null);
});

test('URL 解析不了不炸', () => {
	assert.equal(ruleFor('不是个 URL'), null);
	assert.equal(ruleFor(''), null);
	assert.equal(ruleFor(null), null);
});

test('公众号规则同时管住普通图文和贴图型', () => {
	const roots = Array.isArray(wx.root) ? wx.root : [wx.root];
	// 贴图页（图片消息）的文案和图片是分开的两块，都不在 #js_content 下
	assert.ok(roots.includes('#js_image_desc'), '贴图页的文案在这一段里');
	assert.ok(
		roots.some((s) => s.includes('.swiper_item_img')),
		'贴图页的图片在顶部 swiper 里',
	);
	// 顶上还有个 aria-hidden 的占位 swiper，装着同一张首图；不限定范围首图会重复
	assert.ok(
		roots.every((s) => !s.includes('.swiper_item_img') || s.includes('#page_top_area')),
		'图片选择器要限定在 #page_top_area 下，否则占位 swiper 的首图会重复一遍',
	);
	// 贴图页上 #js_content 装的是赞赏面板那堆，两条路必须互斥：都命中的话嵌套去重
	// 只会留下 #js_content，文案反而丢了
	const article = roots.find((s) => s.startsWith('#js_content'));
	assert.ok(article, '普通图文仍旧走 #js_content');
	assert.ok(article.includes(':not('), `${article} 会在贴图页上也命中`);
});

test('公众号分享型页面也要能取到号名', () => {
	// 贴图页和纯文字分享页都没有 #js_name，meta author 还常是空串
	assert.ok(wx.author.includes('#js_name'), '普通图文靠这个');
	assert.ok(wx.author.includes('#js_wx_follow_nickname'), '分享型页面的号名在关注条上');
});

test('公众号贴图页的短文案和轮播容器不按类名删', () => {
	// p.share_notice 和 .share_media 都命中弱证据词 share，字数不够 200 字会被误删
	assert.deepEqual(wx.keep, ['#js_image_desc', '.share_media']);
});

test('公众号贴图页：display:none 和未渲染 <img> 的后几张从 .swiper_item[data-src] 补齐', () => {
	const page = `<!DOCTYPE html><html><head><title>旅行工具</title></head><body class="page_share_img">
<div id="img_swiper_placeholder" aria-hidden="true"><div class="share_media"><div class="swiper_item"><div class="swiper_item_img"><img src="https://mmbiz.qpic.cn/1.webp"></div></div></div></div>
<div id="page_top_area"><div class="share_media_swiper_wrp"><div class="share_media_swiper"><div class="share_media">
<div style="display:flex;transform:translate3d(0,0,0)">
<div class="swiper_item" data-src="https://mmbiz.qpic.cn/1.png"><div class="swiper_item_img"><img src="https://mmbiz.qpic.cn/1.webp" style="width:100%"></div></div>
<div class="swiper_item" data-src="https://mmbiz.qpic.cn/2.png"><div class="swiper_item_img"><img src="https://mmbiz.qpic.cn/2.webp" style="width:100%;display:none"></div></div>
<div class="swiper_item" data-src="https://mmbiz.qpic.cn/3.png"><div class="swiper_item_img"></div></div>
</div></div></div></div></div>
<div id="js_content"><div id="js_image_content"><p id="js_image_desc" class="share_notice">很短的一句文案。</p></div><div>微信扫一扫赞赏作者</div></div>
<span id="js_wx_follow_nickname">测试号</span><span id="publish_time">2026-12-01</span>
</body></html>`;
	const article = extractArticle(parseHTML(page).document, 'https://mp.weixin.qq.com/s/test');
	const md = htmlToMarkdown(article.root);
	assert.equal(article.author, '测试号');
	assert.match(md, /很短的一句文案。/);
	assert.doesNotMatch(md, /赞赏作者/);
	const imgs = Array.from(article.root.querySelectorAll('img')).map((img) => img.getAttribute('src'));
	assert.deepEqual(imgs, [
		'https://mmbiz.qpic.cn/1.webp',
		'https://mmbiz.qpic.cn/2.webp',
		'https://mmbiz.qpic.cn/3.png',
	]);
	assert.doesNotMatch(article.root.querySelectorAll('img')[1].getAttribute('style') ?? '', /display\s*:\s*none/i);
});

test('微博的两位年份补成四位', () => {
	assert.equal(weibo.normalizePublished('24-12-20 12:17'), '2024-12-20 12:17');
	// 回归：月日不补零，旧正则只认两位，26-8-13 这种原样漏过去了
	assert.equal(weibo.normalizePublished('26-8-13 12:19'), '2026-08-13 12:19');
	assert.equal(weibo.normalizePublished('26-8-3 09:05'), '2026-08-03 09:05');
	// 已经是四位的别动
	assert.equal(weibo.normalizePublished('2024-12-20 12:17'), '2024-12-20 12:17');
	// 不是这个形状的原样返回
	assert.equal(weibo.normalizePublished('今天 12:17'), '今天 12:17');
});

test('规则表每条都写全了必填项', () => {
	for (const rule of SITE_RULES) {
		assert.ok(rule.name, '每条规则要有 name，doc 和报错里都用得上');
		assert.ok(Array.isArray(rule.hosts) && rule.hosts.length, `${rule.name} 缺 hosts`);
		for (const host of rule.hosts) {
			assert.equal(host, host.toLowerCase(), `${rule.name} 的 ${host} 要全小写`);
			assert.ok(!host.startsWith('www.'), `${rule.name} 的 ${host} 不该带 www.`);
			assert.ok(!host.includes('/'), `${rule.name} 的 ${host} 只写域名`);
		}
		assert.ok(rule.root, `${rule.name} 至少要指明正文在哪`);
	}
});

test('规则表顺序不影响结果 —— 每个 host 只该命中一条（同域按 paths 分页面的除外）', () => {
	for (const rule of SITE_RULES) {
		for (const host of rule.hosts) {
			const hits = SITE_RULES.filter((r) =>
				r.hosts.some((h) => host === h || host.endsWith(`.${h}`)),
			);
			// 豆瓣的广播和话题是同一个域名下的两种页面，各自写了 paths；
			// 有一条没写 paths 就会吞掉整个域名，那才是重叠
			if (hits.length > 1) {
				assert.ok(hits.every((r) => r.paths), `${host} 命中了 ${hits.length} 条规则，规则表有重叠`);
			}
		}
	}
});

test('微博缩略图换成原图', () => {
	// 真实页面 https://weibo.com/2954851423/5331427143191023 的九宫格：orj360 只有 14 KB，
	// 截图里的字全糊了；large 是原图 477 KB
	assert.equal(
		upgradeSinaImage('https://wx1.sinaimg.cn/orj360/b01f745fgy1ig230gz5unj228e1bo4b6.jpg'),
		'https://wx1.sinaimg.cn/large/b01f745fgy1ig230gz5unj228e1bo4b6.jpg',
	);
	assert.equal(
		upgradeSinaImage('https://wx2.sinaimg.cn/mw690/abc.jpg'),
		'https://wx2.sinaimg.cn/large/abc.jpg',
	);
	// 已经是原图就别动
	assert.equal(upgradeSinaImage('https://wx1.sinaimg.cn/large/abc.jpg'), 'https://wx1.sinaimg.cn/large/abc.jpg');
});

test('只认得出的尺寸段才换，别的图一律不碰', () => {
	// 头像：尺寸段是 crop.0.0.1080.1080.180，换成 large 会 404
	const avatar = 'https://tvax2.sinaimg.cn/crop.0.0.1080.1080.180/b01f745fly8ifzyu8x8obj20u00u0goc.jpg?KID=imgbed,tva';
	assert.equal(upgradeSinaImage(avatar), avatar);
	// 表情：不是 sinaimg.cn
	const emoji = 'https://face.t.sinajs.cn/t4/appstyle/expression/ext/normal/70/2024_takearest_mobile.png';
	assert.equal(upgradeSinaImage(emoji), emoji);
	// 别的站点的图
	assert.equal(upgradeSinaImage('https://example.com/orj360/a.jpg'), 'https://example.com/orj360/a.jpg');
	// 域名后缀要整段匹配，不能被 notsinaimg.cn.evil.com 这种骗过去
	assert.equal(upgradeSinaImage('https://sinaimg.cn.evil.com/orj360/a.jpg'), 'https://sinaimg.cn.evil.com/orj360/a.jpg');
});

test('upgradeSinaImage 收到脏输入不炸', () => {
	assert.equal(upgradeSinaImage(''), '');
	assert.equal(upgradeSinaImage(null), '');
	assert.equal(upgradeSinaImage('不是个 URL'), '不是个 URL');
	// 只有尺寸段没有文件名
	assert.equal(upgradeSinaImage('https://wx1.sinaimg.cn/orj360/'), 'https://wx1.sinaimg.cn/orj360/');
});

test('微博规则同时覆盖正文和配图', () => {
	const roots = Array.isArray(weibo.root) ? weibo.root : [weibo.root];
	// wbpro-feed-content 是正文 + 九宫格的共同外层，不带构建 hash
	assert.ok(roots.includes('.wbpro-feed-content'), '配图靠这个容器一起带出来');
	assert.equal(typeof weibo.rewriteImageSrc, 'function', '缩略图要换原图');
});

test('带 hash 的类名只匹配稳定的那一段', () => {
	// _wbtext_1h76l_19 里 1h76l 是构建 hash，微博一发版就变
	const withHash = [weibo.author, weibo.published].join(' ');
	assert.ok(!/_[a-z0-9]{5}_\d+/.test(withHash), `选择器里写死了构建 hash：${withHash}`);
});

test('按 hostname 命中小红书', () => {
	assert.equal(ruleFor('https://www.xiaohongshu.com/explore/6a7dd7f7?xsec_token=x')?.name, '小红书');
	assert.equal(ruleFor('https://xiaohongshu.com/explore/1')?.name, '小红书');
});

test('小红书时间去掉「编辑于」前缀和末尾的发布地点', () => {
	assert.equal(xhs.normalizePublished('6天前 重庆'), '6天前');
	assert.equal(xhs.normalizePublished('编辑于 昨天 14:07'), '昨天 14:07');
	assert.equal(xhs.normalizePublished('昨天 04:09 北京'), '昨天 04:09');
	// 没有地点的原样留着
	assert.equal(xhs.normalizePublished('08-05'), '08-05');
	assert.equal(xhs.normalizePublished('7小时前'), '7小时前');
	// 「6天前」本身以中文结尾，前面没空格，不该被当成地点切掉
	assert.equal(xhs.normalizePublished('6天前'), '6天前');
});

test('小红书规则同时管住图文笔记和视频笔记的噪声', () => {
	assert.ok(xhs.drop.includes('.swiper-slide-duplicate'), 'swiper 复制品会让同一张图出现两次');
	assert.ok(xhs.drop.includes('.player-container'), '视频笔记的播放器 UI 会进正文');
	assert.ok(xhs.drop.includes('img.note-content-emoji'), '正文表情是 <img>，开图床会一张张传');
	assert.deepEqual(xhs.unwrap, ['a.tag'], '话题标签只留文字，不要站内搜索的相对链接');
	assert.deepEqual(xhs.keepLineBreaks, ['#detail-desc'], '正文分段靠文本里的换行');
});

test('小红书没有独立标题的笔记要能退回正文开头', () => {
	assert.equal(xhs.title, '#detail-title');
	assert.equal(xhs.titleFromBody, true);
});

test('stripText 配的是正则，不是字符串', () => {
	for (const rule of SITE_RULES) {
		for (const pattern of rule.stripText ?? []) {
			assert.ok(pattern instanceof RegExp, `${rule.name} 的 stripText 要写正则`);
		}
	}
});

/** publishedFrom 只用 querySelectorAll('script') 和 textContent，手搓就够。 */
function scriptDoc(...texts) {
	return { querySelectorAll: () => texts.map((t) => ({ textContent: t })) };
}

test('小红书从 __INITIAL_STATE__ 里取绝对时间', () => {
	// 页面上只有「6天前」，JSON-LD 的 datePublished 是页面渲染时间（假的）
	const state =
		'window.__INITIAL_STATE__={"feed":{"feeds":[{"time":1700000000000}]},' +
		'"note":{"noteDetailMap":{"6a7dd7f7":{"note":{"time":1786632183000}}}}}';
	const doc = scriptDoc('console.log(1)', state);
	assert.equal(
		xhs.publishedFrom(doc, 'https://www.xiaohongshu.com/explore/6a7dd7f7?xsec_token=x'),
		new Date(1786632183000).toISOString(),
	);
});

test('推荐流里的时间在前面也不会被捡走', () => {
	// 锚到 noteDetailMap 再往后找，就是为了跳过 feed 里别人的时间
	const state =
		'window.__INITIAL_STATE__={"feed":{"time":1700000000000},' +
		'"note":{"noteDetailMap":{"x":{"note":{"time":1786632183000}}}}}';
	const got = xhs.publishedFrom(scriptDoc(state), 'https://www.xiaohongshu.com/explore/x');
	assert.notEqual(got, new Date(1700000000000).toISOString());
	assert.equal(got, new Date(1786632183000).toISOString());
});

test('noteDetailMap 不在时退回按笔记 id 定位', () => {
	const state = 'window.__INITIAL_STATE__={"other":{"time":1700000000000},"6a7dd7f7":{"time":1786632183000}}';
	assert.equal(
		xhs.publishedFrom(scriptDoc(state), 'https://www.xiaohongshu.com/explore/6a7dd7f7'),
		new Date(1786632183000).toISOString(),
	);
});

test('取不到时间就交给下一个来源，不返回瞎猜的值', () => {
	assert.equal(xhs.publishedFrom(scriptDoc('var a = 1'), 'https://www.xiaohongshu.com/explore/x'), '');
	assert.equal(xhs.publishedFrom(scriptDoc(), 'https://www.xiaohongshu.com/explore/x'), '');
	// 有 state 但没有 time 字段
	assert.equal(
		xhs.publishedFrom(scriptDoc('window.__INITIAL_STATE__={"noteDetailMap":{}}'), 'https://x.com/a'),
		'',
	);
	// URL 不是合法地址也不能炸
	assert.equal(xhs.publishedFrom(scriptDoc('window.__INITIAL_STATE__={"time":1786632183000}'), '不是 URL'), '');
	// 页面结构没了还有页面上那个相对时间兜底
	assert.equal(xhs.published, '.bottom-container .date');
});

test('小红书正文排在图片前面', () => {
	// 一条笔记最多九张图，图排前面要翻很久才看得到文案
	assert.deepEqual(xhs.root, ['#detail-desc', '.media-container']);
});

test('按 hostname 命中推特，新旧域名都算', () => {
	assert.equal(ruleFor('https://x.com/yyyole/status/2091554005772321204')?.name, 'X（推特）');
	assert.equal(ruleFor('https://twitter.com/yyyole/status/2091554005772321204')?.name, 'X（推特）');
	assert.equal(ruleFor('https://mobile.twitter.com/a/status/1')?.name, 'X（推特）');
});

test('推特图片换成大图', () => {
	// 页面上给的是 small / medium，存进笔记的截图糊得看不清字
	assert.equal(
		upgradeTwimgImage('https://pbs.twimg.com/media/G8sXm3NWYAAVBAN?format=webp&name=small'),
		'https://pbs.twimg.com/media/G8sXm3NWYAAVBAN?format=webp&name=large',
	);
	assert.equal(
		upgradeTwimgImage('https://pbs.twimg.com/media/HQiQLKqaMAAo8Iz?format=jpg&name=medium'),
		'https://pbs.twimg.com/media/HQiQLKqaMAAo8Iz?format=jpg&name=large',
	);
	// format 不动：webp 没有 orig 档，实测 name=orig 只有 jpg 给，webp 直接 404
	assert.ok(
		upgradeTwimgImage('https://pbs.twimg.com/media/x?format=webp&name=small').includes('format=webp'),
	);
});

test('没有 name 参数的推特图片一律不碰', () => {
	// 头像和视频封面的地址里没有尺寸参数，硬加会 404
	const avatar = 'https://pbs.twimg.com/profile_images/1986002260447707136/lf3UN9Xp_normal.jpg';
	assert.equal(upgradeTwimgImage(avatar), avatar);
	const poster = 'https://pbs.twimg.com/amplify_video_thumb/2091553026377146369/img/704fGZAsnfpGrlW0.jpg';
	assert.equal(upgradeTwimgImage(poster), poster);
	// 别的站点的图，参数长得再像也不动
	assert.equal(
		upgradeTwimgImage('https://example.com/a.jpg?name=small'),
		'https://example.com/a.jpg?name=small',
	);
	// 域名后缀要整段匹配
	assert.equal(
		upgradeTwimgImage('https://twimg.com.evil.com/media/a?name=small'),
		'https://twimg.com.evil.com/media/a?name=small',
	);
	assert.equal(upgradeTwimgImage(null), '');
	assert.equal(upgradeTwimgImage('不是个 URL'), '不是个 URL');
});

test('推特两代前端都只收正文，昵称和引用推文不混进主推', () => {
	for (const body of [
		'<div dir="auto">主推第一行\\n主推第二行</div>',
		'<div data-testid="tweetText" dir="auto">主推第一行\\n主推第二行</div><div dir="auto">卡片标题噪声</div>',
	]) {
		const { document } = parseHTML(`<html><body>
			<article>
				<a href="https://x.com/u">昵称</a>
				<a href="/u/status/111">2026-09-15</a>
				${body.replaceAll('\\n', '\n')}
				<article>
					<a href="https://x.com/q">引用作者</a>
					<a href="/q/status/222">2026-09-14</a>
					<div dir="auto">引用正文</div>
				</article>
			</article>
			<article><a href="/r/status/333">2026-09-16</a><div dir="auto">回复噪声</div></article>
		</body></html>`);
		const article = extractArticle(document, 'https://x.com/u/status/111');
		const markdown = htmlToMarkdown(article.root);
		assert.match(article.title, /^昵称 on X: 主推第一行/);
		assert.match(markdown, /^主推第一行  \n主推第二行\n\n> /);
		assert.match(markdown, /> 引用正文/);
		assert.equal(markdown.split('引用正文').length - 1, 1);
		assert.doesNotMatch(markdown, /卡片标题噪声|回复噪声/);
	}
});

/**
 * 手搓一页推文。推特的规则只用这几样：querySelectorAll('article')、按选择器在一条推里
 * 找昵称 / 时间 / 正文、closest('article')。这里按选择器里的特征串分发，够跑通判断逻辑；
 * 选择器本身对不对是在真页面上用 tools/probe.mjs 验的，测试保不了那一层。
 */
function tweetPage(...specs) {
	const doc = fakeDoc();
	const articles = [];
	// 老版 React 那套 cell 列表：spec 写了 cell 就给这条推配一个，写 gap 就插一个空 cell
	const cells = [];
	// 新版 SSR 的对话 li：同一个 li 里的几条是一串
	const groups = new Map();
	const build = (spec, parent) => {
		const node = { nodeName: 'ARTICLE', parentElement: parent, id: spec.id, quoted: null };
		const link = (href, label) => {
			const a = doc.adopt(el('a', { href }, [label]));
			a.closest = () => node;
			return a;
		};
		node.statusLink = link(`/${spec.handle ?? 'u'}/status/${spec.id}`, spec.time ?? '');
		node.nameLink = link('https://x.com/u', spec.name ?? '');
		node.handleLink = link('https://x.com/u', `@${spec.handle ?? spec.id}`);
		// 老版页面才有 <time datetime>，新版只能从推文 id 里算日期
		node.timeEl = spec.iso ? doc.adopt(el('time', { datetime: spec.iso }, [spec.time ?? ''])) : null;
		if (node.timeEl) node.timeEl.closest = () => node;
		node.body = doc.adopt(el('div', { dir: 'auto' }, [spec.text ?? '']));
		node.body.closest = () => node;
		if (spec.li && !groups.has(spec.li)) groups.set(spec.li, { nodeName: 'LI' });
		node.closest = (selector) => {
			if (selector === 'article') return node;
			if (selector === 'li') return groups.get(spec.li) ?? null;
			return null;
		};
		if (spec.cell) {
			cells.push({
				getAttribute: (key) => (key === 'data-testid' ? 'cellInnerDiv' : null),
				querySelector: (s) => (s === 'article' ? node : null),
				contains: (el) => el === node,
			});
		}
		if (spec.quotes) {
			node.quoted = build(
				typeof spec.quotes === 'object' ? spec.quotes : { id: spec.quotes },
				node,
			);
		}

		const linksIn = (a) => [a.statusLink, ...(a.quoted ? linksIn(a.quoted) : [])];
		node.querySelectorAll = (selector) => {
			// 判断顺序有讲究：时间和昵称那两条选择器里都带着 /status/（一个是取它，
			// 一个是排除它），先判特征更强的
			if (selector.includes('time[datetime]')) {
				return node.timeEl ? [node.timeEl, node.statusLink] : [node.statusLink];
			}
			if (selector.includes('//x.com/')) return [node.nameLink, node.handleLink];
			if (selector.includes('/status/')) {
				const wanted = selector.match(/\/status\/(\d+)/)?.[1] ?? '';
				return linksIn(node).filter((l) => l.getAttribute('href').includes(`/status/${wanted}`));
			}
			if (selector.includes('dir="auto"')) return [node.body];
			return [];
		};
		articles.push(node);
		return node;
	};
	for (const spec of specs) {
		// 两条串之间那个不含推文的 cell：老版页面靠它把一串和下一串分开
		if (spec.gap) {
			cells.push({
				getAttribute: (key) => (key === 'data-testid' ? 'cellInnerDiv' : null),
				querySelector: () => null,
				contains: () => false,
			});
		} else if (spec.boundary) {
			// 「更多推荐」那一段的抬头：cell 之后出现的 section / h2 就是对话的尽头
			cells.push({ getAttribute: () => null, closest: () => null, contains: () => false });
		} else {
			build(spec, null);
		}
	}
	return Object.assign(doc, {
		querySelectorAll: (selector) => {
			if (selector === 'article') return articles;
			if (selector.includes('cellInnerDiv')) return cells;
			return [];
		},
		// 只找页面上的顶层推文：引用推文是嵌在别人里面的另一个 article，id 会撞上
		byId: (id) => articles.find((a) => a.id === id && !a.parentElement),
	});
}

test('推文详情页上框出的是用户点开的那一条', () => {
	// 主推 + 两条回复：正文只要主推的，回复不进笔记
	const doc = tweetPage({ id: '111' }, { id: '222' }, { id: '333' });
	assert.equal(x.scope(doc, 'https://x.com/u/status/111'), doc.byId('111'));
	// 点开的是串里的第二条时，上文排在它前面，别框成上文
	assert.equal(x.scope(doc, 'https://x.com/u/status/222'), doc.byId('222'));
	// 配图页的 URL 多一段 /photo/1，推文 id 还是那个
	assert.equal(x.scope(doc, 'https://x.com/u/status/111/photo/1'), doc.byId('111'));
});

test('别人引用了主推时，不能把那条引用当成主推', () => {
	// 引用推文里也有一个指向主推的链接，按 closest 往上找会框到引用它的那条回复上
	const doc = tweetPage({ id: '999', quotes: '111' }, { id: '111' });
	assert.equal(x.scope(doc, 'https://x.com/u/status/111'), doc.byId('111'));
});

test('URL 里没有推文 id 就不框，退回整页', () => {
	const doc = tweetPage({ id: '111' });
	assert.equal(x.scope(doc, 'https://x.com/yyyole'), null);
	assert.equal(x.scope(doc, 'https://x.com/i/bookmarks'), null);
});

/** 回复那一段最后落到笔记里的样子。 */
const replyMd = (doc, url) => {
	const wrap = doc.createElement('div');
	for (const block of x.replies(doc, url)) wrap.appendChild(block);
	return htmlToMarkdown(wrap);
};

test('回复日期链接清掉分享参数，不把追踪参数带进笔记', () => {
	const doc = tweetPage(
		{ id: '111', name: '主推作者', text: '主推' },
		{ id: '222', name: '回复作者', text: '回复正文', iso: '2026-09-15T12:00:00Z' },
	);
	doc.byId('222').statusLink.setAttribute('href', '/u/status/222?s=46&t=tracking');
	const markdown = replyMd(doc, 'https://twitter.com/u/status/111?s=46');
	assert.match(markdown, /\]\(https:\/\/twitter\.com\/u\/status\/222\)/);
	assert.match(markdown, /回复正文/);
	assert.doesNotMatch(markdown, /\?s=|tracking/);
});

/** 带 > 前缀的抬头行：一眼看出有几条、谁在谁下面。 */
const replyLines = (doc, url) =>
	replyMd(doc, url)
		.split('\n')
		.filter((line) => line.includes('**'));

/**
 * 日期按本机时区算（和页面上显示的那个对得上），测试里不能写死一个字面量，
 * 否则换个时区跑就红。
 */
const localDay = (iso) => {
	const d = new Date(iso);
	const pad = (n) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

test('一条回复套成一段引用，抬头是「昵称 @handle · 日期」', () => {
	// 整块收 article 的话昵称、@handle、时间、正文、阅读数各占一行，十几条读下来全是碎片。
	// 版式对齐 Obsidian 官方剪藏器（defuddle）：引用段 + 加粗抬头 + 日期链回原推
	const iso = '2026-08-23T04:00:00.000Z';
	const doc = tweetPage(
		{ id: '111', name: '沐阳', handle: 'muyang', iso, text: '主推' },
		{ id: '222', name: '沐阳', handle: 'muyang', iso, text: '地址在这里' },
		{ id: '333', name: 'Valir Masha', handle: 'valir', iso, text: 'Open Source' },
	);
	const day = localDay(iso);
	assert.equal(
		replyMd(doc, 'https://x.com/muyang/status/111'),
		[
			'## Comments',
			'',
			`> **沐阳 @muyang** · [${day}](https://x.com/muyang/status/222)  `,
			'> 地址在这里',
			'',
			`> **Valir Masha @valir** · [${day}](https://x.com/valir/status/333)  `,
			'> Open Source',
		].join('\n'),
	);
});

test('页面上没有 <time> 时，日期从推文 id 里算', () => {
	// 新版页面的时间戳只有「8月7日」，没有年份；再往前的显示成「8h」。推文 id 是
	// snowflake，高位就是发布时间，算出来和页面上显示的那天对得上
	assert.equal(timeFromStatusId('2085627066423406716'), Date.parse('2026-08-07T07:20:16.369Z'));
	assert.equal(timeFromStatusId('2002724036355240392'), Date.parse('2025-12-21T12:53:13.737Z'));
	// 不是推文 id 的（老页面的相对时间、空串）不能瞎算
	assert.equal(timeFromStatusId('8h'), 0);
	assert.equal(timeFromStatusId(''), 0);

	const doc = tweetPage(
		{ id: '111', name: 'A', handle: 'a', text: '主推' },
		{ id: '2085627066423406716', name: 'B', handle: 'b', time: '8月7日', text: '二' },
	);
	const day = localDay('2026-08-07T07:20:16.369Z');
	assert.deepEqual(replyLines(doc, 'https://x.com/a/status/111'), [
		`> **B @b** · [${day}](https://x.com/b/status/2085627066423406716)  `,
	]);
});

test('回复某条评论的那条，套进那条评论的引用段里', () => {
	// 新版页面：一串对话包在同一个 <li> 里，第一条是顶层评论，后面几条接着它
	const doc = tweetPage(
		{ id: '111', name: 'A', handle: 'a', text: '主推' },
		{ id: '222', name: 'B', handle: 'b', text: '二', li: 'g1' },
		{ id: '333', name: 'A', handle: 'a', text: '回二', li: 'g1' },
		{ id: '444', name: 'C', handle: 'c', text: '四', li: 'g2' },
	);
	assert.deepEqual(
		replyLines(doc, 'https://x.com/a/status/111').map((line) => line.replace(/ · .*$/, '')),
		['> **B @b**', '> > **A @a**', '> **C @c**'],
	);
});

test('老版页面的层级看 cell 挨不挨着', () => {
	// 老版 React：每条推一个 cellInnerDiv，同一串的几条连着排，串与串之间夹一个空 cell
	const doc = tweetPage(
		{ id: '111', name: 'A', handle: 'a', text: '主推', cell: true },
		{ gap: true },
		{ id: '222', name: 'B', handle: 'b', text: '二', cell: true },
		{ id: '333', name: 'A', handle: 'a', text: '回二', cell: true },
		{ gap: true },
		{ id: '444', name: 'C', handle: 'c', text: '四', cell: true },
	);
	assert.deepEqual(
		replyLines(doc, 'https://x.com/a/status/111').map((line) => line.replace(/ · .*$/, '')),
		['> **B @b**', '> > **A @a**', '> **C @c**'],
	);
});

test('作者自己接着发的那串按平级排，不往里嵌', () => {
	// 串在页面结构上是一条条首尾相接的回复，照结构算会一条比一条深一层：
	// 实测沐阳那条电商图的推有八条串，套到第八层根本没法读
	const doc = tweetPage(
		{ id: '111', name: '沐阳', handle: 'yyyole', text: '主推', li: 'g1' },
		{ id: '222', name: '沐阳', handle: 'yyyole', text: '00、LOGO 生成', li: 'g1' },
		{ id: '333', name: '沐阳', handle: 'yyyole', text: '02、产品场景', li: 'g1' },
		// 别人的评论一出现，串就结束了：作者后面回评论区的那条算普通回复，该嵌还是嵌
		{ id: '444', name: '路人', handle: 'passerby', text: '好用', li: 'g2' },
		{ id: '555', name: '沐阳', handle: 'yyyole', text: '谢谢', li: 'g2' },
	);
	assert.deepEqual(
		replyLines(doc, 'https://x.com/yyyole/status/111').map((line) => line.replace(/ · .*$/, '')),
		['> **沐阳 @yyyole**', '> **沐阳 @yyyole**', '> **路人 @passerby**', '> > **沐阳 @yyyole**'],
	);
});

test('推特的回复只取主推底下的那些', () => {
	// 页面顺序：上文、主推、回复。主推之前的是上文，不是回复
	const doc = tweetPage(
		{ id: '111', name: 'A', handle: 'a', text: '一' },
		{ id: '222', name: 'B', handle: 'b', text: '二' },
		{ id: '333', name: 'C', handle: 'c', text: '三' },
	);
	assert.deepEqual(
		replyLines(doc, 'https://x.com/b/status/222').map((line) => line.replace(/ · .*$/, '')),
		['> **C @c**'],
	);
	// 一条回复都没有时连抬头都不要，免得笔记末尾挂一个空的 ## Comments
	assert.equal(replyMd(doc, 'https://x.com/c/status/333'), '');
	// 框不出主推就一条都不给，别把整页的推当成回复
	assert.equal(replyMd(doc, 'https://x.com/yyyole'), '');
});

test('老版页面收到「更多推荐」为止', () => {
	// 回复列表底下接着的推荐推也是一排 cell，混进来就成了别人的评论
	const doc = tweetPage(
		{ id: '111', name: 'A', handle: 'a', text: '主推', cell: true },
		{ gap: true },
		{ id: '222', name: 'B', handle: 'b', text: '二', cell: true },
		{ boundary: true },
		{ id: '333', name: 'C', handle: 'c', text: '更多推荐里的推', cell: true },
	);
	assert.deepEqual(
		replyLines(doc, 'https://x.com/a/status/111').map((line) => line.replace(/ · .*$/, '')),
		['> **B @b**'],
	);
});

test('推特的回复不越过对话容器', () => {
	// 回复列表底下还接着「更多推荐」那种不相干的推
	const doc = tweetPage(
		{ id: '111', name: 'A', handle: 'a', text: '一' },
		{ id: '222', name: 'B', handle: 'b', text: '二' },
		{ id: '333', name: 'C', handle: 'c', text: '三' },
	);
	const conversation = { contains: (el) => el !== doc.byId('333') };
	for (const id of ['111', '222', '333']) {
		const article = doc.byId(id);
		article.closest = (selector) => (selector === 'article' ? article : conversation);
	}
	assert.deepEqual(
		replyLines(doc, 'https://x.com/a/status/111').map((line) => line.replace(/ · .*$/, '')),
		['> **B @b**'],
	);
});

test('引用推文重排成和评论一样的抬头', () => {
	// 整块收进来是一堆碎行：昵称、@handle、时间各占一行，正文再接在后面，
	// 和评论那边两种版式
	const doc = tweetPage({
		id: '111',
		name: '沐阳',
		handle: 'yyyole',
		text: '主推',
		quotes: {
			id: '2083808480146997250',
			name: '蜘蛛侠 | 1000X GEM',
			handle: 'zhizhuxia22',
			time: '8月2日',
			text: '整理了一份无需KYC的Visa卡清单',
		},
	});
	const wrap = doc.createElement('div');
	for (const part of x.formatQuote(doc, doc.byId('111').quoted)) wrap.appendChild(part);
	const day = localDay(new Date(timeFromStatusId('2083808480146997250')).toISOString());
	assert.equal(
		htmlToMarkdown(wrap),
		[
			`**蜘蛛侠 | 1000X GEM @zhizhuxia22** · [${day}](https://x.com/zhizhuxia22/status/2083808480146997250)  `,
			'整理了一份无需KYC的Visa卡清单',
		].join('\n'),
	);
});

test('推特的引用推文不算回复', () => {
	// 引用推文是嵌在主推里的另一个 article，正文那条路已经收了
	const doc = tweetPage({ id: '111', name: 'A', handle: 'a', text: '一', quotes: '999' });
	assert.equal(replyMd(doc, 'https://x.com/a/status/111'), '');
});

test('推特要按地址给图片去重', () => {
	// 视频封面在页面上有两份：占位 <img> 和 <video> 的 poster，两个选择器都留着
	assert.equal(x.dedupeImages, true);
});

test('回复和正文用的是同一份选择器，别各写一份', () => {
	// 回复就是另一条推，两边分头维护迟早对不上
	const root = x.root.join(' ');
	for (const selector of ['[data-testid="tweetText"]', 'div[dir="auto"]']) {
		assert.ok(root.includes(selector), `正文选择器 ${selector} 没出现在 root 里`);
	}
	assert.ok(x.keepLineBreaks.includes('div[dir="auto"]'), '推文的换行要转成 <br>');
	// 回复搬进合成行之后原来那个 div 就没了，按类名再点一次
	assert.ok(
		x.keepLineBreaks.some((s) => s.startsWith('.')),
		'合成的回复行里也要保住换行',
	);
});

/** 知识星球主题详情的最小 DOM：结构按 2026-10-09 登录态下的 wx.zsxq.com 抄的。 */
function zsxqDetail({ body, date = ' 2026-04-28 09:55 ', gallery = '' }) {
	return `<app-topic-detail><div class="topic-detail-panel">
		<div class="enter-group"><span class="left">来自：某星球</span><span class="right">进入星球</span></div>
		<app-topic-header><div class="header-container"><div class="author">
			<img class="avatar" src="https://images.zsxq.com/avatar">
			<div class="info"><div class="role member">鞋子</div><div class="date">${date}</div></div>
		</div></div></app-topic-header>
		<div><app-talk-content><div class="talk-content-container">
			<div class="content">${body}</div><p class="ellipsis">...</p><p class="showAll"> 展开全部 </p>
			${gallery}
		</div></app-talk-content></div>
		<div class="operation-icon"><div title="点赞" class="like"></div></div>
		<div class="like-user"><img class="like-image" src="https://images.zsxq.com/liker"><span class="like-text">觉得很赞</span></div>
		<div class="comment-container"><app-comment-item><div class="text"><span class="text">评论噪声</span></div>
			<app-image-gallery><img class="item" src="https://images.zsxq.com/comment-img"></app-image-gallery>
		</app-comment-item></div>
	</div></app-topic-detail>`;
}

test('按 hostname 命中知识星球，长文章域名不归它管', () => {
	assert.equal(ruleFor('https://wx.zsxq.com/group/28882124248121/topic/45544882888221858')?.name, '知识星球');
	// articles.zsxq.com 是另一套页面，titleFromBody 套过去会把文章标题换掉
	assert.equal(ruleFor('https://articles.zsxq.com/id_abc.html'), null);
});

test('知识星球独立详情页：正文分段、作者、时间，不带展开按钮和点赞评论', () => {
	const { document } = parseHTML(`<html><head><title>给大家分享...-知识星球</title></head><body>${zsxqDetail({
		body: '第一段\n\n<a href="https://wx.zsxq.com/tags/出海/1" class="hashtag">#出海 </a>' +
			'<a class="link-of-topic noLinkIcon" href="https://wx.zsxq.com/footprint/1">@鞋子</a>' +
			'<span class="emoji_span"><img class="emoji_local" src="assets_dweb/images/emoji/得意.png"></span>' +
			'见 <a class="link-of-topic" href="https://stripe.com">stripe.com</a>',
		date: ' 2025-10-02 22:28 <span class="readed-count">阅读人数 32</span>',
		gallery: '<app-image-gallery><div class="image-gallery-container"><div class="more">' +
			'<div class="image-container"><img class="item" src="https://images.zsxq.com/p1?x=1"></div>' +
			'</div></div></app-image-gallery>',
	})}</body></html>`);
	const article = extractArticle(document, 'https://wx.zsxq.com/group/1/topic/2');
	const markdown = htmlToMarkdown(article.root);
	assert.equal(article.author, '鞋子');
	assert.equal(article.publishedAt, '2025-10-02 22:28', '阅读人数不进时间');
	assert.match(article.title, /^第一段/, '页面标题带「...」，取正文开头');
	assert.match(markdown, /^第一段\n\n#出海 @鞋子见 \[stripe\.com\]\(https:\/\/stripe\.com\)/);
	assert.match(markdown, /!\[\]\(https:\/\/images\.zsxq\.com\/p1\?x=1\)$/);
	assert.doesNotMatch(markdown, /展开全部|\.\.\.|觉得很赞|评论噪声|来自|emoji|liker|comment-img|avatar/);
	assert.doesNotMatch(markdown, /tags\/|footprint/, '站内话题和 @ 链接脱成文字');
});

test('知识星球主页上点开的详情浮层：信息流里的其它主题不混进来', () => {
	const { document } = parseHTML(`<html><head><title>某星球-知识星球</title></head><body>
		<app-topic><app-talk-content><div class="talk-content-container"><div class="content">信息流里的别的主题</div></div></app-talk-content></app-topic>
		${zsxqDetail({ body: '浮层里的主题' })}
	</body></html>`);
	const article = extractArticle(document, 'https://wx.zsxq.com/group/1');
	assert.equal(htmlToMarkdown(article.root), '浮层里的主题');
	assert.equal(article.title, '浮层里的主题');
	assert.equal(article.author, '鞋子');
});

test('知识星球问答帖：提问转引用、配图各归其位、去掉展开按钮且不混入信息流', () => {
	const { document } = parseHTML(`<html><head><title>某星球-知识星球</title></head><body>
		<app-topic><app-talk-content><div class="talk-content-container"><div class="content">信息流旧帖</div></div></app-talk-content></app-topic>
		<app-topic-detail><div class="topic-detail-panel">
			<app-topic-header><div class="header-container"><div class="author">
				<div class="info"><div class="role owner">星主</div><div class="date"> 2026-12-15 00:12 </div></div>
			</div></div></app-topic-header>
			<app-answer-content><div class="answer-content-container">
				<div class="question"><div class="content">
					<div class="question-owner"><span>小明</span> 提问： </div>
					<span class="question-contain">问题第一行\n\n<a class="hashtag" href="https://wx.zsxq.com/tags/答疑/1">#答疑 </a>问题第二行</span>
					<app-image-gallery><img class="item" src="https://images.zsxq.com/q1"></app-image-gallery>
					<p class="showAllQuestion"> 展开全部 </p>
				</div></div>
				<div class="answer">回答第一段\n\n回答第二段</div>
				<p class="showAll"> 展开全部 </p>
				<app-image-gallery><img class="item" src="https://images.zsxq.com/a1"></app-image-gallery>
			</div></app-answer-content>
			<div class="comment-container"><app-comment-item><div class="text">评论噪声</div></app-comment-item></div>
		</div></app-topic-detail>
	</body></html>`);
	const article = extractArticle(document, 'https://wx.zsxq.com/group/1');
	const markdown = htmlToMarkdown(article.root);
	assert.equal(article.author, '星主');
	assert.equal(article.publishedAt, '2026-12-15 00:12');
	assert.match(markdown, /^> 小明 提问：问题第一行/);
	assert.match(markdown, /> #答疑 问题第二行/);
	assert.match(markdown, /> !\[\]\(https:\/\/images\.zsxq\.com\/q1\)/);
	assert.match(markdown, /回答第一段\n\n回答第二段/);
	assert.match(markdown, /!\[\]\(https:\/\/images\.zsxq\.com\/a1\)$/);
	assert.doesNotMatch(markdown, /展开全部|信息流旧帖|评论噪声|tags\//);
});

test('知识星球未答提问与作业帖：照常收正文和配图', () => {
	const qaPage = parseHTML(`<html><body><app-topic-detail><div class="topic-detail-panel">
		<app-topic-header><div class="info"><div class="role member">小明</div><div class="date"> 2026-12-15 09:00 </div></div></app-topic-header>
		<app-question-content><div class="question-content-container">
			<div class="header"><div class="owner">向 星主 提问</div></div>
			<div class="content">一个未回答的问题</div>
			<app-image-gallery><img class="item" src="https://images.zsxq.com/uq1"></app-image-gallery>
		</div></app-question-content>
	</div></app-topic-detail></body></html>`).document;
	const qArt = extractArticle(qaPage, 'https://wx.zsxq.com/group/1');
	const qMd = htmlToMarkdown(qArt.root);
	assert.match(qMd, /向 星主 提问/);
	assert.match(qMd, /一个未回答的问题/);
	assert.match(qMd, /!\[\]\(https:\/\/images\.zsxq\.com\/uq1\)/);

	const taskPage = parseHTML(`<html><body><app-topic-detail><div class="topic-detail-panel">
		<app-topic-header><div class="info"><div class="role owner">星主</div><div class="date"> 2026-12-15 10:00 </div></div></app-topic-header>
		<app-task-content><div class="task-content-container">
			<div class="content">本周作业要求</div>
			<p class="showAll"> 展开全部 </p>
		</div></app-task-content>
	</div></app-topic-detail></body></html>`).document;
	const tArt = extractArticle(taskPage, 'https://wx.zsxq.com/group/1');
	assert.equal(htmlToMarkdown(tArt.root), '本周作业要求');
});

const gistPage = (...labels) => `<html><head>
	<meta property="og:title" content="LLM Wiki v2">
	<meta property="article:author" content="262588213843476">
</head><body>
	<div class="gisthead"><h1><span class="author"><a href="/rohitg00">rohitg00</a></span> / <strong>llm-wiki.md</strong></h1>
		<div class="note">Last active <relative-time datetime="2026-10-12T11:55:10Z">October 12, 2026 11:55</relative-time></div></div>
	<div class="js-gist-file-update-container">${labels.map((label) => `<div class="file"><div aria-label="${label}"><article class="markdown-body"><p>${'正文。'.repeat(80)}</p></article></div></div>`).join('')}</div>
	<div class="js-comment"><div class="author">someone-in-comments</div><p>${'评论。'.repeat(80)}</p></div>
</body></html>`;

test('gist：作者是页头的用户名，发布时间是创建时间不是 Last active', () => {
	const { document } = parseHTML(gistPage('llm-wiki.md content, created by rohitg00 on 10:39AM on April 06, 2026.'));
	const article = extractArticle(document, 'https://gist.github.com/rohitg00/2067ab416f7bbe447c1977edaaa681e2');
	assert.equal(article.author, 'rohitg00');
	assert.equal(article.publishedAt, '2026-04-06 10:39');
	assert.doesNotMatch(htmlToMarkdown(article.root), /评论|Last active/, '只收文件块');
});

test('gist 创建时间：今年的不写年份补今年，补完比现在晚就是去年；PM 和 12 点换算；多文件取最早', () => {
	const doc = (...labels) => parseHTML(gistPage(...labels)).document;
	const now = new Date('2026-10-14T08:00:00Z');
	assert.equal(gistCreatedAt(doc('a.md content, created by u on 10:39AM on April 06.'), now), '2026-04-06 10:39');
	assert.equal(gistCreatedAt(doc('a.md content, created by u on 11:30PM on December 31.'), now), '2025-12-31 23:30');
	assert.equal(gistCreatedAt(doc('a.py content, created by u on 09:12PM on July 26, 2015.'), now), '2015-07-26 21:12');
	assert.equal(gistCreatedAt(doc('a.md content, created by u on 12:05AM on May 01, 2020.'), now), '2020-05-01 00:05');
	assert.equal(gistCreatedAt(doc('a.md content, created by u on 12:05PM on May 01, 2020.'), now), '2020-05-01 12:05');
	assert.equal(gistCreatedAt(doc(
		'b.md content, created by u on 08:00AM on March 02, 2021.',
		'a.md content, created by u on 07:00AM on March 01, 2021.',
	), now), '2021-03-01 07:00');
	assert.equal(gistCreatedAt(doc('看不懂的 label'), now), '', '认不出就留空，交给默认规则');
});

// 豆瓣广播详情页，按 2026-10-15 实测页面裁的：静态 HTML 里配图只是一段脚本里的 JSON，
// 正文 <p> 里靠 \n 分段，侧栏有赞和转发名单
const doubanSaying = `<html><head><title>王逅逅的广播</title></head><body>
<div id="content"><h1>王逅逅的广播</h1><div class="grid-16-8 clearfix"><div class="article">
<div class="new-status status-wrapper from-detail saying" data-sid="3679192024">
<div class="status-item" data-sid="3679192024"><div class="mod">
<div class="hd" data-status-url="https://www.douban.com/people/44602874/status/3679192024/?_spm_id=NDQ">
<div class="usr-pic"><a href="https://www.douban.com/people/gogotroy/"><img src="https://img3.doubanio.com/icon/up44602874-69.jpg" alt="王逅逅"></a></div>
<div class="text"><a href="https://www.douban.com/people/gogotroy/" class="lnk-people">王逅逅</a>
    说：
  <div class="pub-meta"><span class="pubtime">2021-12-06 22:36:04</span><span class="pub-loc"></span></div></div>
</div>
<div class="bd sns"><div class="status-saying"><blockquote>
<p>几年前，在我第一次创业的时候。
何谓research skills？
You have to MAKE yourself do research.</p>
</blockquote>
<div class="pics-wrapper"><div class="attachments-saying">
<script>(function () { var photos = [{"image":{"is_animated":false,"large":{"url":"https://img3.doubanio.com\\/view\\/status\\/l\\/public\\/2b5a0eaefc3f853.jpg","width":1079,"height":1727},"normal":{"url":"https://img3.doubanio.com\\/view\\/status\\/small\\/public\\/2b5a0eaefc3f853.jpg"}}}]; })()</script>
</div></div></div></div>
</div></div></div>
<div class="tabs" id="sep"><a href="?tab=comment#sep" class="on">回应</a><a href="?tab=reshare#sep">转发</a></div>
<div id="comments" class="comment-list"></div>
</div>
<div class="aside"><h2>151人赞</h2><a href="https://www.douban.com/people/Donnern/"><img src="https://img3.doubanio.com/icon/up152437651-10.jpg"></a></div>
</div></div></body></html>`;

// 转发型：自己那句话在 .reshared_hd 里，原广播整块在 .status-real-wrapper（浏览器渲染过的，
// 配图是 small 缩略图，后面跟着回应数、转发按钮、「我来回应」）
const doubanReshare = `<html><body><div class="new-status status-wrapper status-reshared-wrapper from-detail saying" data-sid="3680424413">
<div class="status-item"><div class="mod">
<div class="hd reshared_hd"><div class="usr-pic"><a href="/people/190081998/"><img src="https://img9.doubanio.com/icon/up190081998-6.jpg"></a></div>
<div class="text"><a href="https://www.douban.com/people/190081998/" class="lnk-people">Isa🌸</a>
    转发：
  <div class="pub-meta"><span class="pubtime">2021-12-07 23:12:58</span></div>
    <blockquote>
      在海量信息中找出有用信息。&nbsp;
    </blockquote></div></div>
<div class="bd "></div>
</div></div>
<div class="status-real-wrapper say" data-sid="3679192024" data-status-url="https://www.douban.com/people/44602874/status/3679192024/?_spm_id=NDQ">
<div class="status-item"><div class="mod">
<div class="hd"><div class="usr-pic"><a href="/people/gogotroy/"><img src="https://img3.doubanio.com/icon/up44602874-69.jpg"></a></div>
<div class="text"><a href="https://www.douban.com/people/gogotroy/" class="lnk-people">王逅逅</a>
    说：
  </div></div>
<div class="bd sns"><div class="status-saying"><blockquote class="quote-clamp"><p>几年前。
何谓research skills？</p></blockquote><span class="quote-expand">...(展开)</span>
<div class="pics-wrapper"><div class="attachments-saying"><div class="horizontal-photos normal"><div class="photo-item"><img src="https://img3.doubanio.com/view/status/small/public/2b5a0eaefc3f853.webp"></div></div></div></div></div>
<div class="actions"><span class="created_at" title="2021-12-06 22:36:04"><a href="https://www.douban.com/people/44602874/status/3679192024/?_spm_id=NDQ">2021年12月6日</a></span>
<a class="btn new-reply">5回应</a> <a class="btn btn-reshare">转发</a></div>
<div class="others"><div class="comments"><span class="pl"><a href="/accounts/register">&gt; 我来回应</a></span></div></div>
</div></div></div></div>
<div id="comments" class="comment-list"><div class="comments-app-wrapper"><span class="comments-app-section-title">全部回复：</span>
<div class="item comment-item"><div class="comment-item-body"><div class="author-avatar"><img src="https://img2.doubanio.com/icon/up4572875-11.jpg"></div>
<div class="comment-main"><div class="meta-header"><a href="https://www.douban.com/people/4572875">吝啬猪不记得了</a><time datetime="2021-12-06 23:06:36">2021-12-06 23:06:36</time></div>
<div class="comment-content"><div class="markdown" style="font-size: 0px;"><p>无比赞同</p>
</div></div></div></div></div></div></div>
</body></html>`;

test('豆瓣广播：只管 /people/…/status/… 详情页，小组帖子、日记、影评不套', () => {
	assert.equal(ruleFor('https://www.douban.com/people/gogotroy/status/3679192024/?_dtcc=1')?.name, '豆瓣广播');
	assert.equal(ruleFor('https://www.douban.com/group/topic/123/'), null);
	assert.equal(ruleFor('https://www.douban.com/note/123/'), null);
	assert.equal(ruleFor('https://movie.douban.com/review/123/'), null);
	assert.equal(ruleFor('https://www.douban.com/people/gogotroy/statuses'), null);
});

test('豆瓣广播：正文按 \\n 分段，配图从脚本里的 JSON 造出来，头像、「说：」、侧栏名单都不进来', () => {
	const { document } = parseHTML(doubanSaying);
	const article = extractArticle(document, 'https://www.douban.com/people/gogotroy/status/3679192024/?_dtcc=1&_i=19723407UHshH5');
	assert.equal(article.url, 'https://www.douban.com/people/gogotroy/status/3679192024/', '统计参数去掉');
	assert.equal(article.author, '王逅逅');
	assert.equal(article.publishedAt, '2021-12-06 22:36:04');
	assert.equal(article.title, '王逅逅的广播：几年前，在我第一次创业的时候。何谓research skil…');
	const md = htmlToMarkdown(article.root);
	assert.equal(
		md,
		'几年前，在我第一次创业的时候。  \n何谓research skills？  \nYou have to MAKE yourself do research.\n\n' +
			'![](https://img3.doubanio.com/view/status/l/public/2b5a0eaefc3f853.jpg)',
	);
});

test('豆瓣广播：转发的那句话在前，原广播排成引用段，回应接在分隔线后面', () => {
	const { document } = parseHTML(doubanReshare);
	const article = extractArticle(document, 'https://www.douban.com/people/190081998/status/3680424413/', { withReplies: true });
	assert.equal(article.author, 'Isa🌸');
	assert.equal(article.publishedAt, '2021-12-07 23:12:58');
	assert.equal(
		htmlToMarkdown(article.root),
		'在海量信息中找出有用信息。\n\n' +
			'> **王逅逅** · [2021-12-06 22:36:04](https://www.douban.com/people/44602874/status/3679192024/)\n>\n' +
			'> 几年前。  \n> 何谓research skills？\n>\n' +
			'> ![](https://img3.doubanio.com/view/status/l/public/2b5a0eaefc3f853.webp)\n\n' +
			'---\n\n## 回应\n\n> **吝啬猪不记得了** · 2021-12-06 23:06:36\n>\n> 无比赞同',
	);
});

// 豆瓣话题（/topic/<id>/），按 2026-10-29 实测页面的结构裁的，文字是编的：一个 <p> 里装好几段，
// 段间是 \n\n、段内换行是 \n；回复分「最赞」「全部」两份，热门的那条两边都有
const doubanTopic = `<html><body><div id="wrapper"><div id="content"><div class="grid-16-8 clearfix"><div class="article">
<h1 class="topic-title">慢慢来的三条办法</h1>
<div id="topic-content" class="personal-topic">
<div class="user-face"><a href="https://www.douban.com/people/10001/"><img class="pil" src="https://img1.doubanio.com/icon/u10001-1.jpg" alt="写字的人"></a></div>
<div class="article-main">
<div class="article-meta"><a href="https://www.douban.com/people/10001/" class="author-name">写字的人</a> 说：
<div class="topic-meta"><span class="create-time">2026-09-01 08:00:00</span> <span class="update-time">已编辑</span> <span class="ip-location">上海</span></div></div>
<div class="topic-content"><div class="rich-content topic-richtext">
<p data-align="left">第一段，先说结论。

第二段的第一行
第二段的第二行

* 要点一
* 要点二</p><ul><li class="unordered-list-item">列表一项</li></ul><p data-align="left">
最后一段。</p>
</div></div>
<div class="interest-tags"><a href="https://www.douban.com/search?q=%23x%23" class="interest-tag">#某个话题#</a></div>
<div class="topic-opts-bar"><div id="link-report_group"><span class="report">投诉</span></div></div>
<div class="sns-bar" id="sep"><div class="action-react"><a class="react-like react-btn"><span class="react-text">赞</span><span class="react-num">12</span></a></div></div>
</div></div>
<div id="comments" class="comment-list"><div class="comments-app-wrapper">
<div class="comments-app-popular-comments"><div class="comments-list-wrapper">
<div class="item comment-item" data-cid="2"><div class="comment-main"><div class="meta-header"><a href="https://www.douban.com/people/20002">读者乙</a><time datetime="2026-09-01 09:00:00">2026-09-01 09:00:00</time></div>
<div class="comment-content"><div class="markdown" style="font-size: 0px;"><p>说得对</p></div></div></div></div>
</div></div>
<div class="comments-app-all-comments"><span class="comments-app-section-title">全部回复：</span><div class="comments-list-wrapper">
<div class="item comment-item" data-cid="1"><div class="comment-main"><div class="meta-header"><a href="https://www.douban.com/people/20001">读者甲</a><time datetime="2026-09-01 08:30:00">2026-09-01 08:30:00</time></div>
<div class="comment-content"><div class="markdown" style="font-size: 0px;"><p>沙发</p></div></div></div></div>
<div class="item comment-item" data-cid="2"><div class="comment-main"><div class="meta-header"><a href="https://www.douban.com/people/20002">读者乙</a><time datetime="2026-09-01 09:00:00">2026-09-01 09:00:00</time></div>
<div class="comment-content"><div class="markdown" style="font-size: 0px;"><p>说得对</p></div></div></div></div>
</div></div></div></div>
</div>
<div class="aside"><div class="mod mod-usercard"><div class="content">关注此人</div></div><h2>12人赞</h2><ul class="people-list"><li><a href="https://www.douban.com/people/30003/">某人</a></li></ul></div>
</div></div></div></body></html>`;

test('豆瓣话题：只管 /topic/<id>/，小组帖子不套', () => {
	assert.equal(ruleFor('https://www.douban.com/topic/1000001/?_spm_id=abc&_dtcc=1')?.name, '豆瓣话题');
	assert.equal(ruleFor('https://www.douban.com/group/topic/123/'), null);
	assert.equal(ruleFor('https://www.douban.com/topic/'), null);
});

test('豆瓣话题：一个 <p> 里的 \\n 分段保住，侧栏、标签、投诉 / 赞那排不进来，回复按 data-cid 去重', () => {
	const { document } = parseHTML(doubanTopic);
	const article = extractArticle(document, 'https://www.douban.com/topic/1000001/?_spm_id=abc&_dtcc=1&_i=xyz', { withReplies: true });
	assert.equal(article.url, 'https://www.douban.com/topic/1000001/', '统计参数去掉');
	assert.equal(article.title, '慢慢来的三条办法');
	assert.equal(article.author, '写字的人');
	assert.equal(article.publishedAt, '2026-09-01 08:00:00');
	assert.equal(
		htmlToMarkdown(article.root),
		'第一段，先说结论。\n\n第二段的第一行  \n第二段的第二行\n\n* 要点一  \n* 要点二\n\n- 列表一项\n\n最后一段。\n\n' +
			'---\n\n## 回应\n\n> **读者乙** · 2026-09-01 09:00:00\n>\n> 说得对\n\n> **读者甲** · 2026-09-01 08:30:00\n>\n> 沙发',
	);
});

test('豆瓣配图：small 缩略图换成 l 档，头像和别的站不动', () => {
	assert.equal(
		upgradeDoubanImage('https://img3.doubanio.com/view/status/small/public/2b5a0eaefc3f853.webp'),
		'https://img3.doubanio.com/view/status/l/public/2b5a0eaefc3f853.webp',
	);
	assert.equal(upgradeDoubanImage('https://img3.doubanio.com/icon/up44602874-69.jpg'), 'https://img3.doubanio.com/icon/up44602874-69.jpg');
	assert.equal(upgradeDoubanImage('https://example.com/view/status/small/a.jpg'), 'https://example.com/view/status/small/a.jpg');
	assert.equal(upgradeDoubanImage('不是地址'), '不是地址');
});

test('小红书翻评论：弹了验证 / 登录框就一步都不做，原样说出来', async () => {
	const { document } = parseHTML(`<html><body><div class="note-scroller"><div class="comments-container">
<div class="total">共 428 条评论</div><div class="comment-item">一</div><div class="show-more">展开 5 条回复</div></div></div>
<div class="fe-captcha-app"><div class="r-captcha-modal"><div class="captcha-modal-title">请通过验证</div></div></div></body></html>`);
	let clicked = 0;
	document.querySelector('.show-more').addEventListener('click', () => {
		clicked += 1;
	});
	const note = await xhsExpandComments(document, { stepMs: 1 });
	assert.equal(clicked, 0);
	assert.equal(note, '评论加载了 1 / 428 条（点开楼中楼 0 次，小红书弹了验证，立刻停下）');
	assert.equal(await xhsExpandComments(parseHTML('<html><body></body></html>').document), '');
});
