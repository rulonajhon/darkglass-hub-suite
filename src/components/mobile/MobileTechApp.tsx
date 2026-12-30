import { chainCanClockIn, isChainTopApprover } from "@/lib/approvalDirectory";
import { useHolidayNames } from "@/hooks/useHolidayNames";
import { traineeFlagFor, traineeFlagLabel, type TraineeFlag } from "@/lib/traineeFlag";
import { ClockInCodePrompt } from "@/components/ClockInCodePrompt";
import { isClockInCodeRequired } from "@/lib/supabase/clockInCodes";
import { getTrainingDates } from "@/lib/supabase/trainingDates";
import { runTour } from "@/lib/tours/runTour";
import { MOBILE_TOURS, MOBILE_TOUR_CATEGORIES, type MobileTour } from "@/lib/tours/mobileTours";
import { Fragment, Suspense, lazy, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";
import { MyStandingCard, FixTimeOutBanner } from "@/components/mobile/MyStandingCard";
import { MeetingsRequiredCard, MobileMeetingsView, TodaysClockInCodeCard, useCanSeeClockInMeetings } from "@/components/mobile/MobileMeetingsView";
import { setDesktopOverride } from "@/lib/device";
import { useLiveLocation } from "@/lib/liveLocationContext";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Send,
  Ticket as TicketIcon,
  MapPin,
  MessageCircle,
  PauseCircle,
  DollarSign,
  ExternalLink,
  Home,
  X,
  WifiOff,
  Pencil,
  Trash2,
  Compass,
  CalendarCheck,
} from "lucide-react";
// Mobile shell is an isolated surface — no navigation to desktop routes,
// no device-override toggle. The desktop UI is available only from an
// actual desktop browser.
import {
  getCompanyTickets,
  getTicketsForTechnicianCandidates,
  getTicketsForBranches,
  getTicketByNumber,
  getTicketVisits,
  updateTicketVisit,
  updateTicketStatus,
  updateTicketFields,
  getLatestVisitTechnicianByTicketIds,
  getSecondTechnicianAssignments,
  getTicketParts,
  updateTicketPart,
  setTicketOnsiteCheckIn,
  getOnsiteCheckins,
  type UIPartRow,
} from "@/lib/supabase/tickets";
import { getMyProfileId, getMyFullProfile } from "@/lib/supabase/users";
import { getTechPayrollBreakdown, type TechPayrollBreakdown } from "@/lib/supabase/techPayroll";
import { getCompanyMapProvider, type MapProvider } from "@/lib/supabase/companySettings";
import { loadGoogleMapsScript, getLeaflet, makeGeocoder, geocodeAddress, haversineMiles, routeGeoapify, metersToMiles, formatDuration, attachLeafletResizeFix, createBadgeDivIcon, OSM_TILE_URL, OSM_ATTRIBUTION, ON_SITE_CHECKIN_RADIUS_MILES, ON_SITE_CHECKIN_ACCURACY_SLACK_CAP_MILES, ON_SITE_CHECKIN_MANUAL_OVERRIDE_MAX_MILES, ON_SITE_CHECKIN_GEOFENCE_ENABLED, getOfficeCoordinates } from "@/lib/mapEngine";
import { getCompanyFlashTechTrips, type FlashTechTrip } from "@/lib/supabase/flashTechTrips";
import { coachingRank, type CoachingDept } from "@/lib/deptCoaching";
import { parseDeptCoachingLink } from "@/lib/supabase/deptCoachingLogs";
import type * as Leaflet from "leaflet";
import {
  getDmMessages,
  getOrCreateDmThread,
  peekLatestThreadMessage,
  sendMessage,
  subscribeToMessages,
  listMyDmInbox,
  markThreadRead,
  getUnreadCounts,
  type MessageRow,
  type DmThreadRow,
  type DmInboxEntry,
} from "@/lib/supabase/messaging";
import { getTicketBilling, saveTicketBilling, type TicketBilling } from "@/lib/supabase/billing";
import { buildMyPayslipData, downloadPayslipPdf } from "@/lib/myPayslipDocument";
import { PayslipViewerSheet } from "@/components/PayslipViewerSheet";
import type { EmployeePayslipData } from "@/lib/payslipTemplate";
import { getEmployeeFileUrl, getMyEmployeeFiles, type EmployeeFileRow } from "@/lib/supabase/employeeFiles";
import { getMyPayslips, payslipStatusLabel, payslipAdjustmentTextLines, type MyPayslipRow } from "@/lib/supabase/payslips";
import { getMyProfileSchedule, getScheduledShiftHoursForProfile, getMonthEntries, getEntryForDate, getCompanyTimecardEntries, saveEntry as saveTimecardEntry, savePunch, clearPunch, canEditPunch, resolveScheduledShiftHours, type UITimeEntry, type CompanyTimecardEntry, type PunchField } from "@/lib/supabase/timecards";
import {
  getTraineeEntryForDate,
  saveTraineePunch,
  clearTraineePunch,
  getCompanyTraineeEntries,
  getPendingTraineeReviewCount,
  getTraineeReviewQueue,
  approveTraineeDay,
  rejectTraineeDay,
  recordTraineeDayWithoutPunch,
  approveTraineeDayOnField,
  type TraineeTimecardStatus,
  type TraineeReviewQueueItem,
} from "@/lib/supabase/traineeTimecards";
import { resolveTeamLeadOrManager } from "@/lib/notifyRouting";
import { visibleAttendanceProfileIds } from "@/lib/notifyRouting";
import { getCsrTeamComposition, type CsrTeamComposition } from "@/lib/supabase/csrTeams";
import { isAttendanceFullAccessRole, isAttendanceManagerTierRole, normalizeRole, ROLE_LABELS, TECHNICIAN_PAY_ROLES, getRoleDepartmentBreakdown, canSetCancelledStatus, isSuperAdminRole } from "@/lib/roleLabels";
import { useOnClCancelList } from "@/lib/supabase/clCancelPeople";
import { isDataClosedStatus, SHORT_PAID_DATA_CLOSE_MESSAGE, shortPaidDataCloseBlocked } from "@/lib/shortPaidDataClose";
import { CANCEL_REASONS } from "@/lib/operationsBranchMetrics";
import { buildCorrectionSubmissionPdf } from "@/lib/timecardCorrectionPdf";
import { buildPtoSubmissionPdf } from "@/lib/ptoExceptionReportPdf";
import { EXCEPTION_TYPE_LABELS, CORRECTION_ISSUE_LABELS, type ExceptionType, type CorrectionIssueType } from "@/lib/exceptionVisitReportTemplate";
import { buildTicketDisputeSubmissionPdf } from "@/lib/ticketDisputeReportPdf";
import { TICKET_DISPUTE_EXCEPTION_TYPE_LABELS, type TicketDisputeExceptionType } from "@/lib/ticketDisputeReportTemplate";
import { useSignaturePad } from "@/hooks/useSignaturePad";
import { SignaturePadControls } from "@/components/SignaturePad";
import { TechTipsPanel } from "@/components/TechTipsPanel";
import { CorrectionManagerSignModal } from "@/components/CorrectionSignModals";
import { PtoManagerSignModal } from "@/components/PtoSignModals";
import { TicketDisputeManagerSignModal } from "@/components/TicketDisputeSignModals";
import { LOCATIONS, ACTIVE_LOCATIONS } from "@/lib/locations";
import { CX_HOME_STATUS, isCxHomeStatus } from "@/lib/partStatuses";
import { timezoneForBranch, nowInTimezone } from "@/lib/attendanceGrace";
import { getServerNow, zonedDateKey, zonedTimeString, zonedWallClockToUtcIso, TIME_ZONES, type ScheduleTimezone } from "@/lib/serverTime";
import { getTicketComments, addTicketComment, type TicketComment } from "@/lib/supabase/comments";
import { enqueueOnsiteCheckin, enqueueVisitSave, enqueueTicketComment, cacheTicketGeocode, getCachedTicketGeocode, cacheRead, getCachedRead } from "@/lib/offlineQueue";
import { useIsOnline, useManualOfflineMode, setManualOfflineMode, isManualOfflineModeActive } from "@/lib/isOnline";
import { TicketPhotos } from "@/components/TicketPhotos";
import { MessageBody } from "@/components/MessageBody";
import { LocationSharingBadge } from "@/components/LocationSharingBadge";
import { OfflineQueueBadge } from "@/components/OfflineQueueBadge";
import { uploadTicketSignature, uploadPayrollDisputeAttachment, uploadTicketTimeDisputeAttachment, uploadPtoRequestAttachment } from "@/lib/firebase/storage";
import { getTechnicianTodayRoute, type TechnicianRouteStop } from "@/lib/supabase/technicianWhereabouts";
import { getCompanyUsers, getProfileEmployeeInfo, type ProfileRow } from "@/lib/supabase/users";
import {
  getBranchDailyReports,
  getBranchDailyReportNotes,
  addBranchDailyReportNote,
  updateBranchDailyReportNote,
  deleteBranchDailyReportNote,
  setBranchDailyReportUrgency,
  type BranchDailyReport,
  type BranchDailyReportNote,
  type BranchReportUrgency,
} from "@/lib/supabase/branchDailyReports";
import { getSeniorBranchManagerAssignments } from "@/lib/supabase/seniorBranchManagerAssignments";
import { lookupZip } from "@/lib/zipCoverage";
import { resolveTierCode } from "@/lib/tierCodes";
import { getModelResources, saveModelResources, type ModelResources } from "@/lib/supabase/modelResources";
import { getUndismissedMobilePopupAlerts, dismissTicketAlert, type TicketAlert } from "@/lib/supabase/ticketAlerts";
import { createItTicket, getItTickets, type ItTicketRow, type ItTicketPriority } from "@/lib/supabase/itTickets";
import { applyTicketDisputeTimes } from "@/lib/supabase/decisionReverts";
import { createEmployeeRequest, getCompanyEmployeeRequests, updateEmployeeRequestStatus, canReviewTicketDispute, notifyRequestReviewers, type EmployeeRequestRow } from "@/lib/supabase/employeeRequests";
import { createPtoRequest, getCompanyPtoRequests, canReviewPtoStage, reviewPtoStage, isEligibleForPto, ptoEligibleDate, ptoYearWindow, ptoDaysUsed, ptoDaysPending, workingDayCount, noLeaveDaysMessage, leaveFilingDateError, earliestLeaveStart, setPtoAttachmentUrl, type PtoType, type PtoRequestRow } from "@/lib/supabase/pto";
import {
  createTimecardCorrection,
  getCompanyTimecardCorrections,
  canReviewCorrectionStage,
  reviewCorrectionStage,
  validateCorrectionSelection,
  CORRECTION_PUNCHES,
  NO_CORRECTION_PUNCHES,
  type CorrectionPunch,
  type CorrectionPunchSelection,
  validateSelfCorrectionDate,
  selfCorrectionEarliestDate,
  getSelfCorrectionWindow,
  type SelfCorrectionWindow,
  correctionShiftMinutes,
  formatShift,
  CORRECTION_MEAL_REQUIRED_AFTER_MINUTES,
  correctionMealRequired,
  isShortScheduleForMeal,
  type TimecardCorrectionRow,
} from "@/lib/supabase/timecardCorrections";
import { createNotification } from "@/lib/supabase/notifications";
import { getMileageEntries, resetMileageRouteConfirmation, type MileageEntry } from "@/lib/supabase/mileage";
import { NotificationsMenu } from "@/components/NotificationsMenu";
import { NotificationCenterPanel } from "@/components/NotificationCenterPage";
import { AnnouncementsMenu } from "@/components/AnnouncementsMenu";
import { createOrUpdateTicketReschedule, getTicketReschedulesForTicketNos, type TicketRescheduleRow } from "@/lib/supabase/ticketReschedules";
import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { FrozenAccountModal } from "@/components/FrozenAccountModal";
import { TraineeAttendanceMobileModal } from "@/components/mobile/TraineeAttendanceMobileModal";
import { TRAINEE_DECISION_OPEN_EVENT } from "@/lib/traineeDecision";
import { OPEN_TIME_CLOCK_EVENT } from "@/lib/timeInNudge";
import { MobileTicketAttendanceView } from "@/components/mobile/MobileTicketAttendanceView";
import { MobileExpensesView } from "@/components/mobile/MobileExpensesView";
import { AnnouncementsPage } from "@/components/AnnouncementsPage";
import { ClockCircle, HomeHero, SectionHead, ShortcutCircle } from "@/components/mobile/homeKit";
import { isTabVisible, onTabVisible } from "@/lib/pageVisibility";
import {
  parseServicePerformed,
  composeServicePerformed,
  emptyServicePerformed,
} from "@/lib/servicePerformedNotes";
import { statusGroupOf, type Ticket } from "@/lib/ticketData";
import logo from "@/assets/Admin Hub Solutions Logo no Text.png";

// Chromium's native <input type="date"/"time"> only opens the picker
// popup when the calendar/clock ICON itself is clicked — clicking
// anywhere else in the field just places a text cursor in that segment
// for manual typing. showPicker() (Chrome/Edge 99+) opens it
// programmatically, so wiring it to onClick makes the whole field open
// the popup, not just the small icon. Optional-chained since Safari/
// Firefox don't support it yet — falls back to the native icon-only
// behavior there instead of throwing.
const openNativePicker = (e: React.MouseEvent<HTMLInputElement>) => {
  (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
};

type View =
  | "meetings"
  | "roster"
  | "tickets"
  | "map"
  | "detail"
  | "chat"
  | "home"
  | "payroll"
  | "timecard"
  | "clockinteam"
  | "teamattendance"
  | "teamapprovals"
  | "viewasteam"
  | "ticketattendance"
  | "parts"
  | "onhold"
  | "itsupport"
  | "payrolldispute"
  | "timeoff"
  | "expenses"
  | "tickettimedispute"
  | "correction"
  | "notifications"
  | "announcements"
  | "branchreport"
  | "coachinglog"
  | "guides";
type DetailTab = "general" | "tracking" | "tips" | "parts" | "billing";


// Repair-status options the tech can pick from when editing a visit row
// on mobile. Same set the desktop Add Visit modal uses so both surfaces
// stay in sync — kept inline because the desktop list lives in
// ticket.$ticketNo.tsx and isn't exported yet. Alphabetical order per
// the "dropdowns must be alphabetical" rule.
const MOBILE_REPAIR_STATUSES = [
  "CL-Cancelled",
  "CL-Claimed",
  "CL-Data-Closed",
  "CL-Need Cancel",
  "CL-Parts Back Ordered",
  "CL-Ready to Complete",
  "CSR-Acknowledged",
  "CSR-Assigned to ASC",
  "CSR-Left Message for Cx",
  "CSR-Needs Scheduling",
  "OP-Ready for Service",
  "OP-Reschedule Follow up",
  "OP-UPDATE HOLD",
  "OP-Waiting for Part",
  "PT-Need PreAuthorization",
  "TR-Need PO",
  "TR-Need Triage",
].sort((a, b) => a.localeCompare(b));

// Roles that see their OWN tickets directly (skip the technician roster).
const SELF_ROLES = new Set(["TECHNICIAN"]);
const CoachingLogBoard = lazy(() => import("@/components/DeptCoachingLogPage").then((m) => ({ default: m.CoachingLogBoard })));

// Same name/alias variants myTickets' own tolerant client-side filter
// checks a ticket's `technician` field against (full name, last-name-only,
// email-local-part) — extracted so the same candidate list can also drive
// the server-side scoped ticket fetch (getTicketsForTechnicianCandidates)
// instead of pulling the whole company's ticket history just to filter it
// down in JS afterward.
//
// Split into `exact` (matched only as a whole value, case-insensitive) vs
// `fuzzy` (matched as a substring in either direction) — mirrors myTickets'
// own split exactly, and for the same reason its comment gives: a bare
// last name has to stay an EXACT-only candidate, or "Smith" would pull in
// every Smith in the company (confirmed empirically — an early version of
// this fetch that ilike'd the last name too pulled ~3x more tickets than
// necessary for a common surname). Multi-word/email candidates are safe to
// substring-match since they're specific enough not to collide.
function technicianNameCandidates(name: string): { exact: string[]; fuzzy: string[] } {
  const normalise = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const scope = normalise(name);
  if (!scope) return { exact: [], fuzzy: [] };
  const exact = new Set<string>([scope]);
  const fuzzy = new Set<string>([scope]);
  const parts = scope.split(" ");
  if (parts.length >= 2) exact.add(parts[parts.length - 1]); // last-name-only: exact match only
  if (scope.includes("@")) fuzzy.add(scope.split("@")[0]);
  return { exact: Array.from(exact), fuzzy: Array.from(fuzzy) };
}

// How far back On Hold Tickets' "Updated" sub-tab looks for a released hold.
const RECENTLY_RELEASED_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

// Days a ticket has been open, from aging if present else from created date.
function openDays(t: Ticket): number {
  if (t.aging && t.aging > 0) return t.aging;
  const raw = String(t.created || "").trim();
  if (!raw) return 0;
  const d = new Date(raw);
  if (isNaN(d.getTime())) return 0;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
}

// A "done"/closed ticket for the To Do vs Done split. Delegates to the
// app's own statusGroupOf (ticketData.ts) instead of a separate ad hoc
// substring check — the old check here was `status.includes("cl-")`,
// which matched EVERY "CL-"-prefixed status including still-open ones
// like "CL-Ready to Complete" (ready to be marked complete, not actually
// complete yet), "CL-Need Cancel", and "CL-Parts Back Ordered" — silently
// dropping those tickets off a technician's Today/To Do list entirely.
// Confirmed bug: Percy Smith (Montgomery) couldn't find/submit a
// "CL-Ready to Complete" ticket that was very much still his to finish.
// Cancelled tickets count as done too — nothing left for the technician
// to do on one either.
function isDone(status: string): boolean {
  const group = statusGroupOf(status);
  return group === "completed" || group === "cancelled";
}

// Same "is this ticket's schedule today" match RouteMapView's ticket
// filter uses (ISO or US-format schedule string) — pulled out so Home's
// "Assigned Today" list uses the identical definition of "today". Takes
// `todayIso` explicitly (the SERVER's date, in the technician's own
// scheduled timezone — see the `todayIso` state this file computes via
// getServerNow()/zonedDateKey) rather than reading the device clock
// itself: a technician whose phone's date/time is wrong, or who's near a
// midnight rollover in a different zone than their branch, would
// otherwise see yesterday's/tomorrow's tickets under "Today".
function isScheduledToday(t: Ticket, todayIso: string): boolean {
  const rawDate = String(t.schedule || (t as any).schedule_date || "").trim();
  if (!rawDate) return false;
  if (rawDate.startsWith(todayIso)) return true;
  const usMatch = rawDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (usMatch) {
    const yy = usMatch[3].length === 2 ? `20${usMatch[3]}` : usMatch[3];
    const iso = `${yy}-${usMatch[1].padStart(2, "0")}-${usMatch[2].padStart(2, "0")}`;
    return iso === todayIso;
  }
  return false;
}

function statusTone(status: string): string {
  const s = (status || "").toLowerCase();
  if (s.includes("complete") || s.includes("ready to complete")) return "tone-green";
  if (s.includes("cancel")) return "tone-red";
  if (s.includes("waiting") || s.includes("pending") || s.includes("back order")) return "tone-amber";
  if (s.includes("ready for service") || s.includes("ready to repair")) return "tone-blue";
  return "tone-blue";
}

function productLabel(t: Ticket): string {
  const explicit = (t.productType || "").trim();
  if (explicit) return explicit.toUpperCase();
  const m = (t.model || "").toLowerCase();
  if (/dryer/.test(m)) return "DRYER";
  if (/wash/.test(m)) return "WASHER";
  if (/refrig|fridge/.test(m)) return "REFRIGERATOR";
  if (/dishwash/.test(m)) return "DISHWASHER";
  if (/range|oven|stove|cooktop/.test(m)) return "RANGE/OVEN";
  if (/microwave/.test(m)) return "MICROWAVE";
  return (t.manufacturer || "APPLIANCE").toUpperCase();
}

function fmtAddress(t: Ticket): string {
  const parts = [t.address, t.city, [t.state, t.zip].filter(Boolean).join(" ")].filter(Boolean);
  return parts.join(", ");
}

// Formats a UTC instant as wall-clock time explicitly in `tz`, labeled with
// the zone abbreviation — used for Ticket Time Dispute times so they read
// unambiguously the same way regardless of the viewer's own device
// timezone (matches serverTime.ts's zonedTimeString convention).
function fmtTimeInZone(iso: string | null, tz: ScheduleTimezone): string {
  if (!iso) return "?";
  return new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONES[tz].timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

// Resolve a ticket's branch/location. If the stored location is missing or
// "Unknown", fall back to the zip-coverage map (e.g. a Salem zip resolves to
// the Asheville branch).
function resolveLocation(t: Ticket): string {
  const loc = (t.location || "").trim();
  if (loc && loc.toLowerCase() !== "unknown") return loc;
  const zip = (t.zip || "").trim();
  if (zip) {
    const cov = lookupZip(zip);
    if (cov?.location) return cov.location;
  }
  return loc || "Unknown";
}

// Initials for the map badge, matching the Work Planner web style (e.g. "JR").
function getInitials(value: string | null | undefined): string {
  if (!value) return "U";
  const parts = value.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return value.slice(0, 2).toUpperCase();
}

// Hardcoded local-only stand-ins for testing the Flash Tech route-origin
// override — never shipped: only merged in under import.meta.env.DEV (false
// in any production build), same gating already used for the GPS "Dev:
// Simulate" button elsewhere in this file. Writes nothing to the database.
//
// Models one specific scenario: Aug 31, 2026 — a normal day, 4 tickets in
// Atlanta (his real branch, no Flash Tech yet). Sep 1, 2026 — flash-teched
// to Columbus, 3 tickets there. The matching dev-only Flash Tech trip
// (Atlanta → Columbus, Sep 1–1) is built separately in RouteMapView itself,
// since it needs the real logged-in myProfileId to actually match — see
// buildDevTestFlashTechTrip below.
function buildDevTestRouteTickets(): Ticket[] {
  const base = {
    warranty: "OW",
    manufacturer: "Whirlpool",
    model: "TEST-MODEL",
    internalNote: "",
    diagnosed: "",
    technician: "Angelo Mendoza",
    customerPref: "",
    phone: "706-555-0100",
    redo: "N",
    aging: 0,
    calls: 0,
    partOrder: "",
  };
  const atlanta = { location: "Atlanta", city: "Atlanta", state: "GA", schedule: "2026-08-31", created: "2026-08-31" };
  const columbus = { location: "Columbus", city: "Columbus", state: "GA", schedule: "2026-09-01", created: "2026-09-01" };
  return [
    { ...base, ...atlanta, ticketNo: "DEVTEST-003", customer: "Dev Test Atlanta 1", address: "233 Peachtree St NE", zip: "30303", timeSlot: "8-12", status: "OP-Ready for Service" },
    { ...base, ...atlanta, ticketNo: "DEVTEST-002", customer: "Dev Test Atlanta 2", address: "191 Peachtree St NE", zip: "30303", timeSlot: "8-12", status: "OP-Ready for Service" },
    { ...base, ...atlanta, ticketNo: "DEVTEST-001", customer: "Dev Test Atlanta 3", address: "75 Ted Turner Dr SW", zip: "30303", timeSlot: "1-5", status: "OP-Ready for Service" },
    // Deliberately "CL-Ready to Complete" with no Work Start/Work Done ever
    // recorded (setTicketOnsiteCheckIn no-ops for a fake ticket_no, so this
    // one can never accidentally pick up a timestamp) — exercises the
    // missingTimestampTicketNos orange flag in TicketsView.
    { ...base, ...atlanta, ticketNo: "DEVTEST-004", customer: "Dev Test Atlanta 4", address: "101 Marietta St NW", zip: "30303", timeSlot: "1-5", status: "CL-Ready to Complete" },
    { ...base, ...columbus, ticketNo: "DEVTEST-005", customer: "Dev Test Columbus 1", address: "1200 Broadway", zip: "31901", timeSlot: "8-12", status: "OP-Ready for Service" },
    { ...base, ...columbus, ticketNo: "DEVTEST-006", customer: "Dev Test Columbus 2", address: "233 12th St", zip: "31901", timeSlot: "8-12", status: "OP-Ready for Service" },
    { ...base, ...columbus, ticketNo: "DEVTEST-007", customer: "Dev Test Columbus 3", address: "500 10th Ave", zip: "31901", timeSlot: "1-5", status: "OP-Ready for Service" },
  ];
}

// The matching dev-only Flash Tech trip for the scenario above — Atlanta to
// Columbus, Sep 1 only. Needs the real logged-in myProfileId to actually
// match RouteMapView's technicianProfileId filter, so it's built at the call
// site (dev-only) rather than baked into a static constant.
function buildDevTestFlashTechTrip(profileId: string): FlashTechTrip {
  return {
    id: "dev-test-trip-001",
    technicianProfileId: profileId,
    technicianName: "Angelo Mendoza",
    technicianPhone: null,
    technicianEmail: null,
    originLocation: "Atlanta",
    destinationLocation: "Columbus",
    startDate: "2026-09-01",
    endDate: "2026-09-01",
    notes: "Dev test — local only",
    carRentalNeeded: false,
    createdBy: null,
    createdByName: null,
    createdAt: "2026-08-31T00:00:00.000Z",
    hotelExpense: null,
    transportationExpense: null,
    tierLevel: null,
    lodgingStartDate: null,
    lodgingEndDate: null,
    hotelName: null,
    hotelAddress: null,
    hotelRate: null,
    hotelConfirmation: null,
    rentalCar: null,
    rentalStartDate: null,
    rentalEndDate: null,
    rentalRate: null,
    vehicleType: null,
    otherExpenses: null,
    receiptPaths: [],
    tripType: "Flashtech",
    status: "Open",
    statusOverride: null,
    altHotelRequested: false,
    altLodgingStartDate: null,
    altLodgingEndDate: null,
    altHotelAddress: null,
    altHotelRate: null,
    altHotelConfirmation: null,
    afterTrip: null,
    afterTripLocation: null,
  };
}

export function MobileTechApp() {
  const { email, displayName, role, extraRoles, companyId, allowedLocations, logout, uid, isFrozen } = useAuth();
  const navigate = useNavigate();

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<ProfileRow[]>([]);
  const [csrComposition, setCsrComposition] = useState<CsrTeamComposition | null>(null);
  const isSelfRole = [role, ...extraRoles].some((r) => r && SELF_ROLES.has(r.toUpperCase()));
  // Branch Daily Report home tile — Branch Manager / Senior Branch Manager
  // (their own update), plus HR-and-above who can view (and, matching
  // their desktop rights, edit) every branch — see
  // BranchDailyReportPage.tsx / branchDailyReports.ts.
  const isBranchReportRole = [role, ...extraRoles].some(
    (r) =>
      r &&
      ["BRANCH_MANAGER", "SENIOR_BRANCH_MANAGER", "HR", "HR_MANAGER", "ADMIN", "SUPERADMIN", "SUPERSUPERADMIN"].includes(r.toUpperCase()),
  );

  // Resolved once for the whole app shell — needed by DetailView to know
  // which technician is looking at a ticket, for the mobile alert-popup
  // dismiss tracking (ticket_alert_dismissals is keyed per profile).
  const [profileId, setProfileId] = useState<string | null>(null);
  // Bumped by MobileHomeView's onSelfCheckedOut every time this viewer's own
  // Check Out just went through — see TraineeAttendanceMobileModal's mount
  // below for why this (not on-mount/realtime) is the review's only trigger.
  const [traineeReviewTrigger, setTraineeReviewTrigger] = useState(0);
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    getMyProfileId(uid).then((id) => { if (!cancelled) setProfileId(id); });
    return () => { cancelled = true; };
  }, [uid]);

  // Own assigned branch — RouteMapView's fallback "starting point before
  // the day starts" when live GPS isn't available yet (see its own comment),
  // instead of a real branch office point actually being used there. Not
  // needed for anything else at this level, but simplest to fetch once here.
  // Also grabs scheduleTimezone (CST/EST) in the same call — Ticket Time
  // Dispute needs it so a technician's typed "10:00 AM" is interpreted as
  // 10:00 AM in THEIR scheduled timezone, not whatever timezone their
  // device's clock happens to be set to (same convention Time Clock punches
  // already use — see serverTime.ts).
  const [myAssignedBranch, setMyAssignedBranch] = useState("");
  const [myScheduleTimezone, setMyScheduleTimezone] = useState<ScheduleTimezone>("CST");
  // "Today" per the SERVER's clock, in the technician's own scheduled
  // timezone — NOT `new Date()` (device-local). A technician whose phone's
  // date/time is off (or just sitting near midnight in a different zone
  // than their branch) would otherwise see yesterday's or tomorrow's
  // tickets under "Today" — confirmed bug (Tywon Ross, Jackson MS, saw
  // 9/23 tickets under Today on 9/24). Same server-clock source the header
  // clock and Time Clock punches already use (serverTime.ts). Synced once
  // on mount and re-synced periodically so it still rolls over correctly
  // if the app is left open across midnight.
  const [todayIso, setTodayIso] = useState(() => zonedDateKey(new Date(), "CST"));
  useEffect(() => {
    let cancelled = false;
    const sync = async () => {
      try {
        const serverNow = await getServerNow();
        if (!cancelled) setTodayIso(zonedDateKey(serverNow, myScheduleTimezone));
      } catch {
        if (!cancelled) setTodayIso(zonedDateKey(new Date(), myScheduleTimezone));
      }
    };
    void sync();
    const tick = window.setInterval(sync, 5 * 60_000);
    return () => { cancelled = true; window.clearInterval(tick); };
  }, [myScheduleTimezone]);
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    getMyFullProfile(uid).then((p) => {
      if (cancelled) return;
      // Dev-only: the Aug 31 test scenario needs a real branch to fall back
      // to before GPS kicks in — only fills in when the real profile has
      // none on file, never overrides an actual assigned branch.
      const real = p?.assignedBranch || "";
      setMyAssignedBranch(import.meta.env.DEV && !real ? "Atlanta" : real);
      setMyScheduleTimezone(p?.scheduleTimezone || "CST");
    });
    return () => { cancelled = true; };
  }, [uid]);

  // Red badge on the Chat bottom-nav tab — total unread DMs across every
  // thread, kept live independent of whether ChatView is even mounted.
  // getUnreadCounts is the same batched query MessagesMenu.tsx (desktop)
  // already uses instead of one count-query per thread; only perDm matters
  // here since this mobile shell has no channel chat UI.
  const [unreadDmCount, setUnreadDmCount] = useState(0);
  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    const refresh = () => {
      if (!isTabVisible()) return;
      getUnreadCounts(profileId)
        .then((counts) => {
          if (!cancelled) setUnreadDmCount(Object.values(counts.perDm).reduce((a, b) => a + b, 0));
        })
        .catch((e) => console.error("mtech: unread DM count poll failed", e));
    };
    refresh();
    const intervalId = window.setInterval(refresh, 30000);
    // Catches up immediately on refocus instead of waiting out the rest of
    // the interval — see pageVisibility.ts.
    const unsubVisible = onTabVisible(refresh);
    return () => { cancelled = true; window.clearInterval(intervalId); unsubVisible(); };
  }, [profileId]);

  // Persist the mobile tech-app navigation state across page reloads.
  // The tech expects a refresh to keep them on the same view instead of
  // bouncing back to the technician roster or the ticket list.
  // Stored in sessionStorage so it clears on browser close (but survives
  // ctrl-R, iOS pull-to-refresh, or a mid-shift reload).
  const NAV_STATE_KEY = "ahs:mtech:nav-state:v1";
  const readNavState = (): {
    view?: View;
    tab?: "today" | "todo" | "done" | "search";
    detailTab?: DetailTab;
    selectedTech?: string | null;
    activeTicketNo?: string | null;
  } => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.sessionStorage.getItem(NAV_STATE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  };
  const _persisted = readNavState();

  // Manager flow: which technician's tickets are we viewing.
  const [selectedTech, setSelectedTech] = useState<string | null>(
    _persisted.selectedTech ?? null,
  );
  // The Coaching Log view: whose department, and the log a notification pointed at.
  const [coachingLink, setCoachingLink] = useState<{ dept: CoachingDept; logId: string | null }>({ dept: "tech", logId: null });
  const [view, setView] = useState<View>(() => {
    const stored = _persisted.view;
    const known: View[] = [
      "roster",
      "tickets",
      "map",
      "detail",
      "chat",
      "home",
      "payroll",
      "timecard",
      "clockinteam",
      "teamattendance",
      "teamapprovals",
      "ticketattendance",
      "parts",
      "onhold",
      "itsupport",
      "payrolldispute",
      "timeoff",
      "expenses",
      "tickettimedispute",
      "correction",
    ];
    if (stored && (known as string[]).includes(stored)) {
      return stored as View;
    }
    return isSelfRole ? "home" : "roster";
  });

  // Real on-site Work Start/Work Done times, lifted up here (rather than
  // living only inside HomeOnSiteCard as before) so both the Home card AND
  // the Tickets tab's own list read the exact same live state — tapping
  // Work Start/Done on Home now shows up immediately on that ticket's card
  // in the Tickets tab too, not just on Home. Local-only and blank on
  // mount; seeded below from what's actually persisted (`prev` wins on
  // merge so an optimistic tap made while a seed fetch is still in flight
  // isn't clobbered) — same reasoning HomeOnSiteCard's seed used to have.
  const [arrivedAt, setArrivedAt] = useState<Record<string, string>>({});
  const [doneAt, setDoneAt] = useState<Record<string, string>>({});
  // True once onsite_arrived_at/onsite_done_at have actually been read back
  // at least once this session. Until then the On-Site Check-In card must
  // NOT offer an enabled "Work Start" for a ticket whose real state simply
  // hasn't loaded yet: a technician on a long visit who reloads (or whose
  // PWA was killed while backgrounded — routine on iOS after ~30 min) would
  // otherwise see "Work Start" on a ticket they checked into hours earlier,
  // tap it, and overwrite the original arrival time with `now` — which then
  // matches the "Work Done" they tap seconds later, so the ticket's
  // Start–End both read the same minute. Reported via Slack: a duplicate
  // "arrived" servicer-note hours after the first, immediately followed by
  // "marked done" at that same minute.
  const [checkinsLoaded, setCheckinsLoaded] = useState(false);
  const [checkinsLoadError, setCheckinsLoadError] = useState(false);
  const [checkinsReloadNonce, setCheckinsReloadNonce] = useState(0);

  // Ticket Time Disputes (pending or approved), keyed by the ticket they're
  // tied to — a small "Disputed Time" note on that ticket's row in the
  // Tickets tab (To Do or Done, doesn't matter which — TicketsView renders
  // both from the same code), so the adjusted/claimed check-in time stays
  // visible on the ticket itself, not just buried in the dispute's own "My
  // Disputes" list.
  //
  // A ticket can end up with more than one dispute over time. A still-
  // PENDING one always wins the display (labeled "In Progress") — it's the
  // one actually awaiting action right now. With no pending one, falls back
  // to the MOST RECENTLY APPROVED one (labeled "Completed") — since each
  // Approve action writes straight onto the ticket's own onsite_arrived_at/
  // onsite_done_at (see AttendanceMonitoringPage.tsx's
  // handleEmployeeRequestAction), that's always what's actually sitting on
  // the real ticket record. Picked by reviewedAt, not createdAt/array
  // order, since a dispute filed earlier could still get approved later
  // than one filed after it.
  //
  // Re-fetched on every `view` change (not just once on mount) — an Admin
  // approving a dispute on desktop while this tab stays open needs a way to
  // pick that up without a full page reload; switching to the Tickets tab
  // (or back to it) is the natural moment to refresh.
  const [disputedTimeByTicketNo, setDisputedTimeByTicketNo] = useState<Map<string, { time: string; status: "pending" | "approved" }>>(new Map());
  useEffect(() => {
    let cancelled = false;
    getCompanyEmployeeRequests()
      .then((all) => {
        if (cancelled) return;
        const pendingByTicketNo = new Map<string, EmployeeRequestRow>();
        const approvedByTicketNo = new Map<string, EmployeeRequestRow>();
        for (const r of all) {
          if (r.requestType !== "ticket_time_dispute" || !r.ticketNo) continue;
          if (r.status === "pending") {
            const existing = pendingByTicketNo.get(r.ticketNo);
            if (!existing || r.createdAt > existing.createdAt) pendingByTicketNo.set(r.ticketNo, r);
          } else if (r.status === "approved") {
            const existing = approvedByTicketNo.get(r.ticketNo);
            if (!existing || (r.reviewedAt || "") > (existing.reviewedAt || "")) approvedByTicketNo.set(r.ticketNo, r);
          }
        }
        const fmtEntry = (r: EmployeeRequestRow) => `${fmtTimeInZone(r.disputedStartTime, myScheduleTimezone)} – ${fmtTimeInZone(r.disputedEndTime, myScheduleTimezone)} ${myScheduleTimezone}`;
        const map = new Map<string, { time: string; status: "pending" | "approved" }>();
        for (const [ticketNo, r] of approvedByTicketNo) map.set(ticketNo, { time: fmtEntry(r), status: "approved" });
        for (const [ticketNo, r] of pendingByTicketNo) map.set(ticketNo, { time: fmtEntry(r), status: "pending" });
        setDisputedTimeByTicketNo(map);
      })
      .catch((e) => console.error("Failed to load disputed check-in times:", e));
    return () => { cancelled = true; };
  }, [myScheduleTimezone, view]);

  // ChatView clears unread server-side the moment a thread is opened, but
  // the 30s poll above wouldn't reflect that right away — re-poll as soon
  // as the user leaves Chat so the nav badge drops immediately instead of
  // lagging behind what they just read.
  const prevViewRef = useRef<View>(view);
  useEffect(() => {
    if (prevViewRef.current === "chat" && view !== "chat" && profileId) {
      getUnreadCounts(profileId)
        .then((counts) => setUnreadDmCount(Object.values(counts.perDm).reduce((a, b) => a + b, 0)))
        .catch((e) => console.error("mtech: unread DM count re-poll failed", e));
    }
    prevViewRef.current = view;
  }, [view, profileId]);

  const [tab, setTab] = useState<"today" | "todo" | "done" | "search">(
    _persisted.tab ?? "today",
  );
  const [search, setSearch] = useState("");
  // The Search tab searches every ticket in the company, not just this
  // technician's own (myTickets is deliberately scoped to keep the initial
  // load light — see the fetch effect above). Loaded lazily, once, the
  // first time the tech actually opens Search, rather than on every app
  // load, so plain technicians still get the cheap name-scoped fetch by
  // default.
  const [allTickets, setAllTickets] = useState<Ticket[] | null>(null);
  const [allTicketsLoading, setAllTicketsLoading] = useState(false);
  useEffect(() => {
    if (tab !== "search" || allTickets !== null || allTicketsLoading) return;
    let cancelled = false;
    setAllTicketsLoading(true);
    getCompanyTickets()
      .then((rows) => { if (!cancelled) setAllTickets(rows); })
      .catch((e) => {
        console.error("Mobile: failed to load all-company tickets for search", e);
        if (!cancelled) setAllTickets([]);
      })
      .finally(() => { if (!cancelled) setAllTicketsLoading(false); });
    return () => { cancelled = true; };
  }, [tab, allTickets, allTicketsLoading]);
  const [activeTicketNo, setActiveTicketNo] = useState<string | null>(
    _persisted.activeTicketNo ?? null,
  );
  const [detailTab, setDetailTab] = useState<DetailTab>(
    _persisted.detailTab ?? "general",
  );

  // Save nav state on every change so a reload restores exactly where
  // the tech was. Only persists the fields we care about; search text
  // is intentionally left transient.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(
        NAV_STATE_KEY,
        JSON.stringify({
          view,
          tab,
          detailTab,
          selectedTech,
          activeTicketNo,
        }),
      );
    } catch { /* quota — nothing to do */ }
  }, [view, tab, detailTab, selectedTech, activeTicketNo]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        // Scoped by who's actually looking, not the company's entire ticket
        // history — getCompanyTickets() (every ticket ever, full customer
        // join) was showing up as one of the biggest queries in Supabase's
        // own Query Performance report, and almost every mobile session is
        // exactly the case that doesn't need it: a plain technician only
        // ever needs their OWN tickets, and a branch manager/lead only needs
        // their own branch's. A self-role tech who also leads direct
        // reports gets those reports' tickets folded in separately (see the
        // roster-scoped effect below, once `roster` itself is known) — this
        // first pass only has `ownName` to go on. Only a SuperAdmin/Admin-
        // tier mobile viewer (allowedLocations === null, "sees every
        // branch") still gets the unbounded fetch, since there's no
        // narrower scope to give them.
        //
        // isSelfRole alone isn't enough to trigger the own-name-only fetch:
        // it fires off holding TECHNICIAN *anywhere* (role or extra_roles),
        // and plenty of real managers (a Technical Assistant Director, say)
        // carry TECHNICIAN in extra_roles without being limited to their own
        // tickets — allowedLocations is null/branch-scoped for them, same as
        // any other manager. Name-only scoping should only apply to someone
        // who's actually just an individual technician, i.e. not also a
        // manager-tier role — same split the roster-scoped effect below
        // already uses to decide whether to fold in direct reports.
        const isIndividualTechnician = isSelfRole && !isAttendanceManagerTierRole(role, extraRoles);
        const rows = isIndividualTechnician
          ? await getTicketsForTechnicianCandidates(technicianNameCandidates(ownName))
          : allowedLocations !== null
          ? await getTicketsForBranches(allowedLocations)
          : await getCompanyTickets();
        // Overlay the latest visit-recorded technician onto tickets whose
        // `technician` is blank. Same rule the Work Map and Daily Schedule
        // already use — without this, a tech only sees the tickets where
        // their name is on the ticket row itself and misses tickets whose
        // assignment lives only in the Visit Log.
        try {
          const ids = rows
            .map((t: any) => String(t?._id ?? "").trim())
            .filter(Boolean);
          if (ids.length > 0) {
            const techMap = await getLatestVisitTechnicianByTicketIds(ids);
            for (const t of rows as any[]) {
              const tid = String(t?._id ?? "").trim();
              const currentTech = String(t.technician ?? "").trim();
              if (!currentTech || currentTech.toLowerCase() === "unassigned") {
                const visitTech = tid ? techMap.get(tid) : "";
                if (visitTech) t.technician = visitTech;
              }
            }
          }
        } catch (visitErr) {
          console.warn("Mobile: tech overlay skipped", visitErr);
        }
        if (!cancelled) setTickets(import.meta.env.DEV ? [...rows, ...buildDevTestRouteTickets()] : rows);
      } catch (e) {
        console.error("Mobile: failed to load tickets, trying local cache", e);
        // Offline (or the tab/app was closed and just reopened with no
        // connection yet) — fall back to this technician's own last-cached
        // ticket list (see the effect below that writes it) instead of
        // showing a blank screen. Already scoped to just their own tickets,
        // so setting `tickets` straight to it is enough — the downstream
        // locScoped/myTickets filters are then effectively no-ops on it.
        const cached = profileId ? await getCachedRead<Ticket[]>(`tickets:${profileId}`) : undefined;
        if (!cancelled) setTickets(cached ?? []);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Payroll-hold flags for the On Hold Tickets tab — this is a DIFFERENT
  // "on hold" than a ticket's own repair status (e.g. "OP-UPDATE HOLD"): it's
  // mileage_entries.payrollExcluded, the same flag Accounting's Mileage tab
  // "Notify On-Hold" button reads (missing service photos, or a manual hold)
  // — see AccountingDashboard.tsx's mileageOnHoldByTechnician. A held ticket
  // can have any ordinary status, so matching on status text would (and did)
  // miss it entirely.
  const [mileageEntries, setMileageEntries] = useState<MileageEntry[]>([]);
  useEffect(() => {
    let cancelled = false;
    getMileageEntries()
      .then((rows) => { if (!cancelled) setMileageEntries(rows); })
      .catch((e) => console.error("Mobile: failed to load mileage entries", e));
    return () => { cancelled = true; };
  }, []);

  // "2 Man Job"/Two Tech assist relationships — the only place a SECOND
  // technician is ever recorded is a Visit Log entry's second_technician
  // field (there's no ticket-level second-technician column). Raw
  // (ticket_id, name) pairs, company-wide; myTickets below matches these
  // against scopeTech with the same tolerant name matching it already uses
  // for the primary technician field, so an assisting tech sees a shared
  // job on their own "My Tickets" list and route too, not just the primary.
  const [secondTechAssignments, setSecondTechAssignments] = useState<{ ticketId: string; secondTechnician: string }[]>([]);
  useEffect(() => {
    let cancelled = false;
    getSecondTechnicianAssignments()
      .then((rows) => { if (!cancelled) setSecondTechAssignments(rows); })
      .catch((e) => console.error("Mobile: failed to load second-technician assignments", e));
    return () => { cancelled = true; };
  }, []);

  // This technician's own payroll run history — for On Hold Tickets' Dispute
  // sub-tab, to tell whether a released ticket's payroll period was already
  // generated before it got released (see disputeEligibleTickets below). A
  // manager-tier viewer has no single "my payroll" to check against, so this
  // only fetches for a real technician.
  const [myPayslips, setMyPayslips] = useState<MyPayslipRow[]>([]);
  useEffect(() => {
    if (!isSelfRole || !profileId) return;
    let cancelled = false;
    getMyPayslips(profileId)
      .then((rows) => { if (!cancelled) setMyPayslips(rows); })
      .catch((e) => console.error("Mobile: failed to load payslips", e));
    return () => { cancelled = true; };
  }, [isSelfRole, profileId]);

  // Ticket numbers this tech has already filed a payroll dispute for (any
  // status) — lets the On Hold Tickets Dispute tab flatten that ticket's
  // "Dispute" button to "Submitted" instead of allowing a duplicate filing.
  // Prefill/lock context for the Payroll Dispute form itself, set when
  // arriving via that same "Dispute" button (see MobileOnHoldTicketsView).
  const [disputedTicketNos, setDisputedTicketNos] = useState<Set<string>>(new Set());
  const [payrollDisputePrefill, setPayrollDisputePrefill] = useState<{ ticketNo: string; payPeriod?: string; periodStart?: string; periodEnd?: string } | null>(null);
  // Same idea for the Tickets tab's own "Dispute" button (shown on a ticket
  // flagged missing its Work Start/Work Done timestamp) — jumps straight to
  // Ticket Time Dispute with that ticket pre-selected instead of making the
  // tech find it again in the dropdown.
  const [ticketTimeDisputePrefillTicketNo, setTicketTimeDisputePrefillTicketNo] = useState<string | null>(null);
  // Same idea for My Timecard's calendar — its "Dispute" button on a
  // selected day jumps to Time Correction with that date pre-filled.
  const [correctionPrefillDate, setCorrectionPrefillDate] = useState<string | null>(null);
  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    getCompanyEmployeeRequests()
      .then((all) => {
        if (cancelled) return;
        setDisputedTicketNos(new Set(
          all
            .filter((r) => r.requestType === "payroll_dispute" && r.profileId === profileId && r.ticketNo)
            .map((r) => r.ticketNo as string)
        ));
      })
      .catch((e) => console.error("Mobile: failed to load disputed ticket numbers", e));
    return () => { cancelled = true; };
  }, [profileId]);

  // Load real company users — the manager technician roster needs it, and a
  // plain self-role Technician can still be a working lead (techs pointing
  // at them via profiles.manager_name), so we fetch it for them too to
  // decide whether to offer the "my team" drill-in. CSR team composition
  // (for visibleAttendanceProfileIds' CSR-team scoping) is only relevant to
  // manager-tier roles, so that half stays gated.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await getCompanyUsers();
        if (cancelled) return;
        setUsers(rows);
        if (!isSelfRole) {
          const composition = await getCsrTeamComposition().catch(() => null);
          if (!cancelled) setCsrComposition(composition);
        }
      } catch (e) {
        console.error("Mobile: failed to load users", e);
        if (!cancelled) setUsers([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isSelfRole]);

  const ownName = displayName || email || "";
  const normName = (s: string | null | undefined) =>
    String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

  // Technicians shown in the "my team" drill-in, most-permissive first:
  //  1. Admin / SuperAdmin / HR / Finance — every active technician
  //     company-wide (visibleAttendanceProfileIds returns null for them).
  //     Checked first so it wins even if the account also holds a
  //     Technician extra-role.
  //  2. A plain self-role Technician who's a working LEAD but not a manager
  //     tier — the technicians whose profiles.manager_name points at them,
  //     so a lead can track a report's day without being promoted.
  //  3. Manager-tier roles (Branch/Senior Branch Manager, Parts, Technician
  //     Manager, CSR Manager/Team Leader, ...) — the same attendance-scoped
  //     set Attendance Monitoring uses (own direct reports + Parts-branch
  //     techs). Fails closed if role resolution is unclear.
  const roster = useMemo(() => {
    if (users.length === 0) return [] as Array<{ name: string; branch: string }>;
    const toRow = (u: ProfileRow) => ({ name: u.display_name || u.username || u.email, branch: u.assigned_branch || "" });
    const isTech = (u: ProfileRow) => u.is_active && TECHNICIAN_PAY_ROLES.has(normalizeRole(u.role));
    const sortByName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

    if (isAttendanceFullAccessRole(role, extraRoles)) {
      return users.filter(isTech).map(toRow).sort(sortByName);
    }

    if (isSelfRole && !isAttendanceManagerTierRole(role, extraRoles)) {
      const me = users.find((u) => u.id === profileId);
      const myDisplay = normName(me?.display_name || ownName);
      if (!myDisplay) return [];
      return users
        .filter((u) => isTech(u) && u.id !== profileId && normName(u.manager_name) === myDisplay)
        .map(toRow)
        .sort(sortByName);
    }

    const myProfile = users.find((u) => u.id === profileId) ?? null;
    const scoped = myProfile ? visibleAttendanceProfileIds(myProfile, users, csrComposition) : new Set<string>();
    return users
      .filter((u) => isTech(u) && (scoped === null || scoped.has(u.id)))
      .map(toRow)
      .sort(sortByName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, profileId, csrComposition, isSelfRole, role, extraRoles, ownName]);

  // Gates Clock In Team / Team Attendance / Team Approvals — holding a
  // manager-tier role isn't enough on its own; per the user's explicit call,
  // someone whose role is manager-tier but who has zero actual direct
  // reports (a brand-new promotion, a role assigned without a real team)
  // shouldn't see these tiles at all, not just see them always-empty.
  // isAttendanceFullAccessRole (Admin/SuperAdmin/HR/Finance/Technical
  // Assistant Director) always passes regardless of the manager-tier check
  // below — they're company-wide "has a team" by definition, same as their
  // desktop Attendance Monitoring access (this used to just be a comment
  // with no actual bypass in the code below it; the manager-tier check
  // short-circuited these roles out before it was ever reached, so on
  // mobile they never actually saw these 3 tiles until this fix). False
  // (hidden) until `users` finishes loading, same fail-closed default
  // `roster` above uses.
  // Approval Chain top level: Clock In Team for every branch, even with no team of their own.
  const clockInAllBranches = useMemo(() => users.length > 0 && isChainTopApprover(profileId), [users, profileId]);
  const hasTeamUnderMe = useMemo(() => {
    if (users.length === 0) return false;
    if (isAttendanceFullAccessRole(role, extraRoles)) return true;
    if (!isAttendanceManagerTierRole(role, extraRoles)) return false;
    const myProfile = users.find((u) => u.id === profileId) ?? null;
    if (!myProfile) return false;
    const scoped = visibleAttendanceProfileIds(myProfile, users, csrComposition);
    return scoped === null || scoped.size > 0;
  }, [role, extraRoles, users, profileId, csrComposition]);

  // View as Manager — Super Admin only, gated on the REAL signed-in role
  // (mobile has no desktop-style role-preview layer to spoof this through).
  const isRealSuperAdmin = isSuperAdminRole(role) || role === "SUPERSUPERADMIN";

  // A self-role lead's direct reports' tickets aren't covered by the main
  // ticket-load effect above — that one only knows `ownName` at the time it
  // runs, before `roster` (which needs the separately-fetched `users` list)
  // is known. Once roster resolves to a non-empty direct-report list (only
  // ever true for a self-role tech who is NOT manager-tier — see the
  // `roster` memo's own branches), fetch those reports' tickets too and
  // fold them into the same `tickets` array myTickets/onHoldTickets/etc.
  // already read from, so drilling into a report (viewingReport below)
  // keeps working exactly like it did when the whole company was loaded
  // upfront. Runs once per roster change, not per report drilled into.
  const reportRosterLoadedRef = useRef(false);
  useEffect(() => {
    if (!isSelfRole || isAttendanceManagerTierRole(role, extraRoles)) return;
    if (roster.length === 0 || reportRosterLoadedRef.current) return;
    reportRosterLoadedRef.current = true;
    let cancelled = false;
    const perReport = roster.map((r) => technicianNameCandidates(r.name));
    const candidates = {
      exact: perReport.flatMap((c) => c.exact),
      fuzzy: perReport.flatMap((c) => c.fuzzy),
    };
    getTicketsForTechnicianCandidates(candidates)
      .then((rows) => {
        if (cancelled || rows.length === 0) return;
        setTickets((prev) => {
          // _id (the real Supabase row id) is runtime-only, not part of Ticket's declared type.
          const byId = new Map(prev.map((t) => [(t as any)._id, t] as const));
          for (const t of rows) { const id = (t as any)._id; if (!byId.has(id)) byId.set(id, t); }
          return Array.from(byId.values());
        });
      })
      .catch((err) => console.warn("Mobile: failed to load direct reports' tickets", err));
    return () => { cancelled = true; };
  }, [roster, isSelfRole, role, extraRoles]);

  // A self-role Technician who's also a working lead can drill into one of
  // their direct reports (see the `roster` memo below) to track that
  // person's tickets/route for the day. `viewingReport` is true only while
  // that report is one of their CURRENT reports — a stale persisted
  // selectedTech (report reassigned, or roster not loaded yet) falls back
  // to their own day rather than mis-scoping.
  const viewingReport =
    isSelfRole && !!selectedTech && roster.some((r) => normName(r.name) === normName(selectedTech));

  // The technician name we're scoping to: self for techs (or the report a
  // lead drilled into), the selected technician for managers.
  const scopeTech = isSelfRole ? (viewingReport ? selectedTech! : ownName) : selectedTech;

  const myTickets = useMemo(() => {
    if (!scopeTech) return [];
    // Match on the technician name only — deliberately NOT filtered by the
    // work-plan location scope (allowedLocations). A ticket dispatch assigned
    // to this technician by name is their job; hiding it because its branch
    // isn't in their planned locations (an incomplete/empty work plan, or a
    // cross-branch assignment) just makes the app show "No tickets here" for
    // a tech who actually has work — reported for Tyrease Smith and others.
    // Location scope still governs the manager roster / mileage views below.
    //
    // Tolerant name match: normalise whitespace + case, and accept the
    // ticket's technician field matching either the technician's full
    // display name or the email-derived alias (e.g. "jkoetsier"). This
    // keeps the mobile to-do list in sync with the Work Map / Daily
    // Schedule, where the same person can appear under slightly
    // different name strings across sources.
    const normalise = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
    const candidates = new Set<string>();
    const scope = normalise(scopeTech);
    if (scope) candidates.add(scope);
    // Add a "lastname-only" alias so "Jordan Koetsier" still matches a
    // ticket stored as just "Koetsier".
    const parts = scope.split(" ");
    if (parts.length >= 2) candidates.add(parts[parts.length - 1]);
    // If the scope looks like an email, also key by the local part.
    if (scope.includes("@")) candidates.add(scope.split("@")[0]);
    // Substring matching only against multi-word / email candidates — never
    // the bare last name, or "Tyrease Smith" would pick up "Sean Smith" and
    // "Percy Smith" too. A last-name-only ticket ("Koetsier") still matches
    // via the exact-set check below.
    const fuzzy = Array.from(candidates).filter((c) => c.includes(" ") || c.includes("@"));
    const matchesScope = (name: string): boolean => {
      const n = normalise(name);
      if (!n) return false;
      if (candidates.has(n)) return true;
      // Fuzzy contains so "Jordan Koetsier" still matches a ticket stored as
      // "Jordan Koetsier Jr" / "Koetsier, Jordan" — the planner uses the same
      // tolerance to bucket tickets to a tech.
      return fuzzy.some((c) => n.includes(c) || c.includes(n));
    };
    const primary = tickets.filter((t) => matchesScope(String(t.technician ?? "")));
    // Union in tickets where this tech is only the SECOND (assisting)
    // technician on a "2 Man Job" — a shared ticket must show up on both
    // people's own assigned list and route, not just the primary's.
    const assistedTicketIds = new Set(
      secondTechAssignments.filter((a) => matchesScope(a.secondTechnician)).map((a) => a.ticketId)
    );
    if (assistedTicketIds.size === 0) return primary;
    const primaryIds = new Set(primary.map((t: any) => String(t._id ?? "")));
    const assisted = tickets.filter((t: any) => assistedTicketIds.has(String(t._id ?? "")) && !primaryIds.has(String(t._id ?? "")));
    return assisted.length > 0 ? [...primary, ...assisted] : primary;
  }, [tickets, scopeTech, secondTechAssignments]);

  // Seed arrivedAt/doneAt from what's actually persisted (onsite_arrived_at/
  // onsite_done_at). Scoped to myTickets (this technician's own tickets),
  // NOT the raw company-wide `tickets` — the latter is EVERY ticket for the
  // whole company (thousands of rows for a real tenant), which built an
  // .in("ticket_no", [...]) filter tens of KB long and got rejected outright
  // by Supabase with a bare "400 Bad Request" (reproduced directly against
  // production: a 3,558-ticket company's full list fails this exact query,
  // while myTickets-sized lists — one technician's own — stay well within
  // limits). Same "myTickets, not tickets" rule missingTimestampTicketNos
  // above already follows, for the same reason.
  const formatTimeAt = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const myTicketNoKey = myTickets.map((t) => t.ticketNo).join(",");
  useEffect(() => {
    if (!myTicketNoKey) { setCheckinsLoaded(true); return; }
    let cancelled = false;
    const applyCheckins = (checkins: Record<string, { arrivedAt: string | null; doneAt: string | null }>) => {
      const arrived: Record<string, string> = {};
      const done: Record<string, string> = {};
      for (const [ticketNo, v] of Object.entries(checkins)) {
        if (v.arrivedAt) arrived[ticketNo] = formatTimeAt(v.arrivedAt);
        if (v.doneAt) done[ticketNo] = formatTimeAt(v.doneAt);
      }
      setArrivedAt((prev) => ({ ...arrived, ...prev }));
      setDoneAt((prev) => ({ ...done, ...prev }));
    };
    // Same "genuine network failure only" test the timecard reads use —
    // a real column/permission error shouldn't burn three retries.
    const isNetErr = (m: string) =>
      /network|failed to fetch|fetch failed|timeout|timed out|econn|enotfound|offline|load failed/i.test(m);
    const run = async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const checkins = await getOnsiteCheckins(myTicketNoKey.split(","));
          if (cancelled) return;
          applyCheckins(checkins);
          setCheckinsLoaded(true);
          setCheckinsLoadError(false);
          if (profileId) void cacheRead(`checkins:${profileId}`, checkins);
          return;
        } catch (e) {
          if (cancelled) return;
          const msg = e instanceof Error ? e.message : String(e);
          if (!isNetErr(msg) || attempt === 2) {
            console.warn("Failed to load on-site check-in status, trying local cache", e);
            const cached = profileId
              ? await getCachedRead<Record<string, { arrivedAt: string | null; doneAt: string | null }>>(`checkins:${profileId}`)
              : undefined;
            if (cancelled) return;
            if (cached) {
              // A prior successful load standing in for this one — real
              // state, just possibly a little stale, so still safe to
              // treat as loaded (gates Work Start the same as a live
              // fetch would). See checkinsLoaded's own doc comment.
              applyCheckins(cached);
              setCheckinsLoaded(true);
              setCheckinsLoadError(false);
            } else {
              // Leave checkinsLoaded as-is: if a PRIOR fetch already
              // succeeded this session the card keeps working off that
              // state; only a first load that never succeeded (and has
              // no cache to fall back on) gates the button and surfaces
              // the retry affordance.
              setCheckinsLoadError(true);
            }
            return;
          }
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        }
      }
    };
    void run();
    return () => { cancelled = true; };
    // Also re-fetched on `view` change, same reasoning as
    // disputedTimeByTicketNo below — an Approve on desktop (which writes
    // straight onto onsite_arrived_at/onsite_done_at) should be visible
    // here without needing a full page reload. checkinsReloadNonce is the
    // manual "Retry" hook from the card when the first load failed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myTicketNoKey, view, checkinsReloadNonce]);

  // Offline read cache — this technician's own ticket list, re-cached every
  // time it changes so a later app close/reopen with no connection yet
  // still has something real to show (see the fetch effect above's catch
  // block, which reads this back). Scoped per profileId, not company-wide,
  // to keep it small and so a shared/borrowed device never shows a
  // different technician's cached tickets.
  useEffect(() => {
    if (!profileId || myTickets.length === 0) return;
    void cacheRead(`tickets:${profileId}`, myTickets);
  }, [myTickets, profileId]);

  // Ticket rows flagged "CL-Ready to Complete" but with neither Work Start
  // nor Work Done ever actually stamped — a real gap between what the
  // status claims and what the On-Site Check-In flow actually recorded
  // (missed geofence, forgot to tap it, etc.), surfaced directly in the
  // ticket list so it doesn't need a trip to Attendance Monitoring's
  // Ticket Attendance tab to notice. Derived from the same arrivedAt/doneAt
  // state above — no separate fetch.
  //
  // Scoped to myTickets (this technician's own tickets), NOT the raw
  // company-wide `tickets` — otherwise the count/badge includes every OTHER
  // technician's flagged tickets too, which this tech never actually sees a
  // banner for in their own list, making the badge count not match what's
  // visibly flagged.
  //
  // Also scoped to the last 14 days (by schedule date) — On-Site Check-In
  // timestamps are a new feature, so plenty of real tickets marked
  // CL-Ready to Complete long before it existed will never have one; without
  // this window, the flag/badge counts that entire backlog instead of just
  // the recent, actually-actionable misses.
  const MISSING_TIMESTAMP_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
  const missingTimestampTicketNos = useMemo(() => {
    const missing = new Set<string>();
    const cutoff = Date.now() - MISSING_TIMESTAMP_WINDOW_MS;
    for (const t of myTickets) {
      if (t.status !== "CL-Ready to Complete" || arrivedAt[t.ticketNo] || doneAt[t.ticketNo]) continue;
      // An APPROVED Ticket Time Dispute means the check-in time now exists
      // — it's just recorded via the dispute (and, for a real ticket, also
      // written straight onto onsite_arrived_at/onsite_done_at by the
      // approve action) rather than a normal Work Start/Work Done tap. A
      // still-pending dispute doesn't clear the flag — nothing's actually
      // been confirmed yet.
      if (disputedTimeByTicketNo.get(t.ticketNo)?.status === "approved") continue;
      const scheduled = t.schedule ? new Date(t.schedule).getTime() : NaN;
      if (!isNaN(scheduled) && scheduled < cutoff) continue;
      missing.add(t.ticketNo);
    }
    return missing;
  }, [myTickets, arrivedAt, doneAt, disputedTimeByTicketNo]);

  // Home landing page's "Assigned Today" list — same tickets To Do would
  // show, further narrowed to today's schedule date.
  const todaysTickets = useMemo(
    () => myTickets.filter((t) => !isDone(t.status) && isScheduledToday(t, todayIso)),
    [myTickets, todayIso]
  );

  const visibleTickets = useMemo(() => {
    // Search reaches every ticket in the company (once allTickets has
    // loaded), not just this technician's own — falls back to myTickets
    // while the company-wide fetch is still in flight so something useful
    // shows immediately.
    let list = tab === "search" ? (allTickets ?? myTickets) : tab === "today" ? todaysTickets : myTickets;
    if (tab === "todo") list = list.filter((t) => !isDone(t.status));
    else if (tab === "done") list = list.filter((t) => isDone(t.status));
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((t) =>
        [t.ticketNo, t.customer, t.city, t.model, t.status, t.location, t.technician].some((v) =>
          (v || "").toLowerCase().includes(q)
        )
      );
    }
    return list;
  }, [myTickets, todaysTickets, allTickets, tab, search]);

  const activeTicket = useMemo(
    () => tickets.find((t) => t.ticketNo === activeTicketNo) || null,
    [tickets, activeTicketNo]
  );

  // Fallback for a persisted/deep-linked activeTicketNo that isn't in the
  // now-scoped `tickets` array — e.g. a manager's stale nav-state pointing
  // at a ticket outside their branch, or (briefly, before the roster-scoped
  // effect above resolves) a self-role lead's persisted selection of a
  // direct report's ticket. Only one specific ticket, not a reason to widen
  // the whole app's fetch back out.
  const activeTicketFetchAttemptedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeTicketNo || activeTicket || loading) return;
    if (activeTicketFetchAttemptedRef.current === activeTicketNo) return;
    activeTicketFetchAttemptedRef.current = activeTicketNo;
    let cancelled = false;
    getTicketByNumber(activeTicketNo)
      .then((t) => {
        if (cancelled || !t) return;
        setTickets((prev) => (prev.some((p) => (p as any)._id === (t as any)._id) ? prev : [...prev, t]));
      })
      .catch((err) => console.warn("Mobile: failed to load deep-linked ticket", err));
    return () => { cancelled = true; };
  }, [activeTicketNo, activeTicket, loading]);

  // On Hold Tickets bottom-nav tab (replaces the old Tech Sheets stub) —
  // joins mileageEntries' payroll-hold flag back to the real Ticket by
  // ticket #, so the card can show full details and still open into the
  // normal ticket detail view via openTicket. Scoped the same way the
  // Tickets tab is: a technician sees only holds on their OWN mileage
  // entries (profileId match — precise, not name-fuzzy), a manager (no
  // single "selected tech" context on this tab) sees every held ticket
  // across their allowed branches instead.
  const onHoldTickets = useMemo(() => {
    const heldTicketNos = new Set(
      mileageEntries
        .filter((e) => e.payrollExcluded && e.ticketNo && !e.deletedAt)
        .filter((e) => (isSelfRole ? e.profileId === profileId : allowedLocations === null || allowedLocations.includes(e.branch)))
        .map((e) => e.ticketNo as string)
    );
    return tickets.filter((t) => heldTicketNos.has(t.ticketNo));
  }, [mileageEntries, isSelfRole, profileId, allowedLocations, tickets]);

  // On Hold Tickets' "Updated" and "Dispute" sub-tabs — mutually exclusive,
  // computed together since they're really one decision per released ticket
  // (payrollReleasedAt, migration 0184 — payrollExcludedAt/payrollHoldReason
  // get wiped back to null the moment a hold clears, so payrollReleasedAt is
  // the only field that still remembers a release happened at all):
  //   - Payroll for that work date's period was already generated BEFORE
  //     the release → the tech got shorted in a run that already went out
  //     → Dispute (technician-only — myPayslips is only ever fetched for
  //     isSelfRole; not time-windowed, since a missed ticket stays eligible
  //     until actually disputed — there's no per-ticket "already filed"
  //     tracking yet, so this may include ones already submitted).
  //   - Otherwise (no run yet for that period, or it ran again after the
  //     release) → the fix landed in time, the existing/next run just
  //     counts it normally → Updated, but only within the last 14 days so
  //     this doesn't grow into a permanent list.
  const { updatedTickets, disputeEligibleTickets, disputePeriodByTicketNo } = useMemo(() => {
    const updated: Ticket[] = [];
    const disputed: Ticket[] = [];
    // Structured periodStart/periodEnd travel alongside the display label
    // so the Dispute tab's "Dispute" button can hand real dates to the
    // Payroll Dispute form (migration 0186) — needed to auto-inject the
    // missing amount into that exact period's Tech Activity Report once
    // approved, not just show a human-readable string.
    const periodByTicketNo = new Map<string, { label: string; periodStart: string; periodEnd: string }>();
    const recentCutoff = Date.now() - RECENTLY_RELEASED_WINDOW_MS;

    for (const e of mileageEntries) {
      if (!e.payrollReleasedAt || !e.ticketNo || e.deletedAt) continue;
      const inScope = isSelfRole ? e.profileId === profileId : allowedLocations === null || allowedLocations.includes(e.branch);
      if (!inScope) continue;
      const ticket = tickets.find((t) => t.ticketNo === e.ticketNo);
      if (!ticket) continue;

      let isDisputeEligible = false;
      if (isSelfRole && e.workDate) {
        const run = myPayslips.find((p) => p.generatedAt && e.workDate! >= p.periodStart && e.workDate! <= p.periodEnd);
        if (run?.generatedAt && new Date(run.generatedAt).getTime() < new Date(e.payrollReleasedAt).getTime()) {
          isDisputeEligible = true;
          periodByTicketNo.set(e.ticketNo, { label: `${run.periodStart} – ${run.periodEnd}`, periodStart: run.periodStart, periodEnd: run.periodEnd });
        }
      }

      if (isDisputeEligible) disputed.push(ticket);
      else if (new Date(e.payrollReleasedAt).getTime() >= recentCutoff) updated.push(ticket);
    }

    return { updatedTickets: updated, disputeEligibleTickets: disputed, disputePeriodByTicketNo: periodByTicketNo };
  }, [mileageEntries, isSelfRole, profileId, allowedLocations, tickets, myPayslips]);

  // (goDesktop removed — mobile is a separate surface; users stay here.)

  const openTicket = (t: Ticket) => {
    setActiveTicketNo(t.ticketNo);
    setDetailTab("general");
    setView("detail");
  };

  // Guided tours (Guides tab): "tab" switches the screen ("detail:<tab>" =
  // a tab inside the open ticket); the "ticket" panel opens one of the
  // person's own tickets. Look-only — nothing is tapped or saved.
  const mobileTourOpts = {
    setTab: (t: string) => {
      if (t.startsWith("detail:")) setDetailTab(t.slice("detail:".length) as DetailTab);
      else setView(t as View);
    },
    openPanel: (panel: string) => {
      if (panel !== "ticket") return;
      const t = todaysTickets[0] ?? myTickets[0];
      if (t) {
        setActiveTicketNo(t.ticketNo);
        setView("detail");
      }
    },
    closePanel: () => {},
  };

  // Slide-in side navigation replaced by persistent bottom nav bar.

  const headerName = displayName || email || "User";
  const companyLabel = companyId || "AH";

  // Unified back navigation for the top-bar back button.
  const handleTopBack = () => {
    if (view === "detail") {
      setView("tickets");
    } else if (view === "map") {
      setView("tickets");
    }
    // All other views are directly reachable from the bottom nav —
    // no in-header back needed.
  };

  // Frozen accounts (see migration 0223) can still log in but are
  // restricted to Chat only — same "Messages only" restriction as desktop's
  // isFrozen gate, so a frozen technician can still complete pending forms
  // via DM. This is a pure render-time override: `view` itself is left
  // alone (so whatever they were on is still there if later unfrozen), only
  // what actually renders is forced to "chat". Ticket writes and timecard
  // punches are also blocked server-side regardless of what renders here.
  const effectiveView: View = isFrozen ? "chat" : view;

  // Show the in-header back arrow only for detail (ticket report sub-view).
  // Route map is a bottom-nav primary destination so no back needed there.
  const showTopBack = effectiveView === "detail";

  // The five primary tabs shown in the bottom nav.
  const activeBottomTab: BottomTab =
    effectiveView === "chat"
      ? "chat"
      : effectiveView === "onhold"
      ? "onhold"
      : effectiveView === "payroll"
      ? "payroll"
      : effectiveView === "map"
      ? "route"
      : effectiveView === "guides"
      ? "guides"
      : effectiveView === "home" ||
        effectiveView === "timecard" ||
        effectiveView === "clockinteam" ||
        effectiveView === "teamattendance" ||
        effectiveView === "teamapprovals" ||
        effectiveView === "viewasteam" ||
        effectiveView === "ticketattendance" ||
        effectiveView === "itsupport" ||
        effectiveView === "payrolldispute" ||
        effectiveView === "timeoff" ||
        effectiveView === "expenses" ||
        effectiveView === "tickettimedispute" ||
        effectiveView === "correction" ||
        effectiveView === "notifications" ||
        effectiveView === "announcements" ||
        effectiveView === "branchreport" ||
        effectiveView === "coachinglog"
      ? "home" // Home's own quick-action tiles reach all of these sub-pages
      : "tickets"; // tickets, roster, detail, parts all highlight Tickets

  // Every notification's linkTo is a DESKTOP path (e.g.
  // "/m/dashboard/attendance-monitoring?tab=disputes-inquiries") — the
  // mobile shell is an isolated surface with its own in-memory view
  // switching, not real routes, so clicking one here must redirect within
  // the mobile shell instead of navigating the router to a desktop-only
  // page. Unmapped links (Parts/Mileage/Report — Finance/Accounting-only
  // notifications a technician wouldn't normally get — and the ambiguous
  // "employee-self-service?tab=requests" self-notify link shared by both
  // PTO and Time Correction, which can't be told apart from the URL alone)
  // are a deliberate no-op rather than breaking out to an un-adapted
  // desktop screen. Specific tab checks (pto-management/corrections/
  // tickettimedisputes) must come before the generic "attendance-monitoring"/
  // "accounting-dashboard" substrings since ticket-time-disputes' own link
  // (now under Accounting Dashboard, alongside Payroll Disputes) contains
  // "accounting-dashboard" too. Old notifications linking to the now-removed
  // "disputes-inquiries" attendance-dispute view fall through as a no-op —
  // nothing left to open.
  // "Clock in now" on the Time In pop-up (TimeInNudgeHost) opens Timecard.
  useEffect(() => {
    const onOpen = () => setView("timecard");
    window.addEventListener(OPEN_TIME_CLOCK_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_TIME_CLOCK_EVENT, onOpen);
  }, []);
  const handleNotificationLink = (linkTo: string) => {
    const lower = linkTo.toLowerCase();
    const coaching = parseDeptCoachingLink(linkTo);
    if (coaching) { setCoachingLink(coaching); setView("coachinglog"); return; }
    // Time In reminders link to My Timecard.
    if (lower === "/timecard" || lower.startsWith("/timecard?")) { setView("timecard"); return; }
    if (lower.includes("traineedecision")) { window.dispatchEvent(new Event(TRAINEE_DECISION_OPEN_EVENT)); return; }
    if (lower.includes("it-tickets") || lower.includes("itsupport")) { setView("itsupport"); return; }
    if (lower.includes("pto-management")) { setView("timeoff"); return; }
    if (lower.includes("corrections")) { setCorrectionPrefillDate(null); setView("correction"); return; }
    if (lower.includes("tickettimedisputes") || lower.includes("ticket-time-disputes")) { setView("tickettimedispute"); return; }
    // A Late ticket completion alert (?tab=payroll) isn't a dispute — nothing on mobile for it.
    if (lower.includes("payrolldisputes") || (lower.includes("accounting-dashboard") && !lower.includes("tab=payroll"))) { setPayrollDisputePrefill(null); setView("payrolldispute"); return; }
    if (lower.includes("ticket-list") || lower.includes("/ticket/")) { setView(isSelfRole ? "tickets" : "roster"); return; }
  };

  return (
    <div className="mtech">
      {/* ── Fixed top header ───────────────────────────────────────── */}
      <AppHeaderMobile
        logoSrc={logo}
        userName={headerName}
        uid={uid}
        showBack={showTopBack}
        onBack={handleTopBack}
        onOpenTimecard={() => setView("timecard")}
        showClockInTeam={hasTeamUnderMe || clockInAllBranches}
        onOpenClockInTeam={() => setView("clockinteam")}
        showViewAsTeam={isRealSuperAdmin}
        onOpenViewAsTeam={() => setView("viewasteam")}
        onNotificationLink={handleNotificationLink}
        onOpenNotifications={() => setView("notifications")}
        onOpenAnnouncements={() => setView("announcements")}
        onSwitchToDesktop={() => {
          setDesktopOverride(true);
          navigate({ to: "/home", replace: true });
        }}
        onLogout={logout}
      />

      {/* Live "new announcement" popup — same component/logic desktop's
          AppHeader uses (__root.tsx), just repositioned below the mobile
          header (via --mt-header-h, set by AppHeaderMobile above, instead
          of the desktop header's fixed height) and redirected into this
          shell's own in-memory "announcements" view instead of navigating
          to the desktop-only /announcements route. __root.tsx suppresses
          its own copy entirely on /mobile (hideChrome), so this is the
          only instance that ever renders here. */}
      <AnnouncementBanner
        onOpen={() => setView("announcements")}
        top="calc(var(--mt-header-h, 52px) + 0.75rem)"
      />

      {/* Mobile-native Trainee Attendance review — appears the moment this
          viewer ATTEMPTS their own Check Out (see MobileHomeView's
          persistPunch, which now checks getPendingTraineeReviewCount and
          bumps traineeReviewTrigger BEFORE saving), so a manager with a
          trainee reviews the whole day (Time In AND Time Out, usually both
          already in by their own end-of-shift) in one pass. Per the user's
          explicit call, the Check Out itself is held — not recorded — until
          every pending trainee day is resolved; tapping Time Out again
          afterward succeeds normally. Exclusive to the trainee's own
          resolved direct manager (isDirectTraineeManager) — a fallback
          reviewer (Admin/HR/SuperAdmin/Finance/Senior Branch Manager) can
          still act from the Trainee Attendance tab without ever being
          gated by this; a manager with no trainees under them never sees
          it and their checkout is never held. Can only be dismissed by
          Approving/Rejecting each pending day (no X/close). */}
      <TraineeAttendanceMobileModal
        myProfileId={profileId}
        trigger={traineeReviewTrigger}
      />

      {isFrozen && <FrozenAccountModal />}

      {/* ── Scrollable content area ────────────────────────────────── */}
      <div className="mtech-content">
        {isFrozen && (
          <div
            style={{
              margin: "0.75rem",
              padding: "0.75rem 1rem",
              borderRadius: "0.75rem",
              border: "1px solid rgba(56,189,248,0.4)",
              background: "rgba(56,189,248,0.1)",
              color: "#7dd3fc",
              fontSize: "0.8rem",
            }}
          >
            Your account has been frozen — you can still use Chat to complete any pending forms, but nothing else is available right now. Contact HR if you have questions.
          </div>
        )}
        {effectiveView === "roster" && (
          <RosterView
            roster={roster}
            // A self-role lead gets a "back to my own day" row at the top;
            // picking it (or their own name) clears the report scope.
            ownName={isSelfRole ? ownName : undefined}
            onSelect={(tech) => {
              setSelectedTech(isSelfRole && normName(tech) === normName(ownName) ? null : tech);
              setTab("today");
              setView("tickets");
            }}
          />
        )}

        {effectiveView === "tickets" && (
          <TicketsView
            loading={loading}
            searchLoading={allTicketsLoading}
            tickets={visibleTickets}
            tab={tab}
            setTab={setTab}
            search={search}
            setSearch={setSearch}
            onOpen={openTicket}
            techLabel={scopeTech || ""}
            disputedTimeByTicketNo={disputedTimeByTicketNo}
            missingTimestampTicketNos={missingTimestampTicketNos}
            arrivedAt={arrivedAt}
            setArrivedAt={setArrivedAt}
            doneAt={doneAt}
            setDoneAt={setDoneAt}
            role={role}
            profileId={profileId}
            userName={headerName}
            checkinsLoaded={checkinsLoaded}
            onDispute={(ticketNo) => { setTicketTimeDisputePrefillTicketNo(ticketNo); setView("tickettimedispute"); }}
            isSelfRole={isSelfRole}
            roster={roster}
            onSelectTech={setSelectedTech}
            viewingReport={viewingReport}
            onOpenTeam={() => setView("roster")}
            onBackToOwn={() => { setSelectedTech(null); setTab("today"); }}
          />
        )}

        {effectiveView === "map" && (
          <RouteMapView
            // Date filtering (which day's stops to show) lives inside
            // RouteMapView itself now, alongside its prev/next date
            // navigation — only the status filters (which are day-
            // independent) belong here.
            tickets={myTickets.filter((t) => {
              if (isDone(t.status)) return false;
              const status = String(t.status || "").toLowerCase();
              if (status.startsWith("csr-assigned to asc")) return false;
              if (status.startsWith("csr-needs scheduling")) return false;
              if (status.startsWith("pt-")) return false;
              if (status.includes("resched")) return false;
              return true;
            })}
            onBackToTickets={() => setView("tickets")}
            myProfileId={profileId}
            myBranch={myAssignedBranch}
          />
        )}

        {effectiveView === "detail" && activeTicket && (
          <DetailView
            ticket={activeTicket}
            tab={detailTab}
            setTab={setDetailTab}
            companyId={companyId}
            authorName={displayName || email || "User"}
            authorRole={role || ""}
            profileId={profileId}
          />
        )}

        {effectiveView === "chat" && (
          <ChatView
            firebaseUid={uid || ""}
            authorName={displayName || email || "User"}
          />
        )}

        {effectiveView === "onhold" && (
          <MobileOnHoldTicketsView
            onHoldTickets={onHoldTickets}
            updatedTickets={updatedTickets}
            disputeEligibleTickets={disputeEligibleTickets}
            disputePeriodByTicketNo={disputePeriodByTicketNo}
            disputedTicketNos={disputedTicketNos}
            onDispute={(t) => {
              const period = disputePeriodByTicketNo.get(t.ticketNo);
              setPayrollDisputePrefill({ ticketNo: t.ticketNo, payPeriod: period?.label, periodStart: period?.periodStart, periodEnd: period?.periodEnd });
              setView("payrolldispute");
            }}
            loading={loading}
            onOpen={openTicket}
          />
        )}

        {effectiveView === "payroll" && (
          <MobilePayrollView userName={headerName} profileId={profileId} uid={uid} role={role} extraRoles={extraRoles} />
        )}

        {effectiveView === "branchreport" && (
          <MobileBranchDailyReportView userName={headerName} profileId={profileId} role={role} extraRoles={extraRoles} />
        )}

        {effectiveView === "timecard" && (
          <MobileTimecardView
            uid={uid}
            profileId={profileId}
            userName={headerName}
            onDispute={(dateKey) => { setCorrectionPrefillDate(dateKey); setView("correction"); }}
          />
        )}

        {effectiveView === "clockinteam" && (
          <MobileClockInTeamView profileId={profileId} />
        )}

        {effectiveView === "teamattendance" && (
          <MobileTeamAttendanceView profileId={profileId} />
        )}

        {effectiveView === "teamapprovals" && (
          <MobileTeamApprovalsView profileId={profileId} role={role} extraRoles={extraRoles} userName={headerName} companyId={companyId} />
        )}

        {effectiveView === "viewasteam" && (
          <MobileViewAsTeamView users={users} />
        )}

        {effectiveView === "ticketattendance" && (
          <MobileTicketAttendanceView profileId={profileId} />
        )}

        {effectiveView === "itsupport" && (
          <MobileItSupportView userName={headerName} />
        )}

        {effectiveView === "payrolldispute" && (
          <MobilePayrollDisputeView
            userName={headerName}
            profileId={profileId}
            companyId={companyId}
            prefill={payrollDisputePrefill}
            onSubmitted={(ticketNo) => setDisputedTicketNos((prev) => new Set(prev).add(ticketNo))}
          />
        )}

        {effectiveView === "timeoff" && (
          <MobileTimeOffView userName={headerName} profileId={profileId} companyId={companyId} role={role} />
        )}

        {effectiveView === "expenses" && (
          <MobileExpensesView profileId={profileId} companyId={companyId} />
        )}

        {effectiveView === "tickettimedispute" && (
          <MobileTicketTimeDisputeView
            userName={headerName}
            profileId={profileId}
            companyId={companyId}
            role={role}
            technicianName={headerName}
            scheduleTimezone={myScheduleTimezone}
            prefillTicketNo={ticketTimeDisputePrefillTicketNo}
          />
        )}

        {effectiveView === "correction" && (
          <MobileTimeCorrectionView userName={headerName} profileId={profileId} companyId={companyId} role={role} prefillDate={correctionPrefillDate} />
        )}

        {effectiveView === "meetings" && <MobileMeetingsView />}

        {effectiveView === "coachinglog" && (
          <div className="mtech-scroll">
            <div className="p-3">
              <Suspense fallback={null}>
                <CoachingLogBoard dept={coachingLink.dept} linkedLogId={coachingLink.logId} compact />
              </Suspense>
            </div>
          </div>
        )}

        {effectiveView === "notifications" && (
          <div className="mtech-scroll">
            <div className="mtech-payroll-heading">
              <div className="mtech-payroll-name">Notifications</div>
              <div className="mtech-payroll-sub">Everything sent to you, in one place</div>
            </div>
            <NotificationCenterPanel onLinkClick={handleNotificationLink} />
          </div>
        )}

        {effectiveView === "announcements" && (
          <div className="mtech-scroll">
            <AnnouncementsPage />
          </div>
        )}

        {/* parts sub-view still reachable but not in bottom nav — redirect to tickets */}
        {effectiveView === "home" && (
          <MobileHomeView
            userName={headerName}
            role={role}
            extraRoles={extraRoles}
            uid={uid}
            profileId={profileId}
            todaysTickets={todaysTickets}
            onHoldTickets={onHoldTickets}
            onOpenTicketsTab={() => setView("tickets")}
            onOpenOnHoldTab={() => setView("onhold")}
            showClockInTeam={hasTeamUnderMe}
            clockInAllBranches={clockInAllBranches}
            onOpenClockInTeam={() => setView("clockinteam")}
            onOpenTeamAttendance={() => setView("teamattendance")}
            onOpenTeamApprovals={() => setView("teamapprovals")}
            onOpenItSupport={() => setView("itsupport")}
            onOpenPayrollDispute={() => { setPayrollDisputePrefill(null); setView("payrolldispute"); }}
            onOpenTimeOff={() => setView("timeoff")}
            onOpenExpenses={() => setView("expenses")}
            onOpenCoachingLog={() => { setCoachingLink({ dept: "tech", logId: null }); setView("coachinglog"); }}
            onOpenTicketTimeDispute={() => setView("tickettimedispute")}
            onOpenCorrection={() => { setCorrectionPrefillDate(null); setView("correction"); }}
            onFixTimeOut={(date) => { setCorrectionPrefillDate(date); setView("correction"); }}
            onOpenMeetings={() => setView("meetings")}
            onOpenTimecard={() => setView("timecard")}
            onOpenTicketAttendance={() => setView("ticketattendance")}
            showBranchReport={isBranchReportRole}
            onOpenBranchReport={() => setView("branchreport")}
            arrivedAt={arrivedAt}
            setArrivedAt={setArrivedAt}
            doneAt={doneAt}
            setDoneAt={setDoneAt}
            checkinsLoaded={checkinsLoaded}
            checkinsLoadError={checkinsLoadError && !checkinsLoaded}
            onRetryCheckins={() => { setCheckinsLoadError(false); setCheckinsReloadNonce((n) => n + 1); }}
            viewingReportName={viewingReport ? scopeTech : null}
            onExitReport={() => { setSelectedTech(null); setTab("today"); }}
            onSelfCheckedOut={() => setTraineeReviewTrigger((n) => n + 1)}
          />
        )}

        {effectiveView === "guides" && (
          <MobileGuidesView
            isManager={hasTeamUnderMe || isRealSuperAdmin}
            isSeniorBranchManager={
              isRealSuperAdmin ||
              [role, ...(extraRoles ?? [])].some((r) => String(r || "").toUpperCase() === "SENIOR_BRANCH_MANAGER")
            }
            onStart={(tour) => void runTour(tour, mobileTourOpts)}
          />
        )}

        {effectiveView === "parts" && (
          <MobileStubView
            title="Part Pickup"
            message="Part pickup workflows are being redesigned for mobile. Use the desktop site to record part pickups."
          />
        )}
      </div>

      {/* ── Persistent bottom navigation bar ──────────────────────── */}
      <BottomNav
        active={activeBottomTab}
        unreadDmCount={unreadDmCount}
        missingTimestampCount={missingTimestampTicketNos.size}
        tabs={isFrozen ? BOTTOM_TABS.filter((t) => t.id === "chat") : BOTTOM_TABS}
        onSelect={(tab) => {
          if (isFrozen) return; // account frozen — Chat is the only reachable tab
          if (tab === "tickets") setView(isSelfRole ? "tickets" : "roster");
          else if (tab === "route") setView("map");
          else setView(tab);
        }}
      />
    </div>
  );
}

// Height of the "you're offline" banner AppHeaderMobile shows above its own
// (position: fixed) header — kept as one constant since both the banner
// itself and the --mt-header-h shift that makes room for it need the exact
// same value.
const OFFLINE_BANNER_H = "28px";

// Header reference clock. Follows the server's own clock (getServerNow —
// same source that locks time-clock punches), NOT the phone's clock, so it
// stays honest even if the device date/time is changed. Synced once on
// mount and re-synced every few minutes; ticks locally in between. Shown in
// the signed-in technician's own scheduled timezone (profiles.schedule_
// timezone), matching the desktop header's CentralClock.
function MobileHeaderClock({ uid }: { uid: string | null }) {
  const [tz, setTz] = useState<ScheduleTimezone>("CST");
  const offsetRef = useRef<number | null>(null);
  const [display, setDisplay] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    getMyProfileSchedule(uid)
      .then((s) => { if (!cancelled) setTz(s.scheduleTimezone); })
      .catch(() => { /* best-effort — falls back to CST */ });
    return () => { cancelled = true; };
  }, [uid]);

  useEffect(() => {
    let cancelled = false;
    const sync = async () => {
      try {
        const serverNow = await getServerNow();
        if (!cancelled) offsetRef.current = serverNow.getTime() - Date.now();
      } catch {
        // Server unreachable — if we've never synced, fall back to the
        // device clock rather than hiding the clock entirely.
        if (offsetRef.current === null) offsetRef.current = 0;
      }
    };
    void sync();
    const tick = window.setInterval(sync, 5 * 60_000);
    return () => { cancelled = true; window.clearInterval(tick); };
  }, []);

  useEffect(() => {
    const render = () => {
      if (offsetRef.current === null) return;
      setDisplay(
        new Intl.DateTimeFormat("en-US", {
          timeZone: TIME_ZONES[tz].timeZone,
          hour: "numeric",
          minute: "2-digit",
          hour12: true,
        }).format(new Date(Date.now() + offsetRef.current))
      );
    };
    render();
    const id = window.setInterval(render, 1000);
    return () => window.clearInterval(id);
  }, [tz]);

  if (!display) return null;
  return (
    <div data-tour="m-header-clock" className="mtech-app-header-clock" title={`${TIME_ZONES[tz].label} · server time`}>
      <span className="mtech-app-header-clock-time">{display}</span>
      <span className="mtech-app-header-clock-zone">{tz}</span>
    </div>
  );
}

// ── New top header — logo left, profile bubble right ─────────────────────
function AppHeaderMobile({
  logoSrc,
  userName,
  uid,
  showBack,
  onBack,
  onOpenTimecard,
  showClockInTeam,
  onOpenClockInTeam,
  showViewAsTeam,
  onOpenViewAsTeam,
  onNotificationLink,
  onOpenNotifications,
  onOpenAnnouncements,
  onSwitchToDesktop,
  onLogout,
}: {
  logoSrc: string;
  userName: string;
  uid: string | null;
  showBack: boolean;
  onBack: () => void;
  onOpenTimecard: () => void;
  showClockInTeam: boolean;
  onOpenClockInTeam: () => void;
  /** Real (not simulated — mobile has no desktop-style role preview) SUPERADMIN/SUPERSUPERADMIN only. */
  showViewAsTeam: boolean;
  onOpenViewAsTeam: () => void;
  onNotificationLink: (linkTo: string) => void;
  onOpenNotifications: () => void;
  onOpenAnnouncements: () => void;
  onSwitchToDesktop: () => void;
  onLogout: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const isOnline = useIsOnline();
  const manualOfflineMode = useManualOfflineMode();

  // This is a browser tab, not an installed native app — a reload (pull-to-
  // refresh, browser chrome's refresh button, or the OS silently discarding
  // and reloading a backgrounded tab) throws away every bit of in-memory
  // state the moment it happens. The service worker + local caches mean the
  // app itself comes back, but anything not yet queued/saved at that exact
  // instant is gone. Warn before it happens while offline, when there's
  // nowhere for an in-flight action to actually go.
  //
  // Browsers deliberately ignore any custom message passed here (a security
  // standard since ~2016, to stop phishing pages faking "are you sure"
  // text) — event.preventDefault()/returnValue only controls WHETHER the
  // browser's own generic confirmation shows, not its wording. So this is
  // paired with a plain-language, always-visible banner (below) that says
  // the real thing, since the native dialog itself can't.
  useEffect(() => {
    if (!isOnline) {
      const handler = (e: BeforeUnloadEvent) => {
        e.preventDefault();
        e.returnValue = "";
      };
      window.addEventListener("beforeunload", handler);
      return () => window.removeEventListener("beforeunload", handler);
    }
  }, [isOnline]);

  // The offline banner below needs its own space above the app's normal
  // fixed header — but --mt-header-h drives every "sits below the header"
  // position in this file (the content area, floating badges, etc. — see
  // styles.css), not just this header's own height. Growing that one
  // variable while the banner shows, instead of hardcoding an offset here,
  // makes everything downstream shift correctly with zero other CSS
  // changes. Shrinks back the moment connectivity returns.
  useEffect(() => {
    document.documentElement.style.setProperty("--mt-header-h", isOnline ? "52px" : `calc(52px + ${OFFLINE_BANNER_H})`);
    return () => { document.documentElement.style.removeProperty("--mt-header-h"); };
  }, [isOnline]);

  // Same rule as the desktop header: "Justin Lee" -> "JL" (was "JU", the
  // first two letters of the first name); an email uses its local part.
  const initials = (() => {
    const localPart = userName.includes("@") ? userName.split("@")[0] ?? userName : userName;
    const parts = localPart.split(/[\s._-]/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return localPart.slice(0, 2).toUpperCase() || "U";
  })();
  return (
    <>
    {!isOnline && (
      // Fixed, not static — the header below is position:fixed and ignores
      // normal document flow entirely, so a plain in-flow banner placed
      // "before" it in the DOM would just render underneath it, invisible.
      // This sits above the header instead; the --mt-header-h effect above
      // is what shifts the header (and everything that positions itself
      // relative to it) down to make room, so nothing overlaps.
      <div
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 41,
          height: OFFLINE_BANNER_H,
          boxSizing: "border-box",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#292008",
          borderBottom: "1px solid rgba(251,191,36,0.35)",
          color: "#fbbf24",
          fontSize: "0.7rem",
          fontWeight: 600,
          textAlign: "center",
          padding: "0 0.75rem",
        }}
      >
        ⚠ You're offline — don't reload or pull-to-refresh, it can lose anything not yet saved
      </div>
    )}
    <header className="mtech-app-header" style={{ top: isOnline ? 0 : OFFLINE_BANNER_H }}>
      {/* Left: optional back arrow for sub-views like detail/map */}
      <div className="mtech-app-header-left">
        {showBack ? (
          <button
            className="mtech-app-header-back"
            onClick={onBack}
            type="button"
            aria-label="Back"
          >
            ‹
          </button>
        ) : (
          <img src={logoSrc} alt="AH Solutions" className="mtech-app-header-logo" />
        )}
      </div>

      {/* Center: app name wordmark, plus a small offline pill when real
          connectivity (useIsOnline, not just the queue badge) is down —
          distinct from OfflineQueueBadge below, which reflects queue
          backlog, not connectivity. */}
      <div className="mtech-app-header-title" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "0.4rem" }}>
        Admin Hub
        {!isOnline && (
          <span
            title="No connection — actions will be saved and sent once you're back online"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.2rem",
              fontSize: "0.62rem",
              fontWeight: 700,
              color: "#fbbf24",
              background: "rgba(251,191,36,0.14)",
              border: "1px solid rgba(251,191,36,0.4)",
              borderRadius: "999px",
              padding: "0.1rem 0.45rem",
            }}
          >
            <WifiOff className="h-3 w-3" />
            Offline
          </span>
        )}
      </div>

      {/* Right: reference clock + notification bell + profile bubble → logout dropdown */}
      <div className="mtech-app-header-right">
        <MobileHeaderClock uid={uid} />
        <AnnouncementsMenu onViewAll={onOpenAnnouncements} />
        <NotificationsMenu onLinkClick={onNotificationLink} onViewAll={onOpenNotifications} />
        <button
          type="button"
          className="mtech-app-profile-btn relative"
          onClick={() => setMenu((m) => !m)}
          aria-label="Account menu"
        >
          {initials}
          <LocationSharingBadge />
          <OfflineQueueBadge />
        </button>
        {menu && (
          <>
            <div className="mtech-menu-overlay" onClick={() => setMenu(false)} />
            <div className="mtech-app-profile-menu">
              <div className="mtech-app-profile-name">{userName}</div>
              <div className="mtech-app-profile-divider" />
              <button
                type="button"
                className="mtech-app-profile-timecard"
                onClick={() => { setMenu(false); onOpenTimecard(); }}
              >
                🕐 Timecard
              </button>
              {showClockInTeam && (
                <button
                  type="button"
                  className="mtech-app-profile-timecard"
                  onClick={() => { setMenu(false); onOpenClockInTeam(); }}
                >
                  👥 Clock In Team
                </button>
              )}
              {showViewAsTeam && (
                <button
                  type="button"
                  className="mtech-app-profile-timecard"
                  title="Super Admin only — preview a specific manager's team screens read-only, to verify their scoping is correct"
                  onClick={() => { setMenu(false); onOpenViewAsTeam(); }}
                >
                  🔎 View as Manager
                </button>
              )}
              <button
                type="button"
                className="mtech-app-profile-timecard"
                onClick={() => { setMenu(false); onSwitchToDesktop(); }}
              >
                🖥️ Desktop Site
              </button>
              {import.meta.env.DEV && (
                <button
                  type="button"
                  className="mtech-app-profile-timecard"
                  title="Testing only — genuinely blocks every write (comments, timecard, on-site check-in, visit saves) instead of attempting the real network call, so the offline queue path can be verified on a real connection"
                  onClick={() => setManualOfflineMode(!manualOfflineMode)}
                >
                  {manualOfflineMode ? "✅ Offline Mode (Simulated — On)" : "📵 Offline Mode (Testing)"}
                </button>
              )}
              <button
                type="button"
                className="mtech-app-profile-logout"
                onClick={() => { setMenu(false); onLogout(); }}
              >
                🚪 Sign out
              </button>
            </div>
          </>
        )}
      </div>
    </header>
    </>
  );
}

// ── Persistent bottom navigation bar ────────────────────────────────────
type BottomTab = "home" | "tickets" | "route" | "chat" | "onhold" | "payroll" | "guides";
const BOTTOM_TABS: Array<{ id: BottomTab; label: string; icon: React.ReactNode }> = [
  { id: "home",    label: "Home",      icon: <Home        className="mtech-bottom-tab-svg" /> },
  { id: "tickets", label: "Tickets",   icon: <TicketIcon  className="mtech-bottom-tab-svg" /> },
  { id: "route",   label: "Route",     icon: <MapPin      className="mtech-bottom-tab-svg" /> },
  { id: "chat",    label: "Chat",      icon: <MessageCircle className="mtech-bottom-tab-svg" /> },
  { id: "onhold",  label: "On Hold",   icon: <PauseCircle className="mtech-bottom-tab-svg" /> },
  { id: "payroll", label: "Payroll",   icon: <DollarSign  className="mtech-bottom-tab-svg" /> },
  { id: "guides",  label: "Guides",    icon: <Compass     className="mtech-bottom-tab-svg" /> },
];

function BottomNav({
  active,
  unreadDmCount,
  missingTimestampCount,
  onSelect,
  tabs = BOTTOM_TABS,
}: {
  active: BottomTab;
  unreadDmCount: number;
  /** Tickets flagged CL-Ready to Complete with no Work Start/Work Done recorded (this technician's own, last 14 days — same scope as the Done tab's badge). */
  missingTimestampCount: number;
  onSelect: (tab: BottomTab) => void;
  /** Frozen accounts get a Chat-only bar — see isFrozen handling in MobileTechApp. */
  tabs?: typeof BOTTOM_TABS;
}) {
  return (
    <nav data-tour="m-nav" className="mtech-bottom-nav" aria-label="Main navigation">
      {tabs.map((tab) => {
        const badgeCount = tab.id === "chat" ? unreadDmCount : tab.id === "tickets" ? missingTimestampCount : 0;
        return (
        <button
          key={tab.id}
          type="button"
          data-tour={`m-nav-${tab.id}`}
          className={`mtech-bottom-tab${active === tab.id ? " mtech-bottom-tab-active" : ""}`}
          onClick={() => onSelect(tab.id)}
          aria-label={badgeCount > 0 ? `${tab.label}, ${badgeCount} ${tab.id === "chat" ? "unread" : "missing timestamp"}` : tab.label}
          aria-current={active === tab.id ? "page" : undefined}
        >
          <span className="mtech-bottom-tab-icon">
            {tab.icon}
            {badgeCount > 0 && (
              <span className="mtech-bottom-tab-badge">{badgeCount > 9 ? "9+" : badgeCount}</span>
            )}
          </span>
          <span className="mtech-bottom-tab-label">{tab.label}</span>
        </button>
        );
      })}
    </nav>
  );
}

function RosterView({
  roster,
  onSelect,
  ownName,
}: {
  roster: Array<{ name: string; branch: string }>;
  onSelect: (tech: string) => void;
  /** Set for a self-role lead: renders a "back to my own day" row and
   * labels the list as their team; picking it calls onSelect(ownName). */
  ownName?: string;
}) {
  return (
    <div className="mtech-scroll">
      {ownName && (
        <>
          <button
            className="mtech-roster-card mtech-roster-card--self"
            onClick={() => onSelect(ownName)}
            type="button"
          >
            <div className="mtech-roster-info">
              <span className="mtech-roster-role">Back to</span>
              <span className="mtech-roster-name">My own day</span>
            </div>
            <span className="mtech-roster-chev">‹</span>
          </button>
          <div className="mtech-roster-heading">My team</div>
        </>
      )}
      {roster.length === 0 && (
        <div className="mtech-empty">{ownName ? "No technicians report to you." : "No technicians in your locations."}</div>
      )}
      {roster.map((tech) => (
        <button
          key={tech.name}
          className="mtech-roster-card"
          onClick={() => onSelect(tech.name)}
          type="button"
        >
          <div className="mtech-roster-info">
            <span className="mtech-roster-role">Technician{tech.branch ? ` · ${tech.branch}` : ""}</span>
            <span className="mtech-roster-name">{tech.name}</span>
          </div>
          <span className="mtech-roster-chev">›</span>
        </button>
      ))}
    </div>
  );
}

function TicketsView({
  loading,
  searchLoading,
  tickets,
  tab,
  setTab,
  search,
  setSearch,
  onOpen,
  techLabel,
  disputedTimeByTicketNo,
  missingTimestampTicketNos,
  arrivedAt,
  setArrivedAt,
  doneAt,
  setDoneAt,
  role,
  profileId,
  userName,
  checkinsLoaded,
  onDispute,
  isSelfRole,
  roster,
  onSelectTech,
  viewingReport,
  onOpenTeam,
  onBackToOwn,
}: {
  loading: boolean;
  /** True while the Search tab's company-wide ticket fetch is in flight (separate from `loading`, which only covers the initial name/branch-scoped load). */
  searchLoading: boolean;
  tickets: Ticket[];
  tab: "today" | "todo" | "done" | "search";
  setTab: (t: "today" | "todo" | "done" | "search") => void;
  search: string;
  setSearch: (s: string) => void;
  onOpen: (t: Ticket) => void;
  techLabel: string;
  disputedTimeByTicketNo: Map<string, { time: string; status: "pending" | "approved" }>;
  /** Ticket numbers marked "CL-Ready to Complete" with neither Work Start nor Work Done ever stamped — flagged red/amber in the list below. */
  missingTimestampTicketNos: Set<string>;
  /** Same live On-Site Check-In state HomeOnSiteCard tracks — shown per-ticket below so a Work Start/Done tap on Home is visible here too, and on the
   *  "Today" tab a real Work Start/manual-override/Reschedule row is offered right on the card (see useOnSiteCheckIn/CheckInActionRow) so a technician
   *  never has to leave this list to check in. */
  arrivedAt: Record<string, string>;
  setArrivedAt: Dispatch<SetStateAction<Record<string, string>>>;
  doneAt: Record<string, string>;
  setDoneAt: Dispatch<SetStateAction<Record<string, string>>>;
  role: string | null;
  profileId: string | null;
  userName: string;
  checkinsLoaded: boolean;
  /** Opens Ticket Time Dispute pre-selected to this ticket — offered on a missing-timestamp card so filing one doesn't need a trip through the dropdown. */
  onDispute: (ticketNo: string) => void;
  /** Techs only ever see their own tickets — no picker for them, same plain label as before. */
  isSelfRole: boolean;
  /** Branch Manager and above: already scoped to their own allowed locations
   *  (Admin/SuperAdmin see everyone — allowedLocations is null for them).
   *  Same roster RosterView uses, so switching technicians here and via
   *  that screen always offer the identical set. */
  roster: Array<{ name: string; branch: string }>;
  onSelectTech: (name: string) => void;
  /** Self-role lead currently drilled into one of their reports. */
  viewingReport: boolean;
  /** Self-role lead with ≥1 direct report: open the "my team" roster. */
  onOpenTeam: () => void;
  /** Clear the report scope, back to the lead's own tickets. */
  onBackToOwn: () => void;
}) {
  const today = new Date().toLocaleDateString("en-US");
  const isLead = isSelfRole && roster.length > 0;
  // Work Start/manual-override/Reschedule row on each "Today" card (see
  // CheckInActionRow below) — only meaningful for that one tab, but hooks
  // can't be called conditionally, so an empty ticket list on every other
  // tab makes this a no-op (no geocoding/GPS work) without violating the
  // Rules of Hooks.
  const checkIn = useOnSiteCheckIn(
    tab === "today" ? tickets : [],
    userName, role, profileId, arrivedAt, setArrivedAt, doneAt, setDoneAt, checkinsLoaded,
  );
  return (
    <>
      <div className="mtech-subbar">
        {isSelfRole ? (
          !isLead ? (
            <span className="mtech-date">{techLabel ? techLabel : today}</span>
          ) : viewingReport ? (
            <button type="button" className="mtech-date mtech-date-btn" onClick={onBackToOwn}>
              {techLabel}
              <span className="mtech-date-tag">‹ my day</span>
            </button>
          ) : (
            <button type="button" className="mtech-date mtech-date-btn" onClick={onOpenTeam}>
              {techLabel || today}
              <span className="mtech-date-tag">my team ({roster.length}) ▾</span>
            </button>
          )
        ) : (
          <select
            className="mtech-date"
            value={techLabel}
            onChange={(e) => onSelectTech(e.target.value)}
            aria-label="Technician"
          >
            {!roster.some((r) => r.name === techLabel) && techLabel && (
              <option value={techLabel}>{techLabel}</option>
            )}
            {roster.map((r) => (
              <option key={r.name} value={r.name}>
                {r.name}{r.branch ? ` · ${r.branch}` : ""}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="mtech-tabs">
        <button className={tab === "today" ? "active" : ""} onClick={() => setTab("today")} type="button">
          Today
        </button>
        <button className={tab === "todo" ? "active" : ""} onClick={() => setTab("todo")} type="button">
          To Do
        </button>
        <button className={tab === "done" ? "active" : ""} onClick={() => setTab("done")} type="button" style={{ position: "relative" }}>
          Done
          {missingTimestampTicketNos.size > 0 && (
            <span
              style={{
                position: "absolute",
                top: "0.15rem",
                right: "0.15rem",
                minWidth: "1.1rem",
                height: "1.1rem",
                padding: "0 0.25rem",
                borderRadius: "999px",
                background: "#dc2626",
                color: "#fff",
                fontSize: "0.62rem",
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                lineHeight: 1,
              }}
            >
              {missingTimestampTicketNos.size > 9 ? "9+" : missingTimestampTicketNos.size}
            </span>
          )}
        </button>
        <button className={tab === "search" ? "active" : ""} onClick={() => setTab("search")} type="button">
          Search
        </button>
      </div>

      {tab === "search" && (
        <div className="mtech-searchbar">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ticket, customer, city..."
          />
          {searchLoading && <div className="mtech-empty" style={{ padding: "0.5rem 0.25rem" }}>Loading all company tickets…</div>}
        </div>
      )}

      <div className="mtech-scroll">
        {loading && <div className="mtech-empty">Loading tickets…</div>}
        {!loading && tickets.length === 0 && <div className="mtech-empty">No tickets here.</div>}
        {!loading &&
          tickets.map((t, i) => {
            const isMissingTimestamp = missingTimestampTicketNos.has(t.ticketNo);
            // Only meaningful on the Today tab — checkIn is a no-op (empty
            // ticket list) on every other tab, see the useOnSiteCheckIn call
            // above, so this is always undefined there too.
            const reschedule = tab === "today" ? checkIn.reschedulesByTicketNo.get(`${t.ticketNo}|${t.schedule}`) : undefined;
            return (
            <div key={t.ticketNo} className="mtech-ticket-card-group">
            <button
              className="mtech-ticket-card"
              onClick={() => onOpen(t)}
              type="button"
              style={isMissingTimestamp ? { border: "1px solid rgba(234,88,12,0.55)", background: "rgba(234,88,12,0.08)" } : undefined}
            >
              {/* Left accent strip with tone color */}
              <div className={`mtech-ticket-accent ${statusTone(t.status)}`} />
              {/* Card body */}
              <div className="mtech-ticket-body">
                <div className="mtech-ticket-row-top">
                  <span className="mtech-ticket-no">
                    {t.ticketNo}
                    {t.schedulePeriod && <span className="mtech-ticket-sched-time">{t.schedulePeriod}</span>}
                  </span>
                  <span className={`mtech-ticket-tone-badge ${statusTone(t.status)}`}>
                    {openDays(t)}d
                  </span>
                </div>
                <div className="mtech-ticket-customer">{t.customer || "—"}</div>
                <div className="mtech-ticket-meta-row">
                  <span className="mtech-ticket-meta-chip">{resolveLocation(t)}</span>
                  {t.warranty && <span className="mtech-ticket-meta-chip">{t.warranty}</span>}
                  {t.city && <span className="mtech-ticket-meta-chip">{t.city}</span>}
                </div>
                <div className="mtech-ticket-status-line">{t.status}</div>
                {t.schedule && (
                  <div className="mtech-ticket-sched">
                    {t.schedule}
                    {t.model ? ` · ${t.model}` : ""}
                  </div>
                )}
                {reschedule && (
                  <div
                    style={{
                      marginTop: "0.35rem",
                      padding: "0.35rem 0.5rem",
                      borderRadius: "6px",
                      background: "rgba(56,189,248,0.12)",
                      border: "1px solid rgba(56,189,248,0.35)",
                    }}
                  >
                    <span style={{ fontSize: "0.66rem", fontWeight: 700, color: "#38bdf8", textTransform: "uppercase", letterSpacing: "0.03em" }}>
                      Rescheduled
                    </span>
                    <div style={{ fontSize: "0.72rem", color: "#e2e8f0", marginTop: "0.1rem" }}>{reschedule.reason}</div>
                  </div>
                )}
                {isMissingTimestamp && (
                  <div
                    style={{
                      marginTop: "0.35rem",
                      padding: "0.35rem 0.5rem",
                      borderRadius: "6px",
                      background: "rgba(234,88,12,0.14)",
                      border: "1px solid rgba(234,88,12,0.4)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                    }}
                  >
                    <span style={{ fontSize: "0.66rem", fontWeight: 700, color: "#ea580c", textTransform: "uppercase", letterSpacing: "0.03em" }}>
                      ⚠ No Work Start/Work Done Recorded
                    </span>
                    {/* A <span> here, not a nested <button> — this whole card is already a <button>. */}
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => { e.stopPropagation(); onDispute(t.ticketNo); }}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.stopPropagation(); e.preventDefault(); onDispute(t.ticketNo); } }}
                      style={{
                        fontSize: "0.66rem",
                        fontWeight: 700,
                        color: "#fff",
                        background: "#ea580c",
                        padding: "0.25rem 0.55rem",
                        borderRadius: "999px",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Dispute
                    </span>
                  </div>
                )}
                {(arrivedAt[t.ticketNo] || doneAt[t.ticketNo]) && (
                  <div
                    style={{
                      marginTop: "0.35rem",
                      padding: "0.35rem 0.5rem",
                      borderRadius: "6px",
                      background: "rgba(22,163,74,0.1)",
                      border: "1px solid rgba(22,163,74,0.3)",
                      display: "flex",
                      gap: "0.75rem",
                    }}
                  >
                    <span style={{ fontSize: "0.72rem", color: "#e2e8f0" }}>
                      <span style={{ color: "#4ade80", fontWeight: 700 }}>Work Start:</span> {arrivedAt[t.ticketNo] || "—"}
                    </span>
                    <span style={{ fontSize: "0.72rem", color: "#e2e8f0" }}>
                      <span style={{ color: "#4ade80", fontWeight: 700 }}>Work Done:</span> {doneAt[t.ticketNo] || "—"}
                    </span>
                  </div>
                )}
                {disputedTimeByTicketNo.has(t.ticketNo) && (() => {
                  const dispute = disputedTimeByTicketNo.get(t.ticketNo)!;
                  const isPending = dispute.status === "pending";
                  const accent = isPending ? "#ca8a04" : "#16a34a";
                  return (
                    <div
                      style={{
                        marginTop: "0.35rem",
                        padding: "0.35rem 0.5rem",
                        borderRadius: "6px",
                        background: isPending ? "rgba(202,138,4,0.12)" : "rgba(22,163,74,0.12)",
                        border: `1px solid ${isPending ? "rgba(202,138,4,0.35)" : "rgba(22,163,74,0.35)"}`,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.4rem" }}>
                        <span style={{ fontSize: "0.66rem", fontWeight: 700, color: accent, textTransform: "uppercase", letterSpacing: "0.03em" }}>
                          Disputed Time
                        </span>
                        <span style={{ fontSize: "0.62rem", fontWeight: 700, color: accent, textTransform: "uppercase", letterSpacing: "0.03em" }}>
                          {isPending ? "In Progress" : "Completed"}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#e2e8f0", marginTop: "0.1rem" }}>
                        {dispute.time}
                      </div>
                    </div>
                  );
                })()}
              </div>
              <span className="mtech-ticket-chev-icon">
                <ChevronRight className="h-4 w-4" />
              </span>
            </button>
            {tab === "today" && (
              <div className="mtech-ticket-card-checkin">
                <CheckInActionRow t={t} checkIn={checkIn} uniform />
              </div>
            )}
            </div>
            );
          })}
      </div>
    </>
  );
}

// Replaces the old "Tech Sheets" bottom-nav stub. Three sub-tabs, same card
// markup as TicketsView's ticket cards but no To Do/Done/Search split since
// each sub-tab here is already its own purpose-scoped list:
//   - On Hold: every ticket currently excluded from payroll.
//   - Updated: tickets released from a hold in the last 14 days — lets a
//     tech confirm what actually cleared after they uploaded photos.
//   - Dispute: released tickets whose payroll period was already generated
//     BEFORE the release — the tech got shorted for it in a run that's
//     already gone out, so it needs a manual Payroll Dispute, not just
//     waiting on the next run. Technician-only; empty for anyone else.
function MobileOnHoldTicketsView({
  onHoldTickets,
  updatedTickets,
  disputeEligibleTickets,
  disputePeriodByTicketNo,
  disputedTicketNos,
  onDispute,
  loading,
  onOpen,
}: {
  onHoldTickets: Ticket[];
  updatedTickets: Ticket[];
  disputeEligibleTickets: Ticket[];
  disputePeriodByTicketNo: Map<string, { label: string; periodStart: string; periodEnd: string }>;
  /** Ticket numbers that already have a payroll dispute on file — the
   *  Dispute tab's button flattens to "Submitted" for these instead of
   *  allowing a second filing. */
  disputedTicketNos: Set<string>;
  /** Opens the Payroll Dispute form with this ticket locked in — only
   *  called from the Dispute tab's own button, never by tapping the card. */
  onDispute: (t: Ticket) => void;
  loading: boolean;
  onOpen: (t: Ticket) => void;
}) {
  const [subTab, setSubTab] = useState<"hold" | "updated" | "dispute">("hold");
  const tickets = subTab === "hold" ? onHoldTickets : subTab === "updated" ? updatedTickets : disputeEligibleTickets;
  return (
    <>
      <div className="mtech-subbar">
        <span className="mtech-date">On Hold Tickets</span>
      </div>

      <div className="mtech-tabs">
        <button className={subTab === "hold" ? "active" : ""} onClick={() => setSubTab("hold")} type="button">
          On Hold{onHoldTickets.length > 0 ? ` (${onHoldTickets.length})` : ""}
        </button>
        <button className={subTab === "updated" ? "active" : ""} onClick={() => setSubTab("updated")} type="button">
          Updated{updatedTickets.length > 0 ? ` (${updatedTickets.length})` : ""}
        </button>
        <button className={subTab === "dispute" ? "active" : ""} onClick={() => setSubTab("dispute")} type="button">
          Dispute{disputeEligibleTickets.length > 0 ? ` (${disputeEligibleTickets.length})` : ""}
        </button>
      </div>

      <div className="mtech-scroll">
        {loading && <div className="mtech-empty">Loading tickets…</div>}
        {!loading && tickets.length === 0 && (
          <div className="mtech-empty">
            {subTab === "hold"
              ? "No tickets on hold right now."
              : subTab === "updated"
              ? "No tickets released from hold in the last 14 days."
              : "No released tickets to check — nothing was released after its pay period already ran."}
          </div>
        )}
        {!loading &&
          tickets.map((t) => {
            const alreadyDisputed = disputedTicketNos.has(t.ticketNo);
            return (
            <div
              key={t.ticketNo}
              className="mtech-ticket-card"
              onClick={() => onOpen(t)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(t); } }}
              role="button"
              tabIndex={0}
            >
              <div className={`mtech-ticket-accent ${statusTone(t.status)}`} />
              <div className="mtech-ticket-body">
                <div className="mtech-ticket-row-top">
                  <span className="mtech-ticket-no">{t.ticketNo}</span>
                  <span className={`mtech-ticket-tone-badge ${statusTone(t.status)}`}>
                    {openDays(t)}d
                  </span>
                </div>
                <div className="mtech-ticket-customer">{t.customer || "—"}</div>
                <div className="mtech-ticket-meta-row">
                  <span className="mtech-ticket-meta-chip">{resolveLocation(t)}</span>
                  {t.warranty && <span className="mtech-ticket-meta-chip">{t.warranty}</span>}
                  {t.city && <span className="mtech-ticket-meta-chip">{t.city}</span>}
                </div>
                <div className="mtech-ticket-status-line">{t.status}</div>
                {subTab === "dispute" && disputePeriodByTicketNo.has(t.ticketNo) && (
                  <>
                    {/* Not "missed": AHS can't see pay that came from ER, so the tech checks the paystub first. */}
                    <div className="mtech-ticket-sched" style={{ color: "#fcd34d" }}>
                      Released after payroll ran: {disputePeriodByTicketNo.get(t.ticketNo)?.label}
                    </div>
                    <div className="mtech-ticket-sched" style={{ color: "#94a3b8", fontSize: "0.75rem" }}>
                      Check your paystub first. If this ticket isn't on it, file a dispute.
                    </div>
                  </>
                )}
                {t.schedule && (
                  <div className="mtech-ticket-sched">
                    {t.schedule}
                    {t.model ? ` · ${t.model}` : ""}
                  </div>
                )}
                {subTab === "dispute" && (
                  <button
                    type="button"
                    disabled={alreadyDisputed}
                    onClick={(e) => { e.stopPropagation(); if (!alreadyDisputed) onDispute(t); }}
                    style={{
                      marginTop: "0.5rem",
                      padding: "0.35rem 0.9rem",
                      borderRadius: "8px",
                      border: alreadyDisputed ? "1px solid rgba(148,163,184,0.3)" : "1px solid rgba(96,165,250,0.5)",
                      background: alreadyDisputed ? "rgba(100,116,139,0.15)" : "rgba(59,130,246,0.15)",
                      color: alreadyDisputed ? "#94a3b8" : "#93c5fd",
                      fontWeight: 700,
                      fontSize: "0.8rem",
                      cursor: alreadyDisputed ? "default" : "pointer",
                    }}
                  >
                    {alreadyDisputed ? "Submitted" : "Dispute"}
                  </button>
                )}
              </div>
              <span className="mtech-ticket-chev-icon">
                <ChevronRight className="h-4 w-4" />
              </span>
            </div>
            );
          })}
      </div>
    </>
  );
}

function RouteMapView({
  tickets,
  onBackToTickets,
  myProfileId,
  myBranch,
}: {
  tickets: Ticket[];
  onBackToTickets: () => void;
  myProfileId: string | null;
  myBranch: string;
}) {
  const mapEl = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const dirRendererRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);

  // Company-wide map provider (see migration 0050) — set from /m/admin.
  const [mapProvider, setMapProvider] = useState<MapProvider | null>(null);
  useEffect(() => {
    let cancelled = false;
    getCompanyMapProvider().then((p) => { if (!cancelled) setMapProvider(p); });
    return () => { cancelled = true; };
  }, []);
  const leafletMapRef = useRef<Leaflet.Map | null>(null);
  const leafletMarkersRef = useRef<Leaflet.Marker[]>([]);
  const leafletRouteLineRef = useRef<Leaflet.Layer | null>(null);
  const [L, setL] = useState<typeof Leaflet | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const [error, setError] = useState<string | null>(null);
  // Live GPS, when we have it — wins over the branch fallback below since
  // it's the most accurate "where they actually are" once the day's
  // underway. `origin` itself (derived further down, once effectiveBranch
  // exists) falls back to the branch office point whenever this is null.
  const [gpsOrigin, setGpsOrigin] = useState<{ lat: number; lng: number } | null>(null);

  // Which day's stops to show — defaults to today, shiftable via the
  // prev/next buttons next to the date label so a tech can preview
  // tomorrow's route or glance back at yesterday's.
  const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const [selectedDateIso, setSelectedDateIso] = useState(() => isoDate(new Date()));
  const shiftSelectedDate = (days: number) => {
    setSelectedDateIso((prev) => {
      const d = new Date(`${prev}T00:00:00`);
      d.setDate(d.getDate() + days);
      return isoDate(d);
    });
  };

  // Flash Tech — if this technician has a trip covering the selected day,
  // that trip's destination branch becomes their "starting point before the
  // day starts" instead of their normal assigned branch (see the origin
  // fallback below); reverts on its own once the trip's date range ends.
  const [flashTechTrips, setFlashTechTrips] = useState<FlashTechTrip[]>([]);
  useEffect(() => {
    if (!myProfileId) return;
    let cancelled = false;
    getCompanyFlashTechTrips()
      .then((trips) => {
        if (cancelled) return;
        const mine = trips.filter((t) => t.technicianProfileId === myProfileId);
        setFlashTechTrips(import.meta.env.DEV ? [...mine, buildDevTestFlashTechTrip(myProfileId)] : mine);
      })
      .catch((err) => console.error("RouteMapView: failed to load Flash Tech trips", err));
    return () => { cancelled = true; };
  }, [myProfileId]);
  // Dev-only override — flips the effective branch to a Flash Tech
  // destination regardless of the selected date/whether a real trip covers
  // it, so the origin swap can be tested without navigating dates. Local
  // only, never shipped (see the Dev button in the JSX below).
  const [devSimulateFlashTech, setDevSimulateFlashTech] = useState(false);
  const effectiveBranch = useMemo(() => {
    if (import.meta.env.DEV && devSimulateFlashTech) return "Columbus";
    const activeTrip = flashTechTrips.find((t) => t.startDate <= selectedDateIso && selectedDateIso <= t.endDate);
    return activeTrip?.destinationLocation || myBranch;
  }, [flashTechTrips, selectedDateIso, myBranch, devSimulateFlashTech]);
  // The route's actual starting point: live GPS whenever we have it, else
  // the effective branch office point (which already accounts for an
  // active Flash Tech trip on the selected day).
  const origin = useMemo(() => gpsOrigin ?? getOfficeCoordinates(effectiveBranch), [gpsOrigin, effectiveBranch]);

  const dailyTickets = useMemo(() => {
    return tickets.filter((t) => {
      const rawDate = String(t.schedule || (t as any).schedule_date || "").trim();
      if (!rawDate) return false;
      if (rawDate.startsWith(selectedDateIso)) return true;
      const usMatch = rawDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
      if (usMatch) {
        const yy = usMatch[3].length === 2 ? `20${usMatch[3]}` : usMatch[3];
        const iso = `${yy}-${usMatch[1].padStart(2, "0")}-${usMatch[2].padStart(2, "0")}`;
        return iso === selectedDateIso;
      }
      return false;
    });
  }, [tickets, selectedDateIso]);

  const [stops, setStops] = useState<Array<{ ticket: Ticket; pos: { lat: number; lng: number } }>>([]);
  const [legs, setLegs] = useState<
    Array<{ ticketNo: string; customer: string; address: string; distance: string; duration: string; pos: { lat: number; lng: number } }>
  >([]);
  const [routing, setRouting] = useState(true);
  // Toggle a full-screen mode where the directions list, top bar, and
  // Start Navigation button are hidden so only the map + its zoom/pan
  // controls are visible. Handy for eyeballing pin positions or showing
  // the route to a customer without the surrounding chrome.
  const [expanded, setExpanded] = useState(false);
  // When the map container resizes (expand toggle) tell the map engine to
  // recompute so the tiles fill the new dimensions and the route stays
  // centered.
  useEffect(() => {
    if (!mapProvider) return;
    // Give the DOM a beat to flip classes / re-layout before recalculating.
    const t = window.setTimeout(() => {
      try {
        if (mapProvider === "google") {
          const map = mapRef.current;
          const maps = (window as any).google?.maps;
          if (!map || !maps) return;
          maps.event.trigger(map, "resize");
          if (stops.length > 0) {
            const bounds = new maps.LatLngBounds();
            for (const s of stops) bounds.extend(s.pos);
            if (origin) bounds.extend(origin);
            map.fitBounds(bounds, 40);
          }
        } else {
          const map = leafletMapRef.current;
          if (!map || !L) return;
          map.invalidateSize();
          if (stops.length > 0) {
            const points = stops.map((s) => [s.pos.lat, s.pos.lng] as [number, number]);
            if (origin) points.push([origin.lat, origin.lng]);
            map.fitBounds(L.latLngBounds(points), { padding: [40, 40] });
          }
        }
      } catch (err) {
        console.warn("map resize skipped", err);
      }
    }, 120);
    return () => window.clearTimeout(t);
  }, [expanded, stops, origin, mapProvider, L]);

  // Try to get the technician's current location for the route origin — if
  // it's denied/unavailable, `origin` above already falls back to the
  // branch office point on its own, no extra handling needed here.
  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (p) => setGpsOrigin({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => {
        /* denied/unavailable — origin already falls back to the branch point */
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

  // Instantiate the Google map once Google is the active provider.
  useEffect(() => {
    if (mapProvider !== "google") return;
    let cancelled = false;
    loadGoogleMapsScript()
      .then(() => {
        if (cancelled || !mapEl.current) return;
        const g = (window as any).google;
        if (!g?.maps) return;
        if (!mapRef.current) {
          mapRef.current = new g.maps.Map(mapEl.current, {
            zoom: 9,
            center: { lat: 39.5, lng: -98.35 },
            disableDefaultUI: true,
            zoomControl: true,
            gestureHandling: "greedy",
          });
          dirRendererRef.current = new g.maps.DirectionsRenderer({
            map: mapRef.current,
            suppressMarkers: true,
            polylineOptions: { strokeColor: "#5b7eff", strokeWeight: 5 },
          });
        }
        setMapReady(true);
      })
      .catch(() => { if (!cancelled) setError("Google Maps failed to load."); });
    return () => {
      cancelled = true;
      mapRef.current = null;
      dirRendererRef.current = null;
      setMapReady(false);
    };
  }, [mapProvider]);

  // Load the Leaflet module (client-only) once it's the active provider.
  useEffect(() => {
    if (mapProvider !== "leaflet" || L) return;
    let cancelled = false;
    getLeaflet().then((mod) => { if (!cancelled) setL(mod); });
    return () => { cancelled = true; };
  }, [mapProvider, L]);

  // Instantiate the Leaflet map once Leaflet is the active provider.
  useEffect(() => {
    if (mapProvider !== "leaflet" || !L || !mapEl.current) return;
    const container = mapEl.current;
    const map = L.map(container, { zoom: 9, center: [39.5, -98.35], zoomControl: true });
    L.tileLayer(OSM_TILE_URL, { attribution: OSM_ATTRIBUTION, maxZoom: 19 }).addTo(map);
    leafletMapRef.current = map;
    const detachResizeFix = attachLeafletResizeFix(map, container);
    setMapReady(true);
    return () => {
      detachResizeFix();
      map.remove();
      leafletMapRef.current = null;
      leafletRouteLineRef.current = null;
      setMapReady(false);
    };
  }, [mapProvider, L]);

  // Geocode stops + build the route once the map is ready. Google mode uses
  // real turn-by-turn driving directions (DirectionsService); Leaflet mode
  // uses Geoapify's Routing API (same key as geocoding) for real driving
  // distance/routes too — only falls back to a straight line if that
  // routing call itself fails.
  useEffect(() => {
    if (!mapProvider) return;
    const activeMap = mapProvider === "google" ? mapRef.current : leafletMapRef.current;
    if (!activeMap) return;
    if (mapProvider === "leaflet" && !L) return;
    let cancelled = false;

    const buildRoute = async () => {
      setRouting(true);
      setError(null);
      const geocode = makeGeocoder(mapProvider);

      // Geocode each ticket stop in ticket order.
      const resolved: Array<{ ticket: Ticket; pos: { lat: number; lng: number } }> = [];
      for (const t of dailyTickets) {
        const addr = fmtAddress(t) || t.city || t.location;
        if (!addr) continue;
        const pos = await geocode(addr);
        if (cancelled) return;
        if (pos) resolved.push({ ticket: t, pos });
      }
      setStops(resolved);

      // Place Work-Planner-style badge markers (rounded box + pointer, white
      // border, technician initials + stop number) for each stop.
      markersRef.current.forEach((m) => m.setMap(null));
      markersRef.current = [];
      leafletMarkersRef.current.forEach((m) => m.remove());
      leafletMarkersRef.current = [];
      const badgeColors = ["#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899"];
      resolved.forEach((s, i) => {
        const initials = getInitials(s.ticket.technician);
        const label = `${initials}${i + 1}`;
        const color = badgeColors[i % badgeColors.length];
        const title = `${s.ticket.ticketNo} - ${s.ticket.customer}`;
        if (mapProvider === "google") {
          const g = (window as any).google;
          const svgMarker = {
            path: "M2 2 L38 2 Q40 2 40 4 L40 16 Q40 18 38 18 L22 18 L20 22 L18 18 L2 18 Q0 18 0 16 L0 4 Q0 2 2 2 Z",
            fillColor: color,
            fillOpacity: 1,
            strokeColor: "#ffffff",
            strokeWeight: 2,
            scale: 1.8,
            anchor: new g.maps.Point(20, 22),
            labelOrigin: new g.maps.Point(20, 10),
          };
          const marker = new g.maps.Marker({
            map: mapRef.current,
            position: s.pos,
            title,
            icon: svgMarker,
            label: { text: label, color: "#ffffff", fontSize: "13px", fontWeight: "bold" },
          });
          markersRef.current.push(marker);
        } else {
          const marker = L!.marker([s.pos.lat, s.pos.lng], {
            icon: createBadgeDivIcon(
              L!,
              `<div style="background:${color};color:#fff;font-size:13px;font-weight:bold;border:2px solid #fff;border-radius:6px;padding:2px 6px;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,0.4);">${label}</div>`,
              { className: "mtech-stop-marker", anchor: "bottom" },
            ),
            title,
          }).addTo(activeMap as Leaflet.Map);
          leafletMarkersRef.current.push(marker);
        }
      });

      if (resolved.length === 0) {
        setRouting(false);
        setError("No mappable stops for these tickets.");
        return;
      }

      // origin = device location (or first stop); destination = last stop;
      // the middle stops become ordered waypoints.
      const start = origin || resolved[0].pos;
      const points = origin ? resolved : resolved.slice(1);
      if (points.length === 0) {
        if (mapProvider === "google") {
          mapRef.current.setCenter(resolved[0].pos);
          mapRef.current.setZoom(13);
        } else {
          (activeMap as Leaflet.Map).setView([resolved[0].pos.lat, resolved[0].pos.lng], 13);
        }
        setLegs([
          {
            ticketNo: resolved[0].ticket.ticketNo,
            customer: resolved[0].ticket.customer || "",
            address: fmtAddress(resolved[0].ticket),
            distance: "",
            duration: "",
            pos: resolved[0].pos,
          },
        ]);
        setRouting(false);
        return;
      }

      const destination = points[points.length - 1].pos;

      if (mapProvider === "google") {
        const g = (window as any).google;
        const waypoints = points.slice(0, -1).map((p) => ({ location: p.pos, stopover: true }));
        const ds = new g.maps.DirectionsService();
        ds.route(
          {
            origin: start,
            destination,
            waypoints,
            optimizeWaypoints: false,
            travelMode: g.maps.TravelMode.DRIVING,
          },
          (result: any, status: string) => {
            if (cancelled) return;
            if (status === "OK" && result) {
              dirRendererRef.current.setDirections(result);
              const route = result.routes[0];
              const legInfo = route.legs.map((leg: any, i: number) => {
                const t = points[i]?.ticket;
                return {
                  ticketNo: t?.ticketNo || "",
                  customer: t?.customer || "",
                  address: leg.end_address || "",
                  distance: leg.distance?.text || "",
                  duration: leg.duration?.text || "",
                  pos: points[i]?.pos,
                };
              });
              setLegs(legInfo);
            } else {
              setError("Could not build a driving route. Showing stops only.");
              const bounds = new g.maps.LatLngBounds();
              resolved.forEach((s) => bounds.extend(s.pos));
              mapRef.current.fitBounds(bounds);
            }
            setRouting(false);
          }
        );
      } else {
        // Real driving route via Geoapify's Routing API (Leaflet-mode
        // equivalent of Google's DirectionsService) — falls back to a
        // straight line only if the routing call itself fails.
        const routePoints = [start, ...points.map((p) => p.pos)];
        const route = await routeGeoapify(routePoints, "drive");
        if (cancelled) return;

        leafletRouteLineRef.current?.remove();
        leafletRouteLineRef.current = route
          ? L!.geoJSON(route.geometry, { style: { color: "#5b7eff", weight: 5 } }).addTo(activeMap as Leaflet.Map)
          : L!.polyline(routePoints.map((p) => [p.lat, p.lng] as [number, number]), { color: "#5b7eff", weight: 5 }).addTo(activeMap as Leaflet.Map);

        const legInfo = points.map((p, i) => {
          const leg = route?.legs[i];
          if (leg) {
            return {
              ticketNo: p.ticket.ticketNo,
              customer: p.ticket.customer || "",
              address: fmtAddress(p.ticket),
              distance: `${metersToMiles(leg.distanceMeters).toFixed(1)} mi`,
              duration: formatDuration(leg.durationSeconds),
              pos: p.pos,
            };
          }
          const from = i === 0 ? start : points[i - 1].pos;
          const miles = haversineMiles(from, p.pos);
          return {
            ticketNo: p.ticket.ticketNo,
            customer: p.ticket.customer || "",
            address: fmtAddress(p.ticket),
            distance: `${miles.toFixed(1)} mi (straight-line)`,
            duration: "",
            pos: p.pos,
          };
        });
        setLegs(legInfo);
        if (!route) setError("Could not build a driving route. Showing straight-line stops only.");
        (activeMap as Leaflet.Map).fitBounds(L!.latLngBounds(routePoints.map((p) => [p.lat, p.lng] as [number, number])), { padding: [40, 40] });
        setRouting(false);
      }
    };

    void buildRoute();

    return () => {
      cancelled = true;
      markersRef.current.forEach((m) => m.setMap(null));
      markersRef.current = [];
      leafletMarkersRef.current.forEach((m) => m.remove());
      leafletMarkersRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dailyTickets, origin, mapProvider, mapReady, L]);

  // Format a stop's destination string for the Google Maps deep link.
  // Passing the real street address makes Google Maps drop a properly
  // labeled pin at the building (instead of a freeform "Dropped pin"
  // somewhere near the lat/lng we geocoded ourselves).
  // Falls back to lat/lng only when we have no usable address.
  const stopDestination = (
    ticket: Ticket | undefined,
    pos: { lat: number; lng: number } | null,
  ): string => {
    const addr = ticket ? fmtAddress(ticket).trim() : "";
    if (addr) return addr;
    const city = [ticket?.city, ticket?.state, ticket?.zip]
      .filter(Boolean)
      .join(" ")
      .trim();
    if (city) return city;
    if (pos) return `${pos.lat},${pos.lng}`;
    return "";
  };

  // Open the full multi-stop route in the device's Google Maps (turn-by-turn).
  const openInGoogleMaps = () => {
    if (stops.length === 0) return;
    const destinations = stops.map((s) => stopDestination(s.ticket, s.pos)).filter(Boolean);
    if (destinations.length === 0) return;
    const destination = destinations[destinations.length - 1];
    const waypoints = destinations.slice(0, -1);
    const params = new URLSearchParams({ api: "1", destination, travelmode: "driving" });
    if (origin) params.set("origin", `${origin.lat},${origin.lng}`);
    if (waypoints.length) params.set("waypoints", waypoints.join("|"));
    window.open(
      `https://www.google.com/maps/dir/?${params.toString()}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  // Navigate to a single stop from the directions list. Prefer the
  // address string so the destination pin in Google Maps lands on the
  // actual building. Lat/lng is kept only as a fallback when we don't
  // have an address.
  const navigateToStop = (
    ticketNoOrNull: string | null,
    pos: { lat: number; lng: number } | null,
  ) => {
    const t = ticketNoOrNull
      ? dailyTickets.find((x) => x.ticketNo === ticketNoOrNull)
      : undefined;
    const dest = stopDestination(t, pos);
    if (!dest) return;
    const params = new URLSearchParams({ api: "1", destination: dest, travelmode: "driving" });
    if (origin) params.set("origin", `${origin.lat},${origin.lng}`);
    window.open(
      `https://www.google.com/maps/dir/?${params.toString()}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  return (
    <div className={`mtech-route ${expanded ? "mtech-route-expanded" : ""}`}>
      {!expanded && (
        <div className="mtech-subbar mtech-route-datebar">
          <button
            type="button"
            className="mtech-route-date-nav"
            onClick={() => shiftSelectedDate(-1)}
            title="Previous day"
            aria-label="Previous day"
          >
            ‹
          </button>
          <span className="mtech-date">{new Date(`${selectedDateIso}T00:00:00`).toLocaleDateString("en-US")}</span>
          <button
            type="button"
            className="mtech-route-date-nav"
            onClick={() => shiftSelectedDate(1)}
            title="Next day"
            aria-label="Next day"
          >
            ›
          </button>
        </div>
      )}

      <div className={`mtech-map-wrap ${expanded ? "expanded" : ""}`}>
        <div className="mtech-map" ref={mapEl}>
          {error && <div className="mtech-empty">{error}</div>}
        </div>
        {/* Expand / collapse toggle — floats over the top-right of the
            map so the tech can flip to a full-screen view of just the
            pinned tickets and back without losing route context. */}
        <button
          type="button"
          className="mtech-map-expand"
          onClick={() => setExpanded((v) => !v)}
          title={expanded ? "Exit full-screen map" : "Full-screen map"}
        >
          {expanded ? "✕ Close" : "⛶ Expand"}
        </button>
      </div>

      {!expanded && (
        <button className="mtech-nav-btn" onClick={openInGoogleMaps} type="button" disabled={stops.length === 0}>
          🧭 Start Navigation
        </button>
      )}

      {!expanded && (
        <div className="mtech-directions">
          <div className="mtech-directions-title">
            {routing ? "Building route…" : `Route · ${legs.length} stop${legs.length === 1 ? "" : "s"}`}
          </div>
          {import.meta.env.DEV && (
            <button
              type="button"
              className="mtech-home-onsite-devbtn"
              onClick={() => setDevSimulateFlashTech((v) => !v)}
            >
              {devSimulateFlashTech ? "✓ " : ""}Dev: simulate Flash Tech → Columbus (local only)
            </button>
          )}
          {legs.map((leg, i) => (
            <button
              key={`${leg.ticketNo}-${i}`}
              className="mtech-direction-row"
              onClick={() => navigateToStop(leg.ticketNo, leg.pos)}
              type="button"
            >
              <span className="mtech-direction-num">{i + 1}</span>
              <span className="mtech-direction-info">
                <span className="mtech-direction-cust">{leg.customer || leg.ticketNo}</span>
                <span className="mtech-direction-addr">{leg.address}</span>
              </span>
              <span className="mtech-direction-meta">
                {leg.duration && <span>{leg.duration}</span>}
                {leg.distance && <span className="mtech-direction-dist">{leg.distance}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function DetailView({
  ticket,
  tab,
  setTab,
  companyId,
  authorName,
  authorRole,
  profileId,
}: {
  ticket: Ticket;
  tab: DetailTab;
  setTab: (t: DetailTab) => void;
  companyId: string | null;
  authorName: string;
  authorRole: string;
  profileId: string | null;
}) {
  // Mobile popup alerts — fires once per ticket-open (this component mounts
  // fresh whenever a different ticket is opened; it does NOT remount on tab
  // switches, so this doesn't re-fire every time the tech taps a tab).
  const ticketDbId = (ticket as any)._id as string | undefined;
  const [popupAlerts, setPopupAlerts] = useState<TicketAlert[]>([]);
  useEffect(() => {
    setPopupAlerts([]);
    if (!ticketDbId || !profileId) return;
    let cancelled = false;
    getUndismissedMobilePopupAlerts(ticketDbId, profileId)
      .then((alerts) => { if (!cancelled) setPopupAlerts(alerts); })
      .catch((err) => console.error("getUndismissedMobilePopupAlerts error:", err));
    return () => { cancelled = true; };
  }, [ticketDbId, profileId]);

  const dismissPopupAlerts = async () => {
    if (!profileId) { setPopupAlerts([]); return; }
    const ids = popupAlerts.map((a) => a.id);
    setPopupAlerts([]);
    try {
      await Promise.all(ids.map((id) => dismissTicketAlert(id, profileId)));
    } catch (err) {
      console.error("dismissTicketAlert error:", err);
    }
  };

  return (
    <div className="mtech-scroll">
      {popupAlerts.length > 0 && (
        <TicketAlertPopup alerts={popupAlerts} onDismiss={() => void dismissPopupAlerts()} />
      )}
      {/* Always-on ticket info header */}
      <div className="mtech-detail-head">
        <div className="mtech-detail-headinfo">
          <div className="mtech-detail-no">{ticket.ticketNo}</div>
          <div className="mtech-detail-status">🔖 {ticket.status}</div>
          <div className="mtech-detail-line">👤 {ticket.customer || "—"}</div>
          <div className="mtech-detail-line">
            🕑 {ticket.schedule || "Unscheduled"} {ticket.city ? `@ ${ticket.city}` : ""}
          </div>
          <div className="mtech-detail-line">
            📦 {ticket.model} <span className="mtech-ticket-product">({productLabel(ticket)})</span>
          </div>
        </div>
        <div className={`mtech-detail-railbadge ${statusTone(ticket.status)}`}>
          <span>{resolveLocation(ticket)}</span>
          <span>{openDays(ticket)}d</span>
          {ticket.warranty && <span>{ticket.warranty}</span>}
        </div>
      </div>

      {/* Tabs only exist inside an open ticket */}
      <div className="mtech-detail-tabs">
        <button className={tab === "general" ? "active" : ""} onClick={() => setTab("general")} type="button">
          General
        </button>
        <button className={tab === "tracking" ? "active" : ""} onClick={() => setTab("tracking")} type="button">
          Service Tracking
        </button>
        <button className={tab === "tips" ? "active" : ""} onClick={() => setTab("tips")} type="button">
          Tips
        </button>
        <button className={tab === "parts" ? "active" : ""} onClick={() => setTab("parts")} type="button">
          Parts
        </button>
        <button className={tab === "billing" ? "active" : ""} onClick={() => setTab("billing")} type="button">
          Billing
        </button>
      </div>

      {tab === "general" && (
        <DetailsTab ticket={ticket} authorName={authorName} authorRole={authorRole} />
      )}
      {tab === "tracking" && <RepairTab ticket={ticket} authorName={authorName} />}
      {tab === "tips" && <TechTipsTab ticket={ticket} authorName={authorName} />}
      {tab === "parts" && <PartsTab ticket={ticket} authorName={authorName} />}
      {tab === "billing" && <BillingTab ticket={ticket} companyId={companyId} />}
    </div>
  );
}

/** Centered, blocking popup for mobile-flagged ticket alerts. No exact
    centered-dialog precedent existed in this file (the only prior overlay,
    the profile menu, is a corner dropdown) — new class names below. */
function TicketAlertPopup({ alerts, onDismiss }: { alerts: TicketAlert[]; onDismiss: () => void }) {
  return (
    <div className="mtech-alert-popup-scrim">
      <div className="mtech-alert-popup-card">
        <div className="mtech-alert-popup-title">⚠️ Alert{alerts.length > 1 ? "s" : ""}</div>
        <div className="mtech-alert-popup-body">
          {alerts.map((alert) => (
            <p key={alert.id} className="mtech-alert-popup-text">{alert.text}</p>
          ))}
        </div>
        <button type="button" className="mtech-btn mtech-btn-primary mtech-alert-popup-ok" onClick={onDismiss}>
          OK, got it
        </button>
      </div>
    </div>
  );
}

function InfoRow({ label, value, type }: { label: string; value?: string; type?: "phone" }) {
  const digits = type === "phone" ? String(value || "").replace(/[^\d+]/g, "") : "";
  return (
    <div className="mtech-inforow">
      <span className="mtech-info-label">{label}</span>
      {type === "phone" && digits ? (
        <a href={`tel:${digits}`} className="mtech-info-value mtech-phone-link" title={`Call ${value}`}>
          {value}
        </a>
      ) : (
        <span className="mtech-info-value">{value || "—"}</span>
      )}
    </div>
  );
}

/** Like InfoRow, but stacked (label above value) with real line breaks
    preserved — needed for the Service Performed field, which is
    multi-line free text. */
function ServiceSection({ label, value }: { label: string; value: string }) {
  return (
    <div className="mtech-service-section">
      <div className="mtech-info-label">{label}</div>
      <div className="mtech-service-section-value">{value}</div>
    </div>
  );
}

/** Live, read-only list of parts currently marked "Used" on this ticket -
    not something the tech types, so it's rendered separately from
    Service Performed rather than as one of its sections. */
function PartsUsedList({ parts }: { parts: UIPartRow[] }) {
  if (parts.length === 0) return null;
  const value = parts
    .map((p) => `- ${p.partNo || "?"} — ${p.partDesc || "part"}${p.quantity ? ` (qty ${p.quantity})` : ""}`)
    .join("\n");
  return <ServiceSection label="Parts Used" value={value} />;
}

function DetailsTab({
  ticket,
  authorName,
  authorRole,
}: {
  ticket: Ticket;
  authorName: string;
  authorRole: string;
}) {
  // Per-model reference links (Exploded View / Service Bulletin / Tech Data
  // Sheet) — same model_resources data the desktop ticket page's Product
  // Information section shows, just never wired up on mobile before. Each
  // field can hold multiple links. Shared across every ticket carrying this
  // model number, so a tech adding one in the field also benefits everyone
  // else on the same model.
  const [modelResources, setModelResources] = useState<ModelResources>({
    model: "", explodedViewUrls: [], serviceBulletinUrls: [], techDataSheetUrls: [],
  });
  const [editingResource, setEditingResource] = useState<"exploded" | "bulletin" | "techDataSheet" | null>(null);
  const [resourceDraft, setResourceDraft] = useState("");
  const [savingResource, setSavingResource] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!ticket.model) {
      setModelResources({ model: "", explodedViewUrls: [], serviceBulletinUrls: [], techDataSheetUrls: [] });
      return;
    }
    getModelResources(ticket.model)
      .then((res) => { if (!cancelled) setModelResources(res); })
      .catch((err) => console.error("getModelResources error:", err));
    return () => { cancelled = true; };
  }, [ticket.model]);

  const beginAddResource = (kind: "exploded" | "bulletin" | "techDataSheet") => {
    setEditingResource(kind);
    setResourceDraft("");
  };
  const cancelEditResource = () => {
    setEditingResource(null);
    setResourceDraft("");
  };
  const saveEditResource = async () => {
    if (!editingResource || !ticket.model) return;
    const url = resourceDraft.trim();
    if (!url) { cancelEditResource(); return; }
    setSavingResource(true);
    try {
      const updated = await saveModelResources(ticket.model, {
        explodedViewUrls: editingResource === "exploded" ? [...modelResources.explodedViewUrls, url] : modelResources.explodedViewUrls,
        serviceBulletinUrls: editingResource === "bulletin" ? [...modelResources.serviceBulletinUrls, url] : modelResources.serviceBulletinUrls,
        techDataSheetUrls: editingResource === "techDataSheet" ? [...modelResources.techDataSheetUrls, url] : modelResources.techDataSheetUrls,
      });
      setModelResources(updated);
      cancelEditResource();
    } catch (err) {
      console.error("saveModelResources error:", err);
      alert(`Failed to save link: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setSavingResource(false);
    }
  };
  const removeResourceUrl = async (kind: "exploded" | "bulletin" | "techDataSheet", url: string) => {
    if (!ticket.model) return;
    setSavingResource(true);
    try {
      const updated = await saveModelResources(ticket.model, {
        explodedViewUrls: kind === "exploded" ? modelResources.explodedViewUrls.filter((u) => u !== url) : modelResources.explodedViewUrls,
        serviceBulletinUrls: kind === "bulletin" ? modelResources.serviceBulletinUrls.filter((u) => u !== url) : modelResources.serviceBulletinUrls,
        techDataSheetUrls: kind === "techDataSheet" ? modelResources.techDataSheetUrls.filter((u) => u !== url) : modelResources.techDataSheetUrls,
      });
      setModelResources(updated);
    } catch (err) {
      console.error("saveModelResources error:", err);
      alert(`Failed to remove link: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setSavingResource(false);
    }
  };

  return (
    <div className="mtech-panel">
      <div className="mtech-section-title">Customer</div>
      <InfoRow label="Name" value={ticket.customer || [ticket.firstName, ticket.lastName].filter(Boolean).join(" ")} />
      <InfoRow label="Phone" value={ticket.phone || ticket.secondPhone} type="phone" />
      <InfoRow label="Location" value={resolveLocation(ticket)} />
      {/* Tier Code — derived from warranty + zip. Shows "N/A" for warranty
          companies outside the Assurant / GE / Miele set so techs can see
          the field exists and that no tiered rate applies. */}
      {(() => {
        const tier = resolveTierCode(ticket.account || ticket.warranty, ticket.zip, (ticket as any).accountNo);
        return <InfoRow label="Tier Code" value={tier ? tier.label : "N/A"} />;
      })()}

      <div className="mtech-section-title">Contact Details</div>
      <InfoRow label="Address" value={ticket.address} />
      <InfoRow label="Address 2" value={ticket.address2} />
      <InfoRow label="State/Zip" value={[ticket.state, ticket.zip].filter(Boolean).join(" ")} />
      <InfoRow label="Home Phone" value={ticket.phone} type="phone" />
      <InfoRow label="Cell Phone" value={ticket.secondPhone} type="phone" />
      <InfoRow label="Email" value={ticket.email} />

      <div className="mtech-section-title">Product Information</div>
      {ticket.model && (
        <div className="mtech-visit-actions" style={{ flexWrap: "wrap" }}>
          {(["exploded", "bulletin", "techDataSheet"] as const).map((kind) => {
            const label = kind === "exploded" ? "Exploded View" : kind === "bulletin" ? "Service Bulletin" : "Tech Data Sheet";
            const urls = kind === "exploded" ? modelResources.explodedViewUrls : kind === "bulletin" ? modelResources.serviceBulletinUrls : modelResources.techDataSheetUrls;
            return (
              <Fragment key={kind}>
                {urls.map((url, i) => (
                  <span key={`${kind}-${i}`} style={{ display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mtech-btn mtech-btn-primary"
                      style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", textDecoration: "none" }}
                    >
                      <ExternalLink size={14} /> {label}{urls.length > 1 ? ` ${i + 1}` : ""}
                    </a>
                    <button
                      type="button"
                      className="mtech-btn"
                      style={{ padding: "0.25rem 0.5rem" }}
                      disabled={savingResource}
                      title={`Remove this ${label} link`}
                      aria-label={`Remove this ${label} link`}
                      onClick={() => void removeResourceUrl(kind, url)}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  className="mtech-btn"
                  onClick={() => beginAddResource(kind)}
                >
                  + Add {label}
                </button>
              </Fragment>
            );
          })}
        </div>
      )}
      {editingResource && (
        <div className="mtech-visit-edit">
          <label className="mtech-visit-edit-label">
            {editingResource === "exploded" ? "Exploded View" : editingResource === "bulletin" ? "Service Bulletin" : "Tech Data Sheet"} link
          </label>
          <input
            className="mtech-visit-edit-input"
            type="url"
            inputMode="url"
            value={resourceDraft}
            onChange={(e) => setResourceDraft(e.target.value)}
            placeholder="https://…"
            autoFocus
          />
          <div className="mtech-visit-edit-actions">
            <button
              type="button"
              className="mtech-btn mtech-btn-primary"
              disabled={savingResource}
              onClick={() => void saveEditResource()}
            >
              {savingResource ? "Saving…" : "Save"}
            </button>
            <button type="button" className="mtech-btn" disabled={savingResource} onClick={cancelEditResource}>
              Cancel
            </button>
          </div>
        </div>
      )}
      <InfoRow label="Brand" value={ticket.manufacturer} />
      <InfoRow label="Product Category" value={productLabel(ticket)} />
      <InfoRow label="Model Code" value={ticket.model} />
      <InfoRow label="Model Version" value={ticket.modelVersion} />
      <InfoRow label="Serial No" value={ticket.serial} />
      <InfoRow label="Cx Preferred Date" value={(ticket as any).customerPrefDate || ticket.schedule} />
      <InfoRow label="Warranty Type" value={ticket.warranty} />
      <InfoRow label="Redo" value={ticket.redo === "Y" ? "Yes" : "No"} />
      {ticket.purchaseDate && <InfoRow label="Purchase Date" value={ticket.purchaseDate} />}

      <div className="mtech-section-title">Problem Description</div>
      <p className="mtech-problem">{ticket.problemDescription || "—"}</p>

      {/* Servicer Notes thread lives at the bottom of General Information */}
      <CommentThread ticket={ticket} authorName={authorName} authorRole={authorRole} />
    </div>
  );
}

/**
 * "Tips" tab — the repair guide for this ticket's product, symptom-matched
 * sections first, with the guide's test readings the tech records per visit
 * (see TechTipsPanel / src/lib/techGuides.ts).
 */
function TechTipsTab({ ticket, authorName }: { ticket: Ticket; authorName: string }) {
  const [visits, setVisits] = useState<NonNullable<Ticket["visits"]>>([]);
  useEffect(() => {
    let cancelled = false;
    getTicketVisits(ticket.ticketNo)
      .then((rows) => { if (!cancelled) setVisits(rows as any); })
      .catch((e) => console.error("load visits for tech tips failed", e));
    return () => { cancelled = true; };
  }, [ticket.ticketNo]);
  // Newest-first, so V# counts down from the total (same labeling as Service Tracking).
  const visitOptions = visits.map((v, idx) => ({ id: v.id, label: `V${visits.length - idx}${v.scheduleDate ? ` · ${v.scheduleDate}` : ""}` }));
  return (
    <div data-tour="m-detail-tips" className="mtech-panel">
      <div className="mtech-section-title">Tech Tips</div>
      <TechTipsPanel
        ticketId={((ticket as any)._id as string | undefined) ?? null}
        productType={ticket.productType || ""}
        model={ticket.model}
        symptom={visits[0]?.symptomCx || ""}
        visits={visitOptions}
        editable
        authorName={authorName}
      />
    </div>
  );
}

function RepairTab({ ticket, authorName }: { ticket: Ticket; authorName: string }) {
  // CL-Cancelled only for BizOps Manager+ (main or secondary role; a trainee
  // once granted access) — same rule and required Cancellation Reason as the
  // desktop ticket page. Everyone else flags CL-Need Cancel.
  const { role: authRole, extraRoles: authExtraRoles, isTrainee: authIsTrainee } = useAuth();
  const onClCancelList = useOnClCancelList();
  const canCancel = canSetCancelledStatus(authRole, authExtraRoles, authIsTrainee, onClCancelList);
  const [editCancelReason, setEditCancelReason] = useState("");
  const [visits, setVisits] = useState<NonNullable<Ticket["visits"]>>([]);
  const [loading, setLoading] = useState(true);
  // Per-visit inline edit state. Techs can edit Repair Status, Cause
  // of Failure, Service Performed, and Non-Completion Reason from the
  // mobile app — everything else stays read-only because it's owned
  // by dispatch / CSR on the desktop side.
  const [editVisitId, setEditVisitId] = useState<string | null>(null);
  // Visit ids the tech has explicitly expanded — every visit is collapsed
  // to just its head (V#, status, date, technician) by default EXCEPT the
  // latest one, which stays expanded on load since that's almost always
  // the one being worked. Older visits (V1, V2, ... below the latest) are
  // a tap away instead of forcing a long scroll past full detail the tech
  // usually doesn't need to re-read.
  const [expandedVisitIds, setExpandedVisitIds] = useState<Set<string>>(new Set());
  const toggleVisitExpanded = (id: string) => {
    setExpandedVisitIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  // `service` holds the raw textarea text as typed, not a parsed sections
  // object - it's only normalized (labels/blank-lines snapped back into
  // place, Parts Used hint refreshed) on blur and on save, never on every
  // keystroke. Recomposing live on every onChange looks tempting but fights
  // the browser's own cursor position the instant someone types on the
  // blank line reserved under a label (the normal, common case) - the
  // canonical text always differs from what was just typed by one blank
  // line, so a controlled <textarea> would reset the DOM value - and hence
  // the cursor - on nearly every keystroke.
  const [editDraft, setEditDraft] = useState<{
    repairStatus: string;
    diagnosis: string;
    service: string;
    nonCompletionReason: string;
  }>({ repairStatus: "", diagnosis: "", service: composeServicePerformed(emptyServicePerformed()), nonCompletionReason: "" });
  const [savingVisit, setSavingVisit] = useState(false);
  // Red-outlines the Repair Status dropdown after a blocked save attempt —
  // cleared the moment they pick a value. Desktop's own Add Visit modal
  // already blocks an empty Repair Status the same way (see
  // ticket.$ticketNo.tsx's addVisitLogEntry); this closes the same gap on
  // mobile's Save-visit-edit path, which had no validation at all.
  const [repairStatusInvalid, setRepairStatusInvalid] = useState(false);
  const [diagnosisInvalid, setDiagnosisInvalid] = useState(false);
  const [serviceInvalid, setServiceInvalid] = useState(false);

  // Parts Used isn't part of the free-text notes anymore - it's a live,
  // read-only readout of whichever parts the Parts tab currently has
  // marked "Used" on this ticket, attached only to the latest visit log
  // entry (visits[0], since getTicketVisits orders newest-first). This tab
  // unmounts/remounts on every switch (see the `{tab === "tracking" && ...}`
  // gate above), so re-fetching here is enough to pick up a status change
  // made moments ago on the Parts tab without any push/sync machinery.
  const [usedParts, setUsedParts] = useState<UIPartRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const [rows, partRows] = await Promise.all([
          getTicketVisits(ticket.ticketNo),
          getTicketParts(ticket.ticketNo),
        ]);
        if (!cancelled) {
          setVisits(rows as any);
          setUsedParts(partRows.filter((p) => p.status === "Used"));
        }
      } catch (e) {
        console.error("load visits failed", e);
        if (!cancelled) {
          setVisits([]);
          setUsedParts([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ticket.ticketNo]);

  const fmtDate = (v: string) => {
    if (!v) return "";
    const d = new Date(v);
    return isNaN(d.getTime()) ? v : d.toLocaleDateString("en-US");
  };

  const beginEdit = (v: NonNullable<Ticket["visits"]>[number]) => {
    setEditVisitId(v.id);
    setEditDraft({
      repairStatus: String(v.repairStatus ?? ""),
      diagnosis: String(v.diagnosis ?? ""),
      service: composeServicePerformed(parseServicePerformed(String(v.resolution ?? ""))),
      nonCompletionReason: String(v.nonCompletionReason ?? ""),
    });
  };

  const cancelEdit = () => {
    setEditCancelReason("");
    setEditVisitId(null);
    setEditDraft({ repairStatus: "", diagnosis: "", service: composeServicePerformed(emptyServicePerformed()), nonCompletionReason: "" });
    setRepairStatusInvalid(false);
    setDiagnosisInvalid(false);
    setServiceInvalid(false);
  };

  const saveEdit = async (visitId: string) => {
    const cancelling = editDraft.repairStatus === "CL-Cancelled" && visits.find((row) => row.id === visitId)?.repairStatus !== "CL-Cancelled";
    if (cancelling && !canCancel) {
      alert("Only a BizOps Manager can set Repair Status to CL-Cancelled — pick CL-Need Cancel instead.");
      return;
    }
    if (cancelling && !editCancelReason) {
      alert("A cancellation reason is required when Repair Status is CL-Cancelled.");
      return;
    }
    // A short-paid claim stays CL-Claimed unless Accounting closes it (shortPaidDataClose.ts).
    // Offline, the check can't run — the tech's save isn't held up for it.
    if (isDataClosedStatus(editDraft.repairStatus) && !isDataClosedStatus(visits.find((row) => row.id === visitId)?.repairStatus)) {
      const blocked = await shortPaidDataCloseBlocked(editDraft.repairStatus, [ticket.ticketNo], authRole, authExtraRoles).catch(() => new Set<string>());
      if (blocked.size) {
        alert(SHORT_PAID_DATA_CLOSE_MESSAGE);
        return;
      }
    }
    const repairStatusMissing = !editDraft.repairStatus.trim();
    const diagnosisMissing = !editDraft.diagnosis.trim();
    const serviceMissing = !parseServicePerformed(editDraft.service).notes.trim();
    if (repairStatusMissing || diagnosisMissing || serviceMissing) {
      setRepairStatusInvalid(repairStatusMissing);
      setDiagnosisInvalid(diagnosisMissing);
      setServiceInvalid(serviceMissing);
      const missing = [
        diagnosisMissing && "Cause of Failure",
        serviceMissing && "Service Performed",
        repairStatusMissing && "Repair Status",
      ].filter(Boolean);
      alert(`Missing required field${missing.length > 1 ? "s" : ""} before saving this visit: ${missing.join(", ")}.`);
      return;
    }
    setSavingVisit(true);
    const original = visits.find((row) => row.id === visitId);
    const resolution = composeServicePerformed(parseServicePerformed(editDraft.service));
    // updateTicketVisit overwrites every column (?? null fallback), so the
    // full existing row must be spread first or fields the tech never
    // touched (schedule date, technician, time slot, locked, ...) get
    // silently nulled out. Fully self-contained, so it's also exactly what
    // gets queued below if the write fails — nothing extra to fetch at
    // sync time.
    const payload = {
      ...original,
      repairStatus: editDraft.repairStatus,
      diagnosis: editDraft.diagnosis,
      resolution,
      nonCompletionReason: editDraft.nonCompletionReason,
      updateReason: `Tech ${authorName || ""} updated visit`.trim(),
    } as any;
    // Reflect changes locally immediately — same reasoning as the On-Site
    // Check-In handlers: offline or a flaky connection both just throw
    // from here, and either way the tech shouldn't be blocked waiting on a
    // write that may not complete right now.
    setVisits((prev) =>
      prev.map((row) =>
        row.id === visitId
          ? {
              ...row,
              repairStatus: editDraft.repairStatus,
              diagnosis: editDraft.diagnosis,
              resolution,
              nonCompletionReason: editDraft.nonCompletionReason,
            }
          : row,
      ),
    );
    cancelEdit();
    try {
      if (isManualOfflineModeActive()) throw new Error("Offline mode simulator is on — skipping real write");
      await updateTicketVisit(visitId, payload);
      // Same as the desktop ticket page: the ticket goes to CL-Cancelled with its reason in its own column.
      if (cancelling) {
        await updateTicketStatus(ticket.ticketNo, "CL-Cancelled").catch((e) => console.warn("status update skipped:", e));
        await updateTicketFields(ticket.ticketNo, { cancellationReason: editCancelReason }).catch((e) => console.warn("cancellation reason update skipped:", e));
      }
    } catch (err) {
      console.warn("Visit edit write failed, queuing for later sync", err);
      await enqueueVisitSave({ visitId, visit: payload }).catch((qErr) => {
        console.error("Failed to queue visit edit", qErr);
        alert("Couldn't save this visit edit or save it for later — please try again.");
      });
    } finally {
      setSavingVisit(false);
    }
  };

  // "Complete" flow — save the visit edits and flip the parent ticket's
  // repair status to "CL-Ready to Complete". Only available when the
  // tech has filled BOTH Cause of Failure AND the Notes section of
  // Service Performed. If the tech put anything into Non-Completion
  // Reason, we assume the job wasn't finished and hide the button
  // entirely; they save with Save instead.
  const completeVisit = async (visitId: string) => {
    setSavingVisit(true);
    try {
      // Force the visit's repair status to Ready to Complete so the visit
      // log and the ticket status stay aligned.
      const readyStatus = "CL-Ready to Complete";
      const resolution = composeServicePerformed(parseServicePerformed(editDraft.service));
      const original = visits.find((row) => row.id === visitId);
      await updateTicketVisit(visitId, {
        ...original,
        repairStatus: readyStatus,
        diagnosis: editDraft.diagnosis,
        resolution,
        nonCompletionReason: editDraft.nonCompletionReason,
        updateReason: `Tech ${authorName || ""} marked visit complete`.trim(),
      } as any);
      // Push the same status to the ticket so it lands on the CSR/dispatch
      // "Ready to Complete" bucket. If this fails we still keep the visit
      // update so the tech's work isn't lost — but we say so (below)
      // instead of reporting success.
      let ticketStatusSaved = true;
      try {
        await updateTicketStatus(ticket.ticketNo, readyStatus);
      } catch (err) {
        console.warn("Ticket status update failed after complete", err);
        ticketStatusSaved = false;
      }
      setVisits((prev) =>
        prev.map((row) =>
          row.id === visitId
            ? {
                ...row,
                repairStatus: readyStatus,
                diagnosis: editDraft.diagnosis,
                resolution,
                nonCompletionReason: editDraft.nonCompletionReason,
              }
            : row,
        ),
      );
      if (!ticketStatusSaved) {
        // The editor stays open so pressing Complete again retries (saving
        // the visit again is harmless). Until the ticket itself is Ready to
        // Complete, dispatch and Claims don't see the job as done.
        alert(
          "The visit was saved, but the ticket didn't change to Ready to Complete (connection problem?). " +
          "Press Complete again. If it keeps failing, ask dispatch to set the ticket to CL-Ready to Complete.",
        );
        return;
      }
      cancelEdit();
      alert("Ticket marked Ready to Complete.");
    } catch (err) {
      console.error("Failed to complete visit", err);
      alert(
        `Failed to complete: ${err instanceof Error ? err.message : "Unknown error"}`,
      );
    } finally {
      setSavingVisit(false);
    }
  };

  const canComplete =
    editDraft.diagnosis.trim().length > 0 &&
    parseServicePerformed(editDraft.service).notes.trim().length > 0 &&
    editDraft.nonCompletionReason.trim().length === 0;

  return (
    <div className="mtech-panel">
      <div className="mtech-section-title">Service Tracking</div>
      {loading && <div className="mtech-muted">Loading visits…</div>}
      {!loading && visits.length === 0 && <div className="mtech-muted">No visits recorded yet.</div>}

      <div className="mtech-visit-list">
        {visits.map((v, idx) => {
          const isEditing = editVisitId === v.id;
          const isLatestVisit = idx === 0;
          // Recompute the label from position rather than trusting the
          // stored visit_no — visits arrives newest-first (oldest = V1), so
          // this stays correct even when visit_no is missing or duplicated
          // in the database. Mirrors the same guard on desktop's Visit
          // History (ticket.$ticketNo.tsx's getNextVisitNumber/visitLabelById).
          const visitLabel = `V${visits.length - idx}`;
          // Latest visit starts expanded; every older one starts collapsed
          // to just its head — a tap expands/collapses any of them.
          // Editing always forces a visit open so its form stays visible.
          const isExpanded = isEditing || isLatestVisit || expandedVisitIds.has(v.id);
          return (
            <div key={v.id} className="mtech-visit">
              <button
                type="button"
                className="mtech-visit-head"
                style={{ width: "100%", background: "none", border: "none", cursor: isEditing ? "default" : "pointer", padding: 0 }}
                onClick={() => { if (!isEditing) toggleVisitExpanded(v.id); }}
                aria-expanded={isExpanded}
              >
                <span className="mtech-visit-no">{visitLabel}</span>
                <span style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                  <span className="mtech-visit-status">{v.repairStatus || v.status || "—"}</span>
                  <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                </span>
              </button>
              <div className="mtech-visit-meta">
                <span>📅 {fmtDate(v.scheduleDate)}{v.timeSlot ? ` · ${v.timeSlot}` : ""}</span>
                <span>👤 {v.technician || "—"}</span>
              </div>
              {isExpanded && (
              <>
              {/* Tech-facing read order: what the customer complained about,
                  then what the tech found, then what the tech did about it
                  (Service Performed's composed text carries Parts Needed
                  right after Notes) — before the lower-priority scheduling
                  fields below. Long free-text fields all use the same
                  stacked ServiceSection layout (label above, full-width
                  value below) instead of InfoRow's label-left/value-right
                  row, which squeezes long paragraphs against the right edge
                  and reads as inconsistent next to short categorical
                  fields like Action Type. */}
              {v.symptomCx && <ServiceSection label="Symptom (Cx)" value={v.symptomCx} />}
              {!isEditing && v.diagnosis && (
                <ServiceSection label="Cause of Failure (Tech)" value={v.diagnosis} />
              )}
              {!isEditing && v.resolution && (
                <ServiceSection label="Service Performed (Tech)" value={v.resolution} />
              )}
              {isLatestVisit && <PartsUsedList parts={usedParts} />}
              {v.activity && <InfoRow label="Activity" value={v.activity} />}
              {v.actionType && <InfoRow label="Action Type (CSR)" value={v.actionType} />}
              {v.repairType && <InfoRow label="Repair Type" value={v.repairType} />}
              {!isEditing && v.nonCompletionReason && (
                <ServiceSection label="Non-Completion Reason" value={v.nonCompletionReason} />
              )}
              {v.schedNotes && <ServiceSection label="Sched Notes" value={v.schedNotes} />}
              {v.note && <ServiceSection label="Internal Note" value={v.note} />}

              {isEditing ? (
                <div className="mtech-visit-edit">
                  <label className={diagnosisInvalid ? "mtech-visit-edit-label field-invalid" : "mtech-visit-edit-label"}>Cause of Failure (Tech) {diagnosisInvalid && <span className="text-rose-400">*required</span>}</label>
                  <textarea
                    className={diagnosisInvalid ? "mtech-visit-edit-input field-invalid" : "mtech-visit-edit-input"}
                    value={editDraft.diagnosis}
                    onChange={(e) => { setEditDraft((d) => ({ ...d, diagnosis: e.target.value })); if (e.target.value.trim()) setDiagnosisInvalid(false); }}
                    placeholder="What failed and why"
                    rows={2}
                  />
                  <label className={serviceInvalid ? "mtech-visit-edit-label field-invalid" : "mtech-visit-edit-label"}>Service Performed (Tech) {serviceInvalid && <span className="text-rose-400">*required</span>}</label>
                  <textarea
                    className={serviceInvalid ? "mtech-visit-edit-input field-invalid" : "mtech-visit-edit-input"}
                    value={editDraft.service}
                    onChange={(e) => { setEditDraft((d) => ({ ...d, service: e.target.value })); if (parseServicePerformed(e.target.value).notes.trim()) setServiceInvalid(false); }}
                    onBlur={() =>
                      setEditDraft((d) => ({
                        ...d,
                        service: composeServicePerformed(parseServicePerformed(d.service)),
                      }))
                    }
                    rows={10}
                  />
                  <label className={repairStatusInvalid ? "mtech-visit-edit-label field-invalid" : "mtech-visit-edit-label"}>Repair Status {repairStatusInvalid && <span className="text-rose-400">*required</span>}</label>
                  <select
                    className={repairStatusInvalid ? "mtech-visit-edit-input field-invalid" : "mtech-visit-edit-input"}
                    value={editDraft.repairStatus}
                    onChange={(e) => { setEditDraft((d) => ({ ...d, repairStatus: e.target.value })); if (e.target.value.trim()) setRepairStatusInvalid(false); }}
                  >
                    <option value="">— select —</option>
                    {MOBILE_REPAIR_STATUSES.filter((s) => s !== "CL-Cancelled" || canCancel || editDraft.repairStatus === "CL-Cancelled").map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                  {editDraft.repairStatus === "CL-Cancelled" && canCancel && (
                    <>
                      <label className="mtech-visit-edit-label">Cancellation Reason <span className="text-rose-400">*</span></label>
                      <select className="mtech-visit-edit-input" value={editCancelReason} onChange={(e) => setEditCancelReason(e.target.value)}>
                        <option value="">— select —</option>
                        {CANCEL_REASONS.map((reason) => (
                          <option key={reason} value={reason}>{reason}</option>
                        ))}
                      </select>
                    </>
                  )}
                  <label className="mtech-visit-edit-label">Non-Completion Reason</label>
                  <textarea
                    className="mtech-visit-edit-input"
                    value={editDraft.nonCompletionReason}
                    onChange={(e) => setEditDraft((d) => ({ ...d, nonCompletionReason: e.target.value }))}
                    placeholder="If the repair wasn't completed, why"
                    rows={2}
                  />
                  <div className="mtech-visit-edit-actions">
                    <button
                      type="button"
                      className="mtech-btn mtech-btn-primary"
                      disabled={savingVisit}
                      onClick={() => void saveEdit(v.id)}
                    >
                      {savingVisit ? "Saving…" : "Save"}
                    </button>
                    {canComplete && (
                      <button
                        type="button"
                        className="mtech-btn mtech-btn-complete"
                        disabled={savingVisit}
                        onClick={() => void completeVisit(v.id)}
                        title="Save and mark the ticket Ready to Complete"
                      >
                        {savingVisit ? "Saving…" : "Complete"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="mtech-btn"
                      disabled={savingVisit}
                      onClick={cancelEdit}
                    >
                      Cancel
                    </button>
                  </div>
                  {editDraft.nonCompletionReason.trim().length > 0 && (
                    <div className="mtech-visit-edit-note">
                      Non-Completion Reason is filled — Complete is disabled.
                      Save this as an incomplete visit instead.
                    </div>
                  )}
                </div>
              ) : (
                <div className="mtech-visit-actions">
                  <button
                    type="button"
                    className="mtech-btn mtech-btn-primary"
                    onClick={() => beginEdit(v)}
                  >
                    Edit
                  </button>
                </div>
              )}
              </>
              )}
            </div>
          );
        })}
      </div>

      <div className="mtech-section-title">Repair Information</div>
      <InfoRow label="Model Code" value={ticket.model} />
      <InfoRow label="Model Version" value={ticket.modelVersion} />
      <InfoRow label="Serial No" value={ticket.serial} />
      <InfoRow label="Diagnosed" value={ticket.diagnosed === "Y" ? "Yes" : "No"} />
      <InfoRow label="Internal Note" value={ticket.internalNote} />

      <div className="mtech-section-title">Attachments</div>
      <TicketPhotos
        ticketNo={ticket.ticketNo}
        category="service"
        title=""
        uploadedBy={authorName}
        visitOptions={Array.from(new Set(visits.map((v) => String(v.visitNo || "")).filter(Boolean)))}
        enableOfflineQueue
      />
    </div>
  );
}

function CommentThread({
  ticket,
  authorName,
  authorRole,
}: {
  ticket: Ticket;
  authorName: string;
  authorRole: string;
}) {
  const [comments, setComments] = useState<TicketComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  const load = async () => {
    try {
      setLoading(true);
      const rows = await getTicketComments(ticket.ticketNo);
      setComments(rows);
      void cacheRead(`comments:${ticket.ticketNo}`, rows);
    } catch (e) {
      console.warn("load comments failed, trying local cache", e);
      const cached = await getCachedRead<TicketComment[]>(`comments:${ticket.ticketNo}`);
      if (cached) setComments(cached);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      await load();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticket.ticketNo]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setSending(true);
    try {
      if (isManualOfflineModeActive()) throw new Error("Offline mode simulator is on — skipping real write");
      const added = await addTicketComment(ticket.ticketNo, body, authorName, authorRole);
      setComments((prev) => [...prev, added]);
      setText("");
    } catch (e: any) {
      console.warn("send comment failed, queuing for later sync", e);
      // Optimistic local echo — a synthetic id, since there's no real row
      // yet. Gets superseded by the real one next time comments reload;
      // never patched in place, same simplification the on-site check-in
      // queue already accepts.
      setComments((prev) => [...prev, { id: `offline-${Date.now()}`, body, authorName, authorRole, isInternal: true, createdAt: new Date().toISOString() }]);
      setText("");
      try {
        await enqueueTicketComment({ ticketNo: ticket.ticketNo, body, authorName, authorRole });
      } catch (qErr) {
        console.error("Failed to queue comment", qErr);
        alert("Couldn't send or save this comment for later — please try again.");
      }
    } finally {
      setSending(false);
    }
  };

  const fmt = (iso: string) => {
    if (!iso) return "";
    const d = new Date(iso);
    return isNaN(d.getTime()) ? "" : d.toLocaleString("en-US", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  };

  return (
    <div className="mtech-comment-section">
      <div className="mtech-section-title">Servicer Notes</div>
      <p className="mtech-muted" style={{ marginTop: 0 }}>
        Shared with the office — CSRs see these on the ticket's Servicer Notes.
      </p>

      <div className="mtech-comment-thread">
        {loading && <div className="mtech-muted">Loading…</div>}
        {!loading && comments.length === 0 && <div className="mtech-muted">No comments yet.</div>}
        {comments.map((c) => (
          <div key={c.id} className="mtech-comment">
            <div className="mtech-comment-head">
              <span className="mtech-comment-author">
                {c.authorName || "User"}
                {c.authorRole ? ` · ${c.authorRole}` : ""}
              </span>
              <span className="mtech-comment-time">{fmt(c.createdAt)}</span>
            </div>
            <div className="mtech-comment-body"><MessageBody text={c.body} className="m-0" /></div>
          </div>
        ))}
      </div>

      <div className="mtech-comment-compose">
        <textarea
          rows={2}
          value={text}
          placeholder="Write a message to the office…"
          onChange={(e) => setText(e.target.value)}
        />
        <button type="button" onClick={send} disabled={sending || !text.trim()}>
          {sending ? "Sending…" : "Send"}
        </button>
      </div>
    </div>
  );
}

const PAYMENT_METHODS = ["Cash", "Check", "Credit Card", "Ext Warranty"];

const EMPTY_BILLING: TicketBilling = {
  labor: 0,
  laborTaxable: true,
  parts: 0,
  partsTaxable: true,
  partsUsed: "",
  diagnose: 0,
  diagnoseTaxable: true,
  others: 0,
  othersTaxable: true,
  taxRate: 0,
  tax: 0,
  deduction: 0,
  total: 0,
  customerName: "",
  paymentMethod: "",
  comment: "",
  signature: "",
};

// Status options the tech can pick from on the mobile part row. Same
// canonical set the desktop Part Transaction table uses — kept in
// sync manually because the desktop list is inlined in ticket.$ticketNo.tsx.
// Sorted alphabetically per the "dropdowns must be alphabetical" rule;
// the blank "" placeholder is pinned to the top so it acts as the
// "— select —" option.
const MOBILE_PART_STATUSES = [
  "",
  ...[
    "Need PO",
    "PO Made",
    "Part Ready",
    "Tech Pickup",
    CX_HOME_STATUS,
    "Cx Received",
    "SQT Received",
    "Back Order",
    "Cancelled",
    "Used",
    "Not Used & Stocked",
    "Defective",
    "Hold for next vist",
    "Hold for Estimation",
    "Lost",
    "RA - Defect",
    "RA- DMG",
    "RA - PNN",
    "RA - Qty Discrepancy",
    "Claimed",
    "PAID",
  ].sort((a, b) => a.localeCompare(b)),
];

function PartsTab({ ticket, authorName }: { ticket: Ticket; authorName: string }) {
  const [parts, setParts] = useState<UIPartRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const rows = await getTicketParts(ticket.ticketNo);
        if (!cancelled) setParts(rows);
      } catch (e) {
        console.error("load parts failed", e);
        if (!cancelled) setParts([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ticket.ticketNo]);

  const onStatusChange = async (row: UIPartRow, nextStatus: string) => {
    // Optimistic update so the dropdown reflects the pick immediately.
    setParts((prev) =>
      prev.map((r) => (r.id === row.id ? { ...r, status: nextStatus } : r)),
    );
    setSavingId(row.id);
    try {
      await updateTicketPart(row.id, {
        status: nextStatus,
        lastModifiedBy: authorName || row.lastModifiedBy,
      });
    } catch (e) {
      console.error("save part status failed", e);
      alert(`Failed to update status: ${e instanceof Error ? e.message : "Unknown error"}`);
      // Roll back.
      setParts((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, status: row.status } : r)),
      );
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div data-tour="m-detail-parts" className="mtech-panel">
      <div className="mtech-section-title">Part Transactions</div>
      <div className="mtech-muted mtech-parts-hint">
        Read-only for everything except <strong>Part Status</strong>. Tap the
        status pill to change it (auto-saves).
      </div>

      {loading && <div className="mtech-muted">Loading parts…</div>}
      {!loading && parts.length === 0 && (
        <div className="mtech-muted">No parts logged for this work order.</div>
      )}

      <div className="mtech-part-list">
        {parts.map((p) => (
          <div key={p.id} className="mtech-part">
            <div className="mtech-part-head">
              <span className="mtech-part-no">{p.partNo || "—"}</span>
              <span className="mtech-part-dist">{p.partDist || "—"}</span>
            </div>
            <div className="mtech-part-desc">{p.partDesc || "No description"}</div>

            <div className="mtech-part-status-row">
              <label className="mtech-part-status-label">Part Status</label>
              <select
                className="mtech-part-status-input"
                value={isCxHomeStatus(p.status) ? CX_HOME_STATUS : p.status || ""}
                onChange={(e) => void onStatusChange(p, e.target.value)}
                disabled={savingId === p.id}
              >
                {MOBILE_PART_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s || "— select —"}
                  </option>
                ))}
              </select>
              {savingId === p.id && (
                <span className="mtech-part-saving">Saving…</span>
              )}
            </div>

            <div className="mtech-part-details">
              {p.quantity && <InfoRow label="Qty" value={p.quantity} />}
              {p.poNo && <InfoRow label="PO #" value={p.poNo} />}
              {p.poDate && <InfoRow label="PO Date" value={p.poDate} />}
              {p.orderNo && <InfoRow label="Order #" value={p.orderNo} />}
              {p.invoiceNo && <InfoRow label="Invoice #" value={p.invoiceNo} />}
              {p.eta && <InfoRow label="ETA" value={p.eta} />}
              {p.inTracking && (
                <InfoRow label="In Tracking #" value={p.inTracking} />
              )}
              {p.outTracking && (
                <InfoRow label="Out Tracking #" value={p.outTracking} />
              )}
              {p.raNo && <InfoRow label="RA #" value={p.raNo} />}
              {p.claimTo && <InfoRow label="Claim To" value={p.claimTo} />}
              {p.note && <InfoRow label="Note" value={p.note} />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Roles the tech can start a DM with from the mobile Chat view. Keeps
// the contact picker focused on the people techs actually need to
// reach: CSR / Triage / Parts / Claims (+ their managers) and admins.
const MOBILE_CHAT_ROLE_ALLOW = new Set(
  [
    "ADMIN",
    "SUPERADMIN",
    "MANAGER",
    "SENIOR_MANAGER",
    "BRANCH_MANAGER",
    "SENIOR_BRANCH_MANAGER",
    "BIZOPS_MANAGER",
    "BIZOPS_SENIOR_MANAGER",
    "BIZOPS_TEAM_LEADER",
    "BIZOPS_ASSOCIATE",
    "CSR",
    "CSR_AGENT",
    "CSR_TEAM_LEADER",
    "CSR_MANAGER",
    "PARTS",
    "PARTS_MANAGER",
    "PARTS_TEAM_LEADER",
    "CLAIMS",
    "CLAIMS_MANAGER",
    "TRIAGE_USER",
    "TRIAGE_MANAGER",
    "DISPATCHER",
  ].map((r) => r.toUpperCase()),
);

function readableRoleLabel(role: string): string {
  const key = String(role || "").toUpperCase();
  const map: Record<string, string> = {
    ADMIN: "Admin",
    SUPERADMIN: "Super Admin",
    MANAGER: "Manager",
    SENIOR_MANAGER: "Senior Manager",
    BRANCH_MANAGER: "Branch Manager",
    SENIOR_BRANCH_MANAGER: "Senior Branch Manager",
    BIZOPS_MANAGER: "BizOps Manager",
    BIZOPS_SENIOR_MANAGER: "BizOps Senior Manager",
    BIZOPS_TEAM_LEADER: "BizOps Team Leader",
    BIZOPS_ASSOCIATE: "BizOps Associate",
    CSR: "CSR Associate",
    CSR_AGENT: "CSR Associate",
    CSR_TEAM_LEADER: "CSR Team Leader",
    CSR_MANAGER: "CSR Manager",
    PARTS: "Parts",
    PARTS_MANAGER: "Parts Manager",
    PARTS_TEAM_LEADER: "Parts Team Leader",
    CLAIMS: "Claims Associate",
    CLAIMS_MANAGER: "Claims Manager",
    TRIAGE_USER: "Technical Support",
    TRIAGE_MANAGER: "Technical Support Manager",
    DISPATCHER: "Dispatcher",
    TECHNICIAN: "Technician",
  };
  return map[key] || key;
}

interface ChatContact {
  id: string;
  name: string;
  role: string;
  roleLabel: string;
}

function ChatView({ firebaseUid, authorName }: { firebaseUid: string; authorName: string }) {
  const [profileId, setProfileId] = useState<string | null>(null);
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(true);
  const [contactErr, setContactErr] = useState<string | null>(null);
  const [selected, setSelected] = useState<ChatContact | null>(null);
  const [thread, setThread] = useState<DmThreadRow | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [roleFilter, setRoleFilter] = useState<string>("");
  const [searchName, setSearchName] = useState("");
  // Last message + unread count per teammate, keyed by their profile id -
  // what turns the plain contact directory into a real messenger-style
  // inbox (last message preview, timestamp, unread badge, most-recent-
  // first ordering) without changing how contacts themselves are loaded.
  const [inboxByContact, setInboxByContact] = useState<Map<string, DmInboxEntry>>(new Map());

  const refreshInbox = async (pid: string) => {
    try {
      const entries = await listMyDmInbox(pid);
      setInboxByContact(new Map(entries.map((e) => [e.otherProfileId, e])));
    } catch (e) {
      console.error("chat: load inbox failed", e);
    }
  };

  // 1. Resolve my Supabase profile id from my Firebase uid.
  useEffect(() => {
    let cancelled = false;
    if (!firebaseUid) return;
    (async () => {
      try {
        const id = await getMyProfileId(firebaseUid);
        if (!cancelled) setProfileId(id);
      } catch (e) {
        console.error("chat: resolve profile id failed", e);
        if (!cancelled) setProfileId(null);
      }
    })();
    return () => { cancelled = true; };
  }, [firebaseUid]);

  // 1b. Once we know who I am, load my inbox (last message + unread per
  // teammate) for the contact list.
  useEffect(() => {
    if (!profileId) return;
    void refreshInbox(profileId);
  }, [profileId]);

  // 2. Load company users, filter to allowed chat roles.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingContacts(true);
      setContactErr(null);
      try {
        const rows = await getCompanyUsers();
        if (cancelled) return;
        const list: ChatContact[] = [];
        for (const u of rows) {
          if (!(u as any).is_active) continue;
          const primary = String((u as any).role || "").toUpperCase();
          const extras = ((u as any).extra_roles as string[] | null | undefined) || [];
          const allRoles = [primary, ...extras.map((r) => String(r).toUpperCase())];
          if (!allRoles.some((r) => MOBILE_CHAT_ROLE_ALLOW.has(r))) continue;
          if ((u as any).firebase_uid === firebaseUid) continue; // don't chat with self
          list.push({
            id: (u as any).id,
            name: (u as any).display_name || (u as any).username || (u as any).email || "User",
            role: primary,
            roleLabel: readableRoleLabel(primary),
          });
        }
        // Alphabetical by display name — as requested for all dropdowns.
        list.sort((a, b) => a.name.localeCompare(b.name));
        setContacts(list);
      } catch (e: any) {
        console.error("chat: load contacts failed", e);
        setContactErr(e?.message || "Failed to load contacts.");
        setContacts([]);
      } finally {
        setLoadingContacts(false);
      }
    })();
    return () => { cancelled = true; };
  }, [firebaseUid]);

  // 3. When a contact is picked, open/create the DM thread + load history.
  useEffect(() => {
    let cancelled = false;
    if (!profileId || !selected) return;
    (async () => {
      setMessagesLoading(true);
      try {
        const t = await getOrCreateDmThread(profileId, selected.id);
        if (cancelled) return;
        setThread(t);
        const rows = await getDmMessages(t.id);
        if (!cancelled) setMessages(rows);
        // Opening the thread reads it - clear its unread badge on the
        // contact list right away rather than waiting for the next
        // inbox refresh.
        await markThreadRead({ profileId, dmThreadId: t.id });
        if (!cancelled) {
          setInboxByContact((prev) => {
            const existing = prev.get(selected.id);
            if (!existing || existing.unreadCount === 0) return prev;
            const next = new Map(prev);
            next.set(selected.id, { ...existing, unreadCount: 0 });
            return next;
          });
        }
      } catch (e) {
        console.error("chat: open thread failed", e);
      } finally {
        if (!cancelled) setMessagesLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [profileId, selected]);

  // 4. Realtime updates for the open thread. Two channels:
  //   a) Postgres realtime subscription (best case — instant push).
  //   b) A 5-second poll fallback so the thread still auto-refreshes
  //      when realtime isn't enabled on the Supabase project. Merge
  //      is done by message id so we don't double up on the initial
  //      history rows.
  useEffect(() => {
    if (!thread) return;
    let cancelled = false;
    const mergeById = (prev: MessageRow[], incoming: MessageRow[]): MessageRow[] => {
      const seen = new Set(prev.map((m) => m.id));
      const additions = incoming.filter((m) => !seen.has(m.id));
      if (additions.length === 0) return prev;
      return [...prev, ...additions].sort((a, b) => {
        const ta = new Date((a as any).created_at ?? 0).getTime();
        const tb = new Date((b as any).created_at ?? 0).getTime();
        return ta - tb;
      });
    };
    const unsub = subscribeToMessages({
      dmThreadId: thread.id,
      onMessage: (m) => setMessages((prev) => mergeById(prev, [m])),
    });
    // Cheap peek every tick (latest message id for this thread); only pay
    // for the full getDmMessages when something actually moved — realtime
    // is the fast path, this is just the fallback.
    let lastPeekedId: string | null = null;
    const poll = async () => {
      if (cancelled || !isTabVisible()) return;
      try {
        const top = await peekLatestThreadMessage({ dmThreadId: thread.id });
        if (top?.id === lastPeekedId) return;
        lastPeekedId = top?.id ?? null;
        const rows = await getDmMessages(thread.id);
        if (!cancelled) setMessages((prev) => mergeById(prev, rows));
      } catch (err) {
        console.warn("chat: poll refresh failed", err);
      }
    };
    const intervalId = window.setInterval(poll, 5000);
    // Catches up immediately on refocus instead of waiting out the rest of
    // the interval — see pageVisibility.ts.
    const unsubVisible = onTabVisible(poll);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      unsub && unsub();
      unsubVisible();
    };
  }, [thread]);

  // Auto-scroll to the bottom whenever the message list grows so newly
  // arrived messages are visible without the tech having to swipe.
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = messagesScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const send = async () => {
    const body = draft.trim();
    if (!body || !thread || !profileId) return;
    setSending(true);
    try {
      await sendMessage({
        senderId: profileId,
        senderName: authorName || "Technician",
        dmThreadId: thread.id,
        body,
      });
      setDraft("");
      if (composerRef.current) composerRef.current.style.height = "auto";
    } catch (e) {
      console.error("chat: send failed", e);
      alert(`Failed to send: ${e instanceof Error ? e.message : "Unknown error"}`);
    } finally {
      setSending(false);
    }
  };

  const availableRoles = useMemo(() => {
    const s = new Set<string>();
    contacts.forEach((c) => c.roleLabel && s.add(c.roleLabel));
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [contacts]);

  const visibleContacts = useMemo(() => {
    const q = searchName.trim().toLowerCase();
    const filtered = contacts.filter((c) => {
      if (roleFilter && c.roleLabel !== roleFilter) return false;
      if (q && !c.name.toLowerCase().includes(q)) return false;
      return true;
    });
    // Messenger-style ordering: teammates with an existing conversation
    // float to the top, most recently active first (contacts is already
    // alphabetical, so everyone without a thread yet just keeps that
    // order beneath them).
    return [...filtered].sort((a, b) => {
      const ea = inboxByContact.get(a.id);
      const eb = inboxByContact.get(b.id);
      if (ea && !eb) return -1;
      if (!ea && eb) return 1;
      if (ea && eb) return eb.lastMessageAt.localeCompare(ea.lastMessageAt);
      return 0;
    });
  }, [contacts, roleFilter, searchName, inboxByContact]);

  // Compact "messenger" timestamp for the inbox row: clock time for
  // today, weekday for the last week, short date beyond that - same
  // convention most chat apps use so recent activity stays scannable.
  const fmtInboxTime = (iso: string) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    const diffDays = Math.floor((now.getTime() - d.getTime()) / 86400000);
    if (diffDays < 7) return d.toLocaleDateString("en-US", { weekday: "short" });
    return d.toLocaleDateString("en-US", { month: "numeric", day: "numeric" });
  };

  const fmtTime = (iso: string) => {
    if (!iso) return "";
    const d = new Date(iso);
    return isNaN(d.getTime())
      ? iso
      : d.toLocaleString("en-US", {
          month: "numeric",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });
  };

  if (selected) {
    return (
      <div className="mtech-chat mtech-chat-thread">
        {/* ── Thread header ── */}
        <div className="mtech-chat-thread-header">
          <button
            className="mtech-chat-back-btn"
            type="button"
            aria-label="Back to contacts"
            onClick={() => {
              setSelected(null);
              setThread(null);
              setMessages([]);
              // Refresh so the contact list's last-message preview picks
              // up anything just sent in this thread.
              if (profileId) void refreshInbox(profileId);
            }}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="mtech-chat-thread-avatar">
            {selected.name.charAt(0).toUpperCase()}
          </div>
          <div className="mtech-chat-thread-info">
            <div className="mtech-chat-thread-name">{selected.name}</div>
            <div className="mtech-chat-thread-role">{selected.roleLabel}</div>
          </div>
        </div>

        {/* ── Message bubbles ── */}
        <div className="mtech-chat-messages" ref={messagesScrollRef}>
          {messagesLoading && (
            <div className="mtech-chat-status">Loading messages…</div>
          )}
          {!messagesLoading && messages.length === 0 && (
            <div className="mtech-chat-status">No messages yet. Say hello 👋</div>
          )}
          {messages.map((m) => {
            const mine = m.sender_id === profileId;
            return (
              <div key={m.id} className={`mtech-msg-row ${mine ? "mine" : "theirs"}`}>
                {!mine && (
                  <div className="mtech-msg-avatar">
                    {selected.name.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="mtech-msg-bubble-wrap">
                  <div className={`mtech-msg-bubble ${mine ? "mine" : "theirs"}`}>
                    <MessageBody text={m.body} className="m-0" />
                  </div>
                  <div className={`mtech-msg-time ${mine ? "mine" : ""}`}>
                    {fmtTime((m as any).created_at)}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* ── Composer ── */}
        <div className="mtech-chat-composer">
          <textarea
            ref={composerRef}
            className="mtech-chat-composer-input"
            rows={1}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              const el = e.target;
              el.style.height = "auto";
              el.style.height = `${el.scrollHeight}px`;
            }}
            placeholder="Message…"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button
            className="mtech-chat-send-btn"
            type="button"
            onClick={() => void send()}
            disabled={sending || !draft.trim()}
            aria-label="Send"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  // ── Contact / inbox list ──────────────────────────────────────────────
  return (
    <div className="mtech-chat mtech-chat-inbox">
      {/* Header bar — full-width search */}
      <div className="mtech-chat-inbox-header">
        <span className="mtech-chat-inbox-title">Messages</span>
        <div className="mtech-chat-search-wrap">
          <svg className="mtech-chat-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
          </svg>
          <input
            className="mtech-chat-search-input"
            value={searchName}
            onChange={(e) => setSearchName(e.target.value)}
            placeholder="Search teammates…"
          />
          {searchName && (
            <button className="mtech-chat-search-clear" onClick={() => setSearchName("")} type="button" aria-label="Clear">
              ×
            </button>
          )}
        </div>
        {/* Role filter pills */}
        {availableRoles.length > 0 && (
          <div className="mtech-chat-role-pills">
            <button
              className={`mtech-chat-role-pill${roleFilter === "" ? " active" : ""}`}
              type="button"
              onClick={() => setRoleFilter("")}
            >
              All
            </button>
            {availableRoles.map((r) => (
              <button
                key={r}
                className={`mtech-chat-role-pill${roleFilter === r ? " active" : ""}`}
                type="button"
                onClick={() => setRoleFilter(roleFilter === r ? "" : r)}
              >
                {r}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Contact rows */}
      {loadingContacts && (
        <div className="mtech-chat-status">Loading contacts…</div>
      )}
      {contactErr && (
        <div className="mtech-chat-status mtech-chat-status-err">{contactErr}</div>
      )}
      {!loadingContacts && visibleContacts.length === 0 && (
        <div className="mtech-chat-status">No matching teammates found.</div>
      )}

      <div className="mtech-chat-contact-list">
        {visibleContacts.map((c) => {
          const entry = inboxByContact.get(c.id);
          const preview = entry?.lastMessageBody
            ? `${entry.lastMessageSenderId === profileId ? "You: " : ""}${entry.lastMessageBody}`
            : "";
          const hasUnread = (entry?.unreadCount ?? 0) > 0;
          return (
            <button
              key={c.id}
              type="button"
              className="mtech-chat-contact-row"
              onClick={() => setSelected(c)}
            >
              <div className="mtech-chat-contact-avatar">
                {c.name.charAt(0).toUpperCase()}
              </div>
              <div className="mtech-chat-contact-info">
                <span className={`mtech-chat-contact-name${hasUnread ? " unread" : ""}`}>
                  {c.name}
                </span>
                {/* Last message preview once a conversation exists; falls
                    back to the role label for teammates never messaged
                    yet, same as before. */}
                <span className={`mtech-chat-contact-preview${hasUnread ? " unread" : ""}`}>
                  {preview || c.roleLabel}
                </span>
              </div>
              <div className="mtech-chat-contact-meta">
                {entry?.lastMessageAt && (
                  <span className="mtech-chat-contact-time">{fmtInboxTime(entry.lastMessageAt)}</span>
                )}
                {hasUnread ? (
                  <span className="mtech-chat-contact-unread-badge">{entry!.unreadCount}</span>
                ) : (
                  <ChevronRight className="mtech-chat-contact-chev h-4 w-4" />
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function BillingTab({ ticket, companyId }: { ticket: Ticket; companyId: string | null }) {
  const [form, setForm] = useState<TicketBilling>(EMPTY_BILLING);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const hasDrawnRef = useRef(false);

  // Load existing billing for this ticket.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const existing = await getTicketBilling(ticket.ticketNo);
        if (cancelled) return;
        setForm(existing ?? { ...EMPTY_BILLING, customerName: ticket.customer || "" });
      } catch (e) {
        console.error("load billing failed", e);
        if (!cancelled) setForm({ ...EMPTY_BILLING, customerName: ticket.customer || "" });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ticket.ticketNo, ticket.customer]);

  // Compute tax + total whenever taxable inputs change.
  const taxableBase =
    (form.laborTaxable ? form.labor : 0) +
    (form.partsTaxable ? form.parts : 0) +
    (form.diagnoseTaxable ? form.diagnose : 0) +
    (form.othersTaxable ? form.others : 0);
  const tax = +(taxableBase * (form.taxRate / 100)).toFixed(2);
  const total = +(
    form.labor + form.parts + form.diagnose + form.others + tax - form.deduction
  ).toFixed(2);

  const num = (v: string) => {
    const n = parseFloat(v.replace(/[^0-9.\-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  };

  // ---- Signature canvas drawing ----
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // Restore existing signature if present (display only — don't mark as a
    // freshly drawn signature, so we don't re-upload an unchanged one).
    if (form.signature) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.src = form.signature;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };
  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    drawingRef.current = true;
    const ctx = canvasRef.current!.getContext("2d")!;
    const { x, y } = pos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current!.getContext("2d")!;
    const { x, y } = pos(e);
    ctx.lineTo(x, y);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.stroke();
    hasDrawnRef.current = true;
  };
  const endDraw = () => {
    drawingRef.current = false;
  };
  const clearSignature = () => {
    const c = canvasRef.current;
    if (!c) return;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    hasDrawnRef.current = false;
    setForm((f) => ({ ...f, signature: "" }));
  };

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      // If the tech drew a new signature, upload it to Firebase Storage as a
      // PNG and store the resulting URL (not the raw base64) in the DB.
      let signatureUrl = form.signature;
      if (hasDrawnRef.current && canvasRef.current) {
        const dataUrl = canvasRef.current.toDataURL("image/png");
        // Only re-upload when it's a freshly drawn signature (data URL), not an
        // already-saved https URL.
        if (dataUrl.startsWith("data:image")) {
          if (companyId) {
            signatureUrl = await uploadTicketSignature(companyId, ticket.ticketNo, dataUrl);
          } else {
            // No company context — fall back to storing the data URL inline.
            signatureUrl = dataUrl;
          }
        }
      }
      const payload: TicketBilling = { ...form, tax, total, signature: signatureUrl };
      await saveTicketBilling(ticket.ticketNo, payload);
      setForm(payload);
      setMsg("Billing saved.");
    } catch (e: any) {
      setMsg(e?.message || "Failed to save billing.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="mtech-panel mtech-muted">Loading billing…</div>;

  const money = (n: number) => `$${n.toFixed(2)}`;

  return (
    <div data-tour="m-detail-billing" className="mtech-panel">
      <div className="mtech-section-title">Billing Info</div>

      <table className="mtech-bill">
        <thead>
          <tr>
            <th>Cost</th>
            <th>Fee</th>
            <th className="mtech-bill-tax">Tax</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Labor</td>
            <td>
              <input
                className="mtech-bill-input"
                inputMode="decimal"
                value={form.labor || ""}
                onChange={(e) => setForm((f) => ({ ...f, labor: num(e.target.value) }))}
              />
            </td>
            <td className="mtech-bill-tax">
              <input
                type="checkbox"
                checked={form.laborTaxable}
                onChange={(e) => setForm((f) => ({ ...f, laborTaxable: e.target.checked }))}
              />
            </td>
          </tr>
          <tr>
            <td>Parts Used</td>
            <td colSpan={2}>
              <input
                className="mtech-bill-input"
                value={form.partsUsed}
                placeholder="0.00 / 0.00"
                onChange={(e) => setForm((f) => ({ ...f, partsUsed: e.target.value }))}
              />
            </td>
          </tr>
          <tr>
            <td>Parts</td>
            <td>
              <input
                className="mtech-bill-input"
                inputMode="decimal"
                value={form.parts || ""}
                onChange={(e) => setForm((f) => ({ ...f, parts: num(e.target.value) }))}
              />
            </td>
            <td className="mtech-bill-tax">
              <input
                type="checkbox"
                checked={form.partsTaxable}
                onChange={(e) => setForm((f) => ({ ...f, partsTaxable: e.target.checked }))}
              />
            </td>
          </tr>
          <tr>
            <td>Diagnose (Trip)</td>
            <td>
              <input
                className="mtech-bill-input"
                inputMode="decimal"
                value={form.diagnose || ""}
                onChange={(e) => setForm((f) => ({ ...f, diagnose: num(e.target.value) }))}
              />
            </td>
            <td className="mtech-bill-tax">
              <input
                type="checkbox"
                checked={form.diagnoseTaxable}
                onChange={(e) => setForm((f) => ({ ...f, diagnoseTaxable: e.target.checked }))}
              />
            </td>
          </tr>
          <tr>
            <td>Others</td>
            <td>
              <input
                className="mtech-bill-input"
                inputMode="decimal"
                value={form.others || ""}
                onChange={(e) => setForm((f) => ({ ...f, others: num(e.target.value) }))}
              />
            </td>
            <td className="mtech-bill-tax">
              <input
                type="checkbox"
                checked={form.othersTaxable}
                onChange={(e) => setForm((f) => ({ ...f, othersTaxable: e.target.checked }))}
              />
            </td>
          </tr>
          <tr>
            <td>Tax Rate (%)</td>
            <td colSpan={2}>
              <input
                className="mtech-bill-input"
                inputMode="decimal"
                value={form.taxRate || ""}
                onChange={(e) => setForm((f) => ({ ...f, taxRate: num(e.target.value) }))}
              />
            </td>
          </tr>
          <tr>
            <td>Tax</td>
            <td colSpan={2}>{money(tax)}</td>
          </tr>
          <tr>
            <td>Deduction</td>
            <td colSpan={2}>
              <input
                className="mtech-bill-input"
                inputMode="decimal"
                value={form.deduction || ""}
                onChange={(e) => setForm((f) => ({ ...f, deduction: num(e.target.value) }))}
              />
            </td>
          </tr>
          <tr className="mtech-bill-total">
            <td>Total</td>
            <td colSpan={2}>{money(total)}</td>
          </tr>
        </tbody>
      </table>

      <p className="mtech-muted">
        Service has a limited warranty of 90 days for parts and 30 days for labor. Labor is covered for 30 days from
        the first service date; parts only if the same part is defective within 90 days. Only company-supplied parts
        are covered under the limited warranty.
      </p>

      <div className="mtech-section-title">Customer Name</div>
      <input
        className="mtech-bill-input full"
        value={form.customerName}
        onChange={(e) => setForm((f) => ({ ...f, customerName: e.target.value }))}
      />

      <div className="mtech-section-title">Payment Method</div>
      <select
        className="mtech-bill-input full"
        value={form.paymentMethod}
        onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))}
      >
        <option value="">Select payment method</option>
        {PAYMENT_METHODS.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>

      <div className="mtech-section-title">Billing (Repair) Comment</div>
      <textarea
        className="mtech-bill-input full"
        rows={3}
        value={form.comment}
        onChange={(e) => setForm((f) => ({ ...f, comment: e.target.value }))}
      />

      <div className="mtech-sig-head">
        <span className="mtech-section-title" style={{ margin: 0, border: "none" }}>
          Signature
        </span>
        <button type="button" className="mtech-sig-clear" onClick={clearSignature}>
          Clear
        </button>
      </div>
      <canvas
        ref={canvasRef}
        width={600}
        height={200}
        className="mtech-sig-canvas"
        onPointerDown={startDraw}
        onPointerMove={moveDraw}
        onPointerUp={endDraw}
        onPointerLeave={endDraw}
      />

      <button type="button" className="mtech-save-btn" onClick={save} disabled={saving}>
        {saving ? "Saving…" : "Save"}
      </button>
      {msg && <div className="mtech-save-msg">{msg}</div>}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════
// Sidebar-launched views — stay inside the mobile shell
// ══════════════════════════════════════════════════════════════════════

// "Assigned Today" and "On Hold" totals side by side in one card, not two
// separate cards — just the counts, tap either half to jump to that tab for
// the actual ticket details instead of repeating full ticket cards here too.
function HomeTicketStatsCard({
  todaysCount,
  onHoldCount,
  onOpenTicketsTab,
  onOpenOnHoldTab,
}: {
  todaysCount: number;
  onHoldCount: number;
  onOpenTicketsTab: () => void;
  onOpenOnHoldTab: () => void;
}) {
  return (
    <div className="mtech-home-stat-card">
      <button type="button" className="mtech-home-stat-col" onClick={onOpenTicketsTab}>
        <span className="mtech-home-stat-title">Assigned Today</span>
        <span className="mtech-home-stat-value">{todaysCount}</span>
      </button>
      <div className="mtech-home-stat-divider" />
      <button type="button" className="mtech-home-stat-col" onClick={onOpenOnHoldTab}>
        <span className="mtech-home-stat-title">On Hold</span>
        <span className="mtech-home-stat-value">{onHoldCount}</span>
        <span className="mtech-home-stat-sub">Tickets needed updates.</span>
      </button>
    </div>
  );
}

// One Time In/Out/Meal In/Out card on the Home landing page. A plain
// tappable card showing "—" (nothing punched yet) punches immediately on
// tap — no confirm step, so a single tap reliably saves. Once punched, a
// plain (non-tappable) card with the recorded value and — while still the
// most-recently-made punch, see canEditPunch — a small X to self-correct a
// stray tap, which arms a "Remove? Yes / No" confirm in the same slot
// before anything is actually cleared.
function ClockCard({
  label,
  value,
  valueClass,
  canAct,
  onTap,
  removable,
  removeArmed,
  removing,
  onRequestRemove,
  onConfirmRemove,
  onCancelRemove,
}: {
  label: string;
  value: string;
  valueClass: "in" | "out" | "meal";
  canAct: boolean;
  onTap: () => void;
  removable: boolean;
  removeArmed: boolean;
  removing: boolean;
  onRequestRemove: () => void;
  onConfirmRemove: () => void;
  onCancelRemove: () => void;
}) {
  if (removeArmed) {
    return (
      <div className="mtech-timecard-card mtech-timecard-card-confirm">
        <div className="mtech-timecard-card-confirm-label">Remove {label}?</div>
        <div className="mtech-timecard-card-confirm-actions">
          <button type="button" className="mtech-timecard-confirm-btn mtech-timecard-confirm-yes" disabled={removing} onClick={onConfirmRemove}>
            {removing ? "…" : "Yes"}
          </button>
          <button type="button" className="mtech-timecard-confirm-btn mtech-timecard-confirm-no" onClick={onCancelRemove}>No</button>
        </div>
      </div>
    );
  }
  if (value) {
    // Already punched — a plain label, not a button (nothing left to arm
    // here), so the X can safely nest a real interactive button inside it.
    return (
      <div className="mtech-timecard-card mtech-timecard-card-static">
        <div className="mtech-timecard-card-label">{label}</div>
        <div className={`mtech-timecard-card-value ${valueClass}`}>
          {value}
          {removable && (
            <button
              type="button"
              className="mtech-timecard-card-clear"
              onClick={onRequestRemove}
              aria-label={`Remove ${label}`}
              title={`Remove ${label}`}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <button type="button" className="mtech-timecard-card mtech-timecard-card-btn" disabled={!canAct} onClick={onTap}>
      <div className="mtech-timecard-card-label">{label}</div>
      <div className={`mtech-timecard-card-value ${valueClass}`}>—</div>
    </button>
  );
}

// Shared by HomeOnSiteCard (Home's single-ticket On-Site Check-In card) and
// TicketsView's "Today" tab (a Work Start/manual-override/Reschedule row on
// every ticket card, not just whichever one Home is currently showing) —
// the geofencing/GPS/geocoding/reschedule machinery only needs to run once
// per mounted consumer, not duplicated per call site. Both consumers are
// mutually exclusive (only one `view` is ever mounted at a time in
// MobileTechApp), so calling this once each is not wasted concurrent work;
// the offline geocode cache (getCachedTicketGeocode) also means a remount
// re-resolves instantly from cache rather than re-hitting the geocoder.
function useOnSiteCheckIn(
  tickets: Ticket[],
  userName: string,
  role: string | null,
  profileId: string | null,
  arrivedAt: Record<string, string>,
  setArrivedAt: Dispatch<SetStateAction<Record<string, string>>>,
  doneAt: Record<string, string>,
  setDoneAt: Dispatch<SetStateAction<Record<string, string>>>,
  checkinsLoaded: boolean,
) {
  const [mapProvider, setMapProvider] = useState<MapProvider | null>(null);
  const [ticketPos, setTicketPos] = useState<Record<string, { lat: number; lng: number; approximate: boolean } | null>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getCompanyMapProvider().then((p) => { if (!cancelled) setMapProvider(p); });
    return () => { cancelled = true; };
  }, []);

  // Same live position TechnicianLocationTracker.tsx already watches (and
  // uploads to technician_location_pings) — no second navigator.geolocation
  // watch here. That component only turns tracking on when the technician
  // has confirmed Location Consent AND is clocked in; consentConfirmed/
  // clockedIn are exposed here so a consumer can explain which of those is
  // missing instead of a generic error.
  const { position: coarsePos, accuracy: coarseAccuracyM, watching, consentConfirmed, clockedIn, permissionDenied } = useLiveLocation();

  // The shared watcher (TechnicianLocationTracker) runs at coarse accuracy
  // — cell-tower / Wi-Fi, routinely 1 km+ off — which is right for the
  // dispatch breadcrumb but nowhere near tight enough to clear a check-in
  // geofence. Whenever there's a ticket to check into that isn't done yet,
  // take periodic one-shot high-accuracy (real GPS) fixes and use those for
  // the distance test. `at` is used to ignore a fix that's gone stale (e.g.
  // one taken while still driving).
  const [preciseFix, setPreciseFix] = useState<
    { pos: { lat: number; lng: number }; accuracyM: number; at: number } | null
  >(null);
  const [refiningFix, setRefiningFix] = useState(false);
  // Flips true once the automatic check has been trying and failing for a
  // sustained stretch — the signal that GPS won't sharpen or the address is
  // mapped to the wrong place, so a technician who's genuinely on site needs
  // a way through even past the normal 3-mi override window.
  const [stuckMode, setStuckMode] = useState(false);
  const preciseFresh = preciseFix != null && Date.now() - preciseFix.at < 45_000;
  const myPos = preciseFresh ? preciseFix!.pos : coarsePos;
  const fixAccuracyM = preciseFresh ? preciseFix!.accuracyM : coarseAccuracyM;
  // Give the technician the benefit of the doubt equal to the fix's own
  // reported uncertainty, capped so a coarse "±3 km" fix can't widen the
  // zone into meaninglessness.
  const accuracySlackMiles = Math.min(
    metersToMiles(fixAccuracyM ?? 0),
    ON_SITE_CHECKIN_ACCURACY_SLACK_CAP_MILES,
  );
  const checkinRadiusMiles = ON_SITE_CHECKIN_RADIUS_MILES + accuracySlackMiles;

  // Dev-only escape hatch for testing the in-radius UI without real GPS
  // (e.g. location permission unavailable in this environment). Gated on
  // import.meta.env.DEV so this never exists in a production build — a
  // simulate-location bypass in prod would defeat the whole point of the
  // geofence. Bypasses both the radius check below AND the "waiting for a
  // fix" gate here — a missing myPos shouldn't block testing when distance
  // itself is about to be ignored anyway.
  const [devSimulate, setDevSimulate] = useState(false);

  // Sharing is only actually "on" once TechnicianLocationTracker.tsx has a
  // live reading flowing (watching) — separate from consentConfirmed, which
  // just means the agreement is on file. Two independent status rows below
  // instead of one message, so a consumer can show at a glance which of the
  // two prerequisites is actually missing.
  const sharingActive = watching || devSimulate;
  const sharingReason = !consentConfirmed
    ? null // already explained by the Consent row above — no need to repeat it
    : !clockedIn
    ? "Clock in to start sharing your location."
    : permissionDenied
    ? "Location access is blocked — enable it in your phone's Settings."
    : !sharingActive
    ? "Waiting for a location fix…"
    : null;

  // Geocode each visible ticket's address once we know the map provider.
  // geocodeAddress (vs the plain geocode() the route maps use) also returns
  // an `approximate` flag — set when only a street / city / ZIP-centroid
  // anchor could be found because the exact address wouldn't resolve. The
  // check-in geofence must not hard-pass on an approximate anchor.
  //
  // Checks the local offline geocode cache first (works with zero network —
  // see offlineQueue.ts's header comment on why this exists), only calling
  // the real geocodeAddress() when nothing's cached yet. A fresh resolve is
  // written back to that same cache so it's available offline for the rest
  // of the day even if this component remounts.
  useEffect(() => {
    if (!mapProvider) return;
    let cancelled = false;
    (async () => {
      for (const t of tickets) {
        if (ticketPos[t.ticketNo] !== undefined) continue;
        const cached = await getCachedTicketGeocode(t.ticketNo).catch(() => undefined);
        if (cancelled) return;
        if (cached) {
          setTicketPos((prev) => ({ ...prev, [t.ticketNo]: { lat: cached.lat, lng: cached.lng, approximate: cached.approximate } }));
          continue;
        }
        const addr = fmtAddress(t) || t.city || t.location;
        const hit = addr ? await geocodeAddress(mapProvider, addr) : null;
        if (cancelled) return;
        setTicketPos((prev) => ({
          ...prev,
          [t.ticketNo]: hit ? { lat: hit.lat, lng: hit.lng, approximate: hit.approximate } : null,
        }));
        if (hit) void cacheTicketGeocode(t.ticketNo, hit.lat, hit.lng, hit.approximate).catch((err) => console.warn("Failed to cache ticket geocode", err));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapProvider, tickets]);

  const distanceFor = (t: Ticket): number | null => {
    const pos = ticketPos[t.ticketNo];
    if (!pos || !myPos) return null;
    return haversineMiles(myPos, pos);
  };

  // Reschedule (migration 0215) — a same-day, mileage-side-effect-only flag.
  // Fetched for every ticket this hook was given at once, so a freshly-
  // rendered card already knows its status without a per-card round trip.
  const [reschedulesByTicketNo, setReschedulesByTicketNo] = useState<Map<string, TicketRescheduleRow>>(new Map());
  const ticketNosKey = tickets.map((t) => t.ticketNo).sort().join(",");
  useEffect(() => {
    if (!ticketNosKey) { setReschedulesByTicketNo(new Map()); return; }
    let cancelled = false;
    getTicketReschedulesForTicketNos(ticketNosKey.split(","))
      .then((map) => { if (!cancelled) setReschedulesByTicketNo(map); })
      .catch((err) => console.error("Failed to load ticket reschedules:", err));
    return () => { cancelled = true; };
  }, [ticketNosKey]);

  // Which ticket (if any) currently has the inline "Reschedule" reason
  // prompt expanded — at most one across BOTH consumers sharing this hook
  // instance, which is fine since each consumer only ever calls this hook
  // for what it's currently showing.
  const [reschedulingTicketNo, setReschedulingTicketNo] = useState<string | null>(null);
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [reschedulingSubmitting, setReschedulingSubmitting] = useState(false);
  const submitReschedule = async (t: Ticket) => {
    const reason = rescheduleReason.trim();
    if (!reason || !profileId) return;
    setReschedulingSubmitting(true);
    try {
      // The TICKET's own schedule_date (Ticket.schedule already IS that
      // column's raw value — see rowToTicket in tickets.ts), not the
      // technician's local device date: this key has to match exactly
      // what syncMileageFromTickets excludes on (mileage.ts groups/filters
      // by t.schedule_date), and a device's local "today" can disagree
      // with it.
      const workDate = t.schedule;
      const row = await createOrUpdateTicketReschedule({
        ticketNo: t.ticketNo,
        workDate,
        reason,
        profileId,
        createdByName: userName,
      });
      setReschedulesByTicketNo((prev) => new Map(prev).set(`${t.ticketNo}|${workDate}`, row));
      setReschedulingTicketNo(null);
      setRescheduleReason("");
    } catch (e) {
      console.error("Failed to reschedule ticket:", e);
      alert(`Failed to reschedule: ${e instanceof Error ? e.message : "Unknown error"}`);
    } finally {
      setReschedulingSubmitting(false);
    }
  };

  // Take real-GPS fixes while there's a ticket the technician still needs to
  // check into. One-shot getCurrentPosition (cheap, unlike a second
  // watchPosition) on a short interval so it converges as GPS settles and as
  // they walk in from the truck. Stops once Work Start is tapped (presence is
  // already proven) or the ticket is done; only runs for a clocked-in tech
  // who's confirmed location sharing (same prerequisites as the shared
  // watcher) and never in the dev simulate mode.
  const arrivingKey = useMemo(
    () =>
      tickets
        .filter(
          (t) =>
            !arrivedAt[t.ticketNo] &&
            !doneAt[t.ticketNo] &&
            ticketPos[t.ticketNo] != null &&
            ticketPos[t.ticketNo]?.approximate !== true,
        )
        .map((t) => t.ticketNo)
        .sort()
        .join(","),
    [tickets, arrivedAt, doneAt, ticketPos],
  );
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    if (!arrivingKey || permissionDenied || devSimulate) { setRefiningFix(false); return; }
    if (!clockedIn || !consentConfirmed) { setRefiningFix(false); return; }

    let cancelled = false;
    const takeFix = () => {
      if (cancelled) return;
      setRefiningFix(true);
      navigator.geolocation.getCurrentPosition(
        (p) => {
          if (cancelled) return;
          setRefiningFix(false);
          setPreciseFix({
            pos: { lat: p.coords.latitude, lng: p.coords.longitude },
            accuracyM: Number.isFinite(p.coords.accuracy) ? p.coords.accuracy : 9999,
            at: Date.now(),
          });
        },
        () => { if (!cancelled) setRefiningFix(false); },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
      );
    };
    takeFix();
    const id = window.setInterval(takeFix, 12_000);
    return () => { cancelled = true; window.clearInterval(id); setRefiningFix(false); };
  }, [arrivingKey, permissionDenied, devSimulate, clockedIn, consentConfirmed]);

  // Wall-clock elapsed via a polling interval, NOT a single setTimeout: a
  // backgrounded PWA on iOS suspends JS timers, so a 90s setTimeout could
  // take minutes of real time to fire after the tech locks their phone and
  // walks to the door. Checking Date.now() on each 5s tick means the
  // override appears ~on schedule regardless of how long the tab was
  // suspended.
  const STUCK_AFTER_MS = 30_000;
  const arrivingSinceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!arrivingKey || devSimulate) { arrivingSinceRef.current = null; setStuckMode(false); return; }
    arrivingSinceRef.current = Date.now();
    setStuckMode(false);
    const check = () => {
      if (arrivingSinceRef.current && Date.now() - arrivingSinceRef.current >= STUCK_AFTER_MS) setStuckMode(true);
    };
    const id = window.setInterval(check, 5_000);
    return () => window.clearInterval(id);
  }, [arrivingKey, devSimulate]);

  const formatNow = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const checkInCommentBody = (label: string, time: string, note?: string) =>
    `On-site check-in: ${label} at ${time}${note ? ` — ${note}` : ""}`;

  // Updates local state immediately regardless of how the write goes —
  // offline or a flaky connection (indistinguishable from here, both just
  // throw) queues the same write for auto-sync instead of blocking the
  // technician with an alert; either way they don't stand around waiting
  // on a request that may never complete right now.
  const handleImHere = async (t: Ticket, manualNote?: string) => {
    // Never stamp an arrival while the persisted check-in state is still
    // unknown — see checkinsLoaded. The buttons that call this are already
    // disabled in that state; this is the last line of defence against a
    // fresh reload re-checking-in over a real, hours-old arrival time.
    if (!checkinsLoaded) return;
    const time = formatNow();
    const at = new Date().toISOString();
    const body = checkInCommentBody("arrived", time, manualNote);
    setArrivedAt((prev) => ({ ...prev, [t.ticketNo]: time }));
    // A fresh arrival invalidates any earlier "done" mark for this same
    // ticket (re-checking in — a callback, a re-visit, or just a repeat
    // tap) — matches setTicketOnsiteCheckIn's own onsite_done_at reset, so
    // the local UI state doesn't keep showing a stale, now-earlier-than-
    // arrival "Done" time alongside the new one.
    setDoneAt((prev) => {
      if (!(t.ticketNo in prev)) return prev;
      const next = { ...prev };
      delete next[t.ticketNo];
      return next;
    });
    setBusy(t.ticketNo);
    try {
      if (isManualOfflineModeActive()) throw new Error("Offline mode simulator is on — skipping real write");
      await Promise.all([
        addTicketComment(t.ticketNo, body, userName, role || ""),
        setTicketOnsiteCheckIn(t.ticketNo, "arrived", at),
      ]);
    } catch (e) {
      console.warn("on-site check-in: arrival write failed, queuing for later sync", e);
      await enqueueOnsiteCheckin({
        ticketNo: t.ticketNo,
        event: "arrived",
        at,
        commentBody: body,
        authorName: userName,
        authorRole: role || "",
      }).catch((qErr) => {
        console.error("on-site check-in: failed to queue arrival", qErr);
        alert("Couldn't record this check-in or save it for later — please try again.");
      });
    } finally {
      setBusy(null);
    }
  };

  // "I'm here anyway" — used when the automatic geofence rejects a ticket the
  // technician is genuinely standing at (address geocoded to the wrong point,
  // GPS never sharpened, or the address didn't geocode at all). Skips the
  // distance gate but records what the check *did* measure, in the ticket
  // comment, so a manual override is visible to dispatch and its distance
  // can be sanity-checked after the fact. Offered only within
  // ON_SITE_CHECKIN_MANUAL_OVERRIDE_MAX_MILES (or when there's no geocode to
  // measure against) — see the render below.
  const handleManualCheckIn = (t: Ticket, measuredMiles: number | null, approximate: boolean) => {
    const anchor = approximate ? "the mapped area" : "the address";
    const measured =
      measuredMiles === null
        ? "address could not be located on the map"
        : `GPS placed me about ${measuredMiles < 0.1 ? "0.1" : measuredMiles.toFixed(1)} mi from ${anchor}${
            approximate ? " (address only approximately mapped)" : ""
          }`;
    if (!window.confirm(
      `Check in to ${t.ticketNo} anyway?\n\nThe app couldn't confirm you're on site — ${measured}. Only do this if you're actually at the customer's address. It's logged on the ticket.`,
    )) return;
    void handleImHere(t, `manual override — ${measured}`);
  };

  // Last-resort check-in for when the ticket geocoded to a real point but
  // that point is well outside even the 3-mi override window — a weak-signal
  // coarse fix or a wrong map pin. Two confirmations (not one) because
  // there's no distance sanity-check left, and the ticket note is worded so
  // dispatch can see at a glance this arrival was never GPS-verified.
  const fmtAccuracy = (m: number | null) =>
    m == null || !Number.isFinite(m)
      ? ""
      : `, fix accuracy ±${m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`}`;
  const handleForceCheckIn = (t: Ticket, measuredMiles: number | null) => {
    const measured =
      measuredMiles === null
        ? `no usable GPS fix${fmtAccuracy(fixAccuracyM)}`
        : `GPS placed me ${measuredMiles.toFixed(1)} mi from the address${fmtAccuracy(fixAccuracyM)}`;
    if (!window.confirm(
      `GPS can't confirm you're on site — ${measured}.\n\nThis usually means a weak signal or the address is mapped to the wrong spot. Only continue if you're actually at ${t.ticketNo}.`,
    )) return;
    if (!window.confirm(
      `Check in to ${t.ticketNo} without GPS verification?\n\nThis is flagged on the ticket for dispatch to review.`,
    )) return;
    void handleImHere(t, `manual override — NOT GPS-verified (${measured})`);
  };

  // A technician who tapped Work Start on one ticket but never tapped Work
  // Done can't start another — reported after a tech left a job checked in
  // with no close-out and moved straight to the next stop, leaving the
  // first ticket's Work Done blank. Scoped to `tickets` (this hook's own
  // list — just "Today" for the Today tab's own hook instance) and skips
  // anything already rescheduled, since a rescheduled ticket has nothing
  // left to close out.
  const openTicket = useMemo(
    () =>
      tickets.find(
        (ot) => !!arrivedAt[ot.ticketNo] && !doneAt[ot.ticketNo] && !reschedulesByTicketNo.has(`${ot.ticketNo}|${ot.schedule}`)
      ) ?? null,
    [tickets, arrivedAt, doneAt, reschedulesByTicketNo]
  );

  const handleImDone = async (t: Ticket) => {
    const time = formatNow();
    const at = new Date().toISOString();
    setDoneAt((prev) => ({ ...prev, [t.ticketNo]: time }));
    setBusy(t.ticketNo);
    try {
      if (isManualOfflineModeActive()) throw new Error("Offline mode simulator is on — skipping real write");
      await Promise.all([
        addTicketComment(t.ticketNo, checkInCommentBody("marked done", time), userName, role || ""),
        setTicketOnsiteCheckIn(t.ticketNo, "done", at),
      ]);
    } catch (e) {
      console.warn("on-site check-in: done write failed, queuing for later sync", e);
      await enqueueOnsiteCheckin({
        ticketNo: t.ticketNo,
        event: "done",
        at,
        commentBody: checkInCommentBody("marked done", time),
        authorName: userName,
        authorRole: role || "",
      }).catch((qErr) => {
        console.error("on-site check-in: failed to queue done", qErr);
        alert("Couldn't record this as done or save it for later — please try again.");
      });
    } finally {
      setBusy(null);
    }
  };

  return {
    ticketPos, distanceFor, checkinRadiusMiles, fixAccuracyM,
    consentConfirmed, clockedIn, permissionDenied, sharingActive, sharingReason,
    refiningFix, preciseFresh, stuckMode, devSimulate, setDevSimulate,
    busy, checkinsLoaded, arrivedAt, doneAt, openTicket,
    handleImHere, handleManualCheckIn, handleForceCheckIn, handleImDone,
    reschedulesByTicketNo, reschedulingTicketNo, setReschedulingTicketNo,
    rescheduleReason, setRescheduleReason, reschedulingSubmitting, submitReschedule,
  };
}
type OnSiteCheckInApi = ReturnType<typeof useOnSiteCheckIn>;

// The Work Start/manual-override/Reschedule button row (or the Work Done
// button, or the inline reschedule reason form, or nothing once already
// rescheduled/finished) for ONE ticket — shared between HomeOnSiteCard's
// single-ticket card and TicketsView's "Today" tab, so both surfaces offer
// the exact same check-in behavior instead of two copies that could drift.
// Deliberately renders ONLY the actions, not the address/ticket#/status
// info line — each consumer already has its own layout for that.
// The Work Start/manual-override/Reschedule button row (or the Work Done
// button, or the inline reschedule reason form, or nothing once already
// rescheduled/finished) for ONE ticket — shared between HomeOnSiteCard's
// single-ticket card and TicketsView's "Today" tab, so both surfaces offer
// the exact same check-in behavior instead of two copies that could drift.
// Deliberately renders ONLY the actions, not the address/ticket#/status
// info line — each consumer already has its own layout for that (and its
// own "Resched" badge/reason display, since this returns nothing once
// rescheduled).
//
// `uniform`: TicketsView's per-card row wants Work Start / the manual-
// override variant / Reschedule to all be the same size (see
// mtech-home-onsite-btn--uniform) since up to 3 sit side by side on a
// narrow card; Home's single big card keeps its original varied sizing
// (primary action bigger than the secondary overrides) when this is unset.
function CheckInActionRow({ t, checkIn, uniform }: { t: Ticket; checkIn: OnSiteCheckInApi; uniform?: boolean }) {
  const dist = checkIn.distanceFor(t);
  const pos = checkIn.ticketPos[t.ticketNo];
  const geocoded = pos != null;
  // An approximate anchor (street / city / ZIP centroid, or a fuzzy
  // provider match) can be a mile+ from the real building, so it never
  // hard-passes the geofence — those go through the manual override, same
  // as an address that wouldn't geocode at all.
  const approx = pos?.approximate === true;
  const inRadius = !ON_SITE_CHECKIN_GEOFENCE_ENABLED || checkIn.devSimulate || (dist !== null && !approx && dist <= checkIn.checkinRadiusMiles);
  const hereAt = checkIn.arrivedAt[t.ticketNo];
  const finishedAt = checkIn.doneAt[t.ticketNo];
  const isBusy = checkIn.busy === t.ticketNo;
  // Real onsite_arrived_at/onsite_done_at not read back yet this session —
  // hereAt/finishedAt being blank here means "unknown", not "never checked
  // in", so no check-in action can be offered.
  const stateUnknown = !checkIn.checkinsLoaded;
  const pending = !stateUnknown && !inRadius && !hereAt && !finishedAt;
  const fixIsCoarse = checkIn.fixAccuracyM != null && checkIn.fixAccuracyM > 1000;
  const gpsGivenUp = checkIn.stuckMode || fixIsCoarse;
  const locating = pending && checkIn.refiningFix && !checkIn.preciseFresh && geocoded && !approx && !gpsGivenUp;
  // Manual "I'm here anyway" — offered while the automatic check is
  // failing but the tech is plausibly on site: no usable geocode, an
  // approximate-only anchor, or a precise point within the cap.
  const canManual =
    pending && !locating &&
    (!geocoded || approx || (dist !== null && dist <= ON_SITE_CHECKIN_MANUAL_OVERRIDE_MAX_MILES));
  // Beyond the 3-mi override window the address DID geocode — offer the
  // heavier-friction check-in once there's a settled precise fix to report.
  const canForceCheckIn = pending && !locating && !canManual && geocoded && !approx;
  const reschedule = checkIn.reschedulesByTicketNo.get(`${t.ticketNo}|${t.schedule}`);
  const isReschedulingThis = checkIn.reschedulingTicketNo === t.ticketNo;
  // Another ticket is checked in but never marked done — Work Start on
  // THIS ticket is held until that one's closed out (Reschedule stays
  // available; it doesn't require being on site).
  const blockingTicket = checkIn.openTicket && checkIn.openTicket.ticketNo !== t.ticketNo ? checkIn.openTicket : null;

  // Rescheduled or fully done — nothing left to do with this ticket; each
  // consumer's own info line already shows the relevant read-only state
  // (the Resched badge/reason, or the Here/Done timestamps).
  if (reschedule || finishedAt) return null;

  const btnClass = uniform ? "mtech-home-onsite-btn mtech-home-onsite-btn--uniform" : "mtech-home-onsite-btn";
  const manualClass = uniform
    ? "mtech-home-onsite-btn mtech-home-onsite-btn--manual mtech-home-onsite-btn--uniform"
    : "mtech-home-onsite-btn mtech-home-onsite-btn--manual";
  const rescheduleClass = uniform
    ? "mtech-home-onsite-btn mtech-home-onsite-btn--reschedule mtech-home-onsite-btn--uniform"
    : "mtech-home-onsite-btn mtech-home-onsite-btn--reschedule";
  const actionsClass = uniform ? "mtech-home-onsite-actions mtech-home-onsite-actions--uniform" : "mtech-home-onsite-actions";

  if (isReschedulingThis) {
    return (
      <div className="mtech-home-onsite-actions mtech-home-onsite-resched-form">
        <textarea
          className="mtech-home-onsite-resched-input"
          placeholder="Why are you rescheduling this ticket?"
          value={checkIn.rescheduleReason}
          onChange={(e) => checkIn.setRescheduleReason(e.target.value)}
          rows={2}
          autoFocus
        />
        <div className="mtech-home-onsite-resched-form-actions">
          <button
            type="button"
            className="mtech-home-onsite-btn"
            disabled={!checkIn.rescheduleReason.trim() || checkIn.reschedulingSubmitting}
            onClick={() => void checkIn.submitReschedule(t)}
          >
            {checkIn.reschedulingSubmitting ? "…" : "Submit"}
          </button>
          <button
            type="button"
            className="mtech-home-onsite-btn mtech-home-onsite-btn--manual"
            disabled={checkIn.reschedulingSubmitting}
            onClick={() => { checkIn.setReschedulingTicketNo(null); checkIn.setRescheduleReason(""); }}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (!hereAt) {
    return (
      <div className={actionsClass}>
        {blockingTicket && (
          <p className="mtech-home-onsite-blocked-notice">
            Add Work Done to ticket {blockingTicket.ticketNo} before starting this one.
          </p>
        )}
        <button
          type="button"
          className={btnClass}
          disabled={stateUnknown || !inRadius || isBusy || locating || !!blockingTicket}
          onClick={() => checkIn.handleImHere(t)}
        >
          {stateUnknown ? "Checking status…" : isBusy ? "…" : locating ? "Locating…" : "Work Start"}
        </button>
        {canManual && !blockingTicket && (
          <button type="button" className={manualClass} disabled={isBusy} onClick={() => checkIn.handleManualCheckIn(t, dist, approx)}>
            I'm here anyway
          </button>
        )}
        {canForceCheckIn && !blockingTicket && (
          <button type="button" className={manualClass} disabled={isBusy} onClick={() => checkIn.handleForceCheckIn(t, dist)}>
            Work Start anyway
          </button>
        )}
        <button
          type="button"
          className={rescheduleClass}
          disabled={isBusy}
          onClick={() => { checkIn.setReschedulingTicketNo(t.ticketNo); checkIn.setRescheduleReason(""); }}
        >
          Reschedule
        </button>
      </div>
    );
  }

  // No radius gate here, unlike "I'm Here" — the meaningful proof-of-
  // presence already happened at check-in; requiring it again to close out
  // just adds friction (GPS drift, stepping to the truck for a part)
  // without verifying anything new.
  return (
    <div className={actionsClass}>
      <button type="button" className={`${btnClass} mtech-home-onsite-btn-done`} disabled={isBusy} onClick={() => checkIn.handleImDone(t)}>
        {isBusy ? "…" : "Work Done"}
      </button>
    </div>
  );
}

// "Location / Ticket#" single-ticket On-Site Check-In card with Prev/Next
// paging — auto-follows whichever ticket the technician is currently
// closest to (see focusTickets/selectedTicketNo below), while Prev/Next
// let them browse every one of today's tickets manually. Both buttons only
// log a timestamped ticket comment (no status change) — this is a
// lightweight arrival/completion record for monitoring, not a replacement
// for the real completion flow (photos/parts/signature) technicians still
// do from the ticket's own detail screen. Work Start/Work Done/Reschedule
// themselves are shared with TicketsView's "Today" tab via
// useOnSiteCheckIn/CheckInActionRow, so behavior can't drift between the
// two surfaces.
function HomeOnSiteCard({
  tickets,
  userName,
  role,
  profileId,
  arrivedAt,
  setArrivedAt,
  doneAt,
  setDoneAt,
  checkinsLoaded,
  checkinsLoadError,
  onRetryCheckins,
}: {
  tickets: Ticket[];
  userName: string;
  role: string | null;
  /** For attributing a Reschedule to the technician who made it (see
   *  createOrUpdateTicketReschedule) — not needed by any of the existing
   *  check-in writes, which key off userName/role instead. */
  profileId: string | null;
  /** Lifted to MobileTechApp (the top-level component) so the Tickets tab
   * can show the same live Work Start/Work Done times this card records —
   * see missingTimestampTicketNos and the ticket-card timestamp row in
   * TicketsView. */
  arrivedAt: Record<string, string>;
  setArrivedAt: Dispatch<SetStateAction<Record<string, string>>>;
  doneAt: Record<string, string>;
  setDoneAt: Dispatch<SetStateAction<Record<string, string>>>;
  /** False until onsite_arrived_at/onsite_done_at have been read back once.
   * Gates the "Work Start" button so a not-yet-loaded ticket can't be
   * re-checked-in over its real arrival time. */
  checkinsLoaded: boolean;
  /** First load never succeeded (after retries) — show a retry affordance
   * instead of silently defaulting every ticket to "Work Start". */
  checkinsLoadError: boolean;
  onRetryCheckins: () => void;
}) {
  const visibleTickets = tickets;
  const checkIn = useOnSiteCheckIn(visibleTickets, userName, role, profileId, arrivedAt, setArrivedAt, doneAt, setDoneAt, checkinsLoaded);

  // Every ticket the technician can page through today, in priority order:
  //   1. every ticket already checked in ("Work Start" tapped) but not yet
  //      marked done — pinned regardless of distance so stepping away
  //      mid-visit (a supply run) doesn't drop an open check-in;
  //   2. every just-finished ticket ("Work Done" tapped) the tech is still
  //      physically at — kept in place instead of instantly swapping to the
  //      next ticket the moment Done is tapped, so packing up/writing notes
  //      on-site doesn't feel like the app rushing them along. Drops off
  //      once they've actually left the geofence, same radius as check-in;
  //   3. everything else (not yet started), nearest-first — including a
  //      ticket whose address won't geocode or whose distance can't be
  //      measured yet (sorts last via Infinity), so it's still reachable
  //      via Next rather than only ever the single closest one.
  // The auto-follow effect below (selectedTicketNo) is what actually picks
  // index 0 as the default/auto-jump target — this list itself never
  // trims or hides anything, so Prev/Next can reach every one of today's
  // tickets, not just whichever handful happened to be in range.
  const focusTickets = useMemo(() => {
    const notDone = visibleTickets.filter((t) => !doneAt[t.ticketNo]);
    const withD = (t: Ticket) => ({ t, d: checkIn.distanceFor(t) });
    const byDist = (a: { d: number | null }, b: { d: number | null }) =>
      (a.d ?? Infinity) - (b.d ?? Infinity);

    const inProgress = notDone.filter((t) => arrivedAt[t.ticketNo]);
    const justDoneStillHere = visibleTickets.filter((t) => {
      if (!doneAt[t.ticketNo]) return false;
      const d = checkIn.distanceFor(t);
      return !ON_SITE_CHECKIN_GEOFENCE_ENABLED || checkIn.devSimulate || (d !== null && d <= checkIn.checkinRadiusMiles);
    });
    const notYetStarted = notDone
      .filter((t) => !arrivedAt[t.ticketNo])
      .map(withD)
      .sort(byDist)
      .map((x) => x.t);

    const ordered = [...inProgress, ...justDoneStillHere, ...notYetStarted];
    // A ticket could transiently satisfy more than one bucket above (e.g.
    // right at the instant Done is tapped) — de-dupe while keeping this
    // priority order, rather than showing the same ticket's page twice.
    const seen = new Set<string>();
    return ordered.filter((t) => (seen.has(t.ticketNo) ? false : (seen.add(t.ticketNo), true)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleTickets, checkIn.ticketPos, arrivedAt, doneAt, checkIn.devSimulate, checkIn.checkinRadiusMiles]);

  // Which ticket's page is currently shown. Auto-follows focusTickets[0]
  // (the nearest/most relevant, per the ranking above) — but not fighting
  // a technician who just used Prev/Next to deliberately browse elsewhere;
  // a 30s grace window after a manual nav lets the auto-follow catch up
  // again once they've had a chance to look around.
  const [selectedTicketNo, setSelectedTicketNo] = useState<string | null>(null);
  const lastManualNavRef = useRef<number>(0);
  useEffect(() => {
    if (focusTickets.length === 0) { setSelectedTicketNo(null); return; }
    const top = focusTickets[0].ticketNo;
    setSelectedTicketNo((prev) => {
      const prevStillValid = prev != null && focusTickets.some((t) => t.ticketNo === prev);
      if (!prevStillValid) return top; // selection fell out of the list (done/removed) — re-anchor
      const recentlyManual = Date.now() - lastManualNavRef.current < 30_000;
      return recentlyManual || prev === top ? prev! : top;
    });
  }, [focusTickets]);
  const selectedIndex = focusTickets.findIndex((t) => t.ticketNo === selectedTicketNo);
  const currentTicket = selectedIndex >= 0 ? focusTickets[selectedIndex] : focusTickets[0] ?? null;
  const goPrevTicket = () => {
    if (selectedIndex <= 0) return;
    lastManualNavRef.current = Date.now();
    setSelectedTicketNo(focusTickets[selectedIndex - 1].ticketNo);
  };
  const goNextTicket = () => {
    if (selectedIndex < 0 || selectedIndex >= focusTickets.length - 1) return;
    lastManualNavRef.current = Date.now();
    setSelectedTicketNo(focusTickets[selectedIndex + 1].ticketNo);
  };

  // Offline-readiness progress — how many of today's tickets have a cached
  // geocode yet (see useOnSiteCheckIn's geocoding effect, and
  // cacheTicketGeocode/offlineQueue.ts). Once every visible ticket has one,
  // the On-Site Check-In radius gate can run with zero network for all of
  // them, not just whichever happened to resolve first.
  const geocodeReadyCount = visibleTickets.filter((t) => checkIn.ticketPos[t.ticketNo] !== undefined).length;
  const geocodeTotal = visibleTickets.length;
  const offlineReady = geocodeTotal > 0 && geocodeReadyCount === geocodeTotal;

  return (
    <div data-tour="m-onsite" className="mtech-home-onsite">
      <div className="mh-onsite-head">
        <span className="mh-icon-tile" aria-hidden>
          <MapPin />
        </span>
        <div className="min-w-0 flex-1">
          <div className="mtech-home-onsite-title">On-Site Check-In</div>
          <div className="mh-onsite-sub">
            {visibleTickets.length === 0 ? "Nothing scheduled right now" : `${visibleTickets.length} ticket${visibleTickets.length === 1 ? "" : "s"} today`}
          </div>
        </div>
      </div>
      {checkinsLoadError && (
        <div className="mtech-home-clockerror">
          <span>Couldn't load your check-in status — Work Start is held until it loads so an in-progress ticket isn't re-stamped.</span>
          <button type="button" onClick={onRetryCheckins}>Retry</button>
        </div>
      )}
      {geocodeTotal > 0 && (
        <div style={{ margin: "0.1rem 0 0.6rem" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "0.68rem", color: offlineReady ? "#4ade80" : "#94a3b8", marginBottom: "0.25rem" }}>
            <span>{offlineReady ? "✓ Ready for offline" : "Preparing for offline…"}</span>
            <span>{geocodeReadyCount}/{geocodeTotal}</span>
          </div>
          <div style={{ height: "4px", borderRadius: "999px", background: "rgba(148,163,184,0.2)", overflow: "hidden" }}>
            <div
              style={{
                height: "100%",
                width: `${(geocodeReadyCount / geocodeTotal) * 100}%`,
                background: offlineReady ? "#4ade80" : "#3b82f6",
                borderRadius: "999px",
                transition: "width 0.3s ease",
              }}
            />
          </div>
        </div>
      )}
      {focusTickets.length === 0 || !currentTicket ? (
        <div className="mtech-home-onsite-empty">
          <span className="mh-empty-icon" aria-hidden>
            <CalendarCheck />
          </span>
          {visibleTickets.length === 0 ? "No active tickets to check into right now." : "Locating nearby tickets…"}
        </div>
      ) : (() => {
        const t = currentTicket;
        const dist = checkIn.distanceFor(t);
        const pos = checkIn.ticketPos[t.ticketNo];
        const geocoded = pos != null;
        const approx = pos?.approximate === true;
        const hereAt = arrivedAt[t.ticketNo];
        const finishedAt = doneAt[t.ticketNo];
        const stateUnknown = !checkinsLoaded;
        const inRadius = !ON_SITE_CHECKIN_GEOFENCE_ENABLED || checkIn.devSimulate || (dist !== null && !approx && dist <= checkIn.checkinRadiusMiles);
        const pending = !stateUnknown && !inRadius && !hereAt && !finishedAt;
        const fixIsCoarse = checkIn.fixAccuracyM != null && checkIn.fixAccuracyM > 1000;
        const gpsGivenUp = checkIn.stuckMode || fixIsCoarse;
        const locating = pending && checkIn.refiningFix && !checkIn.preciseFresh && geocoded && !approx && !gpsGivenUp;
        const reschedule = checkIn.reschedulesByTicketNo.get(`${t.ticketNo}|${t.schedule}`);
        return (
          <div className="mtech-home-onsite-list">
            {focusTickets.length > 1 && (
              <div className="mtech-home-onsite-pager">
                <button type="button" className="mtech-home-onsite-pager-btn" disabled={selectedIndex <= 0} onClick={goPrevTicket} aria-label="Previous ticket">
                  ‹
                </button>
                <span className="mtech-home-onsite-pager-count">{selectedIndex + 1} of {focusTickets.length}</span>
                <button type="button" className="mtech-home-onsite-pager-btn" disabled={selectedIndex >= focusTickets.length - 1} onClick={goNextTicket} aria-label="Next ticket">
                  ›
                </button>
              </div>
            )}
            <div key={t.ticketNo} className={`mtech-home-onsite-row${pending ? " mtech-home-onsite-row--pending" : ""}`}>
              <div className="mtech-home-onsite-info">
                <span className="mtech-home-onsite-location">{resolveLocation(t)}</span>
                <span className="mtech-home-onsite-ticket">
                  {t.ticketNo}
                  {reschedule && <span className="mtech-home-onsite-resched-badge">Resched</span>}
                </span>
                {reschedule ? (
                  <span className="mtech-home-onsite-resched-reason">{reschedule.reason}</span>
                ) : hereAt || finishedAt ? (
                  <span className="mtech-home-onsite-times">
                    {hereAt && `Here ${hereAt}`}
                    {hereAt && finishedAt && "  ·  "}
                    {finishedAt && `Done ${finishedAt}`}
                  </span>
                ) : (
                  (locating || !geocoded || dist !== null) && (
                    <span className="mtech-home-onsite-distance">
                      {locating
                        ? "Getting precise location…"
                        : !geocoded
                        ? "Address not on the map"
                        : approx
                        ? dist === null
                          ? "Approximate area only"
                          : `~${dist.toFixed(1)} mi from the mapped area`
                        : dist! < 0.1
                        ? "Almost there…"
                        : `${dist!.toFixed(1)} mi away`}
                    </span>
                  )
                )}
              </div>
              <CheckInActionRow t={t} checkIn={checkIn} />
            </div>
          </div>
        );
      })()}
      <div className="mtech-home-onsite-hint">
        {ON_SITE_CHECKIN_GEOFENCE_ENABLED
          ? "Work Start unlocks once your phone's GPS puts you at the customer's address (roughly within a few hundred metres, allowing for GPS and map accuracy)."
          : "Work Start is available for any ticket — you don't need to be at the address to check in."}
      </div>
      <div className="mtech-home-onsite-status-row">
        <span className={`mtech-home-onsite-status ${checkIn.consentConfirmed ? "is-ok" : "is-bad"}`}>
          {checkIn.consentConfirmed ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />} Consent
        </span>
        <span className={`mtech-home-onsite-status ${checkIn.sharingActive ? "is-ok" : "is-bad"}`}>
          {checkIn.sharingActive ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />} Sharing Location
        </span>
      </div>
      {checkIn.sharingReason && <div className="mtech-home-onsite-hint">{checkIn.sharingReason}</div>}
      {import.meta.env.DEV && ON_SITE_CHECKIN_GEOFENCE_ENABLED && (
        <button
          type="button"
          className="mtech-home-onsite-devbtn"
          onClick={() => checkIn.setDevSimulate((v) => !v)}
        >
          {checkIn.devSimulate ? "✓ " : ""}Dev: simulate in-radius (local only)
        </button>
      )}
    </div>
  );
}

// Home tab: high-level greeting + quick jumps to the same sidebar
// destinations so users can navigate without opening the drawer.
function MobileHomeView({
  userName,
  role,
  extraRoles,
  uid,
  profileId,
  todaysTickets,
  onHoldTickets,
  onOpenTicketsTab,
  onOpenOnHoldTab,
  showClockInTeam,
  clockInAllBranches,
  onOpenClockInTeam,
  onOpenTeamAttendance,
  onOpenTeamApprovals,
  onOpenItSupport,
  onOpenPayrollDispute,
  onOpenTimeOff,
  onOpenExpenses,
  onOpenCoachingLog,
  onOpenTicketTimeDispute,
  onOpenCorrection,
  onFixTimeOut,
  onOpenMeetings,
  onOpenTimecard,
  onOpenTicketAttendance,
  showBranchReport,
  onOpenBranchReport,
  arrivedAt,
  setArrivedAt,
  doneAt,
  setDoneAt,
  checkinsLoaded,
  checkinsLoadError,
  onRetryCheckins,
  viewingReportName,
  onExitReport,
  onSelfCheckedOut,
}: {
  userName: string;
  role: string | null;
  extraRoles?: string[];
  uid: string | null;
  profileId: string | null;
  todaysTickets: Ticket[];
  onHoldTickets: Ticket[];
  onOpenTicketsTab: () => void;
  onOpenOnHoldTab: () => void;
  showClockInTeam: boolean;
  /** Approval Chain top level — shows Clock In Team (all branches) even without a team of their own. */
  clockInAllBranches?: boolean;
  onOpenClockInTeam: () => void;
  onOpenTeamAttendance: () => void;
  onOpenTeamApprovals: () => void;
  onOpenItSupport: () => void;
  onOpenPayrollDispute: () => void;
  onOpenTimeOff: () => void;
  onOpenExpenses: () => void;
  onOpenCoachingLog: () => void;
  onOpenTicketTimeDispute: () => void;
  onOpenCorrection: () => void;
  /** Open Time Correction pre-filled with this date (missed Time Out banner). */
  onFixTimeOut: (date: string) => void;
  onOpenMeetings: () => void;
  onOpenTimecard: () => void;
  onOpenTicketAttendance: () => void;
  showBranchReport: boolean;
  onOpenBranchReport: () => void;
  arrivedAt: Record<string, string>;
  setArrivedAt: Dispatch<SetStateAction<Record<string, string>>>;
  doneAt: Record<string, string>;
  setDoneAt: Dispatch<SetStateAction<Record<string, string>>>;
  checkinsLoaded: boolean;
  checkinsLoadError: boolean;
  onRetryCheckins: () => void;
  /** Set when a self-role lead has drilled into a report — the ticket
   * stats below then reflect that report's day, and the on-site check-in
   * card (a write surface for whoever is physically on site) is hidden. */
  viewingReportName?: string | null;
  onExitReport?: () => void;
  /** Fired both when this viewer ATTEMPTS their own Check Out (to surface any pending trainee review that's now holding it) and again once it actually saves (or queued) successfully — see persistPunch. Used to trigger TraineeAttendanceMobileModal's check. */
  onSelfCheckedOut?: () => void;
}) {
  const hourNow = new Date().getHours();
  const greeting =
    hourNow < 12 ? "Good morning" : hourNow < 18 ? "Good afternoon" : "Good evening";

  // Same clock-in/meal data + rules as MobileTimecardView, so tapping a
  // card here is a real Time In/Out or Meal In/Out, not just a shortcut to
  // the Timecard tab. Confirmation is inline (tap to arm, tap Yes to
  // confirm) rather than a native window.confirm() popup, to match the
  // rest of this card-based UI instead of a plain OS dialog.
  const [requiredCheckIn, setRequiredCheckIn] = useState("");
  const [requiredCheckOut, setRequiredCheckOut] = useState("");
  const [workingHours, setWorkingHours] = useState<number | null>(null);
  const [mealMinutes, setMealMinutes] = useState<number | null>(null);
  const [scheduleTimezone, setScheduleTimezone] = useState<ScheduleTimezone>("CST");
  const [scheduleProfileId, setScheduleProfileId] = useState<string | null>(null);
  const [entry, setEntry] = useState<UITimeEntry>({ checkIn: "", checkOut: "", mealStart: "", mealEnd: "", notes: "" });
  const [saving, setSaving] = useState(false);
  // When the timecard fails to load we must NOT fall through to a blank punch
  // row — a tech who thinks their time reset would re-tap Time In and (before
  // savePunch) overwrite the real check-in. Show a retry instead.
  const [loadError, setLoadError] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  // "trainee" (profiles.employment_type — migration 0152) punches on this
  // exact same ClockCard, but every read/write below is redirected to
  // trainee_timecard_entries instead of the real timecard_entries, until
  // their direct manager approves the day from Attendance Monitoring's
  // "Trainee Attendance" tab.
  const [employmentType, setEmploymentType] = useState<"trainee" | "regular">("regular");
  const [directManagerId, setDirectManagerId] = useState<string | null>(null);
  const [traineeStatus, setTraineeStatus] = useState<TraineeTimecardStatus | null>(null);

  const now = new Date();
  // The employee's SCHEDULED work-day, not the phone's own local calendar
  // date — for a Philippines-based technician (policy: follows Central
  // Time business hours, not native Asia/Manila, see attendanceGrace.ts),
  // the phone's own date rolls over hours before Central's does, which
  // used to make today's already-saved check-in look missing (and later
  // in the shift, block Meal/Check-Out with a false "it's a new day" error)
  // once the two dates diverged mid-shift.
  const todayKey = zonedDateKey(now, scheduleTimezone);
  // Technicians see their own standing + the missed Time Out banner;
  // whoever can see the clock-in code handles the meetings list.
  // Primary OR extra role — e.g. a Technical Assistant Director who is also a Technician.
  const needsStanding = [role, ...(extraRoles ?? [])].some((r) => String(r ?? "").trim().toUpperCase() === "TECHNICIAN");
  const canSeeMeetings = useCanSeeClockInMeetings();

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    (async () => {
      try {
        const schedule = await getMyProfileSchedule(uid);
        if (cancelled) return;
        setRequiredCheckIn(schedule.requiredCheckIn);
        setRequiredCheckOut(schedule.requiredCheckOut);
        setWorkingHours(schedule.workingHours);
        setMealMinutes(schedule.mealMinutes);
        setScheduleTimezone(schedule.scheduleTimezone);
        setScheduleProfileId(schedule.profileId || null);
        setEmploymentType(schedule.employmentType);
        if (!schedule.profileId) { setLoadError(true); return; }
        if (schedule.employmentType === "trainee") {
          const e = await getTraineeEntryForDate(schedule.profileId, todayKey);
          if (cancelled) return;
          setEntry(e ? { checkIn: e.checkIn, checkOut: e.checkOut, mealStart: e.mealStart, mealEnd: e.mealEnd, notes: "" } : { checkIn: "", checkOut: "", mealStart: "", mealEnd: "", notes: "" });
          setTraineeStatus(e?.status ?? null);
          setLoadError(false);
          return;
        }
        // Year/month from todayKey (already zoned), not the phone's own
        // now.getFullYear()/getMonth() — see MobileTimecardView's identical
        // fix for why those can disagree right around a month boundary.
        const [zYear, zMonth] = todayKey.split("-").map(Number);
        const monthEntries = await getMonthEntries(schedule.profileId, zYear, zMonth - 1);
        if (cancelled) return;
        setEntry(monthEntries[todayKey] || { checkIn: "", checkOut: "", mealStart: "", mealEnd: "", notes: "" });
        setLoadError(false);
      } catch (e) {
        console.error("MobileHomeView: load today's entry failed", e);
        if (!cancelled) setLoadError(true);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, reloadNonce]);

  // Resolve the trainee's own direct manager once — only ever needed for a
  // trainee (a regular technician's punches never touch manager_id at all),
  // so this extra company-wide roster fetch is skipped entirely otherwise.
  useEffect(() => {
    if (employmentType !== "trainee" || !scheduleProfileId) return;
    let cancelled = false;
    getCompanyUsers()
      .then((all) => {
        if (cancelled) return;
        const me = all.find((p) => p.id === scheduleProfileId);
        if (!me) return;
        return resolveTeamLeadOrManager(me, all).then((mgr) => { if (!cancelled) setDirectManagerId(mgr?.id ?? null); });
      })
      .catch((err) => console.error("Failed to resolve direct manager:", err));
    return () => { cancelled = true; };
  }, [employmentType, scheduleProfileId]);

  // Stamps `field` with the server's own current instant (never the phone's
  // clock — see src/lib/serverTime.ts), converted into this technician's
  // scheduled timezone, so setting the phone's date/time can't fake a punch.
  // Same logic as MobileTimecardView.persistPunch — the two clock surfaces
  // must never disagree on where a punch's time comes from.
  // Best-effort phone-clock fallback, used ONLY once the safe server-time
  // path below has already failed and this punch is being queued for later
  // sync — with no network, getServerNow() itself is unreachable, so there
  // is no better time source available at the moment the tech actually
  // tapped the button.

  const persistPunch = async (field: keyof Pick<UITimeEntry, "checkIn" | "checkOut" | "mealStart" | "mealEnd">) => {
    if (!scheduleProfileId) {
      alert("Could not resolve your profile. Please re-login.");
      return;
    }
    // Reviewing a trainee now takes priority over this viewer's own sign-
    // out completing — if they still have a trainee day pending, Check Out
    // itself is held (not saved) until every one of those is Approved or
    // Rejected. The review screen pops up right here to make that
    // actionable, instead of just leaving them stuck with no explanation.
    if (field === "checkOut") {
      try {
        const pendingCount = await getPendingTraineeReviewCount(scheduleProfileId);
        if (pendingCount > 0) {
          onSelfCheckedOut?.();
          alert(`You have ${pendingCount} trainee day${pendingCount === 1 ? "" : "s"} awaiting your review — resolve ${pendingCount === 1 ? "it" : "them"} before you can time out.`);
          return;
        }
      } catch (err) {
        // Fail OPEN — a network hiccup checking for pending trainees must
        // never itself block a legitimate checkout.
        console.error("Failed to check pending trainee review before checkout:", err);
      }
    }
    setSaving(true);
    // Only true once the punch has genuinely landed somewhere (saved, or
    // queued for later sync) — a total failure (both the save AND the
    // offline queue itself failing) must not trigger the trainee review
    // below, since nothing about this checkout actually went through.
    let persisted = false;
    try {
      if (isManualOfflineModeActive()) throw new Error("Offline mode simulator is on — skipping real write");
      const serverNow = await getServerNow();
      const workDate = zonedDateKey(serverNow, scheduleTimezone);
      const time = zonedTimeString(serverNow, scheduleTimezone);
      if (workDate !== todayKey) {
        alert("It's now a new day — please reopen the app and try again.");
        return;
      }
      // Single-column upsert — never re-writes the sibling punches from this
      // (possibly stale) local copy. See savePunch's doc comment.
      if (employmentType === "trainee") {
        await saveTraineePunch(scheduleProfileId, workDate, field, time, directManagerId);
        setTraineeStatus((prev) => (prev === "rejected" ? "pending" : prev ?? "pending"));
      } else {
        await savePunch(scheduleProfileId, workDate, field, time);
      }
      setEntry((prev) => ({ ...prev, [field]: time }));
      persisted = true;
    } catch (e) {
      // Offline punches are BLOCKED: a punch is only ever stamped with the
      // server's clock. The old fallback queued it with the phone's own
      // clock, which anyone could fake (airplane mode + change the time).
      console.warn("MobileHomeView: punch not saved (no server time / offline)", e);
      const offline = (typeof navigator !== "undefined" && navigator.onLine === false) || isManualOfflineModeActive();
      alert(
        offline
          ? "You're offline. Time In / Meal In / Meal Out / Time Out need an internet connection — connect to Wi-Fi or mobile data and tap again."
          : `Couldn't save your punch — please check your connection and tap again. (${e instanceof Error ? e.message : "Unknown error"})`
      );
    } finally {
      setSaving(false);
    }
    // Tied specifically to THIS viewer's own Check Out (not Time In/Meal),
    // and only once it actually went through. By this point the pending-
    // review gate above has already let this checkout proceed — reaching
    // here means there was nothing pending, or it's a no-op re-check. A
    // manager with no trainees just gets a no-op fetch that finds nothing —
    // see TraineeAttendanceMobileModal's own trigger effect.
    if (persisted && field === "checkOut") onSelfCheckedOut?.();
  };

  const canTimeIn = !loadError && !entry.checkIn && !saving;
  const canTimeOut = !loadError && !!entry.checkIn && !entry.checkOut && !saving;
  const canMealIn = !loadError && !!entry.checkIn && !entry.checkOut && !entry.mealStart && !saving;
  const canMealOut = !loadError && !!entry.mealStart && !entry.mealEnd && !saving;

  // Self-correct an accidental punch, right from the Home card — this arms
  // REMOVING an existing punch (separate from actually making one below,
  // which now fires immediately on tap, no confirm step). See
  // canEditPunch's doc comment for which punch is actually removable at any
  // moment (only the most-recently-made one in the Check In -> Meal In ->
  // Meal Out -> Check Out chain).
  type RemoveConfirmCard = "checkIn" | "checkOut" | "mealStart" | "mealEnd" | null;
  const [confirmRemoveCard, setConfirmRemoveCard] = useState<RemoveConfirmCard>(null);
  const [clearingField, setClearingField] = useState<PunchField | null>(null);
  const removeArmTimerRef = useRef<number | null>(null);
  const armRemove = (card: RemoveConfirmCard) => {
    if (removeArmTimerRef.current) window.clearTimeout(removeArmTimerRef.current);
    setConfirmRemoveCard(card);
    removeArmTimerRef.current = window.setTimeout(() => setConfirmRemoveCard(null), 4000);
  };
  const cancelRemove = () => {
    if (removeArmTimerRef.current) window.clearTimeout(removeArmTimerRef.current);
    setConfirmRemoveCard(null);
  };
  useEffect(() => () => { if (removeArmTimerRef.current) window.clearTimeout(removeArmTimerRef.current); }, []);

  const handleClearPunch = async (field: PunchField) => {
    if (!scheduleProfileId || saving || clearingField) return;
    cancelRemove();
    setClearingField(field);
    try {
      if (employmentType === "trainee") {
        await clearTraineePunch(scheduleProfileId, todayKey, field);
      } else {
        await clearPunch(scheduleProfileId, todayKey, field);
      }
      setEntry((prev) => ({ ...prev, [field]: "" }));
    } catch (e) {
      console.error("MobileHomeView: clear punch failed", e);
      alert(`Failed to remove: ${e instanceof Error ? e.message : "Unknown error"}`);
    } finally {
      setClearingField(null);
    }
  };

  // Field staff enter today's company code from HR before Time In is stamped (migration 0344).
  const [codePromptOpen, setCodePromptOpen] = useState(false);
  const handleTimeIn = async () => {
    if (!canTimeIn) return;
    let needCode: boolean;
    try {
      needCode = await isClockInCodeRequired();
    } catch {
      alert("Time In needs a connection to check today's clock-in code. Try again when you have signal.");
      return;
    }
    if (needCode) setCodePromptOpen(true);
    else void persistPunch("checkIn");
  };

  const handleTimeOut = () => {
    if (!canTimeOut) return;
    void persistPunch("checkOut");
  };

  const handleMealIn = () => {
    if (!canMealIn) return;
    if ((!requiredCheckIn || !requiredCheckOut) && !workingHours) {
      alert("No scheduled shift is set for your account. Contact your admin to set your required schedule.");
      return;
    }
    const scheduledShift = resolveScheduledShiftHours(requiredCheckIn, requiredCheckOut, workingHours, mealMinutes);
    if (scheduledShift <= 6) {
      alert(`Meal break is only available for scheduled shifts of more than 6 hours. Your scheduled shift is ${scheduledShift.toFixed(1)} hours.`);
      return;
    }
    void persistPunch("mealStart");
  };

  const handleMealOut = () => {
    if (!canMealOut) return;
    void persistPunch("mealEnd");
  };

  const menuTiles = [
    // Manager-only team tiles lead the grid, per the user's explicit call —
    // a manager cares about their team's pending items/attendance before
    // their own self-service requests below.
    {
      key: "teamapprovals", label: "Team Approvals",
      description: "Pending trainee days, time corrections, and PTO for your team",
      onClick: onOpenTeamApprovals, show: showClockInTeam,
    },
    {
      key: "clockinteam", label: "Clock In Team",
      description: "Your team's technicians, today",
      onClick: onOpenClockInTeam, show: showClockInTeam || !!clockInAllBranches,
    },
    {
      key: "teamattendance", label: "Team Attendance",
      description: "Your team's check-in/out and attendance, today",
      onClick: onOpenTeamAttendance, show: showClockInTeam,
    },
    {
      key: "correction", label: "Time Correction",
      description: "Request a fix to a check-in, check-out, or meal punch",
      onClick: onOpenCorrection, show: true,
    },
    {
      key: "timeoff", label: "File PTO or Leave",
      description: "Request PTO, sick leave, or unpaid time off",
      onClick: onOpenTimeOff, show: true,
    },
    {
      key: "expenses", label: "My Expenses",
      description: "Send an expense with its receipt and track your reimbursement",
      onClick: onOpenExpenses, show: true,
    },
    {
      key: "tickettimedispute", label: "Ticket Time Dispute",
      description: "Report a failed check-in, or a ticket that got rescheduled",
      onClick: onOpenTicketTimeDispute, show: true,
    },
    {
      key: "payrolldispute", label: "Payroll Dispute",
      description: "Dispute a pay period and track your own requests",
      onClick: onOpenPayrollDispute, show: true,
    },
    {
      key: "itsupport", label: "IT Support",
      description: "Submit a ticket and track your own requests",
      onClick: onOpenItSupport, show: true,
    },
    {
      key: "timecard", label: "Monitor My Attendance",
      description: "See your monthly check-in/out calendar",
      onClick: onOpenTimecard, show: true,
    },
    {
      key: "ticketattendance", label: "Ticket Attendance",
      description: "Who checked into their scheduled tickets today",
      onClick: onOpenTicketAttendance, show: true,
    },
    {
      key: "coachinglog", label: "Coaching Log",
      description: "Coaching sessions to fill in and sign",
      onClick: onOpenCoachingLog, show: !viewingReportName && coachingRank("tech", role) !== null,
    },
    {
      key: "branchreport", label: "Daily Report",
      description: "Branch notes and urgency, updated daily",
      onClick: onOpenBranchReport, show: showBranchReport,
    },
  ].filter((t) => t.show);

  return (
    <div className="mtech-scroll mtech-home">
      {viewingReportName ? (
        <button type="button" className="mtech-home-reportbanner" onClick={onExitReport}>
          <span>Viewing <strong>{viewingReportName}</strong>'s day</span>
          <span className="mtech-home-reportbanner-back">‹ Back to my day</span>
        </button>
      ) : null}
      <HomeHero
        name={viewingReportName || userName}
        greeting={greeting}
        tracking={!!viewingReportName}
        assignedToday={todaysTickets.length}
        onHold={onHoldTickets.length}
        onOpenTickets={onOpenTicketsTab}
        onOpenOnHold={onOpenOnHoldTab}
        topRight={!viewingReportName && canSeeMeetings ? <TodaysClockInCodeCard compact /> : null}
      >
      {/* The punch buttons live inside the hero card, under a divider. */}
      {viewingReportName ? null : loadError ? (
        <div className="mtech-home-clockerror">
          <span>Couldn't load your timecard — your punches are safe, this is just the display.</span>
          <button type="button" onClick={() => { setLoadError(false); setReloadNonce((n) => n + 1); }}>Retry</button>
        </div>
      ) : (
      <div data-tour="m-clock" className="mh-clockrow">
        {codePromptOpen && scheduleProfileId && (
          <ClockInCodePrompt
            profileId={scheduleProfileId}
            onVerified={async () => {
              // Stamp, then reload today's entry so the Time In card shows the exact saved time.
              await persistPunch("checkIn");
              setCodePromptOpen(false);
              setReloadNonce((n) => n + 1);
            }}
            onCancel={() => setCodePromptOpen(false)}
          />
        )}
        <ClockCircle
          label="Time In" value={entry.checkIn ? entry.checkIn.slice(0, 5) : ""} tone="in"
          canAct={canTimeIn}
          onTap={handleTimeIn}
          removable={!!entry.checkIn && canEditPunch(entry, "checkIn")}
          removeArmed={confirmRemoveCard === "checkIn"} removing={clearingField === "checkIn"}
          onRequestRemove={() => armRemove("checkIn")} onConfirmRemove={() => void handleClearPunch("checkIn")} onCancelRemove={cancelRemove}
        />
        <ClockCircle
          label="Meal In" value={entry.mealStart ? entry.mealStart.slice(0, 5) : ""} tone="meal"
          canAct={canMealIn}
          onTap={handleMealIn}
          removable={!!entry.mealStart && canEditPunch(entry, "mealStart")}
          removeArmed={confirmRemoveCard === "mealStart"} removing={clearingField === "mealStart"}
          onRequestRemove={() => armRemove("mealStart")} onConfirmRemove={() => void handleClearPunch("mealStart")} onCancelRemove={cancelRemove}
        />
        <ClockCircle
          label="Meal Out" value={entry.mealEnd ? entry.mealEnd.slice(0, 5) : ""} tone="meal"
          canAct={canMealOut}
          onTap={handleMealOut}
          removable={!!entry.mealEnd && canEditPunch(entry, "mealEnd")}
          removeArmed={confirmRemoveCard === "mealEnd"} removing={clearingField === "mealEnd"}
          onRequestRemove={() => armRemove("mealEnd")} onConfirmRemove={() => void handleClearPunch("mealEnd")} onCancelRemove={cancelRemove}
        />
        <ClockCircle
          label="Time Out" value={entry.checkOut ? entry.checkOut.slice(0, 5) : ""} tone="out"
          canAct={canTimeOut}
          onTap={handleTimeOut}
          removable={!!entry.checkOut && canEditPunch(entry, "checkOut")}
          removeArmed={confirmRemoveCard === "checkOut"} removing={clearingField === "checkOut"}
          onRequestRemove={() => armRemove("checkOut")} onConfirmRemove={() => void handleClearPunch("checkOut")} onCancelRemove={cancelRemove}
        />
      </div>
      )}
      </HomeHero>

      {employmentType === "trainee" && traineeStatus && traineeStatus !== "approved" && (
        <div className="mtech-home-clockerror">
          <span>
            {traineeStatus === "rejected"
              ? "Your manager sent this day back — punch again to resubmit for approval."
              : "Pending your manager's approval — this won't appear on your official timecard until then."}
          </span>
        </div>
      )}

      {/* Missed Time Out fix-it banner — urgent (fix before Time In), so right under the first card. */}
      {!viewingReportName && scheduleProfileId && needsStanding && (
        <FixTimeOutBanner profileId={scheduleProfileId} today={todayKey} onFix={onFixTimeOut} />
      )}

      {!viewingReportName && <SectionHead title="Today's ticket" />}
      {!viewingReportName && (
        <HomeOnSiteCard
          tickets={todaysTickets}
          userName={userName}
          role={role}
          profileId={profileId}
          arrivedAt={arrivedAt}
          setArrivedAt={setArrivedAt}
          doneAt={doneAt}
          setDoneAt={setDoneAt}
          checkinsLoaded={checkinsLoaded}
          checkinsLoadError={checkinsLoadError}
          onRetryCheckins={onRetryCheckins}
        />
      )}

      {/* The tech's own Technician Performance standing (collapsed to the rank by default), then meetings. */}
      {!viewingReportName && scheduleProfileId && needsStanding && (
        <MyStandingCard profileId={scheduleProfileId} today={todayKey} />
      )}
      {!viewingReportName && canSeeMeetings && (
        <MeetingsRequiredCard onOpen={onOpenMeetings} />
      )}

      <SectionHead title="Shortcuts" />
      <div className="mh-shortcuts">
        {menuTiles.map((t) => (
          <ShortcutCircle key={t.key} id={t.key} label={t.label} onClick={t.onClick} tourId={`m-tile-${t.key}`} />
        ))}
      </div>
    </div>
  );
}

// Payroll tab: same real payslip data (getMyPayslips) and status mapping
// as the /timecard MobilePayrollPage, so users get the same numbers from
// either entry point.
interface MobilePayRowInline {
  id: string;
  periodLabel: string;
  periodEnd: string;
  amount: number;
  status: ReturnType<typeof payslipStatusLabel>;
  payslip: MyPayslipRow;
}

function MobilePayrollView({
  userName,
  profileId,
  uid,
  role,
  extraRoles,
}: {
  userName: string;
  profileId: string | null;
  uid: string | null;
  role: string | null;
  extraRoles?: string[] | null;
}) {
  const [payslips, setPayslips] = useState<MyPayslipRow[]>([]);
  /** The run whose payslip PDF is being built. */
  const [stubBusy, setStubBusy] = useState<string | null>(null);
  /** The pay period open in the payslip viewer. */
  const [viewing, setViewing] = useState<MobilePayRowInline | null>(null);
  /** Built payslips by run (an Error when it couldn't be built), so View and Download build once. */
  const [docByRun, setDocByRun] = useState<Record<string, EmployeePayslipData | Error>>({});
  const [loading, setLoading] = useState(true);
  // Technicians are paid per completed repair ticket (Tech Payroll on the
  // Accounting Dashboard) instead of hourly — same piece-rate categories
  // shown there, not the generic Hours/OT/Regular Pay breakdown below,
  // which doesn't mean anything for piece-rate pay.
  const isTech = normalizeRole(role || "") === "TECHNICIAN";
  const [assignedBranch, setAssignedBranch] = useState("");
  const [breakdownByRun, setBreakdownByRun] = useState<
    Record<string, TechPayrollBreakdown | "loading" | "error">
  >({});

  useEffect(() => {
    let cancelled = false;
    if (!profileId) {
      setPayslips([]);
      setLoading(false);
      return;
    }
    (async () => {
      setLoading(true);
      try {
        const rows = await getMyPayslips(profileId);
        if (!cancelled) setPayslips(rows);
      } catch (e) {
        console.error("payroll: load payslips failed", e);
        if (!cancelled) setPayslips([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [profileId]);

  useEffect(() => {
    if (!isTech || !uid) return;
    let cancelled = false;
    getMyFullProfile(uid).then((p) => { if (!cancelled) setAssignedBranch(p?.assignedBranch || ""); });
    return () => { cancelled = true; };
  }, [isTech, uid]);

  /** The same payslip Employee Self Service shows (lib/myPayslipDocument.ts), built once per run. */
  const payslipFor = async (row: MobilePayRowInline): Promise<EmployeePayslipData> => {
    const have = docByRun[row.id];
    if (have && !(have instanceof Error)) return have;
    if (!profileId) throw new Error("Your profile isn't loaded yet.");
    try {
      const data = await buildMyPayslipData({ profileId, uid, role, extraRoles, displayName: userName, payslip: row.payslip });
      setDocByRun((prev) => ({ ...prev, [row.id]: data }));
      return data;
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      setDocByRun((prev) => ({ ...prev, [row.id]: err }));
      throw err;
    }
  };

  const openPayslip = (row: MobilePayRowInline) => {
    setViewing(row);
    if (docByRun[row.id] instanceof Error) setDocByRun((prev) => { const next = { ...prev }; delete next[row.id]; return next; });
    void payslipFor(row).catch(() => {});
    if (isTech) void loadBreakdown(row);
  };

  const loadBreakdown = async (row: MobilePayRowInline) => {
    if (breakdownByRun[row.id] || !profileId) return;
    setBreakdownByRun((prev) => ({ ...prev, [row.id]: "loading" }));
    try {
      const breakdown = await getTechPayrollBreakdown(
        profileId,
        userName,
        assignedBranch,
        row.payslip.periodStart,
        row.payslip.periodEnd,
      );
      setBreakdownByRun((prev) => ({ ...prev, [row.id]: breakdown }));
    } catch (e) {
      console.error("payroll: tech breakdown failed", e);
      setBreakdownByRun((prev) => ({ ...prev, [row.id]: "error" }));
    }
  };

  // "YYYY-MM-DD" read as a LOCAL date — new Date("2026-09-27") is midnight
  // UTC, which is still 9/26 in US time, so periods showed a day early.
  const fmtDate = (iso: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US");
  };

  const rows = useMemo<MobilePayRowInline[]>(
    () =>
      payslips.map((p) => ({
        id: p.runId,
        periodLabel: `${fmtDate(p.periodStart)} – ${fmtDate(p.periodEnd)}`,
        periodEnd: p.periodEnd,
        amount: p.netPay,
        status: payslipStatusLabel(p.status),
        payslip: p,
      })),
    [payslips],
  );

  const totalPaid = rows.filter((r) => r.status === "Paid").reduce((s, r) => s + r.amount, 0);
  const totalPending = rows.filter((r) => r.status !== "Paid").reduce((s, r) => s + r.amount, 0);

  return (
    <div className="mtech-scroll mtech-payroll">
      <div className="mtech-payroll-heading">
        <div className="mtech-payroll-name">{userName}</div>
        <div className="mtech-payroll-sub">
          {rows.length > 0 ? `${rows.length} pay period${rows.length === 1 ? "" : "s"}` : "Pay history"}
        </div>
      </div>

      <div className="mtech-payroll-summary">
        <div className="mtech-payroll-card">
          <div className="mtech-payroll-card-label">Paid</div>
          <div className="mtech-payroll-card-value paid">${totalPaid.toFixed(2)}</div>
        </div>
        <div className="mtech-payroll-card">
          <div className="mtech-payroll-card-label">Pending</div>
          <div className="mtech-payroll-card-value pending">${totalPending.toFixed(2)}</div>
        </div>
      </div>

      <MobilePublishedPaystubs profileId={profileId} />

      {rows.length > 0 && <div className="mtech-payroll-section-title">Pay periods</div>}
      {loading && <div className="mtech-muted">Loading payroll…</div>}
      {!loading && rows.length === 0 && (
        <div className="mtech-muted">No payroll runs yet.</div>
      )}

      <div className="mtech-payroll-list">
        {rows.map((row) => (
          <div key={row.id} className="mtech-payroll-row">
            <div className="mtech-payroll-row-head">
              <div className="mtech-payroll-row-date">{row.periodLabel}</div>
              <div className={`mtech-payroll-status mtech-payroll-status-${row.status.toLowerCase().replace(/\s+/g, "-")}`}>
                {row.status}
              </div>
            </div>
            <div className="mtech-payroll-row-body">
              <div className="mtech-payroll-row-amount">${row.amount.toFixed(2)}</div>
              <div className="mtech-payroll-row-actions">
                <button type="button" className="mtech-payroll-action" onClick={() => openPayslip(row)}>
                  View
                </button>
                <button
                  type="button"
                  className="mtech-payroll-action mtech-payroll-action-secondary"
                  disabled={!profileId || stubBusy !== null}
                  onClick={async () => {
                    // The same payslip Employee Self Service shows, as a PDF (lib/myPayslipDocument.ts).
                    if (!profileId || stubBusy) return;
                    setStubBusy(row.id);
                    try {
                      await downloadPayslipPdf(await payslipFor(row));
                    } catch (e) {
                      alert(`Couldn't build the pay stub: ${e instanceof Error ? e.message : "Unknown error"}`);
                    } finally {
                      setStubBusy(null);
                    }
                  }}
                >
                  {stubBusy === row.id ? "Preparing…" : "Download"}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <p className="mtech-payroll-note">
        Payroll is issued per pay period. If an amount looks wrong, reach out to your branch manager or HR.
      </p>

      {viewing && (
        <PayslipViewerSheet
          title={viewing.periodLabel}
          status={viewing.status}
          data={docByRun[viewing.id] ?? null}
          // Technicians: their piece-rate breakdown (Tech Payroll) above the payslip, as View used to show.
          extra={isTech ? <TechPayrollBreakdownPanel entry={breakdownByRun[viewing.id]} netPay={viewing.amount} payslip={viewing.payslip} /> : undefined}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}

/**
 * The paystubs Accounting published to this employee (Accounting → Paystubs,
 * migration 0418) — the mobile copy of Self Service → My Files. RLS returns
 * only the caller's own published files; each opens through a short-lived
 * signed link. View and Download navigate in the same tab: a window opened
 * after an await is blocked as a pop-up on phones.
 */
function MobilePublishedPaystubs({ profileId }: { profileId: string | null }) {
  const [files, setFiles] = useState<EmployeeFileRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    getMyEmployeeFiles(profileId)
      .then((rows) => { if (!cancelled) setFiles(rows); })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Couldn't load your paystubs.");
        setFiles([]);
      });
    return () => { cancelled = true; };
  }, [profileId]);

  const fmt = (iso: string | null) => {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-");
    return `${m}/${d}/${y}`;
  };

  const open = async (f: EmployeeFileRow, download: boolean) => {
    setOpening(f.id);
    setError(null);
    try {
      const url = await getEmployeeFileUrl(f.storagePath, download ? `${f.title}${f.payDate ? ` ${f.payDate}` : ""}.pdf` : undefined);
      window.location.href = url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't open the paystub.");
    } finally {
      setOpening(null);
    }
  };

  return (
    <>
      <div className="mtech-payroll-section-title">Paystubs from Accounting</div>
      {error && <div className="mtech-muted mtech-payroll-error">{error}</div>}
      {files === null ? (
        <div className="mtech-muted">Loading paystubs…</div>
      ) : files.length === 0 ? (
        <div className="mtech-muted">No paystubs yet. They show here once Accounting sends them.</div>
      ) : (
        <div className="mtech-payroll-list">
          {files.map((f) => (
            <div key={f.id} className="mtech-payroll-row">
              <div className="mtech-payroll-row-head">
                <div className="mtech-payroll-row-date">Pay date {fmt(f.payDate)}</div>
                <div className="mtech-payroll-status mtech-payroll-status-paid">{f.replacesId ? "Corrected" : "Paystub"}</div>
              </div>
              <div className="mtech-payroll-row-body">
                <div className="mtech-payroll-sub" style={{ marginTop: 0 }}>
                  {f.periodStart ? `Period ${fmt(f.periodStart)} – ${fmt(f.periodEnd)}` : f.title}
                </div>
                <div className="mtech-payroll-row-actions">
                  <button type="button" className="mtech-payroll-action" disabled={opening === f.id} onClick={() => void open(f, false)}>
                    {opening === f.id ? "Opening…" : "View"}
                  </button>
                  <button type="button" className="mtech-payroll-action mtech-payroll-action-secondary" disabled={opening === f.id} onClick={() => void open(f, true)}>
                    Download
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** Inline expand panel for a technician's Tech Payroll piece-rate breakdown
 * — same categories as the Accounting Dashboard's Tech Payroll tab. Net Pay
 * shown here is always the row's own real payslip amount (what was actually
 * paid), never the live-recomputed total, since Finance may have adjusted
 * things after the run was generated. */
function TechPayrollBreakdownPanel({
  entry,
  netPay,
  payslip,
}: {
  entry: TechPayrollBreakdown | "loading" | "error" | undefined;
  netPay: number;
  /** For Total Payment and the reimbursement / deduction / tax lines between it and Net Pay. */
  payslip?: MyPayslipRow;
}) {
  if (!entry || entry === "loading") {
    return <div className="mtech-payroll-breakdown mtech-muted">Loading breakdown…</div>;
  }
  if (entry === "error") {
    return <div className="mtech-payroll-breakdown mtech-muted">Couldn't load the breakdown for this period.</div>;
  }
  const ratioPct = entry.ticketsAssigned > 0 ? (entry.ticketsCompleted / entry.ticketsAssigned) * 100 : null;
  // Same Math.max(1, ...) denominator floor AccountingDashboard.tsx uses,
  // so a zero-working-days edge case reads identically on both surfaces.
  const avgComp = entry.ticketsCompleted / Math.max(1, entry.workingDays);
  const line = (label: string, value: string) => (
    <div className="mtech-payroll-breakdown-row">
      <span className="mtech-payroll-breakdown-label">{label}</span>
      <span className="mtech-payroll-breakdown-value">{value}</span>
    </div>
  );
  return (
    <div className="mtech-payroll-breakdown">
      {line("Tickets Completed", String(entry.ticketsCompleted))}
      {line("Tickets Assigned", String(entry.ticketsAssigned))}
      {line("Ratio", ratioPct === null ? "—" : `${ratioPct.toFixed(0)}%`)}
      {line("Avg. Comp.", avgComp.toFixed(2))}
      {line("2 Man Job", `$${entry.techCategoryPay.twoManJob.toFixed(2)}`)}
      {line("Back Tub", `$${entry.techCategoryPay.backTub.toFixed(2)}`)}
      {line("Sealed System", `$${entry.techCategoryPay.sealedSystem.toFixed(2)}`)}
      {line("Sealed System (R600)", `$${entry.techCategoryPay.sealedSystemR600.toFixed(2)}`)}
      {line("Two Tech", `${entry.twoTechCount} · $${entry.twoTechPay.toFixed(2)}`)}
      {line("Mileage", `${entry.mileage} mi · $${entry.mileagePay.toFixed(2)}`)}
      {line("Training Paid", `$${entry.trainingPay.toFixed(2)}`)}
      {entry.completedTicketsPay > 0 && line("Completed Tickets Rate", `$${entry.completedTicketsPay.toFixed(2)}`)}
      {payslip && payslip.adjustments.length > 0 && (
        <>
          {line("Total Payment", `$${payslip.grossPay.toFixed(2)}`)}
          {payslip.adjustments.map((a, i) => (
            <div key={i} className="mtech-payroll-breakdown-row">
              <span className="mtech-payroll-breakdown-label">{a.description || (a.kind === "tax" ? "Tax" : a.kind === "deduction" ? "Deduction" : "Reimbursement")}</span>
              <span className="mtech-payroll-breakdown-value">{a.kind === "reimbursement" ? "+" : "−"}${a.amount.toFixed(2)}</span>
            </div>
          ))}
        </>
      )}
      <div className="mtech-payroll-breakdown-row mtech-payroll-breakdown-total">
        <span className="mtech-payroll-breakdown-label">Net Pay</span>
        <span className="mtech-payroll-breakdown-value">${netPay.toFixed(2)}</span>
      </div>
    </div>
  );
}

// Timecard tab: a calendar of this technician's own past timecards,
// reached from the profile menu — punching in/out itself lives on the Home
// landing page's own clock card (ClockCard, above), so this is purely a
// read-only history view, not a second punch clock. Month navigation +
// PTO overlay mirror desktop's FullTimecardPage (routes/timecard.tsx), just
// without the edit modal — nothing here can be changed.
function MobileTimecardView({
  uid: _uid,
  profileId,
  userName: _userName,
  onDispute,
}: {
  uid: string | null;
  profileId: string | null;
  userName: string;
  onDispute: (dateKey: string) => void;
}) {
  const toKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const today = new Date();
  const todayKey = toKey(today);

  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(today.getMonth());
  const [entries, setEntries] = useState<Record<string, UITimeEntry>>({});
  const [myApprovedPto, setMyApprovedPto] = useState<PtoRequestRow[]>([]);
  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profileId) return;
    getCompanyPtoRequests()
      .then((all) => setMyApprovedPto(all.filter((r) => r.profileId === profileId && r.status === "approved")))
      .catch((e) => console.error("MobileTimecardView: load PTO failed", e));
  }, [profileId]);

  useEffect(() => {
    if (!profileId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getMonthEntries(profileId, currentYear, currentMonth)
      .then((map) => { if (!cancelled) setEntries(map); })
      .catch((e) => {
        console.error("MobileTimecardView: load month failed", e);
        if (!cancelled) setEntries({});
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [profileId, currentYear, currentMonth]);

  const changeMonth = (dir: number) => {
    let m = currentMonth + dir;
    let y = currentYear;
    if (m > 11) { m = 0; y++; }
    if (m < 0) { m = 11; y--; }
    setCurrentMonth(m);
    setCurrentYear(y);
  };

  const timeDiff = (t1: string, t2: string): number => {
    if (!t1 || !t2) return 0;
    const [h1, m1, s1 = 0] = t1.split(":").map(Number);
    const [h2, m2, s2 = 0] = t2.split(":").map(Number);
    return (h2 * 3600 + m2 * 60 + s2 - (h1 * 3600 + m1 * 60 + s1)) / 3600;
  };

  const ptoForDate = (dateKey: string) => myApprovedPto.find((r) => dateKey >= r.startDate && dateKey <= r.endDate);

  const monthLabel = new Date(currentYear, currentMonth, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const selectedLabel = new Date(`${selectedDate}T00:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

  // Sunday-first 6-week grid, same construction FullTimecardPage uses.
  const firstDay = new Date(currentYear, currentMonth, 1);
  const lastDay = new Date(currentYear, currentMonth + 1, 0);
  const cursor = new Date(firstDay);
  cursor.setDate(cursor.getDate() - cursor.getDay());
  const end = new Date(lastDay);
  end.setDate(end.getDate() + (6 - end.getDay()));
  const calendarDays: Date[] = [];
  for (const d = new Date(cursor); d <= end; d.setDate(d.getDate() + 1)) calendarDays.push(new Date(d));

  const selectedEntry = entries[selectedDate];
  const selectedPto = ptoForDate(selectedDate);
  const selectedHours = selectedEntry?.checkIn && selectedEntry?.checkOut
    ? Math.max(0, timeDiff(selectedEntry.checkIn, selectedEntry.checkOut) - (selectedEntry.mealStart && selectedEntry.mealEnd ? timeDiff(selectedEntry.mealStart, selectedEntry.mealEnd) : 0))
    : null;

  return (
    <div data-tour="m-view-timecard" className="mtech-scroll mtech-timecard">
      <div className="mtech-cal-nav">
        <button type="button" className="mtech-cal-nav-btn" onClick={() => changeMonth(-1)} aria-label="Previous month">
          <ChevronLeft className="mtech-cal-nav-icon" />
        </button>
        <div className="mtech-cal-month-label">{monthLabel}</div>
        <button type="button" className="mtech-cal-nav-btn" onClick={() => changeMonth(1)} aria-label="Next month">
          <ChevronRight className="mtech-cal-nav-icon" />
        </button>
      </div>

      {loading ? (
        <div className="mtech-muted">Loading timecard…</div>
      ) : (
        <>
          <div className="mtech-cal-grid">
            {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
              <div key={d} className="mtech-cal-weekday">{d}</div>
            ))}
            {calendarDays.map((day) => {
              const dateKey = toKey(day);
              const isOtherMonth = day.getMonth() !== currentMonth;
              const entry = entries[dateKey];
              const pto = ptoForDate(dateKey);
              const classes = [
                "mtech-cal-day",
                isOtherMonth && "other-month",
                dateKey === todayKey && "today",
                dateKey === selectedDate && "selected",
              ].filter(Boolean).join(" ");
              return (
                <button
                  key={dateKey}
                  type="button"
                  className={classes}
                  disabled={isOtherMonth}
                  onClick={() => setSelectedDate(dateKey)}
                >
                  <span className="mtech-cal-day-num">{day.getDate()}</span>
                  <span className="mtech-cal-day-dots">
                    {pto ? (
                      <span className="mtech-cal-dot pto" />
                    ) : (
                      <>
                        {entry?.checkIn && <span className="mtech-cal-dot in" />}
                        {entry?.checkOut && <span className="mtech-cal-dot out" />}
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mtech-timecard-heading">
            <div className="mtech-cal-detail-date">{selectedLabel}</div>
            {selectedPto ? (
              <div className="mtech-cal-detail-pto">PTO Approved — {PTO_TYPE_LABELS[selectedPto.ptoType]}</div>
            ) : selectedEntry?.checkIn || selectedEntry?.checkOut ? (
              <>
                <div className="mtech-timecard-summary">
                  <div className="mtech-timecard-card">
                    <div className="mtech-timecard-card-label">Check In</div>
                    <div className="mtech-timecard-card-value in">{selectedEntry.checkIn ? selectedEntry.checkIn.slice(0, 5) : "—"}</div>
                  </div>
                  <div className="mtech-timecard-card">
                    <div className="mtech-timecard-card-label">Check Out</div>
                    <div className="mtech-timecard-card-value out">{selectedEntry.checkOut ? selectedEntry.checkOut.slice(0, 5) : "—"}</div>
                  </div>
                  <div className="mtech-timecard-card">
                    <div className="mtech-timecard-card-label">Meal Start</div>
                    <div className="mtech-timecard-card-value meal">{selectedEntry.mealStart ? selectedEntry.mealStart.slice(0, 5) : "—"}</div>
                  </div>
                  <div className="mtech-timecard-card">
                    <div className="mtech-timecard-card-label">Meal End</div>
                    <div className="mtech-timecard-card-value meal">{selectedEntry.mealEnd ? selectedEntry.mealEnd.slice(0, 5) : "—"}</div>
                  </div>
                </div>
                {selectedHours !== null && <div className="mtech-timecard-hours">{selectedHours.toFixed(1)}h worked</div>}
              </>
            ) : (
              <div className="mtech-cal-detail-empty">No punches recorded for this day.</div>
            )}

            {!selectedPto && selectedDate <= todayKey && (
              <button
                type="button"
                onClick={() => onDispute(selectedDate)}
                style={{
                  marginTop: "0.7rem",
                  width: "100%",
                  padding: "0.5rem 0.9rem",
                  borderRadius: "10px",
                  border: "1px solid rgba(96,165,250,0.5)",
                  background: "rgba(59,130,246,0.15)",
                  color: "#93c5fd",
                  fontWeight: 700,
                  fontSize: "0.8rem",
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                Dispute This Time Card
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// Clock In Team: a manager-tier viewer's visible technicians (direct
// reports via manager_name, or — for Parts Manager — every technician at
// their own branch), each with a Clock In button — reachable from the
// profile menu. Deliberately Clock-In-only; there is no Clock Out or Meal
// action here at all, since only the technician themselves ends their own
// shift. Reuses the exact same scoping already built for Attendance
// Monitoring (visibleAttendanceProfileIds), so "my team" here always
// matches what that dashboard already shows for this same viewer.
interface ClockInTechRow {
  id: string;
  name: string;
  branch: string | null;
  checkIn: string;
  clockedInByName: string | null;
  /** Trainees punch into the trainee timecard (Trainee Attendance), not the regular one. */
  trainee: boolean;
  /** The trainee's current manager (from their Manager field) — stamped on the trainee punch. */
  managerId: string | null;
  /** Trainee / not-started flag (HR training start date). */
  traineeFlag: TraineeFlag | null;
}

function MobileClockInTeamView({ profileId, readOnly }: { profileId: string | null; readOnly?: boolean }) {
  const [allBranches, setAllBranches] = useState(false);
  const [rows, setRows] = useState<ClockInTechRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [clockingIn, setClockingIn] = useState<Set<string>>(new Set());

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  const load = async () => {
    if (!profileId) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [allProfiles, csrComposition, todayEntries, todayTraineeEntries] = await Promise.all([
        getCompanyUsers(),
        getCsrTeamComposition().catch(() => null),
        getCompanyTimecardEntries(todayKey, todayKey),
        getCompanyTraineeEntries(todayKey, todayKey).catch(() => []),
      ]);
      const myProfile = allProfiles.find((p) => p.id === profileId) ?? null;
      if (!myProfile) {
        setRows([]);
        return;
      }
      const nameById = new Map(allProfiles.map((p) => [p.id, p.display_name || p.email]));
      const entryByProfile = new Map<string, CompanyTimecardEntry>(todayEntries.map((e) => [e.profileId, e]));
      const traineeEntryByProfile = new Map(todayTraineeEntries.map((e) => [e.profileId, e]));
      const trainingCandidates = await getTrainingDates(myProfile.company_id).catch(() => []);
      const idByName = new Map(allProfiles.filter((p) => p.display_name).map((p) => [p.display_name!.trim().toLowerCase(), p.id]));
      // The Approval Chain's top level sees every branch's technicians.
      const everyBranch = isChainTopApprover(myProfile.id);
      setAllBranches(everyBranch);
      const scoped = everyBranch ? null : visibleAttendanceProfileIds(myProfile, allProfiles, csrComposition);
      const myTechnicians = allProfiles.filter(
        (p) => p.is_active && (scoped === null || scoped.has(p.id)) && TECHNICIAN_PAY_ROLES.has(normalizeRole(p.role)) && chainCanClockIn(myProfile.id, p.id) !== false
      );
      setRows(
        myTechnicians
          .map((p) => {
            const trainee = p.employment_type === "trainee";
            const entry = trainee ? undefined : entryByProfile.get(p.id);
            const traineeEntry = trainee ? traineeEntryByProfile.get(p.id) : undefined;
            return {
              id: p.id,
              name: p.display_name || p.email,
              branch: p.assigned_branch,
              checkIn: (trainee ? traineeEntry?.checkIn : entry?.checkIn) || "",
              clockedInByName: entry?.clockedInBy ? nameById.get(entry.clockedInBy) || null : null,
              trainee,
              managerId: trainee ? idByName.get((p.manager_name || "").trim().toLowerCase()) ?? traineeEntry?.managerId ?? null : null,
              traineeFlag: traineeFlagFor(p, trainingCandidates, todayKey),
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name))
      );
    } catch (e) {
      console.error("MobileClockInTeamView: load failed", e);
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  // Clocking someone in needs today's clock-in code first (checked by the
  // database for that technician, "entered by" this manager) — then the
  // Time In below is stamped.
  const [codeFor, setCodeFor] = useState<ClockInTechRow | null>(null);
  const handleClockIn = async (tech: ClockInTechRow) => {
    if (!profileId) return;
    setClockingIn((prev) => new Set(prev).add(tech.id));
    try {
      const branchTz = timezoneForBranch(tech.branch);
      // Server-verified instant (see src/lib/serverTime.ts), not this
      // manager's own phone clock — same reason self-punches use it.
      const serverNow = await getServerNow();
      const { hhmm } = nowInTimezone(branchTz, serverNow);
      const seconds = String(serverNow.getSeconds()).padStart(2, "0");
      if (tech.trainee) {
        // Trainee day goes to Trainee Attendance for their manager to review, same as their own punch.
        await saveTraineePunch(tech.id, todayKey, "checkIn", `${hhmm}:${seconds}`, tech.managerId);
      } else {
        await saveTimecardEntry(
          tech.id,
          todayKey,
          { checkIn: `${hhmm}:${seconds}`, checkOut: "", mealStart: "", mealEnd: "", notes: "" },
          { clockedInBy: profileId }
        );
      }
      await load();
    } catch (e) {
      alert(`Failed to clock in: ${e instanceof Error ? e.message : "Unknown error"}`);
    } finally {
      setClockingIn((prev) => {
        const next = new Set(prev);
        next.delete(tech.id);
        return next;
      });
    }
  };

  return (
    <div data-tour="m-view-clockinteam" className="mtech-scroll mtech-clockin">
      {codeFor && (
        <ClockInCodePrompt
          profileId={codeFor.id}
          onVerified={async () => {
            await handleClockIn(codeFor);
            setCodeFor(null);
          }}
          onCancel={() => setCodeFor(null)}
        />
      )}
      <div className="mtech-clockin-heading">
        <div className="mtech-clockin-title">Clock In Team</div>
        <div className="mtech-clockin-sub">{allBranches ? "Technicians at every branch, today" : "Your direct-report technicians, today"}</div>
      </div>

      {loading && <div className="mtech-muted">Loading your team…</div>}
      {!loading && rows.length === 0 && <div className="mtech-muted">No technicians at your branch or reporting to you.</div>}

      <div className="mtech-clockin-list">
        {rows.map((tech) => (
          <div key={tech.id} className="mtech-clockin-row">
            <div className="mtech-clockin-row-info">
              <div className="mtech-clockin-row-name">
                {tech.name}
                {tech.traineeFlag && (
                  <span
                    style={{
                      marginLeft: 6, fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 4,
                      ...(tech.traineeFlag.notStarted
                        ? { background: "rgba(148,163,184,0.18)", color: "#cbd5e1", border: "1px solid rgba(148,163,184,0.4)" }
                        : { background: "rgba(245,158,11,0.18)", color: "#fbbf24", border: "1px solid rgba(245,158,11,0.4)" }),
                    }}
                  >
                    {traineeFlagLabel(tech.traineeFlag).toUpperCase()}
                  </span>
                )}
              </div>
              <div className="mtech-clockin-row-status">
                {tech.checkIn
                  ? `Clocked in ${tech.checkIn.slice(0, 5)}${tech.clockedInByName ? ` (by ${tech.clockedInByName})` : ""}`
                  : "Not clocked in yet"}
              </div>
            </div>
            {!tech.checkIn && !readOnly && (
              <button
                type="button"
                className="mtech-clockin-btn"
                disabled={clockingIn.has(tech.id)}
                onClick={() => setCodeFor(tech)}
              >
                {clockingIn.has(tech.id) ? "…" : "Clock In"}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// Team Attendance: a manager-tier viewer's whole visible team (not just
// technicians, unlike Clock In Team above — a CSR/Claims/BizOps manager's
// direct reports never clock in through the Clock In Team flow but still
// need to be checkable here), each with today's real check-in/check-out/
// meal punches. Read-only — this is a monitoring view, not an action
// surface; corrections/approvals live in Team Approvals instead. Flags kept
// intentionally simple (just "not clocked in" / "missing clock-out") rather
// than desktop's full late/grace-period alert engine (AttendanceMonitoringPage's
// computeAlerts, which isn't exported for reuse and needs each person's own
// required_check_in/out + timezone to be meaningful).
interface TeamAttendanceRow {
  id: string;
  name: string;
  branch: string | null;
  checkIn: string;
  checkOut: string;
  mealStart: string;
  mealEnd: string;
  /** Trainee / not-started flag (HR training start date). */
  traineeFlag: TraineeFlag | null;
  /** Trainee day still waiting on the manager's review. */
  traineePending: boolean;
}

function MobileTeamAttendanceView({ profileId }: { profileId: string | null }) {
  const [rows, setRows] = useState<TeamAttendanceRow[]>([]);
  const [loading, setLoading] = useState(true);

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  const load = async () => {
    if (!profileId) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [allProfiles, csrComposition, todayEntries, todayTraineeEntries] = await Promise.all([
        getCompanyUsers(),
        getCsrTeamComposition().catch(() => null),
        getCompanyTimecardEntries(todayKey, todayKey),
        // Trainees punch into the trainee timecard — read it too, or they look "not clocked in".
        getCompanyTraineeEntries(todayKey, todayKey).catch(() => []),
      ]);
      const myProfile = allProfiles.find((p) => p.id === profileId) ?? null;
      if (!myProfile) {
        setRows([]);
        return;
      }
      const entryByProfile = new Map<string, CompanyTimecardEntry>(todayEntries.map((e) => [e.profileId, e]));
      const traineeEntryByProfile = new Map(todayTraineeEntries.map((e) => [e.profileId, e]));
      const trainingCandidates = await getTrainingDates(myProfile.company_id).catch(() => []);
      const scoped = visibleAttendanceProfileIds(myProfile, allProfiles, csrComposition);
      const myTeam = allProfiles.filter((p) => p.id !== profileId && p.is_active && (scoped === null || scoped.has(p.id)));
      setRows(
        myTeam
          .map((p) => {
            const traineeEntry = p.employment_type === "trainee" ? traineeEntryByProfile.get(p.id) : undefined;
            // An approved trainee day is also copied to the regular timecard; otherwise the trainee row is the real one.
            const entry = entryByProfile.get(p.id) ?? traineeEntry;
            return {
              id: p.id,
              name: p.display_name || p.email,
              branch: p.assigned_branch,
              checkIn: entry?.checkIn || "",
              checkOut: entry?.checkOut || "",
              mealStart: entry?.mealStart || "",
              mealEnd: entry?.mealEnd || "",
              traineeFlag: traineeFlagFor(p, trainingCandidates, todayKey),
              traineePending: traineeEntry?.status === "pending",
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name))
      );
    } catch (e) {
      console.error("MobileTeamAttendanceView: load failed", e);
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  return (
    <div data-tour="m-view-teamattendance" className="mtech-scroll mtech-clockin">
      <div className="mtech-clockin-heading">
        <div className="mtech-clockin-title">Team Attendance</div>
        <div className="mtech-clockin-sub">Your direct reports' check-in/out, today</div>
      </div>

      {loading && <div className="mtech-muted">Loading your team…</div>}
      {!loading && rows.length === 0 && <div className="mtech-muted">No one reports to you.</div>}

      <div className="mtech-clockin-list">
        {rows.map((r) => {
          const flag = !r.checkIn ? "Not clocked in yet" : !r.checkOut ? "Missing clock-out" : null;
          return (
            <div key={r.id} className="mtech-clockin-row">
              <div className="mtech-clockin-row-info">
                <div className="mtech-clockin-row-name">
                  {r.name}
                  {r.traineeFlag && (
                    <span
                      style={{
                        marginLeft: 6, fontSize: 10, fontWeight: 700, padding: "1px 6px", borderRadius: 4,
                        ...(r.traineeFlag.notStarted
                          ? { background: "rgba(148,163,184,0.18)", color: "#cbd5e1", border: "1px solid rgba(148,163,184,0.4)" }
                          : { background: "rgba(245,158,11,0.18)", color: "#fbbf24", border: "1px solid rgba(245,158,11,0.4)" }),
                      }}
                    >
                      {traineeFlagLabel(r.traineeFlag).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="mtech-clockin-row-status">
                  {r.checkIn ? `In ${r.checkIn.slice(0, 5)}` : "—"}
                  {" · "}
                  {r.checkOut ? `Out ${r.checkOut.slice(0, 5)}` : "—"}
                  {r.mealStart && (
                    <>
                      {" · Meal "}
                      {r.mealStart.slice(0, 5)}
                      {r.mealEnd ? `–${r.mealEnd.slice(0, 5)}` : ""}
                    </>
                  )}
                </div>
                {flag && <div className="mtech-clockin-row-flag">{flag}</div>}
                {r.traineePending && r.checkIn && <div className="mtech-clockin-row-status">Trainee day — waiting for manager review</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** entry items key by the real row's id; a "noshow" item has no row yet, so its trainee's profile id stands in. Same convention TraineeAttendanceMobileModal.tsx uses. */
const teamApprovalTraineeKey = (item: TraineeReviewQueueItem) => (item.kind === "entry" ? item.entry!.id : `noshow:${item.trainee.id}`);

const REJECT_REASON_OPTIONS = ["On Field", "Termination", "Absent", "Quit", "Other"] as const;

// Team Approvals: everything a manager-tier viewer can act on for their
// team from mobile — pending trainee days (own tab, same review model as
// TraineeAttendanceMobileModal but browsable rather than a blocking
// checkout overlay), plus their team's Time Correction and PTO/Leave
// requests still waiting on the MANAGER stage specifically (HR/Accounting's
// own stages stay desktop-only — AttendanceMonitoringPage's Corrections/
// PTO Management tabs — since this viewer usually can't act on those
// anyway). Corrections/PTO are approved/rejected as submitted; unlike
// desktop, there's no inline "adjust the corrected punch" editor here.
type TeamApprovalsTab = "trainee" | "corrections" | "pto" | "ticketDispute";

function MobileTeamApprovalsView({
  profileId,
  role,
  extraRoles,
  userName,
  companyId,
  readOnly,
}: {
  profileId: string | null;
  role: string | null;
  extraRoles: string[] | null;
  userName: string;
  /** Omitted from the read-only "View as Manager" preview — the manager-sign
   *  modal this powers is never reachable there anyway (readOnly hides the
   *  Approve button entirely), so there's nothing to thread it through for. */
  companyId?: string | null;
  /** View as Manager preview — browsing is fine, but nothing gets approved/rejected under a false identity, per the user's explicit call. */
  readOnly?: boolean;
}) {
  const [tab, setTab] = useState<TeamApprovalsTab>("trainee");
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [traineeQueue, setTraineeQueue] = useState<TraineeReviewQueueItem[]>([]);
  const [corrections, setCorrections] = useState<TimecardCorrectionRow[]>([]);
  const [ptoRequests, setPtoRequests] = useState<PtoRequestRow[]>([]);
  const [ticketDisputes, setTicketDisputes] = useState<EmployeeRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTraineeKey, setSelectedTraineeKey] = useState<string | null>(null);
  const [rejectReasonOption, setRejectReasonOption] = useState("");
  const [rejectReasonCustom, setRejectReasonCustom] = useState("");
  const [onFieldStart, setOnFieldStart] = useState("");
  const [onFieldEnd, setOnFieldEnd] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    if (!profileId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [allProfiles, queue, correctionRows, ptoRows, requestRows] = await Promise.all([
        getCompanyUsers(),
        // Own trainees plus the ones this viewer covers through the Approval
        // Chain (Branch Manager / Parts at the trainee's branch, their SBM).
        getTraineeReviewQueue(profileId, { includeChain: true }),
        getCompanyTimecardCorrections(),
        getCompanyPtoRequests(),
        getCompanyEmployeeRequests(),
      ]);
      setProfiles(allProfiles);
      queue.sort((a, b) => b.workDate.localeCompare(a.workDate) || (a.trainee.display_name || "").localeCompare(b.trainee.display_name || ""));
      setTraineeQueue(queue);
      setCorrections(correctionRows);
      setPtoRequests(ptoRows);
      setTicketDisputes(requestRows.filter((r) => r.requestType === "ticket_time_dispute"));
    } catch (e) {
      console.error("MobileTeamApprovalsView: load failed", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  const profileById = new Map(profiles.map((p) => [p.id, p]));
  // Same "requester's current manager, and their manager's own manager"
  // fallback lookup AttendanceMonitoringPage.tsx does for canReviewX Stage's
  // stale-managerId-snapshot fallback — see that file's own comment.
  const managerChainFor = (requesterProfileId: string) => {
    const requesterManagerName = profileById.get(requesterProfileId)?.manager_name ?? null;
    const requesterManagersManagerName = requesterManagerName
      ? profiles.find((p) => (p.display_name || "").trim().toLowerCase() === requesterManagerName.trim().toLowerCase())?.manager_name ?? null
      : null;
    return { requesterManagerName, requesterManagersManagerName };
  };

  const pendingCorrections = corrections.filter((c) => {
    if (c.managerStatus !== "pending") return false;
    const { requesterManagerName, requesterManagersManagerName } = managerChainFor(c.profileId);
    return canReviewCorrectionStage(c, "manager", profileId, role, extraRoles, userName, requesterManagerName, requesterManagersManagerName);
  });
  const pendingPto = ptoRequests.filter((r) => {
    if (r.status !== "pending" || r.managerStatus !== "pending") return false;
    const { requesterManagerName, requesterManagersManagerName } = managerChainFor(r.profileId);
    return canReviewPtoStage(r, "manager", profileId, role, extraRoles, userName, requesterManagerName, requesterManagersManagerName);
  });
  // Ticket Time Dispute is single-stage (no manager/hr/accounting split like
  // Corrections/PTO) — canReviewTicketDispute does its own manager-chain
  // lookup internally, given the full roster, instead of needing
  // managerChainFor's separate resolution.
  const pendingTicketDisputes = ticketDisputes.filter((r) => {
    if (r.status !== "pending") return false;
    return canReviewTicketDispute(r.profileId, role, extraRoles, userName, profiles);
  });

  const selectedTrainee = traineeQueue.find((t) => teamApprovalTraineeKey(t) === selectedTraineeKey) ?? null;
  const resetTraineeRejectForm = () => {
    setRejectReasonOption("");
    setRejectReasonCustom("");
    setOnFieldStart("");
    setOnFieldEnd("");
  };
  const finalRejectReason = rejectReasonOption === "Other" ? rejectReasonCustom.trim() : rejectReasonOption;
  const canSubmitTraineeReject =
    rejectReasonOption !== "" &&
    (rejectReasonOption !== "Other" || rejectReasonCustom.trim() !== "") &&
    (rejectReasonOption !== "On Field" || (onFieldStart !== "" && onFieldEnd !== ""));

  const handleApproveTrainee = async (item: TraineeReviewQueueItem) => {
    if (readOnly || !profileId || submitting || item.kind !== "entry" || !item.entry) return;
    setSubmitting(true);
    try {
      await approveTraineeDay(item.entry, profileId);
      setTraineeQueue((prev) => prev.filter((p) => teamApprovalTraineeKey(p) !== teamApprovalTraineeKey(item)));
      setSelectedTraineeKey(null);
    } catch (err) {
      console.error("Failed to approve trainee day:", err);
      alert("Couldn't approve this day — please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkTraineePresent = async (item: TraineeReviewQueueItem) => {
    if (readOnly || !profileId || submitting) return;
    setSubmitting(true);
    try {
      const entry = await getTraineeEntryForDate(item.trainee.id, item.workDate);
      if (!entry || (!entry.checkIn && !entry.checkOut)) {
        alert(`${item.trainee.display_name || "This trainee"} hasn't punched in yet for ${item.workDate} — nothing to fetch yet.`);
        return;
      }
      await approveTraineeDay(entry, profileId);
      setTraineeQueue((prev) => prev.filter((p) => teamApprovalTraineeKey(p) !== teamApprovalTraineeKey(item)));
      setSelectedTraineeKey(null);
    } catch (err) {
      console.error("Failed to mark trainee present:", err);
      alert("Couldn't fetch their punch — please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const submitTraineeReject = async (item: TraineeReviewQueueItem) => {
    if (readOnly || !profileId || submitting || !canSubmitTraineeReject) return;
    setSubmitting(true);
    try {
      if (rejectReasonOption === "On Field") {
        await approveTraineeDayOnField(item.trainee.id, item.workDate, onFieldStart, onFieldEnd, profileId, profileId);
      } else if (item.kind === "entry" && item.entry) {
        await rejectTraineeDay(item.entry.id, profileId, finalRejectReason);
      } else {
        await recordTraineeDayWithoutPunch(item.trainee.id, item.workDate, profileId, profileId, finalRejectReason);
      }
      setTraineeQueue((prev) => prev.filter((p) => teamApprovalTraineeKey(p) !== teamApprovalTraineeKey(item)));
      setSelectedTraineeKey(null);
      resetTraineeRejectForm();
    } catch (err) {
      console.error("Failed to submit trainee status:", err);
      alert("Couldn't submit this — please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCorrectionDecision = async (c: TimecardCorrectionRow, decision: "approved" | "rejected") => {
    if (readOnly || !profileId || submitting) return;
    setSubmitting(true);
    try {
      await reviewCorrectionStage(c, "manager", decision, profileId, userName);
      setCorrections((prev) => prev.filter((x) => x.id !== c.id));
    } catch (err) {
      console.error("Failed to review correction:", err);
      alert("Couldn't submit this — please try again.");
    } finally {
      setSubmitting(false);
    }
  };
  const [signingCorrection, setSigningCorrection] = useState<TimecardCorrectionRow | null>(null);
  const [signingPtoManager, setSigningPtoManager] = useState<PtoRequestRow | null>(null);

  const handlePtoDecision = async (r: PtoRequestRow, decision: "approved" | "rejected") => {
    if (readOnly || !profileId || submitting) return;
    setSubmitting(true);
    try {
      await reviewPtoStage(r, "manager", decision, profileId, userName);
      setPtoRequests((prev) => prev.filter((x) => x.id !== r.id));
    } catch (err) {
      console.error("Failed to review PTO request:", err);
      alert("Couldn't submit this — please try again.");
    } finally {
      setSubmitting(false);
    }
  };
  const [signingTicketDispute, setSigningTicketDispute] = useState<EmployeeRequestRow | null>(null);

  const handleTicketDisputeDecision = async (r: EmployeeRequestRow, decision: "approved" | "rejected") => {
    if (readOnly || !profileId || submitting) return;
    setSubmitting(true);
    try {
      if (decision === "approved" && r.ticketNo && r.disputedStartTime && r.disputedEndTime) {
        // Ticket write BEFORE the status flip — same safety ordering
        // TicketTimeDisputesTab.tsx's own plain approve uses, so a failed
        // ticket write never leaves this marked approved. Reschedule-mode
        // rows have no disputedStartTime/EndTime (null-guarded above), so
        // this is skipped for those — nothing to backfill.
        await applyTicketDisputeTimes(r);
      }
      await updateEmployeeRequestStatus(r.id, decision, profileId);
      setTicketDisputes((prev) => prev.filter((x) => x.id !== r.id));
    } catch (err) {
      console.error("Failed to review ticket dispute:", err);
      alert("Couldn't submit this — please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const nameFor = (id: string) => profileById.get(id)?.display_name || profileById.get(id)?.email || "Unknown";

  return (
    <div className="mtech-scroll mtech-clockin">
      <div className="mtech-clockin-heading">
        <div className="mtech-clockin-title">Team Approvals</div>
        <div className="mtech-clockin-sub">Pending items for your team</div>
      </div>

      <div className="mtech-approvals-tabs">
        <button type="button" className={`mtech-approvals-tab ${tab === "trainee" ? "active" : ""}`} onClick={() => { setTab("trainee"); setSelectedTraineeKey(null); }}>
          Trainee ({traineeQueue.length})
        </button>
        <button type="button" className={`mtech-approvals-tab ${tab === "corrections" ? "active" : ""}`} onClick={() => setTab("corrections")}>
          Corrections ({pendingCorrections.length})
        </button>
        <button type="button" className={`mtech-approvals-tab ${tab === "pto" ? "active" : ""}`} onClick={() => setTab("pto")}>
          PTO ({pendingPto.length})
        </button>
        <button type="button" className={`mtech-approvals-tab ${tab === "ticketDispute" ? "active" : ""}`} onClick={() => setTab("ticketDispute")}>
          Ticket Dispute ({pendingTicketDisputes.length})
        </button>
      </div>

      {loading && <div className="mtech-muted">Loading…</div>}

      {!loading && tab === "trainee" && !selectedTrainee && (
        <div className="mtech-clockin-list">
          {traineeQueue.length === 0 && <div className="mtech-muted">No pending trainee days.</div>}
          {traineeQueue.map((item) => (
            <button
              key={teamApprovalTraineeKey(item)}
              type="button"
              className="mtech-clockin-row mtech-approvals-row"
              onClick={() => { setSelectedTraineeKey(teamApprovalTraineeKey(item)); resetTraineeRejectForm(); }}
            >
              <div className="mtech-clockin-row-info">
                <div className="mtech-clockin-row-name">{item.trainee.display_name || item.trainee.email}</div>
                <div className="mtech-clockin-row-status">{item.kind === "noshow" ? `Not clocked in — ${item.workDate}` : item.workDate}</div>
              </div>
            </button>
          ))}
        </div>
      )}

      {!loading && tab === "trainee" && selectedTrainee && (
        <div className="mtech-approvals-detail">
          <button type="button" className="mtech-approvals-back" onClick={() => { setSelectedTraineeKey(null); resetTraineeRejectForm(); }}>
            ‹ Back to list
          </button>
          <div className="mtech-clockin-row-name">{selectedTrainee.trainee.display_name || selectedTrainee.trainee.email}</div>
          <div className="mtech-clockin-row-status">
            {selectedTrainee.kind === "noshow" ? `Not clocked in — ${selectedTrainee.workDate}` : selectedTrainee.workDate}
          </div>

          {selectedTrainee.kind === "entry" && selectedTrainee.entry && (
            <div className="mtech-approvals-times">
              <div>Check In: {selectedTrainee.entry.checkIn || "—"}</div>
              <div>Check Out: {selectedTrainee.entry.checkOut || "—"}</div>
              <div>Meal In: {selectedTrainee.entry.mealStart || "—"}</div>
              <div>Meal Out: {selectedTrainee.entry.mealEnd || "—"}</div>
            </div>
          )}

          {readOnly ? (
            <div className="mtech-muted">Preview only — actions disabled.</div>
          ) : (
            <>
              <div className="mtech-approvals-actions">
                {selectedTrainee.kind === "entry" && (
                  <button type="button" className="mtech-clockin-btn" disabled={submitting} onClick={() => void handleApproveTrainee(selectedTrainee)}>
                    Approve
                  </button>
                )}
                {selectedTrainee.kind === "noshow" && (
                  <button type="button" className="mtech-clockin-btn" disabled={submitting} onClick={() => void handleMarkTraineePresent(selectedTrainee)}>
                    Check for Punch / Mark Present
                  </button>
                )}
              </div>

              <div className="mtech-approvals-reject">
                <div className="mtech-clockin-sub">Reject / flag instead:</div>
                <select value={rejectReasonOption} onChange={(e) => setRejectReasonOption(e.target.value)} className="mtech-approvals-select">
                  <option value="">Choose a reason…</option>
                  {REJECT_REASON_OPTIONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
                {rejectReasonOption === "Other" && (
                  <input
                    type="text"
                    placeholder="Reason…"
                    value={rejectReasonCustom}
                    onChange={(e) => setRejectReasonCustom(e.target.value)}
                    className="mtech-approvals-select"
                  />
                )}
                {rejectReasonOption === "On Field" && (
                  <div className="mtech-approvals-times">
                    <input type="time" value={onFieldStart} onChange={(e) => setOnFieldStart(e.target.value)} className="mtech-approvals-select" />
                    <input type="time" value={onFieldEnd} onChange={(e) => setOnFieldEnd(e.target.value)} className="mtech-approvals-select" />
                  </div>
                )}
                <button
                  type="button"
                  className="mtech-clockin-btn"
                  disabled={submitting || !canSubmitTraineeReject}
                  onClick={() => void submitTraineeReject(selectedTrainee)}
                >
                  Submit
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {!loading && tab === "corrections" && (
        <div className="mtech-clockin-list">
          {pendingCorrections.length === 0 && <div className="mtech-muted">No pending time corrections.</div>}
          {pendingCorrections.map((c) => (
            <div key={c.id} className="mtech-clockin-row mtech-approvals-row">
              <div className="mtech-clockin-row-info">
                <div className="mtech-clockin-row-name">{nameFor(c.profileId)}</div>
                <div className="mtech-clockin-row-status">{c.workDate}</div>
                <div className="mtech-approvals-times">
                  <div>In: {c.originalCheckIn || "—"} → {c.correctedCheckIn || "—"}</div>
                  <div>Out: {c.originalCheckOut || "—"} → {c.correctedCheckOut || "—"}</div>
                </div>
                {c.reason && <div className="mtech-clockin-row-flag">{c.reason}</div>}
              </div>
              {readOnly ? (
                <div className="mtech-clockin-row-status">Preview only</div>
              ) : (
                <div className="mtech-approvals-actions">
                  {c.exceptionType !== null ? (
                    <button type="button" className="mtech-clockin-btn" disabled={submitting} onClick={() => setSigningCorrection(c)}>
                      Approve &amp; Sign
                    </button>
                  ) : (
                    <button type="button" className="mtech-clockin-btn" disabled={submitting} onClick={() => void handleCorrectionDecision(c, "approved")}>
                      Approve
                    </button>
                  )}
                  <button type="button" className="mtech-clockin-btn mtech-approvals-reject-btn" disabled={submitting} onClick={() => void handleCorrectionDecision(c, "rejected")}>
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!loading && tab === "pto" && (
        <div className="mtech-clockin-list">
          {pendingPto.length === 0 && <div className="mtech-muted">No pending PTO requests.</div>}
          {pendingPto.map((r) => (
            <div key={r.id} className="mtech-clockin-row mtech-approvals-row">
              <div className="mtech-clockin-row-info">
                <div className="mtech-clockin-row-name">{nameFor(r.profileId)}</div>
                <div className="mtech-clockin-row-status">{r.ptoType} · {r.startDate} – {r.endDate} ({r.hoursRequested}h)</div>
                {r.reason && <div className="mtech-clockin-row-flag">{r.reason}</div>}
              </div>
              {readOnly ? (
                <div className="mtech-clockin-row-status">Preview only</div>
              ) : (
                <div className="mtech-approvals-actions">
                  {r.exceptionType !== null ? (
                    <button type="button" className="mtech-clockin-btn" disabled={submitting} onClick={() => setSigningPtoManager(r)}>
                      Approve &amp; Sign
                    </button>
                  ) : (
                    <button type="button" className="mtech-clockin-btn" disabled={submitting} onClick={() => void handlePtoDecision(r, "approved")}>
                      Approve
                    </button>
                  )}
                  <button type="button" className="mtech-clockin-btn mtech-approvals-reject-btn" disabled={submitting} onClick={() => void handlePtoDecision(r, "rejected")}>
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!loading && tab === "ticketDispute" && (
        <div className="mtech-clockin-list">
          {pendingTicketDisputes.length === 0 && <div className="mtech-muted">No pending ticket disputes.</div>}
          {pendingTicketDisputes.map((r) => (
            <div key={r.id} className="mtech-clockin-row mtech-approvals-row">
              <div className="mtech-clockin-row-info">
                <div className="mtech-clockin-row-name">{nameFor(r.profileId)}</div>
                <div className="mtech-clockin-row-status">
                  {r.ticketNo || "—"} · {r.disputeMode === "reschedule" ? "Reschedule" : "Time Dispute"}
                </div>
                {r.disputeMode === "reschedule" ? (
                  <div className="mtech-approvals-times">
                    <div>{r.rescheduleActualDay || "—"} → {r.rescheduleDate || "—"}</div>
                  </div>
                ) : (
                  (r.disputedStartTime || r.disputedEndTime) && (() => {
                    const tz = profileById.get(r.profileId)?.schedule_timezone || "CST";
                    return (
                      <div className="mtech-approvals-times">
                        <div>{fmtTimeInZone(r.disputedStartTime, tz)} – {fmtTimeInZone(r.disputedEndTime, tz)} {tz}</div>
                      </div>
                    );
                  })()
                )}
                {r.details && <div className="mtech-clockin-row-flag">{r.details}</div>}
              </div>
              {readOnly ? (
                <div className="mtech-clockin-row-status">Preview only</div>
              ) : (
                <div className="mtech-approvals-actions">
                  {r.exceptionType !== null ? (
                    <button type="button" className="mtech-clockin-btn" disabled={submitting} onClick={() => setSigningTicketDispute(r)}>
                      Approve &amp; Sign
                    </button>
                  ) : (
                    <button type="button" className="mtech-clockin-btn" disabled={submitting} onClick={() => void handleTicketDisputeDecision(r, "approved")}>
                      Approve
                    </button>
                  )}
                  <button type="button" className="mtech-clockin-btn mtech-approvals-reject-btn" disabled={submitting} onClick={() => void handleTicketDisputeDecision(r, "rejected")}>
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {signingCorrection && (
        <CorrectionManagerSignModal
          correction={signingCorrection}
          companyId={companyId ?? null}
          profiles={profiles}
          reviewerId={profileId}
          reviewerName={userName}
          onClose={() => setSigningCorrection(null)}
          onSigned={() => {
            setCorrections((prev) => prev.filter((x) => x.id !== signingCorrection.id));
            setSigningCorrection(null);
          }}
        />
      )}
      {signingPtoManager && (
        <PtoManagerSignModal
          request={signingPtoManager}
          companyId={companyId ?? null}
          profiles={profiles}
          reviewerId={profileId}
          reviewerName={userName}
          onClose={() => setSigningPtoManager(null)}
          onSigned={() => {
            setPtoRequests((prev) => prev.filter((x) => x.id !== signingPtoManager.id));
            setSigningPtoManager(null);
          }}
        />
      )}
      {signingTicketDispute && (
        <TicketDisputeManagerSignModal
          request={signingTicketDispute}
          companyId={companyId ?? null}
          profiles={profiles}
          reviewerId={profileId}
          reviewerName={userName}
          onClose={() => setSigningTicketDispute(null)}
          onSigned={() => {
            setTicketDisputes((prev) => prev.filter((x) => x.id !== signingTicketDispute.id));
            setSigningTicketDispute(null);
          }}
        />
      )}
    </div>
  );
}

// View as Manager — Super Admin only (gated by the caller via isRealSuperAdmin
// on the profile-menu entry point). Lets a Super Admin pick a real
// Branch/Senior Branch Manager and preview exactly what THAT person would
// see on Clock In Team / Team Attendance / Team Approvals — real scoping
// (their manager_name chain, their branch), not just a role-code simulation
// like desktop's "View as" (which never changes who the profile actually is,
// so it can't answer "are this specific manager's underlings showing up
// right"). Deliberately read-only throughout (see readOnly props below) —
// this is a verification tool, not a way to act as someone else.
// Roles you can "View as" — branch managers and the branch Parts staff. Matches primary or extra roles.
const VIEW_AS_ROLES = ["BRANCH_MANAGER", "SENIOR_BRANCH_MANAGER", "PARTS", "PARTS_MANAGER", "PARTS_TEAM_LEADER"] as const;

function MobileViewAsTeamView({ users }: { users: ProfileRow[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<"clockin" | "attendance" | "approvals">("attendance");
  const [roleFilter, setRoleFilter] = useState<string>("");

  const heldViewAsRoles = (u: ProfileRow) => {
    const held = [u.role, ...(u.extra_roles ?? [])].map((r) => String(r || "").toUpperCase());
    return VIEW_AS_ROLES.filter((r) => held.includes(r));
  };
  const managers = useMemo(
    () =>
      users
        .filter((u) => u.is_active && heldViewAsRoles(u).length > 0)
        .map((u) => ({ id: u.id, name: u.display_name || u.email || "Unnamed", branch: u.assigned_branch, role: u.role, roles: heldViewAsRoles(u) }))
        .sort((a, b) => (a.branch || "").localeCompare(b.branch || "") || a.name.localeCompare(b.name)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [users]
  );
  const shown = roleFilter ? managers.filter((m) => m.roles.includes(roleFilter as (typeof VIEW_AS_ROLES)[number])) : managers;

  const selected = users.find((u) => u.id === selectedId) ?? null;

  if (!selected) {
    return (
      <div className="mtech-scroll mtech-clockin">
        <div className="mtech-clockin-heading">
          <div className="mtech-clockin-title">View as Manager</div>
          <div className="mtech-clockin-sub">Pick a Branch Manager or Parts person to preview their team screens, read-only</div>
        </div>
        <div className="mtech-approvals-tabs" style={{ flexWrap: "wrap" }}>
          {["", ...VIEW_AS_ROLES].map((r) => (
            <button key={r || "all"} type="button" className={`mtech-approvals-tab ${roleFilter === r ? "active" : ""}`} onClick={() => setRoleFilter(r)}>
              {r ? ROLE_LABELS[r] ?? r : "All"} ({r ? managers.filter((m) => m.roles.includes(r as (typeof VIEW_AS_ROLES)[number])).length : managers.length})
            </button>
          ))}
        </div>
        <div className="mtech-clockin-list">
          {shown.length === 0 && <div className="mtech-muted">No active people with this role.</div>}
          {shown.map((m) => (
            <button
              key={m.id}
              type="button"
              className="mtech-clockin-row mtech-approvals-row"
              onClick={() => setSelectedId(m.id)}
            >
              <div className="mtech-clockin-row-info">
                <div className="mtech-clockin-row-name">{m.name}</div>
                <div className="mtech-clockin-row-status">{m.roles.map((r) => ROLE_LABELS[r] ?? r).join(" + ")} · {m.branch || "No branch"}</div>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mtech-scroll mtech-clockin">
      <div className="mtech-clockin-heading">
        <button type="button" className="mtech-approvals-back" onClick={() => setSelectedId(null)}>
          ‹ Choose someone else
        </button>
        <div className="mtech-clockin-title">👀 Viewing as {selected.display_name || selected.email}</div>
        <div className="mtech-clockin-sub">{ROLE_LABELS[selected.role] ?? selected.role} · {selected.assigned_branch || "No branch"} — read-only preview</div>
      </div>

      <div className="mtech-approvals-tabs">
        <button type="button" className={`mtech-approvals-tab ${subTab === "clockin" ? "active" : ""}`} onClick={() => setSubTab("clockin")}>
          Clock In Team
        </button>
        <button type="button" className={`mtech-approvals-tab ${subTab === "attendance" ? "active" : ""}`} onClick={() => setSubTab("attendance")}>
          Attendance
        </button>
        <button type="button" className={`mtech-approvals-tab ${subTab === "approvals" ? "active" : ""}`} onClick={() => setSubTab("approvals")}>
          Approvals
        </button>
      </div>

      {subTab === "clockin" && <MobileClockInTeamView profileId={selected.id} readOnly />}
      {subTab === "attendance" && <MobileTeamAttendanceView profileId={selected.id} />}
      {subTab === "approvals" && (
        <MobileTeamApprovalsView
          profileId={selected.id}
          role={selected.role}
          extraRoles={selected.extra_roles ?? []}
          userName={selected.display_name || selected.email || ""}
          readOnly
        />
      )}
    </div>
  );
}

const branchReportTodayKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

/**
 * Branch Daily Report bottom tab — Branch Manager sees just their own
 * assigned_branch (add-update only, no Urgency control); Senior Branch
 * Manager sees every branch assigned to them (add-update + set Urgency).
 * Same data/RLS as the desktop BranchDailyReportPage.tsx, just a lighter
 * "fill in today's update" view — no date picker (always today), no
 * "Refresh Counts" action (that's a desktop admin action; Pending/Techs
 * here just display whatever snapshot is already on the row).
 */
function MobileBranchDailyReportView({
  userName,
  profileId,
  role,
  extraRoles,
}: {
  userName: string;
  profileId: string | null;
  role: string | null;
  extraRoles: string[];
}) {
  const isSbm = [role, ...extraRoles].some((r) => r && r.toUpperCase() === "SENIOR_BRANCH_MANAGER");
  const isBm = [role, ...extraRoles].some((r) => r && r.toUpperCase() === "BRANCH_MANAGER");
  const isHrAndAbove = [role, ...extraRoles].some(
    (r) => r && ["HR", "HR_MANAGER", "ADMIN", "SUPERADMIN", "SUPERSUPERADMIN"].includes(r.toUpperCase()),
  );
  const reportDate = branchReportTodayKey();

  const [branches, setBranches] = useState<string[]>([]);
  const [reportByBranch, setReportByBranch] = useState<Map<string, BranchDailyReport>>(new Map());
  const [notesByReport, setNotesByReport] = useState<Map<string, BranchDailyReportNote[]>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [busyBranch, setBusyBranch] = useState<string | null>(null);

  const load = async () => {
    if (!profileId) { setLoading(false); return; }
    setLoading(true);
    setError("");
    try {
      const [users, assignments, reports] = await Promise.all([
        getCompanyUsers(),
        getSeniorBranchManagerAssignments(),
        getBranchDailyReports(reportDate),
      ]);
      const me = users.find((u) => u.id === profileId) ?? null;
      let myBranches: string[] = [];
      if (isHrAndAbove) myBranches = [...ACTIVE_LOCATIONS];
      else if (isSbm) myBranches = assignments.filter((a) => a.profileId === profileId).map((a) => a.branch);
      else if (isBm && me?.assigned_branch) myBranches = [me.assigned_branch];
      setBranches(myBranches);
      setReportByBranch(new Map(reports.map((r) => [r.branch, r])));
      const notes = await getBranchDailyReportNotes(reports.map((r) => r.id));
      const grouped = new Map<string, BranchDailyReportNote[]>();
      for (const n of notes) grouped.set(n.reportId, [...(grouped.get(n.reportId) ?? []), n]);
      setNotesByReport(grouped);
    } catch (e) {
      console.error("MobileBranchDailyReportView: load failed", e);
      setError(e instanceof Error ? e.message : "Failed to load your branch report.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  const handleAddNote = async (branch: string) => {
    const text = (noteDrafts[branch] || "").trim();
    if (!text || !profileId) return;
    setBusyBranch(branch);
    try {
      await addBranchDailyReportNote(branch, reportDate, profileId, userName, text);
      setNoteDrafts((prev) => ({ ...prev, [branch]: "" }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save your update.");
    } finally {
      setBusyBranch(null);
    }
  };

  const handleSaveEdit = async (branch: string, noteId: string) => {
    const text = editDraft.trim();
    if (!text) return;
    setBusyBranch(branch);
    try {
      await updateBranchDailyReportNote(noteId, text);
      setEditingNoteId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to update your note.");
    } finally {
      setBusyBranch(null);
    }
  };

  const handleDeleteNote = async (branch: string, noteId: string) => {
    if (!window.confirm("Delete this note?")) return;
    setBusyBranch(branch);
    try {
      await deleteBranchDailyReportNote(noteId);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete note.");
    } finally {
      setBusyBranch(null);
    }
  };

  const handleSetUrgency = async (branch: string, urgency: BranchReportUrgency) => {
    setBusyBranch(branch);
    try {
      await setBranchDailyReportUrgency(branch, reportDate, urgency, userName);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to set urgency.");
    } finally {
      setBusyBranch(null);
    }
  };

  return (
    <div className="mtech-scroll">
      <div className="mtech-payroll-heading">
        <div className="mtech-payroll-name">Branch Daily Report</div>
        <div className="mtech-payroll-sub">
          {isHrAndAbove
            ? "Every branch — review updates, set urgency"
            : isSbm
            ? "Review your branches, add updates, set urgency"
            : "Add today's update for your branch"}
        </div>
      </div>

      {error && <div className="mtech-muted" style={{ color: "#fca5a5" }}>{error}</div>}

      {loading ? (
        <div className="mtech-muted">Loading…</div>
      ) : branches.length === 0 ? (
        <div className="mtech-muted">
          {isSbm ? "No branches assigned to you yet — ask HR to assign some." : "No branch assigned to your account yet."}
        </div>
      ) : (
        branches.map((branch) => {
          const report = reportByBranch.get(branch);
          const busy = busyBranch === branch;
          return (
            <div key={branch} className="mtech-panel">
              <div className="mtech-section-title" style={{ marginTop: 0, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span>{branch}</span>
                {report?.urgency && (
                  <span style={{
                    fontSize: "0.7rem", padding: "0.15rem 0.5rem", borderRadius: 999,
                    background: report.urgency === "high" ? "rgba(239,68,68,0.2)" : report.urgency === "moderate" ? "rgba(245,158,11,0.2)" : "rgba(34,197,94,0.2)",
                    color: report.urgency === "high" ? "#fca5a5" : report.urgency === "moderate" ? "#fcd34d" : "#86efac",
                  }}>
                    {report.urgency === "high" ? "High" : report.urgency === "moderate" ? "Moderate" : "Low"}
                  </span>
                )}
              </div>

              {(report?.pendingTickets != null || report?.numberOfTechs != null) && (
                <div style={{ display: "flex", gap: "1rem", fontSize: "0.75rem", color: "#94a3b8", margin: "0.25rem 0 0.5rem" }}>
                  {report?.pendingTickets != null && <span>Pending: <strong style={{ color: "#f1f5f9" }}>{report.pendingTickets}</strong></span>}
                  {report?.numberOfTechs != null && <span>Techs: <strong style={{ color: "#f1f5f9" }}>{report.numberOfTechs}</strong></span>}
                </div>
              )}

              {(report ? notesByReport.get(report.id) ?? [] : []).map((note) => {
                const time = new Date(note.createdAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
                const isMine = note.authorId === profileId;
                if (editingNoteId === note.id) {
                  return (
                    <div key={note.id} style={{ background: "rgba(255,255,255,0.05)", borderRadius: 8, padding: "0.5rem", marginBottom: "0.5rem" }}>
                      <textarea
                        className="mtech-bill-input full"
                        rows={2}
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                      />
                      <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.35rem" }}>
                        <button type="button" className="mtech-save-btn" style={{ padding: "0.35rem 0.75rem" }} disabled={busy || !editDraft.trim()} onClick={() => void handleSaveEdit(branch, note.id)}>
                          Save
                        </button>
                        <button type="button" className="mtech-save-btn" style={{ padding: "0.35rem 0.75rem", background: "transparent" }} onClick={() => setEditingNoteId(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={note.id} style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", whiteSpace: "pre-wrap", fontSize: "0.8rem", background: "rgba(255,255,255,0.05)", borderRadius: 8, padding: "0.5rem", marginBottom: "0.5rem" }}>
                    <div style={{ flex: 1 }}>
                      <strong>{note.authorName}</strong>{" "}
                      <span style={{ color: "#94a3b8" }}>({time}{note.edited ? ", edited" : ""}):</span> {note.body}
                    </div>
                    {isMine && (
                      <div style={{ display: "flex", gap: "0.4rem", flexShrink: 0 }}>
                        <button type="button" onClick={() => { setEditingNoteId(note.id); setEditDraft(note.body); }} disabled={busy} style={{ background: "none", border: "none", color: "#94a3b8", padding: 0 }}>
                          <Pencil className="mtech-bottom-tab-svg" style={{ width: "0.9rem", height: "0.9rem" }} />
                        </button>
                        <button type="button" onClick={() => void handleDeleteNote(branch, note.id)} disabled={busy} style={{ background: "none", border: "none", color: "#94a3b8", padding: 0 }}>
                          <Trash2 className="mtech-bottom-tab-svg" style={{ width: "0.9rem", height: "0.9rem" }} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              <textarea
                className="mtech-bill-input full"
                rows={2}
                placeholder="Notes on hiring, training, issue techs, clock in times…"
                value={noteDrafts[branch] || ""}
                onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [branch]: e.target.value }))}
              />
              <button
                type="button"
                className="mtech-save-btn"
                disabled={busy || !(noteDrafts[branch] || "").trim()}
                onClick={() => void handleAddNote(branch)}
              >
                {busy ? "Saving…" : "Add Update"}
              </button>

              {(isSbm || isHrAndAbove) && (
                <>
                  <div className="mtech-section-title">Urgency</div>
                  <select
                    className="mtech-bill-input full"
                    value={report?.urgency || ""}
                    disabled={busy}
                    onChange={(e) => e.target.value && void handleSetUrgency(branch, e.target.value as BranchReportUrgency)}
                  >
                    <option value="">— Select —</option>
                    <option value="low">Low</option>
                    <option value="moderate">Moderate</option>
                    <option value="high">High</option>
                  </select>
                </>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

const IT_TICKET_PRIORITIES: ItTicketPriority[] = ["low", "normal", "high", "urgent"];
const IT_TICKET_STATUS_COLORS: Record<ItTicketRow["status"], { bg: string; fg: string }> = {
  open: { bg: "rgba(59,130,246,0.18)", fg: "#93c5fd" },
  in_progress: { bg: "rgba(234,179,8,0.18)", fg: "#fde047" },
  resolved: { bg: "rgba(16,185,129,0.18)", fg: "#6ee7b7" },
  closed: { bg: "rgba(100,116,139,0.25)", fg: "#cbd5e1" },
};
const IT_TICKET_STATUS_LABELS: Record<ItTicketRow["status"], string> = {
  open: "Open",
  in_progress: "In Progress",
  resolved: "Resolved",
  closed: "Closed",
};

// Same underlying data/RLS as the desktop "My Profile → IT Support" page
// (src/routes/it-tickets.tsx) — submit a ticket and see your own tickets'
// status/resolution notes, just styled for the mobile shell instead of
// linking out to the desktop-chrome-wrapped route.
function MobileItSupportView({ userName }: { userName: string }) {
  const [tickets, setTickets] = useState<ItTicketRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<ItTicketPriority>("normal");
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      setTickets(await getItTickets());
    } catch (e) {
      console.error("it support: load tickets failed", e);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const submit = async () => {
    if (!subject.trim() || !description.trim()) {
      setMsg("Subject and description are required.");
      return;
    }
    setSubmitting(true);
    setMsg("");
    try {
      await createItTicket({ subject: subject.trim(), description: description.trim(), priority, createdByName: userName });
      setSubject("");
      setDescription("");
      setPriority("normal");
      setMsg("Ticket submitted.");
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed to submit ticket.");
    } finally {
      setSubmitting(false);
      setTimeout(() => setMsg(""), 3000);
    }
  };

  return (
    <div className="mtech-scroll">
      <div className="mtech-payroll-heading">
        <div className="mtech-payroll-name">IT Support</div>
        <div className="mtech-payroll-sub">Submit a ticket and track your own requests</div>
      </div>

      <div className="mtech-panel" style={{ marginTop: 0 }}>
        <div className="mtech-section-title" style={{ marginTop: 0 }}>Subject</div>
        <input
          className="mtech-bill-input full"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="What's the issue?"
        />

        <div className="mtech-section-title">Priority</div>
        <select
          className="mtech-bill-input full"
          value={priority}
          onChange={(e) => setPriority(e.target.value as ItTicketPriority)}
        >
          {IT_TICKET_PRIORITIES.map((p) => (
            <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>
          ))}
        </select>

        <div className="mtech-section-title">Description</div>
        <textarea
          className="mtech-bill-input full"
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Describe what's happening…"
        />

        <button type="button" data-tour="m-submit" className="mtech-save-btn" onClick={submit} disabled={submitting}>
          {submitting ? "Submitting…" : "Submit Ticket"}
        </button>
        {msg && <div className="mtech-save-msg">{msg}</div>}
      </div>

      <div style={{ fontWeight: 800, fontSize: "0.95rem", color: "#f1f5f9", margin: "0.4rem 0 0.1rem" }}>My Tickets</div>
      {loading ? (
        <div className="mtech-muted" style={{ color: "#94a3b8" }}>Loading tickets…</div>
      ) : tickets.length === 0 ? (
        <div className="mtech-muted" style={{ color: "#94a3b8" }}>No tickets submitted yet.</div>
      ) : (
        <div className="mtech-payroll-list">
          {tickets.map((t) => (
            <div key={t.id} className="mtech-payroll-row">
              <div className="mtech-payroll-row-head">
                <div className="mtech-payroll-row-date">{t.subject}</div>
                <div className="mtech-payroll-status" style={{ background: IT_TICKET_STATUS_COLORS[t.status].bg, color: IT_TICKET_STATUS_COLORS[t.status].fg }}>
                  {IT_TICKET_STATUS_LABELS[t.status]}
                </div>
              </div>
              <div className="mtech-payroll-row-body" style={{ display: "block", padding: "0.4rem 0.85rem 0.7rem" }}>
                <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>{t.description}</p>
                {t.resolutionNotes && (
                  <p className="mtech-muted" style={{ color: "#16a34a", fontWeight: 600, padding: "0.25rem 0" }}>IT note: {t.resolutionNotes}</p>
                )}
                <p className="mtech-muted" style={{ padding: 0 }}>
                  Submitted {new Date(t.createdAt).toLocaleDateString()} · {t.priority[0].toUpperCase() + t.priority.slice(1)} priority
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const PAYROLL_DISPUTE_STATUS_COLORS: Record<EmployeeRequestRow["status"], { bg: string; fg: string }> = {
  pending: { bg: "rgba(234,179,8,0.18)", fg: "#fde047" },
  approved: { bg: "rgba(16,185,129,0.18)", fg: "#6ee7b7" },
  rejected: { bg: "rgba(239,68,68,0.18)", fg: "#fca5a5" },
  closed: { bg: "rgba(100,116,139,0.25)", fg: "#cbd5e1" },
};
const PAYROLL_DISPUTE_STATUS_LABELS: Record<EmployeeRequestRow["status"], string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  closed: "Closed",
};

// Submit a payroll dispute and track your own — same shape as IT Support
// above, backed by employee_requests (request_type "payroll_dispute",
// migration 0182) instead of it_tickets. Reviewed on desktop's Attendance
// Monitoring > Disputes & Inquiries tab with Approve/Reject, same as an
// Attendance Dispute (a Payroll Inquiry there only gets "Respond & Close").
const PAYROLL_DISPUTE_REASONS = [
  "Missing hours",
  "Incorrect hourly rate",
  "Missing completed ticket(s)",
  "Missing mileage",
  "Missing bonus/incentive",
  "Other",
];

function MobilePayrollDisputeView({
  userName,
  profileId,
  companyId,
  prefill,
  onSubmitted,
}: {
  userName: string;
  profileId: string | null;
  companyId: string | null;
  /** Set when arriving via the On Hold Tickets Dispute tab's "Dispute"
   *  button — the ticket number is known for certain in that flow, so it's
   *  locked instead of left free-text/editable. */
  prefill?: { ticketNo: string; payPeriod?: string; periodStart?: string; periodEnd?: string } | null;
  /** Fires once the dispute is actually saved, so the parent can flatten
   *  that ticket's "Dispute" button to "Submitted" without a full refetch. */
  onSubmitted?: (ticketNo: string) => void;
}) {
  const [requests, setRequests] = useState<EmployeeRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [ticketNo, setTicketNo] = useState(prefill?.ticketNo ?? "");
  const [payPeriod, setPayPeriod] = useState(prefill?.payPeriod ?? "");
  const [totalReceived, setTotalReceived] = useState("");
  const [totalExpected, setTotalExpected] = useState("");
  const [reason, setReason] = useState(PAYROLL_DISPUTE_REASONS[0]);
  const [details, setDetails] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState("");

  // Derived, not typed in — avoids the missing amount ever disagreeing
  // with the two numbers it's supposed to summarize.
  const missingAmount = (() => {
    const received = Number(totalReceived);
    const expected = Number(totalExpected);
    if (totalReceived === "" || totalExpected === "" || Number.isNaN(received) || Number.isNaN(expected)) return null;
    return expected - received;
  })();

  const load = async () => {
    setLoading(true);
    try {
      const all = await getCompanyEmployeeRequests();
      setRequests(all.filter((r) => r.requestType === "payroll_dispute" && r.profileId === profileId));
    } catch (e) {
      console.error("payroll dispute: load requests failed", e);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, [profileId]);

  const submit = async () => {
    if (!profileId) {
      setMsg("Your profile hasn't loaded yet — try again in a moment.");
      return;
    }
    if (!payPeriod.trim() || totalReceived === "" || totalExpected === "" || !details.trim()) {
      setMsg("Fill in the pay period, both amounts, and an explanation before submitting.");
      return;
    }
    setSubmitting(true);
    setMsg("");
    try {
      let attachments: { url: string; name: string }[] = [];
      if (files.length > 0 && companyId) {
        const disputeKey = crypto.randomUUID();
        attachments = await Promise.all(
          files.map(async (f) => {
            const { url } = await uploadPayrollDisputeAttachment(companyId, disputeKey, f);
            return { url, name: f.name };
          })
        );
      }
      await createEmployeeRequest({
        profileId,
        requestType: "payroll_dispute",
        details: details.trim(),
        requestedBy: profileId,
        payPeriod: payPeriod.trim(),
        totalReceived: Number(totalReceived),
        totalExpected: Number(totalExpected),
        missingAmount: missingAmount ?? undefined,
        disputeReason: reason,
        attachments,
        ticketNo: ticketNo.trim() || undefined,
        periodStart: prefill?.periodStart,
        periodEnd: prefill?.periodEnd,
      });
      void notifyRequestReviewers({
        body: `💰 New Payroll Dispute from ${userName} (${payPeriod.trim()}).`,
        linkTo: "/m/accounting/accounting-dashboard?tab=payrollDisputes",
        senderId: profileId,
        senderName: userName,
      });
      if (ticketNo.trim()) onSubmitted?.(ticketNo.trim());
      // Prefilled from the Dispute tab — leave the locked ticket number in
      // place rather than clearing it back to an empty (but still disabled)
      // field; the tech is done with this screen either way.
      if (!prefill?.ticketNo) setTicketNo("");
      setPayPeriod("");
      setTotalReceived("");
      setTotalExpected("");
      setReason(PAYROLL_DISPUTE_REASONS[0]);
      setDetails("");
      setFiles([]);
      setMsg("Dispute submitted.");
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed to submit dispute.");
    } finally {
      setSubmitting(false);
      setTimeout(() => setMsg(""), 3000);
    }
  };

  return (
    <div className="mtech-scroll">
      <div className="mtech-payroll-heading">
        <div className="mtech-payroll-name">Payroll Dispute</div>
        <div className="mtech-payroll-sub">Dispute a pay period and track your own requests</div>
      </div>

      <div className="mtech-panel" style={{ marginTop: 0 }}>
        <div className="mtech-section-title" style={{ marginTop: 0 }}>Ticket Number</div>
        <input
          className="mtech-bill-input full"
          value={ticketNo}
          onChange={(e) => setTicketNo(e.target.value)}
          placeholder="e.g. HAP20260736718689"
          disabled={!!prefill?.ticketNo}
          style={prefill?.ticketNo ? { opacity: 0.7 } : undefined}
        />
        {prefill?.ticketNo && (
          <p className="mtech-muted" style={{ padding: "0.15rem 0 0.25rem" }}>Locked to the ticket you disputed from.</p>
        )}

        <div className="mtech-section-title">Pay Period</div>
        <input
          className="mtech-bill-input full"
          value={payPeriod}
          onChange={(e) => setPayPeriod(e.target.value)}
          placeholder="e.g. Aug 1 – Aug 15, 2026"
        />

        <div className="mtech-section-title">Total Received</div>
        <input
          className="mtech-bill-input full"
          type="number"
          inputMode="decimal"
          value={totalReceived}
          onChange={(e) => setTotalReceived(e.target.value)}
          placeholder="$0.00"
        />

        <div className="mtech-section-title">Total Expected</div>
        <input
          className="mtech-bill-input full"
          type="number"
          inputMode="decimal"
          value={totalExpected}
          onChange={(e) => setTotalExpected(e.target.value)}
          placeholder="$0.00"
        />

        <div className="mtech-section-title">Missing Amount</div>
        <input
          className="mtech-bill-input full"
          value={missingAmount === null ? "" : `$${missingAmount.toFixed(2)}`}
          placeholder="Fills in automatically"
          disabled
        />

        <div className="mtech-section-title">Reason for Dispute</div>
        <select className="mtech-bill-input full" value={reason} onChange={(e) => setReason(e.target.value)}>
          {PAYROLL_DISPUTE_REASONS.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>

        <div className="mtech-section-title">Explanation</div>
        <textarea
          className="mtech-bill-input full"
          rows={4}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Describe what's missing or incorrect"
        />

        <div className="mtech-section-title">Upload Supporting Documents</div>
        <input
          className="mtech-bill-input full"
          type="file"
          multiple
          accept="image/*,.pdf"
          onChange={(e) => setFiles(Array.from(e.target.files || []))}
        />
        {files.length > 0 && (
          <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>{files.length} file{files.length === 1 ? "" : "s"} selected</p>
        )}

        <button type="button" data-tour="m-submit" className="mtech-save-btn" onClick={submit} disabled={submitting}>
          {submitting ? "Submitting…" : "Submit Dispute"}
        </button>
        {msg && <div className="mtech-save-msg">{msg}</div>}
      </div>

      <div style={{ fontWeight: 800, fontSize: "0.95rem", color: "#f1f5f9", margin: "0.4rem 0 0.1rem" }}>My Disputes</div>
      {loading ? (
        <div className="mtech-muted" style={{ color: "#94a3b8" }}>Loading disputes…</div>
      ) : requests.length === 0 ? (
        <div className="mtech-muted" style={{ color: "#94a3b8" }}>No disputes submitted yet.</div>
      ) : (
        <div className="mtech-payroll-list">
          {requests.map((r) => (
            <div key={r.id} className="mtech-payroll-row">
              <div className="mtech-payroll-row-head">
                <div className="mtech-payroll-row-date">{r.payPeriod || new Date(r.createdAt).toLocaleDateString()}</div>
                <div className="mtech-payroll-status" style={r.modifiedAt && r.status === "approved" ? { background: "rgba(14,165,233,0.18)", color: "#7dd3fc" } : { background: PAYROLL_DISPUTE_STATUS_COLORS[r.status].bg, color: PAYROLL_DISPUTE_STATUS_COLORS[r.status].fg }}>
                  {r.modifiedAt && r.status === "approved" ? "Modified" : PAYROLL_DISPUTE_STATUS_LABELS[r.status]}
                </div>
              </div>
              <div className="mtech-payroll-row-body" style={{ display: "block", padding: "0.4rem 0.85rem 0.7rem" }}>
                {r.ticketNo && <p className="mtech-muted" style={{ padding: "0.25rem 0", fontWeight: 600, color: "#93c5fd" }}>Ticket {r.ticketNo}</p>}
                {r.disputeReason && <p className="mtech-muted" style={{ padding: "0.25rem 0", fontWeight: 600 }}>{r.disputeReason}</p>}
                {r.modifiedAt ? (
                  <>
                    <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>
                      You requested: Received ${(r.originalTotalReceived ?? 0).toFixed(2)} · Expected ${(r.originalTotalExpected ?? 0).toFixed(2)} · Missing <span style={{ textDecoration: "line-through" }}>${(r.originalMissingAmount ?? 0).toFixed(2)}</span>
                    </p>
                    <p className="mtech-muted" style={{ padding: "0.25rem 0", color: "#0284c7", fontWeight: 600 }}>
                      Modified by Accounting: Received ${(r.totalReceived ?? 0).toFixed(2)} · Expected ${(r.totalExpected ?? 0).toFixed(2)} · Missing ${(r.missingAmount ?? 0).toFixed(2)}
                    </p>
                  </>
                ) : (r.totalReceived !== null || r.totalExpected !== null) && (
                  <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>
                    Received ${(r.totalReceived ?? 0).toFixed(2)} · Expected ${(r.totalExpected ?? 0).toFixed(2)} · Missing ${(r.missingAmount ?? 0).toFixed(2)}
                  </p>
                )}
                <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>{r.details}</p>
                {r.attachments.length > 0 && (
                  <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>
                    {r.attachments.map((a, i) => (
                      <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" style={{ color: "#93c5fd", marginRight: "0.5rem" }}>
                        {a.name}{i < r.attachments.length - 1 ? "," : ""}
                      </a>
                    ))}
                  </p>
                )}
                {r.reviewNote && (
                  <p className="mtech-muted" style={{ color: r.status === "rejected" || (r.status as string) === "denied" ? "#dc2626" : "#16a34a", fontWeight: 600, padding: "0.25rem 0", whiteSpace: "pre-line" }}>{r.status === "rejected" || (r.status as string) === "denied" ? "Reason rejected: " : r.modifiedAt ? "Accounting’s comment: " : "Response: "}{r.reviewNote}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Generic status-pill colors shared by Time Off/Attendance Dispute/Time
// Correction below — covers every status string PTO (denied/cancelled),
// corrections (rejected), and employee_requests (rejected/closed) can
// produce, so one map/label pair works for all three instead of three
// near-identical copies.
const REQUEST_STATUS_COLORS: Record<string, { bg: string; fg: string }> = {
  pending: { bg: "rgba(234,179,8,0.18)", fg: "#fde047" },
  approved: { bg: "rgba(16,185,129,0.18)", fg: "#6ee7b7" },
  rejected: { bg: "rgba(239,68,68,0.18)", fg: "#fca5a5" },
  denied: { bg: "rgba(239,68,68,0.18)", fg: "#fca5a5" },
  cancelled: { bg: "rgba(100,116,139,0.25)", fg: "#cbd5e1" },
  closed: { bg: "rgba(100,116,139,0.25)", fg: "#cbd5e1" },
};
function requestStatusLabel(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

const LEAVE_TYPES = ["Vacation", "Personal", "Sick", "Unpaid"];
const PTO_TYPE_LABELS: Record<PtoType, string> = {
  vacation: "Vacation",
  sick: "Sick Leave",
  personal: "Personal",
  holiday: "Holiday",
  unpaid: "Unpaid",
  bereavement: "Bereavement",
};

// Submit a PTO/Sick/Personal/Unpaid request and track your own — same
// "submit form + My Requests list" shape as Payroll Dispute above, backed
// by pto.ts's two-stage manager-then-(HR OR Accounting) approval instead of
// employee_requests. Paid leave (Vacation / Personal) follows the same
// 1-year PTO eligibility rule and remaining-PTO balance as desktop
// (isEligibleForPto / ptoYearWindow / ptoDaysUsed in pto.ts — the shared
// functions, so the two can't drift): once every PTO day this year is
// approved or pending, Vacation / Personal can't be submitted until the
// anniversary reset. Sick Leave's own allowance isn't checked here; the
// manager/HR/Accounting review stage catches that.
function MobileTimeOffView({ userName, profileId, companyId, role }: { userName: string; profileId: string | null; companyId: string | null; role: string | null }) {
  const [requests, setRequests] = useState<PtoRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [companyProfiles, setCompanyProfiles] = useState<ProfileRow[]>([]);
  const [leaveType, setLeaveType] = useState(LEAVE_TYPES[0]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [details, setDetails] = useState("");
  const [position, setPosition] = useState("");
  const [branch, setBranch] = useState<string>(LOCATIONS[0] || "");
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState("");
  // Personal / Sick / Unpaid need the Employee Attendance & Visit Exception
  // Report — same fields, signature and PDF as desktop Employee
  // Self-Service's Sick / Unpaid Leave forms (buildPtoSubmissionPdf).
  // Vacation doesn't.
  const [exceptionType, setExceptionType] = useState<ExceptionType>("missed_workday");
  const [otherDescription, setOtherDescription] = useState("");
  const [employeeIdOverride, setEmployeeIdOverride] = useState("");
  const sigPad = useSignaturePad({ width: 400, height: 110, defaultName: userName || "" });
  const needsReport = leaveType !== "Vacation";
  // Sick / Unpaid also need a proof photo or PDF (e.g. a doctor's note) — same as desktop.
  const needsProof = leaveType === "Sick" || leaveType === "Unpaid";
  const [proof, setProof] = useState<File | null>(null);

  // 1 year with the company before paid leave (Vacation / Personal) — same
  // rule and dates as desktop. Sick and Unpaid stay available from day one.
  const [hireDate, setHireDate] = useState<string | null>(null);
  const [hireDateLoaded, setHireDateLoaded] = useState(false);
  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    getProfileEmployeeInfo(profileId)
      .then((info) => { if (!cancelled) setHireDate(info?.hireDate || null); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setHireDateLoaded(true); });
    return () => { cancelled = true; };
  }, [profileId]);
  const myCreatedAt = companyProfiles.find((p) => p.id === profileId)?.created_at ?? null;
  const ptoEligibilityKnown = hireDateLoaded && !!(hireDate || myCreatedAt);
  const ptoEligible = ptoEligibilityKnown && isEligibleForPto(hireDate, myCreatedAt);
  const ptoEligibleOn = ptoEligibleDate(hireDate, myCreatedAt);
  // Only Vacation is paid PTO and draws on the balance (isPaidPtoType) — Personal is unpaid.
  const isPaidLeave = leaveType === "Vacation";
  // Only Vacation (paid PTO) waits for 1 year — Personal is unpaid and open from day 1.
  const paidLeaveBlocked = leaveType === "Vacation" && !ptoEligible;
  useEffect(() => {
    if (ptoEligibilityKnown && !ptoEligible && leaveType === "Vacation") setLeaveType("Personal");
  }, [ptoEligibilityKnown, ptoEligible, leaveType]);
  // Vacation and Personal both draw on the PTO allowance (ptoRequestsInYear).
  const ptoYear = ptoYearWindow(hireDate, myCreatedAt);
  // Only approved days come off; pending ones show beside the balance. A new
  // request still can't go past what's left after the pending ones.
  const ptoRemaining = ptoYear ? Math.max(0, ptoYear.allowance - ptoDaysUsed(requests, ptoYear)) : 0;
  const ptoPending = ptoYear ? ptoDaysPending(requests, ptoYear) : 0;
  const ptoAvailable = Math.max(0, ptoRemaining - ptoPending);
  const ptoUsedUp = ptoEligible && !loading && !!ptoYear && ptoAvailable <= 0;
  const myOffDays = companyProfiles.find((p) => p.id === profileId)?.off_days;
  // Holidays already paid for me aren't PTO days; an unpaid one (No Work, No Pay) is.
  const holidayNames = useHolidayNames(profileId);
  const requestedDays = startDate && endDate && startDate <= endDate ? workingDayCount(startDate, endDate, myOffDays, holidayNames) : null;

  useEffect(() => {
    getCompanyUsers().then(setCompanyProfiles).catch((e) => console.error("time off: load users failed", e));
  }, []);

  // Auto-fill from the technician's own profile, same as the desktop
  // Employee Self-Service PTO/Sick modal — they can still change either.
  useEffect(() => {
    if (!profileId) return;
    const myProfile = companyProfiles.find((p) => p.id === profileId);
    if (!myProfile) return;
    if (myProfile.role) setPosition(myProfile.role);
    if (myProfile.assigned_branch) setBranch(myProfile.assigned_branch);
  }, [profileId, companyProfiles]);

  const load = async () => {
    setLoading(true);
    try {
      const all = await getCompanyPtoRequests();
      setRequests(all.filter((r) => r.profileId === profileId));
    } catch (e) {
      console.error("time off: load requests failed", e);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, [profileId]);

  const submit = async () => {
    if (!profileId) {
      setMsg("Your profile hasn't loaded yet — try again in a moment.");
      return;
    }
    if (paidLeaveBlocked) {
      setMsg(ptoEligibilityKnown
        ? `${leaveType} leave needs 1 year with the company — you'll be eligible starting ${ptoEligibleOn}. Sick, Personal and Unpaid leave are available now.`
        : "Checking your PTO eligibility — try again in a moment.");
      return;
    }
    if (!startDate || !endDate) {
      setMsg("Select a start and end date.");
      return;
    }
    {
      const dateError = leaveFilingDateError(leaveType === "Sick" ? "sick" : leaveType === "Unpaid" ? "unpaid" : "vacation", startDate);
      if (dateError) {
        setMsg(dateError);
        return;
      }
    }
    if (requestedDays === 0) {
      setMsg(noLeaveDaysMessage(startDate, endDate, myOffDays, holidayNames));
      return;
    }
    if (isPaidLeave && ptoYear && requestedDays !== null && requestedDays > ptoAvailable) {
      setMsg(ptoAvailable <= 0
        ? `You have no PTO days left for Year ${ptoYear.tenureYear} — it resets ${ptoYear.end}. Unpaid leave is still available.`
        : `This request is ${requestedDays} day${requestedDays === 1 ? "" : "s"}, but you only have ${ptoAvailable} of ${ptoYear.allowance} PTO days left${ptoPending > 0 ? ` after your ${ptoPending} pending` : ""} for Year ${ptoYear.tenureYear} (resets ${ptoYear.end}).`);
      return;
    }
    if (!details.trim()) {
      setMsg(needsReport ? "Please describe the reason for this exception." : "Add a reason for the request.");
      return;
    }
    let signatureDataUrl: string | null = null;
    if (needsReport) {
      if (exceptionType === "other" && !otherDescription.trim()) {
        setMsg("Describe the exception for \"Other\".");
        return;
      }
      if (!sigPad.hasContent() || !(signatureDataUrl = sigPad.toDataURL())) {
        setMsg("Please sign to acknowledge the information above is accurate before submitting.");
        return;
      }
      if (!companyId) {
        setMsg("Your company couldn't be resolved yet — try again in a moment.");
        return;
      }
      if (needsProof && !proof) {
        setMsg(leaveType === "Sick" ? "Please attach a proof photo or PDF (e.g. a doctor's note)." : "Please attach a proof photo or PDF.");
        return;
      }
    }
    setSubmitting(true);
    setMsg("");
    try {
      const ptoTypeMap: Record<string, PtoType> = { Vacation: "vacation", Personal: "personal", Sick: "sick", Unpaid: "unpaid" };
      const ptoType = ptoTypeMap[leaveType] || "vacation";
      const myProfile = companyProfiles.find((p) => p.id === profileId) ?? null;
      const managerProfile = myProfile ? await resolveTeamLeadOrManager(myProfile, companyProfiles) : null;
      const reason = `Branch: ${branch} | Position: ${ROLE_LABELS[position] || position || "N/A"} - ${details.trim()}`;
      if (needsReport && signatureDataUrl && companyId) {
        const requestId = crypto.randomUUID();
        // Upload the proof first — if it fails, nothing has been submitted yet.
        const proofUrl = needsProof && proof ? await uploadPtoRequestAttachment(companyId, requestId, proof) : null;
        const { roleLabel: jobTitle } = getRoleDepartmentBreakdown(myProfile?.role ?? role);
        const { pdfUrl, employeeSignatureUrl } = await buildPtoSubmissionPdf({
          requestId,
          companyId,
          employeeInfo: {
            employeeName: userName || "",
            technicianId: myProfile?.technician_id || employeeIdOverride,
            jobTitle,
            department: myProfile?.assigned_branch || "",
            directManagerName: managerProfile?.display_name || managerProfile?.email || "",
          },
          dateOfIncident: startDate,
          exceptionType,
          otherDescription,
          detailedReason: details.trim(),
          employeeSignatureDataUrl: signatureDataUrl,
        });
        await createPtoRequest({
          id: requestId,
          profileId,
          ptoType,
          startDate,
          endDate,
          reason,
          requestedBy: profileId,
          managerId: managerProfile?.id ?? null,
          exceptionType,
          otherDescription,
          employeeSignatureUrl,
          employeeSignatureName: userName || "",
          pdfUrl,
        });
        if (proofUrl) await setPtoAttachmentUrl(requestId, proofUrl, profileId);
      } else {
        await createPtoRequest({
          profileId,
          ptoType,
          startDate,
          endDate,
          reason,
          requestedBy: profileId,
          managerId: managerProfile?.id ?? null,
        });
      }
      // Manager + every HR user (falling back to Admin/SuperAdmin if no
      // manager could be resolved) — same recipient rule the desktop PTO/
      // Sick submit flow uses, so nobody's request is stranded unseen.
      const recipients = new Map<string, ProfileRow>();
      if (managerProfile && managerProfile.id !== profileId) recipients.set(managerProfile.id, managerProfile);
      for (const p of companyProfiles) {
        if (p.id === profileId || !p.is_active) continue;
        const primary = (p.role || "").toUpperCase();
        if (primary === "HR" || primary === "HR_MANAGER" || (!managerProfile && (primary === "ADMIN" || primary === "SUPERADMIN"))) recipients.set(p.id, p);
      }
      const emoji = ptoType === "sick" ? "🤒" : "🗓️";
      const label = ptoType === "sick" ? "Sick Leave" : ptoType === "unpaid" ? "Unpaid Leave" : ptoType === "personal" ? "Personal Leave" : "PTO";
      await Promise.all(
        Array.from(recipients.values()).map((r) =>
          createNotification({
            recipientId: r.id,
            senderId: profileId,
            senderName: userName,
            body: `${emoji} New ${label} Request from ${userName} needs your approval: ${startDate} to ${endDate}.`,
            linkTo: "/m/dashboard/attendance-monitoring?tab=pto-management",
          }).catch((err) => console.error("Failed to notify", r.id, err))
        )
      );
      setStartDate("");
      setEndDate("");
      setDetails("");
      setLeaveType(LEAVE_TYPES[0]);
      setExceptionType("missed_workday");
      setOtherDescription("");
      setEmployeeIdOverride("");
      setProof(null);
      sigPad.clear();
      setMsg("Request submitted.");
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed to submit request.");
    } finally {
      setSubmitting(false);
      setTimeout(() => setMsg(""), 3000);
    }
  };

  return (
    <div data-tour="m-view-timeoff" className="mtech-scroll">
      <div className="mtech-payroll-heading">
        <div className="mtech-payroll-name">Time Off Request</div>
        <div className="mtech-payroll-sub">Request PTO, sick leave, or unpaid time off</div>
      </div>

      <div className="mtech-panel" style={{ marginTop: 0 }}>
        <div className="mtech-section-title" style={{ marginTop: 0 }}>Leave Type</div>
        <select className="mtech-bill-input full" value={leaveType} onChange={(e) => setLeaveType(e.target.value)}>
          {LEAVE_TYPES.map((t) => (
            <option key={t} value={t} disabled={t === "Vacation" && ptoEligibilityKnown && !ptoEligible}>{t}{t === "Vacation" && ptoEligibilityKnown && !ptoEligible ? ` (locked until ${ptoEligibleOn})` : t === "Vacation" && ptoUsedUp ? " (no PTO left)" : ""}</option>
          ))}
        </select>
        {paidLeaveBlocked && ptoEligibilityKnown && (
          <p style={{ marginTop: 6, fontSize: 12, color: "#fbbf24" }}>
            {leaveType} leave needs 1 year with the company — you'll be eligible starting {ptoEligibleOn}. Sick, Personal and Unpaid leave are available now.
          </p>
        )}
        {isPaidLeave && ptoUsedUp && ptoYear && (
          <p style={{ marginTop: 6, fontSize: 12, color: "#fbbf24" }}>
            You've used all {ptoYear.allowance} PTO days for Year {ptoYear.tenureYear} (approved or still pending). {leaveType} leave reopens on {ptoYear.end}. Unpaid leave is still available.
          </p>
        )}

        <div className="mtech-section-title">Position</div>
        {/* Always their primary position — not editable. */}
        <input
          className="mtech-bill-input full"
          type="text"
          readOnly
          value={position ? ROLE_LABELS[position] || position : "Loading…"}
          title="Your primary position (from your profile)"
          style={{ opacity: 0.75 }}
        />

        <div className="mtech-section-title">Branch</div>
        <select className="mtech-bill-input full" value={branch} onChange={(e) => setBranch(e.target.value)}>
          {LOCATIONS.map((location) => (
            <option key={location} value={location}>{location}</option>
          ))}
        </select>

        <div className="mtech-section-title">Start Date</div>
        <input className="mtech-bill-input full" type="date" min={earliestLeaveStart(leaveType === "Sick" ? "sick" : "vacation")} value={startDate} onChange={(e) => setStartDate(e.target.value)} />

        <div className="mtech-section-title">End Date</div>
        <input className="mtech-bill-input full" type="date" min={startDate || earliestLeaveStart(leaveType === "Sick" ? "sick" : "vacation")} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        {isPaidLeave && requestedDays !== null && (
          <p style={{ marginTop: 6, fontSize: 12, color: ptoYear && requestedDays > ptoAvailable ? "#f87171" : "#94a3b8" }}>
            Counts as {requestedDays} PTO day{requestedDays === 1 ? "" : "s"}. Your rest days (Sat/Sun unless your schedule says otherwise) and company holidays aren't counted.
            {ptoYear && ` You have ${ptoRemaining} left${ptoPending > 0 ? ` (${ptoPending} pending)` : ""}.`}
          </p>
        )}

        <div className="mtech-section-title">Reason</div>
        <textarea
          className="mtech-bill-input full"
          rows={4}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder={needsReport ? "Please provide details…" : "Why are you requesting time off?"}
        />

        {needsReport && (
          <>
            <p className="mtech-muted" style={{ padding: "0.5rem 0 0", color: "#cbd5e1" }}>
              {leaveType} leave needs the Employee Attendance &amp; Visit Exception Report — fill in the details below and sign.
            </p>

            <div className="mtech-section-title">Technician ID</div>
            {companyProfiles.find((p) => p.id === profileId)?.technician_id ? (
              <input
                className="mtech-bill-input full"
                type="text"
                value={companyProfiles.find((p) => p.id === profileId)?.technician_id || ""}
                readOnly
                disabled
                title="Auto-filled from your profile"
                style={{ opacity: 0.7 }}
              />
            ) : (
              <input className="mtech-bill-input full" type="text" value={employeeIdOverride} onChange={(e) => setEmployeeIdOverride(e.target.value)} placeholder="Not on file — type it in" />
            )}

            <div className="mtech-section-title">Exception Type</div>
            {(Object.keys(EXCEPTION_TYPE_LABELS) as ExceptionType[]).map((t) => (
              <label key={t} style={{ display: "flex", alignItems: "center", gap: "0.4rem", padding: "0.25rem 0", color: "#f1f5f9", fontSize: "0.85rem" }}>
                <input type="radio" name="mobileTimeOffExceptionType" checked={exceptionType === t} onChange={() => setExceptionType(t)} />
                {EXCEPTION_TYPE_LABELS[t]}
              </label>
            ))}
            {exceptionType === "other" && (
              <input className="mtech-bill-input full" type="text" value={otherDescription} onChange={(e) => setOtherDescription(e.target.value)} placeholder="Describe the exception…" />
            )}

            {needsProof && (
              <>
                <div className="mtech-section-title">Proof (photo or PDF) *</div>
                <p className="mtech-muted" style={{ padding: "0 0 0.4rem", color: "#94a3b8" }}>
                  {leaveType === "Sick" ? "e.g. a doctor's note or medical certificate." : "A photo or document supporting this leave."}
                </p>
                <label
                  className="mtech-bill-input full"
                  style={{ display: "flex", alignItems: "center", gap: "0.6rem", cursor: "pointer", borderStyle: "dashed" }}
                >
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    style={{ display: "none" }}
                    onChange={(e) => setProof(e.target.files?.[0] ?? null)}
                    disabled={submitting}
                  />
                  {proof && proof.type.startsWith("image/") ? (
                    <img src={URL.createObjectURL(proof)} alt="" style={{ width: 40, height: 40, objectFit: "cover", borderRadius: 6 }} />
                  ) : (
                    <span aria-hidden="true">📎</span>
                  )}
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {proof ? proof.name : "Take a photo or choose a file…"}
                  </span>
                  {proof && (
                    <button type="button" onClick={(e) => { e.preventDefault(); setProof(null); }} aria-label="Remove proof" style={{ padding: "0.2rem 0.4rem" }}>
                      ✕
                    </button>
                  )}
                </label>
              </>
            )}

            <div className="mtech-section-title">Employee Signature — I confirm the information above is accurate and truthful.</div>
            <canvas {...sigPad.canvasProps} className={`bg-white rounded-md block mx-auto w-full ${sigPad.canvasProps.className}`} style={{ maxWidth: "340px" }} />
            <div style={{ marginTop: "0.5rem" }}>
              <SignaturePadControls pad={sigPad} />
            </div>
          </>
        )}

        <button type="button" data-tour="m-submit" className="mtech-save-btn" onClick={submit} disabled={submitting || (isPaidLeave && ptoUsedUp)}>
          {submitting ? "Submitting…" : "Submit Request"}
        </button>
        {msg && <div className="mtech-save-msg">{msg}</div>}
      </div>

      <div style={{ fontWeight: 800, fontSize: "0.95rem", color: "#f1f5f9", margin: "0.4rem 0 0.1rem" }}>My Requests</div>
      {loading ? (
        <div className="mtech-muted" style={{ color: "#94a3b8" }}>Loading requests…</div>
      ) : requests.length === 0 ? (
        <div className="mtech-muted" style={{ color: "#94a3b8" }}>No requests submitted yet.</div>
      ) : (
        <div className="mtech-payroll-list">
          {requests.map((r) => (
            <div key={r.id} className="mtech-payroll-row">
              <div className="mtech-payroll-row-head">
                <div className="mtech-payroll-row-date">{r.startDate} – {r.endDate}</div>
                <div className="mtech-payroll-status" style={{ background: REQUEST_STATUS_COLORS[r.status].bg, color: REQUEST_STATUS_COLORS[r.status].fg }}>
                  {requestStatusLabel(r.status)}
                </div>
              </div>
              <div className="mtech-payroll-row-body" style={{ display: "block", padding: "0.4rem 0.85rem 0.7rem" }}>
                <p className="mtech-muted" style={{ padding: "0.25rem 0", fontWeight: 600 }}>
                  {PTO_TYPE_LABELS[r.ptoType] || r.ptoType} · {(r.hoursRequested / 8).toFixed(r.hoursRequested % 8 === 0 ? 0 : 1)} day{r.hoursRequested === 8 ? "" : "s"}
                </p>
                <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>{r.reason}</p>
                <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>
                  Manager: {requestStatusLabel(r.managerStatus)} · HR: {requestStatusLabel(r.hrStatus)} · Accounting: {requestStatusLabel(r.accountingStatus)}
                </p>
                {r.reviewNote && (
                  <p className="mtech-muted" style={{ color: (r.status as string) === "rejected" || (r.status as string) === "denied" ? "#dc2626" : "#16a34a", fontWeight: 600, padding: "0.25rem 0", whiteSpace: "pre-line" }}>{(r.status as string) === "rejected" || (r.status as string) === "denied" ? "Reason rejected: " : "Response: "}{r.reviewNote}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Submit a Ticket Time Dispute and track your own — replaces the old plain
// free-text Attendance Dispute (migration 0207): reports a failed On-Site
// Check-In (Work Start/Work Done only succeed within ON_SITE_CHECKIN_RADIUS_
// MILES of the customer's address — outside it, the button just silently
// disables, per handleImHere/handleImDone above) by picking the actual
// ticket and stating the real start/end time. Reviewed on desktop's
// Attendance Monitoring > Ticket Time Disputes tab (separate from the old
// Disputes & Inquiries tab, which still handles any already-pending legacy
// attendance_dispute rows). Approving writes these times straight onto the
// ticket's own onsite_arrived_at/onsite_done_at — not just a paper trail.
function MobileTicketTimeDisputeView({ userName, profileId, companyId, role, technicianName, scheduleTimezone, prefillTicketNo }: { userName: string; profileId: string | null; companyId: string | null; role: string | null; technicianName: string; scheduleTimezone: ScheduleTimezone; prefillTicketNo?: string | null }) {
  const [requests, setRequests] = useState<EmployeeRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [todaysStops, setTodaysStops] = useState<TechnicianRouteStop[]>([]);
  const [ticketNo, setTicketNo] = useState("");
  const [companyProfiles, setCompanyProfiles] = useState<ProfileRow[]>([]);
  useEffect(() => {
    getCompanyUsers().then(setCompanyProfiles).catch((e) => console.error("ticket time dispute: load users failed", e));
  }, []);
  // Employee Attendance & Visit Exception Report fields, folded directly
  // into this same submission (migration 0305) — see ticketDisputeReportPdf.ts.
  const [exceptionType, setExceptionType] = useState<TicketDisputeExceptionType>("missed_visit");
  const [otherDescription, setOtherDescription] = useState("");
  const [employeeIdOverride, setEmployeeIdOverride] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [scheduledTime, setScheduledTime] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  // Customer / Job Details auto-fill straight from the selected ticket
  // (Customer Name, Scheduled Time = the ticket's own time slot) — neither
  // is hand-typed anymore, same for Reschedule's Actual Day (the ticket's
  // own schedule_date) below. ticketScheduleDate is kept separately from
  // rescheduleActualDay so switching between Time Dispute/Reschedule mode
  // re-syncs Actual Day from the ticket instead of leaving a stale value.
  const [ticketScheduleDate, setTicketScheduleDate] = useState("");
  useEffect(() => {
    if (!ticketNo) {
      setCustomerName("");
      setScheduledTime("");
      setTicketScheduleDate("");
      return;
    }
    let cancelled = false;
    getTicketByNumber(ticketNo)
      .then((t) => {
        if (cancelled || !t) return;
        setCustomerName(t.customer || "");
        setScheduledTime(t.schedulePeriod || "");
        setTicketScheduleDate(t.schedule || "");
      })
      .catch((e) => console.error("ticket time dispute: failed to fetch ticket details", e));
    return () => { cancelled = true; };
  }, [ticketNo]);
  const sigPad = useSignaturePad({ width: 400, height: 110, defaultName: userName || "" });
  // Arriving from the Tickets tab's "Dispute" button (a missing-timestamp
  // card) — pre-select that ticket instead of leaving the dropdown blank.
  useEffect(() => {
    if (prefillTicketNo) setTicketNo(prefillTicketNo);
  }, [prefillTicketNo]);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [details, setDetails] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  // "time_dispute" (original flow — was there, app failed to log the
  // check-in, disputes the same-day start/end time) vs "reschedule" (the
  // ticket couldn't be done on its scheduled day at all and moved to a
  // different day — no start/end time, just which day it actually
  // happened). See migration 0307.
  const [disputeMode, setDisputeMode] = useState<"time_dispute" | "reschedule">("time_dispute");
  const [rescheduleActualDay, setRescheduleActualDay] = useState("");
  const [rescheduleDate, setRescheduleDate] = useState("");
  // Actual Day auto-fills from the ticket's own schedule_date — not
  // hand-picked — re-synced whenever the ticket changes or the tech
  // switches into Reschedule mode.
  useEffect(() => {
    if (disputeMode === "reschedule") setRescheduleActualDay(ticketScheduleDate);
  }, [disputeMode, ticketScheduleDate]);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState("");
  // .mtech-save-msg is styled green by default (a "saved" confirmation) —
  // this flips it red for a validation/submit failure instead of showing
  // an error in success-green.
  const [msgIsError, setMsgIsError] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);

  // This technician's own existing dispute status per ticket — shown right
  // in the dropdown, with the actual claimed time, so they can see at a
  // glance whether — and what — they've already disputed on a ticket before
  // filing another one. A still-pending one wins over an older approved one
  // for the same ticket (same priority the ticket-row indicator elsewhere
  // uses — it's the one actually awaiting action right now).
  const myDisputeStatusByTicketNo = useMemo(() => {
    const map = new Map<string, { status: "pending" | "approved"; time: string }>();
    for (const r of requests) {
      if (!r.ticketNo) continue;
      // Same dev-test sandbox exclusion as disputedTimeByTicketNo above —
      // a real dispute filed against a DEVTEST-* ticket shouldn't stick
      // around forever and block re-testing.
      if (import.meta.env.DEV && r.ticketNo.startsWith("DEVTEST-")) continue;
      const existing = map.get(r.ticketNo);
      if (existing?.status === "pending") continue; // a pending one already won this ticket
      if (r.status !== "pending" && r.status !== "approved") continue;
      map.set(r.ticketNo, {
        status: r.status as "pending" | "approved",
        time: `${fmtTimeInZone(r.disputedStartTime, scheduleTimezone)} – ${fmtTimeInZone(r.disputedEndTime, scheduleTimezone)} ${scheduleTimezone}`,
      });
    }
    return map;
  }, [requests, scheduleTimezone]);

  const load = async () => {
    setLoading(true);
    try {
      const all = await getCompanyEmployeeRequests();
      setRequests(all.filter((r) => r.requestType === "ticket_time_dispute" && r.profileId === profileId));
    } catch (e) {
      console.error("ticket time dispute: load requests failed", e);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, [profileId]);

  // Dev-only: getTechnicianTodayRoute is a live DB query, so it has no idea
  // about the hardcoded local-only test tickets used elsewhere in this file
  // (buildDevTestRouteTickets) — those never touch the real `tickets` table.
  // These fake stops are set immediately, independent of whether the real
  // query below succeeds, fails, or is still loading, so the dropdown is
  // never empty while testing locally. Submitting/approving against one of
  // these still exercises the full dispute flow (create, review, approve/
  // reject) — the one thing it CAN'T prove is the approve side-effect
  // actually landing on a ticket, since setTicketOnsiteCheckIn's update just
  // silently matches zero rows for a ticket number that doesn't really
  // exist. To verify that part specifically, pick a real scheduled ticket.
  const devTestStops: TechnicianRouteStop[] = import.meta.env.DEV
    ? [
        { ticketNo: "DEVTEST-003", status: "OP-Ready for Service", statusGroup: "open", timeSlot: "8-12", address: "233 Peachtree St NE, Atlanta, GA", arrivedAt: null, doneAt: null },
        { ticketNo: "DEVTEST-002", status: "OP-Ready for Service", statusGroup: "open", timeSlot: "8-12", address: "191 Peachtree St NE, Atlanta, GA", arrivedAt: null, doneAt: null },
        { ticketNo: "DEVTEST-004", status: "CL-Ready to Complete", statusGroup: "completed", timeSlot: "1-5", address: "101 Marietta St NW, Atlanta, GA", arrivedAt: null, doneAt: null },
      ]
    : [];
  useEffect(() => {
    setTodaysStops(devTestStops);
    if (!technicianName) return;
    getTechnicianTodayRoute(technicianName)
      .then((real) => setTodaysStops([...real, ...devTestStops]))
      .catch((e) => console.error("ticket time dispute: load today's tickets failed", e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [technicianName]);

  const submit = async () => {
    if (!profileId) {
      setMsgIsError(true);
      setMsg("Your profile hasn't loaded yet — try again in a moment.");
      return;
    }
    if (!ticketNo) {
      setMsgIsError(true);
      setMsg("Pick which ticket this is about.");
      return;
    }
    if (disputeMode === "time_dispute" && (!startTime || !endTime)) {
      setMsgIsError(true);
      setMsg("Enter the time you actually started and finished.");
      return;
    }
    if (disputeMode === "reschedule" && !rescheduleActualDay) {
      setMsgIsError(true);
      setMsg("Couldn't determine this ticket's scheduled date — pick the ticket again.");
      return;
    }
    // Reschedule Date is optional — at the time of filing the tech often
    // doesn't know yet when it'll actually be rescheduled to (that's
    // dispatch's call); they're just flagging that this one couldn't be
    // done as scheduled.
    if (!details.trim()) {
      setMsgIsError(true);
      setMsg(disputeMode === "reschedule" ? "Describe why it was rescheduled." : "Describe what went wrong with the check-in.");
      return;
    }
    if (files.length === 0) {
      setMsgIsError(true);
      setMsg("Attach proof (a photo or screenshot) before submitting.");
      return;
    }
    if (!sigPad.hasContent()) {
      setMsgIsError(true);
      setMsg("Please sign to acknowledge the information above is accurate before submitting.");
      return;
    }
    const signatureDataUrl = sigPad.toDataURL();
    if (!signatureDataUrl) {
      setMsgIsError(true);
      setMsg("Please sign to acknowledge the information above is accurate before submitting.");
      return;
    }
    if (!companyId) {
      setMsgIsError(true);
      setMsg("Your company couldn't be resolved yet — try again in a moment.");
      return;
    }
    setSubmitting(true);
    setMsgIsError(false);
    setMsg("");
    try {
      let attachments: { url: string; name: string }[] = [];
      const disputeKey = crypto.randomUUID();
      if (files.length > 0) {
        attachments = await Promise.all(
          files.map(async (f) => {
            const { url } = await uploadTicketTimeDisputeAttachment(companyId, disputeKey, f);
            return { url, name: f.name };
          })
        );
      }
      // A typed "10:00 AM" means 10:00 AM in the technician's own SCHEDULED
      // timezone (CST/EST, profiles.schedule_timezone) — not whatever
      // timezone their device's clock happens to be set to, same convention
      // Time Clock punches already follow (serverTime.ts). Confirmed bug
      // without this: a Central-time technician typing 10:00 AM was coming
      // back as 5:00 AM, since the earlier fix used the browser's own local
      // time instead of the technician's actual scheduled zone.
      const todayKey = zonedDateKey(new Date(), scheduleTimezone);
      // Reschedule mode has no start/end time to claim — disputedStart/End
      // stay null, which is exactly what setTicketOnsiteCheckIn's null-guard
      // at both approval call sites already relies on to skip writing onsite
      // times for a reschedule row (see migration 0307's header comment).
      let disputedStart: string | undefined;
      let disputedEnd: string | undefined;
      if (disputeMode === "time_dispute") {
        const [y, mo, d] = todayKey.split("-").map(Number);
        const [startHour, startMin] = startTime.split(":").map(Number);
        const [endHour, endMin] = endTime.split(":").map(Number);
        disputedStart = zonedWallClockToUtcIso(y, mo, d, startHour, startMin, scheduleTimezone);
        disputedEnd = zonedWallClockToUtcIso(y, mo, d, endHour, endMin, scheduleTimezone);
      }

      const myProfile = companyProfiles.find((p) => p.id === profileId) ?? null;
      const managerProfile = myProfile ? await resolveTeamLeadOrManager(myProfile, companyProfiles) : null;
      const { roleLabel: jobTitle } = getRoleDepartmentBreakdown(myProfile?.role ?? role);
      const { pdfUrl, employeeSignatureUrl } = await buildTicketDisputeSubmissionPdf({
        requestId: disputeKey,
        companyId,
        employeeInfo: {
          employeeName: userName || "",
          technicianId: myProfile?.technician_id || employeeIdOverride,
          jobTitle,
          department: myProfile?.assigned_branch || "",
          directManagerName: managerProfile?.display_name || managerProfile?.email || "",
        },
        dateOfIncident: disputeMode === "reschedule" ? (rescheduleActualDay || todayKey) : todayKey,
        exceptionType,
        otherDescription,
        detailedReason: details.trim(),
        ticketNo,
        customerName,
        scheduledTime,
        actionTaken,
        employeeSignatureDataUrl: signatureDataUrl,
      });

      await createEmployeeRequest({
        id: disputeKey,
        profileId,
        requestType: "ticket_time_dispute",
        details: details.trim(),
        requestedBy: profileId,
        ticketNo,
        disputedStartTime: disputedStart,
        disputedEndTime: disputedEnd,
        disputeMode,
        rescheduleActualDay: disputeMode === "reschedule" ? rescheduleActualDay : undefined,
        rescheduleDate: disputeMode === "reschedule" ? rescheduleDate : undefined,
        attachments,
        exceptionType,
        otherDescription,
        exceptionCustomerName: customerName,
        exceptionScheduledTime: scheduledTime,
        exceptionActionTaken: actionTaken,
        employeeSignatureUrl,
        employeeSignatureName: userName || "",
        pdfUrl,
      });
      void notifyRequestReviewers({
        body: `⚠️ New Ticket Time Dispute from ${userName} (Ticket ${ticketNo}).`,
        linkTo: "/m/accounting/accounting-dashboard?tab=ticketTimeDisputes",
        senderId: profileId,
        senderName: userName,
      });
      setTicketNo("");
      setStartTime("");
      setEndTime("");
      setDisputeMode("time_dispute");
      setRescheduleActualDay("");
      setRescheduleDate("");
      setDetails("");
      setFiles([]);
      setExceptionType("missed_visit");
      setOtherDescription("");
      setEmployeeIdOverride("");
      setCustomerName("");
      setScheduledTime("");
      setActionTaken("");
      sigPad.clear();
      setMsg("Dispute submitted.");
      setSubmitSuccess(true);
      await load();
      setTimeout(() => setSubmitSuccess(false), 4000);
    } catch (e) {
      setMsgIsError(true);
      setMsg(e instanceof Error ? e.message : "Failed to submit dispute.");
    } finally {
      setSubmitting(false);
      setTimeout(() => setMsg(""), 3000);
    }
  };

  return (
    <div data-tour="m-view-tickettimedispute" className="mtech-scroll">
      <div className="mtech-payroll-heading">
        <div className="mtech-payroll-name">Ticket Time Dispute</div>
        <div className="mtech-payroll-sub">Report a failed check-in, or a ticket that got rescheduled</div>
      </div>

      <div className="mtech-panel" style={{ marginTop: 0 }}>
        <div className="mtech-section-title" style={{ marginTop: 0 }}>Ticket</div>
        <select className="mtech-bill-input full" value={ticketNo} onChange={(e) => setTicketNo(e.target.value)}>
          <option value="">Select a ticket from today…</option>
          {todaysStops.map((s) => {
            const dispute = myDisputeStatusByTicketNo.get(s.ticketNo);
            // Colored option text so a technician can see at a glance
            // they've already filed on this one (and what time) before
            // starting another — <option> styling support is inconsistent
            // across mobile browsers (notably iOS), so the label text
            // itself always spells it out too, not just the color.
            if (dispute) {
              const isPending = dispute.status === "pending";
              return (
                <option key={s.ticketNo} value={s.ticketNo} style={{ color: isPending ? "#ca8a04" : "#16a34a" }}>
                  {s.ticketNo} — Already disputed ({isPending ? "Pending" : "Approved"}): {dispute.time}
                </option>
              );
            }
            return (
              <option key={s.ticketNo} value={s.ticketNo}>
                {s.ticketNo} — {s.address || "No address"}{s.timeSlot ? ` (${s.timeSlot})` : ""}
              </option>
            );
          })}
        </select>
        {todaysStops.length === 0 && (
          <p className="mtech-muted" style={{ padding: "0.15rem 0 0.25rem" }}>No tickets found for today yet.</p>
        )}

        <div className="mtech-section-title">Reschedule / Time Dispute</div>
        <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", padding: "0.25rem 0", color: "#f1f5f9", fontSize: "0.85rem" }}>
          <input type="radio" name="mobileDisputeMode" checked={disputeMode === "time_dispute"} onChange={() => setDisputeMode("time_dispute")} />
          Time Dispute — I was there, the check-in just didn't log
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", padding: "0.25rem 0", color: "#f1f5f9", fontSize: "0.85rem" }}>
          <input type="radio" name="mobileDisputeMode" checked={disputeMode === "reschedule"} onChange={() => setDisputeMode("reschedule")} />
          Reschedule — this ticket moved to a different day
        </label>

        {disputeMode === "time_dispute" ? (
          <>
            <div className="mtech-section-title">Start Time ({scheduleTimezone})</div>
            <input
              className="mtech-bill-input full"
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            />

            <div className="mtech-section-title">End Time ({scheduleTimezone})</div>
            <input
              className="mtech-bill-input full"
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
            />

            <div className="mtech-section-title">Reason</div>
            <textarea
              className="mtech-bill-input full"
              rows={4}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Describe the issue — e.g. GPS wouldn't register, signal was down, etc."
            />
          </>
        ) : (
          <>
            <div className="mtech-section-title">Actual Day</div>
            <input
              className="mtech-bill-input full"
              type="date"
              value={rescheduleActualDay}
              readOnly
              disabled
              title="Auto-filled from the ticket's scheduled date"
              style={{ opacity: 0.7 }}
            />

            <div className="mtech-section-title">Reschedule Date (optional)</div>
            <input
              className="mtech-bill-input full"
              type="date"
              value={rescheduleDate}
              onChange={(e) => setRescheduleDate(e.target.value)}
            />
            <p className="mtech-muted" style={{ padding: "0.15rem 0 0" }}>Leave blank if the new date isn't set yet.</p>

            <div className="mtech-section-title">Reason</div>
            <textarea
              className="mtech-bill-input full"
              rows={4}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Why did this ticket need to be rescheduled?"
            />
          </>
        )}

        <div className="mtech-section-title">Proof</div>
        <input
          className="mtech-bill-input full"
          type="file"
          multiple
          accept="image/*,.pdf"
          onChange={(e) => setFiles(Array.from(e.target.files || []))}
        />
        {files.length > 0 && (
          <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>{files.length} file{files.length === 1 ? "" : "s"} selected</p>
        )}

        <div className="mtech-section-title">Technician ID</div>
        {companyProfiles.find((p) => p.id === profileId)?.technician_id ? (
          <input
            className="mtech-bill-input full"
            type="text"
            value={companyProfiles.find((p) => p.id === profileId)?.technician_id || ""}
            readOnly
            disabled
            title="Auto-filled from your profile"
            style={{ opacity: 0.7 }}
          />
        ) : (
          <input className="mtech-bill-input full" type="text" value={employeeIdOverride} onChange={(e) => setEmployeeIdOverride(e.target.value)} placeholder="Not on file — type it in" />
        )}

        <div className="mtech-section-title">Exception Type</div>
        {(Object.keys(TICKET_DISPUTE_EXCEPTION_TYPE_LABELS) as TicketDisputeExceptionType[]).map((t) => (
          <label key={t} style={{ display: "flex", alignItems: "center", gap: "0.4rem", padding: "0.25rem 0", color: "#f1f5f9", fontSize: "0.85rem" }}>
            <input type="radio" name="mobileTicketDisputeExceptionType" checked={exceptionType === t} onChange={() => setExceptionType(t)} />
            {TICKET_DISPUTE_EXCEPTION_TYPE_LABELS[t]}
          </label>
        ))}
        {exceptionType === "other" && (
          <input className="mtech-bill-input full" type="text" value={otherDescription} onChange={(e) => setOtherDescription(e.target.value)} placeholder="Describe the exception…" />
        )}

        <div className="mtech-section-title">Customer / Job Details (If applicable)</div>
        <input className="mtech-bill-input full" type="text" value={customerName} readOnly disabled placeholder="Customer Name — auto-filled from ticket" title="Auto-filled from the ticket" style={{ opacity: 0.7 }} />
        <input className="mtech-bill-input full" style={{ marginTop: "0.4rem", opacity: 0.7 }} type="text" value={scheduledTime} readOnly disabled placeholder="Scheduled Time — auto-filled from ticket" title="Auto-filled from the ticket's time slot" />
        <input className="mtech-bill-input full" style={{ marginTop: "0.4rem" }} type="text" value={actionTaken} onChange={(e) => setActionTaken(e.target.value)} placeholder="Action Taken / Rescheduled Status" />

        <div className="mtech-section-title">Employee Signature — I confirm the information above is accurate and truthful.</div>
        <canvas {...sigPad.canvasProps} className={`bg-white rounded-md block mx-auto w-full ${sigPad.canvasProps.className}`} style={{ maxWidth: "340px" }} />
        <div style={{ marginTop: "0.5rem" }}>
          <SignaturePadControls pad={sigPad} />
        </div>

        <button type="button" data-tour="m-submit" className="mtech-save-btn" onClick={submit} disabled={submitting}>
          {submitting ? "Submitting…" : "Submit Dispute"}
        </button>
        {submitSuccess ? (
          <div
            style={{
              background: "rgba(34,197,94,0.15)",
              border: "1px solid rgba(34,197,94,0.4)",
              borderRadius: "10px",
              padding: "0.85rem",
              marginTop: "0.6rem",
              textAlign: "center",
              color: "#4ade80",
              fontWeight: 700,
              fontSize: "0.95rem",
            }}
          >
            ✅ Dispute Submitted
          </div>
        ) : (
          msg && <div className="mtech-save-msg" style={msgIsError ? { color: "#f87171" } : undefined}>{msg}</div>
        )}
      </div>

      <div style={{ fontWeight: 800, fontSize: "0.95rem", color: "#f1f5f9", margin: "0.4rem 0 0.1rem" }}>My Disputes</div>
      {loading ? (
        <div className="mtech-muted" style={{ color: "#94a3b8" }}>Loading disputes…</div>
      ) : requests.length === 0 ? (
        <div className="mtech-muted" style={{ color: "#94a3b8" }}>No disputes submitted yet.</div>
      ) : (
        <div className="mtech-payroll-list">
          {requests.map((r) => (
            <div key={r.id} className="mtech-payroll-row">
              <div className="mtech-payroll-row-head">
                <div className="mtech-payroll-row-date">{new Date(r.createdAt).toLocaleDateString()}</div>
                <div className="mtech-payroll-status" style={{ background: REQUEST_STATUS_COLORS[r.status].bg, color: REQUEST_STATUS_COLORS[r.status].fg }}>
                  {requestStatusLabel(r.status)}
                </div>
              </div>
              <div className="mtech-payroll-row-body" style={{ display: "block", padding: "0.4rem 0.85rem 0.7rem" }}>
                {r.ticketNo && <p className="mtech-muted" style={{ padding: "0.25rem 0", fontWeight: 600, color: "#93c5fd" }}>Ticket {r.ticketNo}</p>}
                {(r.disputedStartTime || r.disputedEndTime) && (
                  <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>
                    {fmtTimeInZone(r.disputedStartTime, scheduleTimezone)} – {fmtTimeInZone(r.disputedEndTime, scheduleTimezone)} {scheduleTimezone}
                  </p>
                )}
                <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>{r.details}</p>
                {r.attachments.length > 0 && (
                  <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>
                    {r.attachments.map((a, i) => (
                      <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" style={{ color: "#93c5fd", marginRight: "0.5rem" }}>
                        {a.name}{i < r.attachments.length - 1 ? "," : ""}
                      </a>
                    ))}
                  </p>
                )}
                {r.reviewNote && (
                  <p className="mtech-muted" style={{ color: r.status === "rejected" || (r.status as string) === "denied" ? "#dc2626" : "#16a34a", fontWeight: 600, padding: "0.25rem 0", whiteSpace: "pre-line" }}>{r.status === "rejected" || (r.status as string) === "denied" ? "Reason rejected: " : "Response: "}{r.reviewNote}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Submit a time correction and track your own — needs the employee's own
// "original" check-in/out/meal punch for the selected date (looked up via
// getMonthEntries, the same source MobileTimecardView already uses for
// today's entry) so the review queue can show what's being corrected FROM,
// not just what it's being corrected TO. Same two-stage manager-then-(HR OR
// Accounting) approval as Time Off, via timecardCorrections.ts.
/** An unticked Time Correction punch — locked on the timecard's own time. */
const LOCKED_TIME_STYLE: React.CSSProperties = { opacity: 0.5, cursor: "not-allowed" };

function MobileTimeCorrectionView({ userName, profileId, companyId, role, prefillDate }: { userName: string; profileId: string | null; companyId: string | null; role: string | null; prefillDate?: string | null }) {
  const [requests, setRequests] = useState<TimecardCorrectionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [companyProfiles, setCompanyProfiles] = useState<ProfileRow[]>([]);
  const [correctionDate, setCorrectionDate] = useState("");
  // Employee Attendance & Visit Exception Report fields, folded directly
  // into this same request (migration 0304) — see timecardCorrectionPdf.ts.
  // Time Correction "Issue" (migration 0333) — what went wrong.
  const [exceptionType, setExceptionType] = useState<CorrectionIssueType>("forgot_to_clock");
  const [otherDescription, setOtherDescription] = useState("");
  const [employeeIdOverride, setEmployeeIdOverride] = useState("");
  const sigPad = useSignaturePad({ width: 400, height: 110, defaultName: userName || "" });

  // Arriving via My Timecard's "Dispute This Time Card" button (a specific
  // day already selected there) — same idea as Payroll/Ticket Time
  // Dispute's own prefill props, jumps straight to that date instead of
  // making the tech pick it again.
  useEffect(() => {
    if (prefillDate) setCorrectionDate(prefillDate);
  }, [prefillDate]);
  const [correctedCheckIn, setCorrectedCheckIn] = useState("");
  const [correctedCheckOut, setCorrectedCheckOut] = useState("");
  const [correctedMealStart, setCorrectedMealStart] = useState("");
  const [correctedMealEnd, setCorrectedMealEnd] = useState("");
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgIsError, setMsgIsError] = useState(false);
  // The form fields all clear the instant submission succeeds, which reads
  // as "did anything happen?" if the only feedback is a plain line of text
  // below a now-blank form — this banner is the actual answer, impossible
  // to miss since it renders right where the button/eyes already are.
  const [submitSuccess, setSubmitSuccess] = useState(false);

  useEffect(() => {
    getCompanyUsers().then(setCompanyProfiles).catch((e) => console.error("time correction: load users failed", e));
  }, []);

  // How far back the date picker goes: 2 days, or just yesterday once today
  // already has a Check Out.
  const [correctionWindow, setCorrectionWindow] = useState<SelfCorrectionWindow | null>(null);
  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    getSelfCorrectionWindow(profileId)
      .then((w) => { if (!cancelled) setCorrectionWindow(w); })
      .catch((e) => console.error("time correction: load window failed", e));
    return () => { cancelled = true; };
  }, [profileId]);

  const load = async () => {
    setLoading(true);
    try {
      const all = await getCompanyTimecardCorrections();
      setRequests(all.filter((r) => r.profileId === profileId));
    } catch (e) {
      console.error("time correction: load requests failed", e);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, [profileId]);

  const shiftMinutes = correctionShiftMinutes(correctedCheckIn, correctedCheckOut);
  // Scheduled for 6 hours or less: no meal needed, even a minute or two over
  // (the time clock's Meal button never let them take one).
  const [scheduledShiftHours, setScheduledShiftHours] = useState<number | null>(null);
  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    getScheduledShiftHoursForProfile(profileId)
      .then((h) => { if (!cancelled) setScheduledShiftHours(h); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [profileId]);
  const mealRequired = correctionMealRequired(shiftMinutes, scheduledShiftHours);
  // Which punches the tech is correcting. Unticked fields stay locked on the
  // timecard's own time for the picked date; ticking one unlocks it.
  const [fix, setFix] = useState<CorrectionPunchSelection>(NO_CORRECTION_PUNCHES);
  const [dayEntry, setDayEntry] = useState<{ checkIn?: string; checkOut?: string; mealStart?: string; mealEnd?: string } | null>(null);
  const setterFor: Record<CorrectionPunch, (v: string) => void> = {
    checkIn: setCorrectedCheckIn,
    checkOut: setCorrectedCheckOut,
    mealStart: setCorrectedMealStart,
    mealEnd: setCorrectedMealEnd,
  };
  const toggleFix = (key: CorrectionPunch, on: boolean) => {
    setFix((prev) => ({ ...prev, [key]: on }));
    // Unticking puts the timecard's time back.
    if (!on) setterFor[key](dayEntry?.[key] || "");
  };
  // Pre-fill all four fields with what's on the timecard for the picked
  // date (Check In, Check Out, Meal Start, Meal End) — re-filled whenever
  // the date changes. A punch that isn't on the timecard stays blank.
  useEffect(() => {
    if (!profileId || !correctionDate) return;
    let cancelled = false;
    getEntryForDate(profileId, correctionDate)
      .then((e) => {
        if (cancelled) return;
        setDayEntry(e ?? null);
        setCorrectedCheckIn(e?.checkIn || "");
        setCorrectedCheckOut(e?.checkOut || "");
        setCorrectedMealStart(e?.mealStart || "");
        setCorrectedMealEnd(e?.mealEnd || "");
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [profileId, correctionDate]);

  const submit = async () => {
    if (!profileId) {
      setMsg("Your profile hasn't loaded yet — try again in a moment.");
      return;
    }
    if (!correctionDate) {
      setMsg("Select the date you're correcting.");
      return;
    }
    // Up to 2 days back, or only today and yesterday once today has a Check Out — checked against the server clock.
    try {
      await validateSelfCorrectionDate(profileId, correctionDate);
    } catch (err) {
      setMsgIsError(true);
      setMsg(err instanceof Error ? err.message : "That date can't be corrected.");
      return;
    }
    const timesError = validateCorrectionSelection(fix, {
      checkIn: correctedCheckIn,
      checkOut: correctedCheckOut,
      mealStart: correctedMealStart,
      mealEnd: correctedMealEnd,
      scheduledShiftHours,
    });
    if (timesError) {
      setMsgIsError(true);
      setMsg(timesError);
      return;
    }
    if (exceptionType === "other" && !otherDescription.trim()) {
      setMsg("Specify the issue for “Other”.");
      return;
    }
    if (!details.trim()) {
      setMsg("Add a reason for the correction.");
      return;
    }
    if (!sigPad.hasContent()) {
      setMsg("Please sign to acknowledge the information above is accurate before submitting.");
      return;
    }
    const signatureDataUrl = sigPad.toDataURL();
    if (!signatureDataUrl) {
      setMsg("Please sign to acknowledge the information above is accurate before submitting.");
      return;
    }
    if (!companyId) {
      setMsg("Your company couldn't be resolved yet — try again in a moment.");
      return;
    }
    setSubmitting(true);
    setMsg("");
    try {
      const [y, m] = correctionDate.split("-").map(Number);
      const monthEntries = await getMonthEntries(profileId, y, m - 1);
      const existing = monthEntries[correctionDate];
      const submittedMealStart = correctedMealStart;
      const submittedMealEnd = correctedMealEnd;

      const myProfile = companyProfiles.find((p) => p.id === profileId) ?? null;
      const managerProfile = myProfile ? await resolveTeamLeadOrManager(myProfile, companyProfiles) : null;
      const correctionId = crypto.randomUUID();
      const { roleLabel: jobTitle } = getRoleDepartmentBreakdown(myProfile?.role ?? role);
      const { pdfUrl, employeeSignatureUrl } = await buildCorrectionSubmissionPdf({
        correctionId,
        companyId,
        employeeInfo: {
          employeeName: userName || "",
          technicianId: myProfile?.technician_id || employeeIdOverride,
          jobTitle,
          department: myProfile?.assigned_branch || "",
          directManagerName: managerProfile?.display_name || managerProfile?.email || "",
        },
        workDate: correctionDate,
        exceptionType,
        otherDescription,
        reason: details.trim(),
        employeeSignatureDataUrl: signatureDataUrl,
      });

      await createTimecardCorrection({
        id: correctionId,
        profileId,
        workDate: correctionDate,
        originalCheckIn: existing?.checkIn || "",
        originalCheckOut: existing?.checkOut || "",
        correctedCheckIn,
        correctedCheckOut,
        originalMealStart: existing?.mealStart || "",
        originalMealEnd: existing?.mealEnd || "",
        correctedMealStart: submittedMealStart,
        correctedMealEnd: submittedMealEnd,
        reason: details.trim(),
        requestedBy: profileId,
        managerId: managerProfile?.id ?? null,
        exceptionType,
        otherDescription,
        employeeSignatureUrl,
        employeeSignatureName: userName || "",
        pdfUrl,
      });

      // Manager + every HR/Finance user + the requester themselves — same
      // recipient rule the desktop correction submit flow uses, so HR/
      // Finance get an early heads-up rather than only learning about it
      // once the manager has already approved.
      const recipients = new Map<string, ProfileRow>();
      if (managerProfile && managerProfile.id !== profileId) recipients.set(managerProfile.id, managerProfile);
      for (const p of companyProfiles) {
        if (!p.is_active) continue;
        const primary = (p.role || "").toUpperCase();
        if (primary === "HR" || primary === "HR_MANAGER" || primary === "FINANCE" || primary === "ACCOUNTING_MANAGER") recipients.set(p.id, p);
      }
      if (myProfile) recipients.set(myProfile.id, myProfile);
      await Promise.all(
        Array.from(recipients.values()).map((r) =>
          createNotification({
            recipientId: r.id,
            senderId: profileId,
            senderName: userName,
            body: `🕐 New Time Correction Request from ${userName} for ${correctionDate}.`,
            linkTo: r.id === profileId
              ? "/m/dashboard/employee-self-service?tab=requests"
              : "/m/dashboard/attendance-monitoring?tab=corrections",
          }).catch((err) => console.error("Failed to notify", r.id, err))
        )
      );

      setCorrectionDate("");
      setCorrectedCheckIn("");
      setCorrectedCheckOut("");
      setCorrectedMealStart("");
      setCorrectedMealEnd("");
      setFix(NO_CORRECTION_PUNCHES);
      setDetails("");
      setExceptionType("forgot_to_clock");
      setOtherDescription("");
      setEmployeeIdOverride("");
      sigPad.clear();
      setMsgIsError(false);
      setMsg("Correction submitted.");
      setSubmitSuccess(true);
      await load();
      setTimeout(() => setSubmitSuccess(false), 4000);
    } catch (e) {
      setMsgIsError(true);
      setMsg(e instanceof Error ? e.message : "Failed to submit correction.");
    } finally {
      setSubmitting(false);
      setTimeout(() => setMsg(""), 3000);
    }
  };

  return (
    <div data-tour="m-view-correction" className="mtech-scroll">
      <div className="mtech-payroll-heading">
        <div className="mtech-payroll-name">Time Correction</div>
        <div className="mtech-payroll-sub">Request a fix to a check-in, check-out, or meal punch</div>
      </div>

      <div className="mtech-panel" style={{ marginTop: 0 }}>
        <div className="mtech-section-title" style={{ marginTop: 0 }}>Date <span style={{ color: "#f87171" }}>*</span></div>
        <input
          className="mtech-bill-input full"
          type="date"
          required
          value={correctionDate}
          max={correctionWindow?.today ?? zonedDateKey(new Date(), "CST")}
          min={correctionWindow?.earliest ?? selfCorrectionEarliestDate(zonedDateKey(new Date(), "CST"), false)}
          onChange={(e) => setCorrectionDate(e.target.value)}
          onClick={openNativePicker}
        />
        {correctionWindow?.clockedInToday && (
          <p className="mtech-muted" style={{ padding: "0.25rem 0", color: "#fcd34d" }}>
            You're still clocked in, so today can't be corrected until you clock out.
          </p>
        )}

        <div className="mtech-section-title">What needs correcting? <span style={{ color: "#f87171" }}>*</span></div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.4rem 0.75rem", padding: "0.25rem 0" }}>
          {CORRECTION_PUNCHES.map(({ key, label }) => (
            <label key={key} style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.85rem" }}>
              <input type="checkbox" checked={fix[key]} onChange={(e) => toggleFix(key, e.target.checked)} />
              {label}
            </label>
          ))}
        </div>

        <div className="mtech-section-title">Corrected Clock In <span style={{ color: "#f87171" }}>*</span></div>
        <input className="mtech-bill-input full" type="time" required disabled={!fix.checkIn} style={fix.checkIn ? undefined : LOCKED_TIME_STYLE} value={correctedCheckIn} onChange={(e) => setCorrectedCheckIn(e.target.value)} onClick={openNativePicker} />

        <div className="mtech-section-title">Corrected Clock Out <span style={{ color: "#f87171" }}>*</span></div>
        <input className="mtech-bill-input full" type="time" required disabled={!fix.checkOut} style={fix.checkOut ? undefined : LOCKED_TIME_STYLE} value={correctedCheckOut} onChange={(e) => setCorrectedCheckOut(e.target.value)} onClick={openNativePicker} />

        <div className="mtech-section-title">Corrected Meal Out {mealRequired && <span style={{ color: "#f87171" }}>*</span>}</div>
        <input className="mtech-bill-input full" type="time" disabled={!fix.mealStart} style={fix.mealStart ? undefined : LOCKED_TIME_STYLE} value={correctedMealStart} onChange={(e) => setCorrectedMealStart(e.target.value)} onClick={openNativePicker} />

        <div className="mtech-section-title">Corrected Meal In {mealRequired && <span style={{ color: "#f87171" }}>*</span>}</div>
        <input className="mtech-bill-input full" type="time" disabled={!fix.mealEnd} style={fix.mealEnd ? undefined : LOCKED_TIME_STYLE} value={correctedMealEnd} onChange={(e) => setCorrectedMealEnd(e.target.value)} onClick={openNativePicker} />

        <p className="mtech-muted" style={{ padding: "0.25rem 0", color: mealRequired ? "#fcd34d" : undefined }}>
          {shiftMinutes === null
            ? `Tick the punch(es) to correct. The others stay locked on your timecard's times for that day. Meal Out/In are required only when the shift is over 6 hours${isShortScheduleForMeal(scheduledShiftHours) ? " (not for you: your schedule is 6 hours or less)" : ""}.`
            : mealRequired
            ? `Shift is ${formatShift(shiftMinutes)} — over 6 hours, so meal start and end are required.`
            : shiftMinutes > CORRECTION_MEAL_REQUIRED_AFTER_MINUTES
            ? `Shift is ${formatShift(shiftMinutes)} — meal break optional (your schedule is 6 hours or less).`
            : `Shift is ${formatShift(shiftMinutes)} — meal break optional (required only over 6 hours).`}
        </p>

        <div className="mtech-section-title">Technician ID</div>
        {companyProfiles.find((p) => p.id === profileId)?.technician_id ? (
          <input
            className="mtech-bill-input full"
            type="text"
            value={companyProfiles.find((p) => p.id === profileId)?.technician_id || ""}
            readOnly
            disabled
            title="Auto-filled from your profile"
            style={{ opacity: 0.7 }}
          />
        ) : (
          <input className="mtech-bill-input full" type="text" value={employeeIdOverride} onChange={(e) => setEmployeeIdOverride(e.target.value)} placeholder="Not on file — type it in" />
        )}

        <div className="mtech-section-title">Issue</div>
        {(Object.keys(CORRECTION_ISSUE_LABELS) as CorrectionIssueType[]).map((t) => (
          <label key={t} style={{ display: "flex", alignItems: "center", gap: "0.4rem", padding: "0.25rem 0", color: "#f1f5f9", fontSize: "0.85rem" }}>
            <input type="radio" name="mobileCorrectionExceptionType" checked={exceptionType === t} onChange={() => setExceptionType(t)} />
            {t === "other" ? "Other: Specify" : CORRECTION_ISSUE_LABELS[t]}
          </label>
        ))}
        {exceptionType === "other" && (
          <input className="mtech-bill-input full" type="text" value={otherDescription} onChange={(e) => setOtherDescription(e.target.value)} placeholder="Specify the issue…" />
        )}

        <div className="mtech-section-title">Reason</div>
        <textarea
          className="mtech-bill-input full"
          rows={4}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="What happened?"
        />

        <div className="mtech-section-title">Employee Signature — I confirm the information above is accurate and truthful.</div>
        <canvas {...sigPad.canvasProps} className={`bg-white rounded-md block mx-auto w-full ${sigPad.canvasProps.className}`} style={{ maxWidth: "340px" }} />
        <div style={{ marginTop: "0.5rem" }}>
          <SignaturePadControls pad={sigPad} />
        </div>

        <button type="button" data-tour="m-submit" className="mtech-save-btn" onClick={submit} disabled={submitting}>
          {submitting ? "Submitting…" : "Submit Correction"}
        </button>
        {submitSuccess ? (
          <div
            style={{
              background: "rgba(34,197,94,0.15)",
              border: "1px solid rgba(34,197,94,0.4)",
              borderRadius: "10px",
              padding: "0.85rem",
              marginTop: "0.6rem",
              textAlign: "center",
              color: "#4ade80",
              fontWeight: 700,
              fontSize: "0.95rem",
            }}
          >
            ✅ Correction Submitted
          </div>
        ) : (
          msg && <div className="mtech-save-msg" style={msgIsError ? { color: "#f87171" } : undefined}>{msg}</div>
        )}
      </div>

      <div style={{ fontWeight: 800, fontSize: "0.95rem", color: "#f1f5f9", margin: "0.4rem 0 0.1rem" }}>My Corrections</div>
      {loading ? (
        <div className="mtech-muted" style={{ color: "#94a3b8" }}>Loading corrections…</div>
      ) : requests.length === 0 ? (
        <div className="mtech-muted" style={{ color: "#94a3b8" }}>No corrections submitted yet.</div>
      ) : (
        <div className="mtech-payroll-list">
          {requests.map((r) => (
            <div key={r.id} className="mtech-payroll-row">
              <div className="mtech-payroll-row-head">
                <div className="mtech-payroll-row-date">{r.workDate}</div>
                <div className="mtech-payroll-status" style={{ background: REQUEST_STATUS_COLORS[r.status].bg, color: REQUEST_STATUS_COLORS[r.status].fg }}>
                  {requestStatusLabel(r.status)}
                </div>
              </div>
              <div className="mtech-payroll-row-body" style={{ display: "block", padding: "0.4rem 0.85rem 0.7rem" }}>
                {(r.correctedCheckIn || r.correctedCheckOut) && (
                  <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>
                    Check: {r.originalCheckIn || "—"} → {r.correctedCheckIn || "—"} / {r.originalCheckOut || "—"} → {r.correctedCheckOut || "—"}
                  </p>
                )}
                {(r.correctedMealStart || r.correctedMealEnd) && (
                  <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>
                    Meal: {r.originalMealStart || "—"} → {r.correctedMealStart || "—"} / {r.originalMealEnd || "—"} → {r.correctedMealEnd || "—"}
                  </p>
                )}
                <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>{r.reason}</p>
                <p className="mtech-muted" style={{ padding: "0.25rem 0" }}>
                  Manager: {requestStatusLabel(r.managerStatus)} · HR: {requestStatusLabel(r.hrStatus)} · Accounting: {requestStatusLabel(r.accountingStatus)}
                </p>
                {r.status === "rejected" && r.reviewNote && (
                  <p className="mtech-muted" style={{ color: "#dc2626", fontWeight: 600, padding: "0.25rem 0", whiteSpace: "pre-line" }}>Reason rejected: {r.reviewNote}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Generic "coming soon on mobile" screen for views where the desktop
// implementation isn't practical on a phone.
/** Guides tab: step-by-step tours of the app, grouped by category. Manager tours only show to managers. */
function MobileGuidesView({
  isManager,
  isSeniorBranchManager,
  onStart,
}: {
  isManager: boolean;
  isSeniorBranchManager: boolean;
  onStart: (tour: MobileTour) => void;
}) {
  const visible = MOBILE_TOURS.filter(
    (t) => t.audience === "everyone" || (t.audience === "manager" && isManager) || (t.audience === "sbm" && isSeniorBranchManager)
  );
  return (
    <div className="mtech-scroll mtech-clockin">
      <div className="mtech-clockin-heading">
        <div className="mtech-clockin-title">Guides</div>
        <div className="mtech-clockin-sub">Short tours of the app. They only show you around — nothing is tapped or saved.</div>
      </div>
      {MOBILE_TOUR_CATEGORIES.map((cat) => {
        const tours = visible.filter((t) => t.category === cat);
        if (tours.length === 0) return null;
        return (
          <div key={cat} style={{ marginBottom: 14 }}>
            <div className="mtech-section-title" style={{ padding: "0 4px" }}>{cat}</div>
            <div className="mtech-clockin-list">
              {tours.map((t) => (
                <div key={t.id} className="mtech-clockin-row">
                  <div className="mtech-clockin-row-info">
                    <div className="mtech-clockin-row-name">{t.title}</div>
                    <div className="mtech-clockin-row-status">{t.summary} · {t.steps.length} steps</div>
                  </div>
                  <button type="button" className="mtech-clockin-btn" onClick={() => onStart(t)}>
                    Start
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MobileStubView({ title, message }: { title: string; message: string }) {
  return (
    <div className="mtech-scroll mtech-stub">
      <div className="mtech-stub-icon">🚧</div>
      <div className="mtech-stub-title">{title}</div>
      <p className="mtech-stub-message">{message}</p>
    </div>
  );
}
