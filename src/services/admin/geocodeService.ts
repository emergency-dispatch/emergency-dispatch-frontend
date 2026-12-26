import { MAPBOX_ACCESS_TOKEN } from '../mapboxService';
import { MAP_CENTER } from '../../data/liveMapMeta';
import { boundaryBounds, pointInBoundary, type PolygonCoords } from '../../components/admin/settings/serviceAreaBoundary';

export interface AddressSuggestion {
  label: string;
  lat: number;
  lng: number;
}

const LIMIT = 5;
const GEOCODE_TIMEOUT_MS = 3500;
const NOMINATIM_COOLDOWN_MS = 30_000;
let nominatimBlockedUntil = 0;

/** Gọi fetch kèm timeout cứng để các nguồn geocoding ngoài (Photon/Nominatim/Mapbox) không bao giờ treo vô hạn. */
async function fetchWithTimeout(
  url: string,
  signal?: AbortSignal,
  timeoutMs = GEOCODE_TIMEOUT_MS
): Promise<Response> {
  const local = new AbortController();
  if (signal?.aborted) local.abort();
  const onParentAbort = () => local.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });
  const timer = setTimeout(() => local.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: local.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

async function searchMapbox(query: string, signal?: AbortSignal): Promise<AddressSuggestion[]> {
  // proximity: ưu tiên kết quả gần Khu Công nghệ cao.
  const url =
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json` +
    `?access_token=${MAPBOX_ACCESS_TOKEN}&country=VN&language=vi&limit=${LIMIT}&proximity=${MAP_CENTER[1]},${MAP_CENTER[0]}`;
  const res = await fetchWithTimeout(url, signal);
  if (!res.ok) throw new Error(`Mapbox ${res.status}`);
  const data = (await res.json()) as { features?: { place_name: string; center: [number, number] }[] };
  return (data.features ?? []).map((f) => ({ label: f.place_name, lng: f.center[0], lat: f.center[1] }));
}

export async function searchNominatim(query: string, signal?: AbortSignal): Promise<AddressSuggestion[]> {
  if (Date.now() < nominatimBlockedUntil) return [];
  const url =
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}` +
    `&format=json&countrycodes=vn&accept-language=vi&limit=${LIMIT}`;
  const res = await fetchWithTimeout(url, signal);
  if (res.status === 429) {
    nominatimBlockedUntil = Date.now() + NOMINATIM_COOLDOWN_MS;
  }
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const data = (await res.json()) as { display_name: string; lat: string; lon: string }[];
  return data.map((d) => ({ label: d.display_name, lat: Number(d.lat), lng: Number(d.lon) }));
}

export interface AdministrativeBoundarySuggestion extends AddressSuggestion {
  /** Ranh giới hành chính từ Nominatim (`Polygon` / `MultiPolygon`), undefined nếu kết quả chỉ là điểm. */
  geojson?: unknown;
  shortName: string;
}

/**
 * Tìm phường/xã/quận/huyện/tỉnh qua OpenStreetMap Nominatim kèm ranh giới đa giác (`polygon_geojson=1`).
 * Chỉ gọi khi người dùng bấm nút tìm hoặc nhấn Enter (tuân thủ OSM Usage Policy).
 */
export async function searchAdministrativeBoundaries(
  query: string,
  signal?: AbortSignal
): Promise<AdministrativeBoundarySuggestion[]> {
  const url =
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}` +
    `&format=jsonv2&polygon_geojson=1&countrycodes=vn&accept-language=vi&limit=${LIMIT}`;
  const res = await fetchWithTimeout(url, signal, 6000);
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const data = (await res.json()) as {
    display_name: string;
    name?: string;
    lat: string;
    lon: string;
    geojson?: { type?: string };
  }[];
  return data
    .map((d) => {
      const type = d.geojson?.type;
      const hasPolygon = type === 'Polygon' || type === 'MultiPolygon';
      const shortName = (d.name?.trim() || d.display_name.split(',')[0]?.trim() || d.display_name).trim();
      return {
        label: d.display_name,
        shortName,
        lat: Number(d.lat),
        lng: Number(d.lon),
        geojson: hasPolygon ? d.geojson : undefined,
      };
    })
    .sort((a, b) => Number(Boolean(b.geojson)) - Number(Boolean(a.geojson)));
}

export interface GeocodeSearchOptions {
  /**
   * Chỉ cho phép gọi OpenStreetMap Nominatim khi người dùng bấm nút tìm (explicit submit).
   * Mặc định là false: khi đang gõ phím / gợi ý autocomplete TUYỆT ĐỐI KHÔNG dùng Nominatim
   * để tuân thủ chính sách sử dụng (Usage Policy) của OpenStreetMap.
   */
  allowNominatim?: boolean;
  /**
   * Cờ tương thích ngược: nếu false thì không fallback sang Nominatim khi Mapbox lỗi / rỗng.
   */
  fallbackToNominatim?: boolean;
}

/**
 * Tìm tọa độ theo địa chỉ (forward geocoding):
 * - Khi đang gõ (mặc định options?.allowNominatim = false): CHỈ DÙNG Mapbox, TUYỆT ĐỐI KHÔNG gọi Nominatim.
 * - Khi người dân bấm nút tìm (options?.allowNominatim = true): thử Mapbox trước, nếu rỗng / lỗi mới gọi Nominatim một lần duy nhất.
 */
export async function searchAddress(
  query: string,
  signal?: AbortSignal,
  options?: GeocodeSearchOptions
): Promise<AddressSuggestion[]> {
  const isMapboxDisabled =
    typeof window !== 'undefined' && sessionStorage.getItem('resq_mapbox_geocode_disabled') === 'true';

  const shouldFallback = options?.allowNominatim ?? options?.fallbackToNominatim ?? false;
  const explicitNoFallback = options?.fallbackToNominatim === false;

  if (MAPBOX_ACCESS_TOKEN && !MAPBOX_ACCESS_TOKEN.includes('dummy') && !isMapboxDisabled) {
    try {
      const results = await searchMapbox(query, signal);
      if (results.length > 0 || !shouldFallback) return results;
    } catch (err: any) {
      if (signal?.aborted) throw err;
      if (err?.message?.includes('401') || err?.message?.includes('403')) {
        try { sessionStorage.setItem('resq_mapbox_geocode_disabled', 'true'); } catch { }
      }
      if (explicitNoFallback) throw err;
      if (!shouldFallback) return [];
    }
  }

  if (shouldFallback) {
    return searchNominatim(query, signal);
  }

  if (explicitNoFallback) {
    throw new Error('Mapbox geocoding unavailable');
  }

  return [];
}

/**
 * Tìm kiếm khi người dùng bấm nút tìm (explicit submit).
 * Cho phép fallback sang Nominatim 1 lần duy nhất nếu Mapbox không tìm thấy.
 */
export async function searchAddressExplicit(
  query: string,
  signal?: AbortSignal
): Promise<AddressSuggestion[]> {
  return searchAddress(query, signal, { allowNominatim: true });
}

/** Tìm toàn quốc trên OpenStreetMap — chỉ gọi khi người dùng chủ động bấm, mỗi lần bấm một yêu cầu (§43). */
export const searchOpenStreetMap = searchNominatim;

/** Vùng tìm kiếm (khu vực phục vụ): tâm + bán kính, kèm đa giác ranh giới nếu Admin đã vẽ (§33). */
export interface SearchArea {
  lat: number;
  lng: number;
  radiusKm: number;
  /** Có đa giác → lọc theo đa giác, bỏ qua bán kính (bán kính cũ thường rộng hơn ranh giới nhiều — TC_OPC_004). */
  polygons?: PolygonCoords[];
}

/** Khung chữ nhật bao quanh vùng (đa giác nếu có, ngược lại vòng tròn): [minLng, minLat, maxLng, maxLat]. */
function areaBbox({ lat, lng, radiusKm, polygons }: SearchArea): [number, number, number, number] {
  const bounds = polygons?.length ? boundaryBounds(polygons) : null;
  if (bounds) return bounds;
  const dLat = radiusKm / 111;
  const dLng = radiusKm / (111 * Math.cos((lat * Math.PI) / 180));
  return [lng - dLng, lat - dLat, lng + dLng, lat + dLat];
}

// Search Box API có địa điểm (trường, công ty, nhà máy…) — Geocoding v5 ở VN chỉ có tên đường.
async function searchMapboxPlaces(query: string, area: SearchArea | undefined, signal?: AbortSignal): Promise<AddressSuggestion[]> {
  const proxLng = area ? area.lng : MAP_CENTER[1];
  const proxLat = area ? area.lat : MAP_CENTER[0];
  const bboxParam = area ? `&bbox=${areaBbox(area).join(',')}` : '';
  const url =
    `https://api.mapbox.com/search/searchbox/v1/forward?q=${encodeURIComponent(query)}` +
    `&access_token=${MAPBOX_ACCESS_TOKEN}&country=vn&language=vi&limit=${LIMIT}` +
    `${bboxParam}&proximity=${proxLng},${proxLat}`;
  const res = await fetchWithTimeout(url, signal);
  if (!res.ok) throw new Error(`Mapbox Search Box ${res.status}`);
  const data = (await res.json()) as {
    features?: {
      geometry: { coordinates: [number, number] };
      properties: { name?: string; full_address?: string; place_formatted?: string; feature_type?: string };
    }[];
  };
  return (data.features ?? []).map(({ geometry, properties: p }) => {
    // Địa điểm: "Tên, địa chỉ". Đường / hẻm không có `full_address` (tên đường chỉ nằm ở `name`, `place_formatted` là
    // phường / quận) → ghép "Tên, phường…" để không mất tên đường. Địa chỉ có số nhà thì `full_address` đã đủ.
    const label =
      p.feature_type === 'poi' || !p.full_address
        ? Array.from(new Set([p.name, p.full_address ?? p.place_formatted].filter(Boolean))).join(', ')
        : p.full_address;
    return { label, lng: geometry.coordinates[0], lat: geometry.coordinates[1] };
  });
}

