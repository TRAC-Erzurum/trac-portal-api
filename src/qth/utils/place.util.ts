import {
  findCountryNameByCode,
  findDistrictName,
  findProvince,
  MAX_PLACE_NAME_LENGTH,
} from './location.util';

export interface NominatimReverse {
  address?: Record<string, string>;
  display_name?: string;
}

export interface PlaceResult {
  country: string | null;
  countryCode: string | null;
  city: string | null;
  district: string | null;
  displayName: string | null;
}

/** Maps a Nominatim reverse answer (null: "no address") to the portal's fields. */
export function toPlaceResult(data: NominatimReverse | null): PlaceResult {
  const address = data?.address ?? {};
  const countryCode = address.country_code?.toUpperCase() ?? null;
  const values = (...keys: string[]) =>
    keys.map((key) => (address[key] ?? '').trim()).filter(Boolean);

  let city: string | null = null;
  let district: string | null = null;
  if (countryCode === 'TR') {
    const province = values('province', 'state', 'region', 'state_district')
      .map(findProvince)
      .find(Boolean);
    if (province) {
      city = province.name;
      district =
        values(
          'town',
          'county',
          'municipality',
          'city',
          'city_district',
          'suburb',
          'village',
        )
          .map((name) => findDistrictName(province, name))
          .find(Boolean) ?? null;
    }
  } else {
    const first = (...keys: string[]) =>
      values(...keys)[0]?.slice(0, MAX_PLACE_NAME_LENGTH) ?? null;
    // City-states (Berlin) have no province level: the city stands in for it.
    city = first('state', 'province', 'region', 'state_district', 'city');
    district = first('county', 'city', 'town', 'municipality', 'village');
  }

  return {
    country: countryCode ? findCountryNameByCode(countryCode) : null,
    countryCode,
    city,
    district,
    displayName: data?.display_name ?? null,
  };
}
