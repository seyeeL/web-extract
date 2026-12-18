import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseHTML } from 'linkedom';

import { styledHtml } from '../src/node.js';
import { snapshotDocument } from '../src/snapshot.js';

const PAGE = `<!DOCTYPE html><html lang="zh-CN" class="theme-light" onclick="x()"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>样例文章 - 样例站</title>
<meta property="og:site_name" content="样例站">
<meta name="author" content="某某">
<meta property="article:published_time" content="2026-08-01">
<link rel="stylesheet" href="/css/site.css">
<link rel="stylesheet" href="/css/print.css" media="print">
<link rel="alternate stylesheet" href="/css/alt.css">
<style>.post .body p{line-height:1.8}.sidebar{width:300px}</style>
<style>.post .body p{line-height:1.8}.sidebar{width:300px}</style>
</head><body class="page">
<nav class="navbar"><a href="/">首页</a></nav>
<div id="layout" class="layout"><aside class="sidebar">侧栏</aside>
<main class="post" style="background:url(/img/bg.png)">
<article class="body">
<h1>样例文章</h1>
<p onmouseover="evil()">第一段正文，写得足够长，让默认规则认得出这是正文而不是导航。这里再多写几句凑够字数。</p>
<p>第二段正文，带<a href="javascript:alert(1)">坏链接</a>和<a href="/ref">站内链接</a>。同样多写几句，保证段落文字量够。</p>
<p><img src="data:image/gif;base64,R0lGOD" data-src="/img/a.jpg" alt="图"><svg aria-hidden="true"><use href="#icon-star"></use></svg></p>
<script>alert(1)</script>
</article>
</main></div>
<svg style="display:none"><symbol id="icon-star"><path d="M0 0"></path></symbol></svg>
</body></html>`;

const SHEETS = {
	'https://example.com/css/site.css': `@import url("parts/base.css");
.post .body p{color:#333}
.post .body a:hover{color:red}
.sidebar{float:left}
.unused-widget{display:none}
@font-face{font-family:Brand;src:url(../fonts/brand.woff2)}
@font-face{font-family:Nobody;src:url(../fonts/nobody.woff2)}
.post h1{font-family:Brand;background:url(../img/h.png)}
x{content:"</style><script>alert(1)</script>"}`,
	'https://example.com/css/parts/base.css': 'body.page{margin:0;background:url(bg2.png)}.never{a:b}',
	'https://example.com/css/print.css': '.post{color:black}',
	'https://example.com/css/alt.css': '.post{color:green}',
};

/** 假的 fetch：样式表按表给，图片给几个字节的 jpeg，字体允许跨域，别的 404。记下要过哪些地址。 */
function fakeFetch(log = []) {
	return async (url, init = {}) => {
		log.push({ url: String(url), referer: init.headers?.referer });
		const css = SHEETS[String(url)];
		if (css !== undefined) return new Response(css, { headers: { 'content-type': 'text/css' } });
		if (String(url).endsWith('.jpg')) return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'content-type': 'image/jpeg' } });
		if (String(url).endsWith('.gif')) return new Response('<html>blocked</html>', { headers: { 'content-type': 'text/html' } });
		// 字体服务器都允许跨域（像 Google Fonts），存下的页面留远程地址就能用
		if (String(url).endsWith('.woff2')) return new Response(new Uint8Array([0]), { headers: { 'access-control-allow-origin': '*' } });
		return new Response('nope', { status: 404 });
	};
}