/**
 * Gợi ý khi gõ ở form trạm Admin: Mapbox Search Box **toàn quốc** (trạm được đặt ngoài khu vực, chỉ bị cảnh báo), ưu tiên gần KCNC.
 * Có cả địa điểm (trường, công ty…) — Geocoding v5 ở VN chỉ có tên đường. Không gọi OpenStreetMap (§43).
 */
export async function searchPlaces(query: string, signal?: AbortSignal): Promise<AddressSuggestion[]> {
  const isMapboxDisabled =
    typeof window !== 'undefined' && sessionStorage.getItem('resq_mapbox_geocode_disabled') === 'true';
  if (!MAPBOX_ACCESS_TOKEN || MAPBOX_ACCESS_TOKEN.includes('dummy') || isMapboxDisabled) {
    throw new Error('Mapbox search unavailable');
  }
  return (await searchMapboxPlaces(query, undefined, signal)).filter((s) => s.label);
}

const citizenSearchCache = new Map<string, { items: AddressSuggestion[]; ts: number }>();
const CITIZEN_CACHE_TTL_MS = 120_000;

/** Xóa cache tìm kiếm Citizen (dùng trong test hoặc khi cần reset trạng thái rate-limit). */
export function resetCitizenSearchCache(): void {
  citizenSearchCache.clear();
  nominatimBlockedUntil = 0;
}

