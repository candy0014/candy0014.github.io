(() => {
  const base = document.currentScript.dataset.blogBase
  const scriptPath = document.currentScript.getAttribute('src')
  const region = '[data-blog-content]'
  const documents = new Map()
  const navigation = window.navigation
  let cancelHover = () => {}
  let pageAbort
  let browse
  let updatingBrowseHistory = false
  const tagBranches = new Map()
  const homeTagBranches = new Map()
  let tagScrollTop = 0

  function enhanceTagDirectory(directory, signal) {
    const branches = directory.classList.contains('home-tag-directory') ? homeTagBranches : tagBranches
    for (const button of directory.querySelectorAll('.tag-disclosure')) {
      const children = directory.querySelector(`#${button.getAttribute('aria-controls')}`)
      if (!children) continue
      function setExpanded(expanded) {
        button.setAttribute('aria-expanded', String(expanded))
        children.hidden = !expanded
      }
      const route = button.dataset.tagRoute
      setExpanded(branches.get(route) ?? false)
      button.hidden = false
      button.addEventListener('click', () => {
        const expanded = children.hidden
        setExpanded(expanded)
        branches.set(route, expanded)
      }, { signal })
    }
  }

  function enhanceBrowseMenu(menu, directory, signal) {
    const trigger = menu.querySelector('.browse-trigger')
    const tags = directory.classList.contains('tag-directory')
    let openedByTrigger = false
    let leaveTimer

    function open() {
      if (menu.open) return
      menu.open = true
      if (tags) directory.scrollTop = tagScrollTop
    }

    function close(restoreFocus = false) {
      clearTimeout(leaveTimer)
      openedByTrigger = false
      if (restoreFocus && directory.contains(document.activeElement)) trigger.focus({ preventScroll: true })
      menu.open = false
    }

    menu.addEventListener('pointerenter', event => {
      clearTimeout(leaveTimer)
      if (event.pointerType === 'mouse') open()
    }, { signal })
    menu.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'mouse' || !menu.open) return
      clearTimeout(leaveTimer)
      leaveTimer = setTimeout(() => close(true), 120)
    }, { signal })
    menu.addEventListener('focusout', event => {
      if (!openedByTrigger && !menu.contains(event.relatedTarget) && !menu.matches(':hover')) close()
    }, { signal })
    trigger.addEventListener('click', event => {
      event.preventDefault()
      if (openedByTrigger && menu.open) close()
      else {
        openedByTrigger = true
        open()
      }
    }, { signal })
    menu.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !menu.open) return
      event.preventDefault()
      close(true)
    }, { signal })
    document.addEventListener('pointerdown', event => {
      if (menu.open && !menu.contains(event.target)) close()
    }, { signal, passive: true })
    if (tags) directory.addEventListener('scroll', () => {
      if (menu.open) tagScrollTop = directory.scrollTop
    }, { signal, passive: true })
    signal.addEventListener('abort', () => clearTimeout(leaveTimer), { once: true })
  }

  function prepareBrowse(content, signal) {
    const index = content.querySelector('[data-browse-index]')
    if (!index) return
    let data
    try {
      data = JSON.parse(index.content.textContent)
    } catch {
      return
    }
    const results = content.querySelector('[data-browse-results]')
    const stored = content.querySelector('[data-browse-posts]').content
    const rows = new Map(Array.from([...results.children, ...stored.children], row => [row.dataset.browsePost, row]))
    const directory = content.querySelector('.browse-directory')
    enhanceBrowseMenu(directory.closest('.browse-menu'), directory, signal)
    const branches = Array.from(directory.querySelectorAll('.tag-disclosure'), button => ({
      button,
      path: new URL(button.nextElementSibling.href).pathname,
      children: directory.querySelector(`#${button.getAttribute('aria-controls')}`),
    }))
    const crumbs = content.querySelector('.breadcrumbs')
    const home = crumbs.firstElementChild
    const separator = crumbs.querySelector('.breadcrumb-separator')
    const header = content.querySelector('[data-browse-heading]')
    const recent = content.querySelector('[data-browse-recent]')
    const empty = content.querySelector('[data-browse-empty]')
    const links = new Map(Array.from(directory.querySelectorAll('.directory-link'), link => [new URL(link.href).pathname, link]))
    let active = directory.querySelector('[aria-current="page"]')
    let currentPath = location.pathname
    return {
      canShow(url) {
        return url.origin === location.origin && !url.search && !url.hash && Object.hasOwn(data.views, url.pathname)
      },
      show(url) {
        const path = url.pathname
        if (path === currentPath) return
        currentPath = path
        const view = data.views[path]
        const next = links.get(path)
        active?.removeAttribute('aria-current')
        next?.setAttribute('aria-current', 'page')
        active = next
        for (const branch of branches) {
          if (path === branch.path || !path.startsWith(branch.path)) continue
          branch.button.setAttribute('aria-expanded', 'true')
          branch.children.hidden = false
        }

        header.querySelector('h1').textContent = view.heading
        header.querySelector('p').textContent = view.summary
        document.title = `${view.title} · ${data.siteTitle}`
        crumbs.replaceChildren(home)
        for (const [href, label] of view.trail) {
          const link = document.createElement('a')
          link.href = href
          link.textContent = label
          crumbs.append(separator.cloneNode(true), link)
        }
        const current = document.createElement('span')
        current.setAttribute('aria-current', 'page')
        current.textContent = view.title
        crumbs.append(separator.cloneNode(true), current)
        if (recent) recent.hidden = !view.recent
        const nextRows = view.posts.map(id => rows.get(id))
        const wanted = new Set(nextRows)
        for (const row of [...results.children]) {
          if (!wanted.has(row)) row.remove()
        }
        let cursor = results.firstElementChild
        for (const row of nextRows) {
          if (row === cursor) cursor = cursor.nextElementSibling
          else results.insertBefore(row, cursor)
        }
        empty.hidden = view.posts.length > 0
      },
    }
  }

  function enhancePage(content) {
    pageAbort?.abort()
    pageAbort = new AbortController()
    const { signal } = pageAbort
    const tagDirectory = content.querySelector('.tag-directory')
    if (tagDirectory) enhanceTagDirectory(tagDirectory, signal)

    // Code block copy button
    for (const pre of content.querySelectorAll('.prose pre')) {
      let wrapper = pre.parentElement
      if (!wrapper?.classList.contains('code-block')) {
        wrapper = document.createElement('div')
        wrapper.className = 'code-block'
        pre.replaceWith(wrapper)
        wrapper.append(pre)
      }
      if (wrapper.querySelector('.copy-code')) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'copy-code'
      button.textContent = '复制'
      button.setAttribute('aria-label', '复制代码')
      button.addEventListener('click', async () => {
        const code = pre.querySelector('code')?.textContent ?? pre.textContent ?? ''
        try {
          await navigator.clipboard.writeText(code)
          button.textContent = '已复制'
          button.setAttribute('data-copied', '')
          setTimeout(() => {
            button.textContent = '复制'
            button.removeAttribute('data-copied')
          }, 1600)
        } catch {
          button.textContent = '失败'
        }
      }, { signal })
      wrapper.append(button)
    }

    // Desktop TOC active heading highlight
    const toc = content.querySelector('.desktop-toc')
    if (toc) {
      const links = new Map()
      for (const a of toc.querySelectorAll('a[href^="#"]')) {
        try { links.set(decodeURIComponent(a.getAttribute('href').slice(1)), a) } catch {}
      }
      const headings = [...content.querySelectorAll('.prose :is(h1,h2,h3,h4,h5,h6)[id]')].filter(h => links.has(h.id))
      if (headings.length) {
        let currentId = headings[0].id
        const setActive = id => {
          currentId = id
          for (const [key, link] of links) {
            if (key === id) link.setAttribute('aria-current', 'location')
            else link.removeAttribute('aria-current')
          }
        }
        setActive(currentId)
        const observer = new IntersectionObserver(entries => {
          const visible = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
          if (visible.length) setActive(visible[0].target.id)
        }, { rootMargin: '-64px 0px -70% 0px' })
        for (const h of headings) observer.observe(h)
        signal.addEventListener('abort', () => observer.disconnect(), { once: true })
      }
    }
  }

  function pageKey(url) {
    return url.origin + url.pathname + url.search
  }

  function canLoad(url) {
    if (url.origin !== location.origin || !url.pathname.startsWith(base)) return false
    const path = url.pathname.slice(base.length)
    return !path || /^(?:posts|tags|search)(?:\/[^/]+)*\/$/.test(path)
  }

  function loadPage(url, speculative = false) {
    const key = pageKey(url)
    const existing = documents.get(key)
    if (existing && (Date.now() - existing.time < 15000 || (speculative && existing.pending))) return existing.promise
    if (speculative && [...documents.values()].filter(entry => entry.pending).length >= 2) return

    const entry = { time: Date.now(), pending: true }
    entry.promise = (async () => {
      try {
        const response = await fetch(key, { signal: AbortSignal.timeout(6000), priority: speculative ? 'low' : 'high' })
        if (!response.ok || response.redirected || !response.headers.get('content-type')?.includes('text/html')) return null
        const html = await response.text()
        entry.ready = true
        return html
      } catch {
        return null
      } finally {
        entry.pending = false
        if (!entry.ready && documents.get(key) === entry) documents.delete(key)
        else if (documents.size > 10) {
          const oldest = [...documents].find(([, value]) => !value.pending)
          if (oldest) documents.delete(oldest[0])
        }
      }
    })()
    documents.set(key, entry)
    return entry.promise
  }

  function parsePage(html) {
    if (!html) return null
    // Keep fetched HTML inert until it is inserted into the live document.
    const template = document.createElement('template')
    template.innerHTML = html
    const root = template.content
    const content = root.querySelector(region)
    const title = root.querySelector('title')
    const header = root.querySelector('.site-nav')
    const incomingScript = root.querySelector('script[data-blog-base]')
    if (!content || !title || !header || incomingScript?.getAttribute('src') !== scriptPath || content.querySelector('script')) return null
    return { content, title: title.textContent, head: [...root.querySelectorAll('[data-blog-page]')], header }
  }

  function intentLink(event) {
    const a = event.target.closest?.('a[href]')
    if (!a || a.hasAttribute('download') || (a.target && a.target !== '_self') || a.getAttribute('rel')?.split(/\s+/).includes('external')) return
    const url = new URL(a.href)
    if (canLoad(url) && pageKey(url) !== pageKey(location)) return a
  }

  function prefetch(event, delayed) {
    const connection = navigator.connection
    if (connection?.saveData || /2g/.test(connection?.effectiveType ?? '') || !navigator.onLine) return
    const link = intentLink(event)
    if (!link || (delayed && link.contains(event.relatedTarget))) return
    const url = new URL(link.href)
    if (browse?.canShow(url)) return
    cancelHover()
    const run = () => { void loadPage(url, true) }
    if (delayed) {
      const timer = setTimeout(run, 80)
      const eventType = event.type === 'focusin' ? 'focusout' : 'pointerleave'
      cancelHover = () => {
        clearTimeout(timer)
        link.removeEventListener(eventType, cancelHover)
      }
      link.addEventListener(eventType, cancelHover, { once: true })
    } else {
      run()
    }
  }

  function initializePage(content) {
    const search = content.dataset.blogSearch
    enhancePage(content)
    browse = prepareBrowse(content, pageAbort.signal)
    if (search) void import(search).then(module => module.initializeSearch(content)).catch(() => {})
  }

  function swapPage(page) {
    for (const node of document.head.querySelectorAll('[data-blog-page]')) node.remove()
    document.head.append(...page.head.map(node => document.importNode(node, true)))
    document.title = page.title

    const active = page.header.querySelector('[aria-current="page"]')?.getAttribute('href')
    for (const link of document.querySelectorAll('.site-nav a')) {
      if (link.getAttribute('href') === active) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
    const content = document.querySelector(region)
    const tools = content.querySelector('.page-tools')
    const nextTools = page.content.querySelector('.page-tools')
    content.className = page.content.className
    const wasSearch = Boolean(content.dataset.blogSearch)
    for (const node of [...content.childNodes]) {
      if (node !== tools) node.remove()
    }
    if (tools && nextTools) {
      tools.querySelector('.breadcrumbs').replaceWith(document.importNode(nextTools.querySelector('.breadcrumbs'), true))
      if (wasSearch && !page.content.dataset.blogSearch) tools.querySelector('input[type="search"]').value = ''
    }
    for (const node of page.content.childNodes) {
      if (tools && node === nextTools) continue
      content.append(document.importNode(node, true))
    }
    if (page.content.dataset.blogSearch) content.dataset.blogSearch = page.content.dataset.blogSearch
    else delete content.dataset.blogSearch
    const focus = document.activeElement
    if (focus === document.body || focus?.closest('.site-nav')) content.focus({ preventScroll: true })
    document.dispatchEvent(new Event('blog:page-load'))
    initializePage(content)
  }

  const initial = document.querySelector(region)
  if (initial) initializePage(initial)

  const canIntercept = navigation && 'intercept' in (globalThis.NavigateEvent?.prototype ?? {})
  let visiblePage = viewKey(location)
  document.addEventListener('click', event => {
    if (!browse || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = event.target.closest?.('.browse-menu .directory-link[href]')
    if (!link) return
    const url = new URL(link.href)
    if (!browse.canShow(url)) return
    if (pageKey(url) === pageKey(location)) {
      event.preventDefault()
      return
    }
    updatingBrowseHistory = true
    try {
      history.pushState(null, '', url)
    } finally {
      updatingBrowseHistory = false
    }
    event.preventDefault()
    cancelHover()
    visiblePage = viewKey(url)
    browse.show(url)
  })
  if (!canIntercept) {
    window.addEventListener('popstate', () => {
      const url = new URL(location.href)
      if (browse?.canShow(url)) {
        visiblePage = viewKey(url)
        browse.show(url)
      }
    })
  }

  document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return
    const tag = document.activeElement?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return
    const searchInput = document.querySelector('#site-search')
    if (!searchInput) return
    event.preventDefault()
    searchInput.focus()
    searchInput.select()
  })

  // Browsers without the Navigation API keep native link, form and history behavior.
  // They can still use the platform's own prefetch cache.
  if (!canIntercept) {
    const rules = document.createElement('script')
    rules.type = 'speculationrules'
    rules.textContent = JSON.stringify({ prefetch: [{
      where: { selector_matches: '.site-nav a, .post-list h2 a, .post-list h3 a, .taxonomy-list a, .home-tag-directory a, .section-heading a' },
      eagerness: 'moderate',
    }] })
    document.head.append(rules)
    return
  }

  document.addEventListener('pointerover', event => {
    if (event.pointerType !== 'touch') prefetch(event, true)
  }, { passive: true })
  document.addEventListener('focusin', event => prefetch(event, true), { passive: true })
  document.addEventListener('pointerdown', event => {
    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) prefetch(event, false)
  }, { passive: true })

  function viewKey(url) {
    return url.pathname === `${base}search/` ? pageKey(url) : url.origin + url.pathname
  }

  let fullNavigation = false
  function showPage(url, html) {
    const page = parsePage(html)
    if (!page) {
      fullNavigation = true
      location.reload()
      return
    }
    visiblePage = viewKey(url)
    swapPage(page)
  }

  function interceptPage(event, url) {
    let html
    const options = {
      focusReset: 'manual',
      async handler() {
        try {
          const incoming = html ?? await loadPage(url)
          if (!event.signal.aborted) showPage(url, incoming)
        } catch {
          fullNavigation = true
          location.reload()
        }
      },
    }
    if (event.cancelable) {
      // Newer browsers can keep the old URL until the target HTML is ready.
      options.precommitHandler = async () => { html = await loadPage(url) }
    }
    event.intercept(options)
  }

  navigation.addEventListener('navigate', event => {
    if (!event.canIntercept || event.hashChange || event.downloadRequest != null || event.formData ||
        event.navigationType === 'reload' || fullNavigation || updatingBrowseHistory) return
    const url = new URL(event.destination.url)
    if (!canLoad(url) || viewKey(url) === visiblePage) return
    if (browse?.canShow(url)) {
      const currentBrowse = browse
      cancelHover()
      event.intercept({
        focusReset: 'manual',
        scroll: event.navigationType === 'traverse' ? 'after-transition' : 'manual',
        handler() {
          visiblePage = viewKey(url)
          currentBrowse.show(url)
        },
      })
      return
    }
    const current = document.querySelector(region)
    if (url.pathname === `${base}search/` && current?.dataset.blogSearch) {
      event.intercept({
        focusReset: 'manual',
        handler() {
          visiblePage = viewKey(url)
          initializePage(current)
        },
      })
      return
    }
    cancelHover()
    interceptPage(event, url)
  })
})()
