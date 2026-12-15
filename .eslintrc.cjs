const windowBridges = require('./tools/architecture/window-bridges.cjs')
const tests = ['**/*.test.*', '**/*.spec.*', '**/*.d.ts', '**/__tests__/**', '**/__fixtures__/**']
const bridge = 'Use a named preload bridge through a service instead of raw IPC.'
const platform = 'Use getDesktopPlatform() from @/platform.'
const request = 'Use a service for host operations and HTTP requests.'
const rawGlobals = ['ipcRenderer', 'ipcMain', 'require'].map(name => ({ name, message: bridge }))
const rawProperties = [
  { property: 'ipcRenderer', message: bridge },
  { property: 'ipcMain', message: bridge },
  { object: 'window', property: 'require', message: bridge },
  { object: 'ReactDOM', property: 'render', message: 'Use createRoot() from react-dom/client.' },
  { object: 'ReactDOM', property: 'unmountComponentAtNode', message: 'Use root.unmount().' },
]
const platformProperties = [
  { object: 'navigator', property: 'userAgent', message: platform },
  { object: 'navigator', property: 'platform', message: platform },
  { object: 'process', property: 'platform', message: platform },
]

function pageProperties(allowed = []) {
  const restricted = windowBridges.filter(name => name.startsWith('electron') && !allowed.includes(name))
  return ['error', ...rawProperties, ...platformProperties,
    ...['window', 'globalThis', 'self'].flatMap(object =>
      ['fetch', ...restricted].map(property => ({ object, property, message: request }))),
  ]
}

module.exports = {
  root: true,
  env: { browser: true, es2020: true },
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
    'plugin:react-hooks/recommended',
  ],
  ignorePatterns: ['dist', '.eslintrc.cjs'],
  parser: '@typescript-eslint/parser',
  plugins: ['react-refresh'],
  overrides: [
    {
      files: ['src/**/*.{ts,tsx}'],
      excludedFiles: [...tests, 'src/components/ui/compact-confirm.ts'],
      rules: {
        'no-restricted-syntax': ['error', {
          selector: 'CallExpression[callee.object.name="Modal"]:matches([callee.property.name="confirm"], [callee.property.value="confirm"])',
          message: 'Use openCompactConfirm from @/components/ui/compact-confirm for confirmation dialogs.',
        }],
      },
    },
    {
      files: ['src/**/*.{ts,tsx}'],
      excludedFiles: tests,
      rules: {
        'no-restricted-globals': ['error', ...rawGlobals],
        'no-restricted-properties': ['error', ...rawProperties, ...platformProperties],
        'no-restricted-imports': ['error', {
          name: 'react-dom', importNames: ['render', 'unmountComponentAtNode'],
          message: 'Use createRoot() from react-dom/client.',
        }],
      },
    },
    {
      files: ['src/platform/**/*.{ts,tsx}'],
      excludedFiles: tests,
      rules: { 'no-restricted-properties': ['error', ...rawProperties] },
    },
    {
      files: ['src/{views,layouts,components/ui,features/system-workspace/views}/**/*.{ts,tsx}'],
      excludedFiles: tests,
      rules: {
        'no-restricted-globals': ['error', ...rawGlobals, { name: 'fetch', message: request }],
        'no-restricted-properties': pageProperties(),
      },
    },
    {
      // 资料库页面仍编排浏览器导航、状态订阅和浮层可用性。
      files: ['src/views/library/detail/**/*.{ts,tsx}'],
      excludedFiles: tests,
      rules: {
        'no-restricted-properties': pageProperties(['electronEmbeddedBrowser', 'electronOverlay']),
      },
    },
  ],
  rules: {
    'react-refresh/only-export-components': [
      'warn',
      { allowConstantExport: true },
    ],
    '@typescript-eslint/no-explicit-any': 'off', // 去除 any 警告
  },
}