/** Nhận diện nhanh tọa độ dán trực tiếp kiểu "10.8441, 106.8089". */
function parseDirectCoords(raw: string): AddressSuggestion | null {
  const m = raw.match(/^\s*(-?\d{1,2}\.\d{3,})\s*[,;\s]\s*(-?\d{1,3}\.\d{3,})\s*$/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { label: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, lat, lng };
}

/** Làm gọn địa chỉ copy đầy đủ (bỏ mã bưu chính 5-6 số và "Việt Nam") để Photon/Mapbox nhận diện chính xác hơn. */
function simplifyCopiedAddress(raw: string): { cleaned: string; shortened: string | null } {
  const cleaned = raw
    .replace(/,?\s*\b\d{5,6}\b/g, '')
    .replace(/,?\s*(việt nam|vietnam)\s*$/i, '')
    .replace(/\s*,\s*,+/g, ',')
    .replace(/^\s*,\s*|\s*,\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
  const shortened =
    parts.length >= 4
      ? `${parts[0]}, ${parts[1]}, ${parts[parts.length - 1]}`
      : parts.length === 3
        ? `${parts[0]}, ${parts[parts.length - 1]}`
        : null;
  return { cleaned: cleaned || raw, shortened };
}

/** Chuẩn hóa phần tên đường/số nhà đầu tiên để so khớp mềm (bỏ từ phụ "số", "đường", "hẻm", "đ." kể cả sau số nhà). */
function extractCoreStreetToken(segment: string): string {
  return segment
    .toLowerCase()
    .replace(/(?:^|\s)(?:số|so|đường|duong|đ\.|d\.|phố|pho|hẻm|hem|ngõ|ngo)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesCoreStreet(label: string, coreToken: string): boolean {
  if (coreToken.length < 2) return false;
  const low = label.toLowerCase();
  if (low.includes(coreToken)) return true;
  // Khớp theo từng từ có nghĩa nếu chuỗi dán có thêm số nhà / ký hiệu phụ
  const words = coreToken.split(' ').filter((w) => w.length >= 2);
  return words.length >= 2 && words.every((w) => low.includes(w));
}

async function searchPhoton(query: string, signal?: AbortSignal): Promise<AddressSuggestion[]> {
  const url =
    `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}` +
    `&lat=${MAP_CENTER[0]}&lon=${MAP_CENTER[1]}&limit=${LIMIT + 2}`;
  const res = await fetchWithTimeout(url, signal, 2800);
  if (!res.ok) throw new Error(`Photon ${res.status}`);
  const data = (await res.json()) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] };
      properties?: {
        name?: string;
        street?: string;
        housenumber?: string;
        district?: string;
        county?: string;
        city?: string;
        state?: string;
        countrycode?: string;
      };
    }>;
  };
  return (data.features ?? [])
    .filter((f) => !f.properties?.countrycode || f.properties.countrycode.toUpperCase() === 'VN')
    .map((f) => {
      const p = f.properties || {};
      const coords = f.geometry?.coordinates;
      if (!coords || coords.length < 2) return null;
      const streetPart = p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street;
      const parts = [p.name, streetPart !== p.name ? streetPart : '', p.district || p.county, p.city || p.state]
        .filter(Boolean);
      const label = Array.from(new Set(parts)).join(', ');
      return label ? { label, lat: coords[1], lng: coords[0] } : null;
    })
    .filter((x): x is AddressSuggestion => Boolean(x))
    .slice(0, LIMIT);
}

