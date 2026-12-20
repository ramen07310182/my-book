const grid = document.querySelector('#grid')
const search = document.querySelector('#search')
const tabs = document.querySelectorAll('nav button')
const series = new URLSearchParams(location.search).get('series')
const normalize = s => s.normalize('NFKC').toLowerCase()
let works = [], type = 'all'

function progress(w) {
  try {
    const p = JSON.parse(localStorage.getItem('my-book:' + w.id))
    if (p) return w.type === 'manga'
      ? p.page + ' / ' + (w.pages?.length || w.pageCount) + ' ページ'
      : Math.round(p.ratio * 100) + '%'
  } catch {}
  return '未読'
}

function card(w, volumes) {
  const link = document.createElement('a')
  link.innerHTML = '<div class="cover"><img alt=""><span></span></div><b></b><small></small>'
  link.querySelector('img').src = './works/' + w.id + '/' + (w.cover || 'cover.jpg')
  if (volumes) {
    link.className = 'collection'
    link.href = './index.html?series=' + encodeURIComponent(w.series)
    link.querySelector('b').textContent = w.series
    link.querySelector('span').textContent = '全' + volumes.length + '巻'
    link.querySelector('small').textContent = '巻一覧を見る ›'
  } else {
    link.href = './viewer.html?id=' + encodeURIComponent(w.id)
    link.querySelector('b').textContent = w.title
    link.querySelector('span').textContent = progress(w)
    link.querySelector('small').textContent = series
      ? '第' + w.volume + '巻 ・ ' + (w.pages?.length || w.pageCount) + 'ページ'
      : [w.type === 'manga' ? '漫画' : '小説', ...w.tags].join(' ・ ')
  }
  grid.append(link)
}

function render() {
  grid.replaceChildren()
  const words = normalize(search.value).trim().split(/\s+/)
  const matches = w => {
    const text = normalize([w.series, w.title, ...w.tags].join(' '))
    return words.every(word => text.includes(word))
  }
  const groups = new Map()
  for (const w of works) {
    if (series && w.series !== series) continue
    if (type !== 'all' && type !== w.type) continue
    const key = series || !w.series ? w : w.series
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(w)
  }
  for (const items of groups.values()) {
    if (!items.some(matches)) continue
    const first = items[0]
    card(first, !series && first.series ? items : null)
  }
  document.querySelector('#count').textContent = grid.childElementCount + (series ? ' 巻' : ' 作品')
  if (!grid.children.length) grid.textContent = '該当する作品はありません。'
}

async function load() {
  try {
    works = JSON.parse(await readBookFile('./works/catalog.json')).works
    if (series) {
      document.title = series + ' | MY BOOK'
      document.querySelector('h1').firstChild.textContent = series + ' '
      document.querySelector('nav').remove()
      document.querySelector('#back').hidden = false
      works.sort((a,b) => (a.volume || 0) - (b.volume || 0))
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
  } catch {
    grid.textContent = location.protocol === 'file:' ? 'update-local.cmd を実行して再読み込みしてください。' : '作品一覧を読み込めません。works/catalog.json を確認してください。'
  }
}
load()
