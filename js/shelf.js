const grid = document.querySelector('#grid')
const search = document.querySelector('#search')
const tabs = document.querySelectorAll('nav button')
let works = [], type = 'all'
const normalize = s => s.normalize('NFKC').toLowerCase()

function render() {
  grid.replaceChildren()
  const words = normalize(search.value).trim().split(/\s+/)
  for (const w of works) {
    if (type !== 'all' && type !== w.type) continue
    const text = normalize([w.title, ...w.tags].join(' '))
    if (!words.every(word => text.includes(word))) continue
    const link = document.createElement('a')
    link.href = './viewer.html?id=' + encodeURIComponent(w.id)
    link.innerHTML = '<div class="cover"><img alt=""><span></span></div><b></b><small></small>'
    link.querySelector('img').src = './works/' + w.id + '/' + (w.cover || 'cover.jpg')
    link.querySelector('b').textContent = w.title
    link.querySelector('small').textContent = [w.type === 'manga' ? '漫画' : '小説', ...w.tags].join(' ・ ')
    let badge = '未読'
    try {
      const p = JSON.parse(localStorage.getItem('my-book:' + w.id))
      if (p) badge = w.type === 'manga' ? p.page + ' / ' + (w.pages?.length || w.pageCount) + ' ページ' : Math.round(p.ratio * 100) + '%'
    } catch {}
    link.querySelector('span').textContent = badge
    grid.append(link)
  }
  document.querySelector('#count').textContent = grid.childElementCount + ' 冊'
  if (!grid.children.length) grid.textContent = '該当する作品はありません。'
}

async function load() {
  try {
    works = JSON.parse(await readBookFile('./works/catalog.json')).works
    render()
    tabs.forEach(tab => tab.onclick = () => {
      type = tab.dataset.type
      tabs.forEach(t => t.setAttribute('aria-pressed', t === tab))
      render()
    })
    search.oninput = render
    window.onpageshow = render
    window.onstorage = render
  } catch { grid.textContent = location.protocol === 'file:' ? 'update-local.cmd を実行して再読み込みしてください。' : '作品一覧を読み込めません。works/catalog.json を確認してください。' }
}
load()
