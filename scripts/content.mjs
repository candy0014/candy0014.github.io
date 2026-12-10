import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { isAlias, parseDocument } from 'yaml'

const byName = new Intl.Collator('zh-CN', { numeric: true })
const zonedDate = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/
const defaultDateOffset = '+08:00'

function parseDate(value, field = 'date') {
  const source = typeof value === 'string' ? value.trim() : ''
  const iso = zonedDate.exec(source)
  let date = source
  let calendarDate, dateTime, publicationTime
  if (iso) {
    calendarDate = iso[1]
    date = calendarDate
    dateTime = publicationTime = source
  } else {
    const parts = source.split(/[^\p{Nd}]+/u)
    const [year, month, day, hour, minute, second] = parts.map(part => part.padStart(2, '0'))
    if (parts.length <= 6 && /^\d{4}$/.test(parts[0]) && year !== '0000' &&
        parts.slice(1).every(part => /^\d{1,2}$/.test(part)) && Number(hour ?? 0) < 24) {
      calendarDate = `${year}-${month ?? '01'}-${day ?? '01'}`
      const clock = `${hour ?? '00'}:${minute ?? '00'}${second === undefined ? '' : `:${second}`}`
      publicationTime = `${calendarDate}T${clock}${defaultDateOffset}`
      dateTime = hour === undefined ? [year, month, day].slice(0, parts.length).join('-') : publicationTime
    }
  }
  const timestamp = Date.parse(publicationTime)
  if (!Number.isFinite(timestamp) || new Date(calendarDate).toISOString().slice(0, 10) !== calendarDate) {
    throw new Error(`${field} 需要填写有效的年、月、日、时、分、秒的前缀，相邻数字用非数字字符分隔，也可使用带时区的 ISO 8601 时间`)
  }
  return { timestamp, date, dateTime }
}

function labels(values, field) {
  if (values === undefined) return []
  if (!Array.isArray(values)) throw new Error(`${field} 需要使用 YAML 列表`)
  return [...new Set(values.map(value => {
    if (typeof value !== 'string') throw new Error(`${field} 的每一项都需要是文本`)
    const name = value.trim().normalize('NFC')
    if (!validLabel(name) || name.includes('/')) throw new Error(`${field} 包含无效名称 ${value}`)
    return name
  }))]
}

function validLabel(name) {
  return name && name !== '.' && name !== '..' && !/[\\\p{Cc}]/u.test(name)
}

