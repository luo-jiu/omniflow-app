// Electron waits for the entry module before emitting ready. Keep development
// watchers and production builds from replacing the bundle another app loads.
const buildPid = process.env.OMNIFLOW_DEV_BUILD_PID
if (buildPid && /^\d+$/.test(buildPid)) {
  await import(`./.cache/electron-dev/${buildPid}/main.js`)
} else {
  await import('./dist-electron/main.js')
}
