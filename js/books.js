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