function tagPaths(values = []) {
  if (!Array.isArray(values)) throw new Error('tags 需要使用 YAML 列表')
  const paths = new Map()
  for (const value of values) {
    // Arrays state the hierarchy explicitly. Strings use the legacy slash separator with \/ as a literal slash.
    const parts = typeof value === 'string' ? value.split(/(?<!\\)\//).map(part => part.replaceAll('\\/', '/')) : value
    if (!Array.isArray(parts) || !parts.length || parts.some(part => typeof part !== 'string' || !validLabel(part.trim()))) {
      throw new Error(`tags 包含无效名称 ${JSON.stringify(value)}`)
    }
    const path = parts.map(part => part.trim().normalize('NFC'))
    paths.set(JSON.stringify(path), path)
  }
  return [...paths.values()]
}

function text(value, field, fallback) {
  if (value === undefined && fallback !== undefined) return fallback
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${field} 需要填写文本`)
  return value.trim()
}

export const resolveAlias = (node, yaml) => isAlias(node) ? node.resolve(yaml) : node

export function dateSource(value, node, yaml) {
  // Keep the original digits and separators when YAML interprets the date as a number.
  return typeof value === 'number' ? resolveAlias(node, yaml)?.source : value
}

function parseLogs(data, yaml, published) {
  const { logs = [], publishLog = true } = data
  if (typeof publishLog !== 'boolean') throw new Error('publishLog 需要使用 true 或 false')
  if (!Array.isArray(logs)) throw new Error('logs 需要使用 YAML 列表')
  const nodes = resolveAlias(yaml.get('logs', true), yaml)
  const entries = logs.map((entry, index) => {
    const field = `logs 第 ${index + 1} 项`
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`${field}需要填写 date 和 text`)
    const node = resolveAlias(nodes?.get(index, true), yaml)
    const date = dateSource(entry.date, node?.get('date', true), yaml)
    return { ...parseDate(date, `${field}的 date`), text: text(entry.text, `${field}的 text`) }
  })
  if (publishLog) entries.push({ ...published, text: '发布文章' })
  return entries.sort((a, b) => a.timestamp - b.timestamp)
}

export function readFrontMatter(source) {
  const clean = source.replace(/^\uFEFF/, '')
  const match = clean.match(/^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m)
  if (!match || match.index !== 0) throw new Error('文件开头需要使用 --- 包围 YAML 元数据')
  const yaml = parseDocument(match[1])
  for (const warning of yaml.warnings) process.emitWarning(warning)
  if (yaml.errors.length) throw yaml.errors[0]
  const data = yaml.toJS({ maxAliasCount: 20 })
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('YAML 元数据需要使用键值对')
  return {
    yaml, data, source: clean.slice(match[0].length),
    header: source.slice(0, source.length - clean.length + match[0].length),
    lineOffset: match[0].split('\n').length - 1,
  }
}

export function parsePost(source, filename) {
  const { yaml, data, source: body, lineOffset } = readFrontMatter(source)
  const title = text(data.title, 'title')
  const slug = text(data.slug, 'slug', basename(filename, '.md')).normalize('NFC')
  if (!/^[\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)*$/u.test(slug)) throw new Error(`无效的文章 slug ${slug}`)
  const pin = data.pin ?? 0
  const listed = data.listed ?? true
  const visibility = data.visibility ?? (listed ? 'article' : 'link')
  if (!Number.isSafeInteger(pin) || pin < 0) throw new Error('pin 需要使用非负整数')
  if (typeof listed !== 'boolean') throw new Error('listed 需要使用 true 或 false')
  if (!['article', 'taxonomy', 'link', 'hidden'].includes(visibility)) {
    throw new Error('visibility 需要使用 article、taxonomy、link 或 hidden')
  }
  if (visibility !== 'article' && pin !== 0) throw new Error('只有文章区可见的文章可以设置置顶权重')
  const published = parseDate(dateSource(data.date, yaml.get('date', true), yaml))
  const categories = labels(data.categories, 'categories')
  const tags = tagPaths(data.tags)
  if (visibility === 'taxonomy' && !categories.length && !tags.length) {
    throw new Error('分类/标签可见的文章需要至少添加一个分类或标签')
  }
  return {
    filename, title, slug, pin, visibility,
    ...published,
    logs: parseLogs(data, yaml, published),
    summary: text(data.summary, 'summary', ''),
    categories,
    tags,
    route: `posts/${slug}/`,
    source: body,
    lineOffset,
  }
}

export async function readPosts(folder) {
  const posts = []
  const slugs = new Set()
  const filenames = (await readdir(folder, { recursive: true })).filter(file => file.endsWith('.md')).sort()
  for (const filename of filenames) {
    try {
      const post = parsePost(await readFile(join(folder, filename), 'utf8'), filename)
      if (slugs.has(post.slug)) throw new Error(`重复的文章 slug ${post.slug}`)
      slugs.add(post.slug)
      posts.push(post)
    } catch (error) {
      throw new Error(`content/posts/${filename} ${error.message}`, { cause: error })
    }
  }
  return posts.sort((a, b) => b.pin - a.pin || b.timestamp - a.timestamp || byName.compare(a.title, b.title))
}

export function taxonomyRoute(kind, path) {
  const segments = path.map(part => {
    // A standalone path segment keeps literal slashes out of both URLs and output directories.
    if (part.includes('/')) return `~s-${Buffer.from(part).toString('hex')}`
    return /^[.~]|^index\.html$/i.test(part) ? `~${part}` : part
  })
  const root = kind === 'categories' ? 'posts/by-category' : kind
  return `${root}/${segments.join('/')}/`
}

export function tagPathSegments(path) {
  return path.map((label, index) => ({ label, route: taxonomyRoute('tags', path.slice(0, index + 1)) }))
}

export function buildTaxonomy(posts, kind) {
  const root = new Map()
  for (const post of posts) {
    for (const label of post[kind]) {
      let level = root
      const parts = kind === 'tags' ? label : [label]
      for (const [index, name] of parts.entries()) {
        if (!level.has(name)) {
          const path = parts.slice(0, index + 1)
          level.set(name, { name, path, route: taxonomyRoute(kind, path), posts: new Set(), children: new Map() })
        }
        const node = level.get(name)
        node.posts.add(post)
        level = node.children
      }
    }
  }
  return sortLevel(root)
}

function sortLevel(level) {
  return [...level.values()].sort((a, b) => byName.compare(a.name, b.name)).map(node => ({
    ...node, posts: [...node.posts], children: sortLevel(node.children),
  }))
}
