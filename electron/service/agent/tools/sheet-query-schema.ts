import { SHEET_AGGREGATIONS, SHEET_FILTER_OPERATORS } from '../documents/document.types';

export const sheetReadProperties = {
  sheet: { type: 'string', minLength: 1, maxLength: 128 },
  range: { type: 'string', minLength: 2, maxLength: 40 },
  offset: { type: 'integer', minimum: 1 },
  column: { type: 'integer', minimum: 1 },
} as const;

export const attachmentSheetReadProperties = {
  ...sheetReadProperties,
  limit: { type: 'integer', minimum: 1 },
  revision: { type: 'string', pattern: '^[a-f0-9]{64}$' },
} as const;

const column = { type: 'string', pattern: '^[A-Za-z]{1,3}$' };
export const sheetQueryProperties = {
  filters: {
    type: 'array', maxItems: 8,
    items: {
      type: 'object', additionalProperties: false, required: ['column', 'operator', 'value'],
      properties: {
        column,
        operator: { type: 'string', enum: [...SHEET_FILTER_OPERATORS] },
        value: { anyOf: [{ type: 'string', maxLength: 256 }, { type: 'number' }, { type: 'boolean' }] },
      },
    },
  },
  aggregate: {
    type: 'object', additionalProperties: false, required: ['column', 'operation'],
    properties: { column, operation: { type: 'string', enum: [...SHEET_AGGREGATIONS] } },
  },
} as const;
