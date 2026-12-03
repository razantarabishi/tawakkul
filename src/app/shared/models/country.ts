export interface PhoneCountry {
  readonly isoCode: string;
  readonly name: string;
  readonly dialCode: string;
  readonly flagUrl: string;
}

export function parsePhoneCountry(value: unknown): PhoneCountry {
  if (!value || typeof value !== 'object') throw new Error('Invalid country.');
  const row = Object.fromEntries(Object.entries(value));
  const isoCode: unknown = row['iso_code'];
  const name: unknown = row['name'];
  const dialCode: unknown = row['dial_code'];
  const flagUrl: unknown = row['flag_url'];
  if (
    typeof isoCode !== 'string' ||
    !/^[A-Z]{2}$/.test(isoCode) ||
    typeof name !== 'string' ||
    !name.trim() ||
    typeof dialCode !== 'string' ||
    !/^\+[1-9][0-9]{0,3}$/.test(dialCode) ||
    flagUrl !== `https://flagcdn.com/${isoCode.toLowerCase()}.svg`
  )
    throw new Error('Invalid country data.');
  return { isoCode, name, dialCode, flagUrl };
}
