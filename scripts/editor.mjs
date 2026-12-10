import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { link, lstat, mkdir, open, readdir, readFile, realpath, rename, unlink } from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isAlias, isMap, isSeq, Scalar } from 'yaml'
import { dateSource, parsePost, readFrontMatter, resolveAlias } from './content.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const content = join(root, 'content')
const folders = ['posts', 'drafts']
const host = '127.0.0.1'
const port = Number(process.env.BLOG_EDITOR_PORT ?? 4174)
const maxBytes = 4 * 1024 * 1024
const files = new Map()
for (const [path, type] of [
  ['/', 'text/html; charset=utf-8'],
  ['/style.css', 'text/css; charset=utf-8'],
  ['/editor.js', 'text/javascript; charset=utf-8'],
]) {
  const filename = path === '/' ? 'index.html' : path.slice(1)
  files.set(path, { type, body: await readFile(new URL(`./editor/${filename}`, import.meta.url)) })
}

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const version = source => createHash('sha256').update(source).digest('hex')

function filenameFor(value, current) {
  if (current !== undefined && (value === undefined || value === current)) return current
  const name = typeof value === 'string' ? value.trim().replace(/\.md$/i, '').normalize('NFC') : ''
  if (name !== current && !/^[\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)*$/u.test(name)) {
    throw new RequestError(400, '文件名可使用字母、数字、单个连字符或下划线')
  }
  return name
}

async function articlePath(id) {
  if (typeof id !== 'string' || !/^(?:posts|drafts)\/(?:[^/\\\u0000-\u001f]+\/)*[^/\\\u0000-\u001f]+\.md$/u.test(id) ||
      id.split('/').some(part => part === '..' || part === '.')) {
    throw new RequestError(400, '无效的文章文件名')
  }
  const file = join(content, id)
  const parent = await realpath(dirname(file))
  const directory = await realpath(content)
  if (parent !== join(directory, ...id.split('/').slice(0, -1))) {
    throw new RequestError(400, '文章目录必须位于 content 下，且不能使用符号链接')
  }
  return file
}

async function readArticle(file) {
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = await handle.stat()
    if (!stat.isFile()) throw new RequestError(400, '只能编辑普通 Markdown 文件')
    if (stat.size > maxBytes) throw new RequestError(413, 'Markdown 文件超过 4 MB')
    return { source: await handle.readFile('utf8'), mode: stat.mode & 0o777 }
  } finally {
    await handle.close()
  }
}

async function articleIds() {
  const entries = await Promise.all(folders.map(async folder => {
    const dir = join(content, folder)
    const info = await lstat(dir).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!info?.isDirectory()) return []
    return (await readdir(dir, { recursive: true, withFileTypes: true }))
      .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
      .map(entry => join(entry.parentPath, entry.name).slice(content.length + sep.length).split(sep).join('/'))
  }))
  return entries.flat().sort()
}

function fieldsFor({ data, yaml }) {
  const logs = resolveAlias(yaml.get('logs', true), yaml)
  return {
    title: data.title,
    date: dateSource(data.date, yaml.get('date', true), yaml),
    slug: data.slug ?? '',
    summary: data.summary ?? '',
    pin: data.pin ?? 0,
    listed: data.listed ?? true,
    publishLog: data.publishLog ?? true,
    categories: data.categories ?? [],
    tags: data.tags ?? [],
    logs: (data.logs ?? []).map(({ date, text }, index) => ({
      date: dateSource(date, resolveAlias(logs?.get(index, true), yaml)?.get('date', true), yaml),
      text,
    })),
  }
}

async function load(id) {
  const { source } = await readArticle(await articlePath(id))
  try {
    parsePost(source, id)
    const front = readFrontMatter(source)
    return { id, revision: version(source), fields: fieldsFor(front), body: front.source }
  } catch (error) {
    const match = source.replace(/^\uFEFF/, '')
    const boundary = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(match)
    if (!boundary || boundary.index !== 0) {
      return { id, revision: version(source), raw: '', body: match, issue: error.message }
    }
    return { id, revision: version(source), raw: boundary[1], body: match.slice(boundary[0].length), issue: error.message }
  }
}

async function listArticles() {
  const articles = await Promise.all((await articleIds()).map(async id => {
    try {
      const { source } = await readArticle(await articlePath(id))
      const post = parsePost(source, id)
      return { id, title: post.title, date: post.date, timestamp: post.timestamp }
    } catch {
      return { id, title: basename(id, '.md'), invalid: true }
    }
  }))
  return articles.sort((a, b) => Number(b.timestamp ?? 0) - Number(a.timestamp ?? 0) || a.id.localeCompare(b.id, 'zh-CN'))
}

