// Parse the user's template before inserting captured values. Substitution never changes argument boundaries.
const fields = new Set([
  'url', 'encodedUrl', 'fileName', 'filename', 'title', 'mimeType', 'pageUrl', 'cookie',
  'downloadDir', 'referer', 'userAgent', 'headersJson', 'headerArgs',
])
const placeholder = /\{([a-zA-Z0-9]+)\}/g

type CommandTemplate = { executable: string; args: string[] }

export function parseExternalToolCommand(template: string): CommandTemplate | null {
  const tokens: string[] = []
  let quote = ''
  let token = ''
  let started = false
  const source = template.trim()
  for (let index = 0; index < source.length; index++) {
    const char = source[index]
    const next = source[index + 1]
    // Backslashes in paths are literal. Before a double quote their parity distinguishes
    // a trailing path separator from a quoted character, including on Windows.
    if (char === '\\' && quote !== "'") {
      let end = index + 1
      while (source[end] === '\\') end++
      if (source[end] === '"') {
        const count = end - index
        token += '\\'.repeat(Math.floor(count / 2))
        if (count % 2) token += '"'
        else quote = quote ? '' : '"'
        started = true
        index = end
        continue
      }
      if (!quote && next && /[' \t]/.test(next)) {
        token += next
        index++
      } else {
        token += source.slice(index, end)
        index = end - 1
      }
      started = true
      continue
    }
    if (quote) {
      if (char === quote) quote = ''
      else token += char
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (/[\r\n|&;<>()]/.test(char)) {
      return null
    } else if (/\s/.test(char)) {
      if (started) tokens.push(token)
      token = ''
      started = false
      continue
    } else {
      token += char
    }
    started = true
  }
  if (quote) return null
  if (started) tokens.push(token)
  const [executable, ...args] = tokens
  if (!executable || /[{}=$`]/.test(executable)) return null

  // A shell or interpreter may run a fixed script, but it must never evaluate captured arguments as code.
  const program = executable.split(/[/\\]/).pop()!.toLowerCase().replace(/\.exe$/, '')
  if (!program || /\.(?:bat|cmd|ps1)$/i.test(executable) || ['cmd', 'command.com', 'env', 'eval', 'exec', 'command'].includes(program)) return null
  const shellRunner = ['sh', 'ash', 'bash', 'dash', 'zsh', 'ksh', 'mksh', 'fish', 'csh', 'tcsh'].includes(program)
  const scriptRunner = /^(?:node(?:js)?|py|python(?:\d+(?:\.\d+)*)?|ruby|perl|deno|bun)$/.test(program)
  const powershell = program === 'powershell' || program === 'pwsh'
  if (shellRunner || scriptRunner || powershell) {
    if (powershell && args[0]?.toLowerCase() !== '-file') return null
    const script = args[powershell ? 1 : 0]
    if (!script || /^[-@]/.test(script) || /[{}]/.test(script)) return null
    if (scriptRunner && !/\.(?:[cm]?[jt]s|tsx|py|rb|pl)$/i.test(script)) return null
  }
  for (const arg of args) {
    if (arg.includes('{headerArgs}') && arg !== '{headerArgs}') return null
    for (const match of arg.matchAll(placeholder)) {
      if (!fields.has(match[1])) return null
    }
    if (arg.includes('$(') || arg.includes('`') || /\$\{?\w|%\w+%/.test(arg)) return null
  }
  return { executable, args }
}

export function expandExternalToolArguments(
  template: CommandTemplate,
  context: Record<string, string>,
  headers: Record<string, string>,
): string[] {
  return template.args.flatMap(arg => arg === '{headerArgs}'
    ? Object.entries(headers).flatMap(([name, value]) => ['--header', `${name}: ${value}`])
    : [arg.replace(placeholder, (_match, key: string) => context[key])])
}
