import { existsSync, readFileSync, writeFileSync } from 'node:fs'

// Use a fresh git archive, leaving the real checkout and its patches intact.
if (existsSync('.git')) throw new Error('Run only in the isolated Mermaid 13 archive')
const packageFile = 'package.json'
const pkg = JSON.parse(readFileSync(packageFile, 'utf8'))
if (pkg.dependencies?.mermaid !== '11.17.2') throw new Error('Expected the Mermaid 11 baseline')
pkg.dependencies.mermaid = '13.0.0'
pkg.dependencies['@mermaid-js/layout-elk'] = '13.0.0'
writeFileSync(packageFile, JSON.stringify(pkg, null, 2) + '\n')
const configFile = 'pnpm-workspace.yaml'
const lines = readFileSync(configFile, 'utf8').split('\n')
writeFileSync(configFile, lines.filter(line => !line.includes('mermaid@11.17.2') && !line.includes('@mermaid-js/parser@1.2.1')).join('\n'))