/**
 * Đua nhiều nguồn geocoding song song và trả về NGAY khi có kết quả khớp (không chờ nguồn bị chậm/chặn hết timeout).
 * Nếu kết quả đầu tiên chưa khớp phần tên đường chính, chờ thêm tối đa 450ms cho nguồn khác rồi trả ngay & hủy các request còn treo.
 */
function raceGeocodeProviders(
  runners: Array<(raceSignal: AbortSignal) => Promise<AddressSuggestion[]>>,
  coreToken: string,
  looksLikeCopied: boolean,
  parentSignal?: AbortSignal
): Promise<AddressSuggestion[]> {
  if (runners.length === 0) return Promise.resolve([]);
  if (parentSignal?.aborted) return Promise.reject(new DOMException('aborted', 'AbortError'));

  return new Promise<AddressSuggestion[]>((resolve, reject) => {
    const raceCtrl = new AbortController();
    let settled = false;
    let remaining = runners.length;
    let accumulated: AddressSuggestion[] = [];
    let graceTimer: ReturnType<typeof setTimeout> | null = null;

    const sortByRelevance = (items: AddressSuggestion[]) => {
      if (!looksLikeCopied || items.length <= 1 || !coreToken) return items;
      return [
        ...items.filter((item) => matchesCoreStreet(item.label, coreToken)),
        ...items.filter((item) => !matchesCoreStreet(item.label, coreToken)),
      ];
    };

    const finish = (isAbort = false) => {
      if (settled) return;
      settled = true;
      if (graceTimer) clearTimeout(graceTimer);
      parentSignal?.removeEventListener('abort', onParentAbort);
      raceCtrl.abort();
      if (isAbort) {
        reject(new DOMException('aborted', 'AbortError'));
      } else {
        resolve(sortByRelevance(accumulated));
      }
    };

    const onParentAbort = () => finish(true);
    parentSignal?.addEventListener('abort', onParentAbort, { once: true });

    for (const run of runners) {
      run(raceCtrl.signal)
        .then((items) => {
          if (settled) return;
          if (items.length > 0) {
            accumulated = mergeSuggestions(accumulated, items);
            const hasExact = !looksLikeCopied || matchesCoreStreet(items[0].label, coreToken) || items.some((i) => matchesCoreStreet(i.label, coreToken));
            if (hasExact) {
              finish(false);
              return;
            }
            if (!graceTimer && remaining > 1) {
              graceTimer = setTimeout(() => finish(false), 450);
            }
          }
        })
        .catch(() => {
          // Bỏ qua nguồn lỗi/timeout từng phần
        })
        .finally(() => {
          if (settled) return;
          remaining -= 1;
          if (remaining <= 0) finish(false);
        });
    }
  });
}

