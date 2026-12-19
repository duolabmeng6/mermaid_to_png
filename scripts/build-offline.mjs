import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { zipSync } from 'fflate'
import { build } from 'vite'

// The normal site still lazy-loads diagrams. A file:// page cannot import its
// sibling JS modules in most browsers, so produce a separate self-contained copy.
const { output } = await build({
  mode: 'offline', base: './',
  build: {
    write: false, modulePreload: false, cssCodeSplit: false, assetsInlineLimit: Infinity,
    rolldownOptions: { output: { codeSplitting: false } },
  },
})
const script = output.find(item => item.type === 'chunk' && item.isEntry)
const style = output.find(item => item.fileName.endsWith('.css'))
const page = output.find(item => item.fileName === 'index.html')
const icon = output.find(item => item.fileName.endsWith('.svg'))
// Rolldown can report the inlined dynamic import of the entry itself.
if (output.length !== 4 || !script || !style || !page || !icon || script.imports.length ||
    script.dynamicImports.some(name => name !== script.fileName) || /\bimport\s*\(\s*['"]\.\//.test(script.code)) {
  throw new Error('Unexpected offline assets: ' + output.map(item => item.fileName).join(', '))
}
const code = script.code.replace(/<\/script/gi, tag => '<\\/' + tag.slice(2)).replace(/\r\n?/g, '\n')
const digest = createHash('sha256').update(code).digest('base64')
const html = page.source
  .replace("script-src 'self'", "script-src 'sha256-" + digest + "'")
  .replace('./' + icon.fileName, 'data:image/svg+xml;base64,' + Buffer.from(icon.source).toString('base64'))
  .replace(/<link [^>]*rel="stylesheet"[^>]*>/, () => '<style>' + style.source + '</style>')
  .replace(/<script type="module"[^>]*><\/script>/, () => '<script type="module">' + code + '</script>')
if (!html.includes(digest) || !html.includes(code) || !html.includes(style.source) || html.includes(icon.fileName)) {
  throw new Error('Could not inline the application or its content security policy')
}
await mkdir('dist', { recursive: true })
await writeFile('dist/mermaid-studio.html', html)
// Outside the app a direct HTML link can open a tab instead of downloading.
await writeFile('dist/mermaid-studio.zip', zipSync({ 'mermaid-studio.html': Buffer.from(html) }))
console.log('Offline HTML ready · dist/mermaid-studio.html and dist/mermaid-studio.zip')
