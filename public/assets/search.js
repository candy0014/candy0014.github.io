const normalize = text => text.normalize('NFKC').toLowerCase()
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const searchTerms = query => normalize(query).split(/\s+/).filter(Boolean)
const pageListeners = new WeakMap()
let index

const loadIndex = () => fetch(new URL('./search-index.json', import.meta.url)).then(async response => {
  if (!response.ok) throw new Error('Search index unavailable')
  const posts = await response.json()
  return posts.map(post => ({
    ...post,
    titleMatch: normalize(post.title),
    metadataMatch: normalize([post.summary, ...post.categories, ...post.tags].join('\n')),
    bodyMatch: normalize(post.text),
  }))
})

function findPosts(posts, terms) {
  return posts.map(post => {
    let score = 0
    for (const term of terms) {
      if (post.titleMatch.includes(term)) score += 4
      else if (post.metadataMatch.includes(term)) score += 2
      else if (post.bodyMatch.includes(term)) score += 1
      else return null
    }
    return { post, score }
  }).filter(Boolean).sort((a, b) => b.score - a.score).map(match => match.post)
}

function originalRanges(text, ranges) {
  if (!ranges.length || /^[\x00-\x7f]*$/.test(text)) return ranges

  // Decompose before grouping so compatibility characters that compose together share a source range.
  let decomposed = ''
  const source = []
  let offset = 0
  for (const character of text) {
    const part = character.normalize('NFKD')
    decomposed += part
    const span = [offset, offset + character.length]
    for (let i = 0; i < part.length; i++) source.push(span)
    offset = span[1]
  }
  const spans = []
  for (const { segment, index } of graphemes.segment(decomposed)) {
    const span = [source[index][0], source[index + segment.length - 1][1]]
    const length = normalize(segment).length
    for (let i = 0; i < length; i++) spans.push(span)
  }
  return ranges.map(([start, end]) => [spans[start][0], spans[end - 1][1]])
}

export function matchRanges(text, query) {
  const lower = normalize(text)
  const ranges = []
  for (const term of searchTerms(query)) {
    let pos = 0
    while ((pos = lower.indexOf(term, pos)) !== -1) {
      ranges.push([pos, pos + term.length])
      pos += term.length
    }
  }
  ranges.sort((a, b) => a[0] - b[0])
  const merged = []
  for (const range of originalRanges(text, ranges)) {
    const prev = merged.at(-1)
    if (prev && range[0] <= prev[1]) prev[1] = Math.max(prev[1], range[1])
    else merged.push(range)
  }
  return merged
}

function appendHighlighted(target, text, query) {
  let cursor = 0
  for (const [start, end] of matchRanges(text, query)) {
    if (start > cursor) target.append(text.slice(cursor, start))
    const mark = document.createElement('mark')
    mark.textContent = text.slice(start, end)
    target.append(mark)
    cursor = end
  }
  if (cursor < text.length) target.append(text.slice(cursor))
}

export function extractSnippet(text, query, before = 36, after = 60, lower = normalize(text)) {
  let match
  for (const term of searchTerms(query)) {
    const pos = lower.indexOf(term)
    if (pos !== -1 && (!match || pos < match[0] || (pos === match[0] && pos + term.length > match[1]))) {
      match = [pos, pos + term.length]
    }
  }
  if (!match) return ''
  const [[first, last]] = originalRanges(text, [match])
  const segments = graphemes.segment(text)
  const start = segments.containing(Math.max(0, first - before)).index
  const tail = segments.containing(Math.min(text.length, last + after) - 1)
  const end = tail.index + tail.segment.length
  const slice = text.slice(start, end).replace(/\s+/g, ' ').trim()
  return `${start > 0 ? '…' : ''}${slice}${end < text.length ? '…' : ''}`
}

function resultRow(post, query) {
  const item = document.createElement('li')
  const article = document.createElement('article')
  article.className = 'post-row'
  const heading = document.createElement('h2')
  const link = document.createElement('a')
  link.href = post.url
  appendHighlighted(link, post.title, query)
  heading.append(link)
  const title = document.createElement('div')
  title.className = 'post-title'
  title.append(heading)
  if (post.tagLinks?.length) {
    const tags = document.createElement('span')
    tags.className = 'post-tags'
    for (const tag of post.tagLinks) {
      const path = document.createElement('span')
      path.className = 'post-tag'
      for (const [index, segment] of (tag.segments ?? [tag]).entries()) {
        if (index > 0) path.append(' / ')
        const tagLink = document.createElement('a')
        tagLink.href = segment.url
        tagLink.textContent = index === 0 ? `# ${segment.label}` : segment.label
        path.append(tagLink)
      }
      tags.append(path)
    }
    title.append(tags)
  }
  const meta = document.createElement('div')
  meta.className = 'post-meta'
  const date = document.createElement('time')
  date.dateTime = post.dateTime ?? post.date
  date.textContent = post.date
  meta.append(date)
  if (post.categories.length) meta.append(`· ${post.categories.join('、')}`)
  article.append(meta, title)
  const snippet = extractSnippet(post.text, query, 36, 60, post.bodyMatch)
  if (snippet || post.summary) {
    const summary = document.createElement('p')
    appendHighlighted(summary, snippet || post.summary, query)
    article.append(summary)
  }
  item.append(article)
  return item
}

export function initializeSearch(content) {
  const input = content.querySelector('#site-search')
  const results = content.querySelector('#search-results')
  const status = content.querySelector('#search-status')
  if (!input || !results || !status) return
  pageListeners.get(input)?.abort()
  const controller = new AbortController()
  pageListeners.set(input, controller)
  const { signal } = controller

  async function showResults(updateUrl = false) {
    if (!results.isConnected) return
    const query = input.value
    if (updateUrl) {
      const url = new URL(location.href)
      if (query.trim()) url.searchParams.set('q', query.trim())
      else url.searchParams.delete('q')
      history.replaceState(history.state, '', url)
    }
    try {
      index ??= loadIndex().catch(error => {
        index = undefined
        throw error
      })
      const posts = await index
      if (!results.isConnected || query !== input.value) return
      const matches = findPosts(posts, searchTerms(query))
      results.replaceChildren(...matches.map(post => resultRow(post, query)))
      status.textContent = matches.length ? `共 ${matches.length} 篇文章` : '没有找到相关文章。'
      const trail = document.querySelector('.breadcrumbs [aria-current="page"]')
      if (trail) {
        const trimmed = query.trim()
        trail.textContent = trimmed ? `搜索：${trimmed}` : '搜索'
        const first = matches[0]
        const snippet = first && extractSnippet(first.text, query, 8, 14, first.bodyMatch)
        if (snippet) {
          trail.append(' · ')
          appendHighlighted(trail, snippet, query)
        }
      }
    } catch {
      status.textContent = '搜索加载失败，请刷新页面重试。'
    }
  }

  input.value = new URLSearchParams(location.search).get('q')?.slice(0, input.maxLength) ?? ''
  input.addEventListener('input', event => {
    if (!event.isComposing) void showResults(true)
  }, { signal })
  input.addEventListener('compositionend', () => void showResults(true), { signal })
  input.form.addEventListener('submit', event => {
    if (!results.isConnected) return
    event.preventDefault()
    void showResults(true)
  }, { signal })
  document.addEventListener('blog:page-load', () => {
    if (!results.isConnected) controller.abort()
  }, { signal })
  status.textContent = '正在加载搜索结果…'
  void showResults()
}

