import assert from 'node:assert/strict'
import { test } from 'node:test'
import config from '../site.config.mjs'
import { buildTaxonomy, parsePost, taxonomyRoute } from '../scripts/content.mjs'
import { renderArticle, renderMarkdown } from '../scripts/markdown.mjs'
import { createTemplates } from '../scripts/templates.mjs'
import { extractSnippet, matchRanges } from '../public/assets/search.js'

test('search highlights use original text offsets after Unicode normalization', () => {
  const text = '① ﬃ ㍿ Ｃafe\u0301 😀 𝒜 ㄱㅏ 搜索目标'
  const matched = query => matchRanges(text, query).map(([start, end]) => text.slice(start, end))
  assert.deepEqual(matched('ffi 株式会社 CAFÉ a 가 搜索目标'), ['ﬃ', '㍿', 'Ｃafe\u0301', '𝒜', 'ㄱㅏ', '搜索目标'])
  assert.deepEqual(matched(''), [])
  const snippet = extractSnippet(`${'ﬃ'.repeat(80)}😀 搜索目标 后文`, '搜索目标', 3, 2)
  assert.equal(snippet, '…😀 搜索目标 后…')
  assert.deepEqual(matchRanges(snippet, '搜索目标'), [[4, 8]])
  assert.ok(extractSnippet('前文 ' + '甲'.repeat(120), '甲'.repeat(120), 8, 14).includes('甲'.repeat(120)))
})

test('article formulas render at build time and preserve literal dollars in code', async () => {
  const result = await renderMarkdown('## 公式 $a_i$\n\n`$x$` 和 $F(u,S)$\n\n$$\\sum_i a_i$$\n\n| 表格 |\n| --- |\n| $x$ |')
  assert.equal(result.needsKatex, true)
  assert.match(result.html, /<code>\$x\$<\/code>/)
  assert.match(result.html, /<div class="math-display"><span class="katex-display"><span class="katex">/)
  assert.match(result.html, /<td><span class="katex">/)
  assert.equal(result.headings[0].title, '公式 a_i')
  assert.match(result.searchText, /F\(u,S\)/)
  const styled = await renderMarkdown('$\\boxed{x}$')
  assert.equal(styled.needsKatex, true)
  assert.match(styled.html, /class="katex-html"/)
})

test('direction markers and explicit dimensions both produce rectangular spans', async () => {
  const source = [
    '| Group | < | C |',
    '| --- | --- | --- |',
    '| ^ | ^ | X |',
    '',
    '| A | B | C |',
    '| --- | --- | --- |',
    '| .h=2 .w=2 **Merged** | | `<` |',
    '| | | \\^ |',
  ].join('\n')
  const { html } = await renderMarkdown(source)
  assert.match(html, /<th rowspan="2" colspan="2" scope="col">Group<\/th>/)
  assert.match(html, /<td rowspan="2" colspan="2"><strong>Merged<\/strong><\/td>/)
  assert.match(html, /<td><code>&lt;<\/code><\/td>/)
  assert.match(html, /<td>\^<\/td>/)
  assert.equal((html.match(/<thead>/g) ?? []).length, 1)
})

test('malformed merges fail the build with a source line', async () => {
  const header = '| A | B |\n| --- | --- |\n'
  await assert.rejects(renderMarkdown(header + '| < | B |', { lineOffset: 8 }), /第 9 行.*没有有效目标/)
  await assert.rejects(renderMarkdown(header + '| .w=2 A | B |'), /覆盖了已有内容/)
  await assert.rejects(renderMarkdown(header + '| .h=3 A | B |'), /超出了表格范围/)
  await assert.rejects(renderMarkdown(header + '| A | < |\n| ^ | B |'), /必须为矩形/)
})

