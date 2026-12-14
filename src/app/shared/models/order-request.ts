import { objectValue, textValue, numericValue, listValue } from '../utils/data-value';
import { Measurements, RequestStatus, REQUEST_STATUSES } from './tailoring';

export interface OrderRequestItem {
  readonly id: string;
  readonly image_url: string | null;
  readonly product_name: Record<string, string>;
  readonly color_name: string;
  readonly size_name: string;
  readonly quantity: number;
  readonly unit_price: number;
  readonly currency: string;
  readonly measurements: Measurements | null;
  readonly customer_notes: string;
  readonly status: RequestStatus;
  readonly history: readonly {
    readonly status: RequestStatus;
    readonly at: string;
    readonly note: string;
  }[];
}
export interface OrderRequest {
  readonly id: string;
  readonly reference: number;
  readonly created_at: string;
  readonly customer_name: string;
  readonly phone: string;
  readonly address: string;
  readonly checkout_contact: Readonly<Record<string, string>> | null;
  readonly checkout_quote: {
    readonly subtotal: number;
    readonly shipping: number;
    readonly discount: number;
    readonly total: number;
    readonly currency: string;
    readonly code: string;
  } | null;
  readonly items: readonly OrderRequestItem[];
}

function statusValue(value: unknown): RequestStatus {
  const status = REQUEST_STATUSES.find((status) => status === value);
  if (!status) throw new Error('Invalid request status.');
  return status;
}
function measurementValue(value: unknown): Measurements | null {
  if (value === null) return null;
  const row = objectValue(value);
  return {
    height: numericValue(row['height']),
    weight: numericValue(row['weight']),
    bust: numericValue(row['bust']),
    waist: numericValue(row['waist']),
    hips: numericValue(row['hips']),
    shoulder: numericValue(row['shoulder']),
    sleeve: numericValue(row['sleeve']),
    length: numericValue(row['length']),
  };
}
export function parseOrderRequests(value: unknown): OrderRequest[] {
  return listValue(value).map((value) => {
    const row = objectValue(value);
    return {
      id: textValue(row['id']),
      reference: numericValue(row['reference']),
      created_at: textValue(row['created_at']),
      customer_name: textValue(row['customer_name']),
      phone: textValue(row['phone']),
      address: textValue(row['address']),
      checkout_contact:
        row['checkout_contact'] == null
          ? null
          : Object.fromEntries(
              Object.entries(objectValue(row['checkout_contact'])).map(([key, value]) => [
                key,
                textValue(value),
              ]),
            ),
      checkout_quote: quoteValue(row['checkout_quote']),
      items: listValue(row['items']).map((value) => {
        const item = objectValue(value);
        return {
          id: textValue(item['id']),
          image_url: typeof item['image_url'] === 'string' ? item['image_url'] : null,
          product_name: Object.fromEntries(
            Object.entries(objectValue(item['product_name'])).map(([key, value]) => [
              key,
              textValue(value),
            ]),
          ),
          color_name: textValue(item['color_name']),
          size_name: textValue(item['size_name']),
          quantity: numericValue(item['quantity']),
          unit_price: numericValue(item['unit_price']),
          currency: textValue(item['currency']),
          measurements: measurementValue(item['measurements']),
          customer_notes: textValue(item['customer_notes']),
          status: statusValue(item['status']),
          history: listValue(item['history']).map((value) => {
            const event = objectValue(value);
            return {
              status: statusValue(event['status']),
              at: textValue(event['at']),
              note: textValue(event['note']),
            };
          }),
        };
      }),
    };
  });
}

function quoteValue(value: unknown): OrderRequest['checkout_quote'] {
  if (value == null) return null;
  const row = objectValue(value);
  return {
    subtotal: numericValue(row['subtotal']),
    shipping: numericValue(row['shipping']),
    discount: numericValue(row['discount']),
    total: numericValue(row['total']),
    currency: textValue(row['currency']),
    code: textValue(row['code']),
  };
}
