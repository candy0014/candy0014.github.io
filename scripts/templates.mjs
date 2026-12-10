import { escapeHtml as esc } from './html.mjs'
import { tagPathSegments, taxonomyRoute } from './content.mjs'

const pages = { home: ['', '首页'], posts: ['posts/', '文章'], tags: ['tags/', '标签'] }
const separator = '<span class="breadcrumb-separator" aria-hidden="true">/</span>'

const icons = {
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.34-4.34"/>',
  moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6.05 6.05 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
  listFilter: '<path d="M4 7h16M7 12h10m-7 5h4"/>',
  arrowUp: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
}
const iconSvg = name => `<svg class="icon-${name}" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`

const themeScript = `
{
  const key = 'paper-notes-theme';
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const isDark = () => (root.dataset.theme || (system.matches ? 'dark' : 'light')) === 'dark';
  const updateButton = () => document.querySelector('.theme-toggle')?.setAttribute('aria-pressed', isDark());
  const readTheme = () => {
    try {
      const saved = localStorage.getItem(key);
      if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
      else delete root.dataset.theme;
    } catch {}
    root.dataset.themeActive = isDark() ? 'dark' : 'light';
    updateButton();
  };
  readTheme();
  root.classList.add('theme-ready');
  document.addEventListener('DOMContentLoaded', updateButton, { once: true });
  document.addEventListener('blog:page-load', updateButton);
  document.addEventListener('click', event => {
    if (!event.target.closest('.theme-toggle')) return;
    root.dataset.theme = isDark() ? 'light' : 'dark';
    root.dataset.themeActive = root.dataset.theme;
    try { localStorage.setItem(key, root.dataset.theme); } catch {}
    updateButton();
  });
  system.addEventListener('change', readTheme);
  addEventListener('pageshow', readTheme);
  addEventListener('storage', event => {
    if (event.key === key || event.key === null) readTheme();
  });
}`