function logNodes(yaml, previous, logs) {
  const sequence = yaml.get('logs', true)
  const old = resolveAlias(sequence, yaml)
  const used = new Set()
  return logs.map((entry, index) => {
    const originalIndex = previous.findIndex((item, position) => !used.has(position) &&
      item.date === entry.date && item.text.replace(/\r\n/g, '\n') === entry.text)
    const position = originalIndex >= 0 ? originalIndex : previous.length === logs.length && !used.has(index) ? index : -1
    if (position >= 0) used.add(position)
    const original = position >= 0 ? old?.get(position, true) : null
    if (originalIndex >= 0 && original && (!isAlias(sequence) || isAlias(original))) return original
    const resolved = resolveAlias(original, yaml)
    const row = isMap(resolved) ? resolved.clone() : yaml.createNode({})
    if (!isMap(original) || isAlias(sequence)) row.anchor = undefined
    for (const key of ['date', 'text']) {
      if (entry[key] !== previous[position]?.[key] || !row.has(key)) row.set(key, yaml.createNode(entry[key]))
    }
    return row
  })
}

function serialize(fields, body, oldSource, raw) {
  if (typeof body !== 'string') throw new RequestError(400, '正文需要填写 Markdown 文本')
  const newline = oldSource?.includes('\r\n') ? '\r\n' : '\n'
  const original = oldSource?.startsWith('\uFEFF') ? '\uFEFF' : ''
  const markdown = newline === '\r\n' ? body.replace(/\r?\n/g, '\r\n') : body
  if (typeof raw === 'string') {
    const header = raw.replace(/\r?\n/g, newline)
    return `${original}---${newline}${header}${header.endsWith('\n') ? '' : newline}---${newline}${markdown}`
  }
  if (!fields || !Array.isArray(fields.logs) || !Array.isArray(fields.categories) || !Array.isArray(fields.tags) ||
      !['title', 'date', 'slug', 'summary'].every(key => typeof fields[key] === 'string') ||
      fields.logs.some(entry => !entry || typeof entry.date !== 'string' || typeof entry.text !== 'string')) {
    throw new RequestError(400, '缺少文件头字段')
  }
  const front = readFrontMatter(oldSource ?? '---\n{}\n---\n')
  const previous = oldSource === undefined
    ? { slug: '', summary: '', pin: 0, listed: true, publishLog: true, categories: [], tags: [], logs: [] }
    : fieldsFor(front)
  const { yaml } = front
  const keys = ['title', 'date', 'slug', 'summary', 'pin', 'listed', 'publishLog', 'categories', 'tags', 'logs']
  const changed = keys.filter(key => JSON.stringify(fields[key]) !== JSON.stringify(previous[key]))
  if (oldSource !== undefined && !changed.length) {
    const header = front.header.endsWith('\n') || !markdown ? front.header : front.header + newline
    return header + (body === front.source.replace(/\r\n/g, '\n') ? front.source : markdown)
  }
  for (const key of changed) {
    const value = fields[key]
    if (key === 'logs') {
      if (!value.length) yaml.delete(key)
      else {
        const nodes = logNodes(yaml, previous.logs, value)
        const seq = yaml.get('logs', true)
        if (isSeq(seq)) seq.items = nodes
        else {
          const list = yaml.createNode([])
          list.items = nodes
          yaml.set(key, list)
        }
      }
    } else if (['slug', 'summary'].includes(key) && value === '') {
      yaml.delete(key)
    } else {
      const old = yaml.get(key, true)
      const fresh = yaml.createNode(value)
      if (old && !isAlias(old)) {
        for (const property of ['anchor', 'comment', 'commentBefore', 'spaceBefore']) {
          if (old[property] !== undefined) fresh[property] = old[property]
        }
      }
      if (old instanceof Scalar && typeof value === 'string' && typeof old.value !== 'string') fresh.type = Scalar.QUOTE_SINGLE
      yaml.set(key, fresh)
    }
  }
  return `${original}---${newline}${yaml.toString({ lineWidth: 0 }).replace(/\n/g, newline)}---${newline}${markdown}`
}

async function assertRevision(file, expected) {
  if (version((await readArticle(file)).source) !== expected) {
    throw new RequestError(409, '文件已在其他地方修改，请重新打开后再保存')
  }
}

async function replaceFile(file, source, mode, previous) {
  const temporary = join(dirname(file), `.editor-${randomUUID()}.tmp`)
  const handle = await open(temporary, 'wx', mode)
  try {
    try {
      await handle.writeFile(source, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    if (previous) await assertRevision(previous.file, previous.revision)
    if (previous?.file === file) {
      await rename(temporary, file)
      return
    }
    // A hard link installs the new name only if nothing already occupies it.
    await link(temporary, file)
    if (previous) {
      try {
        await assertRevision(previous.file, previous.revision)
        await unlink(previous.file)
      } catch (error) {
        await unlink(file)
        throw error
      }
    }
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error })
  }
}

