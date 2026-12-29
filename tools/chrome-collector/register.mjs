import { execFileSync } from 'node:child_process'
import {
  lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  HOST, MARKER, ORIGIN, checkDirectory, directory, installed,
} from '../../electron/service/chrome-collector/transport-protocol.mjs'

const windows = process.platform === 'win32'
const dir = directory()
const launcher = join(dir, windows ? 'launch.cmd' : 'launch')
const marker = join(dir, 'enabled')
const filename = HOST + '.json'
const manifestPath = windows ? join(dir, filename) : join(homedir(),
  process.platform === 'darwin' ? 'Library/Application Support/Google/Chrome' : '.config/google-chrome',
  'NativeMessagingHosts', filename)
const manifest = JSON.stringify({
  name: HOST,
  description: 'OmniFlow Chrome Collector',
  path: launcher,
  type: 'stdio',
  allowed_origins: [ORIGIN],
}, null, 2) + '\n'
const modules = ['transport-host.mjs', 'transport-protocol.mjs']
const key = 'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\' + HOST

function registry(...args) {
  return execFileSync(join(process.env.SystemRoot, 'System32', 'reg.exe'), args, {
    windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function checkRegistration() {
  const stat = lstatSync(manifestPath, { throwIfNoEntry: false })
  if (stat && (!stat.isFile() || stat.size > 8192 || readFileSync(manifestPath, 'utf8') !== manifest)) {
    throw new Error('registrationConflict')
  }
  if (windows) {
    // Read only our dedicated HKCU value. Never replace a different registration.
    let value
    try {
      value = registry('query', key, '/ve')
    } catch (error) {
      if (error.status === 1) return false
      throw error
    }
    const path = value.match(/\sREG_SZ\s+([^\r\n]+)/i)?.[1]
    if (path?.toLowerCase() !== manifestPath.toLowerCase()) throw new Error('registrationConflict')
    return true
  }
  return false
}

function launchScript() {
  if (windows) {
    if (process.execPath.includes('%')) throw new Error('unsupportedPath')
    return '@echo off\r\nsetlocal DisableDelayedExpansion\r\n"' + process.execPath +
      '" "%~dp0transport-host.mjs" %*\r\n'
  }
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
  return '#!/bin/sh\nexec ' + quote(process.execPath) + ' ' + quote(join(dir, modules[0])) + ' "$@"\n'
}

function replace(path, data, mode = 0o600) {
  const stage = path + '.tmp-' + process.pid
  writeFileSync(stage, data, { flag: 'wx', mode })
  try {
    renameSync(stage, path)
  } catch (error) {
    unlinkSync(stage)
    throw error
  }
}

function remove(path) {
  if (lstatSync(path, { throwIfNoEntry: false })) unlinkSync(path)
}

function register(action) {
  if (!['darwin', 'linux', 'win32'].includes(process.platform)) throw new Error('unsupportedPlatform')
  if (!lstatSync(dir, { throwIfNoEntry: false })) {
    if (action === 'uninstall') return
    mkdirSync(dir, { mode: 0o700 })
  }
  checkDirectory()
  // Don't replace or remove an unrelated launcher in an existing private directory.
  if (!lstatSync(marker, { throwIfNoEntry: false }) && !lstatSync(manifestPath, { throwIfNoEntry: false })
    && [launcher, ...modules.map(name => join(dir, name))].some(path => lstatSync(path, { throwIfNoEntry: false }))) {
    throw new Error('registrationConflict')
  }
  if (lstatSync(marker, { throwIfNoEntry: false }) && !installed()) throw new Error('invalidMarker')
  // Disable the listener even if a changed registration cannot safely be removed.
  if (action === 'uninstall') remove(marker)
  const registered = checkRegistration()
  if (action === 'uninstall') {
    if (registered) registry('delete', key, '/ve', '/f')
    remove(manifestPath)
    remove(launcher)
    for (const name of modules) remove(join(dir, name))
    return
  }

  remove(marker)
  for (const name of modules) {
    const source = new URL('../../electron/service/chrome-collector/' + name, import.meta.url)
    replace(join(dir, name), readFileSync(source))
  }
  replace(launcher, launchScript(), 0o700)
  mkdirSync(dirname(manifestPath), { recursive: true, mode: 0o700 })
  replace(manifestPath, manifest)
  if (windows && !registered) registry('add', key, '/ve', '/t', 'REG_SZ', '/d', manifestPath, '/f')
  replace(marker, MARKER)
}

const action = process.argv[2]
if (process.argv.length !== 3 || !['install', 'uninstall'].includes(action)) {
  console.error('node tools/chrome-collector/register.mjs install|uninstall')
  process.exitCode = 2
} else {
  try {
    register(action)
    console.log('操作完成，请重启桌面端。 / Done. Restart the desktop app.')
  } catch (error) {
    console.error('操作失败 / Failed', error.code || error.message)
    process.exitCode = 1
  }
}
