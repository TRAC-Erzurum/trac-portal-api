import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Country } from '../entities/country.entity';
import { City } from '../entities/city.entity';
import * as _ from 'lodash';
import * as cities from '../repository/cities.json';
import * as countries from '../repository/countries.json';
import { toTitleCase } from '../../shared/utils/string.utils';
import {
  LocationInput,
  normalizeLocation,
  NormalizedLocation,
} from '../utils/location.util';
import {
  NominatimReverse,
  PlaceResult,
  toPlaceResult,
} from '../utils/place.util';

const OPENTOPODATA_URL = 'https://api.opentopodata.org/v1/aster30m';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/reverse';
const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const PHOTON_SEARCH_URL = 'https://photon.komoot.io/api';

/** In-memory cache for geocode results. Key: "city|district|country" */
const geocodeCache = new Map<string, { lat: number; lng: number } | null>();

/** In-memory cache for place search results. Key: "query|limit" */
const searchCache = new Map<
  string,
  Array<{ lat: number; lng: number; displayName: string; type: string }>
>();

/** Nominatim usage policy: at most one request per second for the whole app. */
const NOMINATIM_INTERVAL_MS = 1100;
const NOMINATIM_TIMEOUT_MS = 8000;
const NOMINATIM_MAX_QUEUE_WAIT_MS = 8000;
const REVERSE_CACHE_MAX = 5000;

/** Reverse geocode answers by rounded point; null means "no address". */
const reverseCache = new Map<string, NominatimReverse | null>();

/** The process-wide serial queue in front of Nominatim. */
let nominatimTail: Promise<void> = Promise.resolve();
let nominatimWaiting = 0;
let nominatimLastStart = -Infinity;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Turkey bounding box for Nominatim viewbox bias.
 * Format: west,south,east,north (lon,lat,lon,lat)
 */
const TURKEY_VIEWBOX = '25.5,35.8,44.8,42.1';

@Injectable()
export class QthService {
  constructor() {}

  /**
   * Resolve city, optional district and optional country to approximate coordinates.
   * Tries Photon first (often more reliable / different network), then Nominatim.
   * Results are cached. Works for any location worldwide.
   */
  async getGeocode(
    city: string,
    district?: string,
    country?: string,
  ): Promise<{ lat: number; lng: number } | null> {
    const cityTrim = (city ?? '').trim();
    const districtTrim = (district ?? '').trim();
    const countryTrim = (country ?? '').trim();
    if (!cityTrim) return null;

    const cacheKey = `${cityTrim.toLowerCase()}|${districtTrim.toLowerCase()}|${countryTrim.toLowerCase()}`;
    const cached = geocodeCache.get(cacheKey);
    if (cached !== undefined) return cached;

    const isTurkey =
      !countryTrim || /^(türkiye|turkey|tur|türk)$/i.test(countryTrim);

    // 1) İl + ilçe varsa Nominatim structured (city, county, country) — ilçe konumuna daha iyi uyar
    if (cityTrim && districtTrim) {
      const countryForApi = countryTrim || (isTurkey ? 'Türkiye' : '');
      const structured = await this.geocodeViaNominatimStructured(
        cityTrim,
        districtTrim,
        countryForApi,
      );
      if (structured) {
        geocodeCache.set(cacheKey, structured);
        return structured;
      }
    }

    // 2) Serbest metin: ilçe önde (district, city, country) — geocoder ilçe noktasına yönlensin
    const districtFirst =
      districtTrim && cityTrim
        ? `${districtTrim}, ${cityTrim}${countryTrim ? ', ' + countryTrim : ''}`
        : [cityTrim, districtTrim]
            .filter(Boolean)
            .concat(countryTrim ? [countryTrim] : [])
            .join(', ');

    const photonResult = await this.geocodeViaPhoton(districtFirst);
    if (photonResult) {
      geocodeCache.set(cacheKey, photonResult);
      return photonResult;
    }

    // 3) Nominatim serbest metin (ilçe önde)
    const viewboxParam = isTurkey ? `&viewbox=${TURKEY_VIEWBOX}&bounded=0` : '';
    const url = `${NOMINATIM_SEARCH_URL}?q=${encodeURIComponent(districtFirst)}&format=json&limit=1${viewboxParam}`;
    try {
      const res = await this.nominatimFetch(url);
      if (!res.ok) {
        geocodeCache.set(cacheKey, null);
        return null;
      }
      const data = (await res.json()) as Array<{ lat: string; lon: string }>;
      const first = data?.[0];
      if (!first?.lat || !first?.lon) {
        geocodeCache.set(cacheKey, null);
        return null;
      }
      const lat = Number(first.lat);
      const lon = Number(first.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        geocodeCache.set(cacheKey, null);
        return null;
      }
      const result = { lat, lng: lon };
      geocodeCache.set(cacheKey, result);
      return result;
    } catch {
      // Not cached: a busy queue or a timeout says nothing about the place.
      return null;
    }
  }