async function save(id, payload, creating) {
  const file = await articlePath(id)
  const old = creating ? undefined : await readArticle(file)
  if (old && version(old.source) !== payload.revision) {
    throw new RequestError(409, '文件已在其他地方修改，请重新打开后再保存')
  }
  const targetId = creating ? id : id.slice(0, id.lastIndexOf('/') + 1) + filenameFor(payload.filename, basename(id, '.md')) + '.md'
  const target = targetId === id ? file : await articlePath(targetId)
  if (!payload.fields && typeof payload.raw !== 'string') throw new RequestError(400, '缺少文件头')
  let source, post
  try {
    source = serialize(payload.fields, payload.body, old?.source, payload.raw)
    post = parsePost(source, targetId)
  } catch (error) {
    throw new RequestError(400, error.message)
  }
  if (Buffer.byteLength(source) > maxBytes) throw new RequestError(413, 'Markdown 文件超过 4 MB')
  if (id.startsWith('posts/')) {
    for (const other of await articleIds()) {
      if (other === id || !other.startsWith('posts/')) continue
      const { source: existing } = await readArticle(await articlePath(other))
      let slug
      try {
        slug = parsePost(existing, other).slug
      } catch {
        continue
      }
      if (slug === post.slug) throw new RequestError(409, `链接名与 ${other} 重复`)
    }
  }
  const fields = fieldsFor(readFrontMatter(source))
  if (targetId !== id || source !== old?.source) {
    await replaceFile(target, source, old?.mode ?? 0o644, old && { file, revision: payload.revision })
  }
  return { id: targetId, revision: version(source), fields, body: post.source }
}

async function remove(id, revision) {
  const file = await articlePath(id)
  const trash = join(root, '.cache', 'editor-trash')
  await mkdir(trash, { recursive: true })
  const directory = await realpath(root)
  if (await realpath(trash) !== join(directory, '.cache', 'editor-trash')) {
    throw new RequestError(400, '回收目录不能使用符号链接')
  }
  const recovered = join(trash, `${randomUUID()}-${basename(file)}`)
  if (version((await readArticle(file)).source) !== revision) {
    throw new RequestError(409, '文件已在其他地方修改，请重新打开后再删除')
  }
  await rename(file, recovered)
  return { recovered: `.cache/editor-trash/${basename(recovered)}` }
}

async function readJson(req) {
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > maxBytes * 6 + 65536) throw new RequestError(413, '请求内容过大')
    chunks.push(chunk)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
    return value
  } catch {
    throw new RequestError(400, '请求内容必须是 JSON 对象')
  }
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data))
}

let pendingWrite = Promise.resolve()
export async function handleEditorRequest(req, res, local) {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
  try {
    if (req.headers.host !== local || req.headers['sec-fetch-site'] === 'cross-site') {
      throw new RequestError(403, '请从终端显示的本机地址打开编辑器')
    }
    const url = new URL(req.url, `http://${local}`)
    const id = url.searchParams.get('id')
    const asset = files.get(url.pathname)
    if (req.method === 'GET' && asset) {
      res.writeHead(200, { 'Content-Type': asset.type }).end(asset.body)
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/articles') {
      json(res, 200, id === null ? await listArticles() : await load(id))
      return
    }
    if (url.pathname !== '/api/articles' || !['POST', 'PUT', 'DELETE'].includes(req.method)) {
      throw new RequestError(404, '找不到页面')
    }
    if (req.headers.origin !== `http://${local}` || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
      throw new RequestError(403, '请从本机编辑器页面提交修改')
    }
    const payload = await readJson(req)
    if (req.method === 'POST' && !folders.includes(payload.folder)) {
      throw new RequestError(400, '请选择文章或草稿目录')
    }
    const operation = pendingWrite.then(async () => {
      if (req.method === 'POST') {
        const filename = filenameFor(payload.filename)
        const directory = join(content, payload.folder)
        await mkdir(directory, { recursive: true })
        return save(`${payload.folder}/${filename}.md`, payload, true)
      }
      return req.method === 'PUT' ? save(id, payload, false) : remove(id, payload.revision)
    })
    pendingWrite = operation.catch(() => {})
    json(res, req.method === 'POST' ? 201 : 200, await operation)
  } catch (error) {
    if (error.status) json(res, error.status, { error: error.message })
    else if (error.code === 'ENOENT') json(res, 404, { error: '文章文件已不存在' })
    else if (error.code === 'ELOOP' || error.code === 'ENOTDIR') json(res, 400, { error: '只能编辑普通 Markdown 文件' })
    else if (error.code === 'EEXIST') json(res, 409, { error: '同名文件已存在，请换一个文件名' })
    else {
      console.error(error)
      json(res, 500, { error: '文件操作失败，详情见终端' })
    }
  }
}

const server = createServer((req, res) => handleEditorRequest(req, res, `${host}:${server.address().port}`))
server.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? `端口 ${port} 已被占用，可用 BLOG_EDITOR_PORT 指定其他端口` : error.message)
  process.exitCode = 1
})
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(port, host, () => console.log(`文章编辑器 http://${host}:${server.address().port}/`))
}
