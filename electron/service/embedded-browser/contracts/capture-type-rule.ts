import type { CatCatchSizeOperator, CompiledCatCatchSizedRule } from '../cat-catch-port/network/rules'

const sizeUnits = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }
const typeRule = /^([^\s<>=!~]+)(?:\s*(<=|>=|!=|<|>|=|~)\s*(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?\s*(B|KB|MB|GB))?$/i

// Both settings fields accept the existing bare names and an optional byte condition.
export function parseCaptureTypeRule(value: string): { name: string; condition?: CompiledCatCatchSizedRule } | null {
  // Older MIME lists can include parameters, e.g. video/mp4; codecs="avc1".
  const nameAndSize = /^\s*[^\s/;]+\/[^\s/;]+\s*;/.test(value) ? value.slice(0, value.indexOf(';')) : value
  const match = typeRule.exec(nameAndSize.trim())
  if (!match) return null
  const [, rawName, operator, first, last, unit] = match
  const name = rawName.toLowerCase()
  if (!operator) return { name }
  if ((operator === '~') !== Boolean(last)) return null
  const multiplier = sizeUnits[unit.toUpperCase() as keyof typeof sizeUnits]
  const min = Math.round(Number(first) * multiplier)
  const max = last ? Math.round(Number(last) * multiplier) : min
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || max < min) return null
  if (operator === '~' && min === max) return { name, condition: { operator: '=', size: min, unit: 'B', state: true } }
  return { name, condition: { operator: operator as CatCatchSizeOperator, size: min, unit: 'B', state: true, min, max } }
}
