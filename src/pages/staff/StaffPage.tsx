import React, { useState } from 'react';
import { StaffNavbar } from '../../components/staff/StaffNavbar';
import { StaffSidebar, type StaffNavTab } from '../../components/staff/StaffSidebar';
import { StaffMissionAlertModal } from '../../components/staff/StaffMissionAlertModal';
import { StaffClosureReportModal } from '../../components/staff/StaffClosureReportModal';
import { StaffMissionHistoryModal } from '../../components/staff/StaffMissionHistoryModal';
import { StaffReportTrafficModal } from '../../components/staff/StaffReportTrafficModal';
import { StaffReportIncidentModal } from '../../components/staff/StaffReportIncidentModal';
import { StaffToastContainer } from '../../components/staff/StaffToast';
import { StaffScheduleView } from '../../components/staff/schedule/StaffScheduleView';
import { StaffReportsView } from '../../components/staff/reports/StaffReportsView';
import { StaffEquipmentView } from '../../components/staff/equipment/StaffEquipmentView';
import { StaffProfileView } from '../../components/staff/profile/StaffProfileView';
import { StaffTeamView } from '../../components/staff/team/StaffTeamView';
import { StaffMissionTab } from './components/StaffMissionTab';
import { useStaffProfile } from './hooks/useStaffProfile';
import { useStaffMission } from './hooks/useStaffMission';
import {
  isGuid,
  getSavedClosureReports,
  saveClosureReportLocally,
} from './utils/staffMissionUtils';

// Re-export utilities for backward compatibility
export { isGuid, getSavedClosureReports, saveClosureReportLocally };