test('nested text boxes preserve Markdown, code fences and heading anchors', async () => {
  const source = [
    '## 重复', '::: box always 外层', '::: box open 展开', '::: box closed 折叠',
    '## **重复**', '```md', ':::', '```', ':::', ':::', ':::',
    '## 重复-2', '## 重复', '', '[正文](/posts/hello/)', '![封面](/media/image.png)',
  ].join('\n')
  const result = await renderMarkdown(source, { base: '/repo' })
  assert.deepEqual(result.headings.map(heading => heading.id), ['重复', '重复-2', '重复-2-2', '重复-3'])
  assert.match(result.html, /<div class="textbox">[\s\S]*<details class="textbox" open>[\s\S]*<details class="textbox">/)
  assert.match(result.html, /<div class="code-block" data-lang="md"><pre><code class="language-md"><span class="code-line" data-line="1"><span class="code-line-content"><span class="tok-meta">:::<\/span><\/span><\/span><\/code><\/pre><\/div>\n<\/details>\n<\/details>\n<\/div>/)
  assert.match(result.html, /href="\/repo\/posts\/hello\/"/)
  assert.match(result.html, /src="\/repo\/media\/image.png"/)
  assert.match(result.searchText, /外层[\s\S]*折叠[\s\S]*正文 封面/)
  assert.doesNotMatch(result.searchText, /\/media\/image\.png/)
  await assert.rejects(renderMarkdown('::: box closed 标题\n正文'), /缺少结束标记/)
})

test('optimized Markdown images preserve external links and the project base path', async () => {
  const calls = []
  const result = await renderMarkdown('## 图片\n\n![本地](/media/照片.jpg) ![外链](https://example.com/photo.jpg)', {
    base: '/repo',
    optimizeImage(path, hasOutline) {
      calls.push([decodeURIComponent(path), hasOutline])
      return { width: 800, height: 400, src: '/repo/assets/photo.webp', srcset: '/repo/assets/photo-small.webp 480w, /repo/assets/photo.webp 800w', sizes: 'auto, 800px' }
    },
  })
  assert.deepEqual(calls, [['/media/照片.jpg', true]])
  assert.match(result.html, /<img src="\/repo\/assets\/photo.webp"[^>]+width="800" height="400"[^>]+srcset=/)
  assert.match(result.html, /<img src="https:\/\/example.com\/photo.jpg"/)
})

test('unrecognized fence languages render as literal, copyable code', async () => {
  const { html } = await renderMarkdown('```mermaid\nflowchart LR\n\nA --> B\n```')
  assert.match(html, /<code class="language-mermaid"><span class="code-line" data-line="1"><span class="code-line-content">flowchart LR<\/span><\/span><span class="code-line" data-line="2"><span class="code-line-content"><\/span><\/span><span class="code-line" data-line="3"><span class="code-line-content">A --&gt; B<\/span><\/span>/)
})

test('publication dates preserve display precision and default to UTC+8', () => {
  const parseDate = value => parsePost(`---\ntitle: 文章\ndate: ${value}\n---\n正文`, 'post.md')
  const templates = createTemplates(config, route => `/${route}`, asset => `/${asset}`, new Set(), {})
  const examples = [
    ['2024', '2024', '2023-12-31T16:00:00Z'],
    ['2024/02', '2024-02', '2024-01-31T16:00:00Z'],
    ['2024/02/29', '2024-02-29', '2024-02-28T16:00:00Z'],
    ['2024-02-29', '2024-02-29', '2024-02-28T16:00:00Z'],
    ['2024/02/29 16', '2024-02-29T16:00+08:00', '2024-02-29T08:00:00Z'],
    ['2024/02/29 16:30', '2024-02-29T16:30+08:00', '2024-02-29T08:30:00Z'],
    ['2024/02/29 16:30:45', '2024-02-29T16:30:45+08:00', '2024-02-29T08:30:45Z'],
    ['2024.2', '2024-02', '2024-01-31T16:00:00Z'],
    ['2024年2月29日 6时5分4', '2024-02-29T06:05:04+08:00', '2024-02-28T22:05:04Z'],
    ['2024--02/29T16.30', '2024-02-29T16:30+08:00', '2024-02-29T08:30:00Z'],
  ]
  for (const [value, dateTime, instant] of examples) {
    const post = parseDate(value)
    assert.equal(post.date, value)
    assert.equal(post.dateTime, dateTime)
    assert.equal(post.timestamp, Date.parse(instant))
    const html = templates.article(post, { html: '<p>正文</p>', headings: [] })
    assert.ok(html.includes(`<time datetime="${dateTime}">${value}</time>`))
  }
  assert.equal(parseDate('0001').date, '0001')
  assert.equal(parseDate('"2024"').date, '2024')
  assert.equal(parseDate('2024-02-29T16:30Z').timestamp, Date.parse('2024-02-29T16:30:00Z'))
  assert.equal(parseDate('2024-02-29T16:30-05:00').timestamp, Date.parse('2024-02-29T21:30:00Z'))
  for (const invalid of ['0000', '0x7e8', '2024/13', '2023/02/29', '2024/04/31', '2024/02/29 24', '2024/02/29 16:60', '2024/02/29 16:30:60', '20240229', '2024-2-29-16-30-45-6']) {
    assert.throws(() => parseDate(invalid), /date 需要填写有效的/)
  }
})

