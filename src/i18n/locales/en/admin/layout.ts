import type { Messages } from '../../types';
import type { adminLayoutVi } from '../../vi/admin/layout';

export const adminLayoutEn: Messages<typeof adminLayoutVi> = {
  systemAdmin: 'System administration',
  defaultName: 'Administrator',
  openMenu: 'Open menu',
  closeMenu: 'Close menu',
  expandSidebar: 'Expand sidebar',
  collapseSidebar: 'Collapse sidebar',
  collapse: 'Collapse',
  profile: 'Profile & Change password',
  underDevelopment: 'Under development',
  unsavedChanges: 'You have unsaved changes. Leave this page and discard them?',
  escalationAlert: {
    tier1: 'Incident overdue',
    tier2: 'Tier-2 escalation · over twice the threshold',
    elapsed: '{{elapsed}} min elapsed (threshold {{timeout}} min)',
    openAudit: 'View incident log',
    openLogs: 'Escalation log',
    dismiss: 'Dismiss alert',
  },
  groups: {
    operations: 'Operations',
    catalogs: 'Catalogs',
    users: 'Users',
    settings: 'Configuration',
    monitoring: 'Monitoring',
  },
  pageTitles: {
    serviceArea: 'Service area & citizen reports',
  },
  nav: {
    overview: 'Overview',
    stations: 'Rescue stations',
    vehicles: 'Fleet',
    equipment: 'Equipment',
    unitTypes: 'Vehicle types',
    incidentTypes: 'Incident types',
    accounts: 'Internal accounts',
    citizens: 'Citizen accounts',
    blockedNumbers: 'Blocked numbers',
    escalation: 'Dispatch & escalation',
    serviceArea: 'Area & reports',
    reports: 'Incident reports',
    completionReports: 'Completion reports',
    auditTrail: 'Audit Trail',
  },
};
