import { BadRequestException } from '@nestjs/common';
import * as cities from '../repository/cities.json';
import * as countries from '../repository/countries.json';
import { normalizeLocationKey } from '../../net/utils/attendee-import.util';
import { toTitleCase } from '../../shared/utils/string.utils';

export const MAX_PLACE_NAME_LENGTH = 100;

export interface LocationInput {
  country?: string | null;
  city?: string | null;
  district?: string | null;
}

export interface NormalizedLocation {
  country: string | null;
  city: string | null;
  district: string | null;
}

/** First entry wins where countries share a code (GB is İngiltere). */
export function findCountryNameByCode(iso2: string): string | null {
  return countries.find((c) => c.iso2 === iso2)?.name ?? null;
}

/** Turkish province by name, ignoring case. */
export function findProvince(name: string) {
  const key = normalizeLocationKey(name);
  return cities.find(
    (c) => c.country === 'Türkiye' && normalizeLocationKey(c.name) === key,
  );
}

/** District of a province in the spelling the city list endpoint returns. */
export function findDistrictName(
  province: ReturnType<typeof findProvince>,
  name: string,
): string | null {
  const key = normalizeLocationKey(name);
  const district = province.districts.find(
    (d) => normalizeLocationKey(d.name) === key,
  );
  return district ? toTitleCase(district.name) : null;
}

function invalidLocation(): never {
  throw new BadRequestException('error.invalidLocation');
}

function clean(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') invalidLocation();
  return value.trim() || null;
}

/**
 * Validates user input and returns canonical spellings. Türkiye takes only
 * provinces and districts from the city list; other countries take free text.
 * A city or district without a country means Türkiye (older clients).
 */
export function normalizeLocation(input: LocationInput): NormalizedLocation {
  const city = clean(input.city);
  const district = clean(input.district);
  const countryInput =
    clean(input.country) ?? (city || district ? 'Türkiye' : null);
  if (!countryInput) return { country: null, city: null, district: null };

  const countryKey = normalizeLocationKey(countryInput);
  const country = countries.find(
    (c) => normalizeLocationKey(c.name) === countryKey,
  );
  if (!country) invalidLocation();

  if (country.iso2 !== 'TR') {
    if (
      city?.length > MAX_PLACE_NAME_LENGTH ||
      district?.length > MAX_PLACE_NAME_LENGTH
    ) {
      invalidLocation();
    }
    return { country: country.name, city, district };
  }

  if (!city) {
    if (district) invalidLocation();
    return { country: country.name, city: null, district: null };
  }
  const province = findProvince(city);
  if (!province) invalidLocation();
  const districtName = district ? findDistrictName(province, district) : null;
  if (district && !districtName) invalidLocation();
  return {
    country: country.name,
    city: province.name,
    district: districtName,
  };
}

/**
 * `normalizeLocation` for a partial write: only the fields that were sent are
 * replaced, plus the country when it was implied. Unsent fields stay unsent.
 */
export function withCanonicalLocation<T extends LocationInput>(data: T): T {
  const keys = ['country', 'city', 'district'] as const;
  if (keys.every((key) => data[key] === undefined)) return data;

  const location = normalizeLocation(data);
  const result: T = { ...data };
  for (const key of keys) {
    if (data[key] !== undefined) result[key] = location[key];
  }
  if (location.country) result.country = location.country;
  return result;
}
