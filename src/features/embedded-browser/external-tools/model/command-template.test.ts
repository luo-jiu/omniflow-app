import { expect, it } from 'vitest'
import { expandExternalToolArguments, parseExternalToolCommand } from './command-template'
import { createDefaultEmbeddedBrowserExternalToolSettings } from './embedded-browser-external-tools'

it('preserves the shipped template, exact resource arguments and each captured header', () => {
  const { command } = createDefaultEmbeddedBrowserExternalToolSettings()
  const template = parseExternalToolCommand(command.template)!
  expect(template.executable).toBe('N_m3u8DL-RE')
  const context = { url: 'https://example.invalid/a?lang=en&part=1', downloadDir: '/My Downloads', filename: 'Winter "Live" (Disc 1).mp4' }
  expect(expandExternalToolArguments(template, context, { Accept: 'video/mp4', 'X-Label': 'Movie Night' })).toEqual([
    context.url, '--save-dir', context.downloadDir, '--save-name', context.filename,
    '--header', 'Accept: video/mp4', '--header', 'X-Label: Movie Night',
  ])
  expect(expandExternalToolArguments(template, context, {})).toEqual([context.url, '--save-dir', context.downloadDir, '--save-name', context.filename])
})

it('supports quoted Windows and macOS executable paths, empty args, and adjacent option values', () => {
  expect(parseExternalToolCommand(String.raw`"C:\Program Files\Tools\downloader.exe" --name="{fileName}" ""`)).toEqual({
    executable: String.raw`C:\Program Files\Tools\downloader.exe`, args: ['--name={fileName}', ''],
  })
  expect(parseExternalToolCommand("'/Applications/My Tools/download' '--label=My Video' {url}")).toEqual({
    executable: '/Applications/My Tools/download', args: ['--label=My Video', '{url}'],
  })
  expect(parseExternalToolCommand(String.raw`tool --output "C:\Media\\" {url}`)?.args).toEqual(['--output', 'C:\\Media\\', '{url}'])
  expect(parseExternalToolCommand('pwsh.exe -File "C:\\Media Tools\\download.ps1" {url}')?.args).toEqual(['-File', 'C:\\Media Tools\\download.ps1', '{url}'])
})

it.each([
  '{fileName} --format video', 'downloader | formatter', 'downloader > output.log', 'downloader.cmd {url}',
  'downloader "{url}', 'downloader --headers={headerArgs}', 'downloader {unknown}',
])('declines unsupported template syntax without launching a process: %s', (template) => {
  expect(parseExternalToolCommand(template)).toBeNull()
})
