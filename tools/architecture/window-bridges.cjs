const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const ts = require('typescript')

// 与 preload 的 BridgeName 使用同一个 Window 契约，新桥也必须经过页面边界检查。
const file = join(__dirname, '../../electron/electron-env.d.ts')
const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
module.exports = source.statements
  .filter(node => ts.isInterfaceDeclaration(node) && node.name.text === 'Window')
  .flatMap(node => node.members.map(member => member.name?.text))
  .filter(name => name === 'ipcRenderer' || name?.startsWith('electron'))
