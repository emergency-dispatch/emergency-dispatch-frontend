import { vi } from 'vitest';
import type { useDispatchStore } from '@/context/DispatchContext';
import { DEFAULT_ESCALATION_SETTINGS } from '@/services/liveMapService';
import { unitTypeLabel as catalogUnitTypeLabel } from '@/components/admin/fleetMeta';
import { dispatchVehicleLimit } from '@/data/dispatchConfig';
import i18n from '@/i18n';

export type DispatchStore = ReturnType<typeof useDispatchStore>;

/**
 * Store Command Center giả cho test component Operator:
 * `vi.mock('<...>/context/DispatchContext', () => ({ useDispatchStore: () => mockStore.current }))`
 * rồi gán `mockStore.current = makeDispatchStore({...})` trong từng test.
 * Các hàm tra nhãn / giới hạn dùng đúng logic của store thật khi danh mục chưa tải (null).
 */
export function makeDispatchStore(overrides: Partial<DispatchStore> = {}): DispatchStore {
  const ok = () => Promise.resolve({ ok: true as const });
  return {
    currentOperatorId: 'op1',
    vehicles: [],
    stations: [],
    trafficJams: [],
    resolveTrafficJam: vi.fn(ok),
    assignTrafficJam: vi.fn(ok),
    unassignTrafficJam: vi.fn(ok),
    trafficAssignableUnits: [],
    fieldRequests: [],
    acknowledgeFieldRequest: vi.fn(ok),
    fulfillFieldRequest: vi.fn(ok),
    declineFieldRequest: vi.fn(ok),
    assignForFieldRequest: vi.fn(ok),
    setVehicleStatus: vi.fn(ok),
    saveVehicle: vi.fn(ok),
    escalationSettings: DEFAULT_ESCALATION_SETTINGS,
    autoDispatchSettings: null,
    incidents: [],
    highlightIncidentIds: new Set(),
    incidentsLoading: false,
    incidentsError: null,
    escalatedIncidentIds: new Set(),
    incidentDrawerOpen: false,
    incidentDrawerSide: 'right',
    setIncidentDrawerOpen: vi.fn(),
    approveIncident: vi.fn(ok),
    reviewTrafficJam: vi.fn(ok),
    createTrafficHotspotForIncident: vi.fn(ok),
    rejectIncident: vi.fn(ok),
    transferIncident: vi.fn(ok),
    unlinkLinkedReport: vi.fn(ok),
    changeIncidentSeverity: vi.fn(ok),
    lockIncident: vi.fn(ok),
    releaseIncident: vi.fn(),
    createOperatorIncident: vi.fn(() => Promise.resolve({ ok: true, incidentId: 'new', dispatchSucceeded: null })),
    operatorNotesOf: vi.fn(() => null),
    incidentGoneReason: vi.fn(() => null),
    revealReporterPhone: vi.fn(() => Promise.resolve('0981234567')),
    assignTeams: vi.fn(ok),
    cancelAssignment: vi.fn(ok),
    dismissResponseNotice: vi.fn(),
    incomingIncidents: [],
    unseenCompletionIds: [],
    markCompletionSeen: vi.fn(),
    dismissIncomingIncident: vi.fn(),
    incomingTransferNotes: new Map(),
    escalationTiers: new Map(),
    serviceArea: null,
    incidentTypes: null,
    rescueUnitTypes: null,
    unitTypeLabel: (code: string) => catalogUnitTypeLabel(code, null),
    incidentTypesOf: () => [],
    incidentKindLabel: (incident) => i18n.t(`enums.category.${incident.category}`),
    vehicleLimitFor: (incident) => dispatchVehicleLimit(incident, null),
    operatorAlerts: [],
    dismissOperatorAlert: vi.fn(),
    newLinkedReportIds: new Set(),
    markLinkedReportsSeen: vi.fn(),
    supplementVersions: new Map(),
    stationNotAssigned: null,
    queueHiddenCount: 0,
    assignmentsByIncident: new Map(),
    ...overrides,
  } as DispatchStore;
}

export const mockStore: { current: DispatchStore } = { current: makeDispatchStore() };
