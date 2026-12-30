import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildSync } from 'esbuild'
import { SaxesParser } from 'saxes'

const root = fileURLToPath(new URL('../../', import.meta.url))
const assets = join(root, 'src/assets/icons')
const tags = new Set('defs linearGradient radialGradient stop g path circle ellipse rect'.split(' '))
const attributes = new Set(('viewBox fill fill-opacity stroke stroke-linecap stroke-linejoin stroke-width '
  + 'd clip-rule width height x y x1 x2 y1 y2 cx cy r rx ry transform gradientTransform gradientUnits '
  + 'offset stop-color stop-opacity image-rendering shape-rendering text-rendering').split(' '))

// Emit only static vector shapes. A gradient belongs to its own symbol, even when two
// source SVGs reuse the same id (Kotlin and Maven both use "a").
export function treeIconSymbol(key, svg) {
  const fail = () => { throw new Error('Unsupported tree icon: ' + key) }
  if (!/^[a-z0-9_-]+$/.test(key)) fail()
  const parser = new SaxesParser()
  const ids = new Set()
  const references = new Set()
  let output = ''
  parser.on('doctype', fail)
  parser.on('opentag', ({ name, attributes: attrs, isSelfClosing }) => {
    const rootTag = !output
    if (rootTag ? name !== 'svg' || !attrs.viewBox : !tags.has(name)) fail()
    output += rootTag ? '<symbol id="' + key + '"' : '<' + name
    for (let [attr, value] of Object.entries(attrs)) {
      if (rootTag && ['xmlns', 'xmlns:xlink', 'width', 'height', 'xml:space'].includes(attr)) continue
      if (attr === 'data-mit-no-recolor') continue
      if (attr === 'id') {
        if (rootTag || !/^[a-zA-Z][\w-]*$/.test(value) || ids.has(value)) fail()
        ids.add(value)
        value = key + '--' + value
      } else if (['fill', 'stroke', 'stop-color'].includes(attr)) {
        const ref = /^url\(#([\w-]+)\)$/.exec(value)
        if (ref) {
          references.add(ref[1])
          value = 'url(#' + key + '--' + ref[1] + ')'
        } else if (!/^(none|#[a-fA-F0-9]{3,8})$/.test(value)) fail()
      } else if (!attributes.has(attr) || !/^[\w.,% +()-]+$/.test(value)) fail()
      output += ' ' + attr + '="' + value + '"'
    }
    output += isSelfClosing ? '/>' : '>'
  })
  parser.on('closetag', ({ name, isSelfClosing }) => {
    if (!isSelfClosing) output += name === 'svg' ? '</symbol>' : '</' + name + '>'
  })
  parser.write(svg).close()
  for (const ref of references) if (!ids.has(ref)) fail()
  return output
}

// Import just the desktop's TypeScript icon tables in memory, without loading the dev server.
async function desktopIcons() {
  const { outputFiles } = buildSync({
    stdin: {
      resolveDir: root,
      contents: "export { DIRECTORY_MENU_FOLDER_ICONS, DIRECTORY_MENU_ICON_THEMES, MINIMAL_DIRECTORY_MENU_ICON_STYLES } from './src/shared/directory-menu';"
        + "export { getMinimalNodeIconSvg } from './src/shared/minimal-node-icons';",
    },
    bundle: true, platform: 'node', format: 'esm', write: false,
  })
  return import(/* @vite-ignore */ 'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
}

export async function buildTreeIcons() {
  const { DIRECTORY_MENU_FOLDER_ICONS, DIRECTORY_MENU_ICON_THEMES, MINIMAL_DIRECTORY_MENU_ICON_STYLES,
    getMinimalNodeIconSvg } = await desktopIcons()
  const symbols = []
  const read = (folder, key) => readFileSync(join(assets, folder, key + '.svg'), 'utf8')
  for (const file of readdirSync(join(assets, 'material')).sort()) {
    if (!file.endsWith('.svg') || file.startsWith('folder-') || file === 'cc-switch.svg') continue
    const key = file.slice(0, -4)
    symbols.push(treeIconSymbol('material-' + key, read('material', key)))
  }
  for (const theme of DIRECTORY_MENU_ICON_THEMES) {
    const minimal = MINIMAL_DIRECTORY_MENU_ICON_STYLES[theme]
    for (const type of DIRECTORY_MENU_FOLDER_ICONS) {
      const folder = 'folder-' + (type === 'DEF' ? 'base' : type.toLowerCase())
      for (const key of [folder, folder + '-open']) {
        const svg = minimal ? getMinimalNodeIconSvg(key, minimal.mode, minimal.style)
          : read(theme === 'outline' ? 'outline-folders' : theme, key)
        symbols.push(treeIconSymbol(theme + '-' + key, svg))
      }
    }
    if (!minimal) continue
    // All five folder styles share the same file icons in each light/dark palette.
    for (const key of ['file-generic', 'file-text', 'file-image', 'file-audio', 'file-video', 'file-pdf']) {
      const svg = getMinimalNodeIconSvg(key, minimal.mode, minimal.style)
      if (svg !== getMinimalNodeIconSvg(key, minimal.mode)) throw new Error('Distinct file icon: ' + theme + '-' + key)
      if (minimal.style === 'original') symbols.push(treeIconSymbol(theme + '-' + key, svg))
    }
  }
  return '<svg xmlns="http://www.w3.org/2000/svg">\n' + symbols.join('\n') + '\n</svg>\n'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(join(root, 'chrome-extension/tree-icons.svg'), await buildTreeIcons())
}
