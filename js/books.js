function workBase(work) {
  const folder = work.type === 'novel' ? 'Novel' : 'Comic'
  return './works/' + folder + '/' + (work.folder || work.id) + '/'
}

async function readBookFile(path) {
  if (location.protocol === 'file:') {
    if (!window.localBooks) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.onload = resolve
        script.onerror = reject
        script.src = './works/local-data.js'
        document.head.append(script)
      })
    }
    if (!Object.hasOwn(window.localBooks, path)) throw Error(path)
    return window.localBooks[path]
  }
  const response = await fetch(path, {
    cache: path === './works/catalog.json' ? 'no-cache' : 'default'
  })
  if (!response.ok) throw Error(path)
  return response.text()
}

// One shelf entry per novel, one stable reading position per episode.
async function bookCatalog() {
  const {works} = JSON.parse(await readBookFile('./works/catalog.json'))
  const readable = works.flatMap(w => {
    if (!w.episodes) return [w]
    w.chapters = w.episodes.map((e,i) => ({
      type:'novel', folder:w.folder || w.id, series:w.series, title:w.title,
      direction:w.direction, cover:w.cover, parentId:w.id, number:i+1,
      ...e, id:w.id + '/' + e.body
    }))
    return w.chapters
  })
  return {works, readable}
}

function viewerLink(id) {
  return './viewer.html?id=' + encodeURIComponent(id)
}
function contentsLink(id) {
  return './index.html?book=' + encodeURIComponent(id)
}