test('article logs share date parsing and render a timeline with Markdown and math', async () => {
  const postWith = fields => parsePost(`---\ntitle: 文章\ndate: 2024/02/29 16:30\n${fields}---\n正文`, 'post.md')
  const first = postWith('')
  assert.deepEqual(first.logs, [{
    timestamp: first.timestamp, date: first.date, dateTime: first.dateTime, text: '发布文章',
  }])
  const entries = `logs:
  - date: 2024-02-29T08:00Z
    text: 整理草稿
  - date: 2024.2/29 17
    text: |
      **补充** [示例](/posts/post/) 和 $x_i$。
      保留下一行。

      - 第一项
      - 第二项

      ## 日志小标题

      $$\\boxed{x}$$
  - date: 2024
    text: 建立提纲
`
  const post = postWith(entries)
  assert.deepEqual(post.logs.map(entry => entry.date), ['2024', '2024-02-29', '2024/02/29 16:30', '2024.2/29 17'])
  assert.equal(post.logs.at(-1).dateTime, '2024-02-29T17:00+08:00')
  assert.deepEqual(postWith(`publishLog: false\n${entries}`).logs.map(entry => entry.date), ['2024', '2024-02-29', '2024.2/29 17'])

  const templates = createTemplates(config, route => `/${route}`, asset => `/${asset}`, new Set(), {})
  const rendered = await renderArticle(post, { base: '/repo' })
  const html = templates.article(post, rendered)
  assert.equal(rendered.needsKatex, true)
  assert.deepEqual(rendered.headings, [])
  const timeline = html.match(/<details class="article-log"><summary>文章日志<\/summary><ol>([\s\S]*?)<\/ol><\/details>/)?.[1]
  assert.ok(timeline)
  assert.deepEqual([...timeline.matchAll(/<time datetime="[^"]+">([^<]+)<\/time>/g)].map(match => match[1]),
    ['2024-00-00 00:00', '2024-02-29 08:00', '2024-02-29 16:30', '2024-02-29 17:00'])
  assert.match(html, /<strong>补充<\/strong> <a href="\/repo\/posts\/post\/">示例<\/a> 和 <span class="katex">[\s\S]*?<br>\n保留下一行。/)
  assert.match(html, /<ul>\s*<li>第一项<\/li>\s*<li>第二项<\/li>\s*<\/ul>/)
  assert.match(html, /<div class="math-display"><span class="katex-display">/)
  const withoutLog = postWith('publishLog: false\n')
  assert.doesNotMatch(templates.article(withoutLog, await renderArticle(withoutLog)), /class="article-log"/)
  assert.doesNotMatch(templates.archive([post], []), /class="article-log"/)

  assert.throws(() => postWith('publishLog: "false"\n'), /publishLog 需要使用 true 或 false/)
  assert.throws(() => postWith('logs: false\n'), /logs 需要使用 YAML 列表/)
  assert.throws(() => postWith('logs: [{date: 2023\/02\/29, text: 内容}]\n'), /logs 第 1 项的 date 需要填写有效的/)
  assert.throws(() => postWith('logs: [{date: 2024}]\n'), /logs 第 1 项的 text 需要填写文本/)
})

test('metadata and tree tags preserve dates and aggregate unique posts', () => {
  const post = parsePost(`---
title: 示例
date: 2026-03-08T01:00:00+08:00
visibility: link
tags: [工具/编辑, 工具/编辑/Markdown, 工具/终端, 工具/编辑]
categories: [技术, 写作]
---
正文`, 'sample.md')
  assert.equal(post.date, '2026-03-08')
  assert.equal(post.timestamp, Date.parse('2026-03-07T17:00:00Z'))
  assert.equal(post.pin, 0)
  assert.equal(post.visibility, 'link')
  assert.deepEqual(post.categories, ['技术', '写作'])
  assert.equal(post.tags.length, 3)
  assert.equal(post.source, '正文')
  const [tools] = buildTaxonomy([post], 'tags')
  assert.equal(tools.posts.length, 1)
  assert.equal(tools.children[0].children[0].route, 'tags/工具/编辑/Markdown/')
  assert.equal(taxonomyRoute('tags', ['index.html', '~文件']), 'tags/~index.html/~~文件/')
  assert.throws(() => parsePost('---\ntitle: 示例\ndate: 2026-02-31\n---\n', 'sample.md'), /date/)

  const templates = createTemplates(config, route => `/repo/${route}`, asset => `/repo/${asset}`, new Set(), { common: 'body { margin: 0 }', article: '', lists: '' })
  const article = templates.article(post, { html: '<p>正文</p>', headings: [], readingMinutes: 3 })
  assert.match(article, /<meta name="robots" content="noindex" data-blog-page>/)
  assert.match(article, /<style data-blog-page>body \{ margin: 0 \}\s*<\/style>/)
  assert.match(article, /<div class="post-taxonomies"><span class="post-category-list" role="group" aria-label="分类"><span class="post-category">.*?<\/span><span class="post-tags" role="group" aria-label="标签"><span class="post-tag">/)
  assert.match(article, /约 3 分钟/)
  assert.doesNotMatch(article, /aria-label="上下篇"/)
  assert.doesNotMatch(article, /href="\/repo\/tags\/工具/)
  assert.doesNotMatch(article, /<script type="module"/)
})

test('visibility controls article lists, taxonomies, and pinning', () => {
  const makePost = (visibility, fields = '') => parsePost(`---\ntitle: ${visibility}\ndate: 2025-01-01\nvisibility: ${visibility}\n${fields}---\n正文`, `${visibility}.md`)
  const article = makePost('article', 'pin: 2\ncategories: [技术]\ntags: [博客]\n')
  const taxonomy = makePost('taxonomy', 'categories: [技术]\ntags: [博客]\n')
  const linkOnly = makePost('link')
  const hidden = makePost('hidden')
  const listed = [article, taxonomy]
  const categories = buildTaxonomy(listed, 'categories')
  const tags = buildTaxonomy(listed, 'tags')
  const templates = createTemplates(config, route => `/${route}`, asset => `/${asset}`, new Set(), {})

  assert.deepEqual(listed.map(post => post.visibility), ['article', 'taxonomy'])
  assert.deepEqual(categories[0].posts, listed)
  assert.deepEqual(tags[0].posts, listed)
  assert.match(templates.home([article], categories, tags), /<a href="\/posts\/article\/">article<\/a>/)
  assert.doesNotMatch(templates.home([article], categories, tags), /taxonomy<\/a>/)
  assert.match(templates.archive(listed, categories, categories[0], [article]), /<a href="\/posts\/taxonomy\/">taxonomy<\/a>/)
  const mainArchive = templates.archive(listed, categories, undefined, [article])
  assert.match(mainArchive, /<ul class="post-list" data-browse-results>[\s\S]*?article<\/a>[\s\S]*?<\/ul>/)
  assert.doesNotMatch(mainArchive.match(/<ul class="post-list" data-browse-results>([\s\S]*?)<\/ul>/)?.[1], /taxonomy<\/a>/)
  assert.match(templates.article(linkOnly, { html: '<p>正文</p>', headings: [] }), /<meta name="robots" content="noindex" data-blog-page>/)
  assert.doesNotMatch(templates.article(article, { html: '<p>正文</p>', headings: [] }), /<meta name="robots" content="noindex" data-blog-page>/)
  assert.equal(hidden.visibility, 'hidden')
  assert.throws(() => makePost('taxonomy'), /需要至少添加一个分类或标签/)
  assert.throws(() => makePost('link', 'pin: 1\n'), /只有文章区可见的文章可以设置置顶权重/)
  assert.throws(() => makePost('other'), /visibility 需要使用/)
  assert.equal(parsePost('---\ntitle: 旧文章\ndate: 2025-01-01\nlisted: false\n---\n正文', 'old.md').visibility, 'link')
})

test('all article lists omit preview images from existing posts', () => {
  const post = parsePost('---\ntitle: 标题\ndate: 2025-01-01\ncover: /media/old.webp\ncategories: [技术]\ntags: [博客]\n---\n正文', 'post.md')
  const categories = buildTaxonomy([post], 'categories')
  const tags = buildTaxonomy([post], 'tags')
  const routes = new Set([...categories, ...tags].map(node => node.route))
  const templates = createTemplates(config, route => `/repo/${route}`, asset => `/repo/${asset}`, routes, { common: 'body { margin: 0 }', article: '.prose { color: black }', lists: '' })

  for (const html of [
    templates.home([post], categories, tags),
    templates.archive([post], categories),
    templates.archive([post], categories, categories[0]),
    templates.tagPage(tags[0], tags),
  ]) {
    assert.match(html, /<a href="\/repo\/posts\/post\/">标题<\/a>/)
    assert.match(html, /<div class="post-taxonomies"><span class="post-category-list" role="group" aria-label="分类"><span class="post-category">.*?<\/span><span class="post-tags" role="group" aria-label="标签"><span class="post-tag">/)
    assert.doesNotMatch(html, /<img[^>]+(?:\/media\/old\.webp|class="post-cover")/)
    assert.doesNotMatch(html, /<footer\b/)
    assert.doesNotMatch(html, /rel="stylesheet"/)
    assert.doesNotMatch(html, /\.prose/)
    assert.match(html, /<img class="brand-mark" src="\/repo\/assets\/icon\.png"/)
  }
})

test('nested breadcrumbs and client navigation preserve the deployment path', () => {
  const post = parsePost('---\ntitle: 标题\ndate: 2025-01-01\ntags: [工具/编辑]\n---\n正文', 'post.md')
  const [parent] = buildTaxonomy([post], 'tags')
  const [child] = parent.children
  const routes = new Set([parent.route, child.route])
  const templates = createTemplates(config, route => `/repo/${route}`, asset => `/repo/${asset}`, routes, { common: '', article: '', lists: '' })
  const html = templates.tagPage(child, [parent])
  const breadcrumbs = html.match(/<nav class="breadcrumbs"[^>]*>(.*?)<\/nav>/)[1]
  assert.match(breadcrumbs, /href="\/repo\/">首页.*href="\/repo\/tags\/">标签.*href="\/repo\/tags\/工具\/">工具.*aria-current="page">编辑/)
  assert.match(html, /action="\/repo\/search\/" method="get"/)
  assert.match(html, /<script src="\/repo\/assets\/navigation\.js" data-blog-base="\/repo\/" defer><\/script>/)
  assert.match(html, /id="main" tabindex="-1" data-blog-content/)
  assert.doesNotMatch(html, /type="speculationrules"/)
  assert.doesNotMatch(html, /assets\/search\.js/)
  assert.match(templates.search(), /data-blog-search="\/repo\/assets\/search\.js"/)
  const tree = templates.tagIndex([parent])
  assert.match(tree, /<nav class="browse-directory tag-directory" aria-label="标签目录">/)
  assert.match(tree, /<button[^>]+aria-controls="tag-children-1"[^>]*><\/button><a class="directory-link" href="\/repo\/tags\/工具\/">/)
  assert.match(tree, /<ul id="tag-children-1"><li><div class="tag-row"><a class="directory-link" href="\/repo\/tags\/工具\/编辑\/">/)
  const home = templates.home([post], [], [parent])
  assert.match(home, /<nav class="home-tag-directory tag-directory" aria-label="标签目录">/)
  assert.match(home, /<button[^>]+aria-controls="tag-children-1"[^>]*><\/button><a class="directory-link" href="\/repo\/tags\/工具\/">/)
  assert.match(html, /<a class="directory-link" href="\/repo\/tags\/工具\/编辑\/" aria-current="page">/)
  assert.match(html, /data-tag-route="tags\/工具\/"><\/button>/)
})

test('literal slash tags coexist with legacy and explicit hierarchies', () => {
  const post = parsePost(String.raw`---
title: 标签示例
date: 2025-01-01
tags: [C/C++, ['C/C++'], 'C\/C++', [语言, 'C/C++'], [C, C++], ['~s-432f432b2b']]
---
正文`, 'example.md')
  assert.deepEqual(post.tags, [['C', 'C++'], ['C/C++'], ['语言', 'C/C++'], ['~s-432f432b2b']])
  const roots = buildTaxonomy([post], 'tags')
  const flat = roots.find(tag => tag.name === 'C/C++')
  const parent = roots.find(tag => tag.name === '语言')
  assert.deepEqual(flat.path, ['C/C++'])
  assert.equal(flat.route, 'tags/~s-432f432b2b/')
  assert.equal(roots.find(tag => tag.name === 'C').children[0].route, 'tags/C/C++/')
  assert.equal(roots.find(tag => tag.name.startsWith('~')).route, 'tags/~~s-432f432b2b/')
  const child = parent.children[0]
  const routes = new Set(roots.flatMap(root => [root.route, ...root.children.map(node => node.route)]))
  const templates = createTemplates(config, route => `/repo/${route}`, asset => `/repo/${asset}`, routes, {})
  const article = templates.article(post, { html: '<p>正文</p>', headings: [] })
  assert.match(article, /<h1 id="article-title">标签示例<\/h1><\/div><div class="post-taxonomies"><span class="post-tags" role="group" aria-label="标签">/)
  assert.match(article, /<span class="post-tag"><a href="\/repo\/tags\/~s-432f432b2b\/"># C\/C\+\+<\/a><\/span>/)
  assert.match(article, /<span class="post-tag"><a href="\/repo\/tags\/语言\/"># 语言<\/a> \/ <a href="\/repo\/tags\/语言\/~s-432f432b2b\/">C\/C\+\+<\/a><\/span>/)
  assert.match(templates.tagPage(child, roots), /<h1>C\/C\+\+<\/h1>/)
  for (const tags of ['[a//b]', '[[]]', '[[a, false]]', '[".."]']) {
    assert.throws(() => parsePost(`---\ntitle: 示例\ndate: 2025-01-01\ntags: ${tags}\n---\n`, 'bad.md'), /tags 包含无效名称/)
  }
})

test('category selection keeps the article navigation and shows only matching posts', () => {
  const post = (title, slug, category) => parsePost(`---\ntitle: ${title}\ndate: 2025-01-01\ncategories: [${category}]\n---\n`, `${slug}.md`)
  const posts = [post('题解文章', 'solution', '题解'), post('游记文章', 'travel', '游记')]
  const categories = buildTaxonomy(posts, 'categories')
  const selected = categories.find(node => node.name === '题解')
  const routes = new Set(categories.map(node => node.route))
  const templates = createTemplates(config, route => `/repo/${route}`, asset => `/repo/${asset}`, routes, {})
  const home = templates.home(posts, categories, [])
  assert.match(home, /<ul class="taxonomy-list"><li><a class="directory-link" href="\/repo\/posts\/by-category\/[^"]+"><span>[^<]+<\/span><span class="count" aria-label="1 篇文章">1<\/span><\/a><\/li>/)
  const html = templates.archive(posts, categories, selected)
  assert.match(html, /<nav class="browse-directory category-directory" aria-label="文章分类">/)
  assert.match(html, /<details class="browse-menu"><summary class="browse-trigger">[\s\S]*?<\/summary><nav class="browse-directory category-directory"/)
  assert.match(html, /href="\/repo\/posts\/by-category\/题解\/" aria-current="page"/)
  assert.match(html, /href="\/repo\/posts\/solution\/">题解文章/)
  const results = html.match(/<ul class="post-list" data-browse-results>([\s\S]*?)<\/ul>/)[1]
  assert.doesNotMatch(results, /游记文章/)
  assert.match(html, /<template data-browse-posts><li data-browse-post="travel">/)
  assert.doesNotMatch(html, /\/repo\/categories\//)
})
