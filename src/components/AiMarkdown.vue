<script lang="ts">
import { defineComponent, h, type VNodeChild } from 'vue'
import { Lexer, type MarkedToken, type Token, type Tokens } from 'marked'
import { decodeHTMLStrict } from 'entities/decode'

function link(token: Tokens.Link) {
  const label = renderTokens(token.tokens)
  const href = decodeHTMLStrict(token.href)
  if (!/^https?:\/\//i.test(href) || /[\s\\]/.test(href)) return label
  try {
    const url = new URL(href)
    if (url.username || url.password) return label
    return h('a', { href: url.href, title: url.href, target: '_blank', rel: 'noopener noreferrer' }, label)
  } catch { return label }
}

function row(cells: Tokens.TableCell[]) {
  return h('tr', cells.map(cell => h(cell.header ? 'th' : 'td',
    { style: { textAlign: cell.align ?? 'left' } }, renderTokens(cell.tokens))))
}

// Only create known Vue elements. Model HTML stays text and images never issue requests.
function renderTokens(tokens: Token[]): VNodeChild[] {
  // The lexer runs without third-party token extensions.
  return (tokens as MarkedToken[]).map(token => {
    switch (token.type) {
      case 'space': case 'def': return null
      case 'text': return token.tokens ? h('p', renderTokens(token.tokens)) : decodeHTMLStrict(token.text)
      case 'escape': return token.text
      case 'paragraph': return h('p', renderTokens(token.tokens))
      case 'heading': return h('h' + token.depth, renderTokens(token.tokens))
      case 'blockquote': case 'strong': case 'em': case 'del':
        return h(token.type, renderTokens(token.tokens))
      case 'br': case 'hr': return h(token.type)
      case 'codespan': return h('code', token.text)
      case 'code': return h('pre', [h('code', token.text)])
      case 'link': return link(token)
      case 'image': return decodeHTMLStrict(token.text)
      case 'list': return h(token.ordered ? 'ol' : 'ul', { start: token.ordered ? token.start : undefined }, renderTokens(token.items))
      case 'list_item': return h('li', { class: token.task && (token.checked ? 'checked' : 'unchecked') }, renderTokens(token.tokens))
      case 'table': return h('div', { class: 'table-wrap' }, [
        h('table', [h('thead', [row(token.header)]), h('tbody', token.rows.map(row))]),
      ])
      default: return token.raw
    }
  })
}

export default defineComponent({
  props: { text: { type: String, required: true } },
  setup(props) {
    return () => {
      try {
        const tokens = Lexer.lex(props.text, { gfm: true, breaks: true })
        return h('div', { class: 'markdown' }, renderTokens(tokens))
      } catch {
        return h('div', { class: 'plain' }, props.text)
      }
    }
  },
})
</script>

<style scoped>
.plain { white-space: pre-wrap; }
.markdown { color: var(--text-secondary); font-synthesis: weight style; }
p, ul, ol, blockquote, pre, hr, .table-wrap { margin: 8px 0; }
:is(h1, h2, h3, h4, h5, h6) { margin: 14px 0 6px; color: var(--text-primary); font-size: 14px; line-height: 1.45; }
h1 { font-size: 17px; }
h2 { font-size: 15px; }
strong { color: var(--text-primary); font-weight: 700; }
ul, ol { padding-left: 1.5em; }
ol { padding-left: 1.8em; }
li { padding-left: 2px; }
li::marker { color: var(--primary-strong); font-weight: 600; }
li + li, li :is(ul, ol) { margin-top: 4px; }
.checked::marker { content: '☑  '; }
.unchecked::marker { content: '☐  '; }
blockquote { border-left: 3px solid #c2c5ff; padding: 5px 10px; background: var(--surface-soft); }
hr { border: none; border-top: 1px solid var(--border); }
a { color: var(--primary-strong); text-underline-offset: 3px; }
a:hover { text-decoration-thickness: 2px; }
code { font: 12px/1.6 ui-monospace, Consolas, monospace; }
:not(pre) > code { padding: 2px 4px; border-radius: 4px; background: #eeefff; color: #413ba7; }
pre, .table-wrap { overflow-x: auto; scrollbar-width: thin; border: 1px solid var(--border); border-radius: 8px; }
pre { padding: 9px 11px; background: var(--surface-soft); color: var(--text-primary); }
table { border-collapse: collapse; width: 100%; font-size: 12.5px; }
th, td { padding: 5px 9px; min-width: 5em; }
th { background: var(--surface-soft); color: var(--text-primary); }
td { border-top: 1px solid var(--border); }
:is(.markdown, blockquote, li) > :first-child { margin-top: 0; }
:is(.markdown, blockquote, li) > :last-child { margin-bottom: 0; }
</style>
