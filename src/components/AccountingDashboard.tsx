import { weeklyOtPremium, type TechWeeklyOt } from "@/lib/techWeeklyOvertime";
import { buildOvertimeDisplay } from "@/lib/techOvertimeDisplay";
import type { ReviewedWeeklySource } from "@/lib/reviewedWeeklyBreakdown";
import { capPtoHours } from "@/lib/ptoHours";
export type { TechWeeklyOt } from "@/lib/techWeeklyOvertime";
import { paidHolidayDates, todayCentralISO } from "@/lib/holidayPay";
import { fixedSalaryForPaidDates } from "@/lib/fixedSalaryPaidDays";
import { TraineeMonitoringTab } from "@/components/TraineeMonitoringTab";
import { resolveTrainingRecord, trainingWindow } from "@/lib/fieldStartDate";
import { getTrainingDates } from "@/lib/supabase/trainingDates";
import { useState, useEffect, useCallback, useMemo, useRef, Fragment, useDeferredValue } from "react";
import { Link, useSearch, useNavigate } from "@tanstack/react-router";
import { useSmartBack } from "@/hooks/useSmartBack";
import { usePersistedTab } from "@/lib/usePersistedTab";
import { BrandedLoader } from "@/components/BrandedLoader";
import {
  ChevronLeft,
  DollarSign,
  TrendingUp,
  FileText,
  LogOut,
  RefreshCw,
  AlertCircle,
  Loader2,
  ChevronDown,
  ChevronRight,
  Download,
  Mail,
  Send,
  Eye,
  MapPin,
  Trash2,
  Plus,
  Clock,
  X,
  Ban,
  Columns3,
  Route as RouteIcon,
  Bell,
  Users,
  Paperclip,
  RotateCcw,
  Pencil,
  Check,
  ExternalLink,
  History,
  Search,
  Building2,
  Car,
  ChartLine,
} from "lucide-react";
import * as XLSX from "xlsx";
import type { ModuleDef, SubModuleDef } from "@/lib/modules";
import { supabase } from "@/lib/supabase/client";
import { EmployeePayrollDetailModal } from "@/components/EmployeePayrollDetailModal";
import { getRepairStatuses, type RepairStatus } from "@/lib/supabase/repairStatuses";
import { TicketColumnFilter } from "@/components/TicketColumnFilter";
import { getRoleDepartmentBreakdown, normalizeRole, ROLE_LABELS, TECHNICIAN_PAY_ROLES, paysAsTechnician, isMealAlwaysPaidRole, usesFlatWeeklyOvertimeThreshold, isCarIqEligible, mileageRateForCarIq, CAR_IQ_MILEAGE_RATE_WITH, CAR_IQ_MILEAGE_RATE_WITHOUT, isTechScopeSubject, isTechScopedViewer, isSuperAdminRole } from "@/lib/roleLabels";
import { getCompanyCarIqHistory, addCarIqHistoryEntry, updateCarIqHistoryEffectiveDate, carIqEntryEffectiveOn, carIqSwitchDatesInRange, type CarIqHistoryEntry } from "@/lib/supabase/carIqHistory";
import { getCarIqMileageRateHistory, addCarIqMileageRate, deleteCarIqMileageRate, carIqRatesOn, carIqRateChangeDatesInRange, CAR_IQ_RATE_HISTORY_START, type CarIqMileageRateEntry } from "@/lib/supabase/companySettings";
import { calcWorkedHours, getMyProfileSchedule, resolveScheduledNetHours, computeMealTimeCredit, computeScheduledDutyHours, getAttendanceForRange, startOfWeekSunday, splitRegularOvertimeWeekly, addDaysISO, CSR_WEEKLY_OVERTIME_THRESHOLD } from "@/lib/supabase/timecards";
import { payGraceMinutesFor } from "@/lib/attendanceGrace";
import { updatePayrollLineItemPaid } from "@/lib/supabase/payslips";
import { getTechTaxLines, getTechTaxLinesForPeriod, taxLineAmount, type TechTaxLine } from "@/lib/supabase/techTaxLines";
import { getEmployeeInfoByProfileIds, getCompanyUsers, getTechnicianContactInfoByIds, setEmployeeHasCarIq, getUserStatusChanges, type AccountStatusChange, type EmployeeInfo } from "@/lib/supabase/users";
import { resolveTeamLeadOrManager } from "@/lib/notifyRouting";
import { createNotification } from "@/lib/supabase/notifications";
import { getCompanyPtoRequests, isPaidPtoType, ptoEligibleDate, type PtoRequestRow } from "@/lib/supabase/pto";
import { getCompanyHolidaysInRange, type CompanyHolidayRow } from "@/lib/supabase/companyHolidays";
import { getCompanyTimecardCorrections, type TimecardCorrectionRow } from "@/lib/supabase/timecardCorrections";
import {
  getTechRepairRates,
  getTechCompletedRepairCounts,
  getTechAssignedCounts,
  getTechSecondCounts,
  getTechManualPayItems,
  upsertTechManualPayItem,
  deleteTechManualPayItem,
  getTechCategoryOverrides,
  upsertTechCategoryOverride,
  getTechAutoMileageTotals,
  techRateFor as techRateForRates,
  getTechCustomPayItems,
  getAllTechCustomPayItemsForPeriod,
  addTechCustomPayItem,
  updateTechCustomPayItem,
  deleteTechCustomPayItem,
  getTechRedoTickets,
  getTechOnHoldTickets,
  getCarryoverTickets,
  buildTechActivityBreakdown,
  type TechRepairRate,
  type TechRepairCount,
  type TechCarryoverTicket,
  type TechManualPayItem,
  type TechCustomPayItem,
  type TechCategoryOverride,
} from "@/lib/supabase/techPayroll";
import { markCarryoversConsumed } from "@/lib/supabase/lateTicketCompletions";
import { TechActivityReportModal, hasPendingReportChanges } from "@/components/TechActivityReportModal";
import { getMileageEntries, softDeleteMileageEntry, restoreMileageEntry, syncMileageFromTickets, setMileageEntryPayrollExcluded, reconcileMileageNoPhotoHolds, mileageEffectiveTotal, resetMileageRouteConfirmation, type MileageEntry } from "@/lib/supabase/mileage";
import { MileageDayRouteModal } from "@/components/MileageDayRouteModal";
import { FlashTechCalendarPage } from "@/components/FlashTechCalendarPage";
import { ExpenseTrackingPage } from "@/components/ExpenseTrackingPage";
import { TicketAttendanceTab } from "@/components/TicketAttendanceTab";
import { TicketTimeDisputesTab } from "@/components/TicketTimeDisputesTab";
import { BranchManagerCommissionTab } from "@/components/BranchManagerCommissionTab";
import { getPayrollPeriodLocks, isLockedFor, isScopedReopen, lockStateOf, locksForGroup, formatCentral, payrollLockAreaLabel, payrollLockGroupLabel, payrollLockGroupOf, timeLeft, type PayrollLockGroup, type PayrollPeriodLock } from "@/lib/supabase/payrollPeriodLocks";
import { ReviewedPeriodsTab } from "@/components/ReviewedPeriodsTab";
import { PayrollHistoryTab } from "@/components/PayrollHistoryTab";
import { PayrollTrendTab } from "@/components/PayrollTrendTab";
import { upsertPayrollReviewBreakdown, type PayrollReviewAmounts } from "@/lib/supabase/payrollReviewBreakdowns";
import { getCompanyEmployeeRequests, updateEmployeeRequestStatus, linkPayrollDisputeCustomPayItem, modifyPayrollDispute, restorePayrollDisputeOriginal, type EmployeeRequestRow } from "@/lib/supabase/employeeRequests";
import { setTicketOnsiteCheckIn } from "@/lib/supabase/tickets";
import { TIME_ZONES, type ScheduleTimezone } from "@/lib/serverTime";
import { perCutoffSalary, getSalaryHistory, mixedPeriodFixedPay, type MixedPeriodFixedPay } from "@/lib/supabase/salary";
import { STATE_MIN_WAGE_2026, stateMinWageOn } from "@/lib/stateMinWage";
import { getBranchRates, upsertBranchRate, type BranchRate } from "@/lib/supabase/branchRates";
import { getPayrollReviewMarks, markPayrollReviewed, clearPayrollReviewMark, type PayrollReviewMark } from "@/lib/supabase/payrollReviewMarks";
import { cents, centsSummaryTotal, groupCustomPayLines } from "@/lib/payRounding";
import { getPayrollAdjustmentsForPeriod, payrollAdjustmentsEligible, resolveAdjustmentLines, sumPayrollAdjustments, type PayrollAdjustment } from "@/lib/supabase/payrollAdjustments";
import { getHourlyOtOverrides, setHourlyOtOverride, clearHourlyOtOverride, type HourlyOtOverride } from "@/lib/supabase/payrollHourlyOtOverrides";
import { useAuth } from "@/lib/auth";
import { getGmailConnectionStatus, disconnectGmail, sendPayslipEmail, type GmailConnectionStatus, type GmailRegion } from "@/lib/supabase/gmailConnection";
import { auth as firebaseAuth } from "@/lib/firebase/config";
import { listTicketPhotos, hasTicketPhotos, type TicketPhoto } from "@/lib/firebase/storage";
import { captureHtmlToPdfBlob, captureHtmlPagesToPdfBlob, blobToBase64 } from "@/lib/pdfCapture";
import { PayslipPreviewModal } from "@/components/PayslipPreviewModal";
import { computeStateHourlyMatch } from "@/lib/stateHourlyMatch";
import { renderPayslipBodyHtml, renderTechActivitySummaryPageHtml, PAYSLIP_STYLES, formatClockTime, offDaysInRange, ptoDaysInRange, isNonWorkedPayslipRow, type PayslipDailyRow, type EmployeePayslipData } from "@/lib/payslipTemplate";
import { ActivityLogPanel } from "@/components/ActivityLogPanel";
import { NewPromotionsButton } from "@/components/NewPromotionsButton";
import { NewHiresFormsButton } from "@/components/NewHiresFormsButton";
import { logModuleActivity, getModuleActivityLog, getModuleActivityLogByAction, moduleActivityActionLabel, MODULE_ACTIVITY_ACTION_LABELS, type ModuleActivityLogEntry } from "@/lib/supabase/moduleActivityLog";
import { todayISO, formatISODate, localISODate } from "@/lib/localDate";
import { currentPayPeriod, formatLockPeriod, isPayPeriod, listPayPeriods } from "@/lib/payPeriods";
import { toast } from "sonner";

// ─── Constants ───────────────────────────────────────────────────────────────
// All pay is in USD — PH rates are entered in dollars and every payroll line
// is saved in USD. The old fixed ₱57 = $1 conversion for early peso-saved
// lines was removed 2026-10-26 (none were left; the rate was out of date).
// Hours worked are computed client-side from real check_in/check_out punches
// (timecard_entries.hours_worked/overtime_hours are never populated by the
// clock-in/out save flow) — same convention as PayrollCalculationPage.tsx.
const REGULAR_HOURS_PER_DAY = 8;

// Supabase caps an unbounded select at 1000 rows — the profiles,
// salary_entries, and payroll_line_items queries in fetchData below have no
// row limit (payroll_line_items has no filter at all). Page through each in
// chunks of 1000 instead.
const PAGE_SIZE = 1000;

// Mileage tab's column visibility picker — same pattern as Part Receive's
// own Columns3 button (PartReceive.tsx): a checklist of every column,
// persisted to localStorage so it stays put between visits.
const MILEAGE_COLUMNS = [
  { key: "date", label: "Date" },
  { key: "technician", label: "Technician" },
  { key: "ticketNo", label: "Ticket #" },
  { key: "status", label: "Status" },
  { key: "photos", label: "Photos" },
  { key: "address", label: "Address" },
  { key: "contactNumber", label: "Contact Number" },
  { key: "email", label: "Email" },
  { key: "legMileage", label: "This Stop (mi)" },
  { key: "totalMileage", label: "Total Mileage" },
  { key: "payroll", label: "Payroll" },
  { key: "reason", label: "Reason" },
  { key: "actions", label: "Actions" },
] as const;
type MileageColumnKey = (typeof MILEAGE_COLUMNS)[number]["key"];
const MILEAGE_COLUMN_VISIBILITY_KEY = "ahs:mileage:visible-columns";
function loadMileageVisibleColumns(): Record<string, boolean> {
  const allVisible = Object.fromEntries(MILEAGE_COLUMNS.map((c) => [c.key, true]));
  try {
    const raw = localStorage.getItem(MILEAGE_COLUMN_VISIBILITY_KEY);
    if (!raw) return allVisible;
    return { ...allVisible, ...(JSON.parse(raw) as Record<string, boolean>) };
  } catch {
    return allVisible;
  }
}

// ─── Types ───────────────────────────────────────────────────────────────────
export interface SupabaseEmployee {
  id: string;
  full_name: string;
  department: string | null;
  roleLabel: string | null;
  country: string | null;  // derived: "PH" if assigned_branch===Philippines, else "US"
  hourly_rate: number | null;
  status: string | null;
  // profile fields
  display_name?: string;
  username?: string;
  role?: string;
  extraRoles?: string[] | null;
  assigned_branch?: string;
  email?: string;
  offDays?: number[];
  requiredCheckIn?: string;
  requiredCheckOut?: string;
  workingHours?: number | null;
  mealMinutes?: number | null;
  /** profiles.schedule_timezone — used to show a Ticket Time Dispute's claimed time in the disputing technician's own zone (same convention Time Clock/Mobile use), not the admin's. */
  scheduleTimezone?: ScheduleTimezone;
  /** Never draws a salary through this system (e.g. the owner) — skipped by
   *  generatePayroll(), the missing-clock-out gate, and the nation/department
   *  export, but stays visible in the Payroll tab table so it can be
   *  unchecked again later. See migration 0112. */
  payrollExcluded: boolean;
  /** profiles.is_active — a deactivated account is excluded from every row
   *  list on this dashboard (Office/Tech Payroll, Mileage's technician
   *  picker) since there's nothing left to pay or schedule going forward,
   *  but `employees` itself still includes them so historical records tied
   *  to their profile_id (already-synced mileage entries, past payroll line
   *  items) can still resolve a real name instead of falling back to "—". */
  isActive: boolean;
  /** profiles.employment_type === "trainee" (Master List) — drives the amber
   *  "Trainee" badge on payroll rows, same convention TechnicianFormChecklistPage.tsx
   *  already uses next to a name. */
  isTrainee: boolean;
  /** profiles.tier_level (migration 0162) — same field Master List's "Current
   *  Technicians" tab and Staff List's own "Tier Level" tab edit; shown here
   *  as a yellow badge beside Role. */
  tierLevel: string | null;
  /** profiles.training_end_date (migration 0297) — the trainee daily $100
   *  guarantee applies to every day from this employee's hireDate through
   *  this date, inclusive. Null means no trainee window is set. Distinct
   *  from isTrainee, which is a single permanent flag with no date range —
   *  this lets someone who graduated mid-period keep the guarantee for
   *  their trainee days without it bleeding into days after graduation. */
  trainingEndDate: string | null;
  hrTrainingStart?: string | null;
  hrFieldStart?: string | null;
  /** profiles.created_at — the 1-year PTO date's fallback when HR has no hire date (ptoEligibleDate). */
  createdAt?: string | null;
}

interface SalaryEntry {
  profile_id: string;
  effective_date: string;
  compensation_type: "hourly" | "fixed";
  hourly_rate: number;
  annual_salary: number | null;
  created_at: string;
}

interface TimecardEntry {
  profile_id: string | null;
  employee_id: string | null;
  work_date: string;
  check_in: string | null;
  check_out: string | null;
  meal_start: string | null;
  meal_end: string | null;
  status: string;
  /** The state the day was worked in — the trainee $100 check prices the day at that state's minimum when it's higher. */
  state?: string | null;
}

interface PayrollRun {
  id: string;
  period_start: string;
  period_end: string;
  status: string;
  generated_at: string | null;
}

interface PayrollLineItem {
  payroll_run_id: string;
  profile_id: string;
  hours_worked: number;
  overtime_hours: number;
  hourly_rate: number;
  regular_pay: number;
  overtime_pay: number;
  gross_pay: number;
  net_pay: number;
  currency: string;
  extra_pay: number;
  notes: string | null;
  paid: boolean;
  paid_at: string | null;
  compensation_type: "hourly" | "fixed";
  annual_salary: number | null;
  /** Saved with the line (migration 0393) — the reimbursement / deduction / tax lines behind net_pay. */
  breakdown?: { adjustments?: { kind: string; description: string; amount: number; percent: number | null }[] } | null;
}

interface PayrollAuditLogRow {
  action: string;
  employee_name: string;
  details: string | null;
  amount: number | null;
  created_at: string;
}

export interface EmployeePayrollRow {
  techWeeklySource?: ReviewedWeeklySource;
  employee: SupabaseEmployee;
  compensationType: "hourly" | "fixed";
  /** Only meaningful when compensationType is "hourly" — 0 for fixed-salary employees. */
  hourlyRate: number;
  hourlyRateUSD: number;
  /** Only set when compensationType is "fixed". */
  annualSalary: number | null;
  hoursWorked: number;
  overtimeHours: number;
  /** Scheduled ("duty") hours for the period — see computeDutyHours. */
  dutyHours: number;
  grossPay: number;
  grossPayUSD: number;
  /** Tech Payroll only — completed repair tickets in the period. 0 for Office/fixed-salary rows. */
  ticketsCompleted: number;
  /** Tech Payroll only — visits assigned in the period regardless of outcome. 0 for Office/fixed-salary rows. */
  ticketsAssigned: number;
  /** Tech Payroll only — dollar amount for these specific repair-type categories (already included in grossPay, broken out for their own columns). */
  techCategoryPay: { twoManJob: number; backTub: number; sealedSystem: number; sealedSystemR600: number };
  /** Tech Payroll only — completed (redo-excluded) count per repair_type, every configured category, for the Tech Activity Report modal's full breakdown. */
  techCategoryCounts: Record<string, number>;
  /**
   * Tech Payroll only — confirmed late ticket completions (see
   * late_ticket_completions) not yet paid out, priced at today's rate.
   * Already folded into ticketsCompleted/grossPay below (so Completed
   * Tickets flat-rate treats them like any other completed ticket this
   * period) — kept here separately, one entry per ticket (never grouped by
   * repair type), purely so TechActivityReportModal.tsx/
   * buildTechActivityBreakdown can render them as their own "ticket # —
   * carried over from ..." lines instead of silently merging into this
   * period's own category counts.
   */
  techCarryover: TechCarryoverTicket[];
  /** Distinct days this employee clocked in during the period — Avg. Comp.'s denominator. */
  workingDays: number;
  /** Tech Payroll only — completed visits this period where this employee was the assisting (2nd) technician. */
  twoTechCount: number;
  /**
   * Tech Payroll only — Finance's manually entered LDT/Mileage/Training
   * values and their computed dollar amounts (already included in
   * grossPay). owIncentivePct is carried through only so edits to the
   * other three fields can round-trip it unchanged on save — it's not
   * applied into grossPay here, only on the Tech Activity Report modal.
   */
  techManual: { ldtCount: number; ldtPay: number; mileage: number; mileagePay: number; trainingValue: number; trainingPay: number; owIncentivePct: number };
  /**
   * Car IQ tab (2026-09-24) — when this technician has a Car IQ status set
   * (employee_info.hasCarIq, true or false), their Mileage rate is locked
   * to $0.20/mi (with) or $0.40/mi (without) instead of the branch's shared
   * branch rate, and the Tech Activity Report's Mileage rate cell
   * is disabled so it can't be typed over. null = no Car IQ status set yet
   * — Mileage rate stays branch-driven and editable, unchanged from before.
   */
  mileageRateOverride: number | null;
  /**
   * Car IQ History (migration 0323) — set when this technician's Car IQ
   * on/off status actually CHANGED partway through the selected period, so
   * mileageRateOverride's single rate doesn't cover the whole period.
   * `date` is the switch's effective date; `rateBefore`/`rateAfter` are the
   * $/mi rate in effect on each side of it. null when the status was
   * constant throughout (the common case — no split needed). Surfaced as a
   * warning + a one-click "add the other rate's mileage as a custom line"
   * button on the Tech Activity Report modal (TechActivityReportModal.tsx)
   * — there's no reliable day-by-day mileage breakdown to auto-split an
   * existing total by date, so the second line's mileage figure is still
   * typed in by whoever's running payroll, same as the Mileage figure
   * always has been.
   */
  carIqSwitch: { date: string; rateBefore: number; rateAfter: number } | null;
  /**
   * Tech Payroll only — hoursWorked × hourlyRate, plus overtimeHours ×
   * hourlyRate × 1.5, using the same hourly rate Finance sets via the
   * employee's payroll detail (salary_entries) that office employees
   * already use. Paid ON TOP OF the piece-rate total below (a technician's
   * grossPay is piece-rate + this), not instead of it. Already included in
   * grossPay/grossPayUSD; broken out here so it can show as its own line.
   * 0 for Office/fixed-salary rows.
   */
  techHourlyPay: number;
  /**
   * The flat company-rate Hourly + OT figure BEFORE any State-mode override
   * (see payroll_hourly_ot_overrides, migration 0289) — always the plain
   * hours×rate (+ OT×rate×1.5) calc, even when techHourlyPay above has been
   * overridden to the State-matched amount. Kept only so the Tech Activity
   * Report can show "Company vs. Applied" for transparency; every real
   * payment figure (grossPay, Total Payment, payslip) uses techHourlyPay.
   */
  techHourlyPayCompanyOnly: number;
  /**
   * techHourlyPayCompanyOnly split into its two pieces for display — the
   * flat straight-time portion (all hours once at the base hourly rate)
   * and the FLSA weighted-regular-rate OT premium on top of it. Their sum
   * always equals techHourlyPayCompanyOnly; kept separate only so the Tech
   * Activity Report can show the two as distinct line items instead of one
   * combined figure. 0 for Office/fixed-salary rows.
   */
  techHourlyPayStraight: number;
  techHourlyPayOtPremium: number;
  /**
   * The weighted regular rate ($/hr) the OT premium above was computed
   * from — straight-time wages plus this period's includable incentive pay,
   * divided by total hours worked. Equals hourlyRate when there's no
   * overtime or no includable pay this period. Display-only.
   * Since the premium is now computed per workweek (techWeeklyOt), this is
   * the OT-hours-weighted average of those weekly rates — the single rate
   * that reproduces techHourlyPayOtPremium over the period's premium hours.
   */
  techWeightedRegularRate: number;
  /**
   * The OT premium broken out per Sunday workweek, as FLSA requires (and
   * as the reference payroll workbook computes it): each week's regular
   * rate = (that week's straight-time wages + that week's includable pay)
   * ÷ that week's hours, and its premium = 0.5 × rate × its OT hours.
   * Includable pay comes from custom lines tagged with that week
   * (work_week_start, migration 0383); everything not tied to a week
   * (ticket pay, Training, untagged lines) is spread across the weeks by
   * hours. Premiums sum to techHourlyPayOtPremium. Empty for office rows.
   */
  techWeeklyOt: TechWeeklyOt[];
  /**
   * Guaranteed-minimum-salary match — see latestGuaranteeByProfile in
   * payrollRows. techGuaranteedSalaryTarget is that guarantee's per-cutoff
   * equivalent (0 when no Guaranteed Minimum is in effect, or when this
   * period is being paid fixed salary); techGuaranteedSalaryMatch is the
   * shortfall already folded into grossPay, kept separate for display.
   */
  techGuaranteedSalaryTarget: number;
  techGuaranteedPaidDays?: number;
  techGuaranteedWorkedDays?: number;
  techPaidLeavePay?: number;
  techPaidLeaveHours?: number;
  techGuaranteedSalaryMatch: number;
  /** Extra 0.5x bonus for hours actually worked on a recognized company
   * holiday (see holidayPremiumFor in payrollRows) — already folded into
   * grossPay, kept separate for display. 0 when nobody worked a holiday
   * this period, or for Office/fixed-salary rows. */
  techHolidayPremium: number;
  /** Trainee daily $100 guarantee shortfall (see traineeDailyMatchFor) —
   * already folded into grossPay, kept separate for display. 0 outside the
   * employee's hireDate..trainingEndDate window, or when trainingEndDate
   * isn't set. */
  techTraineeMatch: number;
  /**
   * This period's includable incentive/bonus pay (piece-rate, carryover,
   * Training, Two Tech, Completed Tickets, commission-style custom
   * lines) — the same figure folded into techWeightedRegularRate and the
   * guarantee check above. Exposed so TechActivityReportModal.tsx can
   * recompute the guarantee against its own live, per-day state-matched
   * total (which this module can't compute for every technician — see that
   * component) without having to re-derive it from the other fields.
   */
  techIncludablePay: number;
  /**
   * True for a row representing the tech-portion of someone's pay (piece-
   * rate ticket/mileage/category totals), false/undefined for their office-
   * portion row (hours × rate, or fixed salary). Drives the Office/Tech
   * Payroll split (usOfficeRows/usTechRows) — a plain TECHNICIAN-role
   * employee only ever gets one row, tagged true. Someone who holds
   * TECHNICIAN as a SECONDARY role (extra_roles) alongside a non-technician
   * primary role gets TWO separate rows — their normal office row (unpaid
   * primary-role hours) stays exactly as before, plus an additional tagged
   * row here so their tech-side work (completed tickets, mileage, etc.)
   * still gets paid instead of silently dropped.
   */
  isTechPortion?: boolean;
  /** Credited paid dates for a fixed salary, capped at ten. */
  fixedPaidDays?: number;
  /** Hourly earnings plus the prorated fixed salary. */
  mixedPay?: MixedPeriodFixedPay & { hourlyHours: number; hourlyPay: number };
  /** Tech row only: grossPay split into Finance's summary columns (Reviewed Periods). */
  techSummary?: PayrollReviewAmounts;
}

// ─── Helper ──────────────────────────────────────────────────────────────────
// Regular/overtime hours per employee from a set of raw timecard rows, plus
// approved PTO credited as if it were a normal scheduled day — shared by the
// live preview and by generatePayroll() when re-picked dates exactly match
// an existing run (recomputing it in place).
//
// A PTO day only counts toward pay if it was actually approved (pending
// requests haven't been decided yet) and is a paid leave type (see
// isPaidPtoType in pto.ts) — "unpaid" is unpaid by definition, and Sick
// Leave is always unpaid too, drawing against its own separate allowance
// instead of vacation PTO's.
// It's credited at the employee's scheduled NET hours, capped at 8 per day
// (resolveScheduledNetHours — same working_hours/meal_minutes-aware
// calculation used for meal-break eligibility), clipped to the payroll
// period and skipped on the employee's own off days or on any date they
// already have a real punch for (a real punch always wins over a PTO
// request that happens to overlap it).
//
// Late clock-ins get a per-region grace period applied to the check-in used
// for PAID hours (not the raw punch — see attendanceGrace.ts): PH 5 min, US
// office 15 min, Technicians none (commission-based). Clock-out is never
// grace-adjusted — only lateness at the start of a shift is forgiven.
/**
 * Duty hours per employee for [periodStart, periodEnd], computed ONCE and
 * shared by computeHoursMap's regular/overtime split and the "Duty Hours"
 * display column below — both must agree on the exact same number for the
 * same employee/period, so there is deliberately only one call site for
 * computeDutyHours per render instead of two separate ones that could in
 * principle read a stale/different `emp` object and silently disagree.
 */
function computeDutyHoursByEmployee(
  employees: SupabaseEmployee[],
  periodStart: string,
  periodEnd: string
): Map<string, number> {
  const map = new Map<string, number>();
  for (const emp of employees) {
    map.set(emp.id, computeDutyHours(emp, periodStart, periodEnd));
  }
  return map;
}

/** One employee's per-day regular/overtime split for the period — the same
 * granularity computeHoursMap's period totals are built from, exposed so
 * pay math that needs to apply a DIFFERENT hourly rate per day (a mid-period
 * rate change) can do so, instead of collapsing straight to one period total
 * and one flat rate. See dailyHoursByEmployeeId/hourlyRateOnDate below. */
export interface DailyHours {
  /** Paid leave is paid separately from worked hours for technician OT. */
  paidLeave?: boolean;
  paidHoliday?: boolean;
  date: string;
  regular: number;
  overtime: number;
}

function computeHoursMap(
  entries: TimecardEntry[],
  employees: SupabaseEmployee[],
  ptoRequests: PtoRequestRow[],
  periodStart: string,
  periodEnd: string,
  dutyHoursByEmployeeId: Map<string, number>,
  // Same-shape rows from the partial calendar week BEFORE periodStart (empty
  // when periodStart is already a Sunday) — used ONLY to seed the weekly
  // overtime carry-over below, never counted into this employee's own
  // regular/overtime totals themselves (those stay scoped to the real
  // period). See weekSeedTimecardEntries at its call site.
  seedEntries: TimecardEntry[] = [],
  // Each person's 1-year PTO date (ptoEligibleDate) — Vacation days before it
  // aren't paid even if a request was approved (wrong hire date, or filed
  // before the tenure rule). Empty map = not loaded yet, no check.
  ptoEligibleOnById: Map<string, string | null> = new Map()
): { totals: Map<string, { regular: number; overtime: number }>; daily: Map<string, DailyHours[]> } {
  const hoursMap = new Map<string, { regular: number; overtime: number }>();
  const dailyMap = new Map<string, DailyHours[]>();
  const punchedDates = new Map<string, Set<string>>();
  const employeeById = new Map(employees.map((e) => [e.id, e]));

  // Raw (uncapped) worked hours per employee PER DAY (not just a period
  // total) — needed so the split below can reset the overtime threshold at
  // every calendar week boundary instead of pooling the whole (possibly
  // multi-week) period into one cap. Also keeps the old flat per-day-capped
  // total as a fallback ONLY for someone with no schedule configured at all
  // (computeDutyHours returns 0 for them), so a missing schedule doesn't
  // just silently drop all their overtime.
  const rawByEmployeeDate = new Map<string, Map<string, number>>();
  const legacyDailyCapByEmployee = new Map<string, { regular: number; overtime: number }>();
  for (const tc of [...seedEntries, ...entries]) {
    const key = tc.profile_id || tc.employee_id;
    if (!key || !tc.check_in || !tc.check_out) continue;
    const isSeedRow = tc.work_date < periodStart;
    if (!isSeedRow) {
      const dates = punchedDates.get(key) ?? new Set<string>();
      dates.add(tc.work_date);
      punchedDates.set(key, dates);
    }
    const emp = employeeById.get(key);
    // Grace (payGraceMinutesFor/applyGraceToCheckIn/roundCheckOutToSchedule)
    // is a warning-suppression window only (attendanceAlerts.ts,
    // AttendanceMonitoringPage.tsx's Over/Under Time flags) — not a pay
    // policy. Worked hours here are always the literal punch; an employee
    // who clocks in late is paid for the hours they actually worked.
    const hours = calcWorkedHours({
      checkIn: tc.check_in,
      checkOut: tc.check_out,
      mealStart: tc.meal_start || "",
      mealEnd: tc.meal_end || "",
      notes: "",
    });
    // Technicians/Branch-Managers/Tech Managers/Technical Directors aren't
    // required to punch Meal In/Out, but their meal break is still paid —
    // see timecards.ts's computeMealTimeCredit. Merged directly into the raw
    // hours BEFORE the weekly split runs below, so it naturally lands as
    // Regular or Overtime with no separate "meal" bucket in the totals.
    // PH staff (one office, not deployed across US states/field sites) never
    // get this credit regardless of role — their meal break is unpaid,
    // already subtracted from the raw check-in-to-check-out span by
    // calcWorkedHours above, and stays subtracted.
    let mealCredit = 0;
    if (emp && emp.country !== "PH") {
      const mealAlwaysPaid = isMealAlwaysPaidRole(emp.role, emp.extraRoles);
      mealCredit = computeMealTimeCredit({ checkIn: tc.check_in, checkOut: tc.check_out, mealStart: tc.meal_start || "", mealEnd: tc.meal_end || "" }, mealAlwaysPaid);
    }
    const rawHoursForDay = hours + mealCredit;
    const byDate = rawByEmployeeDate.get(key) ?? new Map<string, number>();
    byDate.set(tc.work_date, (byDate.get(tc.work_date) ?? 0) + rawHoursForDay);
    rawByEmployeeDate.set(key, byDate);
    if (!isSeedRow) {
      // No configured duty-hours schedule for this employee — falls back to
      // a flat per-row 8-hour cap (see the `duty <= 0` branch below).
      const prevLegacy = legacyDailyCapByEmployee.get(key) ?? { regular: 0, overtime: 0 };
      legacyDailyCapByEmployee.set(key, {
        regular: prevLegacy.regular + Math.min(rawHoursForDay, REGULAR_HOURS_PER_DAY),
        overtime: prevLegacy.overtime + Math.max(0, rawHoursForDay - REGULAR_HOURS_PER_DAY),
      });
    }
  }

  // Split each employee's daily hours against their OWN calendar week's duty
  // total, resetting at every Sunday (splitRegularOvertimeWeekly) — regular
  // is whatever of a week's worked hours fits under that week's duty total,
  // overtime is only the excess beyond it. A day where someone works 12-16
  // hours no longer generates overtime on its own while they're still behind
  // on hours from an earlier short day in the SAME WEEK (the old per-day
  // 8-hour cap did exactly that); and a shortfall in one week of a
  // multi-week period can no longer "absorb" real overtime earned in
  // another week the way a single flat period-wide cap used to (see the
  // user reports this fix was made for).
  for (const [key, byDate] of rawByEmployeeDate) {
    const emp = employeeById.get(key);
    // CSR shift start/end times vary person to person and aren't reliably
    // captured in requiredCheckIn/requiredCheckOut, so the scheduled-duty-
    // hours cap doesn't apply cleanly to them — they use a flat 40 hrs/week
    // (standard FLSA overtime) instead. Technician-tier roles use the same
    // flat 40-hr rule too (roleLabels.ts's usesFlatWeeklyOvertimeThreshold)
    // — their schedule-derived duty cap counts every non-off day toward the
    // weekly budget regardless of attendance, so an absence earlier in the
    // week can shrink the regular-hours room left for the days they DID
    // work and trigger "overtime" well under a real 40-hour week.
    const flatThreshold = usesFlatWeeklyOvertimeThreshold(emp?.role, emp?.extraRoles);
    const duty = flatThreshold ? CSR_WEEKLY_OVERTIME_THRESHOLD : dutyHoursByEmployeeId.get(key) ?? 0;
    if (duty <= 0) {
      hoursMap.set(key, legacyDailyCapByEmployee.get(key) ?? { regular: 0, overtime: 0 });
      // No configured schedule to run the weekly split against, so fall back
      // to the same flat per-day 8-hour cap the legacy total above uses,
      // just broken out per day instead of pre-summed.
      const legacyDaily: DailyHours[] = [];
      for (const [date, rawHours] of byDate) {
        if (date < periodStart || date > periodEnd) continue;
        legacyDaily.push({ date, regular: Math.min(rawHours, REGULAR_HOURS_PER_DAY), overtime: Math.max(0, rawHours - REGULAR_HOURS_PER_DAY) });
      }
      dailyMap.set(key, legacyDaily);
      continue;
    }
    const days = [...byDate.entries()].map(([date, rawHours]) => ({ date, rawHours }));
    const split = splitRegularOvertimeWeekly(
      days,
      {
        requiredCheckIn: emp?.requiredCheckIn,
        requiredCheckOut: emp?.requiredCheckOut,
        workingHours: emp?.workingHours,
        mealMinutes: emp?.mealMinutes,
        offDays: emp?.offDays,
      },
      8,
      flatThreshold ? CSR_WEEKLY_OVERTIME_THRESHOLD : undefined
    );
    let regular = 0;
    let overtime = 0;
    const dayList: DailyHours[] = [];
    for (const [date, hrs] of split) {
      if (date < periodStart || date > periodEnd) continue;
      regular += hrs.regular;
      overtime += hrs.overtime;
      dayList.push({ date, regular: hrs.regular, overtime: hrs.overtime });
    }
    hoursMap.set(key, { regular, overtime });
    dailyMap.set(key, dayList);
  }

  if (!periodStart || !periodEnd) return { totals: hoursMap, daily: dailyMap };
  // An approved UNPAID (or Sick) request for a date always wins over a
  // stale/superseded approved PAID request that happens to also cover it —
  // e.g. an employee originally requested Vacation, was found ineligible,
  // and got approved for Unpaid instead without the old Vacation request
  // ever being cancelled. Without this, that date would still get credited
  // as paid hours here even though the technician's own PTO record (and
  // the Attendance table, see timecards.ts's unpaid-leave status) says
  // it's unpaid.
  const unpaidDatesByProfile = new Map<string, Set<string>>();
  for (const pto of ptoRequests) {
    if (pto.status !== "approved" || isPaidPtoType(pto.ptoType)) continue;
    const dates = unpaidDatesByProfile.get(pto.profileId) ?? new Set<string>();
    for (let d = new Date(`${pto.startDate}T00:00:00`); d <= new Date(`${pto.endDate}T00:00:00`); d.setDate(d.getDate() + 1)) {
      dates.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    }
    unpaidDatesByProfile.set(pto.profileId, dates);
  }
  for (const pto of ptoRequests) {
    if (pto.status !== "approved" || !isPaidPtoType(pto.ptoType)) continue;
    const emp = employeeById.get(pto.profileId);
    if (!emp) continue;
    const offDays = new Set(emp.offDays ?? []);
    const netHours = capPtoHours(resolveScheduledNetHours(emp.requiredCheckIn || "", emp.requiredCheckOut || "", emp.workingHours, emp.mealMinutes));
    if (netHours <= 0) continue;
    const punched = punchedDates.get(pto.profileId);
    const unpaidDates = unpaidDatesByProfile.get(pto.profileId);
    const start = pto.startDate < periodStart ? periodStart : pto.startDate;
    const end = pto.endDate > periodEnd ? periodEnd : pto.endDate;
    for (let d = new Date(`${start}T00:00:00`); d <= new Date(`${end}T00:00:00`); d.setDate(d.getDate() + 1)) {
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (offDays.has(d.getDay())) continue;
      if (punched?.has(iso)) continue;
      if (unpaidDates?.has(iso)) continue;
      const eligibleOn = ptoEligibleOnById.get(pto.profileId);
      if (eligibleOn && iso < eligibleOn) continue;
      if ((dailyMap.get(pto.profileId) ?? []).some((day) => day.date === iso && day.paidLeave)) continue;
      const prev = hoursMap.get(pto.profileId) ?? { regular: 0, overtime: 0 };
      hoursMap.set(pto.profileId, { regular: prev.regular + netHours, overtime: prev.overtime });
      const prevDaily = dailyMap.get(pto.profileId) ?? [];
      prevDaily.push({ date: iso, regular: netHours, overtime: 0, paidLeave: true });
      dailyMap.set(pto.profileId, prevDaily);
    }
  }
  return { totals: hoursMap, daily: dailyMap };
}

/** One employee's period totals for straight-time-all-hours pay (hours × that
 * day's rate, at every hour) plus flat 1.5× overtime pay, blended per day so a
 * mid-period rate change (salary_entries) is honored day-by-day instead of
 * one flat rate applied to the whole period — same per-day lookup Attendance
 * tables already use via rateEffectiveOn (salary.ts), now reused for payroll
 * totals too. Falls back to a single flat rate over the period total when no
 * daily breakdown is available (duty-less employees before their first
 * schedule is configured, or the legacy hoursMap-only totals aggregate). */
function blendedDailyPay(
  dailyHours: DailyHours[] | undefined,
  fallbackTotals: { regular: number; overtime: number },
  rateForDate: (date: string) => number,
  fallbackRate: number
): { totalHours: number; straightAllHours: number; regularPay: number; overtimePayAt1_5x: number } {
  if (!dailyHours || dailyHours.length === 0) {
    const totalHours = fallbackTotals.regular + fallbackTotals.overtime;
    return {
      totalHours,
      straightAllHours: totalHours * fallbackRate,
      regularPay: fallbackTotals.regular * fallbackRate,
      overtimePayAt1_5x: fallbackTotals.overtime * fallbackRate * 1.5,
    };
  }
  let totalHours = 0;
  let straightAllHours = 0;
  let regularPay = 0;
  let overtimePayAt1_5x = 0;
  for (const day of dailyHours) {
    const rate = rateForDate(day.date);
    const dayHours = day.regular + day.overtime;
    totalHours += dayHours;
    straightAllHours += dayHours * rate;
    regularPay += day.regular * rate;
    overtimePayAt1_5x += day.overtime * rate * 1.5;
  }
  return { totalHours, straightAllHours, regularPay, overtimePayAt1_5x };
}

// Scheduled ("duty") hours for the period — the employee's expected net
// hours (resolveScheduledNetHours, same working_hours/meal_minutes-aware
// calculation used for PTO crediting above) for every day in
// [periodStart, periodEnd] that isn't one of their own off days. Shown
// alongside Reg. Hours (actual worked) so Finance can spot under/over
// attendance at a glance, independent of whether those hours were
// actually punched.
function computeDutyHours(emp: SupabaseEmployee | undefined, periodStart: string, periodEnd: string): number {
  if (!emp) return 0;
  return computeScheduledDutyHours(emp.requiredCheckIn || "", emp.requiredCheckOut || "", emp.workingHours, emp.mealMinutes, emp.offDays, periodStart, periodEnd);
}

// One nation's sheet for the "Payroll by Nation & Department" export —
// employees grouped by department (same department/role split as the
// Payroll tab's employee table — see getRoleDepartmentBreakdown), each
// group followed by a subtotal row, and a grand total for the whole
// nation at the end.
function buildDepartmentSheetRows(rows: EmployeePayrollRow[]): (string | number)[][] {
  const byDept = new Map<string, EmployeePayrollRow[]>();
  for (const r of rows) {
    const dept = r.employee.department || "Unspecified";
    const list = byDept.get(dept) ?? [];
    list.push(r);
    byDept.set(dept, list);
  }

  const sheet: (string | number)[][] = [
    ["Employee", "Department", "Role", "Reg Hrs", "OT Hrs", "Rate ($/hr)", "Gross Pay ($)"],
  ];
  let nationTotal = 0;
  for (const [dept, deptRows] of Array.from(byDept.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    for (const r of deptRows) {
      sheet.push([
        r.employee.full_name,
        dept,
        r.employee.roleLabel || "—",
        Number(r.hoursWorked.toFixed(1)),
        Number(r.overtimeHours.toFixed(1)),
        r.compensationType === "fixed" && r.annualSalary ? `Fixed ($${r.annualSalary.toLocaleString()}/yr)` : Number(r.hourlyRateUSD.toFixed(2)),
        Number(r.grossPayUSD.toFixed(2)),
      ]);
    }
    const deptTotal = deptRows.reduce((s, r) => s + r.grossPayUSD, 0);
    sheet.push(["", `${dept} Subtotal`, "", "", "", "", Number(deptTotal.toFixed(2))]);
    sheet.push([]);
    nationTotal += deptTotal;
  }
  sheet.push(["", "Nation Total", "", "", "", "", Number(nationTotal.toFixed(2))]);
  return sheet;
}

// Always USD — every rate (PH included) is entered and saved in dollars.
function fmt(amount: number) {
  return `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Badge color for the Activity Logs tab — same heuristic
// HrActivityLogPanel.tsx's ACTION_BADGE_COLOR uses, adapted to this
// module's own action vocabulary (payroll_run_generated, payslip_sent,
// gmail_connected/disconnected, mileage_ticket_payroll_hold/unhold,
// mileage_photo_reminder_sent).
function ACCOUNTING_ACTION_BADGE_COLOR(action: string): string {
  // Database footprints (0472): added green, changed amber, removed red.
  if (/_removed$/.test(action)) return "bg-red-500/20 text-red-300 border-red-500/30";
  if (/_changed$/.test(action)) return "bg-amber-500/20 text-amber-300 border-amber-500/30";
  if (/_added$/.test(action)) return "bg-emerald-500/20 text-emerald-300 border-emerald-500/30";
  if (action.includes("disconnected") || (action.includes("hold") && !action.includes("unhold"))) return "bg-red-500/20 text-red-300 border-red-500/30";
  if (action.includes("connected") || action.includes("sent") || action.includes("generated") || action.includes("unhold")) return "bg-green-500/20 text-green-300 border-green-500/30";
  if (action.includes("regenerated")) return "bg-yellow-500/20 text-yellow-300 border-yellow-500/30";
  return "bg-blue-500/20 text-blue-300 border-blue-500/30";
}

// Per-status color for the Mileage tab's Status column — sourced from the
// Admin > Repair Statuses module's own admin-configured rows (real
// Supabase-backed config, repairStatuses.ts) instead of a separate
// hardcoded copy. Colors there are hex strings from a color-picker input
// (e.g. "#800080"), already valid CSS `color` values as-is. Matching is
// case-insensitive/trimmed against each row's description field (the same
// text as tickets.status, e.g. "CL-Claimed"). `rows` is fetched once into
// component state (see repairStatusRows) rather than read synchronously
// here, since the real source is a Supabase table, not localStorage.
function mileageStatusStyle(status: string, rows: RepairStatus[]): { color: string; fontWeight?: number } {
  const key = (status || "").trim().toLowerCase();
  const row = rows.find((r) => r.description.trim().toLowerCase() === key);
  if (!row?.color) return { color: "#93c5fd" }; // default: same blue TicketList falls back to
  return { color: row.color, fontWeight: row.fontBold ? 700 : undefined };
}


// A fixed-salary row's hourlyRateUSD is always 0 (see payrollRows above) —
// shown instead as its annual salary so the Rate column/filter/export never
// display a misleading "$0.00" for these employees.

function rateLabel(row: EmployeePayrollRow): string {
  if (row.compensationType === "fixed" && row.annualSalary) return `Fixed $${row.annualSalary.toLocaleString()}/yr`;
  return `$${row.hourlyRateUSD.toFixed(2)}`;
}

// One reviewed/not-reviewed sub-list inside the post-Generate summary modal
// (sendAllPrompt) — reused for both Technician and Office containers, each
// shown twice (reviewed + not reviewed), so this stays a single definition
// instead of four near-identical blocks of markup.
function ReviewGroupList({ label, rows, reviewed }: { label: string; rows: EmployeePayrollRow[]; reviewed: boolean }) {
  if (rows.length === 0) return null;
  return (
    <div>
      <div
        className={`px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide sticky top-0 ${
          reviewed ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"
        }`}
      >
        {reviewed ? "✓" : "✗"} {label} — {reviewed ? "will be sent" : "won't be sent"} ({rows.length})
      </div>
      <table className="w-full text-xs">
        <tbody>
          {rows.map((row) => (
            <tr key={row.employee.id} className="border-t border-white/5 first:border-t-0">
              <td className={`px-2.5 py-1.5 ${reviewed ? "text-slate-300" : "text-slate-400"}`}>{row.employee.full_name}</td>
              <td className={`px-2.5 py-1.5 text-right font-mono ${reviewed ? "text-green-300" : "text-slate-500"}`}>{fmt(row.grossPayUSD)}</td>
            </tr>
          ))}
        </tbody>
        {reviewed && (
          <tfoot>
            <tr className="border-t border-white/10 bg-white/5">
              <td className="px-2.5 py-1.5 font-semibold text-slate-200">Subtotal</td>
              <td className="px-2.5 py-1.5 text-right font-mono font-bold text-emerald-300">
                {fmt(rows.reduce((s, r) => s + r.grossPayUSD, 0))}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

// Keeps one row per unique email (case-insensitive) out of raw `profiles`
// rows — see the call site in fetchData for why this exists. Prefers
// whichever duplicate is currently active when they disagree; otherwise
// keeps whichever was returned first. A row with no email at all (blank)
// is never merged with anything, since that can't be confirmed as the same
// person.
function dedupeProfilesByEmail(rows: any[]): any[] {
  const byKey = new Map<string, any>();
  const order: string[] = [];
  let blankIdx = 0;
  for (const row of rows) {
    const email = (row.email || "").trim().toLowerCase();
    const key = email || `__blank_${blankIdx++}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, row);
      order.push(key);
    } else if (!existing.is_active && row.is_active) {
      byKey.set(key, row);
    }
  }
  return order.map((key) => byKey.get(key));
}

function parseGmailRegionParam(value: string | null): GmailRegion {
  return value === "PH" ? "PH" : "US";
}

type AccountingDashboardTabId = "traineeMonitoring" | "overview" | "payroll" | "mileage" | "payrollDisputes" | "reports" | "flashTech" | "ticketAttendance" | "ticketTimeDisputes" | "carIq" | "branchCommission" | "reviewedPeriods" | "payrollHistory" | "payrollTrend" | "branchRates";
// Shared by the top tab row and the floating left quick-nav so the two
// never drift out of sync.
const ACCOUNTING_DASHBOARD_TABS: { id: AccountingDashboardTabId; label: string; Icon: typeof History }[] = [
  { id: "flashTech", label: "Flash Tech", Icon: RouteIcon },
  { id: "mileage", label: "Mileage", Icon: MapPin },
  { id: "payroll", label: "Payroll", Icon: DollarSign },
  { id: "traineeMonitoring", label: "Trainee Monitoring", Icon: Users },
  { id: "payrollDisputes", label: "Payroll Disputes", Icon: AlertCircle },
  { id: "reports", label: "Reports", Icon: FileText },
  { id: "ticketAttendance", label: "Ticket Attendance", Icon: FileText },
  { id: "branchRates", label: "Branch Rates", Icon: Building2 },
  { id: "carIq", label: "Car IQ", Icon: Car },
  { id: "branchCommission", label: "Branch Commission", Icon: TrendingUp },
  { id: "ticketTimeDisputes", label: "Ticket Time Disputes", Icon: Clock },
  { id: "reviewedPeriods", label: "Reviewed Periods", Icon: Check },
  { id: "payrollHistory", label: "Payroll History", Icon: History },
  { id: "payrollTrend", label: "Payroll Trend", Icon: ChartLine },

];

// ─── Component ───────────────────────────────────────────────────────────────
export function AccountingDashboard({ mod, sub }: { mod: ModuleDef; sub: SubModuleDef }) {
  const navigate = useNavigate();
  const goBack = useSmartBack(() => navigate({ to: "/m/$module", params: { module: mod.slug } }));
  const { uid, role, extraRoles, displayName, email, companyId } = useAuth();
  // Technical Assistant Director without Accounting: Tech Payroll only — the
  // Payroll tab's US technicians (roleLabels.ts's isTechScopeSubject), view
  // only. No other tab, no Generate / Email / include-exclude / review, and a
  // technician's name opens their Tech Activity Report read-only (the detail
  // step before it saves the Company / State choice on Next, so it's skipped).
  const techScoped = isTechScopedViewer(role, extraRoles, "accounting");
  const canConnectGmail = String(role || "").toUpperCase() === "ADMIN" || isSuperAdminRole(role);
  const [myProfileId, setMyProfileId] = useState<string | null>(null);
  // When each account was deactivated (User Management's Activity Log), for
  // the payroll table's Deactivated badge.
  const [statusChanges, setStatusChanges] = useState<Map<string, AccountStatusChange>>(new Map());
  useEffect(() => {
    void getUserStatusChanges().then(setStatusChanges).catch(() => {});
  }, []);
  // Floating left quick-nav — collapsed (icon-only) by default so it stays
  // out of the way of this page's already-wide tables; expands to show
  // labels too. Persisted like the active tab itself so it doesn't reset
  // every visit.
  const [sidebarExpanded, setSidebarExpanded] = useState(() => {
    try {
      return localStorage.getItem("ahs:accounting-dashboard-sidebar-expanded") === "1";
    } catch {
      return false;
    }
  });
  const toggleSidebarExpanded = () => {
    setSidebarExpanded((v) => {
      const next = !v;
      try {
        localStorage.setItem("ahs:accounting-dashboard-sidebar-expanded", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  };
  const [persistedTab, setActiveTab] = usePersistedTab<AccountingDashboardTabId>(
    "ahs:accounting-dashboard-active-tab",
    ["overview", "payroll", "traineeMonitoring", "mileage", "payrollDisputes", "flashTech", "reports", "ticketAttendance", "ticketTimeDisputes", "branchCommission", "reviewedPeriods", "payrollHistory", "payrollTrend", "branchRates"],
    "overview",
  );
  const activeTab: AccountingDashboardTabId = techScoped ? "payroll" : persistedTab;
  const shownTabs = techScoped ? ACCOUNTING_DASHBOARD_TABS.filter((t) => t.id === "payroll") : ACCOUNTING_DASHBOARD_TABS;
  // Deep link from a bell-icon notification straight into the Payroll
  // Disputes tab (a new dispute was submitted) — same ?tab= convention
  // Employee Self-Service/PartInventory.tsx already use. Ticket Time
  // Disputes' own notification (MobileTechApp.tsx's notifyRequestReviewers)
  // uses the same convention, and so does the Late ticket completion alert
  // (LateTicketCompletionModal.tsx) → Payroll.
  const routeSearch = (useSearch({ strict: false }) as { tab?: string }) ?? {};
  useEffect(() => {
    if (routeSearch.tab === "payrollDisputes") setActiveTab("payrollDisputes");
    else if (routeSearch.tab === "ticketTimeDisputes") setActiveTab("ticketTimeDisputes");
    else if (routeSearch.tab === "payroll") setActiveTab("payroll");
    // Flash Pay's Car / Rate link here (FlashTechPayTab.tsx) — that's where they're set.
    else if (routeSearch.tab === "carIq") setActiveTab("carIq");
  }, [routeSearch.tab]);

  // Payroll Disputes tab — employee_requests rows with request_type
  // "payroll_dispute" (migrations 0182/0183), submitted from the mobile
  // tech app's own Payroll Dispute view. Reviewed here (not Attendance
  // Monitoring's Disputes & Inquiries, which excludes this type) with
  // Approve/Reject, same review shape as an Attendance Dispute. Loaded
  // lazily, only once this tab is opened.
  const [payrollDisputes, setPayrollDisputes] = useState<EmployeeRequestRow[]>([]);
  const [payrollDisputesLoading, setPayrollDisputesLoading] = useState(false);
  const [payrollDisputesLoaded, setPayrollDisputesLoaded] = useState(false);
  const [payrollDisputeNote, setPayrollDisputeNote] = useState<Record<string, string>>({});
  useEffect(() => {
    if (activeTab !== "payrollDisputes" || payrollDisputesLoaded) return;
    setPayrollDisputesLoading(true);
    getCompanyEmployeeRequests()
      .then((rows) => { setPayrollDisputes(rows.filter((r) => r.requestType === "payroll_dispute")); setPayrollDisputesLoaded(true); })
      .catch((err) => console.error("Failed to load payroll disputes:", err))
      .finally(() => setPayrollDisputesLoading(false));
  }, [activeTab, payrollDisputesLoaded]);
  const [payrollDisputesSubTab, setPayrollDisputesSubTab] = useState<"pending" | "approved" | "modified">("pending");

  // Activity Logs tab — every module_activity_log row for "accounting"
  // (payroll runs generated, payslips sent, mileage holds toggled, Gmail
  // connects), same rows ActivityLogPanel's modal already shows on the
  // Payroll tab, surfaced here as this dashboard's own version of
  // HrActivityLogPanel.tsx. Lazy-loaded only once the tab is actually opened.
  const [accountingActivityLog, setAccountingActivityLog] = useState<ModuleActivityLogEntry[]>([]);
  const [accountingActivityLoading, setAccountingActivityLoading] = useState(false);
  const [accountingActivityLoaded, setAccountingActivityLoaded] = useState(false);
  useEffect(() => {
    if (activeTab !== "overview" || accountingActivityLoaded) return;
    setAccountingActivityLoading(true);
    getModuleActivityLog("accounting", 2000)
      .then((rows) => { setAccountingActivityLog(rows); setAccountingActivityLoaded(true); })
      .catch((err) => console.error("Failed to load accounting activity log:", err))
      .finally(() => setAccountingActivityLoading(false));
  }, [activeTab, accountingActivityLoaded]);
  const [activityLogSearch, setActivityLogSearch] = useState("");
  const [activityLogActorFilter, setActivityLogActorFilter] = useState("");
  const [activityLogActionFilter, setActivityLogActionFilter] = useState("");
  const [activityLogFrom, setActivityLogFrom] = useState("");
  const [activityLogTo, setActivityLogTo] = useState("");

  // Branch Rates tab — one reference $ rate per row (migration 0245),
  // seeded from the full STATE_MIN_WAGE_2026 reference table rather than
  // only states with a saved row yet, so every state shows up even before
  // Finance has touched it. Lazy-loaded only once the tab is opened.
  const [branchRatesByName, setBranchRatesByName] = useState<Map<string, BranchRate>>(new Map());
  const [branchRatesLoading, setBranchRatesLoading] = useState(false);
  const [branchRatesLoaded, setBranchRatesLoaded] = useState(false);
  const [branchRateSaving, setBranchRateSaving] = useState<string | null>(null);
  const [branchRateSearch, setBranchRateSearch] = useState("");
  useEffect(() => {
    if (activeTab !== "branchRates" || branchRatesLoaded) return;
    setBranchRatesLoading(true);
    getBranchRates()
      .then((rows) => {
        setBranchRatesByName(new Map(rows.map((r) => [r.branch, r])));
        setBranchRatesLoaded(true);
      })
      .catch((err) => console.error("Failed to load branch rates:", err))
      .finally(() => setBranchRatesLoading(false));
  }, [activeTab, branchRatesLoaded]);
  const handleBranchRateBlur = async (branch: string, value: string) => {
    const rate = Number(value.replace(/[^\d.]/g, "")) || 0;
    if ((branchRatesByName.get(branch)?.rate ?? 0) === rate) return;
    setBranchRateSaving(branch);
    try {
      await upsertBranchRate(branch, rate);
      setBranchRatesByName((prev) => {
        const next = new Map(prev);
        const existing = next.get(branch);
        next.set(branch, { id: existing?.id ?? branch, branch, rate, updatedAt: new Date().toISOString() });
        return next;
      });
      void logModuleActivity({
        module: "accounting",
        actorName: displayName || email || "Admin",
        action: "branch_rate_saved",
        targetType: "branch",
        targetLabel: branch,
        details: { rate },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to save the rate for ${branch}.`);
    } finally {
      setBranchRateSaving(null);
    }
  };
  // Rows are US states (from the state-minimum-wage reference table), not
  // company branches — despite the tab/table still being called "Branch
  // Rates" (the `branch_rates` table itself is just a generic label+$rate
  // store, so a state name works as the "branch" value with no schema
  // change needed).
  const branchRateStateNames = STATE_MIN_WAGE_2026.map((s) => s.state);
  const branchRateFilteredLocations = branchRateSearch.trim()
    ? branchRateStateNames.filter((s) => s.toLowerCase().includes(branchRateSearch.trim().toLowerCase()))
    : branchRateStateNames;
  // "Prefill from State Minimum Wage" state — the derived count and the
  // handler itself live further down (see suggestedBranchRateByName's own
  // comment), since they depend on data derived later in this component.
  const [branchRatePrefilling, setBranchRatePrefilling] = useState(false);


  // Suggested rate for Branch Rates' "Prefill from State Minimum Wage"
  // button — straight from the STATE_MIN_WAGE_2026 reference table. States
  // whose minimum wage is set by county rather than statewide (rate: null —
  // New York, Oregon) have no suggestion; Finance enters the correct
  // county-specific number by hand for those.
  const suggestedBranchRateByName = new Map<string, number>();
  for (const { state } of STATE_MIN_WAGE_2026) {
    const rate = stateMinWageOn(state); // today's rate (Florida: $15 from 2026-09-30)
    if (rate != null) suggestedBranchRateByName.set(state, rate);
  }
  // "Prefill from State Minimum Wage" — fills every state that (a) doesn't
  // already have a saved rate (never overwrites a value Finance already set,
  // even $0) and (b) has a numeric rate in the reference table above.
  // States failing either check are left alone — "skip those data not
  // available" — rather than guessed at.
  const branchRatePrefillCount = branchRateStateNames.filter((s) => !branchRatesByName.has(s) && suggestedBranchRateByName.has(s)).length;
  const handlePrefillBranchRates = async () => {
    const toFill = branchRateStateNames.filter((s) => !branchRatesByName.has(s) && suggestedBranchRateByName.has(s));
    if (toFill.length === 0) return;
    setBranchRatePrefilling(true);
    try {
      for (const state of toFill) {
        const rate = suggestedBranchRateByName.get(state)!;
        await upsertBranchRate(state, rate);
        setBranchRatesByName((prev) => {
          const next = new Map(prev);
          next.set(state, { id: state, branch: state, rate, updatedAt: new Date().toISOString() });
          return next;
        });
      }
      void logModuleActivity({
        module: "accounting",
        actorName: displayName || email || "Admin",
        action: "branch_rate_saved",
        targetType: "branch",
        targetLabel: `${toFill.length} state${toFill.length === 1 ? "" : "s"} (prefilled from state minimum wage)`,
        details: { states: toFill },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to prefill state minimum wage rates.");
    } finally {
      setBranchRatePrefilling(false);
    }
  };

  const pendingPayrollDisputes = payrollDisputes.filter((r) => r.status === "pending");
  // Approved disputes stay visible (not just pending ones) so an accidental
  // Approve click can be walked back — see handlePayrollDisputeAction's
  // "pending" case below, which reuses the exact same status-update path.
  // Approved with Accounting's changes ("Modify", migration 0382) get their
  // own Modified tab — still status "approved" underneath so pay is unchanged.
  const approvedPayrollDisputes = payrollDisputes.filter((r) => r.status === "approved" && !r.modifiedAt);
  const modifiedPayrollDisputes = payrollDisputes.filter((r) => r.status === "approved" && !!r.modifiedAt);
  const shownDecidedPayrollDisputes = payrollDisputesSubTab === "modified" ? modifiedPayrollDisputes : approvedPayrollDisputes;
  /**
   * Approving a dispute with a real linked period (migration 0186 — only
   * set when submitted via the mobile On Hold Tickets Dispute tab) auto-adds
   * a tech_custom_pay_items line for missingAmount, so it actually shows up
   * on that period's Tech Activity Report and counts toward Total Payment —
   * the same "(custom program)" line Finance can already add by hand there.
   * Moving OFF approved (revert-to-pending, or a hypothetical reject-after-
   * approve) deletes that line again and clears the link, so an accidental
   * Approve can be fully walked back. A dispute with no linked period (a
   * free-text payPeriod dispute, not from the Dispute tab flow) just gets
   * the plain status change — nothing to auto-inject.
   */
  // Adds the dispute's (approved) missing amount to its linked pay period's
  // Tech Activity Report — shared by Approve and Modify.
  const addPayrollDisputePayLine = async (dispute: EmployeeRequestRow, missingAmount: number) => {
    if (dispute.customPayItemId || !dispute.periodStart || !dispute.periodEnd || missingAmount <= 0) return;
    const existing = await getTechCustomPayItems(dispute.profileId, dispute.periodStart, dispute.periodEnd);
    const created = await addTechCustomPayItem(dispute.profileId, dispute.periodStart, dispute.periodEnd, existing.length);
    await updateTechCustomPayItem(created.id, {
      label: `Payroll Dispute${dispute.ticketNo ? ` — Ticket ${dispute.ticketNo}` : ""}`,
      value: 1,
      rate: missingAmount,
    });
    await linkPayrollDisputeCustomPayItem(dispute.id, created.id);
  };
  const reloadPayrollDisputes = async (id: string) => {
    void refreshTechCustomPayItems();
    const rows = await getCompanyEmployeeRequests();
    setPayrollDisputes(rows.filter((r) => r.requestType === "payroll_dispute"));
    setPayrollDisputeNote((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handlePayrollDisputeAction = async (id: string, status: "approved" | "rejected" | "pending") => {
    try {
      const dispute = payrollDisputes.find((d) => d.id === id);
      await updateEmployeeRequestStatus(id, status, myProfileId, payrollDisputeNote[id]);

      if (dispute?.customPayItemId && status !== "approved") {
        await deleteTechCustomPayItem(dispute.customPayItemId).catch((err) => console.error("Failed to remove custom pay item on revert:", err));
        await linkPayrollDisputeCustomPayItem(id, null).catch((err) => console.error("Failed to clear custom pay item link:", err));
      } else if (status === "approved" && dispute) {
        await addPayrollDisputePayLine(dispute, dispute.missingAmount ?? 0);
      }
      // Back to Pending: a modified dispute gets the employee's own figures back.
      if (status === "pending" && dispute?.modifiedAt) await restorePayrollDisputeOriginal(dispute);
      await reloadPayrollDisputes(id);
    } catch (err) {
      toast.error(`Failed to update dispute: ${err instanceof Error ? err.message : "Unknown error"}`);
    }
  };

  // "Modify" — approve with corrected amounts and a required comment; the
  // employee's own figures are kept (migration 0382) and shown beside the
  // approved ones, here and on their side.
  const [payrollDisputeEdit, setPayrollDisputeEdit] = useState<Record<string, { received: string; expected: string; missing: string }>>({});
  const startPayrollDisputeModify = (r: EmployeeRequestRow) =>
    setPayrollDisputeEdit((prev) => ({
      ...prev,
      [r.id]: { received: String(r.totalReceived ?? 0), expected: String(r.totalExpected ?? 0), missing: String(r.missingAmount ?? 0) },
    }));
  const cancelPayrollDisputeModify = (id: string) =>
    setPayrollDisputeEdit((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  const handlePayrollDisputeModify = async (id: string) => {
    const dispute = payrollDisputes.find((d) => d.id === id);
    const edit = payrollDisputeEdit[id];
    if (!dispute || !edit) return;
    const received = Number(edit.received);
    const expected = Number(edit.expected);
    const missing = Number(edit.missing);
    if (![received, expected, missing].every((n) => Number.isFinite(n) && n >= 0)) {
      toast.error("Amounts must be numbers, 0 or more.");
      return;
    }
    const note = (payrollDisputeNote[id] || "").trim();
    if (!note) {
      toast.error("Add a comment explaining the change — the employee sees it.");
      return;
    }
    try {
      await modifyPayrollDispute(dispute, { totalReceived: received, totalExpected: expected, missingAmount: missing }, myProfileId, note, displayName || email || undefined);
      await addPayrollDisputePayLine(dispute, missing);
      cancelPayrollDisputeModify(id);
      await reloadPayrollDisputes(id);
      toast.success("Dispute approved with your changes.");
    } catch (err) {
      toast.error(`Failed to modify dispute: ${err instanceof Error ? err.message : "Unknown error"}`);
    }
  };

  const [selectedCurrency, setSelectedCurrency] = useState<"USD" | "PHP">("USD");
  // Technicians (piece-rate per completed repair ticket) and office
  // employees (hourly) now share the one Office Payroll tab — a primary
  // technician's row shows their piece-rate gross, and Finance drills into
  // the Tech Activity Report via the per-technician review wizard (the
  // "Next" button on the detail modal). `effectiveCurrency` kept as an
  // alias so the many currency-scoped reads below don't all have to change.
  const effectiveCurrency: "USD" | "PHP" = techScoped ? "USD" : selectedCurrency;
  // Funnel-style column filters (Ticket List convention) — empty set = no filter.
  const [departmentFilter, setDepartmentFilter] = useState<Set<string>>(new Set());
  const [roleFilter, setRoleFilter] = useState<Set<string>>(new Set());
  const [regHoursFilter, setRegHoursFilter] = useState<Set<string>>(new Set());
  const [rateFilter, setRateFilter] = useState<Set<string>>(new Set());
  const [employeeSearch, setEmployeeSearch] = useState("");
  /** The "N not reviewed" chip: show only the people still waiting on a review. */
  const [notReviewedOnly, setNotReviewedOnly] = useState(false);
  // The box shows each keystroke immediately; the table filters on this
  // deferred copy, so typing stays smooth while the list catches up.
  const deferredEmployeeSearch = useDeferredValue(employeeSearch);
  const [traineeSearch, setTraineeSearch] = useState("");
  const [traineeDepartments, setTraineeDepartments] = useState<Set<string>>(new Set());
  // Clicking the Name column header cycles asc -> desc -> back to
  // whatever order the data naturally came in (null).
  const [nameSort, setNameSort] = useState<"asc" | "desc" | null>(null);
  const toggleNameSort = () => setNameSort((prev) => (prev === null ? "asc" : prev === "asc" ? "desc" : null));

  // Raw data
  const [employees, setEmployees] = useState<SupabaseEmployee[]>([]);

  const employeeById = new Map(employees.map((e) => [e.id, e]));

  // Ticket Attendance tab — extracted to its own self-contained
  // TicketAttendanceTab component (src/components/TicketAttendanceTab.tsx)
  // so it can also be rendered from Attendance Monitoring's own tab of
  // the same name.

  // Every period-scoped fetch below (timecard entries, tech repair/assigned
  // counts, manual pay items, mileage, second-tech counts, category
  // overrides, review/sent marks, hourly-OT overrides, company holidays —
  // roughly a dozen independent useEffects, each firing its own request on
  // genStart/genEnd and setting its own piece of state whenever IT resolves)
  // races every other one: none of them are awaited together, so a
  // technician's row/detail modal opened between two of these settling
  // computes off whatever partial combination happened to be in state at
  // that instant — a different "snapshot" every time depending on network
  // timing, not a real change in the underlying data. periodDataLoading
  // counts how many of these are still in flight for the CURRENT
  // genStart/genEnd so callers (the payroll table's row-open action) can
  // block opening a technician's detail until every one of them has
  // actually settled and the numbers are the single, final, correct value.
  const [periodDataLoading, setPeriodDataLoading] = useState(0);
  const beginPeriodLoad = useCallback(() => setPeriodDataLoading((c) => c + 1), []);
  const endPeriodLoad = useCallback(() => setPeriodDataLoading((c) => Math.max(0, c - 1)), []);

  const [salaryEntries, setSalaryEntries] = useState<SalaryEntry[]>([]);
  const [timecardEntries, setTimecardEntries] = useState<TimecardEntry[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<PayrollRun[]>([]);
  const [payrollLineItems, setPayrollLineItems] = useState<PayrollLineItem[]>([]);
  const [auditLog, setAuditLog] = useState<PayrollAuditLogRow[]>([]);
  const [ptoRequests, setPtoRequests] = useState<PtoRequestRow[]>([]);
  const [timecardCorrections, setTimecardCorrections] = useState<TimecardCorrectionRow[]>([]);
  const [techRepairRates, setTechRepairRates] = useState<TechRepairRate[]>([]);
  const [techRepairCounts, setTechRepairCounts] = useState<TechRepairCount[]>([]);
  // Confirmed late ticket completions (see late_ticket_completions /
  // LateTicketCompletionModal.tsx) nobody has been paid for yet — NOT
  // scoped to genStart/genEnd like techRepairCounts above, since a
  // carried-over ticket attaches to whichever period gets generated next,
  // not the period it was originally scheduled in. Refetched on the same
  // nonce as techCustomPayItemsAll so consuming a batch on Generate Payroll
  // is reflected immediately.
  const [carryoverRepairCounts, setCarryoverRepairCounts] = useState<TechCarryoverTicket[]>([]);
  // Assigned (not just completed) visit counts, and Finance's manually
  // entered LDT/Mileage/Training values — both for the same genStart/genEnd
  // period as techRepairCounts above. See the effect below.
  const [techAssignedCounts, setTechAssignedCounts] = useState<Map<string, number>>(new Map());
  const [techSecondCounts, setTechSecondCounts] = useState<Map<string, number>>(new Map());
  const [techManualPayItems, setTechManualPayItems] = useState<TechManualPayItem[]>([]);
  const [techCustomPayItemsAll, setTechCustomPayItemsAll] = useState<TechCustomPayItem[]>([]);
  const [techCategoryOverrides, setTechCategoryOverrides] = useState<TechCategoryOverride[]>([]);
  // Full company mileage log — still loaded for the background no-photos
  // payroll-hold reconciliation, the "Notify On-Hold" button, and report/
  // CSV generation, all of which need every branch regardless of what's
  // currently on screen. The Mileage TABLE itself no longer reads from
  // this — see mileageTableEntries below — so it stays fast to open even
  // though this full load still happens in the background.
  const [mileageEntries, setMileageEntries] = useState<MileageEntry[]>([]);
  // What the Mileage tab's table actually renders — empty (and no fetch at
  // all) until a branch is picked, then a fresh, branch-scoped
  // getMileageEntries(branch) call, per the user's explicit request to stop
  // loading every branch's entries just to open this tab.
  const [mileageTableEntries, setMileageTableEntries] = useState<MileageEntry[]>([]);
  const [mileageTableLoading, setMileageTableLoading] = useState(false);

  // UI state
  const [attendanceExportProgress, setAttendanceExportProgress] = useState<{ done: number; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [showAuditLog, setShowAuditLog] = useState(false);
  // Office Payroll per-technician review wizard: click a row -> detail modal
  // (step "detail") -> Next -> Tech Activity Report (step "activity") -> Done
  // (stamps a payroll_review_marks row, closes to the table).
  const [detailEmployee, setDetailEmployee] = useState<SupabaseEmployee | null>(null);
  const [wizardStep, setWizardStep] = useState<"detail" | "activity">("detail");
  // salaryEntries is loaded once with the page, so a rate change someone
  // else saved since then (e.g. Darius Brown, 10/15: $9.25 from 9/13 added
  // in another session) never reached the payroll calc — the detail modal
  // showed $9.25 (it loads its own history) while the Tech Activity Report
  // still paid $7.25. Re-read this employee's rate history whenever their
  // payroll detail opens and swap it in if it changed.
  useEffect(() => {
    const profileId = detailEmployee?.id;
    if (!profileId) return;
    let cancelled = false;
    void getSalaryHistory(profileId).then((rows) => {
      // An empty result is also what a failed read returns — keep what's loaded.
      if (cancelled || rows.length === 0) return;
      const fresh: SalaryEntry[] = rows.map((r) => ({
        profile_id: r.profileId,
        effective_date: r.effectiveDate,
        compensation_type: r.compensationType,
        hourly_rate: r.hourlyRate,
        annual_salary: r.annualSalary,
        created_at: r.createdAt,
      }));
      const key = (se: SalaryEntry) => `${se.effective_date}|${se.created_at}|${se.compensation_type}|${se.hourly_rate}|${se.annual_salary}`;
      setSalaryEntries((prev) => {
        const mine = prev.filter((se) => se.profile_id === profileId).map(key).sort().join(",");
        if (mine === fresh.map(key).sort().join(",")) return prev;
        return [...prev.filter((se) => se.profile_id !== profileId), ...fresh];
      });
    });
    return () => { cancelled = true; };
  }, [detailEmployee?.id]);
  const [reviewMarks, setReviewMarks] = useState<Map<string, PayrollReviewMark>>(new Map());
  const [reviewBusy, setReviewBusy] = useState(false);
  // Per-employee "has a payslip actually gone out for THIS period" — reviewed
  // and sent are genuinely different states (e.g. reviewed today, sent
  // yesterday for a re-generated period, or reviewed but nobody's hit Send
  // yet), sourced from the same payslip_sent module_activity_log entries
  // handleSendPayslip/handleSendAllPayslips already write, keyed by profile
  // id -> the most recent send's timestamp for the currently selected period.
  const [sentMarks, setSentMarks] = useState<Map<string, string>>(new Map());
  /** Per-technician "State" pay-mode overrides for the picked period — see payroll_hourly_ot_overrides (migration 0289) and the payrollRows flatMap below, which substitutes this in place of the flat company-rate techHourlyPay when present. */
  const [hourlyOtOverrides, setHourlyOtOverrides] = useState<Map<string, HourlyOtOverride>>(new Map());
  const [nextBusy, setNextBusy] = useState(false);
  // One connection per region (US/PH each send payslips from their own
  // connected Gmail account) — keyed the same way as the currency toggle.
  // Deliberately narrower than GmailRegion itself (which also allows
  // "PARTS" as of migration 0168, for the ticket page's own independent
  // Parts/Drop-Ship connection) — this Payroll UI only ever manages US/PH.
  const [gmailStatusByRegion, setGmailStatusByRegion] = useState<Record<"US" | "PH", GmailConnectionStatus | null>>({ US: null, PH: null });
  const [connectingGmailRegion, setConnectingGmailRegion] = useState<GmailRegion | null>(null);
  const [disconnectingGmailRegion, setDisconnectingGmailRegion] = useState<GmailRegion | null>(null);
  const [sendingPayslipId, setSendingPayslipId] = useState<string | null>(null);
  /** "Email All" payslips in progress — done / total. */
  const [emailAllProgress, setEmailAllProgress] = useState<{ done: number; total: number } | null>(null);
  /** "Are you sure?" window for Email All — who will / won't get an email. */
  const [emailAllConfirm, setEmailAllConfirm] = useState<{ targets: EmployeePayrollRow[]; skipped: EmployeePayrollRow[] } | null>(null);
  // Styled in-app replacement for a native confirm()/error banner — shown
  // every time Generate Payroll finishes (see generatePayroll), split first
  // by Technician vs Office staff (paid completely differently — piece-rate
  // vs hourly/salary — so Finance reviews them as separate groups), then
  // within each by reviewed vs. not-yet-reviewed. Send still acts on the
  // combined reviewed set across both groups in one action.
  const [sendAllPrompt, setSendAllPrompt] = useState<{
    nationLabel: string;
    technician: { reviewed: EmployeePayrollRow[]; notReviewed: EmployeePayrollRow[] };
    office: { reviewed: EmployeePayrollRow[]; notReviewed: EmployeePayrollRow[] };
  } | null>(null);
  // The Payroll table's currency toggle already reads as "which region" —
  // reuse it directly rather than a second, easy-to-desync piece of state.
  const activeGmailRegion: GmailRegion = effectiveCurrency === "USD" ? "US" : "PH";
  const gmailStatus = gmailStatusByRegion[activeGmailRegion];
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [runLineItems, setRunLineItems] = useState<Record<string, PayrollLineItem[]>>({});
  // Technicians' tax lines for an expanded run's period (MCWH, SSWH, FITW,
  // SITW — Tech Activity Report), by profile — taken off Net Pay there, since
  // they aren't stored on the payroll line itself.
  const [runTaxLines, setRunTaxLines] = useState<Record<string, Map<string, Pick<TechTaxLine, "label" | "mode" | "amount">[]>>>({});
  const [loadingRunId, setLoadingRunId] = useState<string | null>(null);
  // Bank name/account number shown next to each employee in the Reports tab's
  // expanded run view — read straight from profiles.employee_info (the same
  // JSON blob the Employee Information tab edits), not duplicated anywhere.
  const [employeeInfoByProfileId, setEmployeeInfoByProfileId] = useState<Map<string, EmployeeInfo>>(new Map());
  const [carIqHistory, setCarIqHistory] = useState<CarIqHistoryEntry[]>([]);
  // Car IQ mileage rates, effective-dated (migration 0381): each change
  // applies from its own date, so a new rate never re-prices a past period.
  // A payroll period uses the rates in effect on its start date (see
  // mileageRateOverride below); a change inside the period is flagged on the
  // Tech Activity Report like a Car IQ status switch. Before any change is
  // saved, the history is one "since the start" entry from the old flat
  // rates (0324) or roleLabels.ts's defaults.
  const carIqRateDefaults = { with: CAR_IQ_MILEAGE_RATE_WITH, without: CAR_IQ_MILEAGE_RATE_WITHOUT };
  const [carIqRateHistory, setCarIqRateHistory] = useState<CarIqMileageRateEntry[]>([
    { effectiveDate: CAR_IQ_RATE_HISTORY_START, ...carIqRateDefaults, changedByName: null, changedAt: null },
  ]);
  const [carIqRatesSaving, setCarIqRatesSaving] = useState(false);
  const [carIqRateDraft, setCarIqRateDraft] = useState<{ effectiveDate: string; with: string; without: string }>({ effectiveDate: "", with: "", without: "" });
  const loadCarIqRateHistory = () =>
    getCarIqMileageRateHistory(carIqRateDefaults)
      .then(setCarIqRateHistory)
      .catch((err) => console.error("Failed to load Car IQ mileage rates:", err));
  useEffect(() => {
    void loadCarIqRateHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Today's rates — shown in the tab header; payroll uses carIqRatesOn(…, genStart).
  const carIqRatesToday = carIqRatesOn(carIqRateHistory, todayISO());
  async function handleAddCarIqRate() {
    const rateWith = Number(carIqRateDraft.with);
    const rateWithout = Number(carIqRateDraft.without);
    if (!carIqRateDraft.effectiveDate) { toast.error("Pick the date the new rate takes effect."); return; }
    if (carIqRateDraft.with === "" || carIqRateDraft.without === "" || !Number.isFinite(rateWith) || !Number.isFinite(rateWithout) || rateWith < 0 || rateWithout < 0) {
      toast.error("Enter both rates (0 or more).");
      return;
    }
    setCarIqRatesSaving(true);
    try {
      await addCarIqMileageRate(carIqRateDraft.effectiveDate, rateWith, rateWithout, displayName || email || null);
      await loadCarIqRateHistory();
      setCarIqRateDraft({ effectiveDate: "", with: "", without: "" });
      toast.success(`Car IQ rates $${rateWith.toFixed(2)} / $${rateWithout.toFixed(2)} per mile from ${carIqRateDraft.effectiveDate}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save Car IQ mileage rates.");
    } finally {
      setCarIqRatesSaving(false);
    }
  }
  async function handleDeleteCarIqRate(effectiveDate: string) {
    if (!window.confirm(`Remove the Car IQ rate change effective ${effectiveDate}? Periods from that date will use the rate before it.`)) return;
    setCarIqRatesSaving(true);
    try {
      await deleteCarIqMileageRate(effectiveDate);
      await loadCarIqRateHistory();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove that Car IQ rate.");
    } finally {
      setCarIqRatesSaving(false);
    }
  }

  // Car IQ tab (2026-09-24) — tracks which technician-tier employees (any
  // TECHNICIAN_PAY_ROLES tier: plain Technician through Branch
  // Manager/Senior Branch Manager/Tech Manager/Technical Director/Assistant
  // Technical Director, primary or secondary role) have a
  // company-installed Car IQ vehicle tracking device, which determines
  // their mileage reimbursement rate ($0.20/mi with, $0.40/mi without —
  // that rate itself is still entered by hand on the Mileage row elsewhere;
  // this tab is the reference/monitoring source of truth, not yet wired to
  // auto-fill that rate). See isCarIqEligible, roleLabels.ts.
  const [carIqSearch, setCarIqSearch] = useState("");
  const [carIqSaving, setCarIqSaving] = useState<string | null>(null);
  // Role/Branch column filters — Excel-autofilter checkbox convention
  // (matches TicketColumnFilter/TicketList, same as this dashboard's own
  // Mileage/Reports tabs): empty set = "Select All" (no filter), otherwise
  // only rows whose value is in the set match. Separate from the free-text
  // search box above, so a name can still be typed WHILE narrowed to a
  // role/branch selection.
  const [carIqRoleFilter, setCarIqRoleFilter] = useState<Set<string>>(new Set());
  const [carIqBranchFilter, setCarIqBranchFilter] = useState<Set<string>>(new Set());
  const [carIqStatusFilter, setCarIqStatusFilter] = useState<"" | "has" | "no">("");
  // PH staff are left out like the payroll tech row leaves them out
  // (getsTechPortion): no PH field technicians, so a technician-tier extra
  // role there is an access grant (Alyssa Diones: Parts Manager + Branch Manager).
  const carIqEligibleEmployees = employees
    .filter((emp) => emp.isActive && emp.country !== "PH" && isCarIqEligible(emp.role, emp.extraRoles))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  const carIqRoleOptions = Array.from(
    new Set(carIqEligibleEmployees.map((emp) => getRoleDepartmentBreakdown(emp.role).roleLabel))
  ).sort((a, b) => a.localeCompare(b));
  const carIqBranchOptions = Array.from(
    new Set(carIqEligibleEmployees.map((emp) => emp.assigned_branch || "—"))
  ).sort((a, b) => a.localeCompare(b));
  const carIqFilteredEmployees = carIqEligibleEmployees.filter((emp) => {
    const search = carIqSearch.trim().toLowerCase();
    if (
      search &&
      !emp.full_name.toLowerCase().includes(search) &&
      !(emp.assigned_branch || "").toLowerCase().includes(search)
    ) {
      return false;
    }
    if (carIqRoleFilter.size > 0 && !carIqRoleFilter.has(getRoleDepartmentBreakdown(emp.role).roleLabel)) return false;
    if (carIqBranchFilter.size > 0 && !carIqBranchFilter.has(emp.assigned_branch || "—")) return false;
    const hasCarIq = employeeInfoByProfileId.get(emp.id)?.hasCarIq ?? false;
    if (carIqStatusFilter === "has" && !hasCarIq) return false;
    if (carIqStatusFilter === "no" && hasCarIq) return false;
    return true;
  });
  async function handleToggleCarIq(profileId: string, nextValue: boolean, effectiveDate?: string) {
    setCarIqSaving(profileId);
    try {
      const date = effectiveDate || todayISO();
      const changedByName = displayName || email || null;
      await setEmployeeHasCarIq(profileId, nextValue);
      // Logs this change to car_iq_history (migration 0323) too, so a
      // payroll period spanning this date can detect the switch and flag
      // its mileage line for a split — employee_info.hasCarIq alone only
      // ever tells you the CURRENT status, not when it last changed.
      // Defaults to today; pass effectiveDate to backfill the real
      // install/removal date instead (see handleSetCarIqStartDate below).
      const savedEntry = await addCarIqHistoryEntry(profileId, date, nextValue, changedByName);
      setEmployeeInfoByProfileId((prev) => {
        const next = new Map(prev);
        next.set(profileId, { ...(next.get(profileId) ?? {}), hasCarIq: nextValue });
        return next;
      });
      setCarIqHistory((prev) => [...prev.filter((e) => !(e.profileId === profileId && e.effectiveDate === date)), savedEntry]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save Car IQ status.");
    } finally {
      setCarIqSaving(null);
    }
  }

  // For a status that was already set before car_iq_history existed (or was
  // otherwise never logged) — no entry to edit yet, so this creates the
  // first one at whatever real date the admin enters, at the CURRENT status
  // (rawHasCarIq), rather than assuming it started "today".
  const handleSetCarIqStartDate = (profileId: string, rawHasCarIq: boolean, date: string) => {
    if (!date) return;
    void handleToggleCarIq(profileId, rawHasCarIq, date);
  };

  const [carIqDateSaving, setCarIqDateSaving] = useState<string | null>(null);
  async function handleUpdateCarIqStartDate(entry: CarIqHistoryEntry, newDate: string) {
    if (!newDate || newDate === entry.effectiveDate) return;
    setCarIqDateSaving(entry.profileId);
    try {
      await updateCarIqHistoryEffectiveDate(entry.id, newDate);
      setCarIqHistory((prev) => prev.map((e) => (e.id === entry.id ? { ...e, effectiveDate: newDate } : e)));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update Car IQ start date.");
    } finally {
      setCarIqDateSaving(null);
    }
  }

  const [deletingMileageEntryId, setDeletingMileageEntryId] = useState<string | null>(null);
  // Delete-reason modal for the Mileage tab's Trash action — a soft delete
  // (see softDeleteMileageEntry) that requires a note instead of a bare
  // window.confirm, since the row stays visible (marked "Deleted") and the
  // reason shows in its audit trail.
  const [deleteMileageEntryTarget, setDeleteMileageEntryTarget] = useState<MileageEntry | null>(null);
  const [deleteMileageReason, setDeleteMileageReason] = useState("");
  const [restoringMileageEntryId, setRestoringMileageEntryId] = useState<string | null>(null);
  // Clicking the "Deleted" badge/reason opens this — full, untruncated
  // detail (who/when/why) plus a Restore action, instead of relying on a
  // hover tooltip.
  const [deletedInfoEntry, setDeletedInfoEntry] = useState<MileageEntry | null>(null);
  const [payrollExcludingId, setPayrollExcludingId] = useState<string | null>(null);
  const [mileageBranchFilter, setMileageBranchFilter] = useState("");
  const [mileageNameFilter, setMileageNameFilter] = useState("");
  const [mileageTicketFilter, setMileageTicketFilter] = useState("");
  const [mileageStatusFilter, setMileageStatusFilter] = useState<Set<string>>(new Set());
  const [mileagePayrollFilter, setMileagePayrollFilter] = useState<Set<string>>(new Set());
  // Which rows actually SHOW in the table below — distinct from the sync's
  // own scope (always all-time; see handleSyncMileage). Filters on
  // entry.workDate, same as every other column filter here.
  const [mileageDateFromFilter, setMileageDateFromFilter] = useState("");
  const [mileageDateToFilter, setMileageDateToFilter] = useState("");
  const [mileageVisibleColumns, setMileageVisibleColumns] = useState<Record<string, boolean>>(() =>
    typeof window !== "undefined" ? loadMileageVisibleColumns() : Object.fromEntries(MILEAGE_COLUMNS.map((c) => [c.key, true]))
  );
  const [mileageColumnsMenuOpen, setMileageColumnsMenuOpen] = useState(false);
  const isMileageColVisible = (key: MileageColumnKey) => mileageVisibleColumns[key] !== false;
  const toggleMileageColumn = (key: MileageColumnKey) => {
    setMileageVisibleColumns((prev) => {
      const next = { ...prev, [key]: prev[key] === false };
      try { localStorage.setItem(MILEAGE_COLUMN_VISIBILITY_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };
  const showAllMileageColumns = () => {
    const all = Object.fromEntries(MILEAGE_COLUMNS.map((c) => [c.key, true]));
    setMileageVisibleColumns(all);
    try { localStorage.setItem(MILEAGE_COLUMN_VISIBILITY_KEY, JSON.stringify(all)); } catch { /* ignore */ }
  };

  // "Notify On-Hold" — one consolidated notification per technician (not
  // one per ticket) listing every currently on-hold ticket of theirs,
  // company-wide regardless of what's filtered on screen. Preview-then-
  // confirm, same pattern as the Parts hub's "Done" button.
  const [notifyOnHoldModalOpen, setNotifyOnHoldModalOpen] = useState(false);
  const [notifyingOnHold, setNotifyingOnHold] = useState(false);
  const [notifyOnHoldMessage, setNotifyOnHoldMessage] = useState<string | null>(null);
  const confirmNotifyOnHold = async () => {
    setNotifyingOnHold(true);
    setNotifyOnHoldMessage(null);
    try {
      await Promise.all(
        mileageOnHoldByTechnician.map((tech) => {
          const parts = tech.items.map((i) => (tech.items.some((o) => o.reason !== i.reason) ? `${i.ticketNo} (${i.reason === "manual" ? "manually held" : "no photos"})` : i.ticketNo));
          const body = `🚫 ${tech.items.length} of your ${tech.items.length === 1 ? "ticket is" : "tickets are"} on hold — please update: ${parts.join(", ")} — upload photos to release ${tech.items.length === 1 ? "it" : "them"}.`;
          const firstTicketNo = tech.items[0]?.ticketNo;
          return createNotification({
            recipientId: tech.profileId,
            senderId: myProfileId,
            senderName: "Accounting",
            body,
            linkTo:
              firstTicketNo && firstTicketNo !== "(no ticket #)"
                ? `/m/tickets/ticket-list?ticketNo=${encodeURIComponent(firstTicketNo)}`
                : "/m/tickets/ticket-list",
          }).catch((err) => console.error("Failed to notify", tech.profileId, err));
        })
      );
      setNotifyOnHoldModalOpen(false);
      setNotifyOnHoldMessage(`Notified ${mileageOnHoldByTechnician.length} technician${mileageOnHoldByTechnician.length === 1 ? "" : "s"}.`);
      window.setTimeout(() => setNotifyOnHoldMessage(null), 4000);
    } catch (err) {
      setNotifyOnHoldMessage(`Failed to notify: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setNotifyingOnHold(false);
    }
  };

  // Admin > Repair Statuses config — fetched once so the Mileage tab's
  // Status column can color-code by the same admin-configured colors
  // instead of a hardcoded map (see mileageStatusStyle above).
  const [repairStatusRows, setRepairStatusRows] = useState<RepairStatus[]>([]);

  // ── Mileage tab: auto-sync-from-completed-tickets state ─────────────────
  // No date range — always all-time, matching Overall Status's Tech
  // Completion Rate table with its date pickers left empty. Every completed
  // ticket this company has ever logged gets pulled, full stop. (Narrowing
  // what's actually visible is the separate Date filter in the table's own
  // filter row below, not a sync-time concern.)
  const [mileageSyncProfileId, setMileageSyncProfileId] = useState("");
  const [syncingMileage, setSyncingMileage] = useState(false);
  const [mileageSyncMessage, setMileageSyncMessage] = useState<string | null>(null);
  // Live progress while a sync run is in flight — syncMileageFromTickets
  // reports back after each technician-day it (re)computes, since route
  // lookups are the slow part and a run can cover many days (especially
  // the first sync after leg_mileage/migration 0211 shipped, which
  // reprocesses every previously-synced day once to backfill it).
  const [mileageSyncProgress, setMileageSyncProgress] = useState<{ done: number; total: number } | null>(null);
  // Lets the Stop button cancel an in-flight sync (see syncMileageFromTickets's
  // `signal` param) — a ref, not state, since nothing needs to re-render
  // off the controller itself, only off syncingMileage.
  const mileageSyncAbortRef = useRef<AbortController | null>(null);
  // Tickets whose technician text didn't match ANY technician — even after
  // trim/lowercase, so a real name mismatch (not just a role issue) shows
  // up as something fixable instead of just silently not syncing. Starts
  // collapsed to a one-line summary (mileageUnmatchedExpanded) since this
  // re-populates on every sync — including the automatic one on tab open —
  // and would otherwise take over the page every single time.
  const [mileageUnmatched, setMileageUnmatched] = useState<{ name: string; count: number }[]>([]);
  const [mileageUnmatchedExpanded, setMileageUnmatchedExpanded] = useState(false);
  // Clicking a technician's name in the mileage table pops a per-technician
  // breakdown modal — same "click a name to see the ticket-by-ticket detail"
  // convention as Overall Status's Tech Completion Rate table.
  const [mileageTechDetailId, setMileageTechDetailId] = useState<string | null>(null);
  // Opens the Day Route view (map + reorderable stop list + adjustment
  // panel) for one technician's one day — keyed the same way as
  // mileageDayKey/mileageHeldDayKeys below (profileId or raw technician
  // name, plus work date), since that's the natural grouping for "a day's
  // route" regardless of whether the technician has a linked profile.
  const [mileageDayRouteKey, setMileageDayRouteKey] = useState<string | null>(null);

  // Photos column — the cell itself is just a plain "Photos" link; clicking
  // it opens the modal below, which fetches that ONE ticket's full photo
  // details (URLs, metadata) on demand.
  const [mileagePhotoModalEntry, setMileagePhotoModalEntry] = useState<MileageEntry | null>(null);
  const [mileagePhotoModalPhotos, setMileagePhotoModalPhotos] = useState<TicketPhoto[]>([]);
  const [mileagePhotoModalLoading, setMileagePhotoModalLoading] = useState(false);
  // Clicking a thumbnail opens this in-app lightbox instead of the raw
  // Firebase Storage URL in a new tab — closing it returns to the grid
  // above (mileagePhotoModalEntry stays open, only this closes).
  const [mileagePhotoLightbox, setMileagePhotoLightbox] = useState<TicketPhoto | null>(null);

  // Auto Payroll hold when a ticket has no photos yet — separate from the
  // manual On Hold toggle below (Ban icon), which keeps its own "who/when"
  // attribution. This one is purely a live existence check (hasTicketPhotos
  // — a cheap listAll, not the modal's full listTicketPhotos with per-file
  // metadata), cached by ticket # so switching branch/filter doesn't
  // re-check tickets already known. Clears itself the moment a photo
  // actually exists — no button, no persisted flag to get stale.
  const [mileageTicketHasPhotos, setMileageTicketHasPhotos] = useState<Map<string, boolean>>(new Map());
  // Shared by both the passive (whatever's not been checked yet) and the
  // forced (Generate Payroll's own re-check, below) photo-check paths —
  // `force` bypasses the mileageTicketHasPhotos cache so a photo added
  // AFTER an earlier check still gets picked up before payroll generates.
  const checkAndReconcilePhotoHolds = useCallback(async (ticketNosIn: string[], force: boolean) => {
    const ticketNos = force ? ticketNosIn : ticketNosIn.filter((t) => !mileageTicketHasPhotos.has(t));
    if (ticketNos.length === 0 || !companyId) return;
    const cid = companyId;
    const CONCURRENCY = 8;
    const results = new Map<string, boolean>();
    let idx = 0;
    async function worker() {
      while (idx < ticketNos.length) {
        const ticketNo = ticketNos[idx++];
        try {
          results.set(ticketNo, await hasTicketPhotos(cid, `${ticketNo}/service`));
        } catch {
          results.set(ticketNo, false);
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    setMileageTicketHasPhotos((prev) => new Map([...prev, ...results]));

    // A day's mileage entries share one route total (see
    // syncMileageFromTickets) — if ANY ticket that day is missing
    // photos, the whole day's drive is unproven, so every entry in that
    // technician's (profile/name, work date) group holds, not just the
    // one ticket that's missing photos.
    const dayKey = (e: MileageEntry) => `${e.profileId ?? e.technicianName ?? ""}|${e.workDate}`;
    const heldDays = new Set(
      mileageEntries
        .filter((e) => e.source === "auto" && e.ticketNo && results.get(e.ticketNo) === false)
        .map(dayKey)
    );

    // Persist the same rule into payroll_excluded — this is what actually
    // makes Tech Payroll (getTechCompletedRepairCounts, and this file's
    // own mileage total default) skip these tickets, not just the badge.
    const affectedEntries = mileageEntries
      .filter((e) => e.source === "auto" && e.ticketNo && results.has(e.ticketNo))
      .map((e) => ({ id: e.id, payrollExcluded: e.payrollExcluded, payrollHoldReason: e.payrollHoldReason }));
    const hasPhotosByEntryId = new Map(
      mileageEntries
        .filter((e) => e.source === "auto" && e.ticketNo && results.has(e.ticketNo))
        .map((e) => [e.id, !heldDays.has(dayKey(e))])
    );
    const changed = await reconcileMileageNoPhotoHolds(affectedEntries, hasPhotosByEntryId);
    if (changed > 0) setMileageEntries(await getMileageEntries());
  }, [companyId, mileageEntries, mileageTicketHasPhotos]);

  useEffect(() => {
    const ticketNos = Array.from(
      new Set(mileageEntries.filter((e) => e.source === "auto" && e.ticketNo).map((e) => e.ticketNo as string))
    );
    let cancelled = false;
    (async () => {
      await checkAndReconcilePhotoHolds(ticketNos, false);
      if (cancelled) return;
    })();
    return () => { cancelled = true; };
  }, [mileageEntries, companyId]);

  // Payroll generation period — Finance picks this via the date inputs on
  // the Payroll tab. Starts on the bi-weekly pay period in progress
  // (Sunday–Saturday, same cycle as the periods already worked — see
  // payPeriods.ts); Finance can pick another period or custom dates.
  const [genStart, setGenStart] = useState(() => currentPayPeriod().start);
  const [genEnd, setGenEnd] = useState(() => currentPayPeriod().end);
  // A Tech Activity Report change only sticks with a note + Done. Leaving
  // that employee from the attendance step (after ← Prev) goes back to the
  // report instead, where closing offers to undo the changes.
  const blockedByUnfinishedReport = () => {
    if (!detailEmployee || !hasPendingReportChanges(detailEmployee.id, genStart, genEnd)) return false;
    toast.warning("This technician's Tech Activity Report has changes without a note + Done. Finish them, or close the report to undo them.");
    setWizardStep("activity");
    return true;
  };
  // Payroll cutoffs (Admin → Payroll Locks, migration 0469). A locked
  // period's wizard opens view-only — the database refuses changes anyway.
  const [payrollLocks, setPayrollLocks] = useState<PayrollPeriodLock[]>([]);
  const [lockClock, setLockClock] = useState(() => new Date());
  useEffect(() => {
    let cancelled = false;
    const load = () => getPayrollPeriodLocks().then((l) => { if (!cancelled) setPayrollLocks(l); }).catch((err) => console.error("payroll locks:", err));
    void load();
    const reload = setInterval(load, 5 * 60_000);
    const tick = setInterval(() => setLockClock(new Date()), 30_000);
    return () => { cancelled = true; clearInterval(reload); clearInterval(tick); };
  }, []);
  // PH, US Office and Technician payroll each have their own cutoff (0518):
  // the selected period's lock for one of them.
  const periodLockFor = (group: PayrollLockGroup) => {
    const ls = locksForGroup(payrollLocks, group);
    return ls.find((l) => l.periodStart === genStart && l.periodEnd === genEnd)
      ?? ls.find((l) => genStart && genEnd && l.periodStart <= genEnd && l.periodEnd >= genStart && lockStateOf(l, lockClock).kind === "locked")
      ?? null;
  };
  const lockGroupOfEmp = (emp: SupabaseEmployee) => payrollLockGroupOf({ assignedBranch: emp.assigned_branch, role: emp.role });
  // The banner: the payrolls on screen — PH, or US Office + Technician (one
  // lock before 0518 covers all, so it's shown once).
  const bannerLocks = (techScoped ? (["tech"] as const) : effectiveCurrency === "PHP" ? (["ph"] as const) : (["us_office", "tech"] as const))
    .map((group) => ({ group, lock: periodLockFor(group) }))
    .filter((x, i, all): x is { group: PayrollLockGroup; lock: PayrollPeriodLock } => !!x.lock && all.findIndex((y) => y.lock?.id === x.lock!.id) === i);
  // The open employee's payroll. Locked, or reopened only for other editors
  // (migration 0485). Per-employee and per-area limits are left to the
  // detail modal and the database.
  const detailLock = detailEmployee ? periodLockFor(lockGroupOfEmp(detailEmployee)) : null;
  const detailLocked = isLockedFor(detailLock, { editorId: myProfileId }, lockClock);
  const detailLockedNotice = detailLocked && detailLock
    ? `${detailLock.grouped ? payrollLockGroupLabel(detailLock.group) : "Payroll"} for ${formatLockPeriod(detailLock.periodStart, detailLock.periodEnd, formatISODate)} locked ${formatCentral(detailLock.lockAt)}.`
    : null;
  const payPeriodOptions = useMemo(() => listPayPeriods(), []);

  // ── Data fetching ───────────────────────────────────────────────────────────
  const fetchData = useCallback(async (options?: { silent?: boolean }) => {
    // silent: true skips the loading flag entirely — used by onRateChanged
    // (a single per-day edit from EmployeePayrollDetailModal) so refreshing
    // company-wide totals doesn't blank the ENTIRE dashboard, including the
    // modal the user is still actively working in, behind a full-page
    // spinner. `if (loading) return <BrandedLoader/>` below unmounts
    // everything under it while loading is true, so this isn't just a
    // cosmetic flicker — it was closing the very modal being edited.
    if (!options?.silent) setLoading(true);
    setError(null);
    try {
      const [
        empRes,
        salRes,
        runsRes,
        lineRes,
        auditRes,
        ptoRes,
        correctionsRes,
        techRatesRes,
        mileageRes,
        repairStatusRes,
      ] = await Promise.all([
        (async () => {
          const all: any[] = [];
          for (let from = 0; ; from += PAGE_SIZE) {
            const { data, error } = await supabase
              .from("profiles")
              .select("id,company_id,phone_number,display_name,username,role,extra_roles,assigned_branch,email,off_days,required_check_in,required_check_out,working_hours,meal_minutes,payroll_excluded,is_active,schedule_timezone,employment_type,tier_level,training_end_date,created_at")
              .neq("role", "SUPERSUPERADMIN")
              .range(from, from + PAGE_SIZE - 1);
            if (error) return { data: null, error };
            all.push(...(data ?? []));
            if (!data || data.length < PAGE_SIZE) break;
          }
          // Two `profiles` rows can end up with the same real-world person
          // (no unique constraint on email/display_name, and neither
          // "Add User" flow checks for an existing match before inserting —
          // most likely from the old Firestore migration overlapping with a
          // manual re-add). Left alone, every payroll list/total below
          // silently counts that person's hours and pay TWICE. Collapse to
          // one row per email here — this is a display-time stopgap, not a
          // fix for the underlying duplicate row, which should still be
          // found and deactivated in User Management.
          return { data: dedupeProfilesByEmail(all), error: null };
        })(),
        (async () => {
          const all: any[] = [];
          for (let from = 0; ; from += PAGE_SIZE) {
            const { data, error } = await supabase
              .from("salary_entries")
              .select("profile_id,effective_date,compensation_type,hourly_rate,annual_salary,created_at")
              .not("profile_id", "is", null)
              .order("effective_date", { ascending: false })
              .order("created_at", { ascending: false })
              .range(from, from + PAGE_SIZE - 1);
            if (error) return { data: null, error };
            all.push(...(data ?? []));
            if (!data || data.length < PAGE_SIZE) break;
          }
          return { data: all, error: null };
        })(),
        supabase.from("payroll_runs").select("id,period_start,period_end,status,generated_at").order("generated_at", { ascending: false }),
        (async () => {
          const all: any[] = [];
          for (let from = 0; ; from += PAGE_SIZE) {
            const { data, error } = await supabase
              .from("payroll_line_items")
              .select("payroll_run_id,profile_id,hours_worked,overtime_hours,hourly_rate,regular_pay,overtime_pay,gross_pay,net_pay,currency,extra_pay,notes,paid,paid_at,compensation_type,annual_salary,breakdown")
              .range(from, from + PAGE_SIZE - 1);
            if (error) return { data: null, error };
            all.push(...(data ?? []));
            if (!data || data.length < PAGE_SIZE) break;
          }
          return { data: all, error: null };
        })(),
        supabase.from("payroll_audit_log").select("action,employee_name,details,amount,created_at").order("created_at", { ascending: false }).limit(100),
        getCompanyPtoRequests().catch((err) => { console.error("Failed to load PTO requests:", err); return [] as PtoRequestRow[]; }),
        // Best-effort — generatePayroll's pending-corrections gate just has
        // nothing to check against (never blocks) if this fails.
        getCompanyTimecardCorrections().catch((err) => { console.error("Failed to load timecard corrections:", err); return [] as TimecardCorrectionRow[]; }),
        // Best-effort — Tech Payroll just computes $0 for everyone if this fails.
        getTechRepairRates().catch((err) => { console.error("Failed to load tech repair rates:", err); return [] as TechRepairRate[]; }),
        // Best-effort — Mileage tab just shows empty tables if this fails.
        getMileageEntries().catch((err) => { console.error("Failed to load mileage entries:", err); return [] as MileageEntry[]; }),
        // Best-effort — Mileage tab's Status column just falls back to the
        // default blue color for everyone if this fails.
        getRepairStatuses().catch((err) => { console.error("Failed to load repair statuses:", err); return [] as RepairStatus[]; }),
      ]);

      for (const res of [empRes, salRes, runsRes, lineRes, auditRes]) {
        if (res.error) throw new Error(res.error.message);
      }
      setPtoRequests(ptoRes);
      setTimecardCorrections(correctionsRes);
      setTechRepairRates(techRatesRes);
      setMileageEntries(mileageRes);
      setRepairStatusRows(repairStatusRes);

      const runs = (runsRes.data ?? []) as PayrollRun[];

      // working_hours/meal_minutes come with the main profiles select above.
      // They used to be a separate best-effort `.in("id", <every profile>)`
      // query whose URL outgrew the request limit; when it failed, everyone
      // silently fell back to Check-In–Check-Out minus meal (8:00–17:00 −
      // 30 min = 8.5h instead of working_hours 8), so credited PTO hours and
      // totals changed between refreshes.
      const empIds = ((empRes.data ?? []) as any[]).map((p) => p.id);
      if (empIds.length > 0) {
        getEmployeeInfoByProfileIds(empIds)
          .then(setEmployeeInfoByProfileId)
          .catch((err) => console.error("Failed to load employee bank info:", err));
      }
      getCompanyCarIqHistory()
        .then(setCarIqHistory)
        .catch((err) => console.error("Failed to load Car IQ history:", err));

      const trainingByCompany = new Map(await Promise.all(
        [...new Set(((empRes.data ?? []) as any[]).map((p) => p.company_id as string).filter(Boolean))]
          .map(async (id) => [id, await getTrainingDates(id)] as const)
      ));
      setEmployees(((empRes.data ?? []) as any[]).map((p) => {
        const hrTraining = resolveTrainingRecord(p, trainingByCompany.get(p.company_id) ?? []);
        const { department, roleLabel } = getRoleDepartmentBreakdown(p.role);
        return {
        id: p.id,
        full_name: p.display_name || p.username || p.id,
        department,
        roleLabel,
        country: p.assigned_branch === "Philippines" ? "PH" : "US",
        hourly_rate: null,
        status: "Active",
        display_name: p.display_name,
        username: p.username,
        role: p.role,
        extraRoles: p.extra_roles ?? null,
        assigned_branch: p.assigned_branch,
        email: p.email ?? undefined,
        offDays: p.off_days ?? undefined,
        requiredCheckIn: p.required_check_in ?? undefined,
        requiredCheckOut: p.required_check_out ?? undefined,
        workingHours: p.working_hours ?? null,
        mealMinutes: p.meal_minutes ?? null,
        scheduleTimezone: (p.schedule_timezone as ScheduleTimezone | null) ?? "CST",
        payrollExcluded: p.payroll_excluded ?? false,
        isActive: p.is_active ?? true,
        isTrainee: p.employment_type === "trainee",
        tierLevel: p.tier_level ?? null,
        trainingEndDate: p.training_end_date ?? null,
        hrTrainingStart: hrTraining?.training_start_date ?? null,
        // HR's Field Start, else profiles.training_end_date — the same
        // fallback the Training List page shows as Field Start.
        hrFieldStart: hrTraining?.training_end_date ?? p.training_end_date ?? null,
        createdAt: p.created_at ?? null,
        };
      }) as SupabaseEmployee[]);
      setSalaryEntries((salRes.data ?? []) as SalaryEntry[]);
      setPayrollRuns(runs);
      setPayrollLineItems((lineRes.data ?? []) as PayrollLineItem[]);
      setAuditLog((auditRes.data ?? []) as PayrollAuditLogRow[]);

      // Seed the generation period once (first load only — don't clobber
      // whatever Finance has already picked on a later refetch). runs is
      // already ordered by generated_at desc, so runs[0] is the most recent
      // run — the default next period picks up the day after it ended.
      setGenStart((prev) => prev || currentPayPeriod().start);
      setGenEnd((prev) => prev || currentPayPeriod().end);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load data");
    } finally {
      if (!options?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Targeted refresh for TechActivityReportModal's inline rate edits — NOT
  // fetchData(), which flips `loading` and unmounts/remounts this whole
  // component (including the open modal) behind a full-page spinner on
  // every single edit. This just re-reads tech_repair_rates.
  const refreshTechRepairRates = useCallback(async () => {
    try {
      setTechRepairRates(await getTechRepairRates());
    } catch (err) {
      console.error("Failed to refresh tech repair rates:", err);
    }
  }, []);

  // Same targeted-refresh reasoning as refreshTechRepairRates — re-reads
  // tech_custom_pay_items for the current period so a custom line edited
  // inside the Tech Activity Report modal, or auto-created/removed by a
  // Payroll Dispute approve/revert (handlePayrollDisputeAction), is
  // reflected in the real payrollRows calculation right away.
  const customPayRefreshSeq = useRef(0);
  const refreshTechCustomPayItems = useCallback(async () => {
    if (!genStart || !genEnd || genStart > genEnd) return;
    // Fires on every custom-line add/edit/delete inside an open Tech
    // Activity Report modal — the modal's own customItems list (a SEPARATE
    // per-technician fetch, getTechCustomPayItems) updates immediately/
    // optimistically, but the bulk techIncludablePay/techWeightedRegularRate
    // (and everything derived from them: companyHourlyOtTotal,
    // stateHourlyOtTotal, the auto-refresh effect in TechActivityReportModal)
    // still reflect the PRE-edit data until this refetch actually lands.
    // Counted in periodDataLoading like the period's other bulk loads so the
    // modal knows not to trust/auto-save off the side panel's numbers during
    // that gap — without this, editing a custom line could get an auto-saved
    // Hourly+OT override fired off a stale weighted rate, then overwritten
    // again moments later once this settles, looking like the total kept
    // "randomly" changing on its own.
    // Several edits in a row (label, qty, Includable→Reimbursement, week,
    // rate) each fire a refetch; responses can land out of order, and an
    // older one landing last overwrote newer data — Darius Brown 9/27–10/10:
    // two lines already switched to Reimbursement stayed Includable here,
    // inflating wk 10/4's OT rate ($22.31 vs $18.40). Only the newest
    // request's response is applied.
    const requestId = ++customPayRefreshSeq.current;
    beginPeriodLoad();
    try {
      const items = await getAllTechCustomPayItemsForPeriod(genStart, genEnd);
      if (requestId === customPayRefreshSeq.current) setTechCustomPayItemsAll(items);
    } catch (err) {
      console.error("Failed to refresh tech custom pay items:", err);
    } finally {
      endPeriodLoad();
    }
  }, [genStart, genEnd, beginPeriodLoad, endPeriodLoad]);

  // Not period-scoped (see carryoverRepairCounts' own comment) — loaded once
  // on mount and re-run after Generate Payroll consumes a batch, so a row
  // that just got stamped with a carryover_payroll_run_id stops showing up
  // as still-owed on the very next render.
  const refreshCarryoverRepairCounts = useCallback(async () => {
    try {
      setCarryoverRepairCounts(await getCarryoverTickets());
    } catch (err) {
      console.error("Failed to refresh carryover repair counts:", err);
    }
  }, []);
  useEffect(() => {
    refreshCarryoverRepairCounts();
  }, [refreshCarryoverRepairCounts]);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    getMyProfileSchedule(uid).then((s) => {
      if (!cancelled) setMyProfileId(s.profileId);
    });
    return () => { cancelled = true; };
  }, [uid]);

  // Reload attendance for the current generation period — everything below
  // (hoursMap, payrollRows, the Payroll tab's totals, and the Overview
  // tab's "Current Period (Live)" preview) derives from this. Pulled out
  // of the effect below so a manual time correction saved in
  // EmployeePayrollDetailModal (which edits timecard_entries directly, not
  // through fetchData's own queries) can also trigger it on demand instead
  // of only reacting to genStart/genEnd changing.
  const reloadTimecardEntries = useCallback(async () => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setTimecardEntries([]);
      return;
    }
    // Paginated like every other bulk query in this file (see PAGE_SIZE) —
    // a plain unbounded select() silently truncates at Supabase's default
    // 1000-row cap. Confirmed live: a 26-day period on this company alone
    // already has 1,864 matching rows, so a real employee's attendance for
    // part of the period was silently missing from every hours/pay total
    // that reads timecardEntries (hoursMap, workingDaysCountByProfile) —
    // not a rare edge case, just whichever rows happened to fall past 1000.
    beginPeriodLoad();
    try {
      const all: TimecardEntry[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
          .from("timecard_entries")
          .select("profile_id,employee_id,work_date,check_in,check_out,meal_start,meal_end,status,state")
          .gte("work_date", genStart)
          .lte("work_date", genEnd)
          .order("id", { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        all.push(...((data ?? []) as TimecardEntry[]));
        if (!data || data.length < PAGE_SIZE) break;
      }
      setTimecardEntries(all);
    } catch (error) {
      console.error("Failed to load attendance for selected payroll period:", error instanceof Error ? error.message : error);
      setTimecardEntries([]);
    } finally {
      endPeriodLoad();
    }
  }, [genStart, genEnd, beginPeriodLoad, endPeriodLoad]);

  // Only the partial calendar week BEFORE genStart (empty when genStart is
  // already a Sunday, the normal case) — fetched separately from
  // timecardEntries above so every OTHER consumer of timecardEntries
  // (working-days counts, payroll-line generation, nation filtering) keeps
  // seeing exactly the generation period, not a widened one. Exists solely
  // to seed computeHoursMap's per-week overtime carry-over for a period that
  // happens to start mid-week — see splitRegularOvertimeWeekly.
  const [weekSeedTimecardEntries, setWeekSeedTimecardEntries] = useState<TimecardEntry[]>([]);
  useEffect(() => {
    if (!genStart) {
      setWeekSeedTimecardEntries([]);
      return;
    }
    const seedStart = startOfWeekSunday(genStart);
    if (seedStart >= genStart) {
      setWeekSeedTimecardEntries([]);
      return;
    }
    let cancelled = false;
    beginPeriodLoad();
    (async () => {
      try {
        const all: TimecardEntry[] = [];
        for (let from = 0; ; from += PAGE_SIZE) {
          const { data, error } = await supabase
            .from("timecard_entries")
            .select("profile_id,employee_id,work_date,check_in,check_out,meal_start,meal_end,status")
            .gte("work_date", seedStart)
            .lt("work_date", genStart)
            .order("id", { ascending: true })
            .range(from, from + PAGE_SIZE - 1);
          if (error) throw error;
          all.push(...((data ?? []) as TimecardEntry[]));
          if (!data || data.length < PAGE_SIZE) break;
        }
        if (!cancelled) setWeekSeedTimecardEntries(all);
      } catch (error) {
        console.error("Failed to load pre-period week seed attendance:", error instanceof Error ? error.message : error);
        if (!cancelled) setWeekSeedTimecardEntries([]);
      } finally {
        endPeriodLoad();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [genStart, beginPeriodLoad, endPeriodLoad]);

  useEffect(() => {
    reloadTimecardEntries();
  }, [reloadTimecardEntries]);

  // Tech Payroll's completed-repair counts for the same picked period.
  useEffect(() => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setTechRepairCounts([]);
      return;
    }
    let cancelled = false;
    beginPeriodLoad();
    getTechCompletedRepairCounts(genStart, genEnd)
      .then((counts) => { if (!cancelled) setTechRepairCounts(counts); })
      .catch((err) => {
        console.error("Failed to load tech completed-repair counts:", err);
        if (!cancelled) setTechRepairCounts([]);
      })
      .finally(() => endPeriodLoad());
    return () => { cancelled = true; };
  }, [genStart, genEnd, beginPeriodLoad, endPeriodLoad]);

  // Tech Payroll's assigned-visit counts (Assigned/Ratio/Avg. Comp. columns)
  // and Finance's manually entered LDT/Mileage/Training values, same period.
  useEffect(() => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setTechAssignedCounts(new Map());
      return;
    }
    let cancelled = false;
    beginPeriodLoad();
    getTechAssignedCounts(genStart, genEnd)
      .then((counts) => { if (!cancelled) setTechAssignedCounts(counts); })
      .catch((err) => {
        console.error("Failed to load tech assigned counts:", err);
        if (!cancelled) setTechAssignedCounts(new Map());
      })
      .finally(() => endPeriodLoad());
    return () => { cancelled = true; };
  }, [genStart, genEnd, beginPeriodLoad, endPeriodLoad]);

  useEffect(() => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setTechManualPayItems([]);
      return;
    }
    let cancelled = false;
    beginPeriodLoad();
    getTechManualPayItems(genStart, genEnd)
      .then((items) => { if (!cancelled) setTechManualPayItems(items); })
      .catch((err) => {
        console.error("Failed to load tech manual pay items:", err);
        if (!cancelled) setTechManualPayItems([]);
      })
      .finally(() => endPeriodLoad());
    return () => { cancelled = true; };
  }, [genStart, genEnd, beginPeriodLoad, endPeriodLoad]);

  // Same period-scoped, company-wide fetch as techManualPayItems above, for
  // the "(custom program)" lines on the Tech Activity Report — including
  // ones an approved Payroll Dispute auto-created (see
  // handlePayrollDisputeAction). Feeds real grossPay below so these
  // actually count toward Generate Payroll, not just the modal's own
  // preview total.
  useEffect(() => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setTechCustomPayItemsAll([]);
      return;
    }
    let cancelled = false;
    // A new period supersedes any refresh still in flight for the old one.
    const requestId = ++customPayRefreshSeq.current;
    beginPeriodLoad();
    getAllTechCustomPayItemsForPeriod(genStart, genEnd)
      .then((items) => { if (!cancelled && requestId === customPayRefreshSeq.current) setTechCustomPayItemsAll(items); })
      .catch((err) => {
        console.error("Failed to load tech custom pay items:", err);
        if (!cancelled) setTechCustomPayItemsAll([]);
      })
      .finally(() => endPeriodLoad());
    return () => { cancelled = true; };
  }, [genStart, genEnd, beginPeriodLoad, endPeriodLoad]);

  // Real logged mileage (Mileage tab) per technician for this period —
  // the DEFAULT for the Mileage line's Value before Finance has ever
  // manually entered/edited it for this specific period (see
  // techManualByProfile below). See getTechAutoMileageTotals.
  const [techAutoMileageByProfile, setTechAutoMileageByProfile] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setTechAutoMileageByProfile(new Map());
      return;
    }
    let cancelled = false;
    beginPeriodLoad();
    getTechAutoMileageTotals(genStart, genEnd)
      .then((totals) => { if (!cancelled) setTechAutoMileageByProfile(totals); })
      .catch((err) => {
        console.error("Failed to load tech auto mileage totals:", err);
        if (!cancelled) setTechAutoMileageByProfile(new Map());
      })
      .finally(() => endPeriodLoad());
    return () => { cancelled = true; };
  }, [genStart, genEnd, mileageEntries, beginPeriodLoad, endPeriodLoad]);

  // Forces a FRESH photo re-check (bypassing the cache above) for every
  // ticket dated inside the selected payroll period, whenever that period
  // changes — so a photo uploaded after the page's own passive check
  // already ran still gets picked up before Generate Payroll runs, instead
  // of relying on whatever was last checked. Generate Payroll disables
  // itself (mileagePeriodPhotoCheckLoading below) until this settles.
  const [mileagePeriodPhotoCheckLoading, setMileagePeriodPhotoCheckLoading] = useState(false);
  // Keyed on the actual SET of in-period ticket numbers (not mileageEntries
  // itself, and not just .length) — this check's own reconcile call ends
  // with setMileageEntries(await getMileageEntries()), a fresh array of the
  // same tickets with only their hold flags touched. Keying on the array or
  // its length re-ran this effect off that refetch (any incidental length
  // blip from an unrelated concurrent sync re-armed it too), so the button
  // could re-enter "Checking photos…" indefinitely. A joined, sorted key
  // only changes when the relevant ticket set itself actually changes.
  const mileagePeriodPhotoCheckKey = useMemo(() => {
    if (!genStart || !genEnd || genStart > genEnd) return "";
    return Array.from(
      new Set(
        mileageEntries
          .filter((e) => e.source === "auto" && e.ticketNo && e.workDate >= genStart && e.workDate <= genEnd)
          .map((e) => e.ticketNo as string)
      )
    ).sort().join(",");
  }, [mileageEntries, genStart, genEnd]);
  useEffect(() => {
    if (!mileagePeriodPhotoCheckKey) {
      setMileagePeriodPhotoCheckLoading(false);
      return;
    }
    const ticketNos = mileagePeriodPhotoCheckKey.split(",");
    let cancelled = false;
    setMileagePeriodPhotoCheckLoading(true);
    checkAndReconcilePhotoHolds(ticketNos, true).finally(() => {
      if (!cancelled) setMileagePeriodPhotoCheckLoading(false);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mileagePeriodPhotoCheckKey]);

  // "Two Tech" auto-count (visits.second_technician) — folds into Total Net
  // the same deterministic, rate-table-driven way LDT/Mileage/Training do.
  useEffect(() => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setTechSecondCounts(new Map());
      return;
    }
    let cancelled = false;
    beginPeriodLoad();
    getTechSecondCounts(genStart, genEnd)
      .then((counts) => { if (!cancelled) setTechSecondCounts(counts); })
      .catch((err) => {
        console.error("Failed to load tech second-technician counts:", err);
        if (!cancelled) setTechSecondCounts(new Map());
      })
      .finally(() => endPeriodLoad());
    return () => { cancelled = true; };
  }, [genStart, genEnd, beginPeriodLoad, endPeriodLoad]);

  // Finance's manual corrections to auto-counted categories (Tech Activity
  // Report's editable Value cells) — take precedence over the live count
  // wherever that category's pay is computed.
  useEffect(() => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setTechCategoryOverrides([]);
      return;
    }
    let cancelled = false;
    beginPeriodLoad();
    getTechCategoryOverrides(genStart, genEnd)
      .then((overrides) => { if (!cancelled) setTechCategoryOverrides(overrides); })
      .catch((err) => {
        console.error("Failed to load tech category overrides:", err);
        if (!cancelled) setTechCategoryOverrides([]);
      })
      .finally(() => endPeriodLoad());
    return () => { cancelled = true; };
  }, [genStart, genEnd, beginPeriodLoad, endPeriodLoad]);

  // Per-technician "Reviewed" marks for the picked pay period (see the
  // Office Payroll review wizard + payroll_review_marks, migration 0218).
  // Period-scoped, so switching genStart/genEnd naturally re-queries.
  const loadReviewMarks = useCallback(async () => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setReviewMarks(new Map());
      return;
    }
    try {
      setReviewMarks(await getPayrollReviewMarks(genStart, genEnd));
    } catch (err) {
      console.error("Failed to load payroll review marks:", err);
    }
  }, [genStart, genEnd]);
  useEffect(() => { void loadReviewMarks(); }, [loadReviewMarks]);

  // Reimbursements / deductions for the picked period (migration 0393),
  // per employee — everyone on US and PH payroll except technicians (see
  // payrollAdjustmentsEligible), who have their own custom lines.
  const [adjustmentsByProfile, setAdjustmentsByProfile] = useState<Map<string, PayrollAdjustment[]>>(new Map());
  const loadAdjustments = useCallback(async () => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setAdjustmentsByProfile(new Map());
      return;
    }
    const list = await getPayrollAdjustmentsForPeriod(genStart, genEnd);
    const map = new Map<string, PayrollAdjustment[]>();
    for (const a of list) map.set(a.profileId, [...(map.get(a.profileId) ?? []), a]);
    setAdjustmentsByProfile(map);
  }, [genStart, genEnd]);
  useEffect(() => { void loadAdjustments(); }, [loadAdjustments]);

  // Per-employee "sent" marks for the picked period — same targetLabel
  // "(periodStart – periodEnd)" suffix handleSendPayslip/handleSendAllPayslips
  // already stamp on every payslip_sent entry, matched against the current
  // genStart/genEnd here the same way the period itself is already embedded
  // in that label (no separate period column on this log to filter on).
  const loadSentMarks = useCallback(async () => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setSentMarks(new Map());
      return;
    }
    try {
      const entries = await getModuleActivityLogByAction("accounting", "payslip_sent");
      const periodSuffix = `(${genStart} – ${genEnd})`;
      const marks = new Map<string, string>();
      for (const entry of entries) {
        if (!entry.targetId || !entry.targetLabel?.includes(periodSuffix)) continue;
        // Entries are already newest-first (getModuleActivityLogByAction
        // orders by created_at desc) — first hit per profile is the latest.
        if (!marks.has(entry.targetId)) marks.set(entry.targetId, entry.createdAt);
      }
      setSentMarks(marks);
    } catch (err) {
      console.error("Failed to load payslip-sent marks:", err);
    }
  }, [genStart, genEnd]);
  useEffect(() => { void loadSentMarks(); }, [loadSentMarks]);

  // Per-technician "State" pay-mode overrides for the picked period (see
  // payroll_hourly_ot_overrides, migration 0289) — same period-scoped
  // load-on-change pattern as loadReviewMarks above.
  const loadHourlyOtOverrides = useCallback(async () => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setHourlyOtOverrides(new Map());
      return;
    }
    beginPeriodLoad();
    try {
      setHourlyOtOverrides(await getHourlyOtOverrides(genStart, genEnd));
    } catch (err) {
      console.error("Failed to load hourly + OT pay-mode overrides:", err);
    } finally {
      endPeriodLoad();
    }
  }, [genStart, genEnd, beginPeriodLoad, endPeriodLoad]);
  useEffect(() => { void loadHourlyOtOverrides(); }, [loadHourlyOtOverrides]);

  // Company holidays for the picked period (migration 0252) — used to pay
  // the Holiday Premium below for anyone who actually clocked in and
  // worked ON a recognized holiday (a day OFF on a holiday needs none of
  // this — see AttendanceRow's "holiday" status, unrelated to this premium).
  // Same period-scoped load-on-change pattern as loadHourlyOtOverrides above.
  const [companyHolidays, setCompanyHolidays] = useState<CompanyHolidayRow[]>([]);
  const loadCompanyHolidays = useCallback(async () => {
    if (!genStart || !genEnd || genStart > genEnd) {
      setCompanyHolidays([]);
      return;
    }
    beginPeriodLoad();
    try {
      setCompanyHolidays(await getCompanyHolidaysInRange(genStart, genEnd));
    } catch (err) {
      console.error("Failed to load company holidays:", err);
    } finally {
      endPeriodLoad();
    }
  }, [genStart, genEnd, beginPeriodLoad, endPeriodLoad]);
  useEffect(() => { void loadCompanyHolidays(); }, [loadCompanyHolidays]);
  useEffect(() => {
    // Pick up HR policy changes when returning from the Holiday Calendar tab.
    const refresh = () => { void loadCompanyHolidays(); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [loadCompanyHolidays]);

  // ── Derived data ─────────────────────────────────────────────────────────────
  // Salary entry effective as of this payroll period (genEnd) per employee.
  // salaryEntries is ordered by effective_date desc then created_at desc,
  // but re-compared explicitly here rather than just taking the first hit
  // per profile — editing a day's rate (Attendance table inline edit, or
  // Add Rate Change) always INSERTS a new row instead of updating one in
  // place, so the same effective_date can end up with several rows (e.g.
  // corrected twice in one sitting). Ties on effective_date are broken by
  // created_at (the most recently entered correction wins) so a stale
  // duplicate can never outrank a fresh edit — same tie-break as
  // entryEffectiveOn (salary.ts).
  //
  // Entries whose effective_date is AFTER this period (genEnd) are
  // skipped — a rate change entered ahead of time (e.g. a raise or a
  // switch to fixed salary effective next cutoff) must not retroactively
  // override an already-elapsed period's pay. Without this, Generate
  // Payroll for a past/current period would silently start using a future
  // rate/compensation type the moment that future entry gets saved, same
  // as rateEffectiveOn/entryEffectiveOn already do for per-day lookups.
  // Technician-tier staff (primary or secondary role) with an hourly rate on
  // file: their Fixed Salary entries are a guaranteed minimum, not their pay
  // (fixedSalaryIsGuarantee in salary.ts) — so those entries never decide
  // the rate or the hourly/fixed split, whatever their date.
  // ── Payroll calculation (memoized) ─────────────────────────────────────
  // Everything from here to payrollRows is recomputed only when something
  // that affects PAY changes — the period, timecards, PTO, rates, custom /
  // tax lines, adjustments, overrides, tickets, holidays, ticks — never on
  // view-only state (search box, column filters, sort, expanded rows,
  // popups). It used to rerun on every render, so each keystroke in
  // "Search employee…" recalculated the whole period. The dependency list
  // is checked by eslint react-hooks/exhaustive-deps, so an input the
  // calculation reads can't be left off it (2026-10-26).
  const payrollCalc = useMemo(() => {
    const hasHourlyEntry = new Set(salaryEntries.filter((se) => se.compensation_type === "hourly").map((se) => se.profile_id));
    const fixedIsGuaranteeFor = new Set(
      employees.filter((e) => hasHourlyEntry.has(e.id) && paysAsTechnician(e.role)).map((e) => e.id)
    );
    const rateEntries = salaryEntries.filter((se) => !(se.compensation_type === "fixed" && fixedIsGuaranteeFor.has(se.profile_id)));
    const latestCompMap = new Map<string, SalaryEntry>();
    for (const se of rateEntries) {
      if (genEnd && se.effective_date > genEnd) continue;
      const existing = latestCompMap.get(se.profile_id);
      if (
        !existing ||
        se.effective_date > existing.effective_date ||
        (se.effective_date === existing.effective_date && se.created_at > existing.created_at)
      ) {
        latestCompMap.set(se.profile_id, se);
      }
    }

    // Guaranteed minimum in effect for this period per employee — the latest
    // Fixed Salary entry dated on or before genEnd, for those whose fixed
    // salary is a guarantee (fixedIsGuaranteeFor above). They keep their $/hr
    // base (hours, OT, state matches) and get topped up to annual / 26 per
    // cutoff when earnings fall short. The target is prorated by eligible
    // paid dates, using the guarantee effective on each date, capped at ten.
    // Previously the Fixed entry only counted as a guarantee while an hourly
    // entry was dated after it, so dating it later silently switched the
    // person to salaried at $0/hr (Darius Brown, 2026-10-20). See
    // techGuaranteedSalaryMatch below.
    const latestGuaranteeByProfile = new Map<string, SalaryEntry>();
    for (const se of salaryEntries) {
      if (se.compensation_type !== "fixed" || !se.annual_salary || !fixedIsGuaranteeFor.has(se.profile_id)) continue;
      if (genEnd && se.effective_date > genEnd) continue;
      const existing = latestGuaranteeByProfile.get(se.profile_id);
      if (
        !existing ||
        se.effective_date > existing.effective_date ||
        (se.effective_date === existing.effective_date && se.created_at > existing.created_at)
      ) {
        latestGuaranteeByProfile.set(se.profile_id, se);
      }
    }

    // Hours worked per employee in current period. Computed from real
    // check_in/check_out punches (see REGULAR_HOURS_PER_DAY comment above).
    const dutyHoursByEmployeeId = computeDutyHoursByEmployee(employees, genStart, genEnd);
    const { totals: hoursMap, daily: dailyHoursByEmployeeId } = computeHoursMap(
      timecardEntries, employees, ptoRequests, genStart, genEnd, dutyHoursByEmployeeId, weekSeedTimecardEntries,
      employeeInfoByProfileId.size > 0
        ? new Map(employees.map((e) => [e.id, ptoEligibleDate(employeeInfoByProfileId.get(e.id)?.hireDate, e.createdAt)]))
        : new Map()
    );

    // Every rate-change row per employee (not just the one latestCompMap picks
    // for the whole period) — lets blendedDailyPay below apply the rate that
    // was ACTUALLY effective on each individual day, same as the Attendance
    // table's own per-day rateEffectiveOn lookup (salary.ts), instead of
    // paying every hour in the period at whichever single rate happened to be
    // latest as of genEnd. Same tie-break as entryEffectiveOn/latestCompMap:
    // latest effective_date wins, ties broken by latest created_at.
    const salaryEntriesByProfile = new Map<string, SalaryEntry[]>();
    for (const se of rateEntries) {
      const list = salaryEntriesByProfile.get(se.profile_id);
      if (list) list.push(se);
      else salaryEntriesByProfile.set(se.profile_id, [se]);
    }
    const salaryEntryOnDate = (profileId: string, date: string): SalaryEntry | null => {
      let best: SalaryEntry | null = null;
      for (const se of salaryEntriesByProfile.get(profileId) ?? []) {
        if (se.effective_date > date) continue;
        if (!best || se.effective_date > best.effective_date || (se.effective_date === best.effective_date && se.created_at > best.created_at)) {
          best = se;
        }
      }
      return best;
    };
    const hourlyRateOnDate = (profileId: string, date: string, fallbackRate: number): number => {
      const best = salaryEntryOnDate(profileId, date);
      return best ? (best.compensation_type === "hourly" ? best.hourly_rate : 0) : fallbackRate;
    };

    // Non-worked paid holidays are regular paid time, added AFTER the worked
    // weekly split so they cannot create overtime. PTO/work dates take precedence.
    for (const emp of employees) {
      // Holiday pay settings apply to office payroll only; technician pay is unchanged.
      // Primary role decides: an extra technician-tier role (e.g. Parts Manager +
      // Branch Manager) doesn't take away office holiday pay.
      if (paysAsTechnician(emp.role)) continue;
      const daily = dailyHoursByEmployeeId.get(emp.id) ?? [];
      const credited = [...daily.filter((d) => d.regular + d.overtime > 0.0005).map((d) => d.date),
        ...timecardEntries.filter((e) => e.profile_id === emp.id && !!e.check_in).map((e) => e.work_date)];
      const dates = paidHolidayDates(companyHolidays, genStart, genEnd, emp.offDays ?? [], credited,
        (date) => salaryEntryOnDate(emp.id, date)?.compensation_type === "fixed" ? "fixed" : "hourly", todayCentralISO());
      const netHours = resolveScheduledNetHours(emp.requiredCheckIn || "", emp.requiredCheckOut || "", emp.workingHours, emp.mealMinutes);
      const hireDate = employeeInfoByProfileId.get(emp.id)?.hireDate;
      for (const date of dates) {
        if (hireDate && date < hireDate) continue;
        if (!emp.isActive && !timecardEntries.some((e) => e.profile_id === emp.id)) continue;
        // Fixed salary: the holiday is one paid day (cutoff salary ÷ 10), not
        // hours — it adds a paid day and no hours to Total Hours.
        if (salaryEntryOnDate(emp.id, date)?.compensation_type === "fixed") {
          daily.push({ date, regular: 0, overtime: 0, paidHoliday: true });
          continue;
        }
        if (netHours <= 0) continue;
        daily.push({ date, regular: netHours, overtime: 0, paidHoliday: true });
        const totals = hoursMap.get(emp.id) ?? { regular: 0, overtime: 0 };
        hoursMap.set(emp.id, { regular: totals.regular + netHours, overtime: totals.overtime });
      }
      daily.sort((a, b) => a.date.localeCompare(b.date));
      dailyHoursByEmployeeId.set(emp.id, daily);
    }

    // "YYYY-MM-DD" dates recognized as a company holiday this period — feeds
    // the Holiday Premium below. Multiple rows can share a date across US/PH,
    // so this is a Set, not keyed by anything else.
    const holidayDateSet = new Set(companyHolidays.map((h) => h.date));
    /** Extra premium pay for hours actually worked ON a company holiday —
     * Holiday Hours Worked × that day's own hourly rate × 0.5, same
     * "half-time extra" convention as the FLSA OT premium. A day OFF on a
     * holiday earns nothing here (0 hours worked); this is purely a bonus for
     * choosing to work a recognized holiday, on top of normal straight/OT pay
     * for those hours, which is unaffected. */
    const HOLIDAY_PREMIUM_MULTIPLIER = 0.5;
    function holidayPremiumFor(profileId: string, dailyHours: DailyHours[] | undefined, fallbackRate: number): number {
      if (!dailyHours || holidayDateSet.size === 0) return 0;
      let premium = 0;
      for (const day of dailyHours) {
        if (!holidayDateSet.has(day.date)) continue;
        const dayHours = day.regular + day.overtime;
        if (dayHours <= 0) continue;
        premium += dayHours * hourlyRateOnDate(profileId, day.date, fallbackRate) * HOLIDAY_PREMIUM_MULTIPLIER;
      }
      return premium;
    }

    // Eligible trainee worked days receive max(that day's pay, $100) — the
    // company's $100/day training guarantee. Overtime on a training day is
    // still overtime (FLSA/state law covers trainees): it earns the OT premium
    // like any other day (techHourlyPayOtPremium), so the day's pay checked
    // against $100 includes that premium too — otherwise the guarantee would
    // top up pay the premium already covers.
    //
    // The day is priced at its state's minimum when that's higher than the
    // company rate, the same check as the Tech Activity Report's own Trainee
    // Daily Match. Pricing it at the bare company rate invented a shortfall
    // the state floor match already pays (Ali Mahdi Azimi 10/11–10/24, $7.25
    // in Missouri: $46.51 extra here, $317.56 on the report).
    const stateByProfileDate = new Map<string, string>();
    for (const e of timecardEntries) if (e.profile_id && e.state) stateByProfileDate.set(`${e.profile_id}|${e.work_date}`, e.state);
    const TRAINEE_DAILY_MATCH_TARGET = 100;
    function traineeDailyMatchFor(
      profileId: string,
      dailyHours: DailyHours[] | undefined,
      fallbackRate: number,
      hireDate: string | null,
      trainingEndDate: string | null,
      weightedRate: number
    ): number {
      if (!dailyHours || !trainingEndDate) return 0;
      let match = 0;
      for (const day of dailyHours) {
        if (hireDate && day.date < hireDate) continue;
        if (day.date > trainingEndDate) continue;
        const dayHours = day.regular + day.overtime;
        if (dayHours <= 0) continue;
        const companyRate = hourlyRateOnDate(profileId, day.date, fallbackRate);
        const floorRate = stateMinWageOn(stateByProfileDate.get(`${profileId}|${day.date}`), day.date);
        const rate = floorRate != null ? Math.max(floorRate, companyRate) : companyRate;
        const actualDailyPay = dayHours * rate + day.overtime * 0.5 * Math.max(rate, weightedRate);
        if (actualDailyPay < TRAINEE_DAILY_MATCH_TARGET) {
          match += TRAINEE_DAILY_MATCH_TARGET - actualDailyPay;
        }
      }
      return match;
    }

    // Technicians are paid per completed repair ticket (Tech Payroll) instead
    // of hourly-or-fixed — any field-technician tier (TECHNICIAN,
    // TECHNICIAN_MANAGER, TECHNICAL_DIRECTOR, TECHNICAL_ASSISTANT_DIRECTOR —
    // see TECHNICIAN_PAY_ROLES), not just the bare "TECHNICIAN" code. A Tech
    // Manager/Director still does real ticket work and clocks real hours the
    // same as a plain Technician, so they get the same piece-rate + tech
    // hourly treatment instead of silently falling through to a plain
    // office hourly row.
    const isTechRole = (emp: SupabaseEmployee) => TECHNICIAN_PAY_ROLES.has(normalizeRole(emp.role));

    /** Can this employee have reimbursements / deductions? PH payroll + US Office staff; never technicians. */
    const adjustmentsEnabledFor = (emp: SupabaseEmployee, isTechPortion = false) => payrollAdjustmentsEligible(emp, isTechPortion || isTechRole(emp));
    /** This employee's adjustment lines for the picked period (empty when not eligible). */
    const adjustmentsFor = (emp: SupabaseEmployee, isTechPortion = false): PayrollAdjustment[] =>
      adjustmentsEnabledFor(emp, isTechPortion) ? adjustmentsByProfile.get(emp.id) ?? [] : [];

    // Holds a technician-tier role as a secondary/extra role while their
    // primary role is something else (e.g. a CSR Agent who also picks up
    // technician work) — gets an ADDITIONAL tech-portion payroll row
    // alongside their normal office row, rather than replacing it (see
    // EmployeePayrollRow.isTechPortion).
    const hasSecondaryTechRole = (emp: SupabaseEmployee) =>
      !isTechRole(emp) && (emp.extraRoles ?? []).some((r) => TECHNICIAN_PAY_ROLES.has(normalizeRole(r)));
    // PH staff never get a technician row — there are no PH field technicians,
    // so a PH employee holding a technician role as a secondary role (Mark
    // Marquez: Technical Support Manager + Tech Manager / Technician) only got
    // a duplicate row that re-paid his salary (9/27–10/10: saved twice,
    // $576.92 + $576.92).
    // An extra technician role is often just for system access, so it only
    // adds a technician pay row when the person actually has tech work this
    // period (tickets, carryovers, saved manual/mileage row or custom lines).
    const hasTechWork = (emp: SupabaseEmployee) =>
      techGrossByProfile.has(emp.id) || techCarryoverByProfile.has(emp.id) || techManualByProfile.has(emp.id) || techCustomItemsByProfile.has(emp.id);
    const getsTechPortion = (emp: SupabaseEmployee) => emp.country !== "PH" && (isTechRole(emp) || (hasSecondaryTechRole(emp) && hasTechWork(emp)));

    // Rate lookup: an exact (repair_type, branch) match wins; otherwise fall
    // back to that repair_type's "All Branches" rate; otherwise the branch's
    // own "Default Amount" rate; otherwise "Default Amount, All Branches";
    // otherwise $0 (no rate configured yet — see TechPayrollSetup.tsx).
    const techRateFor = (repairType: string, branch: string): number => techRateForRates(techRepairRates, repairType, branch);

    // "Total Working Days" — distinct work_date this employee actually
    // clocked in on within the picked period. Drives Avg. Comp. (completed
    // tickets ÷ working days, not raw calendar days — confirmed against the
    // legacy Tech Activity Report's "Avg. Daily Completion" figure) both here
    // and on TechActivityReportModal.tsx.
    const workingDatesByProfile = new Map<string, Set<string>>();
    for (const tc of timecardEntries) {
      const profileId = tc.profile_id || tc.employee_id;
      if (!profileId || !tc.check_in) continue;
      const dates = workingDatesByProfile.get(profileId) ?? new Set<string>();
      dates.add(tc.work_date);
      workingDatesByProfile.set(profileId, dates);
    }
    const workingDaysCountByProfile = new Map(
      Array.from(workingDatesByProfile.entries()).map(([profileId, dates]) => [profileId, dates.size])
    );

    // visits.technician is free text (no FK to profiles) — matched by name,
    // same convention as every other free-text technician match in the app
    // (e.g. resolveTeamLeadOrManager's manager_name match).
    const employeeByName = new Map(employees.map((e) => [e.full_name.trim().toLowerCase(), e]));
    const techGrossByProfile = new Map<
      string,
      {
        ticketsCompleted: number; grossPay: number; twoManJob: number; backTub: number; sealedSystem: number; sealedSystemR600: number;
        /** Completed (redo-excluded) count per repair_type, every configured category — Tech Activity Report's full breakdown. */
        categoryCounts: Record<string, number>;
      }
    >();
    for (const rc of techRepairCounts) {
      const emp = employeeByName.get(rc.technician.trim().toLowerCase());
      if (!emp) continue;
      const rate = techRateFor(rc.repairType, rc.branch || emp.assigned_branch || "");
      const amount = rate * rc.count;
      const prev = techGrossByProfile.get(emp.id) ?? {
        ticketsCompleted: 0, grossPay: 0, twoManJob: 0, backTub: 0, sealedSystem: 0, sealedSystemR600: 0, categoryCounts: {},
      };
      techGrossByProfile.set(emp.id, {
        ticketsCompleted: prev.ticketsCompleted + rc.count,
        grossPay: prev.grossPay + amount,
        twoManJob: prev.twoManJob + (rc.repairType === "2 Man Job" ? amount : 0),
        backTub: prev.backTub + (rc.repairType === "Back Tub" ? amount : 0),
        sealedSystem: prev.sealedSystem + (rc.repairType === "Sealed System" ? amount : 0),
        sealedSystemR600: prev.sealedSystemR600 + (rc.repairType === "Sealed System(R600)" ? amount : 0),
        categoryCounts: { ...prev.categoryCounts, [rc.repairType]: (prev.categoryCounts[rc.repairType] ?? 0) + rc.count },
      });
    }
    // Finance's manual category-count corrections replace the live count for
    // that one category (not add to it) — applied as a second pass so the
    // delta vs. whatever was already accumulated above gets folded into
    // grossPay/ticketsCompleted/the 4 named fields correctly.
    for (const ov of techCategoryOverrides) {
      if (ov.category === "Two Tech") continue; // applied separately below — not part of techGrossByProfile
      const emp = employees.find((e) => e.id === ov.profileId);
      if (!emp) continue;
      const rate = techRateFor(ov.category, emp.assigned_branch || "");
      const prev = techGrossByProfile.get(emp.id) ?? {
        ticketsCompleted: 0, grossPay: 0, twoManJob: 0, backTub: 0, sealedSystem: 0, sealedSystemR600: 0, categoryCounts: {},
      };
      const liveCount = prev.categoryCounts[ov.category] ?? 0;
      const countDelta = ov.count - liveCount;
      const amountDelta = countDelta * rate;
      techGrossByProfile.set(emp.id, {
        ticketsCompleted: prev.ticketsCompleted + countDelta,
        grossPay: prev.grossPay + amountDelta,
        twoManJob: prev.twoManJob + (ov.category === "2 Man Job" ? amountDelta : 0),
        backTub: prev.backTub + (ov.category === "Back Tub" ? amountDelta : 0),
        sealedSystem: prev.sealedSystem + (ov.category === "Sealed System" ? amountDelta : 0),
        sealedSystemR600: prev.sealedSystemR600 + (ov.category === "Sealed System(R600)" ? amountDelta : 0),
        categoryCounts: { ...prev.categoryCounts, [ov.category]: ov.count },
      });
    }

    // Confirmed late ticket completions (see carryoverRepairCounts' own
    // comment) — priced at today's rate and folded into ticketsCompleted/
    // grossPay exactly like any other completed ticket this period (so the
    // flat Completed Tickets rate sees them too), but kept in their own map
    // (not merged into techGrossByProfile.categoryCounts) so techRow below can
    // still show them as distinctly-labeled, per-ticket "(carried over)" lines.
    const techCarryoverByProfile = new Map<string, { count: number; grossPay: number; tickets: TechCarryoverTicket[] }>();
    for (const co of carryoverRepairCounts) {
      const emp = employeeByName.get(co.technician.trim().toLowerCase());
      if (!emp) continue;
      const rate = techRateFor(co.repairType, co.branch || emp.assigned_branch || "");
      const prev = techCarryoverByProfile.get(emp.id) ?? { count: 0, grossPay: 0, tickets: [] };
      techCarryoverByProfile.set(emp.id, {
        count: prev.count + 1,
        grossPay: prev.grossPay + rate,
        tickets: [...prev.tickets, co],
      });
    }

    // "Two Tech" isn't part of techGrossByProfile (no repair_type row backs it),
    // so its override is looked up separately wherever twoTechCount/twoTechPay
    // get computed below.
    const twoTechOverrideByProfile = new Map(
      techCategoryOverrides.filter((o) => o.category === "Two Tech").map((o) => [o.profileId, o.count])
    );

    // Finance's manually entered LDT/Mileage/Training values for this period,
    // times the corresponding rate from TechPayrollSetup (tech_repair_rates
    // rows using "LDT"/"Mileage"/"Training Paid" as the repair_type value —
    // same rate lookup as completed-ticket categories, just not per-branch in
    // practice since these are entered once per technician per period).
    const techManualByProfile = new Map(
      techManualPayItems.map((item) => {
        const emp = employees.find((e) => e.id === item.profileId);
        const branch = emp?.assigned_branch || "";
        const ldtPay = item.ldtCount * techRateFor("LDT", branch);
        const mileagePay = item.mileage * techRateFor("Mileage", branch);
        const trainingPay = item.trainingValue * techRateFor("Training Paid", branch);
        return [item.profileId, { ...item, ldtPay, mileagePay, trainingPay }];
      })
    );

    // "(custom program)" lines from the Tech Activity Report — hand-added by
    // Finance, or auto-created when a Payroll Dispute with a linked period
    // gets approved (see handlePayrollDisputeAction). Summed per technician
    // so it feeds real grossPay below instead of only the modal's own
    // preview total.
    const techCustomTotalByProfile = new Map<string, number>();
    // Same total, minus any line NOT flagged isWageIncludable (migration
    // 0291) — an expense reimbursement, a flat per-diem stipend, or an
    // unrelated cash adjustment (a copay, a withheld deduction) isn't wages,
    // so FLSA's weighted regular-rate calc (techIncludablePay below) has to
    // leave it out even though it still counts toward Total Payment via
    // techCustomTotalByProfile above. This used to be guessed from the label
    // text via regex, which kept missing real deductions phrased differently
    // each time ("Insurance", "Co pay paid in cash", "700 -$250 (6thcharged)
    // = remaining balance") — an explicit, Finance-set flag replaces
    // guessing from text. Redo Reduction defaults to includable (it's a real
    // reduction in earned piece-rate wages, not an unrelated adjustment) —
    // sign alone was never a safe signal for exclusion anyway.
    const techCustomIncludableByProfile = new Map<string, number>();
    // The week-tagged part of the above (migration 0383), per Sunday week —
    // feeds that week's own regular rate (see weeklyOtPremium).
    const techCustomIncludableByProfileWeek = new Map<string, Map<string, number>>();
    // Every line per technician — grouped into the summary columns (bonus,
    // commission, reimbursements, deductions) when rounding gross pay below.
    const techCustomItemsByProfile = new Map<string, TechCustomPayItem[]>();
    for (const item of techCustomPayItemsAll) {
      techCustomItemsByProfile.set(item.profileId, [...(techCustomItemsByProfile.get(item.profileId) ?? []), item]);
      techCustomTotalByProfile.set(item.profileId, (techCustomTotalByProfile.get(item.profileId) ?? 0) + item.value * item.rate);
      if (item.isWageIncludable) {
        techCustomIncludableByProfile.set(item.profileId, (techCustomIncludableByProfile.get(item.profileId) ?? 0) + item.value * item.rate);
        if (item.workWeekStart) {
          const byWeek = techCustomIncludableByProfileWeek.get(item.profileId) ?? new Map<string, number>();
          byWeek.set(item.workWeekStart, (byWeek.get(item.workWeekStart) ?? 0) + item.value * item.rate);
          techCustomIncludableByProfileWeek.set(item.profileId, byWeek);
        }
      }
    }

    // Build payroll rows. salary_entries.hourly_rate is always entered as a
    // plain USD figure (the shared "Add Rate Change" form labels it "$/hr"
    // with no currency conversion of its own — see EmployeePayrollDetailModal.tsx),
    // regardless of the employee's assigned country, so hourlyRateUSD/grossPayUSD
    // are just hourlyRate/grossPay verbatim.
    //
    // Fixed-salary employees (migration 0118) are paid a flat per-cutoff
    // amount (annual / 26, see perCutoffSalary), prorated by paid dates up to ten —
    // hoursWorked/overtimeHours/dutyHours are still computed for attendance
    // visibility, they just don't feed into grossPay for these employees.
    // Technicians (Tech Payroll) take priority over both: hoursWorked/
    // overtimeHours/hourlyRate/dutyHours stay populated from real
    // punches/schedule (informational, shown for reference) but grossPay is
    // their piece-rate total instead.
    // Deactivated accounts never appear as a row here — nothing left to pay
    // or schedule going forward. `employees` itself stays unfiltered so
    // name lookups for THEIR existing historical records (e.g. mileage
    // entries already synced under their profile_id) still resolve a real
    // name elsewhere on this dashboard instead of falling back to "—".
    //
    // .filter().flatMap(), not .map(): a plain TECHNICIAN emits exactly one
    // row (unchanged from before, just now tagged isTechPortion: true).
    // Everyone else emits their normal office row, PLUS a second
    // isTechPortion row if they hold TECHNICIAN as a secondary role AND
    // actually have tech pay to show (skip a noisy $0 row for someone who
    // merely holds the role but did no tech work this period).
    // A deactivated employee is still included when they actually have hours
    // owed for the selected period (hoursMap only ever gets an entry from a
    // real punch or credited PTO in that window — see computeHoursMap above)
    // — e.g. deactivated 9/1 but this period runs 8/27–9/12 and they worked
    // several of those days before being let go. Their pay for that period
    // shouldn't silently vanish just because their account is inactive today;
    // the row is labeled "(Deactivated)" (see EmployeePayrollRow.employee.isActive)
    // so it's still obvious they're no longer active. Same for one with no
    // hours but Tech Activity Report lines this period (deductions, a redo,
    // reimbursements) — those are still their pay, and Reviewed Periods needs
    // their real total.
    const payrollRows: EmployeePayrollRow[] = employees.filter((emp) => emp.isActive || hoursMap.has(emp.id) || techCustomItemsByProfile.has(emp.id)).flatMap((emp) => {
      const comp = latestCompMap.get(emp.id);
      const isFixed = comp?.compensation_type === "fixed";
      const hourlyRate = isFixed ? 0 : comp?.hourly_rate ?? emp.hourly_rate ?? 0;
      const annualSalary = isFixed ? comp?.annual_salary ?? 0 : null;
      const hours = hoursMap.get(emp.id) ?? { regular: 0, overtime: 0 };
      // NOTE: for CSR/Technician-tier roles, computeHoursMap above already
      // splits regular/overtime against a flat 40 hrs/WEEK (not this
      // schedule-derived, whole-period number) — see its own
      // usesFlatWeeklyOvertimeThreshold check. This dutyHours value stays
      // schedule-derived (and 0 for CSR with no configured schedule) since
      // it's an informational whole-period total, not safe to just multiply
      // the weekly 40 out by week count here.
      const dutyHours = dutyHoursByEmployeeId.get(emp.id) ?? 0;
      const workingDays = workingDaysCountByProfile.get(emp.id) ?? 0;

      const includeTech = getsTechPortion(emp);
      const tech = includeTech ? techGrossByProfile.get(emp.id) : undefined;
      const carryover = includeTech ? techCarryoverByProfile.get(emp.id) : undefined;
      const manual = includeTech ? techManualByProfile.get(emp.id) : undefined;
      // "Two Tech" (auto-counted from visits.second_technician) is
      // rate-table-driven and deterministic, same as Mileage/Training, so
      // it folds into Total Net the same way. MCA Bonus and LDT no longer
      // have any editable UI anywhere in the app (their rows were removed
      // from the Tech Activity Report) and are deliberately excluded from
      // every pay total in this function. Custom program lines and OW
      // Incentive are ad-hoc/manual-per-open — those live on the Tech Activity
      // Report modal only and are NOT included here (see TechActivityReportModal.tsx).
      const techBranch = emp.assigned_branch || "";
      // Mileage defaults to the technician's real logged total (Mileage tab,
      // excluding held tickets — see getTechAutoMileageTotals) until Finance
      // has manually entered/edited a value for this specific period, at
      // which point their saved number takes over for good — see
      // handleManualPayBlur, which always re-saves whatever's currently
      // showing for every field, not just the one just edited.
      const effectiveMileage = manual ? manual.mileage : includeTech ? techAutoMileageByProfile.get(emp.id) ?? 0 : 0;
      // Car IQ tab (2026-09-24): once a technician has a Car IQ status on
      // file, their Mileage rate is locked to $0.20/$0.40 regardless of the
      // branch's shared rate — and, unlike the plain branch-rate path below,
      // recomputed fresh every time rather than trusting a stale saved
      // manual.mileagePay, since the whole point of locking it is that
      // Finance shouldn't need to re-touch this technician's mileage line
      // just to pick up a Car IQ status set after their last edit.
      // Rates in effect on the period's first day (migration 0381 — a rate
      // change dated later doesn't re-price this period's start).
      const periodCarIqRates = carIqRatesOn(carIqRateHistory, genStart || todayISO());
      const mileageRateOverride = mileageRateForCarIq(employeeInfoByProfileId.get(emp.id)?.hasCarIq, periodCarIqRates.with, periodCarIqRates.without);
      // A switch date strictly inside the period — the technician's Car IQ
      // status changing, or the company's Car IQ rates changing — means
      // mileageRateOverride's single rate doesn't cover every day of it.
      // Only the very last switch matters here (a second one within the same
      // period is rare enough that flagging the latest and letting Finance
      // sort out the detail manually is enough).
      const hasStatusHistory = carIqHistory.some((e) => e.profileId === emp.id);
      const carIqStatusOn = (date: string) =>
        hasStatusHistory ? carIqEntryEffectiveOn(carIqHistory, emp.id, date)?.hasCarIq ?? null : employeeInfoByProfileId.get(emp.id)?.hasCarIq ?? null;
      const carIqSwitchDates = Array.from(new Set([
        ...carIqSwitchDatesInRange(carIqHistory, emp.id, genStart, genEnd),
        ...carIqRateChangeDatesInRange(carIqRateHistory, genStart, genEnd),
      ])).sort();
      const carIqSwitch = carIqSwitchDates.length === 0 ? null : (() => {
        const switchDate = carIqSwitchDates[carIqSwitchDates.length - 1];
        const dayBefore = addDaysISO(switchDate, -1);
        const ratesBefore = carIqRatesOn(carIqRateHistory, dayBefore);
        const ratesAfter = carIqRatesOn(carIqRateHistory, switchDate);
        const rateBefore = mileageRateForCarIq(carIqStatusOn(dayBefore), ratesBefore.with, ratesBefore.without);
        const rateAfter = mileageRateForCarIq(carIqStatusOn(switchDate), ratesAfter.with, ratesAfter.without);
        if (rateBefore == null || rateAfter == null || rateBefore === rateAfter) return null;
        return { date: switchDate, rateBefore, rateAfter };
      })();
      const effectiveMileagePay =
        mileageRateOverride != null
          ? effectiveMileage * mileageRateOverride
          : manual
          ? manual.mileagePay
          : effectiveMileage * techRateFor("Mileage", techBranch);
      // LDT no longer has any editable UI anywhere in the app (its row was
      // removed from the Tech Activity Report) — manual.ldtPay is dead going
      // forward, deliberately left out of every pay total below so it can't
      // silently keep paying out a stale historical value forever with no
      // way for Finance to see or correct it.
      const manualTotal = effectiveMileagePay + (manual?.trainingPay ?? 0);
      const twoTechCountForEmp = twoTechOverrideByProfile.get(emp.id) ?? techSecondCounts.get(emp.full_name.trim().toLowerCase()) ?? 0;
      const twoTechPay = includeTech ? twoTechCountForEmp * techRateFor("Two Tech", techBranch) : 0;
      // Confirmed late completions count toward Completed Tickets exactly
      // like any other completed ticket this period — they ARE completed
      // tickets, just paid a period late; only their repair-type $ amount
      // (carryover.grossPay, folded into techGrossPay below) and their own
      // labeled line items stay visibly separate from this period's own work.
      // (MCA Bonus no longer has any editable UI anywhere in the app — its
      // row was removed from the Tech Activity Report — so it's deliberately
      // left out of every pay total below, same reasoning as manual.ldtPay above.)
      const ticketsCompletedForEmp = (tech?.ticketsCompleted ?? 0) + (carryover?.count ?? 0);
      // Flat per-ticket rate paid on every completed (redo-excluded) ticket,
      // on top of that ticket's own repair-type rate already in tech.grossPay.
      const completedTicketsPay = includeTech ? ticketsCompletedForEmp * techRateFor("Completed Tickets", techBranch) : 0;
      const customPay = includeTech ? techCustomTotalByProfile.get(emp.id) ?? 0 : 0;
      const customIncludablePay = includeTech ? techCustomIncludableByProfile.get(emp.id) ?? 0 : 0;
      // Technicians are piece-rate by default, but can now ALSO earn hourly
      // pay on top of it once Finance sets a rate for them (same
      // salary_entries hourly_rate office employees use) — a tech with no
      // rate ever set has hourlyRate 0, so this stays $0 and existing
      // behavior is unchanged until Finance actually enters one.
      // Gated to isTechRole(emp) (a PRIMARY technician), not just includeTech
      // — someone who merely holds Technician as a SECONDARY role has no
      // separate field-tech punch system; `hours` here is their normal office
      // attendance, the exact same hours officeGrossPay below already pays
      // them for. Without this gate they'd be paid twice for one shift the
      // moment Finance sets any hourly rate for them, surfacing as an
      // identical-looking "duplicate" row alongside their real office row.
      //
      // The overtime premium can't just be hourlyRate×1.5 once a tech earns
      // piece-rate/incentive pay in the same period — FLSA requires that pay
      // (repair-type pay, carryover, Training, Two Tech, Completed Tickets,
      // and any commission-style custom line) to be folded into the
      // "regular rate" the OT premium is computed from, same as a
      // non-discretionary bonus. Mileage reimbursement (effectiveMileagePay,
      // inside manualTotal) and any custom line labeled as a reimbursement/
      // mileage/allowance/stipend (customIncludablePay excludes those, see
      // techCustomIncludableByProfile) are left out — they're expense
      // reimbursements or flat per-diem stipends, not wages, so they don't
      // factor into the regular rate even though they still count toward
      // Total Payment. Straight time is paid for ALL hours (regular + OT) at
      // the base rate, then OT hours additionally earn the extra 0.5× on the
      // weighted rate — the standard FLSA weighted-average method, not an
      // alternative to it. (LDT and MCA are deliberately excluded — see the
      // comments by manualTotal/ticketsCompletedForEmp above.)
      const techIncludablePay = includeTech && isTechRole(emp)
        ? (tech?.grossPay ?? 0) + (carryover?.grossPay ?? 0) + (manual?.trainingPay ?? 0) + twoTechPay + completedTicketsPay + customIncludablePay
        : 0;
      // Blended per-day, not one flat rate for the whole period — a technician
      // whose hourly rate changed mid-period (salary_entries effective mid-way
      // through genStart..genEnd) gets each day's hours paid at THAT day's
      // rate, same as the Attendance table already shows per day. See
      // blendedDailyPay/hourlyRateOnDate above.
      // Approved paid PTO rows come from computeHoursMap; actual work includes rest days.
      const salaryPaidDates = (dailyHoursByEmployeeId.get(emp.id) ?? [])
        .filter((day) => day.date >= genStart && day.date <= genEnd && day.regular + day.overtime > 0.0005)
        .map((day) => day.date);
      const paidLeaveByDate = new Map((dailyHoursByEmployeeId.get(emp.id) ?? [])
        .filter((day) => day.paidLeave).map((day) => [day.date, day.regular + day.overtime]));
      const guaranteeOnDate = (date: string): SalaryEntry | null => {
        if (!includeTech || isFixed || !fixedIsGuaranteeFor.has(emp.id)) return null;
        let best: SalaryEntry | null = null;
        for (const entry of salaryEntries) {
          if (entry.profile_id !== emp.id || entry.compensation_type !== "fixed" || !entry.annual_salary || entry.effective_date > date) continue;
          if (!best || entry.effective_date > best.effective_date || (entry.effective_date === best.effective_date && entry.created_at > best.created_at)) best = entry;
        }
        return best;
      };
      const techDailyPay = blendedDailyPay(dailyHoursByEmployeeId.get(emp.id), hours, (date) => {
        const leaveHours = paidLeaveByDate.get(date);
        const guarantee = guaranteeOnDate(date);
        if (leaveHours && guarantee?.annual_salary) {
          return perCutoffSalary(guarantee.annual_salary) / 10 / leaveHours;
        }
        return hourlyRateOnDate(emp.id, date, hourlyRate);
      }, hourlyRate);
      const techPaidLeaveHours = !isFixed && includeTech && isTechRole(emp)
        ? [...paidLeaveByDate.values()].reduce((sum, value) => sum + value, 0) : 0;
      const techPaidLeavePay = !isFixed && includeTech && isTechRole(emp)
        ? [...paidLeaveByDate].reduce((sum, [date, leaveHours]) => {
            const guarantee = guaranteeOnDate(date);
            return sum + (guarantee?.annual_salary ? perCutoffSalary(guarantee.annual_salary) / 10
              : leaveHours * hourlyRateOnDate(emp.id, date, hourlyRate));
          }, 0) : 0;
      const techTotalHours = techDailyPay.totalHours;
      const techStraightTimeAllHours = techDailyPay.straightAllHours;
      const techPeriodRegularRate = techTotalHours > 0 ? (techStraightTimeAllHours + techIncludablePay) / techTotalHours : hourlyRate;
      const techHourlyPayStraight = includeTech && isTechRole(emp) ? techStraightTimeAllHours : 0;
      const traineeWindow = trainingWindow(emp.hrTrainingStart, emp.hrFieldStart,
        employeeInfoByProfileId.get(emp.id)?.hireDate, emp.isTrainee);
      const techDailyHours = dailyHoursByEmployeeId.get(emp.id) ?? [];
      // Training days included: overtime during training is still overtime
      // (Vincent Pullens 9/28–10/2: 12.838 OT hrs had been paid flat $7.25).
      const premiumHours = techDailyHours.reduce((sum, day) => sum + day.overtime, 0);
      // FLSA: the regular rate — and so the OT premium — is set per WORKWEEK
      // even on a biweekly payroll, matching the reference workbook's Weekly
      // Calculations tab (see weeklyOtPremium). Without a daily breakdown
      // (no schedule configured) there are no weeks to split, so the old
      // period-wide rate is used.
      const taggedIncludable = techCustomIncludableByProfileWeek.get(emp.id);
      const taggedIncludableTotal = [...(taggedIncludable?.values() ?? [])].reduce((sum, v) => sum + v, 0);
      const techWeeklyOt = includeTech && isTechRole(emp) && techDailyHours.length > 0
        ? weeklyOtPremium(
            techDailyHours,
            (date) => hourlyRateOnDate(emp.id, date, hourlyRate),
            () => true,
            taggedIncludable,
            techIncludablePay - taggedIncludableTotal
          )
        : [];
      const techHourlyPayOtPremium = !(includeTech && isTechRole(emp))
        ? 0
        : techWeeklyOt.length > 0
        ? techWeeklyOt.reduce((sum, w) => sum + w.premium, 0)
        : premiumHours * techPeriodRegularRate * 0.5;
      const techWeightedRegularRate = premiumHours > 0 && techWeeklyOt.length > 0 ? techHourlyPayOtPremium / (premiumHours * 0.5) : techPeriodRegularRate;
      const techHourlyPayCompanyOnly = techHourlyPayStraight + techHourlyPayOtPremium;
      // State mode, worked out here for every hourly technician as payroll
      // loads (lib/stateHourlyMatch.ts — the same code the Tech Activity
      // Report runs). It used to apply only once someone opened that
      // technician's report, which then saved it; until then the row, Send
      // and the payslip stayed at the company rate (Brandon Wilson
      // 11/08–11/21: Missouri $15 days paid at $7.25). When a state minimum
      // is above the company rate, State is required, so it's applied here
      // directly — no saved override needed.
      const autoState = !isFixed && includeTech && isTechRole(emp) && techDailyHours.length > 0
        ? computeStateHourlyMatch({
            days: techDailyHours
              .filter((d) => !d.paidLeave && !d.paidHoliday)
              .map((d) => ({ date: d.date, regular: d.regular, overtime: d.overtime, state: stateByProfileDate.get(`${emp.id}|${d.date}`) })),
            periodStart: genStart,
            periodEnd: genEnd,
            rateOnDate: (date) => hourlyRateOnDate(emp.id, date, hourlyRate),
            hoursWorked: hours.regular,
            overtimeHours: hours.overtime,
            techWeightedRegularRate,
            techIncludablePay,
            techHourlyPayStraight,
            techHourlyPayOtPremium,
            techWeeklyOt,
          })
        : null;
      const autoStateApplies = !!autoState?.stateMatchRequired;
      // A State-mode override (payroll_hourly_ot_overrides, migration 0289,
      // set from the payroll detail step's Compliant/"State" toggle) replaces
      // the flat company-rate figure everywhere pay actually flows — gross
      // pay, Total Payment, CSV export, payslip/Send. techHourlyPayCompanyOnly
      // above stays the un-overridden flat calc, purely for the Tech Activity
      // Report's "Company vs. Applied" comparison.
      //
      // A technician who has since moved to Fixed Salary (isFixed — e.g. a
      // promotion to a salaried Branch Manager role, effective mid-period) is
      // paid the same flat perCutoffSalary officeGrossPay below already uses,
      // not the hourly/piece-rate blend above — hourlyRate is forced to 0 for
      // a fixed comp type (see isFixed above), so techHourlyPayCompanyOnly
      // would otherwise silently collapse toward $0 while any State-mode
      // override saved back when this technician was still hourly stays
      // stuck applying its old (now meaningless) dollar amount on top of it.
      // Fixed Salary always wins here, same as it already does for officeGrossPay.
      //
      // A technician on Fixed Salary gets the HIGHER of the salary or their
      // commission (includable pay), same as Finance's workbook for salaried
      // techs — the salary isn't paid on top of commission. Commission is
      // still paid through its own lines, so this pays the rest of the salary.
      // (With no hourly rate on file their hours can't be priced; add an
      // Hourly rate + keep the Fixed Salary entry for the full workbook check
      // of hours + OT + commission against the salary.)
      const techHourlyPay = isFixed && annualSalary
        ? (isTechRole(emp)
            ? Math.max(fixedSalaryForPaidDates(perCutoffSalary(annualSalary), salaryPaidDates) - techIncludablePay, 0)
            // A secondary-role technician's salary is paid on their office row;
            // the technician row only carries ticket / commission pay — paying
            // perCutoffSalary here too paid the salary twice.
            : 0)
        : autoStateApplies
        ? autoState!.stateHourlyOtTotal
        : hourlyOtOverrides.get(emp.id)?.amount ?? techHourlyPayCompanyOnly;
      // Extra 0.5x bonus for hours actually worked on a recognized company
      // holiday — see holidayPremiumFor above. Paid on top of techHourlyPay
      // regardless of Company/State mode; not part of techIncludablePay/the
      // weighted rate (the reference payroll workbook computes this as its
      // own separate Step 6, independent of the Step 4 weighted-rate calc).
      const techHolidayPremium = includeTech && isTechRole(emp) ? holidayPremiumFor(emp.id, dailyHoursByEmployeeId.get(emp.id), hourlyRate) : 0;
      const techTraineeMatch = includeTech && isTechRole(emp)
        ? traineeDailyMatchFor(
            emp.id,
            dailyHoursByEmployeeId.get(emp.id),
            hourlyRate,
            traineeWindow.start,
            traineeWindow.end,
            techWeightedRegularRate
          )
        : 0;
      // Guaranteed-minimum-salary match: a technician with a Guaranteed
      // Minimum in effect (see latestGuaranteeByProfile) keeps being paid on
      // their hourly rate, with that guarantee as a floor under their hourly +
      // incentive pay. If actual earned
      // compensation this period (Hourly + OT as ACTUALLY applied, plus
      // includable incentive pay) falls short of that salary's per-cutoff
      // equivalent, the shortfall is topped up here.
      //
      // Keyed off techHourlyPayCompanyOnly, NOT techHourlyPay — company policy
      // (2026-09-23) treats the state minimum-wage floor match as separate
      // money that doesn't count toward satisfying the salary guarantee: the
      // guarantee is a promise of at least $X in company-rate wages +
      // incentive pay, independent of which state a technician happened to
      // work in that period. The floor match is still paid in full — via
      // techHourlyPay itself once State mode is applied — this only changes
      // what the guarantee is SIZED against, not what actually gets paid for
      // the floor match. (Previously this was keyed off techHourlyPay so the
      // state match would count toward the guarantee — reversed per direct
      // instruction; see Matthew Nichols, where a $199.88 state-floor match
      // was decided to stack on top of the guarantee rather than closing it.)
      const guaranteedAnnualSalary = includeTech && !isFixed
        ? latestGuaranteeByProfile.get(emp.id)?.annual_salary ?? null
        : null;
      // techHolidayPremium is folded in too, for the same double-counting
      // reason as techHourlyPayCompanyOnly above — see Daven Hodge, where the
      // reference workbook's own AN9 ("Corrected Wages Before Match") already
      // folds its Holiday Premium into the earned baseline before sizing the
      // match. Leaving it out here sized the guarantee as if that $51.40
      // hadn't been earned yet, then techGrossPay below added it again on top
      // of the already-topped-up target — a flat overpayment equal to the
      // holiday premium any time the guarantee triggers for a technician who
      // also worked a recognized holiday.
      // Straight wage + OT premium + commission (includable) + holiday premium
      // all count toward the guaranteed salary — Finance's payroll workbook
      // ("Earnings before reimbursements", confirmed 2026-10-16 on Daven Hodge:
      // $2,574.41 vs $4,615.38). Reimbursements are paid on top.
      const techEarnedBeforeReimbursements = techHourlyPayCompanyOnly + techIncludablePay + techHolidayPremium;
      const guaranteePaidDates = [...new Set(salaryPaidDates)].sort().filter((date) => guaranteeOnDate(date)).slice(0, 10);
      const techGuaranteedSalaryTarget = guaranteePaidDates.reduce((sum, date) =>
        sum + perCutoffSalary(guaranteeOnDate(date)!.annual_salary!) / 10, 0);
      const techGuaranteedSalaryMatch = guaranteedAnnualSalary
        ? Math.max(techGuaranteedSalaryTarget - techEarnedBeforeReimbursements, 0)
        : 0;
      // Gated on includeTech, not on `tech` — a technician with zero
      // completed tickets this period (so techGrossByProfile has no entry
      // for them) can still have real pay owed via manual LDT/Mileage/
      // Training, a custom line, or an approved Payroll Dispute; the old
      // `tech ? ... : 0` gate silently dropped all of that to $0 for them.
      const techGrossPayExact = includeTech
        ? (tech?.grossPay ?? 0) + (carryover?.grossPay ?? 0) + manualTotal + twoTechPay + completedTicketsPay + customPay + techHourlyPay + techGuaranteedSalaryMatch + techHolidayPremium + techTraineeMatch
        : 0;
      // Rounded like Finance's summary and the Tech Activity Report's Total
      // Payment (payRounding.ts): each column to the cent, then added up.
      // Regular $ = regular hours at the company rate (+ the state regular
      // match when State mode is applied — saved with the override, migration
      // 0400) + trainee/holiday top-ups; OT $ = the rest of the hourly pay;
      // Commission is whatever's left after the other columns.
      const stateOverride = hourlyOtOverrides.get(emp.id);
      const stateApplied = !isFixed && (autoStateApplies || !!stateOverride) && Math.abs(techHourlyPay - techHourlyPayCompanyOnly) > 0.005;
      const techRegularHourly = !isTechRole(emp)
        ? techHourlyPay
        : isFixed
        ? techHourlyPay
        : stateApplied
        ? (autoStateApplies ? autoState!.stateRegularShare : stateOverride!.regularAmount ?? techDailyPay.regularPay)
        : techDailyPay.regularPay;
      const customColumns = groupCustomPayLines(includeTech ? techCustomItemsByProfile.get(emp.id) ?? [] : []);
      const regularColumn = techRegularHourly - techPaidLeavePay + techTraineeMatch + techHolidayPremium;
      const otColumn = isFixed ? 0 : techHourlyPay - techRegularHourly;
      const reimbursementColumn = effectiveMileagePay + customColumns.reimbursement;
      // Finance's summary columns, live — also what Reviewed Periods compares
      // its saved row against (techSummary).
      const techSummary: PayrollReviewAmounts = {
        regularPay: regularColumn,
        otPay: otColumn,
        bonus: customColumns.bonus,
        commission:
          techGrossPayExact - regularColumn - otColumn - customColumns.bonus - reimbursementColumn +
          customColumns.deduction + customColumns.pretaxInsurance - techGuaranteedSalaryMatch - techPaidLeavePay,
        ptoPay: techPaidLeavePay,
        deduction: customColumns.deduction,
        mileageOtherReimb: reimbursementColumn,
        pretaxInsurance: customColumns.pretaxInsurance,
        salaryMatch: techGuaranteedSalaryMatch,
      };
      const techGrossPay = includeTech ? centsSummaryTotal(techSummary) : 0;

      const techRow: EmployeePayrollRow | null =
        includeTech && (isTechRole(emp) || techGrossPay > 0)
          ? {
              employee: emp,
              compensationType: isFixed ? "fixed" : "hourly",
              hourlyRate,
              hourlyRateUSD: hourlyRate,
              annualSalary,
              hoursWorked: hours.regular,
              overtimeHours: hours.overtime,
              ticketsCompleted: ticketsCompletedForEmp,
              ticketsAssigned: techAssignedCounts.get(emp.full_name.trim().toLowerCase()) ?? 0,
              techCategoryPay: {
                twoManJob: tech?.twoManJob ?? 0,
                backTub: tech?.backTub ?? 0,
                sealedSystem: tech?.sealedSystem ?? 0,
                sealedSystemR600: tech?.sealedSystemR600 ?? 0,
              },
              techCategoryCounts: tech?.categoryCounts ?? {},
              techCarryover: carryover?.tickets ?? [],
              workingDays,
              twoTechCount: twoTechCountForEmp,
              techManual: {
                ldtCount: manual?.ldtCount ?? 0,
                ldtPay: manual?.ldtPay ?? 0,
                mileage: effectiveMileage,
                mileagePay: effectiveMileagePay,
                trainingValue: manual?.trainingValue ?? 0,
                trainingPay: manual?.trainingPay ?? 0,
                owIncentivePct: manual?.owIncentivePct ?? 0,
              },
              mileageRateOverride,
              carIqSwitch,
              techHourlyPay,
              techHourlyPayCompanyOnly,
              techHourlyPayStraight,
              techHourlyPayOtPremium,
              techWeightedRegularRate,
              techWeeklyOt,
              techGuaranteedSalaryTarget,
              techGuaranteedPaidDays: guaranteedAnnualSalary ? guaranteePaidDates.length : undefined,
              techGuaranteedWorkedDays: guaranteedAnnualSalary
                ? guaranteePaidDates.filter((date) => workingDatesByProfile.get(emp.id)?.has(date)).length : undefined,
              techPaidLeavePay,
              techPaidLeaveHours,
              techGuaranteedSalaryMatch,
              techHolidayPremium,
              techTraineeMatch,
              techIncludablePay,
              dutyHours,
              grossPay: techGrossPay,
              grossPayUSD: techGrossPay,
              isTechPortion: true,
              techSummary,
              techWeeklySource: {
                days: techDailyHours.map((day) => {
                  const state = stateByProfileDate.get(`${emp.id}|${day.date}`) ?? "";
                  const rate = hourlyRateOnDate(emp.id, day.date, hourlyRate);
                  const guarantee = guaranteeOnDate(day.date);
                  return { ...day, rate, state, stateFloor: stateMinWageOn(state, day.date),
                    ptoPay: day.paidLeave ? (guarantee?.annual_salary ? perCutoffSalary(guarantee.annual_salary) / 10 : (day.regular + day.overtime) * rate) : 0 };
                }),
                items: techCustomItemsByProfile.get(emp.id) ?? [],
                commission: techSummary.commission,
                bonus: techSummary.bonus,
                baseMileage: effectiveMileage,
                baseMileagePay: effectiveMileagePay,
                weeklyOt: techWeeklyOt,
              },
            }
          : null;

      // A plain TECHNICIAN-primary employee's whole pay IS the tech row — no
      // separate office row, same as before this change.
      if (isTechRole(emp)) return techRow ? [techRow] : [];

      // Same per-day rate blending as techDailyPay above — an office employee's
      // mid-period raise now pays each day at that day's own rate instead of
      // one flat rate (whichever was latest as of genEnd) for the whole period.
      const officeDailyPay = blendedDailyPay(dailyHoursByEmployeeId.get(emp.id), hours, (date) => hourlyRateOnDate(emp.id, date, hourlyRate), hourlyRate);
      // Regular hours at the rate, OT (over 40 hrs/week) at 1.5× — everyone,
      // US and PH, every role (policy 2026-10-22; PH used to be straight pay
      // for every hour). Rounded to the cent here (Regular $ and OT $ separately),
      // so the payroll line's gross, any % tax and the net all start from the
      // same cent figure the table shows (Angelo Mendoza 9/27–10/10: net was
      // worked out from $474.4069, giving $534.42 against $474.41 + $60.00).
      // Daily records include eligible paid PTO; count each paid date once, up to ten.
      const workedDays = (dailyHoursByEmployeeId.get(emp.id) ?? []).filter((d) => (!genStart || d.date >= genStart) && (!genEnd || d.date <= genEnd) && (d.regular + d.overtime > 0.0005 || !!d.paidHoliday));
      // Preserve hourly earnings when compensation changes within the cutoff.
      const mixedFixed = mixedPeriodFixedPay(
        genStart,
        genEnd,
        (date) => {
          const se = salaryEntryOnDate(emp.id, date);
          return se ? { type: se.compensation_type === "fixed" ? "fixed" : "hourly", annualSalary: se.annual_salary ?? null } : null;
        },
        emp.country === "PH",
        workedDays.map((d) => d.date)
      );
      const mixedPay = mixedFixed
        ? {
            ...mixedFixed,
            hourlyHours: workedDays.filter((d) => salaryEntryOnDate(emp.id, d.date)?.compensation_type !== "fixed").reduce((s, d) => s + d.regular + d.overtime, 0),
            hourlyPay: cents(cents(officeDailyPay.regularPay) + cents(officeDailyPay.overtimePayAt1_5x)),
          }
        : undefined;
      const fullCutoffSalary = isFixed && annualSalary ? perCutoffSalary(annualSalary, emp.country === "PH") : 0;
      // Keep inactive staff with no work in this period out of the payroll.
      const officeGrossPay = !emp.isActive && workedDays.length === 0
        ? 0
        : mixedPay
        ? cents(mixedPay.hourlyPay + mixedPay.fixedPay)
        : isFixed && annualSalary
        ? cents(fixedSalaryForPaidDates(fullCutoffSalary, workedDays.map((d) => d.date)))
        : cents(cents(officeDailyPay.regularPay) + cents(officeDailyPay.overtimePayAt1_5x));
      const officeRow: EmployeePayrollRow = {
        employee: emp,
        compensationType: isFixed ? "fixed" : "hourly",
        hourlyRate,
        hourlyRateUSD: hourlyRate,
        annualSalary,
        hoursWorked: hours.regular,
        overtimeHours: hours.overtime,
        ticketsCompleted: 0,
        ticketsAssigned: 0,
        techCategoryPay: { twoManJob: 0, backTub: 0, sealedSystem: 0, sealedSystemR600: 0 },
        techCategoryCounts: {},
        techCarryover: [],
        workingDays,
        twoTechCount: 0,
        techManual: { ldtCount: 0, ldtPay: 0, mileage: 0, mileagePay: 0, trainingValue: 0, trainingPay: 0, owIncentivePct: 0 },
        mileageRateOverride: null,
        carIqSwitch: null,
        techHourlyPay: 0,
        techHourlyPayCompanyOnly: 0,
        techHourlyPayStraight: 0,
        techHourlyPayOtPremium: 0,
        techWeightedRegularRate: hourlyRate,
        techWeeklyOt: [],
        techGuaranteedSalaryTarget: 0,
        techGuaranteedSalaryMatch: 0,
        techHolidayPremium: 0,
        techTraineeMatch: 0,
        techIncludablePay: 0,
        dutyHours,
        grossPay: officeGrossPay,
        grossPayUSD: officeGrossPay,
        isTechPortion: false,
        ...(isFixed ? { fixedPaidDays: Math.min(new Set(workedDays.map((d) => d.date)).size, 10) } : {}),
        ...(mixedPay ? { mixedPay } : {}),
      };
      return techRow ? [officeRow, techRow] : [officeRow];
    })
      // A deactivated employee shows only when they actually worked or earned
      // something in the selected period — real hours or pay. hoursMap also
      // gets an entry from a punch worth 0 hours (a clock-in with no clock-out,
      // an unpaid PTO day, a trainee clock-in still awaiting approval), which
      // kept people like Nikkie Agacer on 10/11–10/24 at 0.000 hrs / $0.00.
      .filter((r) => r.employee.isActive || r.hoursWorked + r.overtimeHours > 0.0005 || Math.abs(r.grossPayUSD) >= 0.005);
    return {
      hasHourlyEntry, fixedIsGuaranteeFor, rateEntries, latestCompMap, latestGuaranteeByProfile, dutyHoursByEmployeeId, hoursMap, dailyHoursByEmployeeId, salaryEntriesByProfile, hourlyRateOnDate, holidayDateSet, HOLIDAY_PREMIUM_MULTIPLIER, holidayPremiumFor, TRAINEE_DAILY_MATCH_TARGET, traineeDailyMatchFor, isTechRole, adjustmentsEnabledFor, adjustmentsFor, hasSecondaryTechRole, getsTechPortion, techRateFor, workingDatesByProfile, workingDaysCountByProfile, employeeByName, techGrossByProfile, techCarryoverByProfile, twoTechOverrideByProfile, techManualByProfile, techCustomTotalByProfile, techCustomIncludableByProfile, techCustomIncludableByProfileWeek, techCustomItemsByProfile, payrollRows,
    };
  }, [
    // Every input that affects pay (react-hooks/exhaustive-deps keeps this complete).
    genStart, genEnd, employees, timecardEntries, weekSeedTimecardEntries, ptoRequests, salaryEntries,
    companyHolidays, hourlyOtOverrides, adjustmentsByProfile, employeeInfoByProfileId,
    techRepairRates, techRepairCounts, techCategoryOverrides, carryoverRepairCounts, techAssignedCounts,
    techSecondCounts, techManualPayItems, techCustomPayItemsAll, techAutoMileageByProfile,
    carIqHistory, carIqRateHistory,
  ]);
  const {
    hasHourlyEntry, fixedIsGuaranteeFor, rateEntries, latestCompMap, latestGuaranteeByProfile, dutyHoursByEmployeeId, hoursMap, dailyHoursByEmployeeId, salaryEntriesByProfile, hourlyRateOnDate, holidayDateSet, HOLIDAY_PREMIUM_MULTIPLIER, holidayPremiumFor, TRAINEE_DAILY_MATCH_TARGET, traineeDailyMatchFor, isTechRole, adjustmentsEnabledFor, adjustmentsFor, hasSecondaryTechRole, getsTechPortion, techRateFor, workingDatesByProfile, workingDaysCountByProfile, employeeByName, techGrossByProfile, techCarryoverByProfile, twoTechOverrideByProfile, techManualByProfile, techCustomTotalByProfile, techCustomIncludableByProfile, techCustomIncludableByProfileWeek, techCustomItemsByProfile, payrollRows,
  } = payrollCalc;

  const usRows = payrollRows.filter((r) => r.employee.country === "US");
  const phRows = payrollRows.filter((r) => r.employee.country === "PH");
  // A plain technician-tier employee's only row IS their tech row (no
  // separate office row exists for them — see the flatMap above), but it
  // still needs to show on Office Payroll too so Finance has a natural
  // place to check their attendance and set/edit their hourly rate — same
  // detail modal, same underlying row (isTechRole(...) check, not
  // isTechPortion, so this doesn't pull in someone else's secondary-role
  // tech portion, which already has its own separate office row here).
  // Gross Pay shown there is their real total (piece-rate + hourly), same
  // number as on the Tech Payroll tab — displayed in both places, paid
  // once (payroll generation reads the underlying deduped row, not these
  // view-only lists).
  const usOfficeRows = usRows.filter((r) => !r.isTechPortion || isTechRole(r.employee));

  // Employees who never draw a salary through this system (e.g. the owner)
  // — kept out of generation, the missing-clock-out gate, and the export,
  // but still shown (with an unchecked box) in the table above.
  const includedPayrollRows = payrollRows.filter((r) => !r.employee.payrollExcluded);
  const includedUsRows = usRows.filter((r) => !r.employee.payrollExcluded);
  const includedPhRows = phRows.filter((r) => !r.employee.payrollExcluded);

  // Generate Payroll only ever acts on whichever nation tab (US/PH Payroll
  // toggle) is currently selected — clicking it while on PH Payroll must
  // never touch US employees, and vice versa. nationPayrollRows (unfiltered
  // by exclusion) is used to scope which existing line items get cleared
  // on a regenerate; nationIncludedPayrollRows is what actually gets
  // (re)inserted.
  const nationPayrollRows = effectiveCurrency === "USD" ? usRows : phRows;
  const nationIncludedPayrollRows = effectiveCurrency === "USD" ? includedUsRows : includedPhRows;

  // grossPayUSD is already plain USD (see payrollRows above) — no conversion here.
  const totalUSPayroll = usRows.reduce((s, r) => s + r.grossPayUSD, 0);
  const totalPHPayroll = phRows.reduce((s, r) => s + r.grossPayUSD, 0);
  // Scoped version for the Office Payroll tab's own summary card —
  // totalUSPayroll above stays the combined US figure for the Overview tab.
  const totalUSOfficePayroll = usOfficeRows.reduce((s, r) => s + r.grossPayUSD, 0);
  const totalPayrollUSD = totalUSPayroll + totalPHPayroll;
  const avgPayPerEmployee =
    payrollRows.length > 0 ? totalPayrollUSD / payrollRows.length : 0;

  // Whether the picked genStart/genEnd exactly match an already-generated
  // run that already has line items for the currently selected nation — if
  // so, clicking Generate recomputes that nation's line items in place
  // instead of creating a new run (see generatePayroll's existingRun
  // check). Nation-aware so generating PH for the first time doesn't show
  // "Regenerate" just because US was already generated for this period.
  const matchesExistingRun = (() => {
    const run = payrollRuns.find((r) => r.period_start === genStart && r.period_end === genEnd);
    if (!run) return false;
    const nationIds = new Set(nationPayrollRows.map((r) => r.employee.id));
    return payrollLineItems.some((li) => li.payroll_run_id === run.id && nationIds.has(li.profile_id));
  })();

  // Activity Logs tab filters — same shape as HrActivityLogPanel.tsx's,
  // just filtered client-side over the already-loaded accountingActivityLog
  // (getModuleActivityLog has no server-side date-range param to push
  // from/to down to, unlike hrActivityLog.ts's getActivityLog).
  const activityLogActionOptions = useMemo(
    // Logged actions plus every footprint type (0472), so they're filterable
    // before the first one is recorded.
    () => Array.from(new Set([
      ...accountingActivityLog.map((e) => e.action),
      ...Object.keys(MODULE_ACTIVITY_ACTION_LABELS).filter((a) => /_(added|changed|removed)$/.test(a)),
    ])).sort((a, b) => moduleActivityActionLabel(a).localeCompare(moduleActivityActionLabel(b))),
    [accountingActivityLog]
  );
  const activityLogActorOptions = useMemo(
    () => Array.from(new Set(accountingActivityLog.map((e) => e.actorName).filter((n): n is string => !!n))).sort(),
    [accountingActivityLog]
  );
  const activityLogFiltered = useMemo(() => {
    const q = activityLogSearch.trim().toLowerCase();
    const fromTs = activityLogFrom ? `${activityLogFrom}T00:00:00` : null;
    const toTs = activityLogTo ? `${activityLogTo}T23:59:59` : null;
    return accountingActivityLog.filter((e) => {
      if (activityLogActionFilter && e.action !== activityLogActionFilter) return false;
      if (activityLogActorFilter && e.actorName !== activityLogActorFilter) return false;
      if (fromTs && e.createdAt < fromTs) return false;
      if (toTs && e.createdAt > toTs) return false;
      if (q && !(e.actorName ?? "").toLowerCase().includes(q) && !(e.targetLabel ?? "").toLowerCase().includes(q) && !moduleActivityActionLabel(e.action).toLowerCase().includes(q)) return false;
      return true;
    });
  }, [accountingActivityLog, activityLogSearch, activityLogActionFilter, activityLogActorFilter, activityLogFrom, activityLogTo]);

  // ── Toggle "include in payroll" per employee ─────────────────────────────────
  // Persisted on the profile (not just this session) since it's a standing
  // fact about the person (e.g. the owner never draws a salary here), not a
  // one-off pick for a single run.
  // Nobody can change payroll_excluded on their OWN profile (0225's
  // self-edit guard), so the viewer's own row is skipped/disabled here. A
  // failure only shows a toast and reverts that row — it used to go through
  // setError, which replaced the whole dashboard with "Error loading data".
  const handleTogglePayrollExcluded = async (employeeId: string, excluded: boolean) => {
    setEmployees((prev) => prev.map((e) => (e.id === employeeId ? { ...e, payrollExcluded: excluded } : e)));
    const { error } = await supabase.from("profiles").update({ payroll_excluded: excluded }).eq("id", employeeId);
    if (error) {
      const name = employees.find((e) => e.id === employeeId)?.full_name || "this employee";
      toast.error(`Couldn't update payroll inclusion for ${name}: ${error.message}`);
      setEmployees((prev) => prev.map((e) => (e.id === employeeId ? { ...e, payrollExcluded: !excluded } : e)));
    }
  };

  // ── Tech Payroll: manually entered LDT/Mileage/Training values ─────────────────
  const [savingManualKey, setSavingManualKey] = useState<string | null>(null);
  const handleManualPayBlur = async (
    row: EmployeePayrollRow,
    field: "ldtCount" | "mileage" | "trainingValue" | "owIncentivePct",
    value: string
  ) => {
    const num = Number(value) || 0;
    if (num === row.techManual[field]) return;
    const key = `${row.employee.id}:${field}`;
    setSavingManualKey(key);
    // trainingValue feeds techIncludablePay/techWeightedRegularRate (see
    // that computation's own comment) — counted in periodDataLoading, same
    // reasoning as refreshTechCustomPayItems above, so a State-mode
    // auto-refresh doesn't fire off the stale pre-edit weighted rate.
    beginPeriodLoad();
    try {
      await upsertTechManualPayItem({
        profileId: row.employee.id,
        periodStart: genStart,
        periodEnd: genEnd,
        ldtCount: field === "ldtCount" ? num : row.techManual.ldtCount,
        mileage: field === "mileage" ? num : row.techManual.mileage,
        trainingValue: field === "trainingValue" ? num : row.techManual.trainingValue,
        owIncentivePct: field === "owIncentivePct" ? num : row.techManual.owIncentivePct,
      });
      setTechManualPayItems(await getTechManualPayItems(genStart, genEnd));
    } catch (err) {
      alert(`Failed to save: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setSavingManualKey(null);
      endPeriodLoad();
    }
  };

  // Tech Activity Report's editable Value cells (repair-type categories +
  // Two Tech) — saves a correction to the live auto-counted value. Targeted
  // refetch only, same reasoning as refreshTechRepairRates: fetchData()
  // would unmount/remount the whole dashboard (including the open modal)
  // behind a full-page spinner on every edit.
  const [savingCategoryOverrideKey, setSavingCategoryOverrideKey] = useState<string | null>(null);
  const handleCategoryOverrideBlur = async (profileId: string, category: string, value: string) => {
    const count = Number(value) || 0;
    const key = `${profileId}:${category}`;
    setSavingCategoryOverrideKey(key);
    // Category counts feed tech.grossPay -> techIncludablePay/
    // techWeightedRegularRate — same periodDataLoading reasoning as
    // refreshTechCustomPayItems/handleManualPayBlur above.
    beginPeriodLoad();
    try {
      await upsertTechCategoryOverride(profileId, genStart, genEnd, category, count);
      setTechCategoryOverrides(await getTechCategoryOverrides(genStart, genEnd));
    } catch (err) {
      alert(`Failed to save: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setSavingCategoryOverrideKey(null);
      endPeriodLoad();
    }
  };

  const [deletingManualId, setDeletingManualId] = useState<string | null>(null);
  const handleDeleteManualPay = async (row: EmployeePayrollRow) => {
    if (!confirm(`Clear ${row.employee.full_name}'s LDT/Mileage/Training entries for this period? This can't be undone.`)) return;
    setDeletingManualId(row.employee.id);
    try {
      await deleteTechManualPayItem(row.employee.id, genStart, genEnd);
      setTechManualPayItems((prev) => prev.filter((i) => i.profileId !== row.employee.id));
    } catch (err) {
      alert(`Failed to clear: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setDeletingManualId(null);
    }
  };

  // ── Generate Payroll ─────────────────────────────────────────────────────────
  // Finance picks the period via genStart/genEnd (the date inputs on the
  // Payroll tab) rather than an auto-computed range. If the picked dates
  // exactly match an existing run, this recomputes the TICKED employees'
  // line items in that run in place (what "Regenerate" used to do) instead
  // of creating a duplicate — so a rate fix or corrected timecard can be
  // re-applied to the same payslip just by re-picking its dates and
  // generating again.
  //
  // Only the ticked employees are touched — everyone else's saved payslip in
  // the run is always kept, with no option to remove it from here.
  // Regenerating used to clear every employee of the nation and save only
  // the ticked ones, so fixing one or two people wiped the rest (9/27–10/10:
  // 72 PH payslips down to 2 on 10/16; then a "Remove them from this run"
  // choice took the last 2 PH CSRs on 10/21 while regenerating only Angelo
  // Mendoza).
  const generatePayroll = async () => {
    // Only the ticked employees the table's filters / search currently show
    // (generationRows below) — anyone the filters hide counts as unticked for
    // this generate, without changing their saved tick.
    const rowsToGenerate = generationRows;
    if (rowsToGenerate.length === 0) return;
    if (!genStart || !genEnd || genStart > genEnd) {
      toast.error("Pick a valid start and end date before generating payroll.");
      return;
    }
    const runForDates = payrollRuns.find((r) => r.period_start === genStart && r.period_end === genEnd);
    const includedIds = new Set(rowsToGenerate.map((r) => r.employee.id));
    // This nation's employees not being generated (unticked, or hidden by the filters) who already have a saved payslip in that run — kept as-is.
    const untickedSaved = runForDates
      ? nationPayrollRows.filter((r) => !includedIds.has(r.employee.id) && payrollLineItems.some((li) => li.payroll_run_id === runForDates.id && li.profile_id === r.employee.id))
      : [];
    setGenerating(true);
    try {
      // Timecard completeness (missing clock-outs, pending time corrections)
      // is no longer a pre-generate gate here — per-employee review (the
      // "Mark Reviewed"/Done wizard, payroll_review_marks) is the real check
      // now, surfaced after generating below, not before it.
      const existingRun = payrollRuns.find((r) => r.period_start === genStart && r.period_end === genEnd);
      // Whether THIS nation already has line items in that run — distinct
      // from existingRun itself, since a run can already exist for the
      // period from the other nation's tab while this one is still a
      // first-time generate (see matchesExistingRun above).
      const nationHasExistingLineItems = existingRun
        ? payrollLineItems.some((li) => li.payroll_run_id === existingRun.id && nationPayrollRows.some((r) => r.employee.id === li.profile_id))
        : false;
      // Overlapping ranges across different runs are allowed for now — no
      // block here even though that means the same day's hours could get
      // paid out under two separate runs if Finance picks overlapping dates.

      let runId: string;
      if (existingRun) {
        runId = existingRun.id;
        // Only the ticked employees' line items are replaced — everyone
        // else's saved payslip in the run (unticked people of this nation,
        // and the other nation's, generated from its own tab) is kept.
        const { error: deleteErr } = await supabase
          .from("payroll_line_items")
          .delete()
          .eq("payroll_run_id", runId)
          .in("profile_id", [...includedIds]);
        if (deleteErr) throw new Error(deleteErr.message);
        await supabase.from("payroll_runs").update({ generated_at: new Date().toISOString() }).eq("id", runId);
      } else {
        const { data: runData, error: runErr } = await supabase
          .from("payroll_runs")
          .insert({
            period_start: genStart,
            period_end: genEnd,
            status: "generated",
            generated_at: new Date().toISOString(),
          })
          .select("id")
          .single();
        if (runErr) throw new Error(runErr.message);
        runId = (runData as { id: string }).id;
      }

      // Build line items — always USD (hourlyRateUSD/grossPayUSD are
      // already exchange-rate-converted for PH rows), so every run this
      // dashboard generates reads in one currency, no ₱ anywhere. Only the
      // currently selected nation, and only its included (non-excluded)
      // employees, ever get a line item here.
      //
      // Fixed-salary employees have no regular/overtime split — their whole
      // per-cutoff amount (grossPayUSD) goes in as regular_pay, with 0
      // overtime, matching this session's "no overtime for fixed salary"
      // decision.
      const lineItems = rowsToGenerate.map((r) => ({
        payroll_run_id: runId,
        profile_id: r.employee.id,
        hours_worked: r.hoursWorked,
        overtime_hours: r.overtimeHours,
        hourly_rate: r.hourlyRateUSD,
        regular_pay: r.compensationType === "fixed" ? r.grossPayUSD : r.hoursWorked * r.hourlyRateUSD,
        // OT at 1.5× for everyone, PH included (since 2026-10-22).
        overtime_pay: r.compensationType === "fixed" ? 0 : r.overtimeHours * r.hourlyRateUSD * 1.5,
        gross_pay: r.grossPayUSD,
        // Reimbursements / deductions (migration 0393): net = gross + reimbursements − deductions;
        // the lines themselves go in breakdown.adjustments for the payslip.
        ...(() => {
          // Tax lines are worked out from this gross (gross × percent).
          const lines = resolveAdjustmentLines(adjustmentsFor(r.employee, r.isTechPortion), r.grossPayUSD);
          const sums = sumPayrollAdjustments(lines);
          return {
            deductions: Math.round((sums.deductions + sums.tax) * 100) / 100,
            net_pay: Math.round((r.grossPayUSD + sums.net) * 100) / 100,
            ...(lines.length ? { breakdown: { adjustments: lines.map((l) => ({ kind: l.kind, description: l.description, amount: l.amount, percent: l.percent ?? null })) } } : {}),
          };
        })(),
        currency: "USD",
        compensation_type: r.compensationType,
        annual_salary: r.compensationType === "fixed" ? r.annualSalary : null,
      }));

      const { error: lineErr } = await supabase.from("payroll_line_items").insert(lineItems);
      if (lineErr) throw new Error(lineErr.message);

      // Every carried-over late ticket completion just paid out as part of
      // this run — stamp it consumed so it's never picked up by a future
      // run's carryoverRepairCounts fetch. Not gated on nationHasExistingLineItems:
      // a regenerate re-pays the same technicians, so re-stamping (already
      // consumed) is a harmless no-op.
      const consumedCarryoverIds = rowsToGenerate.flatMap((r) => r.techCarryover.map((c) => c.lateTicketCompletionId));
      if (consumedCarryoverIds.length > 0) {
        markCarryoversConsumed(consumedCarryoverIds, runId)
          .then(refreshCarryoverRepairCounts)
          .catch((err) => console.error("Failed to mark carryovers consumed:", err));
      }

      const nationTotalUSD = rowsToGenerate.reduce((s, r) => s + r.grossPayUSD, 0);
      const nationLabel = effectiveCurrency === "USD" ? "US" : "PH";

      // Insert audit log entry
      await supabase.from("payroll_audit_log").insert({
        action: nationHasExistingLineItems ? "edit" : "generate",
        employee_name: "All Employees",
        details: `${nationHasExistingLineItems ? "Regenerated" : "Generated"} ${nationLabel} payroll for ${genStart} – ${genEnd}. ${rowsToGenerate.length} employees. Total: $${nationTotalUSD.toFixed(2)}${untickedSaved.length ? `. Kept ${untickedSaved.length} other employees' saved payslips (unticked or filtered out)` : ""}`,
        amount: Math.round(nationTotalUSD * 100) / 100,
      });
      void logModuleActivity({
        module: "accounting",
        actorName: displayName || email || "Admin",
        action: existingRun ? "payroll_run_regenerated" : "payroll_run_generated",
        targetLabel: `${genStart} – ${genEnd}`,
        // What was actually saved: this nation's ticked employees and their
        // total. Used to be every row on the page (both nations, ticked or
        // not) — 9/27–10/10 logged "215 employees" for a 100-person US run.
        details: { nation: nationLabel, employees: rowsToGenerate.length, totalUSD: Math.round(nationTotalUSD * 100) / 100, ...(untickedSaved.length ? { keptOthers: untickedSaved.length } : {}) },
      });

      // Generating no longer notifies or exposes anything to the employee —
      // the self-service "My Payroll" tab only shows a payslip once Finance
      // has actually clicked Send for that employee (gated on the same
      // payslip_sent log entry sentMarks reads, see getMyPayslips). The
      // "Payslip is Ready"/"Payslip Updated" notification moved to
      // handleSendPayslip/handleSendAllPayslips below, right where sending
      // actually happens now.

      await fetchData();

      // Review-completeness summary — non-blocking (payroll already
      // generated above regardless) and never the page-level error state,
      // which would take over the whole screen for what's just a heads-up.
      // Always shown, split first by Technician vs Office (different pay
      // models, reviewed via different wizards), then by reviewed status
      // within each — Finance decides whether to send the reviewed group
      // now or cancel and go review the rest first.
      const techRows = rowsToGenerate.filter((r) => isTechRole(r.employee));
      const officeRows = rowsToGenerate.filter((r) => !isTechRole(r.employee));
      setSendAllPrompt({
        nationLabel,
        technician: {
          reviewed: techRows.filter((r) => reviewMarks.has(r.employee.id)),
          notReviewed: techRows.filter((r) => !reviewMarks.has(r.employee.id)),
        },
        office: {
          reviewed: officeRows.filter((r) => reviewMarks.has(r.employee.id)),
          notReviewed: officeRows.filter((r) => !reviewMarks.has(r.employee.id)),
        },
      });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to generate payroll");
    } finally {
      setGenerating(false);
    }
  };

  // ── Export: Payroll by Nation & Department (Reports tab) ───────────────────
  // One sheet per nation (US, PH), each grouped by department with subtotals —
  // covers the same current period (genStart–genEnd) shown live on the
  // Payroll tab, just split the way Finance needs it for reconciliation.
  const exportNationDepartmentReport = () => {
    const workbook = XLSX.utils.book_new();
    for (const [label, rows] of [["US", includedUsRows], ["PH", includedPhRows]] as const) {
      const sheetData: (string | number)[][] = [
        [`Payroll by Department — ${label}`],
        [`Period: ${genStart} – ${genEnd}`],
        [`Generated: ${new Date().toLocaleString()}`],
        [],
        ...buildDepartmentSheetRows(rows),
      ];
      const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
      XLSX.utils.book_append_sheet(workbook, worksheet, label);
    }
    XLSX.writeFile(workbook, `payroll-by-nation-department_${genStart}_to_${genEnd}.xlsx`);
  };

  // ── Connect Gmail (for individual payslip test-sends) ────────────────────────
  const loadGmailStatus = useCallback(async (region: GmailRegion) => {
    try {
      const status = await getGmailConnectionStatus(region);
      setGmailStatusByRegion((prev) => ({ ...prev, [region]: status }));
    } catch (err) {
      console.error(`Failed to load ${region} Gmail connection status:`, err);
    }
  }, []);
  useEffect(() => {
    void loadGmailStatus("US");
    void loadGmailStatus("PH");
  }, [loadGmailStatus]);

  // Google redirects back here with ?gmailConnected=1|0&gmailRegion=US|PH
  // after the consent screen (see gmailBridge.ts) — show the result once,
  // then strip the params so refreshing the page doesn't re-show it.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("gmailConnected");
    if (result === null) return;
    const region = parseGmailRegionParam(params.get("gmailRegion"));
    if (result !== "1") toast.error(`Couldn't connect ${region} Gmail — please try again.`);
    if (result === "1") {
      void loadGmailStatus(region);
      void logModuleActivity({
        module: "accounting",
        actorName: displayName || email || "Admin",
        action: "gmail_connected",
        targetLabel: `${region} Payroll`,
      });
    }
    params.delete("gmailConnected");
    params.delete("gmailRegion");
    const next = `${window.location.pathname}${params.toString() ? `?${params}` : ""}`;
    window.history.replaceState(null, "", next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConnectGmail = async (region: GmailRegion) => {
    setConnectingGmailRegion(region);
    try {
      const idToken = await firebaseAuth?.currentUser?.getIdToken(false);
      if (!idToken) { toast.error("You need to be logged in to connect Gmail."); return; }
      // A real navigation (not fetch) — Google's consent screen has to run in the top-level window.
      window.location.href = `/api/gmail?action=connect&region=${region}&idToken=${encodeURIComponent(idToken)}`;
    } finally {
      setConnectingGmailRegion(null);
    }
  };

  const handleDisconnectGmail = async (region: GmailRegion) => {
    if (!confirm(`Disconnect ${region} Gmail? Payslip emails for ${region} employees won't be sendable until it's reconnected.`)) return;
    setDisconnectingGmailRegion(region);
    try {
      await disconnectGmail(region);
      await loadGmailStatus(region);
      void logModuleActivity({
        module: "accounting",
        actorName: displayName || email || "Admin",
        action: "gmail_disconnected",
        targetLabel: `${region} Payroll`,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Failed to disconnect ${region} Gmail.`);
    } finally {
      setDisconnectingGmailRegion(null);
    }
  };

  // Individual send only, deliberately no "send all" yet — see gmailBridge.ts's header comment.
  // Builds the same "PAYSLIP" document Employee Self-Service shows/downloads
  // (see payslipTemplate.ts) and renders it to a real PDF client-side —
  // captureHtmlToPdfBlob needs a real browser DOM/canvas, which the Gmail
  // server bridge's runtime doesn't have, so the PDF is built here and
  // handed to the server as base64 to attach as-is.
  const buildPayslipPages = async (row: EmployeePayrollRow): Promise<string[]> => {
    // Attendance is shown for both hourly and fixed-salary employees.
    // The shared template labels fixed daily rows without hourly earnings.
    const dailyRows: PayslipDailyRow[] = await (async () => {
      const emp = row.employee;
      const graceMinutes = payGraceMinutesFor(emp.country);
      const scheduled = {
        requiredCheckIn: emp.requiredCheckIn,
        requiredCheckOut: emp.requiredCheckOut,
        workingHours: emp.workingHours,
        mealMinutes: emp.mealMinutes,
        graceMinutes,
      };
      // Same weekly-reset regular/overtime rule as computeHoursMap /
      // EmployeePayrollDetailModal's dailyHoursSplitByDate — a flat per-day
      // 8-hour cap would show a long day as inflated overtime pay even
      // while the technician is still under the week's total duty hours
      // (see the payslip report this replaced a naive per-day cap for).
      // The seed week (before genStart) is fetched only to correctly seed
      // that weekly carry-over when genStart happens to fall mid-week —
      // never rendered as its own row.
      const seedStart = startOfWeekSunday(genStart);
      const seedEnd = addDaysISO(genStart, -1);
      const needsSeed = seedStart <= seedEnd;
      const [attendanceRows, seedRows] = await Promise.all([
        getAttendanceForRange(emp.id, genStart, genEnd, scheduled),
        needsSeed ? getAttendanceForRange(emp.id, seedStart, seedEnd, scheduled) : Promise.resolve([]),
      ]);
      // CSR and Technician-tier roles use a flat 40-hr/week threshold instead
      // of the schedule-derived duty cap — see usesFlatWeeklyOvertimeThreshold.
      const flatThreshold = usesFlatWeeklyOvertimeThreshold(emp.role, emp.extraRoles);
      // Technicians/Branch-Managers/Tech Managers/Technical Directors aren't
      // required to punch Meal In/Out, but their meal break is still paid —
      // merged directly into each day's raw hours BEFORE the weekly split
      // runs, same as computeHoursMap/EmployeePayrollDetailModal. PH staff
      // never get this credit regardless of role — see computeHoursMap above.
      const isPhPayrollEmp = emp.country === "PH";
      const mealAlwaysPaid = !isPhPayrollEmp && isMealAlwaysPaidRole(emp.role, emp.extraRoles);
      const split = splitRegularOvertimeWeekly(
        [...seedRows, ...attendanceRows].map((r) => ({
          date: r.date,
          rawHours: r.hoursWorked + computeMealTimeCredit({ checkIn: r.clockIn, checkOut: r.clockOut, mealStart: r.mealStart, mealEnd: r.mealEnd }, mealAlwaysPaid),
        })),
        { requiredCheckIn: emp.requiredCheckIn, requiredCheckOut: emp.requiredCheckOut, workingHours: emp.workingHours, mealMinutes: emp.mealMinutes, offDays: emp.offDays },
        8,
        flatThreshold ? CSR_WEEKLY_OVERTIME_THRESHOLD : undefined
      );
      const stateByDate = new Map<string, string>();
      for (const e of timecardEntries) if (e.profile_id === emp.id && e.state) stateByDate.set(e.work_date, e.state);
      // State mode applied (automatically, when a state minimum is above the
      // company rate): the hours are paid at the state floor, so each day is
      // priced at it too — otherwise page 1 showed $7.25 days adding up to the
      // company figure while the gross was the state total (Bradley Hollowell
      // 11/08–11/21: $302.12 shown vs $600.57 paid).
      const stateApplied = row.isTechPortion && row.compensationType !== "fixed" && row.techHourlyPay - row.techHourlyPayCompanyOnly > 0.005;
      const workedRows: PayslipDailyRow[] = attendanceRows
        .filter((r) => r.hoursWorked > 0)
        .map((r) => {
          const { regular, overtime } = split.get(r.date) ?? { regular: r.hoursWorked, overtime: 0 };
          const companyRate = hourlyRateOnDate(emp.id, r.date, row.hourlyRateUSD);
          const floor = stateApplied ? stateMinWageOn(stateByDate.get(r.date), r.date) ?? 0 : 0;
          const rate = Math.max(companyRate, floor);
          return {
            date: r.date,
            clockIn: r.clockIn,
            clockOut: r.clockOut,
            mealStart: r.mealStart,
            mealEnd: r.mealEnd,
            hours: r.hoursWorked,
            rate,
            amount: regular * rate + overtime * rate * 1.5,
            state: stateByDate.get(r.date) ?? null,
          };
        });
      // Non-worked paid holidays — the same days payroll already pays
      // (dailyHoursByEmployeeId's paidHoliday entries). Without these the
      // payslip total included the holiday but the table never showed it.
      const workedDates = new Set(workedRows.map((r) => r.date));
      const holidayRows: PayslipDailyRow[] = (dailyHoursByEmployeeId.get(emp.id) ?? [])
        .filter((d) => d.paidHoliday && d.date >= genStart && d.date <= genEnd && !workedDates.has(d.date))
        .map((d) => {
          const rate = hourlyRateOnDate(emp.id, d.date, row.hourlyRateUSD);
          const hours = d.regular + d.overtime;
          return { date: d.date, clockIn: "", clockOut: "", mealStart: "", mealEnd: "", hours, rate, amount: hours * rate, state: null, paidHoliday: true };
        });
      // Paid leave (e.g. Vacation) — the same days payroll already pays
      // (dailyHoursByEmployeeId's paidLeave entries). Office payslips only:
      // technicians already see Paid Leave on their Tech Activity Report page.
      const leaveRows: PayslipDailyRow[] = row.isTechPortion ? [] : (dailyHoursByEmployeeId.get(emp.id) ?? [])
        .filter((d) => d.paidLeave && d.date >= genStart && d.date <= genEnd && !workedDates.has(d.date))
        .map((d) => {
          const rate = hourlyRateOnDate(emp.id, d.date, row.hourlyRateUSD);
          const hours = d.regular + d.overtime;
          return { date: d.date, clockIn: "", clockOut: "", mealStart: "", mealEnd: "", hours, rate, amount: hours * rate, state: null, leaveLabel: "Paid Leave" };
        });
      return [...workedRows, ...holidayRows, ...leaveRows].sort((a, b) => a.date.localeCompare(b.date));
    })();
    // Duty days / average are worked days only; Hours includes paid holiday / leave hours, matching Total Hours.
    const workedDailyRows = dailyRows.filter((r) => !isNonWorkedPayslipRow(r));
    const counts = workedDailyRows.length;
    const totalHours = dailyRows.reduce((s, r) => s + r.hours, 0);
    const average = counts > 0 ? workedDailyRows.reduce((s, r) => s + r.hours, 0) / counts : 0;
    const myPtoRequests = ptoRequests.filter((r) => r.profileId === row.employee.id);
    const offDays = offDaysInRange(row.employee.offDays ?? [], genStart, genEnd);
    const ptoUsed = ptoDaysInRange(myPtoRequests, genStart, genEnd, false);
    const sickLeave = ptoDaysInRange(myPtoRequests, genStart, genEnd, true);
    const workingHoursLabel =
      row.employee.requiredCheckIn && row.employee.requiredCheckOut
        ? `${formatClockTime(row.employee.requiredCheckIn)} - ${formatClockTime(row.employee.requiredCheckOut)}`
        : "—";
    const breakLabel = row.employee.mealMinutes ? `${row.employee.mealMinutes} mins Break` : "—";
    const payslipData: EmployeePayslipData = {
      name: row.employee.full_name,
      department: row.employee.department || "",
      period: `${genStart} to ${genEnd}`,
      generatedDate: new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }),
      dailyRows,
      grossPay: row.grossPayUSD,
      // Net = gross + reimbursements − deductions (migration 0393); each
      // line is listed on the payslip above the Grand Total.
      netPay: row.grossPayUSD + sumPayrollAdjustments(adjustmentsFor(row.employee, row.isTechPortion), row.grossPayUSD).net,
      adjustments: resolveAdjustmentLines(adjustmentsFor(row.employee, row.isTechPortion), row.grossPayUSD).map((a) => ({ kind: a.kind, description: a.description, amount: a.amount, percent: a.percent })),
      email: row.employee.email || "—",
      hireDate: employeeInfoByProfileId.get(row.employee.id)?.hireDate || "—",
      workingHoursLabel,
      breakLabel,
      hourlyRate: row.hourlyRateUSD,
      compensationType: row.compensationType,
      annualSalary: row.annualSalary,
      counts,
      totalHours,
      average,
      offDays,
      ptoUsed,
      sickLeave,
      totalDays: offDays + ptoUsed,
      // Same reason as netPay above — Extra/Notes are entered on a saved
      // payroll_line_items row (migration 0111) after a run is finalized;
      // this live-preview row has neither yet.
      extraPay: 0,
      notes: "",
      // Same US/PH split already derived onto SupabaseEmployee.country.
      isUS: row.employee.country !== "PH",
      showState: isMealAlwaysPaidRole(row.employee.role, row.employee.extraRoles),
    };

    // Technicians get a real 2nd PDF page — page 1 stays hourly time
    // tracking only, page 2 is the full Tech Activity Report (see
    // buildTechActivityBreakdown), which is also where the real Tax/Extra/
    // Grand Total now live, since Total Payment there (piece-rate + bonus +
    // hourly combined) is the technician's actual gross for the period, not
    // page 1's hourly-only figure.
    if (row.isTechPortion) {
      const [redoByTech, onHoldByTech, customItems, taxLines] = await Promise.all([
        getTechRedoTickets(genStart, genEnd),
        getTechOnHoldTickets(genStart, genEnd),
        getTechCustomPayItems(row.employee.id, genStart, genEnd),
        getTechTaxLines(row.employee.id, genStart, genEnd),
      ]);
      const nameKey = row.employee.full_name.trim().toLowerCase();
      const breakdown = buildTechActivityBreakdown(
        row,
        techRepairRates,
        (redoByTech.get(nameKey) ?? []).length,
        (onHoldByTech.get(nameKey) ?? []).length,
        customItems,
        row.techCarryover
      );
      payslipData.hasTechActivityPage = true;
      return [
          renderPayslipBodyHtml(payslipData),
          renderTechActivitySummaryPageHtml(
            row.employee.full_name,
            payslipData.period,
            row.employee.assigned_branch || "",
            breakdown,
            payslipData.isUS,
            payslipData.extraPay,
            // The report's tax lines, so the PDF ends on the same Net Pay After Tax as the modal.
            taxLines
              .map((l) => ({ label: l.label, amount: taxLineAmount(l, breakdown.totalPayment) }))
              .filter((t) => t.amount !== 0)
          ),
      ];
    }
    return [renderPayslipBodyHtml(payslipData)];
  };

  /**
   * A technician who worked days in a state whose minimum is above their
   * rate, but whose State amount isn't saved yet. State mode is worked out
   * and locked by their Tech Activity Report (the full per-week state rule)
   * when it's opened; until then the row — and so the payslip — is still at
   * the company rate (Brandon Wilson 11/08–11/21: Missouri $15 days paid at
   * $7.25 on the payslip, $143.44 vs $296.78). Returns the states involved.
   */
  const statePendingStates = (row: EmployeePayrollRow): string[] => {
    if (!row.isTechPortion || row.compensationType === "fixed") return [];
    if (row.techHourlyPay - row.techHourlyPayCompanyOnly > 0.005) return [];
    const states = new Set<string>();
    for (const d of row.techWeeklySource?.days ?? []) {
      if ((d.regular ?? 0) + (d.overtime ?? 0) <= 0) continue;
      if (d.stateFloor != null && d.stateFloor > d.rate + 0.005 && d.state) states.add(d.state);
    }
    return [...states];
  };

  /** The PDF Send emails — built from the same pages Preview shows. */
  const buildPayslipPdfBase64 = async (row: EmployeePayrollRow): Promise<string> => {
    const pages = await buildPayslipPages(row);
    const pdfBlob = pages.length > 1 ? await captureHtmlPagesToPdfBlob(pages, PAYSLIP_STYLES) : await captureHtmlToPdfBlob(pages[0], PAYSLIP_STYLES);
    return blobToBase64(pdfBlob);
  };

  // ── Payslip preview (before Send) ──
  // Which row is open, and each row's built pages for this period (an Error
  // when it couldn't be built), so stepping back and forth doesn't rebuild.
  const [previewRowKey, setPreviewRowKey] = useState<string | null>(null);
  const [previewPages, setPreviewPages] = useState<Record<string, string[] | Error>>({});
  const payslipRowKey = (row: EmployeePayrollRow) => `${row.employee.id}|${row.isTechPortion ? "tech" : "office"}|${genStart}|${genEnd}`;
  /** The saved copy is for this pay: a changed amount (State mode applied, a line added) builds a fresh one. */
  const payslipCacheKey = (row: EmployeePayrollRow) => `${payslipRowKey(row)}|${row.grossPayUSD.toFixed(2)}|${row.techHourlyPay.toFixed(2)}|${row.hoursWorked.toFixed(3)}`;
  const previewBuilding = useRef<Set<string>>(new Set());
  const loadPreviewPages = (row: EmployeePayrollRow) => {
    const k = payslipCacheKey(row);
    if (Array.isArray(previewPages[k]) || previewBuilding.current.has(k)) return;
    previewBuilding.current.add(k);
    // A failed build is tried again when it's opened again.
    setPreviewPages((prev) => { if (!(prev[k] instanceof Error)) return prev; const next = { ...prev }; delete next[k]; return next; });
    buildPayslipPages(row)
      .then((pages) => setPreviewPages((p) => ({ ...p, [k]: pages })))
      .catch((e) => setPreviewPages((p) => ({ ...p, [k]: e instanceof Error ? e : new Error(String(e)) })))
      .finally(() => previewBuilding.current.delete(k));
  };

  // Purely an optional convenience — emails a copy of the payslip PDF to
  // this one employee. Fully independent of the Reviewed/Sent workflow
  // below: it doesn't touch payroll_review_marks, doesn't write the
  // payslip_sent log, and doesn't affect what the employee sees in their
  // Self Service portal (that's handleSendAllPayslips' job, triggered from
  // the post-generate confirm container instead). Works off live attendance
  // data, so it doesn't require Generate Payroll to have run first.
  const handleSendPayslip = async (row: EmployeePayrollRow) => {
    if (!genStart || !genEnd) return;
    const pendingStates = statePendingStates(row);
    if (pendingStates.length) {
      alert(`${row.employee.full_name}'s State match (${pendingStates.join(", ")}) isn't saved yet, so the payslip would show the company rate. Open their Tech Activity Report once — it locks the State amount in — then send.`);
      return;
    }
    if (!confirm(`Email ${row.employee.full_name}'s payslip for ${genStart} to ${genEnd}?`)) return;
    setSendingPayslipId(row.employee.id);
    try {
      const pdfBase64 = await buildPayslipPdfBase64(row);
      const { sentTo } = await sendPayslipEmail({
        profileId: row.employee.id,
        periodStart: genStart,
        periodEnd: genEnd,
        hoursWorked: row.hoursWorked,
        overtimeHours: row.overtimeHours,
        hourlyRate: row.hourlyRateUSD,
        grossPay: row.grossPayUSD,
        pdfBase64,
      });
      alert(`Payslip emailed to ${sentTo}.`);
    } catch (err) {
      alert(`Failed to send payslip: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setSendingPayslipId(null);
    }
  };

  // "Email All" — the per-row Send above, for every checked employee in the
  // table (current filters) one after another. Skips $0 payslips and anyone
  // with no email; shows progress, then one summary of what failed.
  // Step 1: work out who gets an email and open the "Are you sure?" window.
  const handleEmailAllPayslips = (rows: EmployeePayrollRow[]) => {
    if (!genStart || !genEnd) return;
    const targets = rows.filter((r) => r.grossPayUSD > 0 && r.employee.email && statePendingStates(r).length === 0);
    const skipped = rows.filter((r) => !(r.grossPayUSD > 0 && r.employee.email) || statePendingStates(r).length > 0);
    if (targets.length === 0) {
      alert("No checked employee has a payslip to email (gross pay above $0 and an email on file).");
      return;
    }
    setEmailAllConfirm({ targets, skipped });
  };

  // Step 2: after "Yes, send" in that window — email them one by one.
  const runEmailAllPayslips = async (targets: EmployeePayrollRow[]) => {
    if (!genStart || !genEnd) return;
    setEmailAllConfirm(null);
    setEmailAllProgress({ done: 0, total: targets.length });
    const failed: string[] = [];
    let sent = 0;
    for (const row of targets) {
      try {
        const pdfBase64 = await buildPayslipPdfBase64(row);
        await sendPayslipEmail({
          profileId: row.employee.id,
          periodStart: genStart,
          periodEnd: genEnd,
          hoursWorked: row.hoursWorked,
          overtimeHours: row.overtimeHours,
          hourlyRate: row.hourlyRateUSD,
          grossPay: row.grossPayUSD,
          pdfBase64,
        });
        sent++;
      } catch (err) {
        failed.push(`${row.employee.full_name}: ${err instanceof Error ? err.message.slice(0, 160) : "Unknown error"}`);
      }
      setEmailAllProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
    }
    setEmailAllProgress(null);
    alert(
      `Payslips emailed: ${sent} of ${targets.length}.` +
        (failed.length ? `\n\nNot sent (${failed.length}):\n${failed.slice(0, 15).join("\n")}${failed.length > 15 ? `\n…and ${failed.length - 15} more` : ""}` : "")
    );
  };

  // The real "release to the employee" action — offered automatically once
  // Generate/Regenerate Payroll finds every included employee already
  // reviewed (see generatePayroll's post-generate confirm container), or
  // reachable from there any time after. Deliberately no email here (see
  // handleSendPayslip above for that, kept fully separate and optional) —
  // this only stamps the payslip_sent log entry getMyPayslips gates on, so
  // it shows up in the employee's own Self Service > My Payroll tab, plus a
  // notification pointing them there. Requires a real payroll_line_items row
  // per employee (i.e. Generate Payroll already ran for this exact period),
  // since that's the row the portal actually reads.
  const handleSendAllPayslips = async (rows: EmployeePayrollRow[]) => {
    if (!genStart || !genEnd) return;
    const existingRun = payrollRuns.find((r) => r.period_start === genStart && r.period_end === genEnd);
    const targets = rows.filter(
      (r) => r.grossPayUSD > 0 && existingRun && payrollLineItems.some((li) => li.payroll_run_id === existingRun.id && li.profile_id === r.employee.id)
    );
    let sent = 0;
    for (const row of targets) {
      setSendingPayslipId(row.employee.id);
      void logModuleActivity({
        module: "accounting",
        actorName: displayName || email || "Admin",
        action: "payslip_sent",
        targetType: "profile",
        targetId: row.employee.id,
        targetLabel: `${row.employee.full_name} (${genStart} – ${genEnd})`,
      });
      void createNotification({
        recipientId: row.employee.id,
        senderId: myProfileId,
        senderName: "Payroll",
        body: "💰 Payslip is Ready — View Payslip",
        linkTo: "/m/dashboard/employee-self-service?tab=payroll",
      }).catch((err) => console.error("Failed to notify", row.employee.id, err));
      sent++;
      // Optimistic — logModuleActivity above is fire-and-forget, so a
      // re-fetch right now could easily race the insert and still show
      // "not sent". This row's own send is what just succeeded, so we
      // already know the real outcome without needing to ask again.
      setSentMarks((prev) => new Map(prev).set(row.employee.id, new Date().toISOString()));
      setSendingPayslipId(null);
    }
    const skipped = rows.length - targets.length;
    alert(`Sent ${sent} payslip${sent === 1 ? "" : "s"} to Self Service.${skipped > 0 ? ` ${skipped} skipped — not generated for this period yet.` : ""}`);
  };

  // ── Expand payroll run line items ────────────────────────────────────────────
  const toggleRun = async (runId: string) => {
    if (expandedRunId === runId) {
      setExpandedRunId(null);
      return;
    }
    setExpandedRunId(runId);
    // Tax lines re-read on every expand — Finance may have filled them in since.
    const run = payrollRuns.find((r) => r.id === runId);
    if (run) {
      void getTechTaxLinesForPeriod(run.period_start, run.period_end).then((lines) =>
        setRunTaxLines((prev) => ({ ...prev, [runId]: lines }))
      );
    }
    if (runLineItems[runId]) return; // already loaded
    setLoadingRunId(runId);
    try {
      const { data, error: e } = await supabase
        .from("payroll_line_items")
        .select("payroll_run_id,profile_id,hours_worked,overtime_hours,hourly_rate,regular_pay,overtime_pay,gross_pay,net_pay,currency,extra_pay,notes,paid,paid_at,compensation_type,annual_salary")
        .eq("payroll_run_id", runId);
      if (e) throw new Error(e.message);
      setRunLineItems((prev) => ({ ...prev, [runId]: (data ?? []) as PayrollLineItem[] }));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to load line items");
    } finally {
      setLoadingRunId(null);
    }
  };

  // Row key for a run's line items (the Paid toggle below). The Extra / Notes
  // editor that used to sit here is gone (2026-10-21): extras are custom
  // lines (technicians) or Adjustments (office / PH), already in the pay
  // before generating, and notes to employees are written in Payroll
  // History (payroll_employee_notes).
  const lineItemEditKey = (runId: string, profileId: string) => `${runId}|${profileId}`;

  // Finance checks this off once the person has actually been paid —
  // separate from the run's own draft/generated status, since payouts
  // within a run are often staggered rather than all happening at once.
  const [togglingPaidKey, setTogglingPaidKey] = useState<string | null>(null);
  const handleToggleLineItemPaid = async (runId: string, profileId: string, nextPaid: boolean, employeeName: string) => {
    // Only the undo direction needs confirming — checking it off in the
    // first place is the routine action, unchecking it is the one that
    // could undo a real record of payment by accident.
    if (!nextPaid && !confirm(`Unmark ${employeeName} as paid? Only do this if they were checked off by mistake.`)) {
      return;
    }
    const key = lineItemEditKey(runId, profileId);
    setTogglingPaidKey(key);
    try {
      await updatePayrollLineItemPaid(runId, profileId, nextPaid);
      setRunLineItems((prev) => ({
        ...prev,
        [runId]: (prev[runId] ?? []).map((li) =>
          li.profile_id === profileId ? { ...li, paid: nextPaid, paid_at: nextPaid ? new Date().toISOString() : null } : li
        ),
      }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update paid status");
    } finally {
      setTogglingPaidKey(null);
    }
  };

  // ── Totals per run ───────────────────────────────────────────────────────────
  const runTotals = new Map<string, number>();
  for (const li of payrollLineItems) {
    const prev = runTotals.get(li.payroll_run_id) ?? 0;
    runTotals.set(li.payroll_run_id, prev + li.gross_pay);
  }

  // ── Render helpers ───────────────────────────────────────────────────────────
  // effectiveCurrency is really a "which team" filter (US vs PH employees) —
  // every amount is always shown in USD regardless of which team is active.
  const displayRows = techScoped
    ? usOfficeRows.filter((r) => isTechScopeSubject(r.employee.role))
    : effectiveCurrency === "USD" ? usOfficeRows : phRows;
  // checkbox, Name, Department, Role, Gross Pay, Payslip (6) + Branch (US
  // only) + Reg/Duty/OT/Meal + Rate (5). The per-technician "Reviewed" mark
  // renders as an inline badge in the Name cell, not its own column.
  const payrollColCount = 6 + (effectiveCurrency === "USD" ? 1 : 0) + 5;

  // The Role column/filter uses each person's actual user type (e.g. "Tech
  // Manager", "CSR Manager", "Branch Manager") rather than employee.roleLabel,
  // which is the coarse department-tier label (e.g. just "Manager") used for
  // the Department+Role two-column pairing elsewhere — that tier label
  // collapses many distinct role codes into one option, so "Tech Manager"
  // could never be filtered separately from "CSR Manager"/"Claims Manager".
  const roleTypeLabel = (emp: SupabaseEmployee): string =>
    ROLE_LABELS[normalizeRole(emp.role)] || emp.roleLabel || "—";

  // Excel-autofilter convention (matches TicketColumnFilter/TicketList): a
  // column's own option list reflects every OTHER active filter, so opening
  // Department still shows every department present among rows that already
  // pass the Role filter and search, and vice versa.
  // Still waiting on a review this period — flagged amber in the table so
  // nobody is overlooked, ticked or not (most rows are often unticked
  // between generates, and they still need reviewing).
  const needsReview = (row: EmployeePayrollRow) => !reviewMarks.has(row.employee.id);
  const matchesRowFilters = (
    row: EmployeePayrollRow,
    opts: { excludeDept?: boolean; excludeRole?: boolean; excludeRegHours?: boolean; excludeRate?: boolean; excludeReview?: boolean }
  ) => {
    if (!opts.excludeReview && notReviewedOnly && !needsReview(row)) return false;
    if (!opts.excludeDept && departmentFilter.size > 0 && !departmentFilter.has(row.employee.department || "")) return false;
    if (!opts.excludeRole && roleFilter.size > 0 && !roleFilter.has(roleTypeLabel(row.employee))) return false;
    if (!opts.excludeRegHours && regHoursFilter.size > 0 && !regHoursFilter.has(row.hoursWorked.toFixed(1))) return false;
    if (!opts.excludeRate && rateFilter.size > 0 && !rateFilter.has(rateLabel(row))) return false;
    if (deferredEmployeeSearch && !row.employee.full_name.toLowerCase().includes(deferredEmployeeSearch.toLowerCase())) return false;
    return true;
  };

  const departmentOptions = Array.from(
    new Set(displayRows.filter((r) => matchesRowFilters(r, { excludeDept: true })).map((r) => r.employee.department || ""))
  );
  const roleOptions = Array.from(
    new Set(displayRows.filter((r) => matchesRowFilters(r, { excludeRole: true })).map((r) => roleTypeLabel(r.employee)))
  );
  const regHoursOptions = Array.from(
    new Set(displayRows.filter((r) => matchesRowFilters(r, { excludeRegHours: true })).map((r) => r.hoursWorked.toFixed(1)))
  );
  const rateOptions = Array.from(
    new Set(displayRows.filter((r) => matchesRowFilters(r, { excludeRate: true })).map(rateLabel))
  );

  const visibleRowsUnsorted = displayRows.filter((row) => matchesRowFilters(row, {}));
  // People (not rows — a tech portion is a second row) still to review, under the other filters.
  const notReviewedCount = new Set(displayRows.filter((r) => needsReview(r) && matchesRowFilters(r, { excludeReview: true })).map((r) => r.employee.id)).size;
  const visibleRows = nameSort
    ? [...visibleRowsUnsorted].sort((a, b) =>
        nameSort === "asc"
          ? a.employee.full_name.localeCompare(b.employee.full_name)
          : b.employee.full_name.localeCompare(a.employee.full_name)
      )
    : visibleRowsUnsorted;
  const checkedVisibleRows = visibleRows.filter(row => !row.employee.payrollExcluded);
  // What Generate Payroll saves: the ticked employees the filters / search
  // currently show. Matched by person, so someone whose secondary
  // technician role gives them a second (tech) row is generated whole when
  // their visible row is ticked. Ticked people hidden by the filters are
  // left out for that generate only — their saved tick (payroll_excluded,
  // which carries over to every period) isn't touched. Before this, a
  // role-filtered generate of 99 technicians also regenerated a ticked HR
  // test account the filter hid (9/27–10/10, 10/21).
  const visibleEmployeeIds = new Set(visibleRows.map((r) => r.employee.id));
  const generationRows = nationIncludedPayrollRows.filter((r) => visibleEmployeeIds.has(r.employee.id));
  const generationEmployeeCount = new Set(generationRows.map((r) => r.employee.id)).size;
  const tickedHiddenCount = new Set(nationIncludedPayrollRows.filter((r) => !visibleEmployeeIds.has(r.employee.id)).map((r) => r.employee.id)).size;
  // Each employee's pay beyond hours, for the attendance workbook's
  // Includable / Reimbursements tables — so its 15-step calc comes up with
  // the total instead of leaving them blank. Technicians: custom lines keep
  // their week in the label; ticket/category pay the app computed itself is
  // one line. Everyone: reimbursements from Payroll Adjustments (office
  // staff have no custom lines, so before this their tables were always
  // empty). Someone with an office row and a tech row gets both in one sheet.
  const buildAttendanceAdjustments = (rows: EmployeePayrollRow[]) => {
    const fmtWeek = (w: string) => `Wk ${Number(w.slice(5, 7))}/${Number(w.slice(8, 10))}`;
    const byEmployee = new Map<string, { includable: { type: string; rate: number; quantity: number; week?: string | null }[]; reimbursements: { type: string; rate: number; quantity: number }[]; holidayPremium: number; otherAdditions: number }>();
    const adjustmentsAdded = new Set<string>();
    for (const row of rows) {
      const id = row.employee.id;
      const entry = byEmployee.get(id) ?? { includable: [], reimbursements: [], holidayPremium: 0, otherAdditions: 0 };
      byEmployee.set(id, entry);
      // Adjustments belong to the person, not the row — added once.
      const reimbursementLines = adjustmentsFor(row.employee, row.isTechPortion).filter((a) => a.kind === "reimbursement" && a.amount !== 0);
      if (reimbursementLines.length > 0 && !adjustmentsAdded.has(id)) {
        adjustmentsAdded.add(id);
        entry.reimbursements.push(...reimbursementLines.map((a) => ({ type: a.description || "Reimbursement", rate: a.amount, quantity: 1 })));
      }
      if (!row.isTechPortion) continue;
      const lines = techCustomPayItemsAll.filter((i) => i.profileId === id && i.value * i.rate !== 0);
      const includable: { type: string; rate: number; quantity: number; week?: string | null }[] = lines.filter((i) => i.isWageIncludable).map((i) => ({
        type: `${i.label || "(custom line)"}${i.workWeekStart ? ` (${fmtWeek(i.workWeekStart)})` : ""}`, rate: i.rate, quantity: i.value, week: i.workWeekStart,
      }));
      const reimbursements = lines.filter((i) => !i.isWageIncludable).map((i) => ({
        type: `${i.label || "(custom line)"}${i.workWeekStart ? ` (${fmtWeek(i.workWeekStart)})` : ""}`, rate: i.rate, quantity: i.value,
      }));
      const customIncludable = includable.reduce((s, l) => s + l.rate * l.quantity, 0);
      const ticketPay = row.techIncludablePay - customIncludable;
      if (Math.abs(ticketPay) > 0.005) includable.unshift({ type: "Ticket / category pay (app)", rate: Math.round(ticketPay * 100) / 100, quantity: 1 });
      if (Math.abs(row.techManual.mileagePay) > 0.005) {
        const miles = row.techManual.mileage;
        reimbursements.unshift(miles > 0
          ? { type: "Mileage (field)", rate: row.techManual.mileagePay / miles, quantity: miles }
          : { type: "Mileage (field)", rate: row.techManual.mileagePay, quantity: 1 });
      }
      entry.includable.push(...includable);
      entry.reimbursements.unshift(...reimbursements);
      entry.holidayPremium += row.techHolidayPremium;
      entry.otherAdditions += row.techTraineeMatch + row.techGuaranteedSalaryMatch;
    }
    for (const [id, entry] of byEmployee) if (!entry.includable.length && !entry.reimbursements.length && !entry.holidayPremium && !entry.otherAdditions) byEmployee.delete(id);
    return byEmployee;
  };
  const downloadFilteredAttendance = async () => {
    if (attendanceExportProgress || checkedVisibleRows.length === 0) return;
    const people = [...new Map(checkedVisibleRows.map(row => [row.employee.id, row.employee])).values()];
    setAttendanceExportProgress({ done: 0, total: people.length });
    try {
      // Loaded on click: a static import pulled HrCalendarTab and its UI
      // modules into the server bundle out of order ("Cannot access 'cva'
      // before initialization"), and the Worker failed to start.
      const { downloadPayrollAttendanceWorkbook } = await import("@/lib/payrollAttendanceExport");
      await downloadPayrollAttendanceWorkbook(people, genStart, genEnd, effectiveCurrency === "USD" ? "US" : "PH",
        (done, total) => setAttendanceExportProgress({ done, total }), buildAttendanceAdjustments(checkedVisibleRows));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Attendance download failed.");
    } finally {
      setAttendanceExportProgress(null);
    }
  };
  const visibleTotalUSD = visibleRows.reduce((s, r) => s + r.grossPayUSD, 0);

  // Grouped by department, both the department groups and each group's
  // employees sorted alphabetically, for the table's department-separated view.
  const openPayslipPreview = (row: EmployeePayrollRow) => {
    setPreviewRowKey(payslipRowKey(row));
    loadPreviewPages(row);
  };

  const visibleRowsByDepartment = (() => {
    const groups = new Map<string, EmployeePayrollRow[]>();
    for (const row of visibleRows) {
      const dept = row.employee.department || "—";
      if (!groups.has(dept)) groups.set(dept, []);
      groups.get(dept)!.push(row);
    }
    return Array.from(groups.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([department, rows]) => ({
        department,
        rows: [...rows].sort((a, b) => a.employee.full_name.localeCompare(b.employee.full_name)),
      }));
  })();
  // Preview steps through the people in the order the table shows them.
  const previewOrder = visibleRowsByDepartment.flatMap((g) => g.rows);
  const previewIndex = previewRowKey ? previewOrder.findIndex((r) => payslipRowKey(r) === previewRowKey) : -1;
  const previewRow = previewIndex >= 0 ? previewOrder[previewIndex] : null;
  // The open payslip rebuilds when that person's pay changes while it's open.
  const previewCacheKey = previewRow ? payslipCacheKey(previewRow) : "";
  useEffect(() => {
    if (previewRow) loadPreviewPages(previewRow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewCacheKey]);
  const stepPreview = (delta: number) => {
    const next = previewOrder[previewIndex + delta];
    if (!next) return;
    openPayslipPreview(next);
    // Build the one after too, so the next step is instant.
    const after = previewOrder[previewIndex + delta * 2];
    if (after) loadPreviewPages(after);
  };


  // ── Mileage tab ──────────────────────────────────────────────────────────
  // Anyone with TECHNICIAN or TECHNICIAN_MANAGER as their primary role OR as
  // a 2nd/3rd (extra_roles) role — a Parts Manager who's also a Technician
  // (or a Tech Manager who still drives to jobs) should show up here, not
  // just people whose primary role is plain Technician.
  const MILEAGE_TECH_ROLES = new Set(["TECHNICIAN", "TECHNICIAN_MANAGER"]);
  const mileageTechnicians = [...employees]
    .filter(
      (e) =>
        e.isActive &&
        (MILEAGE_TECH_ROLES.has(normalizeRole(e.role)) ||
          (e.extraRoles ?? []).some((r) => MILEAGE_TECH_ROLES.has(normalizeRole(r))))
    )
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  // Unfiltered by isActive, unlike the list above — a deactivated
  // technician's ALREADY-SYNCED mileage rows still need their real name
  // resolved here, not just active technicians going forward.
  const employeeNameById = new Map(employees.map((e) => [e.id, e.full_name]));
  // A synced entry with no matching profile (profileId: null) falls back to
  // the raw ticket technician_name text — still filterable/displayable/
  // clickable, just with no real profile behind it. Also doubles as the key
  // for the detail modal (mileageTechDetailId), since profileId alone can't
  // identify these rows.
  const mileageRowName = (entry: MileageEntry) =>
    (entry.profileId ? employeeNameById.get(entry.profileId) : entry.technicianName) || "—";
  const mileageRowKey = (entry: MileageEntry) => entry.profileId ?? `name:${entry.technicianName ?? ""}`;
  // Every distinct name actually present in the log — covers linked
  // technicians AND unlinked raw ticket names, so the Name filter's
  // autocomplete suggests someone like "Erick Guzman Juarez" too, not just
  // profiles. The input itself stays free-text (a <datalist> only offers
  // suggestions, it never restricts what can be typed).
  const mileageNameOptions = Array.from(new Set(mileageEntries.map((e) => mileageRowName(e)).filter((n) => n && n !== "—"))).sort((a, b) =>
    a.localeCompare(b)
  );
  // Sourced from employees (already loaded, independent of any mileage
  // fetch) instead of mileageEntries — the whole point of branch-scoping
  // the Mileage table is that it shouldn't need ANY mileage data loaded
  // just to populate this dropdown.
  const mileageBranchOptions = Array.from(new Set(employees.map((e) => e.assigned_branch).filter((b): b is string => !!b))).sort((a, b) => a.localeCompare(b));
  const mileageStatusOptions = Array.from(new Set(mileageEntries.map((e) => e.ticketStatus || "").filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const MILEAGE_PAYROLL_OPTIONS = ["Included", "On Hold"];
  // A day's mileage entries share one route total, so a missing photo on
  // ANY of a technician's tickets that day holds the WHOLE day, not just
  // the one ticket that's actually missing photos — same grouping key as
  // the reconciliation effect above and syncMileageFromTickets.
  const mileageDayKey = (entry: MileageEntry) => `${entry.profileId ?? entry.technicianName ?? ""}|${entry.workDate}`;
  const mileageHeldDayKeys = new Set(
    mileageEntries
      .filter((e) => e.source === "auto" && e.ticketNo && mileageTicketHasPhotos.get(e.ticketNo) === false)
      .map(mileageDayKey)
  );
  const mileageNoPhotosHold = (entry: MileageEntry) =>
    entry.source === "auto" && !!entry.ticketNo && mileageHeldDayKeys.has(mileageDayKey(entry));
  // Same rule the Payroll badge itself renders — persisted payroll_excluded
  // (manual OR the automatic no-photos hold once reconciled) OR'd with the
  // live photo-check result for entries not yet reconciled, so the filter
  // and the badge can never disagree about what a row currently shows.
  const mileageEntryIsOnHold = (entry: MileageEntry) => entry.payrollExcluded || mileageNoPhotosHold(entry);
  // Company-wide (ignores whatever's currently filtered on screen) —
  // "Notify On-Hold" button below. Only entries with a real linked
  // technician (profileId) can be notified; unlinked ones have nobody to
  // tell. Grouped so each technician gets ONE consolidated notification
  // listing every held ticket, not one ping per ticket.
  const mileageOnHoldByTechnician = (() => {
    const map = new Map<string, { profileId: string; name: string; items: { ticketNo: string; reason: "no_photos" | "manual" }[] }>();
    for (const entry of mileageEntries) {
      if (!entry.profileId || !mileageEntryIsOnHold(entry)) continue;
      const reason: "no_photos" | "manual" = entry.payrollExcluded && entry.payrollHoldReason === "manual" ? "manual" : "no_photos";
      const existing = map.get(entry.profileId) ?? { profileId: entry.profileId, name: mileageRowName(entry), items: [] };
      existing.items.push({ ticketNo: entry.ticketNo || "(no ticket #)", reason });
      map.set(entry.profileId, existing);
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  })();
  // Sub-filters (name/ticket/date/status/payroll) applied on top of the
  // already branch-scoped mileageTableEntries — branch itself is applied
  // server-side by the fetch effect below, not here (see mileageTableEntries'
  // own doc comment for why the table no longer reads from mileageEntries).
  const mileageFilteredEntries = (() => {
    const nameFilter = mileageNameFilter.trim().toLowerCase();
    const ticketFilter = mileageTicketFilter.trim().toLowerCase();
    return mileageTableEntries
      .filter((entry) => {
        if (nameFilter && !mileageRowName(entry).toLowerCase().includes(nameFilter)) return false;
        if (ticketFilter && !(entry.ticketNo || "").toLowerCase().includes(ticketFilter)) return false;
        if (mileageDateFromFilter && entry.workDate < mileageDateFromFilter) return false;
        if (mileageDateToFilter && entry.workDate > mileageDateToFilter) return false;
        if (mileageStatusFilter.size > 0 && !mileageStatusFilter.has(entry.ticketStatus || "")) return false;
        if (mileagePayrollFilter.size > 0) {
          const status = mileageEntryIsOnHold(entry) ? "On Hold" : "Included";
          if (!mileagePayrollFilter.has(status)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.workDate < b.workDate ? 1 : a.workDate > b.workDate ? -1 : 0));
  })();

  // Empty mileageSyncProfileId means "All Technicians". Always all-time —
  // no date range is ever passed to syncMileageFromTickets. One call
  // covering every target technician at once (that function fetches all
  // company tickets a single time and matches them by normalized name,
  // rather than a separate ticket query per technician) — already-synced
  // tickets are skipped via mileage_entries.ticket_id either way.
  const handleSyncMileage = async (branchOverride?: string) => {
    // branchOverride is only ever passed by the per-branch auto-sync effect
    // below — the manual Sync/Sync All button always calls this with no
    // argument, so it keeps respecting the Technician dropdown exactly as
    // before regardless of the Branch filter.
    const targets = mileageSyncProfileId
      ? mileageTechnicians.filter((t) => t.id === mileageSyncProfileId)
      : branchOverride
      ? mileageTechnicians.filter((t) => (t.assigned_branch || "Unassigned") === branchOverride)
      : mileageTechnicians;
    if (targets.length === 0) return;
    setSyncingMileage(true);
    setMileageSyncMessage(null);
    setMileageUnmatched([]);
    setMileageSyncProgress(null);
    const controller = new AbortController();
    mileageSyncAbortRef.current = controller;
    try {
      const contactInfo = await getTechnicianContactInfoByIds(targets.map((t) => t.id));
      const result = await syncMileageFromTickets({
        technicians: targets.map((t) => {
          const contact = contactInfo.get(t.id);
          return {
            profileId: t.id,
            fullName: t.full_name,
            branch: t.assigned_branch || "Unassigned",
            phone: contact?.phone,
            email: contact?.email,
            homeAddress: contact?.address,
          };
        }),
        onProgress: (done, total) => setMileageSyncProgress({ done, total }),
        signal: controller.signal,
      });
      const parts = [`${result.created} new ${result.created === 1 ? "entry" : "entries"} created`];
      if (result.recalculatedDays > 0) parts.push(`${result.recalculatedDays} ${result.recalculatedDays === 1 ? "day" : "days"} recalculated`);
      if (result.skipped > 0) parts.push(`${result.skipped} already synced`);
      if (result.errors.length > 0) parts.push(`${result.errors.length} skipped (${result.errors[0]}${result.errors.length > 1 ? `, +${result.errors.length - 1} more` : ""})`);
      if (targets.length > 1) parts.push(`across ${targets.length} technicians`);
      setMileageSyncMessage((result.stopped ? "Stopped — " : "") + parts.join(" — "));
      setMileageUnmatched(result.unmatchedTechnicians);
      // Recalculated-only days (e.g. the leg_mileage backfill) update
      // existing rows without creating any new ones — created alone would
      // miss those, leaving the table showing stale/blank values until a
      // manual refresh. Everything up to a Stop click already committed, so
      // this still applies even when result.stopped is true.
      if (result.created > 0 || result.recalculatedDays > 0) {
        setMileageEntries(await getMileageEntries());
        if (mileageBranchFilter) setMileageTableEntries(await getMileageEntries(mileageBranchFilter));
      }
    } catch (err) {
      setMileageSyncMessage(`Sync failed: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setSyncingMileage(false);
      setMileageSyncProgress(null);
      mileageSyncAbortRef.current = null;
    }
  };

  const handleStopMileageSync = () => {
    mileageSyncAbortRef.current?.abort();
  };

  // The Mileage tab's own table fetch — the actual load-time win: nothing
  // loads until a branch is picked, and then only that branch's rows come
  // down (see getMileageEntries(branch) in mileage.ts). mileageEntries
  // (full company) keeps loading separately in the background for the
  // no-photos reconciliation/Notify On-Hold/report export, unaffected.
  useEffect(() => {
    if (!mileageBranchFilter) { setMileageTableEntries([]); return; }
    let cancelled = false;
    setMileageTableLoading(true);
    getMileageEntries(mileageBranchFilter)
      .then((rows) => { if (!cancelled) setMileageTableEntries(rows); })
      .catch((err) => {
        console.error("Failed to load mileage entries for branch:", err);
        if (!cancelled) setMileageTableEntries([]);
      })
      .finally(() => { if (!cancelled) setMileageTableLoading(false); });
    return () => { cancelled = true; };
  }, [mileageBranchFilter]);

  // NOT auto-run on branch select or tab open (both removed — either was a
  // full, all-time rescan of that scope every time, a real source of the
  // RAM/CPU/traffic cost this was flagged for). Each ticket's mileage now
  // keeps itself current on its own the moment a real On-Site Check-In
  // event happens (see mileage.ts's syncMileageForTicketDay, wired into
  // tickets.ts's setTicketOnsiteCheckIn) — no page-load batch scan needed
  // to "catch it up." The manual Sync button below still exists as an
  // explicit, occasional safety net (e.g. after a bulk ServicePower import,
  // or to backfill days from before this event-driven path existed) —
  // never auto-fires.

  // Photos modal — fetches on demand, only for the one ticket just clicked,
  // not for every row up front (the Mileage table has no pagination and can
  // hold hundreds of entries). Re-firing for the same entry object (e.g.
  // clicking the same row's link twice) is harmless — listTicketPhotos just
  // runs again and overwrites with the same result.
  useEffect(() => {
    const entry = mileagePhotoModalEntry;
    if (!entry || !entry.ticketNo || !companyId) return;
    const ticketNo = entry.ticketNo;
    let cancelled = false;
    setMileagePhotoModalLoading(true);
    setMileagePhotoModalPhotos([]);
    (async () => {
      let photos: TicketPhoto[] = [];
      try {
        // TicketPhotos.tsx (the ticket detail page's "Attachments" tab and
        // the Mobile Tech App) both upload under category "service" —
        // .../tickets/{ticketNo}/service/... — not the bare ticket folder,
        // so this has to match that same subpath or listAll() finds
        // nothing (subfolders are prefixes, not items).
        photos = await listTicketPhotos(companyId, `${ticketNo}/service`);
      } catch (err) {
        console.error(`Failed to load photos for ticket ${ticketNo}:`, err);
      }
      if (!cancelled) {
        setMileagePhotoModalPhotos(photos);
        setMileagePhotoModalLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mileagePhotoModalEntry, companyId]);

  // Opens the delete-reason modal — the actual soft-delete happens in
  // handleConfirmDeleteMileageEntry once a reason is submitted.
  const handleDeleteMileageEntry = (entry: MileageEntry) => {
    setDeleteMileageEntryTarget(entry);
    setDeleteMileageReason("");
  };

  const handleConfirmDeleteMileageEntry = async () => {
    const entry = deleteMileageEntryTarget;
    if (!entry) return;
    setDeletingMileageEntryId(entry.id);
    try {
      await softDeleteMileageEntry(entry.id, deleteMileageReason, myProfileId, displayName || email || "Admin");
      setMileageEntries((prev) =>
        prev.map((e) =>
          e.id === entry.id
            ? { ...e, deletedAt: new Date().toISOString(), deletedByName: displayName || email || "Admin", deleteReason: deleteMileageReason.trim() || null }
            : e
        )
      );
      setDeleteMileageEntryTarget(null);
      setDeleteMileageReason("");
    } catch (err) {
      alert(`Failed to delete mileage entry: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setDeletingMileageEntryId(null);
    }
  };

  const handleRestoreMileageEntry = async (entry: MileageEntry) => {
    setRestoringMileageEntryId(entry.id);
    try {
      await restoreMileageEntry(entry.id);
      setMileageEntries((prev) =>
        prev.map((e) => (e.id === entry.id ? { ...e, deletedAt: null, deletedByName: null, deleteReason: null } : e))
      );
    } catch (err) {
      alert(`Failed to restore mileage entry: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setRestoringMileageEntryId(null);
    }
  };

  // Shared by the payroll-hold toggle and the no-photos reminder button
  // below — a mileage entry's audience is always the technician themselves
  // plus their resolved manager plus their branch's senior branch manager
  // (if any), never just the tech alone, since a held ticket's mileage is
  // as much a manager-visibility issue as a technician to-do.
  const resolveMileageNotifyRecipients = async (entry: MileageEntry): Promise<Set<string>> => {
    const allProfiles = await getCompanyUsers();
    const targetProfile = allProfiles.find((p) => p.id === entry.profileId);
    const recipientIds = new Set<string>([entry.profileId!]);
    if (targetProfile) {
      const manager = await resolveTeamLeadOrManager(targetProfile, allProfiles);
      if (manager) recipientIds.add(manager.id);

      const branch = (targetProfile.assigned_branch || entry.branch || "").trim().toLowerCase();
      if (branch) {
        const seniorBranchManager = allProfiles.find(
          (p) =>
            p.is_active &&
            (p.assigned_branch || "").trim().toLowerCase() === branch &&
            [p.role, ...(p.extra_roles ?? [])].some((r) => normalizeRole(r) === "SENIOR_BRANCH_MANAGER")
        );
        if (seniorBranchManager) recipientIds.add(seniorBranchManager.id);
      }
    }
    return recipientIds;
  };

  // "Send" button on a no-photos-held mileage row — a deliberate, one-off
  // nudge Accounting sends when THEY notice a hold, not an automatic ping
  // on every reconciliation pass (reconcileMileageNoPhotoHolds itself stays
  // silent — it can re-fire many times as photos trickle in, which would
  // spam the same people repeatedly). Reuses the exact recipient set and
  // "Accounting"-branded notification convention as the manual hold toggle
  // above, just with photos-specific wording and no confirm dialog — this
  // is a low-stakes reminder, not a payroll-affecting action.
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);
  const [reminderSentIds, setReminderSentIds] = useState<Set<string>>(new Set());
  const handleSendMileageReminder = async (entry: MileageEntry) => {
    if (!entry.profileId || !entry.ticketNo) return;
    setSendingReminderId(entry.id);
    try {
      const recipientIds = await resolveMileageNotifyRecipients(entry);
      const rowLabel = mileageRowName(entry);
      const body = `📸 Ticket ${entry.ticketNo} still needs photos uploaded — its mileage for ${entry.workDate} is on hold from payroll until photos are added. Please upload photos for this ticket as soon as possible.`;
      await Promise.all(
        Array.from(recipientIds).map((id) =>
          createNotification({
            recipientId: id,
            senderId: myProfileId,
            senderName: "Accounting",
            body,
            linkTo: `/m/tickets/ticket-list?ticketNo=${encodeURIComponent(entry.ticketNo!)}`,
          })
        )
      );
      void logModuleActivity({
        module: "accounting",
        actorName: displayName || email || "Admin",
        action: "mileage_photo_reminder_sent",
        targetType: "ticket",
        targetId: entry.ticketId ?? undefined,
        targetLabel: `${entry.ticketNo} — ${rowLabel}`,
      });
      setReminderSentIds((prev) => new Set(prev).add(entry.id));
      window.setTimeout(() => {
        setReminderSentIds((prev) => {
          const next = new Set(prev);
          next.delete(entry.id);
          return next;
        });
      }, 4000);
    } catch (err) {
      alert(`Failed to send reminder: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setSendingReminderId(null);
    }
  };

  // While on hold, a ticket never counts toward the technician's "Completed
  // Tickets" pay, even if it later becomes completed (see
  // getTechCompletedRepairCounts in techPayroll.ts) — but it's reversible,
  // not permanent: taking it off hold (clicking again) is a plain
  // correction, no confirm dialog, and it counts toward pay again from then
  // on. Still notifies (see below) so the technician/managers who were told
  // about the hold also hear when it's lifted.
  const handleTogglePayrollExclude = async (entry: MileageEntry) => {
    const excluding = !entry.payrollExcluded;
    const rowLabel = mileageRowName(entry);
    if (excluding) {
      const ok = window.confirm(
        `Put ${entry.ticketNo ? `ticket ${entry.ticketNo}` : "this ticket"} on hold for ${rowLabel}'s payroll?\n\n` +
          `While on hold, it won't count toward their pay even if the ticket is later marked completed — you can take it off hold again any time. ` +
          `${rowLabel}${entry.profileId ? ", their manager, and their senior branch manager" : ""} will be notified.`
      );
      if (!ok) return;
    }
    const actorName = displayName || email || "Admin";
    setPayrollExcludingId(entry.id);
    try {
      await setMileageEntryPayrollExcluded(entry.id, excluding, myProfileId, actorName);
      setMileageEntries((prev) =>
        prev.map((e) =>
          e.id === entry.id
            ? { ...e, payrollExcluded: excluding, payrollExcludedAt: excluding ? new Date().toISOString() : null, payrollExcludedByName: excluding ? actorName : null }
            : e
        )
      );
      void logModuleActivity({
        module: "accounting",
        actorName,
        action: excluding ? "mileage_ticket_payroll_hold" : "mileage_ticket_payroll_unhold",
        targetType: "ticket",
        targetId: entry.ticketId ?? undefined,
        targetLabel: `${entry.ticketNo || "Ticket"} — ${rowLabel}`,
      });
      // Notify the technician + their resolved manager + their senior branch
      // manager on EITHER direction — going on hold or coming off it again —
      // best-effort, never blocks the toggle itself. Nothing to notify for
      // an unlinked entry (no real profile behind it). Shown as coming from
      // "Accounting", not the individual admin who clicked it — this is a
      // department action, not a personal one.
      if (entry.profileId) {
        (async () => {
          try {
            const recipientIds = await resolveMileageNotifyRecipients(entry);
            const body = excluding
              ? `🚫 ${entry.ticketNo ? `Ticket ${entry.ticketNo}` : "A ticket"} (${entry.address}) was put on hold for payroll by Accounting.`
              : `✅ ${entry.ticketNo ? `Ticket ${entry.ticketNo}` : "A ticket"} (${entry.address}) was taken off hold for payroll by Accounting — it counts toward pay again.`;
            await Promise.all(
              Array.from(recipientIds).map((id) =>
                createNotification({
                  recipientId: id,
                  senderId: myProfileId,
                  senderName: "Accounting",
                  body,
                  // Ticket List (not Accounting Dashboard, which technicians
                  // can't open), pre-filtered to this ticket via ?ticketNo=
                  // (TicketList.tsx reads it on mount) — same deep-link
                  // convention as Part History's own ?uniqueId=.
                  linkTo: entry.ticketNo
                    ? `/m/tickets/ticket-list?ticketNo=${encodeURIComponent(entry.ticketNo)}`
                    : "/m/tickets/ticket-list",
                }).catch((err) => console.error("Failed to notify", id, err))
              )
            );
          } catch (err) {
            console.error("Failed to resolve/notify payroll hold recipients:", err);
          }
        })();
      }
    } catch (err) {
      alert(`Failed to update: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setPayrollExcludingId(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <BrandedLoader label="Loading accounting data…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="bg-red-900/30 border border-red-500/40 rounded-lg p-6 max-w-md text-center">
          <AlertCircle className="h-8 w-8 text-red-400 mx-auto mb-3" />
          <p className="text-red-300 font-semibold mb-1">Error loading data</p>
          <p className="text-slate-400 text-sm mb-4">{error}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              onClick={() => fetchData()}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded text-sm font-semibold transition"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Floating quick-nav — duplicates the top tab row as a left-edge
          panel so jumping between tabs doesn't need scrolling back up on a
          long page. Collapsed to icons-only by default (this page's tables
          are already wide); the chevron expands it to show labels too. */}
      <nav className="fixed left-3 top-1/2 z-40 flex -translate-y-1/2 flex-col gap-1 rounded-2xl border border-white/10 bg-slate-900/85 p-1.5 shadow-lg backdrop-blur-md motion-safe:transition-[width] motion-safe:duration-200">
        <button
          type="button"
          onClick={toggleSidebarExpanded}
          title={sidebarExpanded ? "Collapse" : "Expand"}
          className="flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
        >
          {sidebarExpanded ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        <div className="h-px bg-white/10 mx-1" />
        {shownTabs.map((tab) => {
          const Icon = tab.Icon;
          const badgeCount = 0;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              title={tab.label}
              className={`relative flex items-center gap-2 rounded-lg px-2 py-2 text-sm whitespace-nowrap transition-colors ${
                activeTab === tab.id
                  ? "bg-blue-500/20 text-blue-300"
                  : "text-slate-400 hover:bg-white/10 hover:text-slate-200"
              }`}
            >
              <span className="relative shrink-0">
                <Icon className="h-4 w-4" />
                {badgeCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white">
                    {badgeCount > 99 ? "99+" : badgeCount}
                  </span>
                )}
              </span>
              {sidebarExpanded && <span>{tab.label}</span>}
            </button>
          );
        })}
        {!techScoped && <div className="h-px bg-white/10 mx-1" />}
        {!techScoped && <Link
          to="/m/$module/$submodule"
          params={{ module: "admin", submodule: "user-management" }}
          title="User Management"
          className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm whitespace-nowrap text-slate-400 hover:bg-white/10 hover:text-slate-200 transition-colors"
        >
          <Users className="h-4 w-4 shrink-0" />
          {sidebarExpanded && <span>User Management</span>}
        </Link>}
      </nav>

      {/* Payroll Trend is a wide period-by-period table + graph: let it use the whole screen. */}
      <main className={`flex-1 min-w-0 ${activeTab === "payrollTrend" ? "max-w-none" : "max-w-[1600px]"} mx-auto w-full pl-16 pr-4 py-4`}>

        {/* Header */}
        <div className="mb-3">
          <div className="flex items-center gap-3">
            <button type="button" onClick={goBack} className="btn hover:bg-white/15">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="flex-1">
              <h1 className="text-xl font-bold">{sub.title}</h1>
              <p className="text-sm text-slate-400">{sub.description}</p>
            </div>
            {!techScoped && <button
              type="button"
              onClick={() => setActiveTab("overview")}
              className={`p-2 rounded hover:bg-white/10 transition ${activeTab === "overview" ? "text-blue-300 bg-white/10" : "text-slate-400 hover:text-white"}`}
              title="Activity Logs"
              aria-label="Activity Logs"
              aria-pressed={activeTab === "overview"}
            >
              <History className="h-4 w-4" />
            </button>}
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-x-1 gap-y-0 mb-4 border-b border-white/10">
          {shownTabs.map((tab) => {
            const Icon = tab.Icon;
            const badgeCount = 0;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1.5 text-xs border-b-2 transition whitespace-nowrap flex items-center gap-1.5 ${
                  activeTab === tab.id
                    ? "border-blue-500 text-blue-300"
                    : "border-transparent text-slate-400 hover:text-slate-300"
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
                {badgeCount > 0 && (
                  <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white">
                    {badgeCount > 99 ? "99+" : badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ── Activity Logs Tab (was Overview) — same filterable-table
             pattern as HrActivityLogPanel.tsx, over module_activity_log
             rows for "accounting" instead of hr_activity_log. ──────────── */}
        {activeTab === "overview" && (
          <div className="panel p-0 overflow-hidden">
            <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-sm">Activity Logs</h2>
                <p className="text-[10px] text-muted-foreground mt-0.5">Every action taken across the Accounting Dashboard — who did what, and when.</p>
              </div>
              {accountingActivityLoading && <Loader2 className="h-4 w-4 animate-spin text-slate-400 shrink-0" />}
            </div>

            <div className="px-4 py-3 border-b border-white/10 bg-white/5 flex flex-wrap items-end gap-3">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  value={activityLogSearch}
                  onChange={(e) => setActivityLogSearch(e.target.value)}
                  placeholder="Actor, target, or action…"
                  className="glass-input text-sm py-1.5 pl-8 pr-3 rounded-md w-56"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Actor</label>
                <select value={activityLogActorFilter} onChange={(e) => setActivityLogActorFilter(e.target.value)} className="glass-input text-sm py-1.5 px-3 rounded-md">
                  <option value="">All</option>
                  {activityLogActorOptions.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Action</label>
                <select value={activityLogActionFilter} onChange={(e) => setActivityLogActionFilter(e.target.value)} className="glass-input text-sm py-1.5 px-3 rounded-md">
                  <option value="">All</option>
                  {activityLogActionOptions.map((a) => <option key={a} value={a}>{moduleActivityActionLabel(a)}</option>)}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">From</label>
                <input type="date" value={activityLogFrom} onChange={(e) => setActivityLogFrom(e.target.value)} className="glass-input text-sm py-1.5 px-3 rounded-md" />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">To</label>
                <input type="date" value={activityLogTo} onChange={(e) => setActivityLogTo(e.target.value)} className="glass-input text-sm py-1.5 px-3 rounded-md" />
              </div>
              {(activityLogSearch || activityLogActionFilter || activityLogActorFilter || activityLogFrom || activityLogTo) && (
                <button
                  onClick={() => { setActivityLogSearch(""); setActivityLogActionFilter(""); setActivityLogActorFilter(""); setActivityLogFrom(""); setActivityLogTo(""); }}
                  className="btn text-sm px-3 py-1.5"
                >
                  Clear
                </button>
              )}
              <span className="ml-auto text-[10px] text-muted-foreground">{activityLogFiltered.length} entr{activityLogFiltered.length === 1 ? "y" : "ies"}</span>
            </div>

            <div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0">
                  <tr className="border-b border-white/10 bg-slate-900">
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase">Actor</th>
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase">Action</th>
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase">Target</th>
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase">Details</th>
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase">When</th>
                  </tr>
                </thead>
                <tbody>
                  {accountingActivityLoading ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground text-sm"><Loader2 className="h-4 w-4 animate-spin inline-block mr-2" /> Loading…</td></tr>
                  ) : activityLogFiltered.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground text-sm">
                        No activity recorded{activityLogSearch || activityLogActionFilter || activityLogActorFilter ? " matching these filters." : " yet."}
                      </td>
                    </tr>
                  ) : (
                    activityLogFiltered.map((e) => (
                      <tr key={e.id} className="border-b border-white/5 hover:bg-white/5">
                        <td className="px-4 py-3 font-medium whitespace-nowrap">{e.actorName ?? "Unknown"}</td>
                        <td className="px-4 py-3">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${ACCOUNTING_ACTION_BADGE_COLOR(e.action)}`}>{moduleActivityActionLabel(e.action)}</span>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground">{e.targetLabel ?? "—"}</td>
                        <td className="px-4 py-3 text-muted-foreground max-w-md text-xs" title={Object.keys(e.details).length ? JSON.stringify(e.details) : ""}>
                          {Object.keys(e.details).length === 0 ? "—" : (
                            <div className="space-y-0.5">
                              {Object.entries(e.details).slice(0, 8).map(([k, v]) => (
                                <div key={k} className="break-words">
                                  <span className="text-slate-400">{k.replace(/_/g, " ")}:</span>{" "}
                                  <span className={typeof v === "string" && v.includes(" → ") ? "text-amber-200" : "text-slate-300"}>{typeof v === "object" ? JSON.stringify(v) : String(v)}</span>
                                </div>
                              ))}
                              {Object.keys(e.details).length > 8 && <div className="text-slate-500">+{Object.keys(e.details).length - 8} more (hover)</div>}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{new Date(e.createdAt).toLocaleString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── Payroll Tab ──────────────────────────────────────────────────── */}
        {activeTab === "traineeMonitoring" && <TraineeMonitoringTab
          employees={employees}
          hireDates={new Map([...employeeInfoByProfileId].map(([id, info]) => [id, info.hireDate || ""]))}
          start={genStart} end={genEnd} setStart={setGenStart} setEnd={setGenEnd}
          search={traineeSearch} setSearch={setTraineeSearch}
          departments={traineeDepartments} setDepartments={setTraineeDepartments}
        />}
        {activeTab === "payroll" && (
          <div className="space-y-3">
            {bannerLocks.map(({ group, lock }) => {
              const st = lockStateOf(lock, lockClock);
              if (st.kind === "none") return null;
              // "US Office Payroll" — or just "Payroll" while one lock covers everyone (before 0518).
              const who = lock.grouped ? payrollLockGroupLabel(group) : "Payroll";
              const lockedForMe = isLockedFor(lock, { editorId: myProfileId }, lockClock);
              return (
                <div key={lock.id} className={`rounded-lg border px-3 py-2 text-xs ${
                  st.kind === "locked" ? "border-red-400/30 bg-red-500/10 text-red-200"
                  : st.kind === "reopened" ? "border-amber-400/30 bg-amber-500/10 text-amber-200"
                  : "border-sky-400/30 bg-sky-500/10 text-sky-200"
                }`}>
                  {st.kind === "locked" ? (
                    <>🔒 <b>{lock.grouped ? `${who} locked.` : "Locked."}</b> {who} for {formatLockPeriod(lock.periodStart, lock.periodEnd, formatISODate)} closed {formatCentral(lock.lockAt)}. {lock.grouped ? "Its employees are" : "Everything is"} view-only; Internal Notes stay open. An Admin can reopen it from Admin → Payroll Locks.</>
                  ) : st.kind === "reopened" ? (
                    <>
                      🔓 <b>{lock.grouped ? `${who} ` : ""}{isScopedReopen(st.scope) ? (lock.grouped ? "partly reopened" : "Partly reopened") : (lock.grouped ? "reopened" : "Reopened")}</b> until {formatCentral(st.until)} ({timeLeft(st.until, lockClock)} left){st.reason ? `: ${st.reason}` : ""}. It locks again by itself then.
                      {st.scope.areas.length > 0 && <> Only {st.scope.areas.map(payrollLockAreaLabel).join(", ")} can be changed.</>}
                      {lockedForMe && <> It isn't reopened for you, so it stays view-only.</>}
                    </>
                  ) : (
                    <>⏳ <b>{lock.grouped ? `${who} cutoff:` : "Payroll cutoff:"}</b> {formatCentral(st.lockAt)} ({timeLeft(st.lockAt, lockClock)} left). After that, nothing in {formatLockPeriod(lock.periodStart, lock.periodEnd, formatISODate)} can be changed{lock.grouped ? ` for ${who}` : ""}.</>
                  )}
                </div>
              );
            })}
            {/* Actions bar */}
            <div className="flex flex-wrap gap-3 items-center">
              <div className="flex items-center gap-2">
                <label className="text-xs text-slate-400 uppercase tracking-wide">Period</label>
                <select
                  value={isPayPeriod(genStart, genEnd) ? `${genStart}|${genEnd}` : ""}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const [start, end] = e.target.value.split("|");
                    setGenStart(start);
                    setGenEnd(end);
                  }}
                  className="bg-slate-800/50 border border-white/10 rounded-lg px-2 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                >
                  <option value="" disabled>Custom dates</option>
                  {payPeriodOptions.map((p, i) => (
                    <option key={p.start} value={`${p.start}|${p.end}`} className="bg-slate-900">
                      {formatISODate(p.start)} – {formatISODate(p.end)}{i === 0 ? " (current)" : ""}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={genStart}
                  max={genEnd || undefined}
                  onChange={(e) => setGenStart(e.target.value)}
                  className="bg-slate-800/50 border border-white/10 rounded-lg px-2 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
                <span className="text-slate-500 text-sm">to</span>
                <input
                  type="date"
                  value={genEnd}
                  min={genStart || undefined}
                  onChange={(e) => setGenEnd(e.target.value)}
                  className="bg-slate-800/50 border border-white/10 rounded-lg px-2 py-1.5 text-sm text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              {/* Generate Payroll itself lives inline with the employee table
                  now (next to Search) — see the "Employee table" section
                  below — so it's always right next to whichever nation's
                  rows it's about to act on. */}
              {!techScoped && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowAuditLog(!showAuditLog)}
                    className="px-3 py-1.5 text-xs bg-slate-700 hover:bg-slate-600 text-white rounded font-semibold transition flex items-center gap-2"
                  >
                    <LogOut className="h-4 w-4" />
                    Audit Log ({auditLog.length})
                  </button>
                  <ActivityLogPanel module="accounting" title="Accounting Activity Log" />
                </>
              )}
              {/* Currency toggle — Office Payroll only; Tech Payroll is
                  always US (forced by the effect above), so there's no PH
                  option to toggle to there. */}
              {activeTab === "payroll" && !techScoped && (
                <div className="ml-auto flex flex-col items-end gap-2">
                <div className="flex gap-2">
                  {(["USD", "PHP"] as const).map((cur) => (
                    <button
                      key={cur}
                      onClick={() => {
                        setSelectedCurrency(cur);
                        setDepartmentFilter(new Set());
                        setRoleFilter(new Set());
                        setRegHoursFilter(new Set());
                        setRateFilter(new Set());
                      }}
                      className={`px-3 py-1.5 text-xs rounded text-sm font-semibold transition ${
                        selectedCurrency === cur
                          ? "bg-blue-600 text-white"
                          : "bg-slate-700 text-slate-300 hover:bg-slate-600"
                      }`}
                    >
                      {cur === "USD" ? "US Payroll" : "PH Payroll"}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  {/* HR's promotion forms / wage-increase letters (red badge = completed, not marked Adjusted). */}
                  <NewPromotionsButton />
                  {/* People hired this pay period with their W-4 / Direct Deposit / I-9 (red badge = US new hires without a completed W-4). */}
                  <NewHiresFormsButton periodStart={genStart} periodEnd={genEnd} />
                </div>
                </div>
              )}
            </div>

            {/* Connect Gmail — one connection per region; payslip sends
                automatically use whichever region the recipient employee
                belongs to, regardless of which tab is currently active. */}
            {!techScoped && <div className="flex flex-wrap gap-3">
              {(["US", "PH"] as const).map((region) => {
                const status = gmailStatusByRegion[region];
                return (
                  <div key={region} className="flex items-center gap-2 px-3 py-2 bg-slate-900/50 border border-white/10 rounded-lg text-sm">
                    <Mail className={`h-4 w-4 shrink-0 ${status?.connected ? "text-green-400" : "text-slate-500"}`} />
                    <span className="text-xs text-slate-400 uppercase font-semibold">{region} Payroll:</span>
                    {status?.connected ? (
                      <>
                        <span className="text-slate-200" title={status.connectedByName ? `Connected by ${status.connectedByName}` : undefined}>
                          {status.connectedAccountName || "Unknown"}
                          {status.connectedEmail && <span className="text-slate-500"> ({status.connectedEmail})</span>}
                        </span>
                        {canConnectGmail && (
                          <button
                            type="button"
                            onClick={() => handleDisconnectGmail(region)}
                            disabled={disconnectingGmailRegion === region}
                            className="text-red-300 hover:text-red-200 disabled:opacity-40 disabled:no-underline text-xs underline ml-1"
                          >
                            {disconnectingGmailRegion === region ? "Disconnecting…" : "Disconnect"}
                          </button>
                        )}
                      </>
                    ) : canConnectGmail ? (
                      <button
                        type="button"
                        onClick={() => handleConnectGmail(region)}
                        disabled={connectingGmailRegion === region}
                        className="text-blue-300 hover:text-blue-200 text-xs underline disabled:opacity-50"
                      >
                        {connectingGmailRegion === region ? "Connecting…" : "Connect Gmail"}
                      </button>
                    ) : (
                      <span className="text-slate-500 text-xs">Not connected — ask an Admin</span>
                    )}
                  </div>
                );
              })}
            </div>}

            {/* Summary cards — scoped to the active nation (US or PH), not
                the combined US total. */}
            {(() => {
              const displayTotal = techScoped
                ? displayRows.reduce((s, r) => s + r.grossPayUSD, 0)
                : effectiveCurrency === "USD" ? totalUSOfficePayroll : totalPHPayroll;
              return (
                <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
                  <div className="bg-slate-900/50 border border-white/10 rounded-lg p-3">
                    <p className="text-xs text-slate-400 mb-1">Total Payroll (Period)</p>
                    <p className="text-xl font-bold text-green-300">{fmt(displayTotal)}</p>
                  </div>
                  <div className="bg-slate-900/50 border border-white/10 rounded-lg p-3">
                    <p className="text-xs text-slate-400 mb-1">Employees</p>
                    <p className="text-xl font-bold text-blue-300">{displayRows.length}</p>
                    <p className="text-xs text-slate-500 mt-1">Active in {effectiveCurrency === "USD" ? "US" : "PH"}</p>
                  </div>
                  <div className="bg-slate-900/50 border border-white/10 rounded-lg p-3">
                    <p className="text-xs text-slate-400 mb-1">Overtime Pay</p>
                    <p className="text-xl font-bold text-orange-300">
                      {fmt(displayRows.reduce((s, r) => s + r.overtimeHours * r.hourlyRateUSD * 1.5, 0))}
                    </p>
                  </div>
                  <div className="bg-slate-900/50 border border-white/10 rounded-lg p-3">
                    <p className="text-xs text-slate-400 mb-1">Avg per Employee</p>
                    <p className="text-xl font-bold text-purple-300">
                      {fmt(displayRows.length > 0 ? displayTotal / displayRows.length : 0)}
                    </p>
                  </div>
                </div>
              );
            })()}

            {/* Audit Log */}
            {showAuditLog && (
              <div className="bg-slate-900/50 border border-white/10 rounded-lg p-3 max-h-80 overflow-y-auto">
                <h3 className="text-sm font-bold text-white mb-3 flex items-center gap-2">
                  <LogOut className="h-4 w-4" />
                  Payroll Audit Log
                </h3>
                {auditLog.length === 0 ? (
                  <p className="text-slate-500 text-sm">No audit entries yet.</p>
                ) : (
                  <div className="space-y-2">
                    {auditLog.map((log, idx) => (
                      <div key={idx} className="bg-slate-800/50 rounded p-3 border border-white/5">
                        <div className="flex justify-between items-start gap-3">
                          <div>
                            <p className="text-xs font-semibold text-white">
                              {log.action}: {log.employee_name}
                            </p>
                            {log.details && (
                              <p className="text-xs text-slate-400 mt-0.5">{log.details}</p>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs text-slate-500">
                              {new Date(log.created_at).toLocaleString()}
                            </p>
                            {log.amount != null && (
                              <p className="text-xs text-green-300 font-semibold">
                                ${log.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Employee table */}
            <div className="bg-slate-900/50 border border-white/10 rounded-lg overflow-x-auto">
              <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between">
                <span className="text-sm font-semibold">
                  {techScoped ? "Tech Payroll — view only" : `${effectiveCurrency === "USD" ? "Office" : "PH"} Employee Payroll — Current Period`}
                </span>
                <span className="flex items-center gap-2">
                  {(notReviewedCount > 0 || notReviewedOnly) && (
                    <button
                      type="button"
                      onClick={() => setNotReviewedOnly((v) => !v)}
                      aria-pressed={notReviewedOnly}
                      title={notReviewedOnly ? "Show everyone again" : "Show only the people still waiting on a review"}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold transition ${
                        notReviewedOnly
                          ? "border-amber-400 bg-amber-500 text-slate-950 hover:bg-amber-400"
                          : "border-amber-400/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${notReviewedOnly ? "bg-slate-950" : "bg-amber-400 animate-pulse"}`} />
                      {notReviewedCount} not reviewed{notReviewedOnly ? " · showing only these ✕" : ""}
                    </button>
                  )}
                  <span className="text-xs text-slate-400">{visibleRows.length} employees</span>
                </span>
              </div>
              <div className="px-3 py-2 border-b border-white/10 flex items-end justify-between gap-3 flex-wrap">
                <div>
                  <label className="block text-[10px] text-slate-400 uppercase mb-1">Search</label>
                  <input
                    type="text"
                    value={employeeSearch}
                    onChange={(e) => setEmployeeSearch(e.target.value)}
                    placeholder="Search employee..."
                    className="w-full max-w-sm bg-slate-800/50 border border-white/10 rounded-lg px-2 py-1.5 text-white text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
                {!techScoped && <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={downloadFilteredAttendance}
                    disabled={loading || generating || attendanceExportProgress !== null || checkedVisibleRows.length === 0 || !genStart || !genEnd || genStart > genEnd}
                    title="Download checked employees matching the current filters, with one worksheet per employee"
                    className="px-3 py-1.5 text-xs bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white rounded font-semibold transition flex items-center gap-2"
                  >
                    {attendanceExportProgress ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                    <span aria-live="polite">{attendanceExportProgress ? `Exporting ${attendanceExportProgress.done}/${attendanceExportProgress.total}` : "Download Excel"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEmailAllPayslips(checkedVisibleRows)}
                    disabled={emailAllProgress !== null || sendingPayslipId !== null || !gmailStatus?.connected || checkedVisibleRows.length === 0 || !genStart || !genEnd || genStart > genEnd}
                    title={gmailStatus?.connected ? "Email the payslip to every checked employee shown (current filters)" : "Connect Gmail above first"}
                    className="px-3 py-1.5 text-xs bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded font-semibold transition flex items-center gap-2"
                  >
                    {emailAllProgress ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    <span aria-live="polite">
                      {emailAllProgress ? `Emailing ${emailAllProgress.done}/${emailAllProgress.total}` : `Email All Payslips (${checkedVisibleRows.filter((r) => r.grossPayUSD > 0).length})`}
                    </span>
                  </button>
                  {emailAllConfirm && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setEmailAllConfirm(null)}>
                      <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="email-all-title"
                        className="w-full max-w-lg rounded-xl border border-white/10 bg-slate-900 p-5 text-left shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <h3 id="email-all-title" className="text-lg font-bold text-white">Send payslip emails?</h3>
                        <p className="mt-1 text-sm text-slate-300">
                          This emails <span className="font-semibold text-white">{emailAllConfirm.targets.length}</span> employee{emailAllConfirm.targets.length === 1 ? "" : "s"} their payslip for{" "}
                          <span className="font-semibold text-white">{genStart} to {genEnd}</span>
                          {gmailStatus?.connectedEmail ? <> from <span className="font-semibold text-white">{gmailStatus.connectedEmail}</span></> : null}.
                          {" "}Emails can't be taken back once sent.
                        </p>
                        <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Will receive an email</p>
                        <ul className="mt-1 max-h-56 divide-y divide-white/5 overflow-y-auto rounded-lg border border-white/10 bg-slate-950/40 text-sm">
                          {emailAllConfirm.targets.map((r) => (
                            <li key={r.employee.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
                              <span className="min-w-0 truncate text-slate-200">
                                {r.employee.full_name} <span className="text-slate-500">· {r.employee.email}</span>
                              </span>
                              <span className="shrink-0 tabular-nums text-green-300">{fmt(r.grossPayUSD)}</span>
                            </li>
                          ))}
                        </ul>
                        {emailAllConfirm.skipped.length > 0 && (
                          <p className="mt-2 text-xs text-amber-300">
                            Skipped ({emailAllConfirm.skipped.length}) — $0 gross pay, no email on file, or a State match not saved yet (open their Tech Activity Report first):{" "}
                            {emailAllConfirm.skipped.slice(0, 8).map((r) => r.employee.full_name).join(", ")}
                            {emailAllConfirm.skipped.length > 8 ? `, +${emailAllConfirm.skipped.length - 8} more` : ""}
                          </p>
                        )}
                        <div className="mt-4 flex justify-end gap-2">
                          <button type="button" onClick={() => setEmailAllConfirm(null)} className="rounded-lg bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-600">
                            Cancel
                          </button>
                          <button
                            type="button"
                            autoFocus
                            onClick={() => void runEmailAllPayslips(emailAllConfirm.targets)}
                            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                          >
                            <Send className="h-4 w-4" /> Yes, send {emailAllConfirm.targets.length} email{emailAllConfirm.targets.length === 1 ? "" : "s"}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                <button
                  type="button"
                  onClick={() => void generatePayroll()}
                  disabled={
                    generating ||
                    generationRows.length === 0 ||
                    !genStart ||
                    !genEnd ||
                    genStart > genEnd
                  }
                  title={[
                    `Generates the ${generationEmployeeCount} ticked employee${generationEmployeeCount === 1 ? "" : "s"} shown in the table.`,
                    tickedHiddenCount > 0
                      ? `${tickedHiddenCount} ticked employee${tickedHiddenCount === 1 ? " is" : "s are"} hidden by the filters and won't be generated this time.`
                      : "",
                    matchesExistingRun ? "A payroll run already exists for these dates — only these employees' payslips in it are recomputed; everyone else's saved payslip is kept." : "",
                  ].filter(Boolean).join(" ")}
                  className="px-3 py-1.5 text-xs bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white rounded font-semibold transition flex items-center gap-2 shrink-0"
                >
                  {generating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : matchesExistingRun ? (
                    <RefreshCw className="h-4 w-4" />
                  ) : (
                    <DollarSign className="h-4 w-4" />
                  )}
                  {generating ? "Generating…" : `Generate Payroll (${generationEmployeeCount})`}
                </button>
                </div>}
              </div>
                <table className="w-full text-xs min-w-[900px]">
                  <thead>
                    <tr className="border-b border-white/10 bg-white/5">
                      <th className="px-3 py-2 text-center text-xs text-slate-400 uppercase w-10">
                        {!techScoped && <input
                          type="checkbox"
                          title="Include/exclude all visible employees from payroll generation"
                          checked={visibleRows.length > 0 && visibleRows.every((r) => !r.employee.payrollExcluded)}
                          onChange={() => {
                            const nextIncluded = !(visibleRows.length > 0 && visibleRows.every((r) => !r.employee.payrollExcluded));
                            visibleRows.forEach((r) => {
                              if (r.employee.payrollExcluded !== nextIncluded) return;
                              void handleTogglePayrollExcluded(r.employee.id, !nextIncluded);
                            });
                          }}
                          className="h-4 w-4 accent-blue-600 cursor-pointer"
                        />}
                      </th>
                      <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">
                        <button
                          type="button"
                          onClick={toggleNameSort}
                          title="Sort by name"
                          className="flex items-center gap-1 hover:text-white transition"
                        >
                          Name
                          <span className="text-[10px]">{nameSort === "asc" ? "▲" : nameSort === "desc" ? "▼" : "⇅"}</span>
                        </button>
                      </th>
                      {effectiveCurrency === "USD" && (
                        <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Branch</th>
                      )}
                      <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">
                        <span className="inline-flex items-center">
                          Department
                          <TicketColumnFilter
                            options={departmentOptions}
                            selected={departmentFilter}
                            onChange={setDepartmentFilter}
                            label="Filter by Department"
                          />
                        </span>
                      </th>
                      <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">
                        <span className="inline-flex items-center">
                          Role
                          <TicketColumnFilter
                            options={roleOptions}
                            selected={roleFilter}
                            onChange={setRoleFilter}
                            label="Filter by Role"
                          />
                        </span>
                      </th>
                      <th className="px-3 py-2 text-center text-xs text-slate-400 uppercase">
                        <span className="inline-flex items-center justify-center">
                          Reg. Hours
                          <TicketColumnFilter
                            options={regHoursOptions}
                            selected={regHoursFilter}
                            onChange={setRegHoursFilter}
                            label="Filter by Reg. Hours"
                          />
                        </span>
                      </th>
                      <th className="px-3 py-2 text-center text-xs text-slate-400 uppercase" title="Reg. Hours + OT Hours">Total Hours</th>
                      <th className="px-3 py-2 text-center text-xs text-slate-400 uppercase">OT Hours</th>
                      <th className="px-3 py-2 text-center text-xs text-slate-400 uppercase" title="Scheduled meal break — a fixed per-shift amount, not a period total">Meal Time</th>
                      <th className="px-3 py-2 text-center text-xs text-slate-400 uppercase">
                        <span className="inline-flex items-center justify-center">
                          Rate
                          <TicketColumnFilter
                            options={rateOptions}
                            selected={rateFilter}
                            onChange={setRateFilter}
                            label="Filter by Rate"
                          />
                        </span>
                      </th>
                      <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Gross Pay</th>
                      <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Payslip</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.length === 0 ? (
                      <tr>
                        <td colSpan={payrollColCount} className="px-4 py-8 text-center text-slate-500 text-sm">
                          No {effectiveCurrency === "USD" ? "Office" : "PH"} employees found.
                        </td>
                      </tr>
                    ) : (
                      visibleRowsByDepartment.map((group) => (
                        <Fragment key={group.department}>
                          <tr className="bg-white/[0.03]">
                            {/* Check / uncheck everyone in this department — same as the header checkbox, for one department. */}
                            <td className="px-3 py-1.5 text-center">
                              {!techScoped && <input
                                type="checkbox"
                                title={`Include/exclude everyone in ${group.department}`}
                                checked={group.rows.length > 0 && group.rows.every((r) => !r.employee.payrollExcluded)}
                                ref={(el) => {
                                  if (el) {
                                    const included = group.rows.filter((r) => !r.employee.payrollExcluded).length;
                                    el.indeterminate = included > 0 && included < group.rows.length;
                                  }
                                }}
                                onChange={() => {
                                  const nextIncluded = !(group.rows.length > 0 && group.rows.every((r) => !r.employee.payrollExcluded));
                                  group.rows.forEach((r) => {
                                    if (r.employee.payrollExcluded !== nextIncluded) return;
                                    void handleTogglePayrollExcluded(r.employee.id, !nextIncluded);
                                  });
                                }}
                                className="h-4 w-4 accent-blue-600 cursor-pointer"
                              />}
                            </td>
                            <td colSpan={payrollColCount - 1} className="px-3 py-1.5 text-xs text-xs font-bold text-blue-300 uppercase tracking-wide">
                              {group.department} <span className="text-slate-500 font-normal normal-case">({group.rows.length})</span>
                              {(() => {
                                const pending = new Set(group.rows.filter(needsReview).map((r) => r.employee.id)).size;
                                return pending > 0 ? (
                                  <span className="ml-2 rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold normal-case tracking-normal text-amber-300">
                                    {pending} not reviewed
                                  </span>
                                ) : null;
                              })()}
                            </td>
                          </tr>
                          {group.rows.map((row) => (
                            <tr
                              key={row.employee.id}
                              className={`border-b border-white/5 hover:bg-white/5 ${row.employee.payrollExcluded && !needsReview(row) ? "opacity-50" : ""} ${needsReview(row) ? "bg-amber-500/[0.08] shadow-[inset_4px_0_0_0_rgb(245,158,11)]" : ""}`}
                            >
                              <td className="px-3 py-2 text-center">
                                {!techScoped && <input
                                  type="checkbox"
                                  title="Include in payroll generation"
                                  checked={!row.employee.payrollExcluded}
                                  onChange={(e) => handleTogglePayrollExcluded(row.employee.id, !e.target.checked)}
                                  className="h-4 w-4 accent-blue-600 cursor-pointer"
                                />}
                              </td>
                              <td className="px-3 py-2 font-medium">
                                <button
                                  type="button"
                                  disabled={periodDataLoading > 0}
                                  onClick={() => { setDetailEmployee(row.employee); setWizardStep(techScoped ? "activity" : "detail"); }}
                                  title={
                                    periodDataLoading > 0
                                      ? "Still loading this period's attendance/ticket data — wait a moment so the numbers shown are final, not a partial snapshot."
                                      : `assigned_branch: ${row.employee.assigned_branch || "(blank)"} · profile id: ${row.employee.id}`
                                  }
                                  className="text-blue-400 hover:text-blue-300 hover:underline disabled:opacity-50 disabled:cursor-wait disabled:no-underline"
                                >
                                  {row.employee.full_name}
                                </button>
                                {periodDataLoading > 0 && (
                                  <Loader2 className="ml-1 inline h-3 w-3 animate-spin text-slate-500" />
                                )}
                                {row.employee.isTrainee && (
                                  <span className="ml-1.5 shrink-0 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-300">Trainee</span>
                                )}
                                {!row.employee.isActive && (() => {
                                  const change = statusChanges.get(row.employee.id);
                                  const deactivatedOn = change?.action === "user_deactivated" ? change.date ?? change.at : null;
                                  return (
                                    <span
                                      className="ml-1.5 shrink-0 rounded-full border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-red-300"
                                      title="Deactivated since this row was pulled up — still shown because they have hours owed for this period."
                                    >
                                      Deactivated{deactivatedOn ? ` · ${formatISODate(deactivatedOn, { year: "numeric", month: "short", day: "numeric" })}` : ""}
                                    </span>
                                  );
                                })()}
                                {(() => {
                                  const mark = reviewMarks.get(row.employee.id);
                                  const sentAt = sentMarks.get(row.employee.id);
                                  return mark ? (
                                    <div className="mt-0.5 text-[10px] leading-tight" title={`Reviewed by ${mark.reviewedByName || "—"} on ${new Date(mark.reviewedAt).toLocaleString()}`}>
                                      <span className="flex items-center gap-1 text-green-400">
                                        ✓ Reviewed {new Date(mark.reviewedAt).toLocaleDateString()}
                                        {!techScoped && <button
                                          type="button"
                                          onClick={async () => {
                                            try { await clearPayrollReviewMark(row.employee.id, genStart, genEnd); await loadReviewMarks(); }
                                            catch (err) { toast.error(err instanceof Error ? err.message : "Failed to clear the review mark."); }
                                          }}
                                          title="Clear reviewed mark"
                                          className="text-slate-500 hover:text-red-300 leading-none"
                                        >
                                          ×
                                        </button>}
                                      </span>
                                      <div className="text-slate-500">Period: {genStart} to {genEnd}</div>
                                      <div className="text-slate-500">By: {mark.reviewedByName || "—"}</div>
                                      {sentAt ? (
                                        <div className="text-blue-400" title={`Payslip sent ${new Date(sentAt).toLocaleString()}`}>
                                          ✓ Sent {new Date(sentAt).toLocaleDateString()}
                                        </div>
                                      ) : (
                                        <div className="text-amber-400">Reviewed, not sent yet</div>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="mt-0.5 text-[10px] leading-tight">
                                      <span className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-amber-400/60 bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-300">
                                        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> Not reviewed
                                      </span>
                                      {sentAt && (
                                        <span className="block text-blue-400" title={`Payslip sent ${new Date(sentAt).toLocaleString()}`}>
                                          ✓ Sent {new Date(sentAt).toLocaleDateString()}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })()}
                              </td>
                              {effectiveCurrency === "USD" && (
                                <td className="px-3 py-2 text-slate-300">
                                  {row.employee.assigned_branch || "—"}
                                </td>
                              )}
                              <td className="px-3 py-2 text-slate-300">
                                {row.employee.department || "—"}
                              </td>
                              <td className="px-3 py-2 text-slate-300">
                                <span className="inline-flex items-center gap-1.5">
                                  {roleTypeLabel(row.employee)}
                                  <span className="inline-flex shrink-0 flex-col items-center gap-1">
                                    {row.employee.tierLevel && (
                                      <span className="rounded-full border border-yellow-500/40 bg-yellow-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-yellow-300">
                                        {row.employee.tierLevel}
                                      </span>
                                    )}
                                    {isCarIqEligible(row.employee.role, row.employee.extraRoles) && (() => {
                                      const hasCarIq = employeeInfoByProfileId.get(row.employee.id)?.hasCarIq;
                                      const label = hasCarIq === true ? "With CarIQ" : hasCarIq === false ? "No CarIQ" : "CarIQ status not recorded";
                                      return (
                                        <span
                                          title={label}
                                          aria-label={label}
                                          className={`rounded-full border px-1.5 py-0.5 text-[9px] font-semibold tracking-wide ${
                                            hasCarIq === true
                                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                              : hasCarIq === false
                                                ? "border-red-500/40 bg-red-500/10 text-red-300"
                                                : "border-slate-500/40 bg-slate-500/10 text-slate-400"
                                          }`}
                                        >
                                          {hasCarIq === true ? "wCIQ" : hasCarIq === false ? "nCIQ" : "?"}
                                        </span>
                                      );
                                    })()}
                                  </span>
                                </span>
                              </td>
                              <td className="px-3 py-2 text-center text-slate-300">
                                {row.hoursWorked.toFixed(3)}
                              </td>
                              <td className="px-3 py-2 text-center text-slate-300">
                                {(row.hoursWorked + row.overtimeHours).toFixed(3)}
                              </td>
                              <td className="px-3 py-2 text-center text-orange-300">
                                {row.overtimeHours.toFixed(3)}
                              </td>
                              <td className="px-3 py-2 text-center text-slate-400">
                                {row.employee.mealMinutes ? `${row.employee.mealMinutes} min` : "—"}
                              </td>
                              <td className="px-3 py-2 text-center text-slate-300" title={row.compensationType === "fixed" && row.annualSalary ? `$${perCutoffSalary(row.annualSalary, row.employee.country === "PH").toFixed(2)}/cutoff` : undefined}>
                                {rateLabel(row)}
                                {!row.mixedPay && row.fixedPaidDays != null && (
                                  <div className="text-[10px] text-amber-300" title="Worked days plus eligible approved paid PTO; each date counts once.">
                                    {row.fixedPaidDays} of 10 paid days
                                  </div>
                                )}
                                {row.techGuaranteedPaidDays != null && (
                                  <div className="text-[10px] text-amber-300" title="This cutoff's salary guarantee counts worked dates and eligible approved PTO dates once, capped at 10 paid days.">
                                    {row.techGuaranteedPaidDays} of 10 paid days
                                    <span className="block text-slate-400">
                                      {row.techGuaranteedWorkedDays ?? 0} worked / {Math.max(row.techGuaranteedPaidDays - (row.techGuaranteedWorkedDays ?? 0), 0)} PTO
                                    </span>
                                  </div>
                                )}
                                {row.mixedPay && (
                                  <div className="text-[10px] text-amber-300" title={`Hourly pay $${row.mixedPay.hourlyPay.toFixed(2)} + fixed salary $${row.mixedPay.fixedPay.toFixed(2)}/cutoff, before manual deductions`}>
                                    Hourly + {row.mixedPay.paidDays} of 10 fixed days
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold text-green-300">
                                {/* With adjustments the Net (below) is the payout, so it's the green one and gross is muted. */}
                                <span className={adjustmentsFor(row.employee, row.isTechPortion).length ? "font-normal text-slate-400" : undefined}>
                                  {fmt(row.grossPayUSD)}
                                </span>
                                {(() => {
                                  const lines = resolveAdjustmentLines(adjustmentsFor(row.employee, row.isTechPortion), row.grossPayUSD);
                                  if (!lines.length) return null;
                                  const sums = sumPayrollAdjustments(lines);
                                  return (
                                    <div
                                      className="text-[10px] font-normal leading-tight"
                                      title={lines.map((l) => `${l.kind === "reimbursement" ? "+" : "−"}${fmt(l.amount)} ${l.kind === "tax" ? (l.percent != null ? `Tax ${l.percent}%` : "Tax") : ""}${l.description ? ` ${l.description}` : ""}`).join("\n")}
                                    >
                                      <span className={sums.net < 0 ? "text-red-300" : "text-emerald-300"}>
                                        {sums.net < 0 ? "−" : "+"}{fmt(Math.abs(sums.net))} adj.
                                      </span>
                                      <span className="block text-xs font-bold text-green-300">Net {fmt(row.grossPayUSD + sums.net)}</span>
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                {!techScoped && <button
                                  type="button"
                                  onClick={() => openPayslipPreview(row)}
                                  disabled={!genStart || !genEnd}
                                  title="See the payslip exactly as it would be emailed"
                                  className="mr-1.5 inline-flex items-center gap-1 px-2.5 py-1.5 bg-indigo-600/80 hover:bg-indigo-500 disabled:opacity-40 text-white rounded text-xs font-medium transition"
                                >
                                  <Eye className="h-3 w-3" />
                                  Preview
                                </button>}
                                {!techScoped && <button
                                  type="button"
                                  onClick={() => handleSendPayslip(row)}
                                  disabled={sendingPayslipId === row.employee.id || !gmailStatus?.connected}
                                  title={gmailStatus?.connected ? "Optional — email a copy of this payslip to the employee" : "Connect Gmail above first"}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-700 hover:bg-slate-600 disabled:opacity-40 text-white rounded text-xs font-medium transition"
                                >
                                  <Send className="h-3 w-3" />
                                  {sendingPayslipId === row.employee.id ? "Sending…" : "Send"}
                                </button>}
                              </td>
                            </tr>
                          ))}
                        </Fragment>
                      ))
                    )}
                  </tbody>
                  {visibleRows.length > 0 && (
                    <tfoot>
                      <tr className="border-t border-white/20 bg-white/5">
                        <td colSpan={payrollColCount - 3} className="px-3 py-2 text-sm font-semibold text-slate-300">
                          Total
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-green-300">
                          {fmt(visibleTotalUSD)}
                        </td>
                        <td />
                        <td />
                      </tr>
                    </tfoot>
                  )}
                </table>
                {previewRow && (
                  <PayslipPreviewModal
                    name={previewRow.employee.full_name}
                    subtitle={[(previewRow.isTechPortion ? "Technician" : previewRow.employee.department || ""), previewRow.employee.assigned_branch, `${genStart} to ${genEnd}`].filter(Boolean).join(" · ")}
                    pages={previewPages[payslipCacheKey(previewRow)] ?? null}
                    index={previewIndex}
                    total={previewOrder.length}
                    onPrev={() => stepPreview(-1)}
                    onNext={() => stepPreview(1)}
                    onClose={() => setPreviewRowKey(null)}
                    onSend={() => void handleSendPayslip(previewRow)}
                    sending={sendingPayslipId === previewRow.employee.id}
                    fileName={`Payslip_${previewRow.employee.full_name.replace(/[^\w.-]+/g, "_")}_${genStart}_to_${genEnd}.pdf`}
                    warning={statePendingStates(previewRow).length ? `State match not saved yet (${statePendingStates(previewRow).join(", ")}): this payslip still shows the company rate. Open ${previewRow.employee.full_name}'s Tech Activity Report once — it locks the State amount in — and the payslip updates.` : null}
                    sendDisabledReason={statePendingStates(previewRow).length ? "Save the State match first." : !gmailStatus?.connected ? "Connect Gmail above to send." : previewRow.grossPayUSD <= 0 ? "Nothing to send — gross pay is $0.00." : null}
                  />
                )}
            </div>
          </div>
        )}

        {/* ── Mileage Tab ──────────────────────────────────────────────────── */}
        {activeTab === "mileage" && (
          <div className="space-y-6">
            <h2 className="text-lg font-bold text-white">Total Mileage</h2>

            {/* Auto-sync from tickets */}
            <div className="bg-slate-900/50 border border-white/10 rounded-lg p-4">
              <p className="text-sm font-semibold text-white mb-1">Sync from Tickets</p>
              <p className="text-xs text-slate-400 mb-3">
                Runs automatically for the selected branch's technicians (including anyone with Technician as a 2nd or 3rd role) the first time you pick that branch below, pulling every ticket ever assigned to them — any status, not just completed, no date range, always all-time. One mileage entry per ticket, using the same office-to-customer distance calculator as the ticket map. Already-synced tickets are always skipped, so it's safe to re-run. Use the Technician dropdown (or "Sync All" with no branch selected) for a manual company-wide sync instead.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <label className="space-y-1.5 text-sm text-slate-200">
                  <span className="block text-xs uppercase tracking-[0.08em] text-slate-400">Technician</span>
                  <select
                    value={mileageSyncProfileId}
                    onChange={(e) => setMileageSyncProfileId(e.target.value)}
                    className="glass-input w-full text-sm px-2 py-1.5"
                  >
                    <option value="">All Technicians ({mileageTechnicians.length})</option>
                    {mileageTechnicians.map((t) => (
                      <option key={t.id} value={t.id}>{t.full_name} — {t.assigned_branch || "Unassigned"}</option>
                    ))}
                  </select>
                </label>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void handleSyncMileage()}
                    disabled={syncingMileage || mileageTechnicians.length === 0}
                    className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded-lg text-sm font-semibold transition flex items-center justify-center gap-2"
                  >
                    {syncingMileage && <Loader2 className="h-4 w-4 animate-spin" />}
                    {mileageSyncProfileId ? "Sync" : "Sync All"}
                  </button>
                  {syncingMileage && (
                    <button
                      onClick={handleStopMileageSync}
                      title="Stop after the day currently in progress finishes — nothing already saved is undone"
                      className="px-3 py-2 border border-red-500/40 text-red-300 hover:bg-red-500/10 rounded-lg text-sm font-semibold transition"
                    >
                      Stop
                    </button>
                  )}
                </div>
              </div>
              {syncingMileage && mileageSyncProgress && mileageSyncProgress.total > 0 && (
                <div className="mt-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 mb-1">
                    <span>Recalculating routes…</span>
                    <span>{mileageSyncProgress.done} / {mileageSyncProgress.total} days</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-blue-500 transition-[width] duration-200"
                      style={{ width: `${Math.min(100, Math.round((mileageSyncProgress.done / mileageSyncProgress.total) * 100))}%` }}
                    />
                  </div>
                </div>
              )}
              {mileageSyncMessage && (
                <p className="mt-3 text-xs text-slate-300">{mileageSyncMessage}</p>
              )}
              {mileageUnmatched.length > 0 && (
                <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2">
                  <button
                    type="button"
                    onClick={() => setMileageUnmatchedExpanded((v) => !v)}
                    className="w-full flex items-center justify-between gap-2 text-left"
                  >
                    <span className="text-xs font-semibold text-amber-300">
                      {mileageUnmatched.length} technician name{mileageUnmatched.length === 1 ? "" : "s"} on synced tickets don't match any technician's profile
                    </span>
                    {mileageUnmatchedExpanded ? <ChevronDown className="h-3.5 w-3.5 text-amber-300 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 text-amber-300 shrink-0" />}
                  </button>
                  {mileageUnmatchedExpanded && (
                    <>
                      <p className="mt-1.5 text-xs text-amber-200/90">
                        Still synced below under their raw ticket name, just not linked to a real account:
                      </p>
                      <ul className="mt-1.5 text-xs text-amber-200/90 space-y-0.5">
                        {mileageUnmatched.map((u) => (
                          <li key={u.name}>
                            "{u.name}" — {u.count} ticket{u.count === 1 ? "" : "s"}
                          </li>
                        ))}
                      </ul>
                      <p className="mt-1.5 text-[11px] text-amber-200/70">
                        To link these to a real account instead, update that person's Display Name in User Management to match exactly what's on the ticket, or check they have Technician (or Tech Manager) set as a role — new entries after that will sync under their profile.
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <label className="space-y-1.5 text-sm text-slate-200">
                  <span className="block text-xs uppercase tracking-[0.08em] text-slate-400">Branch</span>
                  <select
                    value={mileageBranchFilter}
                    onChange={(e) => setMileageBranchFilter(e.target.value)}
                    className="glass-input h-9 text-sm px-2 py-1.5 w-56"
                  >
                    <option value="">All Branches</option>
                    {mileageBranchOptions.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1.5 text-sm text-slate-200">
                  <span className="block text-xs uppercase tracking-[0.08em] text-slate-400">Date From</span>
                  <input
                    type="date"
                    value={mileageDateFromFilter}
                    onChange={(e) => setMileageDateFromFilter(e.target.value)}
                    className="glass-input h-9 text-sm px-2 py-1.5"
                  />
                </label>
                <label className="space-y-1.5 text-sm text-slate-200">
                  <span className="block text-xs uppercase tracking-[0.08em] text-slate-400">Date To</span>
                  <input
                    type="date"
                    value={mileageDateToFilter}
                    onChange={(e) => setMileageDateToFilter(e.target.value)}
                    className="glass-input h-9 text-sm px-2 py-1.5"
                  />
                </label>
                <label className="space-y-1.5 text-sm text-slate-200">
                  <span className="block text-xs uppercase tracking-[0.08em] text-slate-400">Name</span>
                  <input
                    type="text"
                    list="mileage-name-suggestions"
                    value={mileageNameFilter}
                    onChange={(e) => setMileageNameFilter(e.target.value)}
                    placeholder="Search technician name…"
                    className="glass-input h-9 text-sm px-2 py-1.5 w-56"
                  />
                </label>
                <datalist id="mileage-name-suggestions">
                  {mileageNameOptions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
                <label className="space-y-1.5 text-sm text-slate-200">
                  <span className="block text-xs uppercase tracking-[0.08em] text-slate-400">Ticket #</span>
                  <input
                    type="text"
                    value={mileageTicketFilter}
                    onChange={(e) => setMileageTicketFilter(e.target.value)}
                    placeholder="Search ticket #…"
                    className="glass-input h-9 text-sm px-2 py-1.5 w-40"
                  />
                </label>
                <label className="space-y-1.5 text-sm text-slate-200">
                  <span className="block text-xs uppercase tracking-[0.08em] text-slate-400">Status</span>
                  <span className="glass-input h-9 inline-flex items-center gap-1 text-sm px-2 py-1.5 w-40">
                    {mileageStatusFilter.size === 0 ? "All Statuses" : `${mileageStatusFilter.size} selected`}
                    <TicketColumnFilter options={mileageStatusOptions} selected={mileageStatusFilter} onChange={setMileageStatusFilter} label="Filter by Status" />
                  </span>
                </label>
                <label className="space-y-1.5 text-sm text-slate-200">
                  <span className="block text-xs uppercase tracking-[0.08em] text-slate-400">Payroll</span>
                  <span className="glass-input h-9 inline-flex items-center gap-1 text-sm px-2 py-1.5 w-40">
                    {mileagePayrollFilter.size === 0 ? "All" : Array.from(mileagePayrollFilter).join(", ")}
                    <TicketColumnFilter options={MILEAGE_PAYROLL_OPTIONS} selected={mileagePayrollFilter} onChange={setMileagePayrollFilter} label="Filter by Payroll" />
                  </span>
                </label>
                {(mileageBranchFilter || mileageNameFilter || mileageTicketFilter || mileageDateFromFilter || mileageDateToFilter || mileageStatusFilter.size > 0 || mileagePayrollFilter.size > 0) && (
                  <button
                    onClick={() => {
                      setMileageBranchFilter("");
                      setMileageNameFilter("");
                      setMileageTicketFilter("");
                      setMileageDateFromFilter("");
                      setMileageDateToFilter("");
                      setMileageStatusFilter(new Set());
                      setMileagePayrollFilter(new Set());
                    }}
                    className="text-xs text-blue-400 hover:text-blue-300 mb-1.5"
                  >
                    Clear filters
                  </button>
                )}
              </div>
              <div className="flex items-end gap-2">
                {notifyOnHoldMessage && <span className="text-xs text-green-400 mb-2">{notifyOnHoldMessage}</span>}
                <button
                  type="button"
                  onClick={() => setNotifyOnHoldModalOpen(true)}
                  disabled={mileageOnHoldByTechnician.length === 0}
                  className="btn hover:bg-white/15 inline-flex items-center gap-2 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Send one consolidated notification per technician listing their on-hold tickets, company-wide"
                >
                  <Bell className="h-3.5 w-3.5" /> Notify On-Hold
                  {mileageOnHoldByTechnician.length > 0 && (
                    <span className="text-xs text-muted-foreground">({mileageOnHoldByTechnician.length})</span>
                  )}
                </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMileageColumnsMenuOpen((o) => !o)}
                  className="btn hover:bg-white/15 inline-flex items-center gap-2 text-xs"
                  aria-haspopup="true"
                  aria-expanded={mileageColumnsMenuOpen}
                >
                  <Columns3 className="h-3.5 w-3.5" /> Columns
                  <span className="text-xs text-muted-foreground">
                    ({MILEAGE_COLUMNS.filter((c) => isMileageColVisible(c.key)).length}/{MILEAGE_COLUMNS.length})
                  </span>
                </button>
                {mileageColumnsMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setMileageColumnsMenuOpen(false)} />
                    <div className="absolute right-0 top-full z-50 mt-2 w-64 rounded-lg border border-white/15 bg-slate-900 p-2 shadow-2xl">
                      <div className="flex items-center justify-between px-2 py-1.5 border-b border-white/10 mb-1">
                        <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Show columns</span>
                        <button type="button" onClick={showAllMileageColumns} className="text-xs text-blue-400 hover:text-blue-300">Show all</button>
                      </div>
                      <div className="max-h-72 overflow-y-auto">
                        {MILEAGE_COLUMNS.map((col) => (
                          <label key={col.key} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-white/5 cursor-pointer text-sm">
                            <input type="checkbox" checked={isMileageColVisible(col.key)} onChange={() => toggleMileageColumn(col.key)} />
                            <span className="text-slate-200">{col.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
              </div>
            </div>

            {/* Per-branch tables */}
            {!mileageBranchFilter ? (
              <div className="bg-slate-900/50 border border-white/10 rounded-lg p-8 text-center text-slate-400 text-sm">
                Select a branch above to load its mileage entries.
              </div>
            ) : mileageTableLoading ? (
              <div className="bg-slate-900/50 border border-white/10 rounded-lg p-8 text-center text-slate-400 text-sm">
                Loading {mileageBranchFilter}…
              </div>
            ) : mileageFilteredEntries.length === 0 ? (
              <div className="bg-slate-900/50 border border-white/10 rounded-lg p-8 text-center text-slate-400 text-sm">
                {mileageTableEntries.length === 0 ? "No mileage entries logged yet for this branch." : "No entries match the current filters."}
              </div>
            ) : (
                <div className="bg-slate-900/50 border border-white/10 rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-white/10 flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-blue-400" />
                    <h3 className="text-sm font-semibold text-white">{mileageBranchFilter}</h3>
                    <span className="text-xs text-slate-400">({mileageFilteredEntries.length} {mileageFilteredEntries.length === 1 ? "entry" : "entries"})</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="bg-slate-700/80">
                          {isMileageColVisible("date") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left">Date</th>}
                          {isMileageColVisible("technician") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left">Technician</th>}
                          {isMileageColVisible("ticketNo") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left">Ticket #</th>}
                          {isMileageColVisible("status") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left">Status</th>}
                          {isMileageColVisible("photos") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left">Photos</th>}
                          {isMileageColVisible("address") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left">Address</th>}
                          {isMileageColVisible("contactNumber") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left">Contact Number</th>}
                          {isMileageColVisible("email") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left">Email</th>}
                          {isMileageColVisible("legMileage") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left" title="This ticket's own leg of the day's route — distance from the previous stop to this one">This Stop (mi)</th>}
                          {isMileageColVisible("totalMileage") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left">Total Mileage</th>}
                          {isMileageColVisible("payroll") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left">Payroll</th>}
                          {isMileageColVisible("reason") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left" title="Why a technician rescheduled this ticket, if they did">Reason</th>}
                          {isMileageColVisible("actions") && <th className="px-3 py-3 text-xs font-semibold text-slate-200 text-left">Actions</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {mileageFilteredEntries.map((entry) => (
                          <tr key={entry.id} className="border-b border-white/5 hover:bg-white/5">
                            {isMileageColVisible("date") && (
                            <td className="px-3 py-2.5 text-slate-300">
                              <div className="flex items-center gap-2">
                                {entry.workDate}
                                <span
                                  title={entry.source === "auto" ? "Auto-synced from a ticket" : "Manually entered"}
                                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wide ${
                                    entry.source === "auto" ? "bg-blue-500/20 text-blue-300" : "bg-slate-500/20 text-slate-400"
                                  }`}
                                >
                                  {entry.source === "auto" ? "Auto" : "Manual"}
                                </span>
                              </div>
                            </td>
                            )}
                            {isMileageColVisible("technician") && (
                            <td className="px-3 py-2.5 text-slate-300">
                              <button
                                type="button"
                                onClick={() => setMileageTechDetailId(mileageRowKey(entry))}
                                className="text-blue-400 hover:text-blue-300 hover:underline text-left inline-flex items-center gap-1"
                                title="See this person's tickets"
                              >
                                {mileageRowName(entry)}
                                {!entry.profileId && (
                                  <span className="text-[9px] px-1 py-0.5 rounded-full font-semibold uppercase tracking-wide bg-amber-500/20 text-amber-300" title="No matching profile — this name comes straight from the ticket">
                                    unlinked
                                  </span>
                                )}
                              </button>
                            </td>
                            )}
                            {isMileageColVisible("ticketNo") && (
                            <td className="px-3 py-2.5 text-slate-300">
                              {entry.ticketNo ? (
                                <Link to="/ticket/$ticketNo" params={{ ticketNo: entry.ticketNo }} target="_blank" rel="noreferrer" className="font-mono text-blue-400 hover:text-blue-300 hover:underline">
                                  {entry.ticketNo}
                                </Link>
                              ) : (
                                <span className="text-slate-500">—</span>
                              )}
                            </td>
                            )}
                            {isMileageColVisible("status") && (
                            <td className="px-3 py-2.5" style={entry.ticketStatus ? mileageStatusStyle(entry.ticketStatus, repairStatusRows) : { color: "#64748b" }}>{entry.ticketStatus || "—"}</td>
                            )}
                            {isMileageColVisible("photos") && (
                            <td className="px-3 py-2.5">
                              {!entry.ticketNo ? (
                                <span className="text-slate-500">—</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setMileagePhotoModalEntry(entry)}
                                  title="View photo previews"
                                  className="text-blue-400 hover:text-blue-300 hover:underline text-left"
                                >
                                  Photos
                                </button>
                              )}
                            </td>
                            )}
                            {isMileageColVisible("address") && <td className="px-3 py-2.5 text-slate-300">{entry.address}</td>}
                            {isMileageColVisible("contactNumber") && <td className="px-3 py-2.5 text-slate-300">{entry.contactNumber || "—"}</td>}
                            {isMileageColVisible("email") && <td className="px-3 py-2.5 text-slate-300">{entry.email || "—"}</td>}
                            {isMileageColVisible("legMileage") && (
                              <td className="px-3 py-2.5 text-slate-300">
                                {entry.legMileage != null ? (
                                  entry.legMileage.toFixed(1)
                                ) : (
                                  <span className="text-slate-600" title="Manual entry, unresolved address, or not yet recalculated since this column shipped">—</span>
                                )}
                              </td>
                            )}
                            {isMileageColVisible("totalMileage") && (
                            <td className="px-3 py-2.5 text-slate-300">
                              {mileageEffectiveTotal(entry).toFixed(1)}
                              {(entry.mileageOverride != null || entry.mileageAdjustment != null) && (
                                <span
                                  className="ml-1.5 text-[9px] px-1 py-0.5 rounded-full font-semibold uppercase tracking-wide bg-amber-500/20 text-amber-300"
                                  title={`Adjusted from the calculated ${entry.totalMileage.toFixed(1)} mi by ${entry.adjustedByName || "someone"}${entry.adjustmentNote ? ` — "${entry.adjustmentNote}"` : ""}`}
                                >
                                  adj
                                </span>
                              )}
                            </td>
                            )}
                            {isMileageColVisible("payroll") && (
                            <td className="px-3 py-2.5">
                              {(() => {
                                const noPhotosHold = mileageNoPhotosHold(entry);
                                if (entry.deletedAt) {
                                  return (
                                    <button
                                      type="button"
                                      onClick={() => setDeletedInfoEntry(entry)}
                                      title="Click for full details"
                                      className="text-left"
                                    >
                                      <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wide bg-slate-500/20 text-slate-300 hover:bg-slate-500/30">
                                        Deleted
                                      </span>
                                      {entry.deleteReason && (
                                        <p className="mt-0.5 text-[10px] text-slate-500 italic max-w-[160px] truncate hover:text-slate-400">
                                          "{entry.deleteReason}"
                                        </p>
                                      )}
                                    </button>
                                  );
                                }
                                if (entry.payrollExcluded) {
                                  return (
                                    <span
                                      className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wide bg-red-500/20 text-red-300"
                                      title={`Put on hold by ${entry.payrollExcludedByName || "someone"}${entry.payrollExcludedAt ? ` on ${new Date(entry.payrollExcludedAt).toLocaleDateString()}` : ""}`}
                                    >
                                      On Hold
                                    </span>
                                  );
                                }
                                if (noPhotosHold) {
                                  const ownTicketMissing = mileageTicketHasPhotos.get(entry.ticketNo as string) === false;
                                  return (
                                    <span
                                      className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wide bg-red-500/20 text-red-300"
                                      title={
                                        ownTicketMissing
                                          ? "No photos uploaded for this ticket yet — switches to Included automatically once photos are added."
                                          : "Another ticket on this technician's route that day has no photos yet — the whole day's mileage holds until it's added."
                                      }
                                    >
                                      On Hold
                                    </span>
                                  );
                                }
                                return (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wide bg-emerald-500/20 text-emerald-300">
                                    Included
                                  </span>
                                );
                              })()}
                            </td>
                            )}
                            {isMileageColVisible("reason") && (
                            <td className="px-3 py-2.5 text-slate-300 max-w-[220px]">
                              {/* Same value shown truncated under the Payroll column's "Deleted"
                                  badge above — a dedicated column so it's visible without having
                                  to already know an entry was removed. Covers both a technician's
                                  own Reschedule (see mileage.ts's syncMileageFromTickets, which
                                  soft-deletes a rescheduled ticket's stale entry with its reason
                                  here) and a manual delete from the Actions column below. */}
                              {entry.deleteReason ? (
                                <span className="italic">"{entry.deleteReason}"</span>
                              ) : (
                                <span className="text-slate-600">—</span>
                              )}
                            </td>
                            )}
                            {isMileageColVisible("actions") && (
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-2">
                                {entry.source === "auto" && entry.ticketId && (
                                  <button
                                    onClick={() => setMileageDayRouteKey(mileageDayKey(entry))}
                                    title="View this day's route"
                                    className="text-slate-400 hover:text-blue-300"
                                  >
                                    <RouteIcon className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {entry.source === "auto" && entry.profileId && entry.ticketNo && mileageTicketHasPhotos.get(entry.ticketNo) === false && (
                                  <button
                                    onClick={() => handleSendMileageReminder(entry)}
                                    disabled={sendingReminderId === entry.id}
                                    title={reminderSentIds.has(entry.id) ? "Reminder sent" : `Remind ${mileageRowName(entry)} to upload photos for this ticket`}
                                    className={`disabled:opacity-40 ${reminderSentIds.has(entry.id) ? "text-emerald-400" : "text-slate-400 hover:text-blue-300"}`}
                                  >
                                    {sendingReminderId === entry.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                                  </button>
                                )}
                                {entry.deletedAt ? (
                                  <button
                                    onClick={() => handleRestoreMileageEntry(entry)}
                                    disabled={restoringMileageEntryId === entry.id}
                                    title={`Restore this mileage entry (deleted by ${entry.deletedByName || "someone"}${entry.deleteReason ? ` — "${entry.deleteReason}"` : ""})`}
                                    className="text-blue-400 hover:text-blue-300 disabled:opacity-40"
                                  >
                                    {restoringMileageEntryId === entry.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      onClick={() => handleTogglePayrollExclude(entry)}
                                      disabled={payrollExcludingId === entry.id}
                                      title={entry.payrollExcluded ? "Take this ticket off hold" : "Technician drove there — hold this ticket's pay only, keep it in the route"}
                                      className={`disabled:opacity-40 ${entry.payrollExcluded ? "text-amber-400 hover:text-amber-300" : "text-slate-400 hover:text-red-300"}`}
                                    >
                                      {payrollExcludingId === entry.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />}
                                    </button>
                                    <button
                                      onClick={() => handleDeleteMileageEntry(entry)}
                                      title="Technician never made this stop — remove it from the route/mileage entirely"
                                      className="text-red-400 hover:text-red-300 disabled:opacity-40"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
            )}
          </div>
        )}

        {/* ── Payroll Disputes Tab ─────────────────────────────────────────── */}
        {activeTab === "payrollDisputes" && (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-4">
              <div className="bg-slate-900/50 border border-white/10 rounded-lg p-4">
                <p className="text-xs text-slate-400 mb-1">Pending Payroll Disputes</p>
                <p className="text-2xl font-bold text-yellow-300">{pendingPayrollDisputes.length}</p>
              </div>
              <div className="bg-slate-900/50 border border-white/10 rounded-lg p-4">
                <p className="text-xs text-slate-400 mb-1">Approved Payroll Disputes</p>
                <p className="text-2xl font-bold text-green-300">{approvedPayrollDisputes.length}</p>
              </div>
              <div className="bg-slate-900/50 border border-white/10 rounded-lg p-4">
                <p className="text-xs text-slate-400 mb-1">Modified Payroll Disputes</p>
                <p className="text-2xl font-bold text-sky-300">{modifiedPayrollDisputes.length}</p>
              </div>
            </div>

            <div className="flex gap-2 border-b border-white/10">
              {[
                { id: "pending" as const, label: "Pending", count: pendingPayrollDisputes.length },
                { id: "approved" as const, label: "Approved Disputes", count: approvedPayrollDisputes.length },
                { id: "modified" as const, label: "Modified Disputes", count: modifiedPayrollDisputes.length },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPayrollDisputesSubTab(t.id)}
                  className={`px-4 py-2 border-b-2 text-sm font-medium transition-colors ${payrollDisputesSubTab === t.id ? "border-blue-500 text-blue-300" : "border-transparent text-slate-400 hover:text-slate-300"}`}
                >
                  {t.label}{t.count > 0 ? ` (${t.count})` : ""}
                </button>
              ))}
            </div>

            {payrollDisputesSubTab === "pending" ? (
            <div className="bg-slate-900/50 border border-white/10 rounded-lg p-4">
              <h3 className="text-sm font-bold text-white mb-4">Payroll Disputes — Pending</h3>
              {payrollDisputesLoading ? (
                <p className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
              ) : pendingPayrollDisputes.length === 0 ? (
                <p className="text-sm text-slate-400">No pending payroll disputes.</p>
              ) : (
                <div className="space-y-3">
                  {pendingPayrollDisputes.map((r) => (
                    <div key={r.id} className="border border-white/10 rounded-lg p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-white">
                          {employeeNameById.get(r.profileId) || "Unknown"} — {r.payPeriod || "No period given"}
                          {r.ticketNo && <span className="text-blue-300"> · Ticket {r.ticketNo}</span>}
                        </p>
                        {r.disputeReason && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wide bg-amber-500/20 text-amber-300">
                            {r.disputeReason}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-1">Submitted: {r.createdAt.slice(0, 10)}</p>
                      {(r.totalReceived !== null || r.totalExpected !== null) && (
                        <p className="text-sm text-slate-300 mt-2">
                          Received <span className="font-semibold text-white">${(r.totalReceived ?? 0).toFixed(2)}</span>
                          {" · "}Expected <span className="font-semibold text-white">${(r.totalExpected ?? 0).toFixed(2)}</span>
                          {" · "}Missing <span className="font-semibold text-red-300">${(r.missingAmount ?? 0).toFixed(2)}</span>
                        </p>
                      )}
                      <p className="text-sm text-slate-300 mt-2">{r.details}</p>
                      {r.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-2">
                          {r.attachments.map((a) => (
                            <a
                              key={a.url}
                              href={a.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-blue-400 hover:text-blue-300 underline"
                            >
                              {a.name}
                            </a>
                          ))}
                        </div>
                      )}
                      {payrollDisputeEdit[r.id] && (
                        <div className="mt-2 rounded border border-sky-500/30 bg-sky-500/5 p-2">
                          <p className="text-[11px] text-sky-300 mb-1.5">Modify — approve with these amounts instead. The employee sees what they asked for next to what was approved, plus your comment below (required).</p>
                          <div className="flex flex-wrap gap-2">
                            {([
                              ["received", "Received"],
                              ["expected", "Expected"],
                              ["missing", "Missing (paid)"],
                            ] as const).map(([key, label]) => (
                              <label key={key} className="flex flex-col gap-0.5 text-[10px] uppercase tracking-wide text-slate-400">
                                {label}
                                <input
                                  type="number" min={0} step={0.01}
                                  value={payrollDisputeEdit[r.id][key]}
                                  onChange={(e) => {
                                    const value = e.target.value;
                                    setPayrollDisputeEdit((prev) => {
                                      const cur = { ...prev[r.id], [key]: value };
                                      // Keep Missing = Expected - Received while either of those changes.
                                      if (key !== "missing") {
                                        const diff = Number(cur.expected) - Number(cur.received);
                                        if (Number.isFinite(diff)) cur.missing = String(Math.max(0, Math.round(diff * 100) / 100));
                                      }
                                      return { ...prev, [r.id]: cur };
                                    });
                                  }}
                                  className="w-32 px-2 py-1 bg-slate-800 border border-white/10 rounded text-white text-sm normal-case tracking-normal focus:outline-none focus:border-blue-500"
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                      <textarea
                        placeholder={payrollDisputeEdit[r.id] ? "Comment explaining the change (required, visible to the employee)..." : "Optional response note (visible to the employee)..."}
                        value={payrollDisputeNote[r.id] || ""}
                        onChange={(e) => setPayrollDisputeNote({ ...payrollDisputeNote, [r.id]: e.target.value })}
                        rows={2}
                        className="w-full mt-2 px-3 py-2 bg-slate-800 border border-white/10 rounded text-white text-sm focus:outline-none focus:border-blue-500 placeholder-slate-500"
                      />
                      <p className="text-[11px] text-slate-500 mt-1.5">
                        {r.periodStart && r.periodEnd && (r.missingAmount ?? 0) > 0
                          ? `Approving adds a $${(r.missingAmount ?? 0).toFixed(2)} "Payroll Dispute" line to their ${r.periodStart} – ${r.periodEnd} Tech Activity Report.`
                          : "No linked pay period — approving is acknowledgement-only, won't auto-add to payroll."}
                      </p>
                      <div className="flex gap-2 mt-2">
                        {payrollDisputeEdit[r.id] ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handlePayrollDisputeModify(r.id)}
                              className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded text-xs font-semibold transition"
                            >
                              Approve with Changes
                            </button>
                            <button
                              type="button"
                              onClick={() => cancelPayrollDisputeModify(r.id)}
                              className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-white rounded text-xs font-semibold transition"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handlePayrollDisputeAction(r.id, "approved")}
                              className="px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded text-xs font-semibold transition"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => startPayrollDisputeModify(r)}
                              className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded text-xs font-semibold transition"
                            >
                              Modify
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePayrollDisputeAction(r.id, "rejected")}
                              className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded text-xs font-semibold transition"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            ) : (
            <div className="bg-slate-900/50 border border-white/10 rounded-lg p-4">
              <h3 className="text-sm font-bold text-white mb-4">Payroll Disputes — {payrollDisputesSubTab === "modified" ? "Modified" : "Approved"}</h3>
              <p className="text-xs text-slate-500 mb-4">
                {payrollDisputesSubTab === "modified" ? "Approved with Accounting's changed amounts — the employee sees what they asked for next to what was approved, and your comment. Revert puts their original amounts back and returns it to Pending. " : ""}
                Already approved — use Revert if one was approved by mistake. For a dispute with a linked pay period, approving already added a "Payroll Dispute" line to that period's Tech Activity Report; Revert removes that line again and sends the request back to Pending for a fresh decision.
              </p>
              {payrollDisputesLoading ? (
                <p className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
              ) : shownDecidedPayrollDisputes.length === 0 ? (
                <p className="text-sm text-slate-400">{payrollDisputesSubTab === "modified" ? "No modified payroll disputes." : "No approved payroll disputes."}</p>
              ) : (
                <div className="space-y-3">
                  {shownDecidedPayrollDisputes.map((r) => (
                    <div key={r.id} className="border border-white/10 rounded-lg p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-white">
                          {employeeNameById.get(r.profileId) || "Unknown"} — {r.payPeriod || "No period given"}
                          {r.ticketNo && <span className="text-blue-300"> · Ticket {r.ticketNo}</span>}
                        </p>
                        {r.disputeReason && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wide bg-amber-500/20 text-amber-300">
                            {r.disputeReason}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        Submitted: {r.createdAt.slice(0, 10)}
                        {r.reviewedAt && ` · ${r.modifiedAt ? "Modified" : "Approved"}: ${r.reviewedAt.slice(0, 10)}`}
                      </p>
                      {r.modifiedAt ? (
                        <div className="text-sm mt-2 space-y-0.5">
                          <p className="text-slate-400">
                            <span className="inline-block mr-1.5 px-1.5 py-px rounded text-[10px] font-bold border border-sky-500/40 bg-sky-500/10 text-sky-300 align-middle">MODIFIED</span>
                            Requested: Received ${(r.originalTotalReceived ?? 0).toFixed(2)} · Expected ${(r.originalTotalExpected ?? 0).toFixed(2)} · Missing <span className="line-through">${(r.originalMissingAmount ?? 0).toFixed(2)}</span>
                          </p>
                          <p className="text-slate-300">
                            Approved: Received <span className="font-semibold text-white">${(r.totalReceived ?? 0).toFixed(2)}</span>
                            {" · "}Expected <span className="font-semibold text-white">${(r.totalExpected ?? 0).toFixed(2)}</span>
                            {" · "}Missing <span className="font-semibold text-green-300">${(r.missingAmount ?? 0).toFixed(2)}</span>
                            {r.modifiedBy && <span className="text-xs text-slate-500"> — by {employeeNameById.get(r.modifiedBy) || "Accounting"}{r.modifiedAt ? ` on ${r.modifiedAt.slice(0, 10)}` : ""}</span>}
                          </p>
                        </div>
                      ) : (r.totalReceived !== null || r.totalExpected !== null) && (
                        <p className="text-sm text-slate-300 mt-2">
                          Received <span className="font-semibold text-white">${(r.totalReceived ?? 0).toFixed(2)}</span>
                          {" · "}Expected <span className="font-semibold text-white">${(r.totalExpected ?? 0).toFixed(2)}</span>
                          {" · "}Missing <span className="font-semibold text-red-300">${(r.missingAmount ?? 0).toFixed(2)}</span>
                        </p>
                      )}
                      <p className="text-sm text-slate-300 mt-2">{r.details}</p>
                      {r.reviewNote && (
                        <p className="text-sm text-green-300 mt-2">Response: {r.reviewNote}</p>
                      )}
                      <p className="text-xs mt-2">
                        {r.customPayItemId ? (
                          <span className="text-green-400">✓ Added to their {r.payPeriod || "linked period"} Tech Activity Report</span>
                        ) : (
                          <span className="text-slate-500">No linked pay period — not auto-added to payroll; add a custom line on their Tech Activity Report manually if needed.</span>
                        )}
                      </p>
                      <div className="flex gap-2 mt-3">
                        <button
                          type="button"
                          onClick={() => handlePayrollDisputeAction(r.id, "pending")}
                          className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-xs font-semibold transition"
                        >
                          Revert to Pending
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            )}
          </div>
        )}

        {/* Ticket Attendance Tab — self-contained component, also rendered
            from Attendance Monitoring's own tab of the same name. */}
        {activeTab === "ticketAttendance" && <TicketAttendanceTab />}
        {activeTab === "branchCommission" && <BranchManagerCommissionTab />}


        {/* ── Ticket Time Disputes Tab ─────────────────────────────────────── */}
        {/* Extracted to its own self-contained TicketTimeDisputesTab component
            (src/components/TicketTimeDisputesTab.tsx) so it can also be
            rendered from Absent List's tab of the same name. */}
        {activeTab === "ticketTimeDisputes" && <TicketTimeDisputesTab />}
        {activeTab === "reviewedPeriods" && (
          <ReviewedPeriodsTab
            periodStart={genStart}
            periodEnd={genEnd}
            people={payrollRows
              .filter((r) => r.isTechPortion)
              .map((r) => ({ id: r.employee.id, name: r.employee.full_name, branch: r.employee.assigned_branch || "" }))}
            myProfileId={myProfileId}
            myName={displayName || email || null}
            actualTotals={new Map(payrollRows.filter((r) => r.isTechPortion).map((r) => [r.employee.id, r.grossPay]))}
            actualBreakdowns={new Map(payrollRows.filter((r) => r.isTechPortion && r.techSummary).map((r) => [r.employee.id, r.techSummary!]))}
            actualDetails={new Map(payrollRows.filter((r) => r.isTechPortion).map((r) => [r.employee.id, {
              mileage: r.techManual.mileagePay,
              items: techCustomItemsByProfile.get(r.employee.id) ?? [],
            }]))}
            actualTotalsLoading={periodDataLoading > 0 || loading}
            actualWeeklySources={new Map(payrollRows.filter((r) => r.isTechPortion && r.techWeeklySource).map((r) => [r.employee.id, r.techWeeklySource!]))}
            onOpenEmployee={(profileId, start, end) => {
              // Reuse the Payroll table's wizard only after its data matches
              // the selected Reviewed Period. Never open a different cutoff
              // or look an employee up outside the current payroll roster.
              if (periodDataLoading > 0 || loading || start !== genStart || end !== genEnd || !start || !end || start > end) return;
              const row = payrollRows.find((r) => r.isTechPortion && r.employee.id === profileId);
              if (!row) {
                toast.error("This employee's payroll details are unavailable for the selected cutoff.");
                return;
              }
              setDetailEmployee(row.employee);
              setWizardStep("detail");
            }}
            onPeriodChange={(start, end) => { setGenStart(start); setGenEnd(end); }}
          />
        )}
        {activeTab === "payrollHistory" && (
          <PayrollHistoryTab
            runs={payrollRuns}
            lineItems={payrollLineItems}
            employees={employees}
            currentPeriodStart={genStart}
            myProfileId={myProfileId}
            myName={displayName || email || null}
          />
        )}
        {activeTab === "payrollTrend" && (
          <PayrollTrendTab
            runs={payrollRuns}
            lineItems={payrollLineItems}
            employees={employees}
            deactivatedOn={new Map(employees.filter((e) => !e.isActive).map((e) => {
              const change = statusChanges.get(e.id);
              return [e.id, change?.action === "user_deactivated" ? change.date ?? change.at ?? null : null] as const;
            }))}
          />
        )}


        {/* ── Flash Tech Tab ───────────────────────────────────────────────── */}
        {/* Moved here from its old standalone page (reached via a button on
            Expense Tracking) — same component, same flash_tech_trips table,
            just embedded instead of its own page. The calendar view and its
            Schedule Trip modal are the actual submission flow: pick a
            technician, origin/destination, date range, notes, optional
            hotel/transportation expense, then Save creates the trip (and,
            for the Add Hotel/Transportation checkboxes, matching Pending
            expense rows in Expense Tracking). */}
        {activeTab === "flashTech" && (
          <>
            <FlashTechCalendarPage mod={mod} sub={sub} embedded />
            <div className="mt-8 pt-6 border-t border-white/10">
              <ExpenseTrackingPage mod={mod} sub={sub} embedded />
            </div>
          </>
        )}

        {/* ── Reports Tab ──────────────────────────────────────────────────── */}
        {activeTab === "reports" && (
          <div className="space-y-6">
            <div className="bg-slate-900/50 border border-white/10 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">Payroll by Nation &amp; Department</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Exports the current period ({genStart || "—"} – {genEnd || "—"}) as one sheet per nation (US, PH), each grouped by department with subtotals.
                </p>
              </div>
              <button
                type="button"
                onClick={exportNationDepartmentReport}
                disabled={includedPayrollRows.length === 0}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded font-semibold transition flex items-center gap-2 text-sm shrink-0"
              >
                <Download className="h-4 w-4" />
                Export by Nation &amp; Department
              </button>
            </div>

            <div className="bg-slate-900/50 border border-white/10 rounded-lg overflow-x-auto">
              <div className="px-4 py-3 border-b border-white/10">
                <span className="text-sm font-semibold">Payroll Runs</span>
              </div>
              <table className="w-full text-sm min-w-[600px]">
                <thead>
                  <tr className="border-b border-white/10 bg-white/5">
                    <th className="px-4 py-3 text-left text-xs text-slate-400 uppercase w-8"></th>
                    <th className="px-4 py-3 text-left text-xs text-slate-400 uppercase">Period</th>
                    <th className="px-4 py-3 text-left text-xs text-slate-400 uppercase">Status</th>
                    <th className="px-4 py-3 text-left text-xs text-slate-400 uppercase">Generated</th>
                    <th className="px-4 py-3 text-right text-xs text-slate-400 uppercase">Total (USD)</th>
                  </tr>
                </thead>
                <tbody>
                  {payrollRuns.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500 text-sm">
                        No payroll runs yet. Generate payroll from the Payroll tab.
                      </td>
                    </tr>
                  ) : (
                    payrollRuns.map((run) => (
                      <Fragment key={run.id}>
                        <tr
                          className="border-b border-white/5 hover:bg-white/5 cursor-pointer"
                          onClick={() => toggleRun(run.id)}
                        >
                          <td className="px-4 py-3 text-slate-400">
                            {loadingRunId === run.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : expandedRunId === run.id ? (
                              <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronRight className="h-3 w-3" />
                            )}
                          </td>
                          <td className="px-4 py-3 text-white">
                            {run.period_start} – {run.period_end}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2 py-0.5 rounded text-xs font-semibold ${
                                run.status === "draft"
                                  ? "bg-yellow-900/50 text-yellow-300"
                                  : "bg-green-900/50 text-green-300"
                              }`}
                            >
                              {run.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-400">
                            {run.generated_at
                              ? new Date(run.generated_at).toLocaleString()
                              : "—"}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-green-300">
                            {runTotals.has(run.id)
                              ? fmt(runTotals.get(run.id)!)
                              : "—"}
                          </td>
                        </tr>

                        {/* Expanded line items */}
                        {expandedRunId === run.id && runLineItems[run.id] && (
                          <tr key={`${run.id}-items`}>
                            <td colSpan={5} className="px-0 py-0">
                              <div className="bg-slate-800/60 border-t border-white/5 px-6 py-3">
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr className="border-b border-white/10">
                                      <th className="py-2 text-left text-slate-500 uppercase">Employee</th>
                                      <th className="py-2 text-left text-slate-500 uppercase">Position</th>
                                      <th className="py-2 text-left text-slate-500 uppercase">Department</th>
                                      <th className="py-2 text-left text-slate-500 uppercase">Bank Name</th>
                                      <th className="py-2 text-left text-slate-500 uppercase">Account #</th>
                                      <th className="py-2 text-center text-slate-500 uppercase">Reg Hrs</th>
                                      <th className="py-2 text-center text-slate-500 uppercase">Duty Hrs</th>
                                      <th className="py-2 text-center text-slate-500 uppercase">OT Hrs</th>
                                      <th className="py-2 text-right text-slate-500 uppercase">Rate</th>
                                      <th className="py-2 text-right text-slate-500 uppercase">Regular Pay</th>
                                      <th className="py-2 text-right text-slate-500 uppercase">OT Pay</th>
                                      <th className="py-2 text-right text-slate-500 uppercase">Gross Pay</th>
                                      <th className="py-2 text-right text-slate-500 uppercase" title="Gross pay ± adjustments (reimbursements, deductions, tax), minus a technician's tax lines">Net Pay</th>
                                      <th className="py-2 text-center text-slate-500 uppercase">Paid</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {runLineItems[run.id].map((li, idx) => {
                                      const emp = employees.find((e) => e.id === li.profile_id);
                                      const grossUSD = li.gross_pay;
                                      const key = lineItemEditKey(run.id, li.profile_id);
                                      // Net = gross ± adjustments, as saved on the line (+ any old Extra
                                      // amount), minus a technician's tax lines — same as the Tech Activity
                                      // Report's "Net Pay After Tax" and the employee's own payslip.
                                      const techTax = (runTaxLines[run.id]?.get(li.profile_id) ?? []).reduce((sum, t) => sum + taxLineAmount(t, grossUSD), 0);
                                      const netUSD = (li.net_pay ?? li.gross_pay) + (li.extra_pay || 0) - techTax;
                                      const bankInfo = employeeInfoByProfileId.get(li.profile_id);
                                      // Alternating shade + hover highlight so a row is easy to follow across the wide table.
                                      return (
                                        <tr key={idx} className={`border-b border-white/5 transition-colors hover:bg-blue-500/15 ${idx % 2 === 1 ? "bg-white/[0.06]" : ""}`}>
                                          <td className="py-2 text-white">
                                            {emp
                                              ? emp.full_name
                                              : li.profile_id}
                                          </td>
                                          <td className="py-2 text-slate-300">{emp?.roleLabel || "—"}</td>
                                          <td className="py-2 text-slate-300">{emp?.department || "—"}</td>
                                          <td className="py-2 text-slate-300">{bankInfo?.bankName || "—"}</td>
                                          <td className="py-2 text-slate-300">{bankInfo?.accountNumber || "—"}</td>
                                          <td className="py-2 text-center text-slate-300">{li.hours_worked?.toFixed(1)}</td>
                                          <td className="py-2 text-center text-slate-400">
                                            {computeDutyHours(emp, run.period_start, run.period_end).toFixed(1)}
                                          </td>
                                          <td className="py-2 text-center text-orange-300">{li.overtime_hours?.toFixed(1)}</td>
                                          <td className="py-2 text-right text-slate-300">
                                            {li.compensation_type === "fixed" && li.annual_salary
                                              ? `Fixed $${li.annual_salary.toLocaleString()}/yr`
                                              : `$${li.hourly_rate.toFixed(2)}`}
                                          </td>
                                          <td className="py-2 text-right text-slate-300">
                                            ${li.regular_pay.toFixed(2)}
                                          </td>
                                          <td className="py-2 text-right text-orange-300">
                                            ${li.overtime_pay.toFixed(2)}
                                          </td>
                                          <td className="py-2 text-right font-semibold text-green-300">
                                            ${grossUSD.toFixed(2)}
                                          </td>
                                          <td className="py-2 text-right font-semibold text-blue-300">
                                            ${netUSD.toFixed(2)}
                                          </td>
                                          <td className="py-2 text-center">
                                            <input
                                              type="checkbox"
                                              checked={li.paid}
                                              disabled={togglingPaidKey === key}
                                              onChange={(e) => handleToggleLineItemPaid(run.id, li.profile_id, e.target.checked, emp?.full_name || li.profile_id)}
                                              title={li.paid && li.paid_at ? `Marked paid ${new Date(li.paid_at).toLocaleString()}` : "Mark as paid"}
                                              className="h-4 w-4 accent-green-600 cursor-pointer"
                                            />
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── Branch Rates Tab ─────────────────────────────────────────────── */}
        {activeTab === "branchRates" && (
          <div className="panel p-0 overflow-hidden">
            <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-sm">Branch Rates</h2>
                <p className="text-[10px] text-muted-foreground mt-0.5">State minimum wage reference (2026) — for Finance's own use, not tied to any payroll calculation.</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {branchRatesLoading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
                <button
                  type="button"
                  onClick={() => void handlePrefillBranchRates()}
                  disabled={branchRatePrefilling || branchRatePrefillCount === 0}
                  title={
                    branchRatePrefillCount === 0
                      ? "No state has an unset rate left to prefill"
                      : `Fills the ${branchRatePrefillCount} state${branchRatePrefillCount === 1 ? "" : "s"} with no rate saved yet from the state minimum wage table — states set by county (New York, Oregon) are left as-is`
                  }
                  className="text-xs px-3 py-1.5 rounded-md border border-white/10 text-slate-300 hover:text-white hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                >
                  {branchRatePrefilling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Prefill from State Minimum Wage{branchRatePrefillCount > 0 ? ` (${branchRatePrefillCount})` : ""}
                </button>
              </div>
            </div>

            <div className="px-4 py-3 border-b border-white/10 bg-white/5 flex items-center gap-3">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  value={branchRateSearch}
                  onChange={(e) => setBranchRateSearch(e.target.value)}
                  placeholder="State…"
                  className="glass-input text-sm py-1.5 pl-8 pr-3 rounded-md w-56"
                />
              </div>
              <span className="ml-auto text-[10px] text-muted-foreground">{branchRateFilteredLocations.length} state{branchRateFilteredLocations.length === 1 ? "" : "s"}</span>
            </div>

            {error && (
              <p className="mx-4 mt-3 text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-md px-2.5 py-2">{error}</p>
            )}

            <div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0">
                  <tr className="border-b border-white/10 bg-slate-900">
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase">State</th>
                    <th className="px-4 py-3 text-right text-xs text-muted-foreground uppercase">Rate</th>
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase">Last Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {branchRateFilteredLocations.length === 0 ? (
                    <tr><td colSpan={3} className="px-4 py-8 text-center text-muted-foreground text-sm">No state matches "{branchRateSearch}".</td></tr>
                  ) : (
                    branchRateFilteredLocations.map((state) => {
                      const existing = branchRatesByName.get(state);
                      const saving = branchRateSaving === state;
                      const suggested = suggestedBranchRateByName.get(state);
                      // The two states set by county rather than a single
                      // statewide number (rate: null in STATE_MIN_WAGE_2026)
                      // have no numeric suggestion — Finance has to look up
                      // and enter the right county's figure by hand.
                      const isCountyBased = !suggested && !existing;
                      return (
                        <tr key={state} className="border-b border-white/5 hover:bg-white/5">
                          <td className="px-4 py-3 font-medium whitespace-nowrap">{state}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
                              <span className="text-muted-foreground">$</span>
                              <input
                                // Keyed on the saved rate (not just state) so
                                // this uncontrolled input remounts and picks
                                // up the new defaultValue after "Prefill from
                                // State Minimum Wage" updates it out from
                                // under an already-mounted row.
                                key={`${state}:${existing?.rate ?? 0}`}
                                type="number"
                                step="0.01"
                                min="0"
                                defaultValue={existing?.rate ?? 0}
                                onBlur={(e) => void handleBranchRateBlur(state, e.target.value)}
                                disabled={saving}
                                className="glass-input text-sm py-1 px-2 rounded-md w-28 text-right disabled:opacity-50"
                              />
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                            {existing?.updatedAt
                              ? new Date(existing.updatedAt).toLocaleString()
                              : suggested
                              ? <span className="text-slate-500 italic">Suggested: ${suggested.toFixed(2)}</span>
                              : isCountyBased
                              ? <span className="text-slate-600 italic">Based on county — enter manually</span>
                              : <span className="text-slate-600 italic">No rate on file</span>}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}


        {/* ── Car IQ Tab ───────────────────────────────────────────────────── */}
        {activeTab === "carIq" && (
          <div className="panel p-0 overflow-hidden">
            <div className="px-4 py-4 border-b border-white/10">
              <h2 className="font-semibold text-sm">Car IQ</h2>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                Which technicians (any tier — Technician, Branch Manager, Senior Branch Manager, Tech Manager, Technical Director, Assistant Technical Director — primary or secondary role) have a company-installed Car IQ vehicle tracking device — drives their mileage rate (today: ${carIqRatesToday.with.toFixed(2)}/mi with Car IQ, ${carIqRatesToday.without.toFixed(2)}/mi without). Each rate applies from its effective date, so a change never re-prices an earlier payroll period. Toggling here only updates this record; the Mileage rate on their Tech Activity Report is still entered by hand.
              </p>
              <div className="flex flex-wrap items-end gap-3 mt-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Effective From</label>
                  <input
                    type="date"
                    value={carIqRateDraft.effectiveDate}
                    onChange={(e) => setCarIqRateDraft((d) => ({ ...d, effectiveDate: e.target.value }))}
                    disabled={carIqRatesSaving}
                    className="glass-input text-sm py-1.5 px-3 rounded-md w-40"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Rate With Car IQ ($/mi)</label>
                  <input
                    type="number" min={0} step={0.01}
                    value={carIqRateDraft.with}
                    placeholder={carIqRatesToday.with.toFixed(2)}
                    onChange={(e) => setCarIqRateDraft((d) => ({ ...d, with: e.target.value }))}
                    disabled={carIqRatesSaving}
                    className="glass-input text-sm py-1.5 px-3 rounded-md w-32"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">Rate Without Car IQ ($/mi)</label>
                  <input
                    type="number" min={0} step={0.01}
                    value={carIqRateDraft.without}
                    placeholder={carIqRatesToday.without.toFixed(2)}
                    onChange={(e) => setCarIqRateDraft((d) => ({ ...d, without: e.target.value }))}
                    disabled={carIqRatesSaving}
                    className="glass-input text-sm py-1.5 px-3 rounded-md w-32"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleAddCarIqRate()}
                  disabled={carIqRatesSaving}
                  className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-1.5"
                >
                  {carIqRatesSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  Add Rate Change
                </button>
              </div>
              <div className="mt-3 rounded-md border border-white/10 overflow-hidden max-w-3xl">
                <table className="w-full text-xs">
                  <thead className="bg-white/5 text-muted-foreground">
                    <tr>
                      <th className="text-left px-3 py-1.5 font-semibold">Effective From</th>
                      <th className="text-right px-3 py-1.5 font-semibold">With Car IQ</th>
                      <th className="text-right px-3 py-1.5 font-semibold">Without Car IQ</th>
                      <th className="text-left px-3 py-1.5 font-semibold">Changed By</th>
                      <th className="text-left px-3 py-1.5 font-semibold">Status</th>
                      <th className="px-3 py-1.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const today = todayISO();
                      const inEffect = carIqRateHistory.filter((e) => e.effectiveDate <= today).pop()?.effectiveDate ?? carIqRateHistory[0]?.effectiveDate;
                      return [...carIqRateHistory].reverse().map((entry) => {
                        const status = entry.effectiveDate > today ? "Scheduled" : entry.effectiveDate === inEffect ? "In effect" : "Past";
                        return (
                          <tr key={entry.effectiveDate} className="border-t border-white/5">
                            <td className="px-3 py-1.5">{entry.effectiveDate === CAR_IQ_RATE_HISTORY_START ? "Since the start" : formatISODate(entry.effectiveDate)}</td>
                            <td className="px-3 py-1.5 text-right">${entry.with.toFixed(2)}/mi</td>
                            <td className="px-3 py-1.5 text-right">${entry.without.toFixed(2)}/mi</td>
                            <td className="px-3 py-1.5 text-muted-foreground">
                              {entry.changedByName || "—"}
                              {entry.changedAt && <span className="ml-1 text-[10px]">· {new Date(entry.changedAt).toLocaleString()}</span>}
                            </td>
                            <td className="px-3 py-1.5">
                              <span className={`inline-block px-1.5 py-px rounded text-[10px] font-bold border ${status === "In effect" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : status === "Scheduled" ? "border-sky-500/40 bg-sky-500/10 text-sky-300" : "border-white/10 text-slate-400"}`}>{status}</span>
                            </td>
                            <td className="px-3 py-1.5 text-right">
                              {carIqRateHistory.length > 1 && entry.effectiveDate !== CAR_IQ_RATE_HISTORY_START && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteCarIqRate(entry.effectiveDate)}
                                  disabled={carIqRatesSaving}
                                  title="Remove this rate change"
                                  className="text-slate-500 hover:text-red-400 disabled:opacity-40"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-4 py-3 border-b border-white/10 bg-white/5 flex items-center gap-3">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  value={carIqSearch}
                  onChange={(e) => setCarIqSearch(e.target.value)}
                  placeholder="Name or branch…"
                  className="glass-input text-sm py-1.5 pl-8 pr-3 rounded-md w-56"
                />
              </div>
              <span className="ml-auto text-[10px] text-muted-foreground">
                {carIqFilteredEmployees.length} of {carIqEligibleEmployees.length} eligible
              </span>
            </div>

            {error && (
              <p className="mx-4 mt-3 text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-md px-2.5 py-2">{error}</p>
            )}

            <div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0">
                  <tr className="border-b border-white/10 bg-slate-900">
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase">Name</th>
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase">
                      <span className="inline-flex items-center">
                        Role
                        <TicketColumnFilter options={carIqRoleOptions} selected={carIqRoleFilter} onChange={setCarIqRoleFilter} label="Filter by Role" />
                      </span>
                    </th>
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase">
                      <span className="inline-flex items-center">
                        Branch
                        <TicketColumnFilter options={carIqBranchOptions} selected={carIqBranchFilter} onChange={setCarIqBranchFilter} label="Filter by Branch" />
                      </span>
                    </th>
                    <th className="px-4 py-3 text-right text-xs text-muted-foreground uppercase">
                      <div className="flex items-center justify-end gap-2">
                        Car IQ
                        <select
                          value={carIqStatusFilter}
                          onChange={(e) => setCarIqStatusFilter(e.target.value as "" | "has" | "no")}
                          className="glass-input text-[10px] py-1 px-1.5 rounded-md normal-case font-normal"
                        >
                          <option value="">All</option>
                          <option value="has">Has Car IQ</option>
                          <option value="no">No Car IQ</option>
                        </select>
                      </div>
                    </th>
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase" title="When the current status took effect — editable if it was logged after the fact under the wrong date.">Start Date</th>
                    <th className="px-4 py-3 text-left text-xs text-muted-foreground uppercase">Modified By</th>
                  </tr>
                </thead>
                <tbody>
                  {carIqFilteredEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground text-sm">
                        {carIqEligibleEmployees.length === 0
                          ? "No active technician-tier employee on file."
                          : "No one matches the current search/filters."}
                      </td>
                    </tr>
                  ) : (
                    carIqFilteredEmployees.map((emp) => {
                      // Deliberately NOT defaulted with `?? false` — an
                      // untouched record (rawHasCarIq undefined) must look
                      // different from one explicitly set to "No Car IQ"
                      // (false), because they behave differently on the
                      // Mileage rate: undefined leaves the branch rate
                      // editable/unlocked, false locks it at $0.40. Defaulting
                      // to false here made every never-configured technician
                      // render identically to an explicitly-off one, so an
                      // untouched row silently stayed unlocked while looking
                      // exactly like a locked one.
                      const rawHasCarIq = employeeInfoByProfileId.get(emp.id)?.hasCarIq;
                      const saving = carIqSaving === emp.id;
                      const latestCarIqEntry = carIqEntryEffectiveOn(carIqHistory, emp.id, todayISO());
                      const dateSaving = carIqDateSaving === emp.id;
                      return (
                        <tr key={emp.id} className="border-b border-white/5 hover:bg-white/5">
                          <td className="px-4 py-3 font-medium whitespace-nowrap">{emp.full_name}</td>
                          <td className="px-4 py-3 text-slate-300 whitespace-nowrap">{getRoleDepartmentBreakdown(emp.role).roleLabel}</td>
                          <td className="px-4 py-3 text-slate-300 whitespace-nowrap">{emp.assigned_branch || "—"}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />}
                              {rawHasCarIq === undefined && (
                                <span className="text-[10px] text-amber-300/80 italic mr-1">Not set</span>
                              )}
                              <div className="inline-flex items-center rounded-full bg-slate-900 border border-white/10 p-0.5 text-[11px]">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleToggleCarIq(emp.id, false)}
                                  className={`px-2.5 py-1 rounded-full transition disabled:opacity-50 ${rawHasCarIq === false ? "bg-slate-700 text-white" : "text-slate-500 hover:text-slate-300"}`}
                                >
                                  No Car IQ
                                </button>
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleToggleCarIq(emp.id, true)}
                                  className={`px-2.5 py-1 rounded-full transition disabled:opacity-50 ${rawHasCarIq === true ? "bg-emerald-700 text-white" : "text-slate-500 hover:text-slate-300"}`}
                                >
                                  Has Car IQ
                                </button>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {latestCarIqEntry ? (
                              <div className="flex items-center gap-1.5">
                                {dateSaving && <Loader2 className="h-3 w-3 animate-spin text-slate-400" />}
                                <input
                                  key={`${latestCarIqEntry.id}:${latestCarIqEntry.effectiveDate}`}
                                  type="date"
                                  defaultValue={latestCarIqEntry.effectiveDate}
                                  disabled={dateSaving}
                                  onBlur={(e) => void handleUpdateCarIqStartDate(latestCarIqEntry, e.target.value)}
                                  className="glass-input text-xs py-1 px-1.5 rounded-md"
                                />
                              </div>
                            ) : rawHasCarIq !== undefined ? (
                              <div className="flex items-center gap-1.5">
                                {dateSaving && <Loader2 className="h-3 w-3 animate-spin text-slate-400" />}
                                <input
                                  key={`${emp.id}:blank`}
                                  type="date"
                                  defaultValue=""
                                  disabled={dateSaving}
                                  title="This status was set before start dates were tracked — pick the real date it actually started."
                                  onBlur={(e) => handleSetCarIqStartDate(emp.id, rawHasCarIq, e.target.value)}
                                  className="glass-input text-xs py-1 px-1.5 rounded-md"
                                />
                              </div>
                            ) : (
                              <span className="text-slate-600 italic text-xs">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-300 whitespace-nowrap text-xs">{latestCarIqEntry?.changedByName || "—"}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </main>

      {detailEmployee && wizardStep === "detail" && !techScoped && (
        <EmployeePayrollDetailModal
          key={detailEmployee.id}
          employeeNav={(() => {
            // Same order as the payroll table (departments, current filters).
            const order: SupabaseEmployee[] = [];
            const seen = new Set<string>();
            for (const g of visibleRowsByDepartment) for (const r of g.rows) {
              if (seen.has(r.employee.id)) continue;
              seen.add(r.employee.id);
              order.push(r.employee);
            }
            const i = order.findIndex((e) => e.id === detailEmployee.id);
            if (i < 0 || order.length < 2) return undefined;
            const go = (e: SupabaseEmployee) => { if (blockedByUnfinishedReport()) return; setDetailEmployee(e); setWizardStep("detail"); };
            return {
              position: i + 1,
              total: order.length,
              onPrev: i > 0 ? () => go(order[i - 1]) : undefined,
              onNext: i < order.length - 1 ? () => go(order[i + 1]) : undefined,
            };
          })()}
          adjustments={
            adjustmentsEnabledFor(detailEmployee) && genStart && genEnd && genStart <= genEnd
              ? {
                  periodStart: genStart,
                  periodEnd: genEnd,
                  items: adjustmentsByProfile.get(detailEmployee.id) ?? [],
                  grossPay: payrollRows.find((r) => r.employee.id === detailEmployee.id && !r.isTechPortion)?.grossPayUSD ?? null,
                  grossBreakdown: (() => {
                    const m = payrollRows.find((r) => r.employee.id === detailEmployee.id && !r.isTechPortion)?.mixedPay;
                    return m
                      ? [
                          { label: `Hourly days: ${m.hourlyHours.toFixed(3)} hrs`, amount: m.hourlyPay },
                          { label: `Fixed salary: $${m.perCutoff.toFixed(2)}/cutoff`, amount: m.fixedPay },
                        ]
                      : undefined;
                  })(),
                  createdByName: displayName || email || null,
                  onChanged: loadAdjustments,
                }
              : undefined
          }
          profileId={detailEmployee.id}
          employeeName={detailEmployee.full_name}
          department={detailEmployee.department ?? undefined}
          role={detailEmployee.role}
          extraRoles={detailEmployee.extraRoles}
          tierLevel={detailEmployee.tierLevel}
          hireDate={employeeInfoByProfileId.get(detailEmployee.id)?.hireDate || null}
          isTrainee={detailEmployee.isTrainee}
          requiredCheckIn={detailEmployee.requiredCheckIn}
          requiredCheckOut={detailEmployee.requiredCheckOut}
          workingHours={detailEmployee.workingHours}
          mealMinutes={detailEmployee.mealMinutes}
          offDays={detailEmployee.offDays}
          country={detailEmployee.country}
          graceMinutes={payGraceMinutesFor(detailEmployee.country)}
          initialStart={genStart || undefined}
          initialEnd={genEnd || undefined}
          onClose={() => { if (blockedByUnfinishedReport()) return; setDetailEmployee(null); setWizardStep("detail"); }}
          onRateChanged={() => { fetchData({ silent: true }); reloadTimecardEntries(); }}
          workbookAdjustments={
            genStart && genEnd
              ? { periodStart: genStart, periodEnd: genEnd, data: buildAttendanceAdjustments(payrollRows.filter((r) => r.employee.id === detailEmployee.id)).get(detailEmployee.id) }
              : undefined
          }
          hourlyOtSplit={(() => {
            const techRow = genStart && genEnd ? payrollRows.find((r) => r.employee.id === detailEmployee.id && r.isTechPortion) : undefined;
            if (!techRow) return undefined;
            return {
              periodStart: genStart,
              periodEnd: genEnd,
              display: buildOvertimeDisplay({
                hourlyRate: techRow.hourlyRate,
                hoursWorked: techRow.hoursWorked,
                overtimeHours: techRow.overtimeHours,
                straightPay: techRow.techHourlyPayStraight,
                otPremium: techRow.techHourlyPayOtPremium,
                weightedRegularRate: techRow.techWeightedRegularRate,
                weeklyOt: techRow.techWeeklyOt,
                paidLeaveHours: techRow.techPaidLeaveHours,
                paidLeavePay: techRow.techPaidLeavePay,
              }),
            };
          })()}
          nextBusy={nextBusy}
          payrollLocks={locksForGroup(payrollLocks, lockGroupOfEmp(detailEmployee))}
          // Next only opens the Tech Activity Report. The Company / State pay
          // mode is decided and saved there alone (it picks State itself when a
          // match is due, waits for the period to load, and saves only when the
          // amount changed). Saving it here too raced the page load and was
          // refused under a Taxes / Review-only reopen (Darius Brown, 12/10).
          onNext={isTechRole(detailEmployee) ? () => setWizardStep("activity") : undefined}
          onDone={
            !isTechRole(detailEmployee) && !detailLocked
              ? async () => {
                  // Same guard generatePayroll() already has — without it, a
                  // momentarily-inverted date range (Start picked after End,
                  // possible via manual typing even though the pickers try to
                  // constrain it) silently saves the mark under a period no
                  // valid selection can ever match again, making it look like
                  // it "disappeared" on the next reload.
                  if (!genStart || !genEnd || genStart > genEnd) {
                    alert("Pick a valid Start/End period (Start on or before End) before marking this reviewed.");
                    return;
                  }
                  setReviewBusy(true);
                  try {
                    await markPayrollReviewed(detailEmployee.id, genStart, genEnd, myProfileId, displayName || email || null);
                    await loadReviewMarks();
                    setDetailEmployee(null);
                    setWizardStep("detail");
                  } catch (err) {
                    // alert(), not setError() — this modal sits in front of
                    // the page's own error banner (fixed inset-0 overlay), so
                    // a setError() here would be saved correctly in state but
                    // rendered invisibly behind the still-open modal. alert()
                    // is guaranteed on top regardless.
                    alert(`Failed to save the review mark: ${err instanceof Error ? err.message : "Unknown error"}`);
                  } finally {
                    setReviewBusy(false);
                  }
                }
              : undefined
          }
          doneBusy={reviewBusy}
          reviewPeriodStart={genStart}
          reviewPeriodEnd={genEnd}
          onSyncReviewPeriod={(start, end) => { setGenStart(start); setGenEnd(end); }}
        />
      )}

      {detailEmployee && wizardStep === "activity" && (() => {
        const activityRow = payrollRows.find((r) => r.employee.id === detailEmployee.id && r.isTechPortion);
        if (!activityRow) return null;
        // The pay mode is saved as a Custom lines change (payroll_hourly_ot_overrides).
        // In a reopen without Custom lines (e.g. Taxes / Review only), don't try to
        // save it — the database would refuse it with a lock error.
        const otModeLocked = !detailLocked && isLockedFor(detailLock, { editorId: myProfileId, employeeId: detailEmployee.id, area: "custom_lines" }, lockClock);
        return (
          <TechActivityReportModal
            row={activityRow}
            hireDate={employeeInfoByProfileId.get(activityRow.employee.id)?.hireDate || null}
            periodStart={genStart}
            periodEnd={genEnd}
            periodDataSettling={periodDataLoading > 0}
            techRepairRates={techRepairRates}
            onRatesChanged={refreshTechRepairRates}
            onCustomItemsChanged={refreshTechCustomPayItems}
            onManualPayBlur={handleManualPayBlur}
            savingManualKey={savingManualKey}
            onCategoryOverrideBlur={handleCategoryOverrideBlur}
            savingCategoryOverrideKey={savingCategoryOverrideKey}
            onClose={() => { setDetailEmployee(null); setWizardStep("detail"); }}
            onPrev={techScoped ? undefined : () => setWizardStep("detail")}
            readOnly={techScoped}
            lockedNotice={detailLockedNotice}
            stateRegularAmount={hourlyOtOverrides.get(detailEmployee.id)?.regularAmount ?? null}
            hourlyOtModeLocked={otModeLocked}
            onSetHourlyOtMode={
              isTechRole(detailEmployee) && !techScoped && !detailLocked && !otModeLocked
                ? async (mode, total, regularAmount) => {
                    setNextBusy(true);
                    try {
                      if (mode === "state") {
                        await setHourlyOtOverride(detailEmployee.id, genStart, genEnd, total, displayName || email || null, regularAmount ?? null);
                      } else {
                        await clearHourlyOtOverride(detailEmployee.id, genStart, genEnd);
                      }
                      await loadHourlyOtOverrides();
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Failed to save the pay mode for this technician.");
                    } finally {
                      setNextBusy(false);
                    }
                  }
                : undefined
            }
            hourlyOtModeBusy={nextBusy}
            doneBusy={reviewBusy}
            onDone={techScoped || detailLocked ? undefined : async (breakdown) => {
              // Same guard as the office path above and generatePayroll()
              // itself — see that comment for why this matters.
              if (!genStart || !genEnd || genStart > genEnd) {
                alert("Pick a valid Start/End period (Start on or before End) before marking this reviewed.");
                return;
              }
              setReviewBusy(true);
              try {
                await markPayrollReviewed(detailEmployee.id, genStart, genEnd, myProfileId, displayName || email || null);
                // Reviewed Periods tab (migration 0392): this report's pay in
                // Finance's summary columns. Doesn't block the review mark —
                // just warn if it can't be saved (e.g. migration not run).
                try {
                  await upsertPayrollReviewBreakdown(detailEmployee.id, genStart, genEnd, breakdown, {
                    branch: detailEmployee.assigned_branch || null,
                    source: "review",
                    updatedBy: myProfileId,
                    updatedByName: displayName || email || null,
                    hours: { regular: activityRow.hoursWorked, ot: activityRow.overtimeHours },
                  });
                } catch (err) {
                  toast.error(`Reviewed, but the Reviewed Periods summary wasn't saved: ${err instanceof Error ? err.message : "Unknown error"}`);
                }
                await loadReviewMarks();
                setDetailEmployee(null);
                setWizardStep("detail");
              } catch (err) {
                // alert(), not setError() — same reasoning as the office path
                // above: this modal sits in front of the page's own error
                // banner, so setError() here would be invisible behind it.
                alert(`Failed to save the review mark: ${err instanceof Error ? err.message : "Unknown error"}`);
              } finally {
                setReviewBusy(false);
              }
            }}
          />
        );
      })()}

      {mileageTechDetailId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setMileageTechDetailId(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-white/10 bg-slate-900 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const techEntries = mileageEntries
                .filter((e) => mileageRowKey(e) === mileageTechDetailId && !e.deletedAt)
                .sort((a, b) => b.workDate.localeCompare(a.workDate));
              // Every ticket on the same day shares that day's route total —
              // sum each distinct work_date once, not once per ticket, or a
              // multi-ticket day gets counted several times over here.
              const milesByDay = new Map<string, number>();
              for (const e of techEntries) milesByDay.set(e.workDate, mileageEffectiveTotal(e));
              const totalMiles = Array.from(milesByDay.values()).reduce((s, m) => s + m, 0);
              const detailName = techEntries[0] ? mileageRowName(techEntries[0]) : "Technician";
              return (
                <>
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-semibold text-white flex items-center gap-2">
                        {detailName}
                        {techEntries[0] && !techEntries[0].profileId && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wide bg-amber-500/20 text-amber-300">
                            unlinked
                          </span>
                        )}
                      </h3>
                      <p className="text-xs text-slate-400">
                        {techEntries.length} ticket{techEntries.length === 1 ? "" : "s"} with logged mileage, {totalMiles.toFixed(1)} mi total
                      </p>
                    </div>
                    <button
                      className="rounded-md border border-white/15 bg-slate-800/70 p-1.5 text-slate-300 hover:bg-slate-700"
                      onClick={() => setMileageTechDetailId(null)}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {techEntries.length === 0 ? (
                    <p className="text-xs text-slate-500 py-1">No mileage entries yet.</p>
                  ) : (
                    <div className="overflow-hidden rounded-lg border border-white/10">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="bg-white/5 border-b border-white/10">
                            <th className="px-2 py-1.5 text-left font-semibold text-slate-400">Date</th>
                            <th className="px-2 py-1.5 text-left font-semibold text-slate-400">Ticket #</th>
                            <th className="px-2 py-1.5 text-left font-semibold text-slate-400">Status</th>
                            <th className="px-2 py-1.5 text-left font-semibold text-slate-400">Branch</th>
                            <th className="px-2 py-1.5 text-left font-semibold text-slate-400">Address</th>
                            <th className="px-2 py-1.5 text-right font-semibold text-slate-400">Mileage</th>
                            <th className="px-2 py-1.5 text-left font-semibold text-slate-400">Source</th>
                            <th className="px-2 py-1.5 text-left font-semibold text-slate-400">Map</th>
                            <th className="px-2 py-1.5 text-left font-semibold text-slate-400">Route</th>
                          </tr>
                        </thead>
                        <tbody>
                          {techEntries.map((entry) => (
                            <tr key={entry.id} className="border-b border-white/5 hover:bg-white/5">
                              <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap">{entry.workDate}</td>
                              <td className="px-2 py-1.5">
                                {entry.ticketNo ? (
                                  <Link to="/ticket/$ticketNo" params={{ ticketNo: entry.ticketNo }} target="_blank" rel="noreferrer" className="font-mono text-blue-400 hover:text-blue-300 hover:underline">
                                    {entry.ticketNo}
                                  </Link>
                                ) : (
                                  <span className="text-slate-500">—</span>
                                )}
                              </td>
                              <td className="px-2 py-1.5" style={entry.ticketStatus ? mileageStatusStyle(entry.ticketStatus, repairStatusRows) : { color: "#64748b" }}>{entry.ticketStatus || "—"}</td>
                              <td className="px-2 py-1.5 text-slate-300">{entry.branch}</td>
                              <td className="px-2 py-1.5 text-slate-300">{entry.address}</td>
                              <td className="px-2 py-1.5 text-right text-slate-300">{mileageEffectiveTotal(entry).toFixed(1)}</td>
                              <td className="px-2 py-1.5">
                                <span
                                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold uppercase tracking-wide ${
                                    entry.source === "auto" ? "bg-blue-500/20 text-blue-300" : "bg-slate-500/20 text-slate-400"
                                  }`}
                                >
                                  {entry.source === "auto" ? "Auto" : "Manual"}
                                </span>
                              </td>
                              <td className="px-2 py-1.5">
                                {entry.googleMapLink ? (
                                  <a href={entry.googleMapLink} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:text-blue-300 underline">
                                    Map link
                                  </a>
                                ) : (
                                  <span className="text-slate-500">—</span>
                                )}
                              </td>
                              <td className="px-2 py-1.5">
                                {entry.source === "auto" && entry.ticketId ? (
                                  <button
                                    onClick={() => setMileageDayRouteKey(mileageDayKey(entry))}
                                    title="View this day's route"
                                    className="text-slate-400 hover:text-blue-300"
                                  >
                                    <RouteIcon className="h-3.5 w-3.5" />
                                  </button>
                                ) : (
                                  <span className="text-slate-500">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {mileageDayRouteKey && (() => {
        const dayEntries = mileageEntries.filter((e) => mileageDayKey(e) === mileageDayRouteKey && !e.deletedAt);
        if (dayEntries.length === 0) return null;
        const first = dayEntries[0];
        return (
          <MileageDayRouteModal
            technicianName={mileageRowName(first)}
            workDate={first.workDate}
            branch={first.branch}
            homeAddress={first.address && first.address !== "(no address on file)" ? first.address : undefined}
            entries={dayEntries}
            myProfileId={myProfileId}
            actorName={displayName || email || "Admin"}
            onClose={() => setMileageDayRouteKey(null)}
            onSaved={() => {
              void getMileageEntries().then(setMileageEntries);
            }}
          />
        );
      })()}

      {deleteMileageEntryTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => !deletingMileageEntryId && setDeleteMileageEntryTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-white/10 bg-slate-900 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold text-white mb-1">Delete mileage entry</h3>
            <p className="text-xs text-slate-400 mb-3">
              {mileageRowName(deleteMileageEntryTarget)} — {deleteMileageEntryTarget.workDate}
            </p>
            <ul className="text-xs text-slate-400 mb-3 space-y-1 list-disc pl-4">
              <li>Use when the technician never made this stop (cancelled, couldn't get there) — it's removed from this day's route and mileage total.</li>
              <li>Stop they DID drive to but shouldn't be paid for yet? Use On Hold instead — it stays in the route.</li>
              <li>Reversible any time via the restore button.</li>
            </ul>
            <label className="block text-[10px] text-slate-500 uppercase tracking-wide mb-1">Reason (shown in the audit trail)</label>
            <input
              type="text"
              autoFocus
              value={deleteMileageReason}
              onChange={(e) => setDeleteMileageReason(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && deleteMileageReason.trim() && deletingMileageEntryId == null) void handleConfirmDeleteMileageEntry(); }}
              placeholder="e.g. Customer cancelled, technician couldn't make it"
              className="w-full rounded-md border border-white/15 bg-slate-800 px-2 py-1.5 text-sm text-white mb-4"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setDeleteMileageEntryTarget(null)}
                disabled={deletingMileageEntryId != null}
                className="rounded-md border border-white/15 text-slate-300 hover:bg-white/5 text-xs font-semibold px-3 py-1.5 disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleConfirmDeleteMileageEntry()}
                disabled={deletingMileageEntryId != null || !deleteMileageReason.trim()}
                className="rounded-md bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white text-xs font-semibold px-3 py-1.5"
              >
                {deletingMileageEntryId != null ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deletedInfoEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setDeletedInfoEntry(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-white/10 bg-slate-900 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-1">
              <h3 className="text-lg font-semibold text-white">Deleted mileage entry</h3>
              <button onClick={() => setDeletedInfoEntry(null)} className="text-slate-400 hover:text-white text-xl leading-none">×</button>
            </div>
            <p className="text-xs text-slate-400 mb-4">
              {mileageRowName(deletedInfoEntry)} — {deletedInfoEntry.workDate}
              {deletedInfoEntry.ticketNo ? ` — Ticket ${deletedInfoEntry.ticketNo}` : ""}
            </p>
            <div className="space-y-3 mb-4">
              <div>
                <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-0.5">Deleted by</p>
                <p className="text-sm text-slate-200">
                  {deletedInfoEntry.deletedByName || "Someone"}
                  {deletedInfoEntry.deletedAt ? ` on ${new Date(deletedInfoEntry.deletedAt).toLocaleString()}` : ""}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-0.5">Reason</p>
                <p className="text-sm text-slate-200 whitespace-pre-wrap">
                  {deletedInfoEntry.deleteReason || <span className="text-slate-500 italic">No reason given</span>}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setDeletedInfoEntry(null)}
                className="rounded-md border border-white/15 text-slate-300 hover:bg-white/5 text-xs font-semibold px-3 py-1.5"
              >
                Close
              </button>
              <button
                onClick={() => {
                  const entry = deletedInfoEntry;
                  setDeletedInfoEntry(null);
                  void handleRestoreMileageEntry(entry);
                }}
                disabled={restoringMileageEntryId === deletedInfoEntry.id}
                className="rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-semibold px-3 py-1.5 inline-flex items-center gap-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restore
              </button>
            </div>
          </div>
        </div>
      )}

      {notifyOnHoldModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => !notifyingOnHold && setNotifyOnHoldModalOpen(false)}
        >
          <div
            className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-white/10 bg-slate-900 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-white">Notify On-Hold Technicians</h3>
                <p className="text-sm text-slate-400 mt-1">
                  {mileageOnHoldByTechnician.length} technician{mileageOnHoldByTechnician.length === 1 ? "" : "s"} will get one consolidated notification each, listing their on-hold tickets — company-wide, regardless of the filters above.
                </p>
              </div>
              <button type="button" onClick={() => setNotifyOnHoldModalOpen(false)} className="text-slate-400 hover:text-white text-xl leading-none">×</button>
            </div>
            <div className="space-y-2 mb-4">
              {mileageOnHoldByTechnician.map((tech) => (
                <div key={tech.profileId} className="rounded-lg border border-white/10 bg-white/5 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-200">{tech.name}</span>
                    <span className="text-xs text-slate-500">{tech.items.length} on hold</span>
                  </div>
                  <ul className="mt-1 space-y-0.5">
                    {tech.items.map((item, i) => (
                      <li key={`${item.ticketNo}-${i}`} className="text-xs text-slate-400">
                        {item.ticketNo}{" "}
                        <span className={item.reason === "manual" ? "text-amber-400" : "text-red-400"}>
                          ({item.reason === "manual" ? "manually held" : "no photos"})
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNotifyOnHoldModalOpen(false)}
                disabled={notifyingOnHold}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white rounded font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmNotifyOnHold}
                disabled={notifyingOnHold}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded font-semibold transition flex items-center gap-2"
              >
                {notifyingOnHold && <Loader2 className="h-4 w-4 animate-spin" />}
                {notifyingOnHold ? "Sending…" : "Confirm & Send"}
              </button>
            </div>
          </div>
        </div>
      )}

      {mileagePhotoModalEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setMileagePhotoModalEntry(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-white/10 bg-slate-900 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const entry = mileagePhotoModalEntry;
              const photos = mileagePhotoModalPhotos;
              return (
                <>
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-semibold text-white">
                        {entry.ticketNo ? `Ticket ${entry.ticketNo}` : "Photos"}
                      </h3>
                      <p className="text-xs text-slate-400">
                        {mileageRowName(entry)}
                        {!mileagePhotoModalLoading && ` · ${photos.length} photo${photos.length === 1 ? "" : "s"}`}
                      </p>
                    </div>
                    <button
                      className="rounded-md border border-white/15 bg-slate-800/70 p-1.5 text-slate-300 hover:bg-slate-700"
                      onClick={() => setMileagePhotoModalEntry(null)}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {mileagePhotoModalLoading ? (
                    <p className="text-xs text-slate-500 py-1">Loading photos…</p>
                  ) : photos.length === 0 ? (
                    <p className="text-xs text-slate-500 py-1">No photos uploaded for this ticket.</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {photos.map((photo) => (
                        <button
                          key={photo.fullPath}
                          type="button"
                          onClick={() => setMileagePhotoLightbox(photo)}
                          title={photo.uploadedBy ? `Uploaded by ${photo.uploadedBy}` : undefined}
                          className="block overflow-hidden rounded-lg border border-white/10 bg-black/20 hover:border-blue-400/50 transition text-left"
                        >
                          <img src={photo.url} alt="" className="h-32 w-full object-cover" loading="lazy" />
                          {photo.uploadedAt && (
                            <div className="px-2 py-1 text-[10px] text-slate-400">
                              {new Date(photo.uploadedAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}
                            </div>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {mileagePhotoLightbox && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setMileagePhotoLightbox(null)}
        >
          <div className="flex h-[90vh] w-full max-w-4xl flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between gap-3 text-xs text-slate-300">
              <span>
                {mileagePhotoLightbox.uploadedAt &&
                  `Uploaded ${new Date(mileagePhotoLightbox.uploadedAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}`}
                {mileagePhotoLightbox.uploadedBy && ` · by ${mileagePhotoLightbox.uploadedBy}`}
              </span>
              <button
                className="rounded-md border border-white/15 bg-slate-800/70 p-1.5 text-slate-300 hover:bg-slate-700"
                onClick={() => setMileagePhotoLightbox(null)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {/* w-full + flex-1 (not w-auto) so a small source image scales UP
                to fill the available space too, not just shrinks large ones
                down — object-contain still preserves its aspect ratio either
                way. */}
            <img
              src={mileagePhotoLightbox.url}
              alt=""
              className="w-full flex-1 min-h-0 rounded-lg border border-white/10 object-contain"
            />
          </div>
        </div>
      )}

      {sendAllPrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setSendAllPrompt(null)}
        >
          <div
            className="w-full max-w-2xl rounded-xl border border-white/10 bg-slate-900 p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <h3 className="text-sm font-semibold text-white">{sendAllPrompt.nationLabel} payroll generated</h3>
              <button
                className="rounded-md border border-white/15 bg-slate-800/70 p-1.5 text-slate-300 hover:bg-slate-700"
                onClick={() => setSendAllPrompt(null)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {(() => {
              const allReviewed = [...sendAllPrompt.technician.reviewed, ...sendAllPrompt.office.reviewed];
              const allNotReviewed = [...sendAllPrompt.technician.notReviewed, ...sendAllPrompt.office.notReviewed];
              return (
                <>
                  <p className="mb-3 text-sm text-slate-300">
                    {allNotReviewed.length === 0
                      ? `All ${allReviewed.length} employee${allReviewed.length === 1 ? "" : "s"} reviewed. Release payslips to their Self Service portal now?`
                      : `${allReviewed.length} reviewed, ${allNotReviewed.length} not yet. Release the reviewed group to their Self Service portal now, or cancel and review the rest first?`}
                  </p>
                  <div className="mb-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(sendAllPrompt.technician.reviewed.length > 0 || sendAllPrompt.technician.notReviewed.length > 0) && (
                      <div className="max-h-96 overflow-y-auto rounded-lg border border-white/10 divide-y divide-white/10">
                        <div className="px-2.5 py-1 bg-slate-800 text-[10px] font-bold uppercase tracking-wide text-slate-400 sticky top-0">Technician</div>
                        <ReviewGroupList label="Reviewed" rows={sendAllPrompt.technician.reviewed} reviewed />
                        <ReviewGroupList label="Not reviewed" rows={sendAllPrompt.technician.notReviewed} reviewed={false} />
                      </div>
                    )}
                    {(sendAllPrompt.office.reviewed.length > 0 || sendAllPrompt.office.notReviewed.length > 0) && (
                      <div className="max-h-96 overflow-y-auto rounded-lg border border-white/10 divide-y divide-white/10">
                        <div className="px-2.5 py-1 bg-slate-800 text-[10px] font-bold uppercase tracking-wide text-slate-400 sticky top-0">Office Staff</div>
                        <ReviewGroupList label="Reviewed" rows={sendAllPrompt.office.reviewed} reviewed />
                        <ReviewGroupList label="Not reviewed" rows={sendAllPrompt.office.notReviewed} reviewed={false} />
                      </div>
                    )}
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setSendAllPrompt(null)}
                      className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-sm font-semibold transition"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={allReviewed.length === 0}
                      onClick={() => {
                        setSendAllPrompt(null);
                        void handleSendAllPayslips(allReviewed);
                      }}
                      className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold transition flex items-center gap-2"
                    >
                      <Send className="h-4 w-4" />
                      Send to Self Service {allNotReviewed.length > 0 ? "(Reviewed)" : ""}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