/**
 * Tìm địa chỉ / địa điểm cho Citizen SOS (trên Vercel dùng được cả tên đường lẫn tòa nhà/trường/công ty):
 * - Đua song song Mapbox / Photon / Nominatim và trả kết quả NGAY khi nguồn nhanh nhất trả về (hủy nguồn còn chậm).
 * - Tái sử dụng cache từ gợi ý tự động nếu đã có kết quả khớp để bấm Tìm phản hồi tức thì (0ms).
 * - Khi đang gõ (`allowNominatim: false`): TUYỆT ĐỐI không gọi Nominatim để tránh 429 khi nhiều máy test cùng lúc.
 */
export async function searchCitizenAddress(
  query: string,
  signal?: AbortSignal,
  options?: GeocodeSearchOptions
): Promise<AddressSuggestion[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const directCoord = parseDirectCoords(trimmed);
  if (directCoord) return [directCoord];

  const allowNominatimFallback = options?.allowNominatim ?? true;
  const { cleaned, shortened } = simplifyCopiedAddress(trimmed);
  const firstPart = cleaned.split(',')[0].trim();
  const coreToken = extractCoreStreetToken(firstPart);
  const looksLikeFullCopiedAddress = trimmed.includes(',') && coreToken.length >= 2;

  const normalizedKey = trimmed.toLowerCase();
  const cacheKey = `${normalizedKey}|${allowNominatimFallback ? 1 : 0}`;
  const cachedExact = citizenSearchCache.get(cacheKey) ?? citizenSearchCache.get(`${normalizedKey}|1`);
  if (cachedExact && Date.now() - cachedExact.ts < CITIZEN_CACHE_TTL_MS) {
    return cachedExact.items;
  }
  // Nếu gợi ý tự động (|0) vừa tìm xong và đã có kết quả khớp tên đường → dùng luôn không gọi lại mạng khi bấm Tìm.
  const cachedSuggest = citizenSearchCache.get(`${normalizedKey}|0`);
  if (
    cachedSuggest &&
    Date.now() - cachedSuggest.ts < CITIZEN_CACHE_TTL_MS &&
    cachedSuggest.items.length > 0 &&
    (!looksLikeFullCopiedAddress || cachedSuggest.items.some((m) => matchesCoreStreet(m.label, coreToken)))
  ) {
    return cachedSuggest.items;
  }

  const isMapboxDisabled =
    typeof window !== 'undefined' && sessionStorage.getItem('resq_mapbox_geocode_disabled') === 'true';
  const canUseMapbox = Boolean(MAPBOX_ACCESS_TOKEN && !MAPBOX_ACCESS_TOKEN.includes('dummy') && !isMapboxDisabled);

  const makeRunners = (q: string, includeNominatim: boolean) => {
    const runners: Array<(s: AbortSignal) => Promise<AddressSuggestion[]>> = [];
    if (canUseMapbox) {
      runners.push((s) =>
        searchMapboxPlaces(q, undefined, s).catch((err: any) => {
          if (err?.message?.includes('401') || err?.message?.includes('403')) {
            try { sessionStorage.setItem('resq_mapbox_geocode_disabled', 'true'); } catch { }
          }
          return [];
        })
      );
    }
    runners.push((s) => searchPhoton(q, s).catch(() => []));
    if (includeNominatim) {
      runners.push((s) => searchNominatim(q, s).catch(() => []));
    }
    return runners;
  };

  // Địa chỉ copy đầy đủ + bấm Tìm → đua song song cả Nominatim ngay từ lượt 1 để không phải đợi nối tiếp.
  const runNominatimUpfront = allowNominatimFallback && looksLikeFullCopiedAddress;
  let merged = await raceGeocodeProviders(
    makeRunners(cleaned, runNominatimUpfront),
    coreToken,
    looksLikeFullCopiedAddress,
    signal
  );

  const hasRelevantHit =
    merged.length > 0 && (!looksLikeFullCopiedAddress || merged.some((m) => matchesCoreStreet(m.label, coreToken)));

  if (!signal?.aborted && allowNominatimFallback && !hasRelevantHit) {
    try {
      if (merged.length === 0 && !runNominatimUpfront) {
        const nom = await searchNominatim(cleaned, signal).catch(() => []);
        merged = mergeSuggestions(merged, nom);
      } else if (shortened && shortened !== cleaned) {
        // Thử 1 lượt rút gọn (bỏ mã bưu chính / tên phường trung gian) chỉ khi lượt 1 chưa khớp tên đường.
        const retryHits = await raceGeocodeProviders(
          makeRunners(shortened, false),
          coreToken,
          looksLikeFullCopiedAddress,
          signal
        );
        if (retryHits.length > 0) {
          merged = mergeSuggestions(retryHits, merged);
        }
      }
    } catch (err) {
      // Nếu lượt 2 bị hủy do hết giờ tổng mà lượt 1 đã có kết quả thì vẫn trả kết quả lượt 1.
      if (merged.length === 0) throw err;
    }
  }

  if (merged.length > 0) {
    citizenSearchCache.set(cacheKey, { items: merged, ts: Date.now() });
  }
  return merged;
}