test('只存正文：正文套回祖先骨架，站点 CSS 照旧命中', async () => {
	const { html, warnings } = await styledHtml(PAGE, 'https://example.com/post/1', { fetchImpl: fakeFetch(), articleOnly: true });
	assert.deepEqual(warnings, []);
	const { document } = parseHTML(html);
	// 骨架：body > #layout > main.post > article.body，侧栏、导航不在
	const article = document.querySelector('body.page > #layout > main.post > article.body');
	assert.ok(article, '正文的祖先一层层都在');
	assert.ok(!document.querySelector('.sidebar'));
	assert.ok(!document.querySelector('nav'));
	assert.equal(document.documentElement.getAttribute('lang'), 'zh-CN');
	assert.equal(document.documentElement.getAttribute('class'), 'theme-light');
	assert.equal(document.documentElement.getAttribute('onclick'), null);

	const css = document.querySelector('style').textContent;
	// 用到的留下，用不到的裁掉
	assert.match(css, /\.post \.body p\{color:#333\}/);
	assert.match(css, /\.post \.body a:hover\{color:red\}/, ':hover 规则按去掉 :hover 之后能不能命中算');
	assert.doesNotMatch(css, /\.sidebar|unused-widget|\.never/);
	// @import 展开，url() 按各自样式表的地址补全
	assert.match(css, /body\.page\{margin:0;background:url\(https:\/\/example\.com\/css\/parts\/bg2\.png\)\}/);
	assert.match(css, /url\(https:\/\/example\.com\/img\/h\.png\)/);
	// 字体只留被用到的，地址补全；字体服务器允许跨域，不转 base64
	assert.match(css, /font-family:Brand;src:url\(https:\/\/example\.com\/fonts\/brand\.woff2\)/);
	assert.doesNotMatch(css, /Nobody/);
	// 打印样式表、备选样式表不要；一模一样的内联样式表只留一份
	assert.doesNotMatch(css, /color:black|color:green/);
	assert.equal(css.match(/line-height:1\.8/g).length, 1);
	// </style 不能把 <style> 提前关掉
	assert.doesNotMatch(html, /<\/style><script>/);
	assert.equal(document.querySelectorAll('script').length, 0);
});

test('带样式 HTML：脚本、事件属性、javascript: 地址都不留，懒加载图换真地址，SVG 图标带上定义', async () => {
	const { html } = await styledHtml(PAGE, 'https://example.com/post/1', { fetchImpl: fakeFetch() });
	const { document } = parseHTML(html);
	assert.doesNotMatch(html, /onmouseover|evil\(\)|javascript:/);
	assert.match(html, /Content-Security-Policy" content="script-src 'none'/);
	assert.equal(document.querySelector('article img').getAttribute('src'), 'https://example.com/img/a.jpg');
	assert.equal(document.querySelector('a[href="https://example.com/ref"]').textContent, '站内链接');
	assert.equal(document.querySelector('main').getAttribute('style'), 'background:url(https://example.com/img/bg.png)');
	// 图标 <svg> 留着（带 aria-hidden 也留），sprite 里被引用的那个 symbol 一起带上
	assert.ok(document.querySelector('article svg use'));
	assert.ok(document.querySelector('symbol#icon-star'));
	// 元信息
	assert.match(html, /<link rel="canonical" href="https:\/\/example\.com\/post\/1">/);
	assert.match(html, /<meta name="author" content="某某">/);
	assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
	assert.match(html, /<meta name="referrer" content="no-referrer">/);
});

test('只存正文：出处那行放在正文容器里；正文自带标题就不再加标题', async () => {
	const { html } = await styledHtml(PAGE, 'https://example.com/post/1', { fetchImpl: fakeFetch(), articleOnly: true });
	const { document } = parseHTML(html);
	const meta = document.querySelector('article.body > .web-extract-meta');
	assert.ok(meta, '出处是正文容器的第一个孩子');
	assert.equal(meta.querySelector('h1'), null, '正文里已经有 <h1>样例文章</h1>');
	assert.match(meta.textContent, /某某 · 2026-08-01 · 样例站/);
});

test('带样式 HTML：样式表抓不到记 warning，不拖垮整次；页面里读到过 cssRules 的拿来兜底', async () => {
	const snap = snapshotDocument(parseHTML(PAGE).document, 'https://example.com/post/1');
	assert.deepEqual(snap.sheets.map((s) => s.href ?? 'inline'), [
		'https://example.com/css/site.css',
		'https://example.com/css/print.css',
		'inline',
		'inline',
	]);
	const { html, warnings } = await styledHtml(PAGE, 'https://example.com/post/1', {
		fetchImpl: async () => new Response('', { status: 500 }),
	});
	assert.ok(warnings.some((w) => /site\.css 没抓到（HTTP 500）/.test(w)));
	assert.match(html, /line-height:1\.8/, '内联样式表不用抓');
});

test('带样式 HTML：<style> 文字后面又被 insertRule 塞了规则（X 的 react-native-web），塞的那些也收', () => {
	const { document } = parseHTML(`<html><head>
<style id="react-native-stylesheet">.r-shell{display:flex}</style>
<style>.plain{color:red}</style>
</head><body><div class="r-shell r-late">正文</div></body></html>`);
	const [grown, plain] = document.querySelectorAll('style');
	// linkedom 不跑 insertRule：直接把「页面上读到的 cssRules」换成比文字多两条的样子
	Object.defineProperty(grown, 'sheet', {
		value: { cssRules: [{ cssText: '.r-shell { display: flex; }' }, { cssText: '.r-late { margin-top: 28px; }' }] },
	});
	Object.defineProperty(plain, 'sheet', { value: { cssRules: [{ cssText: '.plain { color: red; }' }] } });
	// 浏览器里拿文字另建一张样式表数规则；这里按右花括号数
	document.defaultView.CSSStyleSheet = class {
		replaceSync(text) {
			this.cssRules = text.match(/\}/g) ?? [];
		}
	};
	const snap = snapshotDocument(document, 'https://example.com/post/1');
	assert.deepEqual(snap.sheets.map((s) => s.text), [
		'.r-shell{display:flex}',
		'.r-shell { display: flex; }\n.r-late { margin-top: 28px; }',
		'.plain{color:red}',
	], '文字照收，紧跟着补一份 cssRules；没多出规则的不重复收');
});

test('带样式 HTML：--assets 把图片存到本地、用相对路径引用；不是图片的不存', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'web-extract-assets-'));
	try {
		const log = [];
		const page = PAGE.replace('</article>', '<p><img src="/img/blocked.gif"></p></article>');
		const { html, warnings, stats } = await styledHtml(page, 'https://example.com/post/1', {
			fetchImpl: fakeFetch(log),
			assetsDir: join(dir, 'files'),
			assetsHref: 'files',
		});
		const { document } = parseHTML(html);
		const [first, second] = Array.from(document.querySelectorAll('article img')).map((img) => img.getAttribute('src'));
		assert.match(first, /^files\/[0-9a-f]{16}\.jpg$/);
		assert.equal(second, 'https://example.com/img/blocked.gif', '防盗链回的 HTML 不当图片存，留远程地址');
		assert.equal(stats.saved, 1);
		assert.ok(warnings.some((w) => /blocked\.gif 没存下来（不是图片/.test(w)));
		assert.deepEqual(readdirSync(join(dir, 'files')), [first.slice('files/'.length)]);
		// 图片按原页面的身份去要
		assert.equal(log.find((e) => e.url.endsWith('a.jpg')).referer, 'https://example.com/post/1');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('带样式 HTML：没有可存的图就不建目录', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'web-extract-assets-'));
	try {
		const page = PAGE.replace(/<p><img[^>]*>/, '<p>');
		await styledHtml(page, 'https://example.com/post/1', { fetchImpl: fakeFetch(), assetsDir: join(dir, 'files') });
		assert.equal(existsSync(join(dir, 'files')), false);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('只存正文：正文是整个 <body> 时不套第二层 body；祖先是 <form> 换成 <div> 不连正文一起删', async () => {
	const bare = '<!DOCTYPE html><html><head><title>短</title></head><body class="b"><span>就几个字</span></body></html>';
	const { html } = await styledHtml(bare, 'https://example.com/x', { fetchImpl: fakeFetch(), articleOnly: true });
	assert.equal(html.match(/<body/g).length, 1);
	assert.match(html, /<body[^>]* class="b"/);

	const aspnet = PAGE.replace('<div id="layout" class="layout">', '<form id="aspnetForm" action="/x"><div id="layout" class="layout">').replace('</main></div>', '</main></div></form>');
	const { html: out } = await styledHtml(aspnet, 'https://example.com/post/1', { fetchImpl: fakeFetch(), articleOnly: true });
	const { document } = parseHTML(out);
	assert.ok(!document.querySelector('form'));
	assert.ok(document.querySelector('div#aspnetForm > #layout article.body p'));
});

test('整页存（默认）：导航、侧栏都在，广告删掉，表单留着但去掉提交地址', async () => {
	const page = PAGE
		.replace('<aside class="sidebar">侧栏</aside>', '<aside class="sidebar">侧栏<div class="ad-slot">买它</div><ins class="adsbygoogle" data-ad-client="ca-pub-1"></ins></aside><form action="/search" method="get"><input name="q"></form><div class="header-download">下载客户端</div>');
	const { html } = await styledHtml(page, 'https://example.com/post/1', { fetchImpl: fakeFetch() });
	const { document } = parseHTML(html);
	assert.ok(document.querySelector('nav.navbar'), '导航留着');
	assert.match(document.querySelector('aside.sidebar').textContent, /侧栏/);
	assert.ok(!document.querySelector('.ad-slot'));
	assert.ok(!document.querySelector('ins'));
	assert.doesNotMatch(html, /买它/);
	assert.ok(document.querySelector('.header-download'), 'download 里的 ad 不是整词，不算广告');
	const form = document.querySelector('form');
	assert.ok(form && form.querySelector('input[name="q"]'));
	assert.equal(form.getAttribute('action'), null);
	assert.match(html, /form-action 'none'/);
	// 侧栏在页面上，它的样式也留着；脚本照样删干净
	assert.match(document.querySelector('style').textContent, /\.sidebar\{float:left\}/);
	assert.ok(!document.querySelector('script'));
	assert.doesNotMatch(html, /onmouseover|javascript:/);
	// 整页存不补出处那行，也不加只存正文时的修正样式
	assert.ok(!document.querySelector('.web-extract-meta'));
	assert.doesNotMatch(html, /data-web-extract-chain/);
});

test('整页存：浏览器里 display:none 的元素删掉，<svg> 里的不碰', async () => {
	const { document } = parseHTML(PAGE.replace('<aside class="sidebar">侧栏</aside>', '<aside class="sidebar">侧栏<div class="login-modal">登录框</div></aside>'));
	// linkedom 没有计算样式，这里装一个：登录框和图标 sprite 都是 display:none
	Object.defineProperty(document, 'defaultView', {
		value: {
			getComputedStyle: (el) => ({
				display: /login-modal/.test(el.getAttribute('class') ?? '') || el.getAttribute('style') === 'display:none' ? 'none' : 'block',
			}),
		},
	});
	const snap = snapshotDocument(document, 'https://example.com/post/1');
	assert.doesNotMatch(snap.body, /登录框/);
	assert.match(snap.body, /<symbol id="icon-star">/, 'sprite 在 <svg> 里，不按 display:none 删');
});

test('整页存：站点广告位（豆瓣的 dale_）删掉；规则的 prepare 也跑（豆瓣配图从 JSON 造出来）', async () => {
	const page = `<!DOCTYPE html><html><head><title>王逅逅的广播</title></head><body>
<div id="dale_update_top_right">广告</div>
<div class="new-status from-detail"><div class="status-item"><div class="mod"><div class="bd sns"><div class="status-saying"><blockquote><p>正文</p></blockquote>
<div class="attachments-saying"><script>var photos = [{"image":{"large":{"url":"https://img3.doubanio.com/view/status/l/public/x.jpg"}}}];</script></div>
</div></div></div></div></div></body></html>`;
	const { html } = await styledHtml(page, 'https://www.douban.com/people/a/status/1/', { fetchImpl: fakeFetch() });
	assert.doesNotMatch(html, /dale_|广告/);
	assert.match(html, /<img [^>]*src="https:\/\/img3\.doubanio\.com\/view\/status\/l\/public\/x\.jpg"/);
	// 豆瓣别的页面（电影条目）一样去广告
	const movie = await styledHtml('<html><body><div id="dale_movie_subject_top_right">广告</div><div id="info">导演</div></body></html>', 'https://movie.douban.com/subject/1/', { fetchImpl: fakeFetch() });
	assert.doesNotMatch(movie.html, /广告/);
	assert.match(movie.html, /导演/);
});

test('整页存：调用方按域名给的 CSS（siteStyles）排在站点样式后面，别的站不加', async () => {
	const page = '<html><head><style>.left-sm{text-align:start}</style></head><body><div class="row"><div id="total-logged-time" class="col-sm-10 left-sm">2 hrs</div></div></body></html>';
	const siteStyles = [{ hosts: ['wakatime.com'], css: '#total-logged-time{text-align:center!important}' }];
	const { html } = await styledHtml(page, 'https://wakatime.com/dashboard/day?date=2026-10-27', { fetchImpl: fakeFetch(), siteStyles });
	const { document } = parseHTML(html);
	const styles = Array.from(document.querySelectorAll('head style'), (el) => el.textContent);
	assert.equal(styles.at(-1), siteStyles[0].css);
	assert.ok(styles.findIndex((css) => css.includes('.left-sm')) < styles.length - 1);
	const other = await styledHtml(page, 'https://example.com/', { fetchImpl: fakeFetch(), siteStyles });
	assert.doesNotMatch(other.html, /text-align:center/);
	// 不给就不加
	const plain = await styledHtml(page, 'https://wakatime.com/dashboard/day', { fetchImpl: fakeFetch() });
	assert.doesNotMatch(plain.html, /text-align:center/);
});

test('整页存：<iframe> 换成一样大的空块，版面不塌；广告位里的 iframe 跟着广告一起删', async () => {
	const page = '<html><body><div class="hero"><div class="login"><iframe src="https://accounts.example.com/login" width="300" height="320" class="lf"></iframe></div></div><div class="ad-box"><iframe src="https://ads.example.com/x"></iframe></div></body></html>';
	const { html } = await styledHtml(page, 'https://example.com/', { fetchImpl: fakeFetch() });
	const { document } = parseHTML(html);
	assert.ok(!document.querySelector('iframe'));
	const box = document.querySelector('.login > div[data-web-extract-frame]');
	assert.ok(box);
	assert.equal(box.getAttribute('class'), 'lf');
	assert.match(box.getAttribute('style'), /width:300px;height:320px/);
	assert.equal(document.querySelectorAll('[data-web-extract-frame]').length, 1);
});

test('--assets：CSS 和行内 style 里的背景图也存到本地，字体不存', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'web-extract-assets-'));
	try {
		const page = '<html><head><style>.logo{background:url(/img/logo.jpg)}@font-face{font-family:F;src:url(/f.woff2)}.logo{font-family:F}</style></head><body><div class="logo" style="background-image:url(/img/hero.jpg)">豆瓣</div></body></html>';
		const log = [];
		const { html, stats } = await styledHtml(page, 'https://example.com/', {
			fetchImpl: fakeFetch(log),
			assetsDir: join(dir, 'files'),
			assetsHref: 'files',
		});
		assert.equal(stats.saved, 2);
		assert.match(html, /\.logo\{background:url\(files\/[0-9a-f]{16}\.jpg\)\}/);
		assert.match(html, /style="background-image:url\(files\/[0-9a-f]{16}\.jpg\)"/);
		// 字体不存进图片目录；字体服务器允许跨域，留远程地址
		assert.match(html, /url\(https:\/\/example\.com\/f\.woff2\)/);
		assert.ok(readdirSync(join(dir, 'files')).every((name) => name.endsWith('.jpg')));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('embedImages：图片塞进 HTML 当 data: URI，不落盘；不是图片的照样留远程地址', async () => {
	const page = PAGE.replace('</article>', '<p><img src="/img/blocked.gif"></p></article>')
		.replace('<style>.post', '<style>.logo{background:url(/img/logo.jpg)}.post');
	const { html, stats } = await styledHtml(page.replace('<main', '<div class="logo"></div><main'), 'https://example.com/post/1', {
		fetchImpl: fakeFetch(),
		embedImages: true,
	});
	const { document } = parseHTML(html);
	const srcs = Array.from(document.querySelectorAll('article img')).map((img) => img.getAttribute('src'));
	assert.equal(srcs[0], 'data:image/jpeg;base64,/9j/');
	assert.equal(srcs[1], 'https://example.com/img/blocked.gif');
	assert.match(html, /\.logo\{background:url\(data:image\/jpeg;base64,\/9j\/\)\}/);
	assert.equal(stats.saved, 2);
});

test('uploadImage：图片传到图床，HTML 里换成图床地址；传失败的留远程地址', async () => {
	const page = PAGE.replace('</article>', '<p><img src="/img/b.jpg" srcset="/img/b.jpg 1x, /img/b2.jpg 2x"></p></article>');
	const seen = [];
	const { html, stats, warnings } = await styledHtml(page, 'https://example.com/post/1', {
		fetchImpl: fakeFetch(),
		uploadImage: async (bytes, { mime, ext, url }) => {
			seen.push({ mime, ext, url, size: bytes.byteLength });
			if (url.endsWith('/b.jpg')) throw new Error('图床满了');
			return `https://img.example.com/${seen.length}.${ext}`;
		},
	});
	const { document } = parseHTML(html);
	const imgs = Array.from(document.querySelectorAll('article img'));
	assert.equal(imgs[0].getAttribute('src'), 'https://img.example.com/1.jpg');
	assert.equal(imgs[1].getAttribute('src'), 'https://example.com/img/b.jpg');
	assert.ok(imgs[1].getAttribute('srcset'), '没传成的那张 srcset 留着');
	assert.deepEqual(seen[0], { mime: 'image/jpeg', ext: 'jpg', url: 'https://example.com/img/a.jpg', size: 3 });
	assert.ok(warnings.some((w) => /b\.jpg 没存下来（图床满了）/.test(w)));
	assert.equal(stats.saved, seen.length - 1);
});

// 小红书笔记的图片轮播：Swiper loop 模式，首尾各有复制品，当前停在第一张
const XHS_PAGE = `<!DOCTYPE html><html><head><title>女生多练支撑类动作 - 小红书</title></head><body>
<div id="noteContainer"><div class="media-container"><div class="xhs-slider-container"><div id="copy-img-guide"></div>
<div class="swiper note-slider"><div class="swiper-wrapper" style="transition-duration: 0ms; transform: translate3d(-443px, 0px, 0px);">
<div class="swiper-slide swiper-slide-duplicate" data-swiper-slide-index="2"><img src="https://ci.xhscdn.com/c.webp"></div>
<div class="swiper-slide swiper-slide-active" data-swiper-slide-index="0"><img src="https://ci.xhscdn.com/a.webp" loading="eager"></div>
<div class="swiper-slide" data-swiper-slide-index="1"><img src="https://ci.xhscdn.com/b.webp" loading="lazy"></div>
<div class="swiper-slide swiper-slide-duplicate-prev" data-swiper-slide-index="2"><img src="https://ci.xhscdn.com/c.webp" loading="lazy"></div>
<div class="swiper-slide swiper-slide-duplicate swiper-slide-duplicate-active" data-swiper-slide-index="0"><img src="https://ci.xhscdn.com/a.webp"></div>
</div></div>
<div class="fraction">1/3</div><div class="arrow-controller left"></div><div class="arrow-controller right"></div>
<div class="slider-pagination-container"><div class="dot"></div></div>
</div></div>
<div class="note-scroller"><div id="detail-title">女生多练支撑类动作</div><div id="detail-desc">很多女生由于上肢力量弱，所以比较抗拒上肢训练，特别是闭链的支撑类动作。</div>
<div class="comments-container"><div class="total">共 2 条评论</div><div class="comment-item">评论一</div><div class="comment-item">评论二</div></div></div></div>
<div><div class="reds-modal login-modal"><div class="login-container">登录后推荐更懂你的笔记</div></div></div>
</body></html>`;

test('图片轮播换成纯 CSS 的：去掉复制品按原顺序排，每张带左右箭头、页码、圆点；站点自己的控件删掉', async () => {
	const snap = snapshotDocument(parseHTML(XHS_PAGE).document, 'https://www.xiaohongshu.com/explore/69b8dd39000000001e00dde9');
	const { document } = parseHTML(`<html>${snap.body}</html>`);
	const box = document.querySelector('.swiper');
	assert.ok(box.classList.contains('web-extract-carousel'));
	const slides = Array.from(box.querySelectorAll('.swiper-wrapper > *'));
	assert.deepEqual(slides.map((s) => s.querySelector('img').getAttribute('src').slice(-6)), ['a.webp', 'b.webp', 'c.webp']);
	assert.ok(slides.every((s) => s.classList.contains('web-extract-carousel-slide')));
	assert.equal(box.querySelector('.swiper-wrapper').getAttribute('style'), null, 'transform 去掉');
	assert.equal(box.querySelectorAll('img[loading]').length, 0, '藏起来的几张不懒加载');

	const radios = Array.from(box.querySelectorAll(':scope > input[type="radio"]'));
	assert.deepEqual(radios.map((r) => r.id), ['web-extract-c1-1', 'web-extract-c1-2', 'web-extract-c1-3']);
	assert.deepEqual(radios.map((r) => r.hasAttribute('checked')), [true, false, false]);
	assert.ok(radios.every((r) => r.getAttribute('name') === 'web-extract-c1'));

	// 第一张没有「上一张」，最后一张没有「下一张」
	assert.equal(slides[0].querySelector('.web-extract-carousel-prev'), null);
	assert.equal(slides[0].querySelector('.web-extract-carousel-next').getAttribute('for'), 'web-extract-c1-2');
	assert.equal(slides[1].querySelector('.web-extract-carousel-prev').getAttribute('for'), 'web-extract-c1-1');
	assert.equal(slides[2].querySelector('.web-extract-carousel-next'), null);
	assert.equal(slides[1].querySelector('.web-extract-carousel-count').textContent, '2/3');
	assert.deepEqual(
		Array.from(slides[1].querySelectorAll('.web-extract-carousel-dots label')).map((l) => `${l.getAttribute('for')}${l.getAttribute('class') === 'on' ? '*' : ''}`),
		['web-extract-c1-1', 'web-extract-c1-2*', 'web-extract-c1-3'],
	);

	// 小红书自己的页码、箭头、圆点、登录框都不要；评论原样留着
	for (const sel of ['.fraction', '.arrow-controller', '.slider-pagination-container', '#copy-img-guide', '.login-modal']) {
		assert.equal(document.querySelector(sel), null, sel);
	}
	assert.equal(document.querySelectorAll('.comment-item').length, 2);

	// Node 那边按张数补规则：第 k 个 radio 没选中，第 k 张藏起来
	const { html } = await styledHtml(XHS_PAGE, 'https://www.xiaohongshu.com/explore/69b8dd39000000001e00dde9', { fetchImpl: fakeFetch() });
	assert.match(html, /\.web-extract-carousel>\.web-extract-carousel-radio:nth-of-type\(3\):not\(:checked\)~\.web-extract-carousel-track>\.web-extract-carousel-slide:nth-child\(3\),/);
	assert.doesNotMatch(html, /nth-of-type\(4\)/);
	assert.doesNotMatch(html, /<script/i);
});

// 微信公众号贴图页：自定义 Vue 轮播（.share_media > flex 轨道 > .swiper_item），
// 稍远的图 <img> 挂 display:none，更远的只有 .swiper_item[data-src]
const WX_IMG_PAGE = `<!DOCTYPE html><html><head><title>AI 旅行规划神器</title></head><body class="page_share_img">
<div id="img_swiper_placeholder" aria-hidden="true" style="visibility:hidden"><div class="share_media"><div class="swiper_item"><div class="swiper_item_img"><img src="https://mmbiz.qpic.cn/1.webp"></div></div></div></div>
<div id="page_top_area"><div class="share_media_swiper_wrp"><div class="share_media_swiper"><div class="share_media" style="height:800px">
<div style="width:100%;height:100%;display:flex;transform:translate3d(-600px,0px,0px);transition:transform 0.3s">
<div class="swiper_item" data-src="https://mmbiz.qpic.cn/1.png"><div class="swiper_item_img"><img src="https://mmbiz.qpic.cn/1.webp" style="width:100%"></div></div>
<div class="swiper_item" data-src="https://mmbiz.qpic.cn/2.png"><div class="swiper_item_img"><img src="https://mmbiz.qpic.cn/2.webp" style="width:100%;display:none"></div></div>
<div class="swiper_item" data-src="https://mmbiz.qpic.cn/3.png"><div class="swiper_item_img"></div></div>
</div></div></div>
<div class="swiper_indicator_wrp_pc"><ol class="swiper_indicator_list_pc">
<li class="swiper_indicator_item_pc">1</li>
<li class="swiper_indicator_item_pc swiper_indicator_item_pc_current">2</li>
<li class="swiper_indicator_item_pc">3</li>
</ol></div>
<div class="swiper_switch_pc"><button>prev</button><button>next</button></div>
</div></div>
<div id="js_content"><div id="js_image_content"><p id="js_image_desc" class="share_notice">开源旅行规划工具。</p></div></div>
<span id="js_wx_follow_nickname">GitHub宝典</span>
</body></html>`;

test('公众号贴图页轮播换成纯 CSS 的：补齐隐藏和未渲染的图，箭头放外框两侧不压图，保留当前页与可点缩略图栏', async () => {
	const url = 'https://mp.weixin.qq.com/s/test-img-post';
	const snap = snapshotDocument(parseHTML(WX_IMG_PAGE).document, url);
	const { document } = parseHTML(`<html>${snap.body}</html>`);
	const box = document.querySelector('#page_top_area .share_media_swiper_wrp');
	assert.ok(box.classList.contains('web-extract-carousel'));
	const track = box.querySelector('.web-extract-carousel-track');
	assert.ok(track);
	assert.doesNotMatch(track.getAttribute('style') ?? '', /transform|transition/i, 'transform 和 transition 去掉');

	const slides = Array.from(track.children);
	assert.equal(slides.length, 3);
	assert.ok(slides.every((s) => s.classList.contains('web-extract-carousel-slide')));
	assert.deepEqual(
		slides.map((s) => s.querySelector('img')?.getAttribute('src')),
		['https://mmbiz.qpic.cn/1.webp', 'https://mmbiz.qpic.cn/2.webp', 'https://mmbiz.qpic.cn/3.png'],
	);
	assert.doesNotMatch(slides[1].querySelector('img').getAttribute('style') ?? '', /display\s*:\s*none/i);

	// 当前页从原站 .swiper_indicator_item_pc_current 读出来：第 2 张选中
	const radios = Array.from(box.querySelectorAll(':scope > input[type="radio"]'));
	assert.deepEqual(radios.map((r) => r.hasAttribute('checked')), [false, true, false]);

	// 左右箭头放在外层 .share_media_swiper 的 controls 里（不压在图片上）
	const navs = Array.from(box.querySelectorAll('.share_media_swiper > .web-extract-carousel-controls > .web-extract-carousel-nav'));
	assert.equal(navs.length, 3);
	assert.equal(navs[0].querySelector('.web-extract-carousel-prev'), null);
	assert.equal(navs[0].querySelector('.web-extract-carousel-next').getAttribute('for'), 'web-extract-c1-2');
	assert.equal(navs[1].querySelector('.web-extract-carousel-prev').getAttribute('for'), 'web-extract-c1-1');
	assert.equal(navs[2].querySelector('.web-extract-carousel-next'), null);

	// 底部 PC 缩略图栏留着并改成可点击 label，不再往图上叠页码和圆点；原站 JS 箭头删掉
	const thumbs = Array.from(box.querySelectorAll('.swiper_indicator_item_pc > label.web-extract-carousel-thumb'));
	assert.deepEqual(thumbs.map((l) => l.getAttribute('for')), ['web-extract-c1-1', 'web-extract-c1-2', 'web-extract-c1-3']);
	assert.equal(box.querySelector('.swiper_indicator_item_pc_current'), null, '静态高亮类名去掉，改由 :checked 控');
	assert.equal(box.querySelector('.web-extract-carousel-count'), null);
	assert.equal(box.querySelector('.web-extract-carousel-dots'), null);
	assert.equal(document.querySelector('.swiper_switch_pc'), null);
	assert.equal(document.querySelector('#img_swiper_placeholder .web-extract-carousel'), null);

	const { html } = await styledHtml(WX_IMG_PAGE, url, { fetchImpl: fakeFetch() });
	assert.match(html, /\.web-extract-carousel>\.web-extract-carousel-radio:nth-of-type\(3\):not\(:checked\)~\* \.web-extract-carousel-track>\.web-extract-carousel-slide:nth-child\(3\)\{display:none!important\}/);
	assert.match(html, /\.web-extract-carousel>\.web-extract-carousel-radio:nth-of-type\(3\):not\(:checked\)~\* \.web-extract-carousel-controls>\.web-extract-carousel-nav:nth-child\(3\)\{display:none!important\}/);
	assert.match(html, /\.web-extract-carousel>\.web-extract-carousel-radio:nth-of-type\(3\):checked~\.swiper_indicator_wrp_pc \.swiper_indicator_item_pc:nth-child\(3\):after/);
	assert.doesNotMatch(html, /nth-of-type\(4\)/);

	// --article 模式（没有外框和缩略图栏）退回图片内轮播和圆点，仍保留全部图片
	const articleSnap = snapshotDocument(parseHTML(WX_IMG_PAGE).document, url, { articleOnly: true });
	const { document: artDoc } = parseHTML(`<html>${articleSnap.body}</html>`);
	assert.equal(artDoc.querySelectorAll('.web-extract-carousel-slide img').length, 3);
	assert.equal(artDoc.querySelectorAll('.web-extract-carousel-radio').length, 3);
	assert.equal(artDoc.querySelectorAll('.web-extract-carousel-count').length, 3);
});

test('图片轮播：只有一张就不加控件，也不补轮播样式', async () => {
	const one = XHS_PAGE.replace(/<div class="swiper-slide swiper-slide-duplicate[^"]*"[^>]*>.*?<\/div>\n?/g, '')
		.replace(/<div class="swiper-slide" data-swiper-slide-index="1">.*?<\/div>\n/, '')
		.replace(/<div class="swiper-slide swiper-slide-duplicate-prev"[^>]*>.*?<\/div>\n/, '');
	const { html } = await styledHtml(one, 'https://www.xiaohongshu.com/explore/1', { fetchImpl: fakeFetch() });
	const { document } = parseHTML(html);
	assert.equal(document.querySelectorAll('.swiper-slide').length, 1);
	assert.equal(document.querySelector('input[type="radio"]'), null);
	assert.doesNotMatch(html, /web-extract-carousel/);
});

test('styled-core.js 不碰 Node：只 import 同目录文件；不给 parseDocument 就报错；没有 Buffer 时 base64 照样对', async () => {
	const { readFileSync } = await import('node:fs');
	const source = readFileSync(new URL('../src/styled-core.js', import.meta.url), 'utf8');
	const imports = Array.from(source.matchAll(/^import .* from '([^']+)';$/gm), (m) => m[1]);
	assert.ok(imports.length > 0 && imports.every((spec) => spec.startsWith('./')), imports.join(' '));

	const core = await import('../src/styled-core.js');
	const snap = snapshotDocument(parseHTML(PAGE).document, 'https://example.com/post/1');
	await assert.rejects(core.buildStyledHtml(snap, { fetchImpl: fakeFetch() }), /parseDocument/);

	const saved = globalThis.Buffer;
	globalThis.Buffer = undefined;
	try {
		const store = core.embedStore();
		assert.equal(store.put(new Uint8Array([0xff, 0xd8, 0xff]), { mime: 'image/jpeg' }), 'data:image/jpeg;base64,/9j/');
	} finally {
		globalThis.Buffer = saved;
	}
});

test('图片上的 crossorigin 去掉：转存到没配 CORS 的图床后，带着它浏览器就拒收', async () => {
	const page = PAGE.replace('</article>', '<p><img src="/img/b.jpg" crossorigin="anonymous"><video src="/v.mp4" crossorigin></video></p></article>');
	const { html } = await styledHtml(page, 'https://example.com/post/1', {
		fetchImpl: fakeFetch(),
		uploadImage: async (bytes, { ext }) => `https://my-bucket.oss-cn-shenzhen.aliyuncs.com/x.${ext}`,
	});
	assert.doesNotMatch(html, /crossorigin/i);
	assert.match(html, /<img src="https:\/\/my-bucket\.oss-cn-shenzhen\.aliyuncs\.com\/x\.jpg">/);
});

test('页面有 <base href> 时样式表、图片的相对地址按它补（知识星球是 <base href="/">）', () => {
	const page = `<!doctype html><html><head><base href="/"><link rel="stylesheet" href="styles-ABC.css"></head>
<body><article><h1>标题</h1><p>正文正文正文正文正文正文正文正文正文正文正文正文。</p><img src="assets/a.png"></article></body></html>`;
	const snap = snapshotDocument(parseHTML(page).document, 'https://wx.zsxq.com/group/1/topic/2');
	assert.equal(snap.sheets[0].href, 'https://wx.zsxq.com/styles-ABC.css');
	assert.match(snap.body, /src="https:\/\/wx\.zsxq\.com\/assets\/a\.png"/);
});

test('embedImages：CSS 里引用不止一次的图只塞一份，放进 :root 变量，各处用 var()', async () => {
	const page = '<html><head><style>.a{background:url(/img/sprite.jpg) 0 0}.b{background-image:url(/img/sprite.jpg)}.c{background:url(/img/one.jpg)}</style></head>'
		+ '<body><div class="a"></div><div class="b"></div><div class="c" style="background:url(/img/sprite.jpg)"></div></body></html>';
	const { html } = await styledHtml(page, 'https://example.com/', { fetchImpl: fakeFetch(), embedImages: true });
	assert.equal(html.match(/data:image\/jpeg;base64,\/9j\//g).length, 2);
	assert.match(html, /<style>:root\{--web-extract-img-1:url\("data:image\/jpeg;base64,\/9j\/"\)\}<\/style>\n<style>\.a\{/);
	assert.match(html, /\.a\{background:var\(--web-extract-img-1\) 0 0\}/);
	assert.match(html, /\.b\{background-image:var\(--web-extract-img-1\)\}/);
	assert.match(html, /\.c\{background:url\(data:image\/jpeg;base64,\/9j\/\)\}/);
	assert.match(html, /style="background:var\(--web-extract-img-1\)"/);
});

test('字体服务器不让跨域用的，字体塞进 CSS（只挑一种格式）；回 Access-Control-Allow-Origin: * 的留远程地址', async () => {
	const page = `<html><head><style>
@font-face{font-family:Icons;src:url(/fonts/icons.eot?v=1);src:url(/fonts/icons.eot?#iefix) format("embedded-opentype"),url(/fonts/icons.woff2?v=1) format("woff2"),url(/fonts/icons.woff) format("woff")}
@font-face{font-family:Open;src:url(https://fonts.example.net/open.woff2) format("woff2")}
@font-face{font-family:Gone;src:url(/fonts/gone.woff2)}
.fa{font-family:Icons}body{font-family:Open,Gone}</style></head><body><i class="fa">x</i>正文</body></html>`;
	const log = [];
	const fetchImpl = async (url) => {
		log.push(String(url));
		if (String(url).includes('icons.woff2')) return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'font/woff2' } });
		if (String(url).includes('open.woff2')) return new Response(new Uint8Array([4]), { headers: { 'access-control-allow-origin': '*' } });
		return new Response('nope', { status: 404 });
	};
	const { html, warnings, stats } = await styledHtml(page, 'https://example.com/', { fetchImpl });
	assert.match(html, /@font-face\{font-family:Icons;src:url\(data:font\/woff2;base64,AQID\) format\("woff2"\)\}/);
	assert.doesNotMatch(html, /icons\.(eot|woff\b)/);
	assert.match(html, /url\(https:\/\/fonts\.example\.net\/open\.woff2\)/);
	assert.match(html, /url\(https:\/\/example\.com\/fonts\/gone\.woff2\)/);
	assert.ok(warnings.some((w) => w.includes('gone.woff2') && w.includes('HTTP 404')));
	assert.equal(stats.fonts, 1);
	assert.ok(!log.some((url) => url.includes('.eot') || url.endsWith('icons.woff')));
});

test('整页存的标题用原页面的 <title>（og:title 整站一句的也不受影响）；只存正文、规则点名了标题的照旧', () => {
	const page = `<!DOCTYPE html><html><head><title>2026-10-27 - WakaTime</title>
<meta property="og:title" content="WakaTime - Dashboards for developers"><meta property="og:site_name" content="WakaTime"></head>
<body><div id="total-logged-time">2 hrs 15 mins on Tue Oct 27th 2026</div><article><p>${'正文'.repeat(80)}</p></article></body></html>`;
	const url = 'https://wakatime.com/dashboard/day?date=2026-10-27';
	assert.equal(snapshotDocument(parseHTML(page).document, url).title, '2026-10-27 - WakaTime');
	assert.equal(snapshotDocument(parseHTML(page).document, url, { articleOnly: true }).title, 'WakaTime - Dashboards for developers');
	// <title> 空的退回提取出来的标题
	assert.equal(snapshotDocument(parseHTML(page.replace('2026-10-27 - WakaTime', ' ')).document, url).title, 'WakaTime - Dashboards for developers');
	// 小红书规则点名了 #detail-title，不用带「 - 小红书」的 <title>
	assert.equal(snapshotDocument(parseHTML(XHS_PAGE).document, 'https://www.xiaohongshu.com/explore/69b8dd39000000001e00dde9').title, '女生多练支撑类动作');
});
