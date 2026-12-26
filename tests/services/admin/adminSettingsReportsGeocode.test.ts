import { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { apiClient } from '@/services/apiClient';
import { apiOk } from '../../setup/fixtures';
import {
  SERVICE_AREA_RADIUS_KM,
  adminSettingsService,
  validateDispatchSettings,
  validateEscalationSettings,
  validateServiceArea,
  type DispatchSettings,
  type EscalationSettings,
  type ServiceAreaSettings,
} from '@/services/admin/adminSettingsService';
import { reportAdminService } from '@/services/admin/reportAdminService';
import {
  resetCitizenSearchCache,
  searchAddress,
  searchAddressInArea,
  searchCitizenAddress,
  searchOpenStreetMapInArea,
  searchPlaces,
} from '@/services/admin/geocodeService';

vi.mock('@/services/apiClient', async (importOriginal) => (await import('../../setup/mockApiClient')).mockApiClientModule(importOriginal));

const api = apiClient as unknown as { get: Mock; put: Mock };

beforeEach(() => {
  api.get.mockReset();
  api.put.mockReset();
});

describe('validateDispatchSettings', () => {
  const ok: DispatchSettings = {
    weights: { distance: 0.5, stationLoad: 0.3, activeMissions: 0.2 },
    radiusStepsKm: [3, 5, 10],
    recoveryMinutes: 15,
    autoExpireHours: 24,
    autoDispatchEnabled: false,
    autoDispatchMinConfidence: 0.9,
    autoDispatchMode: 'Ensemble',
    autoDispatchDuplicateRadiusMeters: 500,
    autoDispatchDuplicateWindowMinutes: 30,
  };

  it('hợp lệ → không lỗi', () => {
    expect(validateDispatchSettings(ok, 30)).toEqual({});
  });

  it('trọng số', () => {
    expect(validateDispatchSettings({ ...ok, weights: { distance: 0, stationLoad: 0.5, activeMissions: 0.5 } }, 30).weights).toBe(
      'Mỗi trọng số phải lớn hơn 0.',
    );
    expect(validateDispatchSettings({ ...ok, weights: { distance: 0.5, stationLoad: 0.5, activeMissions: 0.5 } }, 30).weights).toBe(
      'Tổng ba trọng số phải bằng 1.',
    );
    // sai số dấu phẩy động nằm trong ngưỡng cho phép
    expect(validateDispatchSettings({ ...ok, weights: { distance: 0.1, stationLoad: 0.2, activeMissions: 0.7000001 } }, 30)).toEqual({});
  });

  it('các nấc bán kính', () => {
    expect(validateDispatchSettings({ ...ok, radiusStepsKm: [] }, 30).radiusStepsKm).toBe('Cần ít nhất 1 nấc bán kính.');
    expect(validateDispatchSettings({ ...ok, radiusStepsKm: [3, -1] }, 30).radiusStepsKm).toBe('Mỗi nấc bán kính phải lớn hơn 0.');
    expect(validateDispatchSettings({ ...ok, radiusStepsKm: [5, 5] }, 30).radiusStepsKm).toBe('Các nấc bán kính phải tăng dần.');
    expect(validateDispatchSettings({ ...ok, radiusStepsKm: [5, 40] }, 30).radiusStepsKm).toContain('(30 km)');
  });

  it('thời gian hồi sức', () => {
    expect(validateDispatchSettings({ ...ok, recoveryMinutes: 0 }, 30).recoveryMinutes).toBe('Phải lớn hơn 0.');
    expect(validateDispatchSettings({ ...ok, recoveryMinutes: Number.NaN }, 30).recoveryMinutes).toBe('Phải lớn hơn 0.');
  });
});

describe('validateEscalationSettings', () => {
  const ok: EscalationSettings = {
    dayThresholdMinutes: 5,
    nightThresholdMinutes: 2.5,
    nightStart: '22:00',
    nightEnd: '06:00',
    radiusMultiplier: 2,
    maxRadiusKm: 30,
    fieldRequestThresholdMinutes: 5,
    acceptTimeoutMinutes: 3,
  };

  it('hợp lệ', () => {
    expect(validateEscalationSettings(ok, [3, 5, 10])).toEqual({});
    expect(validateEscalationSettings(ok, [])).toEqual({});
  });

  it('ngưỡng phải dương và theo bước 0.5', () => {
    const e = validateEscalationSettings({ ...ok, dayThresholdMinutes: 0, nightThresholdMinutes: 2.3 }, []);
    expect(e.dayThresholdMinutes).toBe('Phải lớn hơn 0.');
    expect(e.nightThresholdMinutes).toBe('Chỉ nhận bước 0.5 phút (VD 2, 2.5, 3).');
  });

  it('giờ ca đêm', () => {
    expect(validateEscalationSettings({ ...ok, nightStart: '24:00' }, []).nightStart).toBe('Giờ không hợp lệ.');
    expect(validateEscalationSettings({ ...ok, nightEnd: '6:00' }, []).nightEnd).toBe('Giờ không hợp lệ.');
    expect(validateEscalationSettings({ ...ok, nightEnd: '22:00' }, []).nightEnd).toBe('Giờ kết thúc phải khác giờ bắt đầu.');
  });

  it('hệ số và bán kính tối đa', () => {
    expect(validateEscalationSettings({ ...ok, radiusMultiplier: -1 }, []).radiusMultiplier).toBe('Phải lớn hơn 0.');
    expect(validateEscalationSettings({ ...ok, maxRadiusKm: 0 }, []).maxRadiusKm).toBe('Phải lớn hơn 0.');
    expect(validateEscalationSettings({ ...ok, maxRadiusKm: 8 }, [3, 10, 5]).maxRadiusKm).toContain('(10 km)');
  });
});

describe('validateServiceArea', () => {
  const ok: ServiceAreaSettings = { enabled: true, rejectOutside: false, name: 'SHTP', centerLat: 10.8, centerLng: 106.8, radiusKm: 5 };

  it('hợp lệ', () => {
    expect(validateServiceArea(ok)).toEqual({});
  });

  it('tên, tâm và bán kính', () => {
    expect(validateServiceArea({ ...ok, name: '  ' }).name).toBe('Vui lòng nhập tên khu vực.');
    expect(validateServiceArea({ ...ok, centerLat: 0, centerLng: 0 }).centerLat).toBe('Vui lòng chọn tâm khu vực trên bản đồ.');
    expect(validateServiceArea({ ...ok, enabled: false, centerLat: 0, centerLng: 0 }).centerLat).toBeUndefined();
    expect(validateServiceArea({ ...ok, radiusKm: SERVICE_AREA_RADIUS_KM.max + 1 }).radiusKm).toBe('Bán kính phải từ 1 đến 100 km.');
    expect(validateServiceArea({ ...ok, radiusKm: 0.5 }).radiusKm).toBeDefined();
    expect(validateServiceArea({ ...ok, radiusKm: Number.NaN }).radiusKm).toBeDefined();
  });
});

describe('adminSettingsService', () => {
  it.each([
    ['getDispatchSettings', '/settings/dispatch'],
    ['getEscalationSettings', '/settings/escalation'],
    ['getServiceArea', '/settings/service-area'],
    ['getDefaults', '/settings/defaults'],
  ] as const)('%s → GET %s', async (method, url) => {
    api.get.mockResolvedValue(apiOk({ values: 1 }));
    await expect(adminSettingsService[method]()).resolves.toEqual({ values: 1 });
    expect(api.get).toHaveBeenCalledWith(url);
  });

  it.each([
    ['updateDispatchSettings', '/settings/dispatch'],
    ['updateEscalationSettings', '/settings/escalation'],
    ['updateServiceArea', '/settings/service-area'],
  ] as const)('%s → PUT %s', async (method, url) => {
    api.put.mockResolvedValue(apiOk({ values: 2 }));
    const body = { a: 1 } as never;
    await adminSettingsService[method](body);
    expect(api.put).toHaveBeenCalledWith(url, body);
  });
});

describe('reportAdminService', () => {
  it('listIncidents gửi bộ lọc, bỏ status All', async () => {
    api.get.mockResolvedValue(apiOk({ items: [] }));
    await reportAdminService.listIncidents({ status: 'All', search: '  cháy ', stationId: '', severity: 'Level2' });
    expect(api.get).toHaveBeenCalledWith('/reports/incidents', {
      params: { from: undefined, to: undefined, stationId: undefined, status: undefined, severity: 'Level2', search: 'cháy', pageIndex: 1, pageSize: 20 },
    });
  });

  it('getSummary với khoảng ngày', async () => {
    api.get.mockResolvedValue(apiOk({ total: 3 }));
    await reportAdminService.getSummary({ fromDate: '2026-01-01', toDate: '2026-01-31', status: 'Completed' });
    const params = api.get.mock.calls[0][1].params;
    expect(params.status).toBe('Completed');
    expect(params.from).toBe(new Date('2026-01-01T00:00:00').toISOString());
  });

  it('khoảng ngày ngược → lỗi', async () => {
    await expect(reportAdminService.getSummary({ fromDate: '2026-02-01', toDate: '2026-01-01' })).rejects.toThrow(
      'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.',
    );
  });

  describe('exportIncidents', () => {
    let click: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { });
    });

    it('lấy tên file từ Content-Disposition (UTF-8)', async () => {
      api.get.mockResolvedValue({
        data: new Blob(['a']),
        headers: { 'content-disposition': `attachment; filename*=UTF-8''b%C3%A1o-c%C3%A1o.pdf` },
      });
      await expect(reportAdminService.exportIncidents({}, 'Pdf')).resolves.toBe('báo-cáo.pdf');
      expect(api.get.mock.calls[0][1]).toMatchObject({ responseType: 'blob', params: { format: 'Pdf' } });
      expect(click).toHaveBeenCalled();
    });

    it('không có header → tên mặc định theo định dạng', async () => {
      api.get.mockResolvedValue({ data: new Blob(['a']), headers: {} });
      await expect(reportAdminService.exportIncidents({}, 'Csv')).resolves.toBe('bao-cao-su-co.csv');
      await expect(reportAdminService.exportIncidents({}, 'Pdf')).resolves.toBe('bao-cao-su-co.pdf');
    });

    const blobError = (body: string) =>
      new AxiosError('Bad', '400', undefined, undefined, {
        data: new Blob([body]),
        status: 400,
        statusText: 'Bad',
        headers: {},
        config: { headers: new AxiosHeaders() },
      });

    it('lỗi dạng Blob JSON → ném message của backend', async () => {
      api.get.mockRejectedValue(blobError('{"message":"Quá 5000 dòng"}'));
      await expect(reportAdminService.exportIncidents({}, 'Csv')).rejects.toThrow('Quá 5000 dòng');
    });

    it('lỗi Blob không phải JSON → ném lỗi gốc', async () => {
      const err = blobError('<html>');
      api.get.mockRejectedValue(err);
      await expect(reportAdminService.exportIncidents({}, 'Csv')).rejects.toBe(err);
    });
  });
});

