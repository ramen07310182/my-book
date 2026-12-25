const grid = document.querySelector('#grid')
const search = document.querySelector('#search')
const tabs = document.querySelectorAll('nav button')
const series = new URLSearchParams(location.search).get('series')
// Optional shelf inside a series, for a novel published in several parts.
const group = series && new URLSearchParams(location.search).get('group')
const seriesLink = (name, inner) => './index.html?series=' + encodeURIComponent(name) +
  (inner ? '&group=' + encodeURIComponent(inner) : '')
const normalize = s => s.normalize('NFKC').toLowerCase()
let works = [], type = 'all', novelList = false

const bookId = new URLSearchParams(location.search).get('book')
let selectedBook
function readingState(w) {
  if (w.chapters) {
    let latest
    for (const chapter of w.chapters) {
      const p = readingState(chapter)
      if (p && (!latest || (p.lastRead || 0) > (latest.lastRead || 0))) {
        latest = {...p, chapter}
      }
    }
    return latest
  }
  try {
    const p = JSON.parse(localStorage.getItem('my-book:' + w.id))
    if (Number.isFinite(w.type === 'manga' ? p?.page : p?.ratio)) return p
  } catch {}
}

function progress(w, p = readingState(w)) {
  if (!p) return '未読'
  if (p.chapter) return '第' + p.chapter.number + '話・' + Math.round(p.ratio * 100) + '%'
  return w.type === 'manga'
    ? p.page + ' / ' + (w.pages?.length || w.pageCount) + ' ページ'
    : Math.round(p.ratio * 100) + '%'
}

function renderRecent() {
  if (series || bookId) return
  const list = document.querySelector('#recentBooks')
  list.replaceChildren()
  const recent = works.map(w => ({w, p:readingState(w)}))
    .filter(item => item.p)
    // Older saves have no timestamp. Keep them after dated entries.
    .sort((a,b) => (b.p.lastRead || 0) - (a.p.lastRead || 0))
    .slice(0,3)
  document.querySelector('#recent').hidden = !recent.length
  for (const {w,p} of recent) {
    const link = document.createElement('a')
    link.href = viewerLink(p.chapter?.id || w.id)
    link.innerHTML = '<div class="cover"><img alt=""><span></span><progress max="1" aria-label="読書進捗"></progress></div><b></b><small></small>'
    link.querySelector('img').src = workBase(w) + (w.cover || 'cover.jpg')
    link.querySelector('small').textContent = w.series
      ? w.series + (w.volume ? ' ・ 第' + w.volume + '巻' : '')
      : w.type === 'manga' ? '漫画' : '小説'
    link.querySelector('b').textContent = w.title
    link.querySelector('span').textContent = progress(w,p)
    link.querySelector('progress').value = w.type === 'manga'
      ? p.page / (w.pages?.length || w.pageCount) : p.ratio
    list.append(link)
  }
}

function card(w, volumes) {
  const link = document.createElement('a')
  link.innerHTML = '<div class="cover"><img alt=""><span></span></div><b></b><small></small>'
  link.querySelector('img').src = workBase(w) + (w.cover || 'cover.jpg')
  if (volumes) {
    link.className = 'collection'
    const inner = series ? w.group : ''
    const size = inner ? volumes.length : new Set(volumes.map(v => v.group || v)).size
    link.href = seriesLink(w.series, inner)
    link.querySelector('b').textContent = inner || w.series
    link.querySelector('span').textContent = '全' + size + (w.type === 'novel' ? '作品' : '巻')
    link.querySelector('small').textContent = w.type === 'novel' ? '作品一覧を見る ›' : '巻一覧を見る ›'
  } else if (w.type === 'manga' && w.pages?.length === 0) {
    link.setAttribute('aria-disabled', 'true')
    link.querySelector('b').textContent = w.title
    link.querySelector('span').textContent = '本文準備中'
    link.querySelector('small').textContent = w.volume ? '第' + w.volume + '巻' : '漫画'
  } else {
    link.href = w.chapters ? contentsLink(w.id) : viewerLink(w.id)
    link.querySelector('b').textContent = w.title
    link.querySelector('span').textContent = progress(w)
    link.querySelector('small').textContent = w.chapters ? '全' + w.chapters.length + '話 ・ 目次を見る ›' : series && !novelList
      ? '第' + w.volume + '巻 ・ ' + (w.pages?.length || w.pageCount) + 'ページ'
      : [w.type === 'manga' ? '漫画' : '小説', ...w.tags].join(' ・ ')
  }
  grid.append(link)
}

const sortMenu = document.querySelector('#sort')
const sortKey = 'my-book-shelf-sort' + (series ? ':' + series : '') + (group ? ':' + group : '')
const kana = new Intl.Collator('ja', {numeric:true})
function compareGroups(a, b) {
  if (sortMenu.value === 'volumes' && a.length !== b.length) return b.length - a.length
  const reading = w => !series && w.series ? w.seriesKana || w.series
    : series && !group && w.group ? w.groupKana || w.group : w.titleKana || w.title
  return kana.compare(reading(a[0]), reading(b[0]))
}

