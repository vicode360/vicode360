import { writeFile, readFile } from 'node:fs/promises'

const user = 'vicode360'
const headers = { Accept: 'application/vnd.github+json' }
if (process.env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + process.env.GITHUB_TOKEN

async function github(path) {
  const r = await fetch('https://api.github.com/' + path, { headers, signal: AbortSignal.timeout(30000) })
  if (r.status === 409 && path.includes('/commits?')) {
    const error = await r.json()
    if (error.message === 'Git Repository is empty.') return { data: [], links: '' }
  }
  if (!r.ok) throw Error(path + ' returned HTTP ' + r.status)
  return { data: await r.json(), links: r.headers.get('link') || '' }
}

async function collect() {
  const repos = []
  for (let page = 1; ; page++) {
    const { data, links } = await github(`users/${user}/repos?type=owner&per_page=100&page=${page}`)
    repos.push(...data.filter(r => !r.private && !r.fork && r.name.toLowerCase() !== user))
    if (!links.includes('rel="next"')) break
  }
  const bytes = new Map()
  let commits = 0
  for (const repo of repos) {
    const base = 'repos/' + user + '/' + encodeURIComponent(repo.name)
    const { data } = await github(base + '/languages')
    for (const [language, count] of Object.entries(data)) {
      bytes.set(language, (bytes.get(language) || 0) + count)
    }
    const page = await github(base + '/commits?author=' + user + '&per_page=1')
    const last = page.links.match(/[?&]page=(\d+)>; rel="last"/)
    commits += last ? Number(last[1]) : page.data.length
  }
  if (!bytes.size) throw Error('No language data')
  return { repos: repos.length, commits, languages: [...bytes].sort((a,b)=>b[1]-a[1]) }
}

// Layout
const colors = ['#ffad85', '#65b7ff', '#b79aff', '#56dfc1', '#f786af', '#e9d17c']
const format = n => n.toLocaleString('en-US', { maximumFractionDigits: 1 })
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const text = (x,y,value,size,color,weight=500,anchor='start') =>
  `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${value}</text>`
const line = (x1,y1,x2,y2) =>
  `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="#27314a" stroke-width="1.5"/>`
const heading = (x,y,title,icon) =>
  `<g transform="translate(${x} ${y-19})" fill="none" stroke="#6deed4" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">${icon}</g>` +
  text(x+35,y,title,21,'#f0f3ff',650)
const pulse = '<path d="M1 13h5l4-10 5 18 4-11 2 3h3"/>'
const code = '<path d="M6 6l-5 6 5 6m12-12 5 6-5 6M15 2 9 22"/>'

function render({ repos, commits, languages }, mobile) {
  const total = languages.reduce((n, [,v]) => n+v, 0)
  const main = languages.slice(0, languages.length>6 ? 5 : 6)
  if (languages.length > 6) main.push(['Other', total-main.reduce((n,[,v])=>n+v,0)])
  const parts = main.map(([name, value]) => [escape(name), value/total])
  const summary = parts.map(([name, share])=>name+' '+format(100*share)+'%').join(', ')
  const x = mobile ? 25 : 46
  const y = mobile ? 407 : 434
  const sx = mobile ? x : 476
  const sy = mobile ? 553 : y
  const width = mobile ? 430 : 478
  const metrics = [[commits, 'Commits'], [repos, 'Repositories'], [languages.length, 'Languages']]
  let out = [
    '<g role="group" aria-label="'+commits+' commits across '+repos+' public repositories. '+summary+'.">',
    mobile ? line(x,368,455,368) : line(x,394,954,394),
    heading(x,y,'Public activity',pulse),
    mobile ? line(x,515,455,515) : line(437,y-13,437,537),
    heading(sx,sy,'Most used languages',code)
  ]
  metrics.forEach(([count,label],i)=>{
    const cx = (mobile ? [83,236,389] : [92,222,356])[i]
    out.push(text(cx,y+(mobile?51:62),format(count),mobile?37:40,'#f2f6ff',700,'middle'))
    out.push(text(cx,y+(mobile?79:92),label,mobile?15:16,'#b4bfda',500,'middle'))
  })
  const bar = sy+22
  out.push(`<clipPath id="track"><rect x="${sx}" y="${bar}" width="${width}" height="14" rx="7"/></clipPath><g clip-path="url(#track)">`)
  let progress = 0
  parts.forEach(([,share],i)=>{
    const start = Math.round(width*progress)
    progress+=share
    const end = Math.round(width*progress)
    out.push(`<rect x="${sx+start}" y="${bar}" width="${end-start}" height="14" fill="${colors[i]}"/>`)
  })
  out.push('</g>')
  parts.forEach(([name,share],i)=>{
    const col=i%3
    const px = sx + (mobile ? [6,131,305] : [6,150,344])[col]
    const py = sy + 68 + 32*Math.floor(i/3)
    const value = share<.0005 ? '&lt;0.1' : format(100*share)
    out.push(`<circle cx="${px}" cy="${py-5}" r="5.5" fill="${colors[i]}"/>`)
    out.push(text(px+14,py,`${name} <tspan fill="#b4bfda">${value}%</tspan>`,mobile?15:16,'#edf1ff',550))
  })
  out.push('</g>')
  return out.join('\n')
}

async function update(stats) {
  for (const mobile of [false,true]) {
    const file = new URL('../assets/profile'+(mobile?'-mobile':'')+'.svg', import.meta.url)
    const source = await readFile(file,'utf8')
    const marker = /<!-- stats -->[\s\S]*?<!-- \/stats -->/
    if (!marker.test(source)) throw Error('Missing stats section')
    const updated = source.replace(marker,()=> '<!-- stats -->\n'+render(stats,mobile)+'\n<!-- /stats -->')
    if (source !== updated) await writeFile(file,updated)
  }
}

await update(await collect())