// Nominatim: viewbox + bounded=1 để chỉ lấy trong vùng chữ nhật bao quanh.
async function searchNominatimInArea(query: string, area: SearchArea, signal?: AbortSignal): Promise<AddressSuggestion[]> {
  const [minLng, minLat, maxLng, maxLat] = areaBbox(area);
  const url =
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}` +
    `&format=json&countrycodes=vn&accept-language=vi&limit=${LIMIT}` +
    `&viewbox=${minLng},${maxLat},${maxLng},${minLat}&bounded=1`;
  const res = await fetchWithTimeout(url, signal);
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const data = (await res.json()) as { display_name: string; lat: string; lon: string }[];
  return data.map((d) => ({ label: d.display_name, lat: Number(d.lat), lng: Number(d.lon) }));
}

function normalizeLabel(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

// Có đa giác → cùng luật với cảnh báo "ngoài khu vực" của form (`distanceOutsideAreaKm`); không có → Haversine theo vòng tròn.
function insideArea(s: AddressSuggestion, area: SearchArea): boolean {
  if (area.polygons?.length) return pointInBoundary(s.lat, s.lng, area.polygons);
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(s.lat - area.lat);
  const dLng = toRad(s.lng - area.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(area.lat)) * Math.cos(toRad(s.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) <= area.radiusKm;
}

/** Bỏ kết quả ngoài vùng và trùng tên. */
function keepInsideArea(items: AddressSuggestion[], area: SearchArea): AddressSuggestion[] {
  const seen = new Set<string>();
  return items.filter((s) => {
    const key = normalizeLabel(s.label);
    if (!s.label || seen.has(key) || !insideArea(s, area)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Tìm địa chỉ / địa điểm **chỉ trong vùng** (Operator tạo sự cố):
 * - Khi đang gõ (mặc định options?.allowNominatim = false): CHỈ DÙNG Mapbox Search Box API, KHÔNG gọi Nominatim (tuân thủ chính sách OSM).
 * - Khi bấm nút tìm (options?.allowNominatim = true): nếu Mapbox không có kết quả mới gọi Nominatim trong vùng.
 */
export async function searchAddressInArea(
  query: string,
  area: SearchArea,
  signal?: AbortSignal,
  options?: GeocodeSearchOptions
): Promise<AddressSuggestion[]> {
  const shouldFallback = options?.allowNominatim ?? options?.fallbackToNominatim ?? false;
  const isMapboxAvailable = Boolean(MAPBOX_ACCESS_TOKEN && !MAPBOX_ACCESS_TOKEN.includes('dummy'));

  if (isMapboxAvailable) {
    try {
      const places = await searchMapboxPlaces(query, area, signal);
      const filtered = keepInsideArea(places, area);
      if (filtered.length > 0 || !shouldFallback) {
        return filtered.slice(0, LIMIT + 2);
      }
    } catch (err: any) {
      if (signal?.aborted) throw err;
      if (!shouldFallback) {
        // Khi đang gõ, Mapbox lỗi thì không gọi Nominatim (tránh vi phạm chính sách OSM)
        return [];
      }
    }
  }

  // Chỉ gọi Nominatim khi người dùng chủ động bấm tìm hoặc cho phép fallback
  if (shouldFallback) {
    try {
      const osmResults = await searchNominatimInArea(query, area, signal);
      return keepInsideArea(osmResults, area).slice(0, LIMIT + 2);
    } catch (err: any) {
      if (signal?.aborted) throw err;
      throw err;
    }
  }

  return [];
}

/** Tìm thêm trong vùng trên OpenStreetMap — chỉ gọi khi Operator chủ động bấm, mỗi lần bấm một yêu cầu (§43). */
export async function searchOpenStreetMapInArea(
  query: string,
  area: SearchArea,
  signal?: AbortSignal
): Promise<AddressSuggestion[]> {
  return keepInsideArea(await searchNominatimInArea(query, area, signal), area);
}

/** Nối kết quả tìm thêm vào sau danh sách đang có, bỏ địa điểm trùng tên. */
export function mergeSuggestions(current: AddressSuggestion[], extra: AddressSuggestion[]): AddressSuggestion[] {
  const seen = new Set(current.map((s) => normalizeLabel(s.label)));
  return [...current, ...extra.filter((s) => !seen.has(normalizeLabel(s.label)))];
}
