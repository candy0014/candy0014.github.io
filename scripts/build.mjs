import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import config from '../site.config.mjs'
import { buildTaxonomy, readPosts, tagPathSegments } from './content.mjs'
import { withBase } from './html.mjs'
import { renderArticle } from './markdown.mjs'
import { createImageOptimizer } from './images.mjs'
import { createTemplates } from './templates.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))

function* walk(nodes) {
  for (const node of nodes) {
    yield node
    yield* walk(node.children)
  }
}

async function build() {
  const base = (process.env.BLOG_BASE_PATH ?? '').replace(/\/+$/, '')
  if (base && (!/^\/[\w.-]+(?:\/[\w.-]+)*$/.test(base) || base.split('/').some(part => part === '.' || part === '..'))) {
    throw new Error('BLOG_BASE_PATH 需要使用 /仓库名 形式的 URL 路径')
  }
  const url = route => withBase(base, route.split('/').map(encodeURIComponent).join('/'))
  const posts = await readPosts(join(root, 'content/posts'))
  const now = Date.now()
  const published = posts.filter(post => post.timestamp <= now && post.visibility !== 'hidden')
  const articlePosts = published.filter(post => post.visibility === 'article')
  const browsablePosts = published.filter(post => post.visibility !== 'link')
  const categories = buildTaxonomy(browsablePosts, 'categories')
  const tags = buildTaxonomy(browsablePosts, 'tags')
  const routes = new Set([...walk(categories), ...walk(tags)].map(node => node.route))
  const publicDir = join(root, 'public')
  const katexRoot = dirname(fileURLToPath(import.meta.resolve('katex')))
  const katexCss = (await readFile(join(katexRoot, 'katex-swap.min.css'), 'utf8'))
    .replace(/,url\(fonts\/[^)]+\.(?:woff|ttf)\) format\("[^"]+"\)/g, '')
    .replaceAll('url(fonts/', `url(${withBase(base, 'assets/katex/fonts/')}`)
  const [common, lists, article] = await Promise.all(['style.css', 'lists.css', 'article.css'].map(file => readFile(join(publicDir, 'assets', file), 'utf8')))
  const minifyCss = css => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*([{};,])\s*/g, '$1').replace(/:\s+/g, ':').replace(/;}/g, '}').replace(/\s+/g, ' ').trim()
  const navigation = await readFile(join(publicDir, 'assets', 'navigation.js'))
  const navigationFile = `navigation.${createHash('sha256').update(navigation).digest('hex').slice(0, 12)}.js`
  const templates = createTemplates(config, url, assetPath => withBase(base, assetPath), routes, { common: minifyCss(common), lists: minifyCss(lists), article: minifyCss(article), katex: katexCss }, navigationFile)
  const cache = join(root, '.cache')
  await mkdir(cache, { recursive: true })
  const output = await mkdtemp(join(cache, 'site-'))
  const optimizeImage = createImageOptimizer(publicDir, output, join(cache, 'images'), path => withBase(base, path))
  const searchIndex = []
  let needsKatex = false

  async function writePage(route, html) {
    const folder = join(output, route)
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'index.html'), html)
  }

  try {
    await cp(publicDir, output, { recursive: true })
    await rename(join(output, 'assets', 'navigation.js'), join(output, 'assets', navigationFile))
    await writePage('', templates.home(articlePosts, categories, tags))
    await writePage('posts/', templates.archive(browsablePosts, categories, undefined, articlePosts))
    for (const category of categories) await writePage(category.route, templates.archive(browsablePosts, categories, category, articlePosts))
    await writePage('tags/', templates.tagIndex(tags))
    for (const node of walk(tags)) await writePage(node.route, templates.tagPage(node, tags))
    for (const post of published) {
      try {
        const rendered = await renderArticle(post, { base, optimizeImage })
        needsKatex ||= rendered.needsKatex
        await writePage(post.route, templates.article(post, rendered))
        if (post.visibility === 'article' || post.visibility === 'taxonomy') {
          searchIndex.push({
            url: url(post.route),
            title: post.title,
            summary: post.summary,
            categories: post.categories,
            tags: post.tags.map(path => path.join('/')),
            tagLinks: post.tags.map(path => {
              const segments = tagPathSegments(path).map(({ label, route }) => ({ label, url: url(route) }))
              if (segments.length === 1) return segments[0]
              return { label: path.join(' / '), url: segments.at(-1).url, segments }
            }),
            date: post.date,
            dateTime: post.dateTime,
            text: rendered.searchText,
          })
        }
      } catch (error) {
        throw new Error(`content/posts/${post.filename} ${error.message}`, { cause: error })
      }
    }
    if (needsKatex) {
      const target = join(output, 'assets', 'katex')
      await mkdir(target, { recursive: true })
      await cp(join(katexRoot, 'fonts'), join(target, 'fonts'), { recursive: true, filter: source => source === join(katexRoot, 'fonts') || source.endsWith('.woff2') })
      await cp(join(katexRoot, '..', 'LICENSE'), join(target, 'LICENSE'))
    }
    await writePage('search/', templates.search())
    await writeFile(join(output, 'assets', 'search-index.json'), JSON.stringify(searchIndex))
    await writeFile(join(output, '404.html'), templates.notFound())
    await writeFile(join(output, '.nojekyll'), '')
    const dist = join(root, 'dist')
    await rm(dist, { recursive: true, force: true })
    await rename(output, dist)
    console.log(`生成 ${published.length} 篇文章，输出到 dist/。`)
  } finally {
    await rm(output, { recursive: true, force: true })
  }
}

build().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