export const StaffPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<StaffNavTab>('mission');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);

  const { profile, handleProfileUpdated } = useStaffProfile();

  const {
    activeMission,
    coordinatingAssignments,
    fetchIncidentAssignments,
    setActiveMission,
    isViewingStandby,
    setIsViewingStandby,
    missionHistory,
    setMissionHistory,
    loadingAssignments,
    fetchError,
    toasts,
    dismissToast,
    isAlertOpen,
    isReportModalOpen,
    setIsReportModalOpen,
    isSubmittingReport,
    isHistoryOpen,
    setIsHistoryOpen,
    pendingMission,
    fieldRequests,
    loadingFieldRequests,
    handleCreateFieldRequest,
    handleCancelFieldRequest,
    supplements,
    handlePhoneRevealed,
    activeTrafficTask,
    isReportTrafficModalOpen,
    setIsReportTrafficModalOpen,
    isReportIncidentModalOpen,
    setIsReportIncidentModalOpen,
    handleResolveTrafficTask,
    handleReportTrafficHotspot,
    handleCreateFieldIncident,
    serviceArea,
    fetchMyAssignments,
    handleStatusChange,
    handleNextStep,
    handlePrevStep,
    handleSelectStep,
    handleSubmitReport,
    handleAcceptMission,
    handleDeclineMission,
  } = useStaffMission({
    vehiclePlate: profile.vehiclePlate,
    vehicleId: profile.vehicleId,
    teamPlates: profile.teamPlates,
    onNavigateTab: setActiveTab,
  });

  const hasActiveMission = Boolean(activeMission && activeMission.status !== 'completed');

  return (
    <div className="flex h-screen w-screen bg-slate-50 text-slate-900 overflow-hidden font-sans select-none">
      {/* 1. Left Feature Sidebar Component (Desktop + Mobile Drawer) */}
      <StaffSidebar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setMobileDrawerOpen(false);
        }}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        hasActiveMission={hasActiveMission}
        profile={profile}
        mobileOpen={mobileDrawerOpen}
        onCloseMobile={() => setMobileDrawerOpen(false)}
      />

      {/* 2. Main Content View Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Operational Bar */}
        <StaffNavbar
          profile={profile}
          hasActiveMission={hasActiveMission}
          onOpenHistory={() => setIsHistoryOpen(true)}
          onToggleMobileMenu={() => setMobileDrawerOpen((v) => !v)}
        />

        {/* Content Body based on selected Tab */}
        <main className="flex-1 overflow-y-auto relative bg-slate-50">
          {/* TAB 1: Live Mission HUD & Tactical Navigation OR Standby Readiness */}
          {activeTab === 'mission' && (
            <StaffMissionTab
              activeMission={activeMission}
              coordinatingAssignments={coordinatingAssignments}
              isViewingStandby={isViewingStandby}
              setIsViewingStandby={setIsViewingStandby}
              loadingAssignments={loadingAssignments}
              fetchError={fetchError}
              fieldRequests={fieldRequests}
              loadingFieldRequests={loadingFieldRequests}
              supplements={supplements}
              onPhoneRevealed={handlePhoneRevealed}
              activeTrafficTask={activeTrafficTask}
              onResolveTrafficTask={handleResolveTrafficTask}
              onOpenReportIncidentModal={() => setIsReportIncidentModalOpen(true)}
              onOpenReportTrafficModal={() => setIsReportTrafficModalOpen(true)}
              onCreateFieldRequest={handleCreateFieldRequest}
              onCancelFieldRequest={handleCancelFieldRequest}
              serviceArea={serviceArea}
              profile={profile}
              completedMissions={missionHistory}
              onRefresh={() => {
                fetchMyAssignments(false);
                if (activeMission?.incidentId) {
                  fetchIncidentAssignments(activeMission.incidentId);
                }
              }}
              onStatusChange={handleStatusChange}
              onOpenReportModal={() => setIsReportModalOpen(true)}
              onNextStep={handleNextStep}
              onPrevStep={handlePrevStep}
              onSelectStep={handleSelectStep}
              onSelectStandbyMission={(m) => {
                setActiveMission(m);
                setIsViewingStandby(false);
              }}
              onOpenHistory={() => setIsHistoryOpen(true)}
            />
          )}

          {/* TAB 2: Xem Tổ Làm Việc & Đội Ngũ Trạm */}
          {activeTab === 'team' && <StaffTeamView />}

          {/* TAB 3: Work Schedule & Shift Management */}
          {activeTab === 'schedule' && <StaffScheduleView />}

          {/* TAB 4: Digital Closure Reports Archive */}
          {activeTab === 'reports' && (
            <StaffReportsView
              completedMissions={missionHistory}
              onUpdateMission={(updated) => {
                setMissionHistory((prev) =>
                  prev.map((m) => (m.id === updated.id ? updated : m))
                );
              }}
              onOpenNewReport={() => {
                if (activeMission) setIsReportModalOpen(true);
              }}
            />
          )}

          {/* TAB 5: Vehicle & Equipment Checklist */}
          {activeTab === 'equipment' && <StaffEquipmentView profile={profile} />}

          {/* TAB 6: Staff Profile & Certifications */}
          {activeTab === 'profile' && (
            <StaffProfileView profile={profile} onProfileUpdated={handleProfileUpdated} />
          )}
        </main>
      </div>

      {/* Emergency Siren Mission Alert Modal */}
      {pendingMission && (
        <StaffMissionAlertModal
          mission={pendingMission}
          isOpen={isAlertOpen}
          onAccept={handleAcceptMission}
          onDecline={handleDeclineMission}
        />
      )}

      {/* Digital Closure Report Modal */}
      {activeMission && (
        <StaffClosureReportModal
          mission={activeMission}
          isOpen={isReportModalOpen}
          onClose={() => setIsReportModalOpen(false)}
          onSubmitReport={handleSubmitReport}
          isSubmitting={isSubmittingReport}
        />
      )}

      {/* Mission History Modal */}
      <StaffMissionHistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        missions={missionHistory}
        onSelectMission={(m) => {
          setActiveMission(m);
          setActiveTab('mission');
        }}
      />

      {/* Staff Report Incident & Traffic Modal (§64: POST /api/dispatch/field-report & POST /api/traffic/report) */}
      <StaffReportIncidentModal
        visible={isReportIncidentModalOpen || isReportTrafficModalOpen}
        onClose={() => {
          setIsReportIncidentModalOpen(false);
          setIsReportTrafficModalOpen(false);
        }}
        onSubmitFieldIncident={handleCreateFieldIncident}
        onSubmitTraffic={handleReportTrafficHotspot}
        defaultLat={activeMission?.vehicleLat}
        defaultLng={activeMission?.vehicleLng}
        defaultAddress={activeMission?.address || profile.stationName || 'Khu Công nghệ cao TP.HCM'}
        reporterName={profile.name}
        profile={profile}
        initialTab={isReportTrafficModalOpen && !isReportIncidentModalOpen ? 'traffic' : 'field_incident'}
      />

      {/* Staff Floating Toast Notifications */}
      <StaffToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};