export function createTemplates(config, url, asset, taxonomyRoutes, styles, navigationFile = 'navigation.js') {
  const icon = esc(asset('assets/icon.png'))
  const link = (route, label, extra = '') => `<a href="${esc(url(route))}"${extra}>${esc(label)}</a>`
  const current = label => `<span aria-current="page">${esc(label)}</span>`
  const taxonomyLink = (route, label) => taxonomyRoutes.has(route) ? link(route, label) : `<span>${esc(label)}</span>`

  function layout({ title, description = config.description, active, body, mainClass = '', unlisted = false, trail = [], searchPage = false, needsKatex = false }) {
    const extraStyle = mainClass === 'article-page' ? styles.article : styles.lists
    const inlineStyle = [styles.common, extraStyle, needsKatex ? styles.katex : ''].filter(Boolean).join('\n').replace(/<\/style/gi, '<\\/style')
    const nav = Object.entries(pages).map(([key, [route, label]]) => {
      return link(route, label, key === active ? ' aria-current="page"' : '')
    }).join('')
    const breadcrumbs = title ? [link('', '首页'), ...trail, current(title)] : [current('首页')]
    return `<!doctype html>
<html lang="${esc(config.language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${esc(description)}" data-blog-page>
${unlisted ? '<meta name="robots" content="noindex" data-blog-page>' : ''}
<title>${esc(title ? `${title} · ${config.title}` : config.title)}</title>
<link rel="icon" href="${icon}" type="image/png">
<script>${themeScript}</script>
<style data-blog-page>${inlineStyle}</style>
<script src="${esc(asset(`assets/${navigationFile}`))}" data-blog-base="${esc(url(''))}" defer></script>
</head>
<body>
<a class="skip" href="#main">跳到正文</a>
<header class="top" id="page-top">
  <div class="wrap top-inner">
    <a class="site-brand" href="${esc(url(''))}"><img class="brand-mark" src="${icon}" alt="" width="22" height="22">${esc(config.title)}</a>
    <div class="top-actions">
      <nav class="site-nav" aria-label="主导航">${nav}</nav>
      <button class="theme-toggle icon-button" type="button" aria-label="深色模式" aria-pressed="false" title="切换昼夜模式">${iconSvg('moon')}${iconSvg('sun')}</button>
    </div>
  </div>
</header>
<main class="wrap ${mainClass}" id="main" tabindex="-1" data-blog-content${searchPage ? ` data-blog-search="${esc(asset('assets/search.js'))}"` : ''}>
  <div class="page-tools">
    <nav class="breadcrumbs" aria-label="当前位置">${breadcrumbs.join(separator)}</nav>
    <form class="site-search" role="search" aria-label="站内搜索" action="${esc(url('search/'))}" method="get">
      <input id="site-search" name="q" type="search" aria-label="搜索文章" placeholder="搜索文章" autocomplete="off" maxlength="120">
      <kbd class="search-hint" aria-hidden="true">/</kbd>
      <button class="icon-button" type="submit" aria-label="搜索" title="搜索">${iconSvg('search')}</button>
    </form>
  </div>
  ${body}
</main>
<a class="icon-button back-to-top" href="#page-top" aria-label="返回顶部" title="返回顶部">${iconSvg('arrowUp')}</a>
</body>
</html>\n`
  }

  const date = (entry, label = entry.date) => `<time datetime="${esc(entry.dateTime)}">${esc(label)}</time>`

  function metadata(post, extra = '') {
    const parts = [date(post), extra].filter(Boolean)
    return `<div class="post-meta">${parts.join('<span class="meta-separator" aria-hidden="true">·</span>')}</div>`
  }

  function postTaxonomies(post) {
    const groups = []
    if (post.categories.length) {
      const categories = post.categories.map(name => `<span class="post-category">${taxonomyLink(taxonomyRoute('categories', [name]), name)}</span>`).join('')
      groups.push(`<span class="post-category-list" role="group" aria-label="分类">${categories}</span>`)
    }
    if (post.tags.length) {
      const tags = post.tags.map(path => {
        const links = tagPathSegments(path).map(({ label, route }, index) => taxonomyLink(route, index === 0 ? `# ${label}` : label))
        return `<span class="post-tag">${links.join(' / ')}</span>`
      })
      groups.push(`<span class="post-tags" role="group" aria-label="标签">${tags.join('')}</span>`)
    }
    return groups.length ? `<div class="post-taxonomies">${groups.join('')}</div>` : ''
  }

  function postRows(posts, heading, browsable = false) {
    return posts.map(post => `<li${browsable ? ` data-browse-post="${esc(post.slug)}"` : ''}>
      <article class="post-row">
        ${metadata(post)}
        <div class="post-title"><${heading}>${link(post.route, post.title)}${post.pin > 0 ? '<span class="pinned">置顶</span>' : ''}</${heading}></div>
        ${postTaxonomies(post)}
        ${post.summary ? `<p>${esc(post.summary)}</p>` : ''}
      </article>
    </li>`).join('')
  }

  function postList(posts, heading = 'h2') {
    if (!posts.length) return '<p class="muted">还没有文章。</p>'
    return `<ul class="post-list">${postRows(posts, heading)}</ul>`
  }

  const taxonomyCount = node => `<span class="count" aria-label="${node.posts.length} 篇文章">${node.posts.length}</span>`
  const directoryLink = (node, active = false) => `<a class="directory-link" href="${esc(url(node.route))}"${active ? ' aria-current="page"' : ''}><span>${esc(node.name)}</span>${taxonomyCount(node)}</a>`

  function taxonomyList(nodes, limit) {
    if (!nodes.length) return '<p class="muted">暂无条目。</p>'
    const rows = nodes.slice(0, limit).map(node => `<li>${directoryLink(node)}</li>`)
    return `<ul class="taxonomy-list">${rows.join('')}</ul>`
  }

  function tagDirectory(nodes, { selected, home = false } = {}) {
    if (!nodes.length) return '<p class="muted">暂无条目。</p>'
    let id = 0
    function list(items, depth, groupId = '') {
      const visible = home ? items.slice(0, 4) : items
      return `<ul${groupId ? ` id="${groupId}"` : ''}>${visible.map(node => {
        const hasChildren = depth > 1 && node.children.length > 0
        const childId = hasChildren ? `tag-children-${++id}` : ''
        const toggle = hasChildren ? `<button type="button" class="tag-disclosure" hidden
          aria-label="${esc(node.path.join(' › '))}的子标签" aria-controls="${childId}" aria-expanded="true"
          data-tag-route="${esc(node.route)}"></button>` : ''
        return `<li><div class="tag-row">${toggle}${directoryLink(node, node === selected)}</div>${hasChildren ? list(node.children, depth - 1, childId) : ''}</li>`
      }).join('')}</ul>`
    }
    return `<nav class="${home ? 'home-tag-directory' : 'browse-directory'} tag-directory" aria-label="标签目录">${list(nodes, home ? 2 : Infinity)}</nav>`
  }

  function home(posts, categories, tags) {
    return layout({ active: 'home', mainClass: 'home', body: `
      <section class="intro"><h1>${esc(config.title)}</h1><p>${esc(config.description)}</p></section>
      <div class="home-grid">
        <section aria-labelledby="latest-heading">
          <div class="section-heading"><h2 id="latest-heading">近期文章</h2>${link('posts/', '全部文章 →')}</div>
          ${postList(posts.slice(0, config.homePostCount), 'h3')}
        </section>
        <aside class="home-aside" aria-label="浏览文章">
          <section><div class="section-heading"><h2>分类</h2>${link('posts/', '全部 →')}</div>${taxonomyList(categories, 5)}</section>
          <section><div class="section-heading"><h2>标签</h2>${link('tags/', '全部 →')}</div>${tagDirectory(tags, { home: true })}</section>
        </aside>
      </div>` })
  }

  function browsePage(active, allPosts, views, view, sidebar) {
    const visible = new Set(view.posts)
    const data = Object.fromEntries(views.map(item => [url(item.route), {
      title: item.title,
      heading: item.heading ?? item.title,
      summary: item.summary ?? `共 ${item.posts.length} 篇`,
      trail: item.trail.map(([route, label]) => [url(route), label]),
      posts: item.posts.map(post => post.slug),
      recent: Boolean(item.recent),
    }]))
    const filter = active === 'tags' ? '标签' : '分类'
    const menu = `<details class="browse-menu"><summary class="browse-trigger">${iconSvg('listFilter')}${filter}</summary>${sidebar}</details>`
    const recent = active === 'tags' ? `
      <div class="section-heading" data-browse-recent${view.recent ? '' : ' hidden'}><strong>近期文章</strong>${link('posts/', '全部文章 →')}</div>` : ''
    const articles = `<section class="browse-articles" aria-label="文章列表">${recent}
      <ul class="post-list" data-browse-results>${postRows(view.posts, 'h2', true)}</ul>
      <p class="muted" data-browse-empty${visible.size ? ' hidden' : ''}>还没有文章。</p>
    </section>`
    return layout({ title: view.title, active, mainClass: `index-page${active === 'tags' ? ' taxonomy-page' : ''}`,
      trail: view.trail.map(([route, label]) => link(route, label)), body: `
      <header class="page-heading page-heading-with-count" data-browse-heading><h1>${esc(view.heading ?? view.title)}</h1><p role="status">${esc(data[url(view.route)].summary)}</p></header>
      <div class="browse-layout">${menu}${articles}</div>
      <template data-browse-index>${esc(JSON.stringify({ siteTitle: config.title, views: data }))}</template>
      <template data-browse-posts>${postRows(allPosts.filter(post => !visible.has(post)), 'h2', true)}</template>` })
  }

  function archive(posts, categories, selected, articlePosts = posts) {
    if (!categories.length) return layout({ title: '文章', active: 'posts', mainClass: 'index-page', body: `
      <header class="page-heading page-heading-with-count"><h1>文章</h1><p>共 ${articlePosts.length} 篇</p></header>
      <section aria-label="文章列表">${postList(articlePosts)}</section>` })
    const entries = [{ name: '全部文章', route: 'posts/', posts: articlePosts }, ...categories]
    const views = entries.map((node, index) => ({
      route: node.route,
      title: index ? node.name : '文章',
      heading: '文章',
      summary: `${index ? `${node.name} · ` : ''}共 ${node.posts.length} 篇`,
      trail: index ? [['posts/', '文章']] : [],
      posts: node.posts,
    }))
    const view = views.find(item => item.route === (selected?.route ?? 'posts/'))
    const sidebar = `<nav class="browse-directory category-directory" aria-label="文章分类">
      <h2>分类</h2><ul>${entries.map(node => `<li>${directoryLink(node, node.route === view.route)}</li>`).join('')}</ul>
    </nav>`
    return browsePage('posts', posts, views, view, sidebar)
  }

  function tags(nodes, selected) {
    if (!nodes.length) return layout({ title: '标签', active: 'tags', mainClass: 'index-page taxonomy-page', body: `
      <header class="page-heading page-heading-with-count"><h1>标签</h1><p>共 0 个标签</p></header><p class="muted">暂无标签。</p>` })
    function collect(items, trail) {
      return items.flatMap(node => [
        { route: node.route, title: node.name, trail, posts: node.posts },
        ...collect(node.children, [...trail, [node.route, node.name]]),
      ])
    }
    const views = collect(nodes, [['tags/', '标签']])
    const posts = [...new Set(nodes.flatMap(node => node.posts))]
    const recent = posts.filter(post => post.visibility === 'article')
      .sort((a, b) => b.timestamp - a.timestamp || b.pin - a.pin || a.title.localeCompare(b.title, 'zh-CN', { numeric: true }))
      .slice(0, config.homePostCount)
    const index = { route: 'tags/', title: '标签', summary: `共 ${views.length} 个标签`, trail: [], posts: recent, recent: true }
    const view = selected ? views.find(item => item.route === selected.route) : index
    return browsePage('tags', posts, [index, ...views], view, tagDirectory(nodes, { selected }))
  }

  function article(post, rendered) {
    const { html, headings, needsKatex, readingMinutes, logs = [] } = rendered
    const outline = tocList(headings)
    const readTime = readingMinutes ? `<span>约 ${readingMinutes} 分钟</span>` : ''
    const log = logs.length ? `<details class="article-log"><summary>文章日志</summary><ol>${logs.map(entry => {
      const [year, month = '00', day = '00', hour = '00', minute = '00'] = entry.dateTime.match(/\d+/g)
      return `<li>${date(entry, `${year}-${month}-${day} ${hour}:${minute}`)}<div class="prose article-log-content">${entry.html}</div></li>`
    }).join('')}</ol></details>` : ''
    return layout({ title: post.title, description: post.summary || config.description, active: 'posts', unlisted: post.visibility === 'link', mainClass: 'article-page', trail: [link('posts/', '文章')], needsKatex, body: `
      <div class="article-grid${outline ? ' has-toc' : ''}">
        <article class="article" aria-labelledby="article-title">
          <header class="article-heading"><div class="post-title"><h1 id="article-title">${esc(post.title)}</h1></div>${postTaxonomies(post)}${metadata(post, readTime)}${post.summary ? `<p>${esc(post.summary)}</p>` : ''}${log}</header>
          ${outline ? `<details class="mobile-toc"><summary>目录</summary><nav aria-label="文章目录">${outline}</nav></details>` : ''}
          <div class="prose">${html}</div>
        </article>
        ${outline ? `<aside class="desktop-toc"><nav aria-label="文章目录"><h2>目录</h2>${outline}</nav></aside>` : ''}
      </div>` })
  }

  function notFound() {
    return layout({ title: '找不到页面', mainClass: 'index-page', body: `<header class="page-heading"><h1>找不到页面</h1><p>${link('', '返回首页')}</p></header>` })
  }

  function search() {
    return layout({ title: '搜索', mainClass: 'index-page', unlisted: true, searchPage: true, body: `
      <header class="page-heading"><h1>搜索</h1></header>
      <section class="search-results" aria-label="搜索结果">
        <p id="search-status" class="muted" role="status"></p>
        <ul id="search-results" class="post-list"></ul>
        <noscript><p>搜索需要 JavaScript。你也可以${link('posts/', '浏览所有文章')}。</p></noscript>
      </section>` })
  }

  return { home, archive, tagIndex: nodes => tags(nodes), tagPage: (node, roots) => tags(roots, node), article, search, notFound }
}

function tocList(headings) {
  const root = { level: 0, children: [] }
  const stack = [root]
  for (const heading of headings) {
    while (stack.at(-1).level >= heading.level) stack.pop()
    const node = { ...heading, children: [] }
    stack.at(-1).children.push(node)
    stack.push(node)
  }
  const list = nodes => nodes.length ? `<ul>${nodes.map(node => `<li><a href="#${encodeURIComponent(node.id)}">${esc(node.title)}</a>${list(node.children)}</li>`).join('')}</ul>` : ''
  return list(root.children)
}
