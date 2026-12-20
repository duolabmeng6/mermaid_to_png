import { once } from 'node:events'
import { createServer } from 'node:http'

// A second port exercises the browser's real preflight and exposed-header rules.
// This fixture only holds temporary documents in memory.
const app = process.env.STUDIO_URL || 'http://localhost:5173'
const origin = new URL(app).origin
const username = '测试用户'
const password = 'only-in-this-test'
const auth = 'Basic ' + Buffer.from(username + ':' + password).toString('base64')
const files = new Map()
const calls = []
const folder = '/dav/'
let version = 0
const options = { conflict: false, malformed: false, expose: true }
function pauseNext(kind) {
  let release, entered
  const reached = new Promise(resolve => { entered = resolve })
  const resume = new Promise(resolve => { release = resolve })
  options.before = async method => {
    if (kind !== method) return
    options.before = undefined
    entered()
    await resume
  }
  return { reached: () => Promise.race([reached, new Promise((_, reject) => {
    const timer = setTimeout(() => reject(new Error('Did not receive ' + kind)), 10000)
    timer.unref()
  })]), release }
}

function store(name, source) {
  files.set(name, { source, etag: '"' + ++version + '"' })
}
function item(href, file, extra = '', code = 200) {
  return '<d:response><d:href>' + href + '</d:href><d:propstat><d:prop><d:resourcetype>' + extra +
    '</d:resourcetype><d:getetag>' + (file?.etag || '') + '</d:getetag><d:getcontentlength>' +
    Buffer.byteLength(file?.source || '') + '</d:getcontentlength><d:getlastmodified>Tue, 06 Jan 2026 10:00:00 GMT</d:getlastmodified>' +
    '</d:prop><d:status>HTTP/1.1 ' + code + ' Test</d:status></d:propstat></d:response>'
}
function listing() {
  return '<?xml version="1.0" encoding="UTF-8"?><d:multistatus xmlns:d="DAV:">' +
    item(folder, null, '<d:collection/>') + item(folder + 'other.json') +
    item(folder + 'dir.mermaid-library.json', null, '<d:collection/>') +
    item(folder + 'private.mermaid-studio.json', null, '', 403) +
    item('/other/ignored.mermaid-studio.json') + item(folder + 'sub/nested.mermaid-library.json') +
    item('https://example.invalid/dav/ignored.mermaid-library.json') +
    [...files].map(([name, file]) => item(folder + encodeURIComponent(name), file)).join('') +
    '</d:multistatus>'
}
const server = createServer(async (req, res) => {
  const { method, headers, url } = req
  calls.push(method)
  const end = (status, body) => { res.writeHead(status); res.end(body) }
  if (headers.origin !== origin || !url.startsWith(folder)) return end(403)
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Depth, Content-Type, If-Match, If-None-Match')
  res.setHeader('Access-Control-Allow-Methods', 'OPTIONS, PROPFIND, GET, PUT, DELETE')
  if (options.expose) res.setHeader('Access-Control-Expose-Headers', 'ETag, Retry-After')
  if (method === 'OPTIONS') return end(204)
  const authorized = headers.authorization ? headers.authorization === auth || headers.authorization === options.allow : options.anonymous
  if (options.expired || !authorized) return end(401, 'private auth details')
  let body = ''
  req.setEncoding('utf8')
  for await (const piece of req) body += piece
  const name = decodeURIComponent(url.slice(folder.length))
  if (options.before) await options.before(method, name, body)
  if (options.unavailable) {
    if (options.retryAfter) res.setHeader('Retry-After', options.retryAfter)
    return end(options.unavailable)
  }
  if (method === 'PROPFIND' && !name && headers.depth === '1' && body.includes('getetag')) {
    res.setHeader('Content-Type', 'application/xml')
    return end(207, options.malformed ? '<html>Login</html>' : listing())
  }
  if (!name || name.includes('/')) return end(403)
  const file = files.get(name)
  if (method === 'GET' && file) {
    if (options.failRead) return end(503)
    if (file.etag && headers['if-none-match'] === file.etag) return end(304)
    if (file.etag) res.setHeader('ETag', file.etag)
    return end(200, file.source)
  }
  if (method === 'PUT' || method === 'DELETE') {
    if (options.conflict) { options.conflict = false; return end(412) }
    if (options.manualDelete && method === 'DELETE' && file) {
      if (headers['if-match']) return end(412, 'Conditional mutation not supported\n')
      files.delete(name)
      return end(204)
    }
    if (file ? !file.etag || file.etag !== headers['if-match'] : headers['if-none-match'] !== '*') return end(412)
    if (method === 'PUT') store(name, body)
    else files.delete(name)
    return end(file ? 204 : 201)
  }
  end(404)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + folder

export { app, username, password, files, calls, options, pauseNext, store, server, base }
