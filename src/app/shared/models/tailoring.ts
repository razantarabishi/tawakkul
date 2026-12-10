export const MEASUREMENTS = [
  { key: 'height', min: 50, max: 250, unit: 'cm' },
  { key: 'weight', min: 10, max: 350, unit: 'kg' },
  { key: 'bust', min: 20, max: 250, unit: 'cm' },
  { key: 'waist', min: 20, max: 250, unit: 'cm' },
  { key: 'hips', min: 20, max: 250, unit: 'cm' },
  { key: 'shoulder', min: 10, max: 100, unit: 'cm' },
  { key: 'sleeve', min: 10, max: 120, unit: 'cm' },
  { key: 'length', min: 20, max: 220, unit: 'cm' },
] as const;
export type MeasurementKey = (typeof MEASUREMENTS)[number]['key'];
export type Measurements = Record<MeasurementKey, number>;
export interface Tailoring {
  readonly values: Measurements;
  readonly notes: string;
}
export const REQUEST_STATUSES = [
  'submitted',
  'under_review',
  'awaiting_customer',
  'approved',
  'in_production',
  'ready',
  'completed',
  'cancelled',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export function allowedRequestStatuses(current: RequestStatus): readonly RequestStatus[] {
  const next: Record<RequestStatus, readonly RequestStatus[]> = {
    submitted: ['under_review'],
    under_review: ['approved', 'awaiting_customer'],
    awaiting_customer: ['under_review'],
    approved: ['in_production'],
    in_production: ['ready'],
    ready: ['completed'],
    completed: [],
    cancelled: [],
  };
  return current === 'completed' || current === 'cancelled'
    ? [current]
    : [...next[current], current, 'cancelled'];
}
export function isCustomSize(name: string): boolean {
  return name.trim().toLowerCase() === 'custom size';
}