function renderChapters() {
  grid.replaceChildren()
  const words = normalize(search.value).trim().split(/\s+/)
  const latest = readingState(selectedBook)
  const resume = document.querySelector('#resumeChapter')
  resume.hidden = !latest
  if (latest) {
    resume.href = viewerLink(latest.chapter.id)
    resume.textContent = '第' + latest.chapter.number + '話の続きを読む　›'
  }
  for (const ch of selectedBook.chapters) {
    const label = '第' + ch.number + '話'
    const text = normalize(label + ' ' + ch.subtitle)
    if (!words.every(word => text.includes(word))) continue
    const link = document.createElement('a')
    link.href = viewerLink(ch.id)
    link.innerHTML = '<small></small><b></b><span></span>'
    link.querySelector('small').textContent = label
    link.querySelector('b').textContent = ch.subtitle
    link.querySelector('span').textContent = progress(ch)
    if (ch.id === latest?.chapter.id) link.className = 'lastChapter'
    grid.append(link)
  }
  document.querySelector('#count').textContent = grid.childElementCount + ' 話'
  if (!grid.children.length) grid.textContent = '該当する話はありません。'
}

function render() {
  if (selectedBook) return renderChapters()
  renderRecent()
  grid.replaceChildren()
  const words = normalize(search.value).trim().split(/\s+/)
  const matches = w => {
    const text = normalize([w.series, w.group, w.title, ...w.tags, ...(w.episodes || []).map(e => e.subtitle)].join(' '))
    return words.every(word => text.includes(word))
  }
  const groups = new Map()
  for (const w of works) {
    if (series && w.series !== series) continue
    if (group && w.group !== group) continue
    if (type !== 'all' && type !== w.type) continue
    const key = (series ? !group && w.group : w.series) || w
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(w)
  }
  const ordered = Array.from(groups.values())
  if ((!series || novelList) && sortMenu.value !== 'catalog') ordered.sort(compareGroups)
  for (const items of ordered) {
    if (!items.some(matches)) continue
    const first = items[0]
    card(first, (series ? !group && first.group : first.series) ? items : null)
  }
  document.querySelector('#count').textContent = grid.childElementCount + (series && !novelList ? ' 巻' : ' 作品')
  if (!grid.children.length) grid.textContent = '該当する作品はありません。'
}

async function load() {
  try {
    const catalog = await bookCatalog()
    works = catalog.works
    if (bookId) {
      selectedBook = works.find(w => w.id === bookId && w.chapters)
      if (!selectedBook) throw Error()
      document.title = selectedBook.title + ' | 目次'
      document.querySelector('h1').firstChild.textContent = selectedBook.title + ' '
      document.querySelector('nav').remove()
      const back = document.querySelector('#back')
      back.href = seriesLink(selectedBook.series, selectedBook.group)
      back.textContent = '‹ ' + (selectedBook.group || selectedBook.series)
      back.hidden = false
      search.placeholder = '話数・副題で検索'
      search.setAttribute('aria-label',search.placeholder)
      grid.className = 'chapterList'
      const resume = document.createElement('a')
      resume.id = 'resumeChapter'
      grid.before(resume)
    } else if (series) {
      document.title = (group || series) + ' | MY BOOK'
      document.querySelector('h1').firstChild.textContent = (group || series) + ' '
      novelList = works.some(w => w.series === series && w.type === 'novel')
      if (novelList) {
        tabs.forEach(tab => tab.remove())
        document.querySelector('nav').setAttribute('aria-label', '作品の並び順')
        sortMenu.querySelector('[value="volumes"]').remove()
      } else {
        document.querySelector('nav').remove()
      }
      const back = document.querySelector('#back')
      if (group) {
        back.href = seriesLink(series)
        back.textContent = '‹ ' + series
      }
      back.hidden = false
      if (!novelList) works.sort((a,b) => (a.volume || 0) - (b.volume || 0))
    }
    if (!bookId && (!series || novelList)) {
      try {
        const saved = localStorage.getItem(sortKey)
        if (Array.from(sortMenu.options).some(o => o.value === saved)) sortMenu.value = saved
      } catch {}
      sortMenu.onchange = () => {
        try { localStorage.setItem(sortKey, sortMenu.value) } catch {}
        render()
      }
    }
    render()
    tabs.forEach(tab => tab.onclick = () => {
      type = tab.dataset.type
      tabs.forEach(t => t.setAttribute('aria-pressed', t === tab))
      render()
    })
    search.oninput = render
    window.onpageshow = render
    window.onstorage = render
    readingSync.start(catalog.readable, render)
  } catch {
    grid.textContent = location.protocol === 'file:' ? 'update-local.cmd を実行して再読み込みしてください。' : '作品一覧を読み込めません。works/catalog.json を確認してください。'
  }
}
load()