describe('geocodeService', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    resetCitizenSearchCache();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const json = (body: unknown, ok = true, status = 200) => Promise.resolve({ ok, status, json: () => Promise.resolve(body) });

  it('searchAddress dùng Mapbox khi có kết quả', async () => {
    fetchMock.mockReturnValueOnce(json({ features: [{ place_name: 'Đường D1', center: [106.8, 10.84] }] }));
    const res = await searchAddress('D1', new AbortController().signal);
    expect(res).toEqual([{ label: 'Đường D1', lng: 106.8, lat: 10.84 }]);
    expect(fetchMock.mock.calls[0][0]).toContain('api.mapbox.com/geocoding');
    expect(fetchMock.mock.calls[0][0]).toContain('access_token=test-mapbox-token');
  });

  it('searchAddress khi đang gõ (mặc định) KHÔNG gọi Nominatim khi Mapbox rỗng / lỗi (tuân thủ OSM)', async () => {
    fetchMock.mockReturnValueOnce(json({ features: [] }));
    const res = await searchAddress('x', new AbortController().signal);
    expect(res).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).not.toContain('nominatim.openstreetmap.org');

    fetchMock.mockReturnValueOnce(json({}, false, 500));
    const resErr = await searchAddress('x', new AbortController().signal);
    expect(resErr).toEqual([]);
    expect(fetchMock.mock.calls[1][0]).not.toContain('nominatim.openstreetmap.org');
  });

  it('searchAddress khi người dân bấm nút tìm (allowNominatim = true) mới fallback sang Nominatim', async () => {
    fetchMock
      .mockReturnValueOnce(json({ features: [] }))
      .mockReturnValueOnce(json([{ display_name: 'OSM', lat: '10.1', lon: '106.2' }]));
    expect(await searchAddress('x', new AbortController().signal, { allowNominatim: true })).toEqual([
      { label: 'OSM', lat: 10.1, lng: 106.2 },
    ]);
    expect(fetchMock.mock.calls[1][0]).toContain('nominatim.openstreetmap.org');
  });

  it('searchAddress huỷ → ném lỗi, không fallback', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    fetchMock.mockRejectedValueOnce(new DOMException('aborted', 'AbortError'));
    await expect(searchAddress('x', ctrl.signal)).rejects.toThrow('aborted');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('searchAddress Nominatim lỗi khi bấm tìm → ném lỗi', async () => {
    fetchMock.mockReturnValueOnce(json({ features: [] })).mockReturnValueOnce(json([], false, 503));
    await expect(searchAddress('x', new AbortController().signal, { allowNominatim: true })).rejects.toThrow('Nominatim 503');
  });

  // Form trạm Admin: gợi ý khi gõ = Mapbox Search Box toàn quốc (có địa điểm), không gọi OpenStreetMap (§43).
  describe('searchPlaces', () => {
    const features = [
      { geometry: { coordinates: [106.8098, 10.8411] }, properties: { feature_type: 'poi', name: 'Đại học HUTECH', full_address: 'Khu Công nghệ cao TP.HCM' } },
      // Đường / hẻm: tên chỉ có ở `name`, `place_formatted` là phường / quận → phải ghép để không mất tên đường.
      { geometry: { coordinates: [106.7936, 10.8519] }, properties: { feature_type: 'street', name: 'Hẻm 192 Đường Man Thiện', place_formatted: 'Tăng Nhơn Phú A, 71200' } },
      { geometry: { coordinates: [106.79, 10.85] }, properties: { feature_type: 'address', name: '75 Man Thiện', full_address: '75 Man Thiện, Tăng Nhơn Phú A' } },
      { geometry: { coordinates: [106.78, 10.84] }, properties: { feature_type: 'locality', name: 'Tăng Nhơn Phú A', place_formatted: 'Tăng Nhơn Phú A' } },
    ];

    it('gọi Search Box toàn quốc (không bbox), ưu tiên gần KCNC; nhãn giữ tên đường / tên địa điểm', async () => {
      fetchMock.mockReturnValueOnce(json({ features }));
      const res = await searchPlaces('man thiện', new AbortController().signal);
      expect(res).toEqual([
        { label: 'Đại học HUTECH, Khu Công nghệ cao TP.HCM', lng: 106.8098, lat: 10.8411 },
        { label: 'Hẻm 192 Đường Man Thiện, Tăng Nhơn Phú A, 71200', lng: 106.7936, lat: 10.8519 },
        { label: '75 Man Thiện, Tăng Nhơn Phú A', lng: 106.79, lat: 10.85 },
        { label: 'Tăng Nhơn Phú A', lng: 106.78, lat: 10.84 },
      ]);
      const url = String(fetchMock.mock.calls[0][0]);
      expect(url).toContain('api.mapbox.com/search/searchbox/v1/forward');
      expect(url).toContain('country=vn');
      expect(url).toContain('proximity=');
      expect(url).not.toContain('bbox=');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('Mapbox lỗi → ném lỗi (ô hiện "không tra cứu được"), không gọi Nominatim', async () => {
      fetchMock.mockReturnValueOnce(json({}, false, 500));
      await expect(searchPlaces('x', new AbortController().signal)).rejects.toThrow('Mapbox Search Box 500');
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('nominatim'))).toBe(false);
    });

    it('Mapbox bị tắt trong phiên (401/403 trước đó) → ném lỗi, không gọi mạng', async () => {
      sessionStorage.setItem('resq_mapbox_geocode_disabled', 'true');
      try {
        await expect(searchPlaces('x', new AbortController().signal)).rejects.toThrow('Mapbox search unavailable');
        expect(fetchMock).not.toHaveBeenCalled();
      } finally {
        sessionStorage.removeItem('resq_mapbox_geocode_disabled');
      }
    });
  });

  it('searchCitizenAddress: kết quả đường từ Search Box giữ tên đường', async () => {
    fetchMock.mockImplementation((url: string) =>
      url.includes('searchbox')
        ? json({ features: [{ geometry: { coordinates: [106.7936, 10.8519] }, properties: { feature_type: 'street', name: 'Hẻm 192 Đường Man Thiện', place_formatted: 'Tăng Nhơn Phú A' } }] })
        : json({ features: [] }),
    );
    const res = await searchCitizenAddress('Hẻm 192 Đường Man Thiện', new AbortController().signal, { allowNominatim: false });
    expect(res.map((r) => r.label)).toContain('Hẻm 192 Đường Man Thiện, Tăng Nhơn Phú A');
  });

  it('searchCitizenAddress: dán địa chỉ đầy đủ khi đang gõ (allowNominatim=false) KHÔNG gọi Nominatim; bấm Tìm tự rút gọn mã bưu chính & giải mã tọa độ trực tiếp', async () => {
    // 1. Tọa độ dán trực tiếp → trả ngay không gọi mạng
    const coordRes = await searchCitizenAddress('10.8441, 106.8089', new AbortController().signal, { allowNominatim: false });
    expect(coordRes).toEqual([{ label: '10.84410, 106.80890', lat: 10.8441, lng: 106.8089 }]);
    expect(fetchMock).not.toHaveBeenCalled();

    // 2. Dán địa chỉ copy nhiều dấu phẩy khi đang gõ → tuyệt đối không gọi Nominatim
    fetchMock.mockImplementation(() => json({ features: [] }));
    await searchCitizenAddress('Đường N3, Long Thạnh Mỹ, 71200, Tăng Nhơn Phú, TP.HCM, Việt Nam', new AbortController().signal, { allowNominatim: false });
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('nominatim'))).toBe(false);
    // Chuỗi gửi sang Photon đã bỏ mã bưu chính 71200
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('71200');

    // 3. Bấm Tìm (allowNominatim=true) → chạy song song kể cả khi 1 nguồn lỗi, và tự rút gọn tầng giữa nếu cần
    fetchMock.mockReset();
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('photon') && decodeURIComponent(url).includes('Đường N3, Long Thạnh Mỹ, Thành phố Hồ Chí Minh')) {
        return json({
          features: [
            {
              geometry: { coordinates: [106.8089, 10.8441] },
              properties: { countrycode: 'VN', name: 'Đường N3', district: 'Long Thạnh Mỹ', city: 'TP.HCM' },
            },
          ],
        });
      }
      if (url.includes('nominatim')) return Promise.reject(new Error('timeout'));
      return json({ features: [] });
    });
    const hits = await searchCitizenAddress(
      'Đường N3, Long Thạnh Mỹ, 71200, Tăng Nhơn Phú, Thành phố Hồ Chí Minh, Việt Nam',
      new AbortController().signal,
      { allowNominatim: true },
    );
    expect(hits[0]).toMatchObject({ lat: 10.8441, lng: 106.8089 });
  });

  it('searchCitizenAddress: trả về NGAY khi Mapbox xong dù Photon/Nominatim treo, và tái sử dụng cache gợi ý khi bấm Tìm', async () => {
    let abortedSlowCount = 0;
    fetchMock.mockImplementation((url: string, init?: { signal?: AbortSignal }) => {
      if (url.includes('searchbox')) {
        return json({
          features: [
            {
              geometry: { coordinates: [106.795, 10.848] },
              properties: { feature_type: 'address', name: '123 Lê Văn Việt', full_address: '123 Lê Văn Việt, Hiệp Phú, Thủ Đức' },
            },
          ],
        });
      }
      // Giả lập Photon & Nominatim treo vô hạn cho tới khi bị hủy bởi race
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          abortedSlowCount += 1;
          reject(new DOMException('aborted', 'AbortError'));
        });
      });
    });

    const query = 'Số 123 Đường Lê Văn Việt, Phường Hiệp Phú, TP. Thủ Đức, TP.HCM';
    const t0 = Date.now();
    const res = await searchCitizenAddress(query, new AbortController().signal, { allowNominatim: true });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(res[0]).toMatchObject({ lat: 10.848, lng: 106.795 });
    expect(abortedSlowCount).toBe(2);

    // Lần 2 (dùng lại cache từ gợi ý |0 khi bấm Tìm |1) → 0 network call
    resetCitizenSearchCache();
    fetchMock.mockClear();
    const suggestHits = await searchCitizenAddress('Đường D2, Tăng Nhơn Phú A, Thủ Đức', new AbortController().signal, {
      allowNominatim: false,
    });
    expect(suggestHits.length).toBeGreaterThan(0);
    const callsAfterSuggest = fetchMock.mock.calls.length;
    // Bấm Tìm cùng chuỗi có khớp tên đường (Mapbox trả "123 Lê Văn Việt" chưa khớp "D2" → thử chuỗi khớp)
    resetCitizenSearchCache();
    fetchMock.mockClear();
    await searchCitizenAddress('123 Lê Văn Việt, Hiệp Phú, Thủ Đức', new AbortController().signal, { allowNominatim: false });
    const callsBeforeSubmit = fetchMock.mock.calls.length;
    const submitHits = await searchCitizenAddress('123 Lê Văn Việt, Hiệp Phú, Thủ Đức', new AbortController().signal, {
      allowNominatim: true,
    });
    expect(submitHits[0]).toMatchObject({ lat: 10.848, lng: 106.795 });
    expect(fetchMock.mock.calls.length).toBe(callsBeforeSubmit);
    expect(callsAfterSuggest).toBeGreaterThan(0);
  });

  describe('searchAddressInArea', () => {
    const area = { lat: 10.84, lng: 106.8, radiusKm: 3 };

    it('khi đang gõ chỉ dùng Mapbox Search Box, không gọi Nominatim (tuân thủ OSM)', async () => {
      fetchMock.mockImplementation((url: string) =>
        json({
          features: [
            { geometry: { coordinates: [106.801, 10.841] }, properties: { feature_type: 'poi', name: 'ĐH FPT', full_address: 'Lô E2a' } },
            { geometry: { coordinates: [106.802, 10.842] }, properties: { feature_type: 'street', place_formatted: 'Đường D1, Thủ Đức' } },
            { geometry: { coordinates: [107.5, 11.5] }, properties: { name: 'Xa quá' } },
          ],
        }),
      );
      const res = await searchAddressInArea('x', area, new AbortController().signal);
      expect(res.map((r) => r.label)).toEqual(['ĐH FPT, Lô E2a', 'Đường D1, Thủ Đức']);
      // Tuyệt đối không gọi Nominatim khi đang gõ
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('nominatim'))).toBe(false);
    });

    it('khi bấm tìm (allowNominatim = true) mới fallback sang Nominatim nếu Mapbox lỗi', async () => {
      fetchMock.mockImplementation((url: string) =>
        url.includes('searchbox') ? Promise.reject(new Error('down')) : json([{ display_name: 'A', lat: '10.84', lon: '106.8' }]),
      );
      expect((await searchAddressInArea('x', area, new AbortController().signal, { allowNominatim: true })).map((r) => r.label)).toEqual(['A']);
    });

    it('Mapbox lỗi khi đang gõ → trả về mảng rỗng, không gọi Nominatim', async () => {
      fetchMock.mockImplementation(() => json({}, false, 500));
      const res = await searchAddressInArea('x', area, new AbortController().signal);
      expect(res).toEqual([]);
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('nominatim'))).toBe(false);
    });

    // TC_OPC_004: Admin đã vẽ đa giác → lọc theo đa giác, không theo bán kính cũ (10 km rộng hơn ranh giới nhiều).
    it('vùng có đa giác → bỏ gợi ý trong bán kính nhưng ngoài đa giác; khung tìm theo đa giác', async () => {
      const polygonArea = {
        lat: 10.84,
        lng: 106.8,
        radiusKm: 10,
        polygons: [[[[106.78, 10.82], [106.82, 10.82], [106.82, 10.86], [106.78, 10.86], [106.78, 10.82]]]] as [number, number][][][],
      };
      fetchMock.mockImplementation((url: string) =>
        url.includes('searchbox')
          ? json({
              features: [
                { geometry: { coordinates: [106.801, 10.841] }, properties: { feature_type: 'poi', name: 'ĐH FPT', full_address: 'Lô E2a' } },
                // Bình Quới: ~8 km từ tâm (trong vòng 10 km) nhưng ngoài đa giác
                { geometry: { coordinates: [106.73, 10.83] }, properties: { feature_type: 'poi', name: 'Bình Quới', full_address: 'Bình Thạnh' } },
              ],
            })
          : json([
              { display_name: 'Trong KCNC', lat: '10.85', lon: '106.81' },
              { display_name: '630 Điện Biên Phủ', lat: '10.80', lon: '106.72' },
            ]),
      );

      const res = await searchAddressInArea('x', polygonArea, new AbortController().signal);
      expect(res.map((r) => r.label)).toEqual(['ĐH FPT, Lô E2a']);
      expect(String(fetchMock.mock.calls[0][0])).toContain('&bbox=106.78,10.82,106.82,10.86&');

      const osm = await searchOpenStreetMapInArea('x', polygonArea, new AbortController().signal);
      expect(osm.map((r) => r.label)).toEqual(['Trong KCNC']);
      expect(String(fetchMock.mock.calls[1][0])).toContain('&viewbox=106.78,10.86,106.82,10.82&bounded=1');
    });
  });
});
