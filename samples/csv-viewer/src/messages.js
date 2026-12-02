const messages = {
  'zh-CN': {
    title: 'CSV 开发样板',
    reload: '重新读取',
    compact: '紧凑显示',
    previous: '上一页',
    next: '下一页',
    connecting: '正在连接宿主',
    reading: '正在读取',
    waiting: '等待宿主授权当前资源',
    paused: '已暂停',
    preview: ({ count, number }) => `只读预览：${number.format(count)} 行`,
    page: ({ current, total, number }) => `${number.format(current)} / ${number.format(total)} 页`,
    SIZE_LIMIT: 'CSV 超过 4 MiB 读取上限',
    UTF8_REQUIRED: 'CSV 仅支持有效的 UTF-8 编码，请先转换文件编码。',
    FORBIDDEN: '当前文件读取授权已失效。',
    CONTENT_CHANGED: '文件内容已变化，请重新打开。',
    TIMEOUT: '读取超时，请重试。',
    UNAVAILABLE: '资源或查看器不可用，请重新打开。',
    LIMIT: '读取超过限制。',
    CELLS_LIMIT: 'CSV 列数或单元格总数超过限制',
    ROWS_LIMIT: 'CSV 行数超过限制',
    FIELD_LIMIT: 'CSV 单元格长度超过限制',
    PARSE_FINISHED: 'CSV 解析已结束',
    QUOTE_FORMAT: 'CSV 引号格式错误',
    QUOTE_OPEN: 'CSV 引号未闭合',
    READ_FAILED: '读取 CSV 失败，请重试。',
    SAVE_FAILED: '无法保存紧凑显示设置。',
  },
  'en-US': {
    title: 'CSV viewer',
    reload: 'Reload',
    compact: 'Compact view',
    previous: 'Previous page',
    next: 'Next page',
    connecting: 'Connecting to host',
    reading: 'Reading CSV',
    waiting: 'Waiting for file access',
    paused: 'Paused',
    preview: ({ count, number, plural }) => `Read-only preview: ${number.format(count)} ${plural.select(count) === 'one' ? 'row' : 'rows'}`,
    page: ({ current, total, number }) => `Page ${number.format(current)} / ${number.format(total)}`,
    SIZE_LIMIT: 'CSV exceeds the 4 MiB limit',
    UTF8_REQUIRED: 'Convert the CSV to valid UTF-8 and try again.',
    FORBIDDEN: 'Read access for this file has expired.',
    CONTENT_CHANGED: 'The file changed. Reopen it to continue.',
    TIMEOUT: 'The read timed out. Try again.',
    UNAVAILABLE: 'The file or viewer is unavailable. Reopen the file.',
    LIMIT: 'The read exceeded its limits.',
    CELLS_LIMIT: 'CSV exceeds the column or cell limit',
    ROWS_LIMIT: 'CSV exceeds the row limit',
    FIELD_LIMIT: 'A CSV cell exceeds the length limit',
    PARSE_FINISHED: 'CSV parsing has already finished',
    QUOTE_FORMAT: 'Invalid CSV quotation marks',
    QUOTE_OPEN: 'A CSV field has an unclosed quotation mark',
    READ_FAILED: 'Could not read CSV. Try again.',
    SAVE_FAILED: 'Could not save compact view settings.',
  },
};

export function csvTranslator(locale) {
  const supported = locale === 'en-US' ? locale : 'zh-CN';
  const catalog = messages[supported];
  const number = new Intl.NumberFormat(supported);
  const plural = new Intl.PluralRules(supported);
  return (key, values) => {
    const message = Object.hasOwn(catalog, key) ? catalog[key] : catalog.READ_FAILED;
    return typeof message === 'function' ? message({ ...values, number, plural }) : message;
  };
}
