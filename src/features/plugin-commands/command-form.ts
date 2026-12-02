import { getTranslator, type MessageKey, type MessageValues, type Translate } from '@/shared/i18n';
import type { PluginToolSchema } from '../../../packages/plugin-sdk/index.js';

/** Resource and destination identities are always supplied by host pickers. */
export function commandParameterSchema(schema: PluginToolSchema): PluginToolSchema {
  const reserved = new Set(['resource', 'resources', 'destination']);
  return { ...schema, properties: Object.fromEntries(Object.entries(schema.properties ?? {}).filter(([key]) => !reserved.has(key))),
    required: (schema.required ?? []).filter(key => !reserved.has(key)) };
}

export function initialCommandValue(schema: PluginToolSchema): unknown {
  if (schema.enum?.length) return schema.enum[0];
  switch (schema.type) {
    case 'object': return Object.fromEntries((schema.required ?? []).map(key => [key, initialCommandValue(schema.properties![key])]));
    case 'array': return Array.from({ length: schema.minItems ?? 0 }, () => initialCommandValue(schema.items!));
    case 'boolean': return false;
    case 'null': return null;
    default: return '';
  }
}

export class CommandValidationError extends Error {
  constructor(readonly key: MessageKey, readonly path: string, readonly values?: MessageValues) {
    super();
    this.message = this.format(getTranslator());
  }

  format(t: Translate): string {
    return t('plugins.form.issue', { field: t('plugins.form.parameter') + this.path, issue: t(this.key, this.values) });
  }
}

/** Converts only schema-declared fields; never forwards arbitrary renderer JSON. */
export function parseCommandValue(schema: PluginToolSchema, draft: unknown, path = ''): unknown {
  const fail = (key: MessageKey, values?: MessageValues): never => { throw new CommandValidationError(key, path, values); };
  let value: unknown;
  switch (schema.type) {
    case 'object': {
      if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return fail('plugins.form.object');
      const record = draft as Record<string, unknown>;
      const required = new Set(schema.required ?? []);
      const entries: Array<[string, unknown]> = [];
      for (const [key, child] of Object.entries(schema.properties ?? {})) {
        if (Object.prototype.hasOwnProperty.call(record, key)) entries.push([key, parseCommandValue(child, record[key], `${path}.${key}`)]);
        else if (required.has(key)) return fail('plugins.form.required', { name: key });
      }
      value = Object.fromEntries(entries);
      break;
    }
    case 'array': {
      if (!Array.isArray(draft)) return fail('plugins.form.array');
      if (draft.length < (schema.minItems ?? 0) || draft.length > (schema.maxItems ?? 256)) return fail('plugins.form.arraySize', { min: schema.minItems ?? 0, max: schema.maxItems ?? 256 });
      value = draft.map((item, index) => parseCommandValue(schema.items!, item, `${path}[${index + 1}]`));
      if (schema.uniqueItems && new Set((value as unknown[]).map(item => JSON.stringify(item))).size !== draft.length) return fail('plugins.form.unique');
      break;
    }
    case 'number':
    case 'integer': {
      if ((typeof draft !== 'string' && typeof draft !== 'number') || String(draft).trim() === '') return fail('plugins.form.number');
      const numeric = Number(draft);
      if (!Number.isFinite(numeric) || (schema.type === 'integer' && !Number.isSafeInteger(numeric))) return fail('plugins.form.numberFormat');
      if (numeric < schema.minimum! || numeric > schema.maximum!) return fail('plugins.form.numberRange', { min: schema.minimum, max: schema.maximum });
      value = numeric;
      break;
    }
    case 'string': {
      if (typeof draft !== 'string') return fail('plugins.form.string');
      const length = Array.from(draft).length;
      if (length < (schema.minLength ?? 0) || length > (schema.maxLength ?? 4096)) return fail('plugins.form.stringLength', { min: schema.minLength ?? 0, max: schema.maxLength ?? 4096 });
      value = draft;
      break;
    }
    case 'boolean': if (typeof draft !== 'boolean') return fail('plugins.form.boolean'); value = draft; break;
    case 'null': value = null; break;
  }
  if (schema.enum && !schema.enum.includes(value as never)) return fail('plugins.form.enum');
  return value;
}
