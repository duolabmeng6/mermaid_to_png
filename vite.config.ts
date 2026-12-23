import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

function diagramAssets(): Plugin {
  return {
    name: 'diagram-assets',
    apply: 'build',
    transformIndexHtml(html, { bundle }) {
      const tags = []
      for (const chunk of Object.values(bundle ?? {})) {
        if (chunk.type !== 'chunk') continue
        if (chunk.moduleIds.some(id => /\/(elkjs|@mermaid-js\/layout-elk|dagre-d3-es)\//.test(id)))
          throw new Error('Unexpected secondary layout dependency in ' + chunk.fileName)
        if (chunk.code.length > 500_000) throw new Error(chunk.fileName + ' exceeds 500 kB')
        // Start loading the default chart and its layout during HTML parsing.
        if (chunk.name !== 'mermaid-default' || html.includes(chunk.fileName)) continue
        tags.push({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: '', href: './' + chunk.fileName } })
      }
      return tags
    },
  }
}
export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? '/mermaid_to_png/' : '/',
  plugins: [vue(), mode !== 'offline' && diagramAssets()],
  build: {
    // Keep the editor entry under budget without changing the standalone HTML.
    rolldownOptions: mode === 'offline' ? {} : {
      output: {
        codeSplitting: {
          groups: [
            { name: 'icons', test: /\/@lucide\/|vite\/preload-helper\.js$/ },
            // Merge the static dependencies of the default Mermaid 13 pipeline.
            // Other diagrams and hand-drawn styling stay lazy.
            {
              name: 'mermaid-default',
              test: id => /\/(?:mermaid|@mermaid-js\/diagram-flowchart)\/dist\/index\.js$/.test(id)
                || /\/@mermaid-js\/core\/dist\/(?:layout\/(?:tree\/)?index|theme\/specs\/base)\.js$/.test(id),
            },
          ],
        },
      },
    },
    // Keep the original quick picks in one chunk and defer the large case collection.
    assetsInlineLimit: file => file.includes('/assets/examples/') ? !file.includes('/cn-') : undefined,
  },
}))
