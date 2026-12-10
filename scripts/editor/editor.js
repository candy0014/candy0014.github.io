const get = id => document.getElementById(id)
const form = get('editor')
const saveButton = get('save')
const categories = get('categories')
const tags = get('tags')
const logs = get('logs')
const markdown = get('markdown')
const fieldIds = { title: 'title', date: 'date', slug: 'slug', summary: 'description', pin: 'pin', visibility: 'visibility', publishLog: 'publish-log' }
const visibilityNames = { article: '文章区可见', taxonomy: '分类/标签可见', link: '仅通过链接进入', hidden: '无法进入' }
let articles = []
let current
let dirty = false
let busy = false

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

function button(text, action) {
  const node = element('button', text)
  node.type = 'button'
  node.addEventListener('click', action)
  return node
}

function input(value, name) {
  const node = element('input')
  node.value = value
  node.setAttribute('aria-label', name)
  node.required = true
  return node
}

function field(name, node) {
  const label = element('label', name)
  label.append(node)
  return label
}

function status(message = '', error = false) {
  get('status').textContent = message
  get('status').toggleAttribute('data-error', error)
}

function setBusy(value) {
  busy = value
  get('editing').disabled = value
  get('new').disabled = value
  get('delete').disabled = value
  saveButton.disabled = value || !current
}

function change() {
  if (!dirty) status('有未保存的修改')
  dirty = true
}

function removable(row) {
  return button('移除', () => {
    row.remove()
    change()
  })
}

function addCategory(value = '') {
  const row = element('div', '', 'row')
  const name = input(value, '分类名称')
  row.append(field('名称', name), removable(row))
  categories.append(row)
  return name
}

function addTag(value = ['']) {
  const row = element('div', '', 'row')
  const levels = element('div', '', 'levels')
  const parts = Array.isArray(value) ? value : value.split(/(?<!\\)\//).map(part => part.replaceAll('\\/', '/'))
  row.original = value
  row.initialLevels = parts
  function appendLevel(part) {
    if (levels.childElementCount) levels.append(element('span', '›', 'hint'))
    const level = input(part, `标签第 ${levels.querySelectorAll('input').length + 1} 级`)
    levels.append(level)
    return level
  }
  for (const part of parts) appendLevel(part)
  const removeLevel = button('−', () => {
    if (levels.childElementCount <= 1) return
    levels.lastElementChild.remove()
    levels.lastElementChild.remove()
    removeLevel.disabled = levels.childElementCount <= 1
    change()
  })
  removeLevel.setAttribute('aria-label', '移除最后一级')
  removeLevel.disabled = parts.length <= 1
  const addLevel = button('+', () => {
    appendLevel('').focus()
    removeLevel.disabled = false
    change()
  })
  addLevel.setAttribute('aria-label', '添加一级标签')
  row.append(levels, addLevel, removeLevel, removable(row))
  tags.append(row)
  return levels.querySelector('input')
}

function addLog(entry = {}) {
  const row = element('div', '', 'log-row')
  const header = element('div', '', 'row')
  const date = input(entry.date ?? today(), '日志日期')
  const content = element('textarea', '', 'source')
  content.rows = 3
  content.spellcheck = false
  content.required = true
  content.value = entry.text ?? ''
  header.append(field('日期', date), removable(row))
  row.append(header, field('日志内容', content))
  logs.append(row)
  return content
}

function today() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short' }).format(new Date())
}

function show(article) {
  current = article
  dirty = false
  form.hidden = !article
  saveButton.disabled = busy || !article
  get('delete').hidden = !article?.id
  get('filename').value = article?.id?.split('/').at(-1).slice(0, -3) ?? ''
  get('file-path').textContent = article?.id ? `content/${article.id}` : ''
  get('document-title').textContent = article?.fields?.title || (article?.id ? '修正文章' : article ? '新建文章' : '选择一篇文章')
  renderList()
  if (!article) return
  const raw = typeof article.raw === 'string'
  get('visual').hidden = raw
  get('raw').hidden = !raw
  for (const id of Object.values(fieldIds)) get(id).disabled = raw
  markdown.value = article.body
  categories.replaceChildren()
  tags.replaceChildren()
  logs.replaceChildren()
  if (raw) {
    get('yaml').value = article.raw
    status(`请修正文件头后保存。${article.issue}`, true)
    return
  }
  for (const [key, id] of Object.entries(fieldIds)) {
    const node = get(id)
    if (node.type === 'checkbox') node.checked = article.fields[key]
    else node.value = article.fields[key]
  }
  get('pin').disabled = article.fields.visibility !== 'article'
  for (const value of article.fields.categories) addCategory(value)
  for (const value of article.fields.tags) addTag(value)
  for (const entry of article.fields.logs) addLog(entry)
  status()
}

