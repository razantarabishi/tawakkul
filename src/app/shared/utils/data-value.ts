export function objectValue(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid data object.');
  return Object.fromEntries(Object.entries(value));
}
export function textValue(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid data text.');
  return value;
}
export function numericValue(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Invalid data number.');
  return value;
}
export function listValue(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Invalid data list.');
  return value;
}