  /**
   * Nominatim structured search: city, county (ilçe), country ayrı parametre.
   * Serbest metine göre ilçe/şehir eşleşmesi daha tutarlı olabilir.
   */
  private async geocodeViaNominatimStructured(
    city: string,
    county: string,
    country: string,
  ): Promise<{ lat: number; lng: number } | null> {
    const params = new URLSearchParams({
      city: city.trim(),
      county: county.trim(),
      format: 'json',
      limit: '1',
    });
    if (country) params.set('country', country.trim());
    const url = `${NOMINATIM_SEARCH_URL}?${params.toString()}`;
    try {
      const res = await this.nominatimFetch(url);
      if (!res.ok) return null;
      const data = (await res.json()) as Array<{ lat: string; lon: string }>;
      const first = data?.[0];
      if (!first?.lat || !first?.lon) return null;
      const lat = Number(first.lat);
      const lon = Number(first.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      return { lat, lng: lon };
    } catch {
      return null;
    }
  }

  /** Single-result geocode via Photon (used by getGeocode). */
  private async geocodeViaPhoton(
    query: string,
  ): Promise<{ lat: number; lng: number } | null> {
    const params = new URLSearchParams({
      q: query,
      limit: '1',
      lang: 'tr',
      lat: '39.9',
      lon: '32.85',
    });
    const url = `${PHOTON_SEARCH_URL}?${params.toString()}`;
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'TRAC-Portal/1.0',
        },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        features?: Array<{ geometry?: { coordinates?: [number, number] } }>;
      };
      const first = data.features?.[0];
      const coords = first?.geometry?.coordinates;
      if (!coords || coords.length !== 2) return null;
      const [lng, lat] = coords;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      return { lat, lng };
    } catch {
      return null;
    }
  }

  /**
   * Free-text place search. Uses Photon (better fuzzy/partial matching) as
   * primary engine, falls back to Nominatim if Photon returns no results.
   * Results are cached in-memory per query+limit.
   */
  async searchPlace(
    query: string,
    limit: number,
  ): Promise<
    Array<{ lat: number; lng: number; displayName: string; type: string }>
  > {
    const cacheKey = `${query.toLowerCase()}|${limit}`;
    const cached = searchCache.get(cacheKey);
    if (cached !== undefined) return cached;

    // 1) Photon — excellent fuzzy/partial matching
    let results = await this.photonSearch(query, limit);

    try {
      // 2) Nominatim fallback (Turkey-biased)
      if (results.length === 0) {
        results = await this.nominatimSearch(query, limit);
      }

      // 3) Nominatim without country restriction
      if (results.length === 0) {
        results = await this.nominatimSearch(query, limit, false);
      }
    } catch {
      // Not cached, so the next search asks again.
      return [];
    }

    searchCache.set(cacheKey, results);
    return results;
  }

  /** Photon geocoder — OSM-based, great for fuzzy/partial name matching */
  private async photonSearch(
    query: string,
    limit: number,
  ): Promise<
    Array<{ lat: number; lng: number; displayName: string; type: string }>
  > {
    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
      lang: 'tr',
      lat: '39.9', // Turkey center bias
      lon: '32.85',
    });
    const url = `${PHOTON_SEARCH_URL}?${params.toString()}`;
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'TRAC-Portal/1.0',
        },
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: {
            name?: string;
            street?: string;
            city?: string;
            state?: string;
            country?: string;
            district?: string;
            postcode?: string;
            osm_value?: string;
            type?: string;
          };
        }>;
      };
      return (data.features ?? [])
        .filter((f) => f.geometry?.coordinates?.length === 2)
        .map((f) => {
          const [lng, lat] = f.geometry.coordinates;
          const p = f.properties ?? {};
          const parts = [
            p.name,
            p.street,
            p.district,
            p.city,
            p.state,
            p.country,
          ].filter(Boolean);
          // Deduplicate adjacent identical parts (e.g. "Erzurum, Erzurum")
          const deduped = parts.filter((v, i) => i === 0 || v !== parts[i - 1]);
          return {
            lat,
            lng,
            displayName: deduped.join(', '),
            type: p.osm_value ?? p.type ?? '',
          };
        })
        .filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lng));
    } catch {
      return [];
    }
  }

  /** Low-level Nominatim search call */
  private async nominatimSearch(
    query: string,
    limit: number,
    biasToTurkey = true,
  ): Promise<
    Array<{ lat: number; lng: number; displayName: string; type: string }>
  > {
    const params = new URLSearchParams({
      q: query,
      format: 'json',
      limit: String(limit),
      addressdetails: '1',
      dedupe: '1',
      namedetails: '1',
    });
    if (biasToTurkey) {
      params.set('countrycodes', 'tr');
      params.set('viewbox', TURKEY_VIEWBOX);
      params.set('bounded', '0');
    }
    const url = `${NOMINATIM_SEARCH_URL}?${params.toString()}`;
    const res = await this.nominatimFetch(url);
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      lat: string;
      lon: string;
      display_name: string;
      type: string;
    }>;
    return (data ?? [])
      .filter((d) => d.lat && d.lon)
      .map((d) => ({
        lat: Number(d.lat),
        lng: Number(d.lon),
        displayName: d.display_name ?? '',
        type: d.type ?? '',
      }))
      .filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lng));
  }

  /**
   * The only way out to Nominatim: one request at a time, starts at least
   * 1.1 s apart, each with a timeout. Rejects a request that would wait, or
   * has waited, more than 8 s for its turn.
   */
  private nominatimFetch(url: string): Promise<Response> {
    const busy = () => new Error('Nominatim queue is busy');
    const nextStartIn = Math.max(
      0,
      nominatimLastStart + NOMINATIM_INTERVAL_MS - performance.now(),
    );
    if (
      nextStartIn + nominatimWaiting * NOMINATIM_INTERVAL_MS >
      NOMINATIM_MAX_QUEUE_WAIT_MS
    ) {
      return Promise.reject(busy());
    }
    nominatimWaiting++;

    return new Promise<Response>((resolve, reject) => {
      let waiting = true;
      const leaveQueue = () => {
        waiting = false;
        nominatimWaiting--;
      };
      const timer = setTimeout(() => {
        leaveQueue();
        reject(busy());
      }, NOMINATIM_MAX_QUEUE_WAIT_MS);

      nominatimTail = nominatimTail.then(async () => {
        // A timer can fire slightly early, so check the clock again.
        while (waiting) {
          const delay =
            nominatimLastStart + NOMINATIM_INTERVAL_MS - performance.now();
          if (delay <= 0) break;
          await sleep(delay);
        }
        if (!waiting) return;
        clearTimeout(timer);
        leaveQueue();
        nominatimLastStart = performance.now();
        try {
          resolve(
            await fetch(url, {
              headers: {
                Accept: 'application/json',
                'Accept-Language': 'tr,en',
                'User-Agent': 'TRAC-Portal/1.0',
              },
              signal: AbortSignal.timeout(NOMINATIM_TIMEOUT_MS),
            }),
          );
        } catch (error) {
          reject(error as Error);
        }
      });
    });
  }

  /** Cached Nominatim reverse lookup. Throws on failure; failures are not cached. */
  private async reverseLookup(
    lat: number,
    lng: number,
  ): Promise<NominatimReverse | null> {
    const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    const cached = reverseCache.get(cacheKey);
    if (cached !== undefined) return cached;

    const url = `${NOMINATIM_URL}?lat=${lat}&lon=${lng}&format=jsonv2&addressdetails=1`;
    const res = await this.nominatimFetch(url);
    if (!res.ok) throw new Error(`Nominatim answered ${res.status}`);
    const data = (await res.json()) as NominatimReverse & { error?: string };
    const result = data?.error ? null : data;

    if (reverseCache.size >= REVERSE_CACHE_MAX) {
      reverseCache.delete(reverseCache.keys().next().value as string);
    }
    reverseCache.set(cacheKey, result);
    return result;
  }

  /** @deprecated Use `getPlace`. Kept until the UI no longer calls /qth/reverse. */
  async getReverseGeocode(
    lat: number,
    lng: number,
  ): Promise<NominatimReverse | null> {
    try {
      return await this.reverseLookup(lat, lng);
    } catch {
      return null;
    }
  }

  async getPlace(lat: number, lng: number): Promise<PlaceResult> {
    let data: NominatimReverse | null;
    try {
      data = await this.reverseLookup(lat, lng);
    } catch {
      throw new ServiceUnavailableException('error.geocodeUnavailable');
    }
    return toPlaceResult(data);
  }

  normalizeLocation(input: LocationInput): NormalizedLocation {
    return normalizeLocation(input);
  }

  async getElevation(lat: number, lng: number): Promise<number> {
    const url = `${OPENTOPODATA_URL}?locations=${lat},${lng}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    const data = (await res.json()) as {
      results?: Array<{ elevation: number }>;
      status?: string;
    };
    const m = data.results?.[0]?.elevation;
    if (typeof m === 'number' && Number.isFinite(m)) {
      return Math.round(m);
    }
    // Deniz/okyanus vb. için veri dönmeyebilir; rakamı 0 kabul et
    return 0;
  }

  async getCountries(): Promise<Country[]> {
    return countries
      .map(({ name, iso2 }) => ({ name, iso2 }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  }

  async getCities(countryName: string): Promise<City[]> {
    return _.chain(cities)
      .filter((city) => city.country === countryName)
      .map((city) => ({
        ...city,
        districts: _.map(city.districts, (district) => ({
          ...district,
          name: toTitleCase(district.name),
        })),
      }))
      .sortBy('name')
      .value();
  }
}