function renderList() {
  const query = get('search').value.trim().toLowerCase()
  const visibility = get('filter').value
  const rows = articles.filter(article => (visibility === 'all' || article.visibility === visibility) &&
    `${article.title} ${article.id}`.toLowerCase().includes(query))
  get('articles').replaceChildren(...rows.map(article => {
    const item = element('li')
    const action = button('', () => openArticle(article.id))
    action.className = 'article-item'
    if (article.id === current?.id) action.setAttribute('aria-current', 'true')
    const meta = article.invalid ? `${article.id} · 文件头需要修正` : `${article.id} · ${article.date} · ${visibilityNames[article.visibility]}`
    action.append(element('span', article.title), element('small', meta))
    item.append(action)
    return item
  }))
}

async function request(method, id, payload) {
  const params = id ? '?' + new URLSearchParams({ id }) : ''
  const options = payload ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : { method }
  const response = await fetch('/api/articles' + params, options)
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}

async function refreshList() {
  articles = await request('GET')
  renderList()
}

function discard() {
  return !dirty || window.confirm('当前改动还没保存。要放弃这些改动吗？')
}

async function openArticle(id) {
  if (busy || current?.id === id && !dirty || !discard()) return
  setBusy(true)
  try {
    show(await request('GET', id))
  } catch (error) {
    status(error.message, true)
  } finally {
    setBusy(false)
  }
}

function newArticle() {
  if (busy || !discard()) return
  show({
    body: '',
    fields: { title: '', date: today(), summary: '', slug: '', pin: 0, visibility: 'article', publishLog: true, categories: [], tags: [], logs: [] },
  })
  get('filename').focus()
}

function fields() {
  const fields = {}
  for (const [key, id] of Object.entries(fieldIds)) {
    const node = get(id)
    fields[key] = node.type === 'checkbox' ? node.checked : node.value
  }
  fields.pin = Number(fields.pin)
  fields.categories = [...categories.querySelectorAll('input')].map(node => node.value.trim())
  fields.tags = [...tags.children].map(row => {
    const parts = [...row.querySelectorAll('input')].map(node => node.value.trim())
    return JSON.stringify(parts) === JSON.stringify(row.initialLevels) ? row.original : parts
  })
  fields.logs = [...logs.children].map(row => ({ date: row.querySelector('input').value.trim(), text: row.querySelector('textarea').value }))
  return fields
}

form.addEventListener('input', change)
form.addEventListener('submit', async event => {
  event.preventDefault()
  if (!current || busy) return
  const previousId = current.id
  const payload = { body: markdown.value, revision: current.revision, filename: get('filename').value }
  if (get('visual').hidden) payload.raw = get('yaml').value
  else payload.fields = fields()
  setBusy(true)
  try {
    const saved = await request(previousId ? 'PUT' : 'POST', previousId, payload)
    show(saved)
    await refreshList()
    status(previousId && saved.id !== previousId ? '已重命名并保存' : '已保存')
  } catch (error) {
    status(error.message, true)
  } finally {
    setBusy(false)
  }
})

get('delete').addEventListener('click', async () => {
  if (busy || !current?.id || !window.confirm(`将 content/${current.id} 移到本地回收目录吗？${dirty ? '\n当前未保存的改动会丢失。' : ''}`)) return
  setBusy(true)
  try {
    const result = await request('DELETE', current.id, { revision: current.revision })
    show()
    await refreshList()
    status(`已删除，原文件位于 ${result.recovered}`)
  } catch (error) {
    status(error.message, true)
  } finally {
    setBusy(false)
  }
})
get('new').addEventListener('click', newArticle)
get('search').addEventListener('input', renderList)
get('filter').addEventListener('change', renderList)
get('visibility').addEventListener('change', () => {
  const pin = get('pin')
  const articleVisible = get('visibility').value === 'article'
  pin.disabled = !articleVisible
  if (!articleVisible) pin.value = '0'
  change()
})
get('add-category').addEventListener('click', () => { addCategory().focus(); change() })
get('add-tag').addEventListener('click', () => { addTag().focus(); change() })
get('add-log').addEventListener('click', () => { addLog().focus(); change() })
window.addEventListener('beforeunload', event => {
  if (!dirty) return
  event.preventDefault()
  event.returnValue = ''
})
window.addEventListener('keydown', event => {
  if (!current || busy || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return
  event.preventDefault()
  form.requestSubmit()
})

refreshList().catch(error => status(error.message, true))
