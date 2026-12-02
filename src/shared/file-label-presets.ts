import { getTranslator, type AppLocale, type MessageKey } from './i18n';

export const FILE_LABEL_PRESETS = [
  { presetKey: 'red', name: '红色', color: '#FF6566', outline: '#FF373C', previousColor: '#E34D59' },
  { presetKey: 'orange', name: '橙色', color: '#FFA45B', outline: '#FF8D29', previousColor: '#DF792D' },
  { presetKey: 'yellow', name: '黄色', color: '#FFD654', outline: '#FFCB03', previousColor: '#C99516' },
  { presetKey: 'green', name: '绿色', color: '#69D27D', outline: '#35C75A', previousColor: '#35966A' },
  { presetKey: 'blue', name: '蓝色', color: '#4CA0FF', outline: '#0287FF', previousColor: '#3886D8' },
  { presetKey: 'indigo', name: '靛色', color: '#807EFF', outline: '#605DF5', previousColor: '#5358BF' },
  { presetKey: 'violet', name: '紫色', color: '#D85EE7', outline: '#CB30E0', previousColor: '#A453B9' },
] as const;

export type FileLabelPresetKey = typeof FILE_LABEL_PRESETS[number]['presetKey'];

const presetNameKeys = {
  red: 'tags.color.red',
  orange: 'tags.color.orange',
  yellow: 'tags.color.yellow',
  green: 'tags.color.green',
  blue: 'tags.color.blue',
  indigo: 'tags.color.indigo',
  violet: 'tags.color.violet',
} as const satisfies Record<FileLabelPresetKey, MessageKey>;

export function formatFileLabelPresetName(presetKey: FileLabelPresetKey, locale: AppLocale): string {
  return getTranslator(locale)(presetNameKeys[presetKey]);
}

export function findFileLabelPreset(key: unknown) {
  return FILE_LABEL_PRESETS.find(preset => preset.presetKey === key);
}

const FILE_LABEL_PRESET_ACTION_PREFIX = 'file-label-preset:';

export function getFileLabelPresetAction(presetKey: FileLabelPresetKey): string {
  return `${FILE_LABEL_PRESET_ACTION_PREFIX}${presetKey}`;
}

export function resolveFileLabelPresetAction(action: string): FileLabelPresetKey | undefined {
  if (!action.startsWith(FILE_LABEL_PRESET_ACTION_PREFIX)) return undefined;
  return findFileLabelPreset(action.slice(FILE_LABEL_PRESET_ACTION_PREFIX.length))?.presetKey;
}
