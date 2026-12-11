/**
 * Notification Registry — every notification and alert in AHS (from the
 * Dec 2026 audit), for Admin → Notification Organizer.
 *
 * This list describes every notification; it does not send anything.
 * Events with a `roleGateKey` have their recipients set in the Organizer's
 * Routing tab (notify.ts); the rest pick recipients in their own code
 * (listed under `source`), e.g. "the employee who asked".
 *
 * `match` lets the Organizer tell which event a logged notification came
 * from (by its text, link, sender or channel) until senders pass the key
 * themselves. The first entry that matches wins, so specific ones come first.
 */

export type NotifChannel = "in_app" | "in_app_firebase" | "dm" | "email" | "alert";

export const CHANNEL_LABEL: Record<NotifChannel, string> = {
  in_app: "Bell",
  in_app_firebase: "Bell (Firebase)",
  dm: "Message (DM)",
  email: "Email",
  alert: "Needs-attention card",
};

export type NotifModule = "HR" | "Attendance" | "Accounting" | "CSR" | "IT / Admin" | "Parts" | "Tickets" | "Messaging" | "System" | "Flash Tech" | "Technician";

/** Known problems with an event (from the audit). */
export type NotifIssue = "firebase-hr-only" | "hard-coded-names" | "email-sent-only" | "dm-not-bell" | "not-logged";

export const ISSUE_LABEL: Record<NotifIssue, { label: string; level: "critical" | "warning" | "info"; detail: string }> = {
  "firebase-hr-only": {
    label: "Only HR can see it",
    level: "critical",
    detail: "Sent to the older Firebase bell, which only HR / HR Manager accounts read. Other recipients never see it in the bell.",
  },
  "hard-coded-names": {
    label: "Recipients hard-coded by first name",
    level: "critical",
    detail: "Goes to whoever is named Naveen, Ian or Tina. Breaks if someone leaves, and can hit a different person with the same name.",
  },
  "email-sent-only": {
    label: "Email: 'sent' = Gmail accepted it",
    level: "info",
    detail: "Logged with the subject only (never the body). Gmail accepting an email doesn't prove it reached the inbox or was opened.",
  },
  "dm-not-bell": {
    label: "Arrives as a message, not a notification",
    level: "info",
    detail: "Sent as a DM from the employee, so it shows under Messages mixed with chats, not in the Notifications bell.",
  },
  "not-logged": {
    label: "Not logged",
    level: "info",
    detail: "Counted live on the Home page (not stored), so there is nothing to log.",
  },
};

export interface NotificationEvent {
  key: string;
  name: string;
  module: NotifModule;
  /** What makes it fire. */
  trigger: string;
  channels: NotifChannel[];
  /** Who gets it today (from the sender's code). */
  recipients: string;
  /** Where it's sent from. */
  source: string;
  /** Recipient roles can be changed per company (notification_role_gates key). */
  roleGateKey?: string;
  /** Message text is private (only counts / status are shown). */
  sensitive?: boolean;
  issues?: NotifIssue[];
  match?: {
    channel?: NotifChannel;
    body?: RegExp;
    link?: RegExp;
    sender?: RegExp;
  };
}

export const NOTIFICATION_REGISTRY: NotificationEvent[] = [
  // ---------------- Attendance ----------------
  { key: "attendance.pto_request", name: "New PTO / leave request", module: "Attendance", trigger: "Employee submits PTO, sick, unpaid or personal leave (web or mobile)", channels: ["in_app"], recipients: "First approver from the Approval Chain", source: "EmployeeSelfServicePage.tsx, MobileTechApp.tsx", match: { body: /New .*(PTO|Leave) Request from/i } },
  { key: "attendance.pto_manager_approved", name: "PTO approved by manager — HR / Accounting review", module: "Attendance", trigger: "Manager approves a PTO request", channels: ["in_app"], recipients: "HR and Accounting reviewers", source: "lib/supabase/pto.ts", match: { body: /PTO request from .* approved by the manager/i } },
  { key: "attendance.pto_decision", name: "PTO approved / rejected", module: "Attendance", trigger: "Final approval or a rejection at any stage", channels: ["in_app"], recipients: "The employee who asked", source: "lib/supabase/pto.ts", match: { body: /Your PTO request/i } },
  { key: "attendance.time_correction_request", name: "New time correction request", module: "Attendance", trigger: "Employee submits a time correction (web or mobile)", channels: ["in_app"], recipients: "Approvers from the Approval Chain", source: "EmployeeSelfServicePage.tsx, MobileTechApp.tsx", match: { body: /New Time Correction Request from/i } },
  { key: "attendance.time_correction_next_stage", name: "Time correction — one more approval", module: "Attendance", trigger: "A stage approves a time correction", channels: ["in_app"], recipients: "The remaining approvers", source: "lib/supabase/timecardCorrections.ts", match: { body: /Time correction for .* was approved by .* one more approval/i } },
  { key: "attendance.time_correction_decision", name: "Time correction approved / rejected", module: "Attendance", trigger: "Final approval or a rejection", channels: ["in_app"], recipients: "The employee who asked", source: "lib/supabase/timecardCorrections.ts", match: { body: /Your time correction request/i } },
  { key: "attendance.decision_reverted", name: "Decision reverted", module: "Attendance", trigger: "An approver reverts a leave, correction or ticket dispute decision", channels: ["in_app"], recipients: "The employee", source: "lib/supabase/decisionReverts.ts", match: { body: /reverted the .*decision/i } },
  { key: "attendance.approval_reminder", name: "Approval reminder", module: "Attendance", trigger: "Someone presses Remind on a pending request", channels: ["in_app"], recipients: "Whoever the request is waiting on", source: "lib/supabase/approvalReminders.ts", match: { body: /^🔔 Reminder: .*'s .* is still waiting on/ } },
  { key: "attendance.ticket_time_dispute", name: "New ticket time dispute", module: "Attendance", trigger: "Technician disputes a ticket's time", channels: ["in_app"], recipients: "Reviewers from the Approval Chain", source: "lib/supabase/employeeRequests.ts", match: { body: /Ticket Time Dispute/i } },
  { key: "attendance.request_rejected", name: "Request rejected (inquiry / dispute)", module: "Attendance", trigger: "A payroll inquiry or dispute is rejected", channels: ["in_app"], recipients: "The employee", source: "lib/supabase/employeeRequests.ts", match: { body: /^❌ Your .* was rejected\. Reason/ } },
  { key: "attendance.payroll_dispute_modified", name: "Payroll dispute amount changed", module: "Attendance", trigger: "A reviewer approves a different amount", channels: ["in_app"], recipients: "The employee", source: "lib/supabase/employeeRequests.ts", match: { body: /PAYROLL DISPUTE HAS BEEN MODIFIED/ } },
  { key: "attendance.trainee_clock", name: "Trainee clocked in / out", module: "Attendance", trigger: "A trainee clocks in or out", channels: ["in_app"], recipients: "The trainee's manager / approver", source: "lib/supabase/traineeTimecards.ts", match: { body: /clocked (in|out) \(.*\) — (pending your approval|their day is ready)/ } },
  { key: "attendance.grace_alert", roleGateKey: "attendance_grace_alert", name: "Not clocked in / out after grace", module: "Attendance", trigger: "Every 5 min: grace period passed without a clock-in / out, or 3 missed days in a row", channels: ["in_app"], recipients: "HR / Finance and the employee's manager", source: "server: attendanceAlerts.ts", match: { sender: /^Attendance Monitor$/, body: /not (clocked in|clocked out) yet|missed clock-(in|out) .* in a row/i } },
  { key: "attendance.forced_checkout", name: "Forced clock-out at midnight", module: "Attendance", trigger: "Technician never clocked out (their local midnight)", channels: ["in_app"], recipients: "Their managers and the technician", source: "server: technicianForcedCheckout.ts", match: { body: /(forced clock out|automatically clocked out) by the system/i } },
  { key: "attendance.late_clock_out", roleGateKey: "attendance_late_clock_out", name: "Late clock-out", module: "Attendance", trigger: "Hourly: Time Out much later than last Work Done + drive time", channels: ["in_app"], recipients: "HR", source: "server: lateClockOutCheck.ts", match: { sender: /^Clock-Out Monitor$/ } },
  { key: "attendance.missed_clock_in_meeting", name: "Missed clock-in / time-out — meeting required", module: "Attendance", trigger: "Hourly: missed clock-in yesterday, none by 10 AM, or missed Time Out not corrected", channels: ["in_app"], recipients: "The technicians' managers", source: "server: missedClockInMeetings.ts", match: { sender: /^Clock-In Monitor$/ } },
  { key: "attendance.visit_exception", name: "Visit exception report → time correction", module: "Attendance", trigger: "Employee signs a visit exception report", channels: ["in_app", "dm"], recipients: "Correction approvers (bell) and HR (DM)", source: "FillVisitExceptionReportPage.tsx", match: { body: /Visit Exception/i } },

  // ---------------- HR ----------------
  { key: "hr.trainee_decision", name: "Trainee: hire, keep training or let go?", module: "HR", trigger: "Hourly: 2 weeks into training and on the last training day", channels: ["in_app"], recipients: "The trainee's manager (or HR if none on file)", source: "server: traineeDecisions.ts", match: { sender: /^Training$/ } },
  { key: "hr.candidate_hired", roleGateKey: "hr_candidate_hired", name: "Candidate hired", module: "HR", trigger: "A candidate is marked Hired", channels: ["in_app"], recipients: "Branch / hiring managers", source: "lib/supabase/hrCandidates.ts", match: { body: /was hired/i } },
  { key: "hr.trainee_started", roleGateKey: "hr_trainee_started", name: "New Technician / Parts Manager trainee", module: "HR", trigger: "A Technician or Parts Manager candidate is moved to Training", channels: ["in_app"], recipients: "Senior Managers (set in Routing)", source: "lib/supabase/hrCandidates.ts", match: { body: /^🎓 New trainee:/ } },
  { key: "hr.ph_trainee", roleGateKey: "hr_ph_trainee", name: "New PH staff trainee", module: "HR", trigger: "A Philippines staff trainee starts", channels: ["in_app"], recipients: "HR (set in Routing)", source: "lib/supabase/hrCandidates.ts", match: { body: /^🎓 New PH staff trainee/ } },
  { key: "hr.training_scheduled", name: "Training list update", module: "HR", trigger: "Other Training List updates (e.g. a manager's trainee decision)", channels: ["in_app"], recipients: "HR / trainers", source: "lib/supabase/hrCandidates.ts", match: { link: /training-list/ } },
  { key: "hr.form_inconsistency", roleGateKey: "hr_form_inconsistency", name: "Form inconsistency found", module: "HR", trigger: "A signed form doesn't match the employee's other forms", channels: ["in_app"], recipients: "HR", source: "lib/supabase/formConsistencyReviews.ts", match: { body: /Form Inconsistencies/i } },
  { key: "hr.form_signed_dm", roleGateKey: "hr_form_signed", name: "Form signed / submitted (≈45 forms)", module: "HR", trigger: "An employee signs or submits an HR form (W-4, I-9, agreements, warning, COE, promotion, termination …)", channels: ["dm"], recipients: "Every HR user (except the signer)", source: "lib/supabase/hrRoleNotify.ts ← Fill*/Sign* pages", issues: ["dm-not-bell"], match: { channel: "dm" } },
  { key: "hr.jotform_submission", name: "Jotform submission", module: "HR", trigger: "A Jotform form is submitted (webhook)", channels: ["in_app_firebase", "in_app"], recipients: "HR roles (configurable). HR in the Firebase bell, others in the normal bell", source: "server: jotformBridge.ts", roleGateKey: "jotform_submission_hr", match: { body: /Submitted by/, link: /jotformDocuments/ } },
  { key: "hr.custom_form_submission", roleGateKey: "custom_form_submission", name: "Custom form submission", module: "HR", trigger: "A custom (AHS-built) form is submitted", channels: ["in_app_firebase", "in_app"], recipients: "HR roles or the people picked on the form. HR in the Firebase bell, others in the normal bell", source: "server: customFormsBridge.ts", match: { body: /Submitted by/, link: /tab=customForms/ } },
  { key: "hr.signable_doc_signed", name: "Signable document signed", module: "HR", trigger: "Someone signs a document sent by link (warning form, agreements …)", channels: ["in_app_firebase", "in_app"], recipients: "Who sent it, plus HR if 'notify HR' is on", source: "server: signableDocumentsBridge.ts", match: { body: /^Signed by .* has been signed/ } },
  { key: "hr.tech_incentive", name: "Tech incentive", module: "HR", trigger: "An incentive is submitted / approved", channels: ["in_app"], recipients: "Approvers / the technician", source: "lib/supabase/techIncentives.ts", match: { body: /incentive/i } },
  { key: "email.payslip", name: "Payslip email", module: "Accounting", trigger: "Accounting emails a payslip", channels: ["email"], recipients: "The employee", source: "server: gmailBridge.ts (send-payslip)", sensitive: true, issues: ["email-sent-only"] },
  { key: "email.account_details", name: "Account details email (new hire)", module: "HR", trigger: "HR sends login details", channels: ["email"], recipients: "The new hire", source: "server: gmailBridge.ts (send-hiring-credentials)", sensitive: true, issues: ["email-sent-only"] },
  { key: "email.candidate", name: "Candidate email", module: "HR", trigger: "HR emails a candidate from Hiring", channels: ["email"], recipients: "The candidate", source: "server: gmailBridge.ts (send-candidate-email)", sensitive: true, issues: ["email-sent-only"] },
  { key: "email.attendance_enrollment", name: "You're now getting attendance alerts", module: "Attendance", trigger: "A manager is signed up for attendance emails", channels: ["email"], recipients: "That manager", source: "server: gmailBridge.ts", issues: ["email-sent-only"] },
  { key: "email.attendance_grace", name: "Attendance grace warning email", module: "Attendance", trigger: "Every 5 min: someone is close to the end of their grace time", channels: ["email"], recipients: "Managers signed up for attendance emails", source: "server: attendanceAlerts.ts", issues: ["email-sent-only"] },
  { key: "email.dropship_request", name: "Drop-ship request email", module: "Parts", trigger: "Someone sends a drop-ship request from a ticket", channels: ["email"], recipients: "The distributor", source: "server: gmailBridge.ts", issues: ["email-sent-only"] },
  { key: "email.it_ticket", name: "IT ticket email", module: "IT / Admin", trigger: "IT emails someone about a ticket", channels: ["email"], recipients: "Who IT picks", source: "server: gmailBridge.ts", issues: ["email-sent-only"] },

  // ---------------- Accounting ----------------
  { key: "accounting.payslip_ready", name: "Payslip ready", module: "Accounting", trigger: "Accounting releases a payslip", channels: ["in_app"], recipients: "The employee", source: "AccountingDashboard.tsx", match: { body: /Payslip is Ready/i } },
  { key: "accounting.photos_hold", name: "Ticket photos missing — mileage on hold", module: "Accounting", trigger: "Accounting holds mileage until photos are uploaded", channels: ["in_app"], recipients: "The technician", source: "AccountingDashboard.tsx", match: { body: /still needs photos uploaded|on hold — please update/i } },
  { key: "accounting.payroll_hold", name: "Ticket put on / taken off payroll hold", module: "Accounting", trigger: "Accounting toggles a payroll hold", channels: ["in_app"], recipients: "The technician", source: "AccountingDashboard.tsx", match: { body: /(put on|taken off) hold for payroll/i } },
  { key: "accounting.payroll_note", name: "Payroll note", module: "Accounting", trigger: "Accounting adds a note on Payroll History", channels: ["in_app"], recipients: "The employee", source: "PayrollHistoryTab.tsx", match: { link: /employee-self-service\?tab=payroll/ } },
  { key: "hr.coaching_log", name: "HR coaching log", module: "HR", trigger: "A coaching log is sent or signed", channels: ["dm", "in_app"], recipients: "The person coached / the coach", source: "lib/supabase/deptCoachingLogs.ts", match: { link: /\/hr-coaching-log\?/ } },
  { key: "tech.coaching_log", name: "Technician coaching log", module: "Technician", trigger: "A coaching log is sent or signed", channels: ["dm", "in_app"], recipients: "The person coached / the coach", source: "lib/supabase/deptCoachingLogs.ts", match: { link: /\/tech-coaching-log\?/ } },
  { key: "accounting.coaching_log", name: "Accounting coaching log", module: "Accounting", trigger: "A coaching log is sent", channels: ["dm"], recipients: "The employee", source: "lib/supabase/accountingCoachingLogs.ts", issues: ["dm-not-bell"] },

  // ---------------- CSR ----------------
  { key: "csr.coaching_log", name: "CSR coaching log", module: "CSR", trigger: "A coaching log is sent", channels: ["dm"], recipients: "The agent", source: "lib/supabase/csrCoachingLogs.ts", issues: ["dm-not-bell"] },
  { key: "csr.agent_note", name: "CSR agent note issued", module: "CSR", trigger: "A reviewer issues a note to an agent", channels: ["in_app"], recipients: "The agent", source: "lib/supabase/csrAgentNotes.ts", match: { link: /^\/csr-agent\// } },

  // ---------------- IT / Admin ----------------
  { key: "it.ticket_new", roleGateKey: "it_ticket_new", name: "New IT ticket", module: "IT / Admin", trigger: "Someone submits an IT ticket", channels: ["in_app"], recipients: "IT users", source: "lib/supabase/itTickets.ts", match: { body: /New IT ticket from/i } },
  { key: "it.ticket_status", name: "IT ticket status changed", module: "IT / Admin", trigger: "IT changes a ticket's status", channels: ["in_app"], recipients: "Who submitted it", source: "lib/supabase/itTickets.ts", match: { body: /Your IT ticket/i } },
  { key: "it.password_reset_request", roleGateKey: "it_password_reset_request", name: "Password reset request needs IT", module: "IT / Admin", trigger: "Someone asks for a reset with no email on file / no IT email connected", channels: ["in_app"], recipients: "IT users", source: "server: passwordResetRequestBridge.ts", match: { body: /Password reset request from/i } },
  { key: "it.password_reset_email", name: "Password reset code / new password email", module: "IT / Admin", trigger: "Someone asks for a password reset", channels: ["email"], recipients: "The person's email on file", source: "server: passwordResetRequestBridge.ts", sensitive: true, issues: ["email-sent-only"] },
  { key: "it.email_connection_expired", roleGateKey: "it_email_connection_expired", name: "Gmail connection expired", module: "IT / Admin", trigger: "Daily 14:00 UTC: a connected Gmail login expired", channels: ["in_app"], recipients: "IT users", source: "server: emailConnectionHealth.ts", match: { body: /Email connection expired/i } },
  { key: "it.email_vault_reconnect", name: "Reconnect your hiring email", module: "IT / Admin", trigger: "Email Vault → notify someone to reconnect", channels: ["in_app"], recipients: "That person", source: "EmailVaultPage.tsx", match: { body: /connect it again/i } },
  { key: "admin.errors_improvements", name: "Errors & Improvements", module: "IT / Admin", trigger: "An item is assigned / reacted to", channels: ["in_app"], recipients: "The person handling it", source: "ErrorsImprovementsPage.tsx", match: { body: /Errors & Improvements/i } },
  { key: "admin.live_chat_new", roleGateKey: "live_chat_new", name: "New live chat inquiry", module: "IT / Admin", trigger: "A website visitor starts a live chat", channels: ["in_app_firebase", "in_app"], recipients: "Admin, CSR and BizOps staff. Normal bell (HR in the Firebase bell)", source: "server: liveChatBridge.ts", match: { body: /^New Live Chat inquiry/ } },
  { key: "admin.live_chat_escalation", name: "Live chat escalated", module: "IT / Admin", trigger: "An agent escalates a live chat", channels: ["in_app"], recipients: "Team lead / escalation recipient", source: "LiveChatSupportPage.tsx", match: { body: /escalated a Live Chat/i } },
  { key: "messaging.mention", name: "Mentioned in a channel", module: "Messaging", trigger: "Someone @mentions you", channels: ["in_app"], recipients: "The person mentioned", source: "lib/supabase/messaging.ts", match: { body: /mentioned you in/i } },
  { key: "attendance.notify_individual", name: "Attendance: Notify Individual / Team Lead", module: "Attendance", trigger: "Manager presses Notify on Attendance Monitoring", channels: ["dm"], recipients: "The employee or their team lead", source: "AttendanceMonitoringPage.tsx", issues: ["dm-not-bell"] },

  // ---------------- Parts ----------------
  { key: "parts.ts_pull_request", name: "Truck Stock pull needs approval", module: "Parts", trigger: "A part is pulled from Truck Stock for a ticket", channels: ["in_app"], recipients: "The source branch's Parts Manager (configurable)", source: "lib/truckStockNotify.ts", roleGateKey: "truck_stock_approver", match: { body: /requested to pull .* Needs your approval/i } },
  { key: "parts.ts_transfer_request", name: "Branch transfer needs approval", module: "Parts", trigger: "A branch transfer is requested", channels: ["in_app"], recipients: "The destination branch's Parts Manager (configurable)", source: "lib/truckStockNotify.ts", roleGateKey: "truck_stock_approver", match: { body: /requested to transfer .* Needs your approval/i } },
  { key: "parts.ts_in_transit", name: "Pull approved — in transit", module: "Parts", trigger: "A pull is approved", channels: ["in_app"], recipients: "The ticket branch's Parts Manager", source: "lib/truckStockNotify.ts", match: { body: /approved by .* in transit from/i } },
  { key: "parts.ts_pull_decision", name: "Pull approved / rejected", module: "Parts", trigger: "A pull is approved or rejected", channels: ["in_app"], recipients: "Who asked for it", source: "lib/truckStockNotify.ts", match: { body: /^Part .* for Ticket .* is (Approved|Rejected)/ } },
  { key: "parts.ts_pull_received", name: "Pulled part arrived", module: "Parts", trigger: "A pull is marked Received", channels: ["in_app"], recipients: "Who asked for it", source: "lib/truckStockNotify.ts", match: { body: /arrived from .* Part Ready/i } },
  { key: "parts.ts_transfer_decision", name: "Transfer approved / rejected / received", module: "Parts", trigger: "A transfer is decided or received", channels: ["in_app"], recipients: "Who asked for it", source: "lib/truckStockNotify.ts", match: { body: /(Your transfer request|transfer complete)/i } },
  { key: "parts.ts_reminder", name: "Pull / transfer reminder", module: "Parts", trigger: "Someone presses Remind on a pending pull or transfer", channels: ["in_app"], recipients: "Whoever it is waiting on", source: "lib/truckStockNotify.ts", match: { body: /^🔔 Reminder: (the (pull|transfer) of|.* is in transit to)/ } },
  { key: "parts.ts_missing", name: "Truck Stock part marked missing", module: "Parts", trigger: "A row is set to MISSING", channels: ["in_app"], recipients: "The branch's Parts Manager", source: "lib/truckStockNotify.ts", match: { body: /Missing list until someone marks it Found/i } },
  { key: "parts.ts_cancelled_ticket", name: "Cancelled ticket still has a pull", module: "Parts", trigger: "A ticket with open pulls is cancelled", channels: ["in_app"], recipients: "The source branch's Parts Manager", source: "lib/truckStockNotify.ts", match: { body: /was cancelled by .* Truck Stock is still/i } },
  { key: "parts.ts_branch_reset", name: "Branch Truck Stock deleted / reverted", module: "Parts", trigger: "Admin deletes or reverts a branch's Truck Stock", channels: ["in_app"], recipients: "The branch's Parts Manager", source: "lib/truckStockNotify.ts", match: { body: /(whole Truck Stock list|Truck Stock list back)/i } },
  { key: "parts.restock", name: "Part back in stock", module: "Parts", trigger: "Part Daily Collection marks a part back in stock", channels: ["in_app"], recipients: "Parts roles (configurable)", source: "PartDailyCollection.tsx → partsNotify.ts", roleGateKey: "parts_restock", match: { body: /^Part back in stock/ } },
  { key: "parts.cross_inventory", name: "Cross-branch inventory request", module: "Parts", trigger: "Someone requests a part from another branch", channels: ["in_app"], recipients: "Parts roles (configurable)", source: "PartInventory.tsx → partsNotify.ts", roleGateKey: "parts_cross_inventory", match: { body: /^Cross-branch inventory request/ } },
  { key: "parts.done_digest", name: "Parts done digest", module: "Parts", trigger: "Someone presses DONE after updating parts", channels: ["in_app"], recipients: "Each branch's Parts Manager (configurable)", source: "PartsDoneButton.tsx", roleGateKey: "parts_done_digest", match: { body: /^Parts done/ } },
  { key: "parts.mobile_tech", name: "Mobile tech app requests", module: "Parts", trigger: "Leave / correction requests from the tech app", channels: ["in_app"], recipients: "Approvers", source: "MobileTechApp.tsx" },

  // ---------------- Tickets / System ----------------
  { key: "tickets.locked_part_edit", name: "Locked ticket: unauthorized part edit", module: "Tickets", trigger: "Someone tries to change a part on a locked ticket", channels: ["in_app"], recipients: "Set in Routing (was Naveen, Ian, Tina by first name, now Extra people)", source: "routes/ticket.$ticketNo.tsx → notify.ts", roleGateKey: "locked_ticket_part_edit", match: { body: /^Locked ticket/ } },
  { key: "system.api_health", name: "API failing", module: "System", trigger: "An outside API keeps failing", channels: ["in_app"], recipients: "Admin, Manager, Claims Manager, Parts Manager + Extra people (set in Routing)", source: "lib/apiHealth.ts → notify.ts", roleGateKey: "api_health_alert", match: { body: /^API failing/ } },
  { key: "flashtech.trip_open", name: "Flash Tech trip now open", module: "Flash Tech", trigger: "Hourly: a trip goes from Upcoming to Open", channels: ["email"], recipients: "Flash Tech alert recipients", source: "server: flashTechOpenAlerts.ts", issues: ["email-sent-only"] },

  // ---------------- Needs-attention cards (computed live, not stored) ----------------
  { key: "alert.pto", name: "PTO requests pending", module: "Attendance", trigger: "Counted on Home", channels: ["alert"], recipients: "Approvers with pending PTO", source: "lib/attention.ts", issues: ["not-logged"] },
  { key: "alert.sick", name: "Sick leave requests", module: "Attendance", trigger: "Counted on Home", channels: ["alert"], recipients: "Approvers", source: "lib/attention.ts", issues: ["not-logged"] },
  { key: "alert.corrections", name: "Time corrections to review", module: "Attendance", trigger: "Counted on Home", channels: ["alert"], recipients: "Approvers", source: "lib/attention.ts", issues: ["not-logged"] },
  { key: "alert.disputes", name: "Ticket time disputes", module: "Attendance", trigger: "Counted on Home", channels: ["alert"], recipients: "Reviewers", source: "lib/attention.ts", issues: ["not-logged"] },
  { key: "alert.trainee", name: "Trainee days need approval", module: "Attendance", trigger: "Counted on Home", channels: ["alert"], recipients: "Trainee approvers", source: "lib/attention.ts", issues: ["not-logged"] },
  { key: "alert.over_limit", name: "People over the correction limit", module: "Attendance", trigger: "Counted on Home", channels: ["alert"], recipients: "Managers / HR", source: "lib/attention.ts", issues: ["not-logged"] },
  { key: "alert.coaching", name: "Coaching logs", module: "CSR", trigger: "Counted on Home", channels: ["alert"], recipients: "Agents / coaches", source: "lib/attention.ts", issues: ["not-logged"] },
  { key: "alert.accounting_coaching", name: "Accounting coaching logs", module: "Accounting", trigger: "Counted on Home", channels: ["alert"], recipients: "Accounting staff", source: "lib/attention.ts", issues: ["not-logged"] },
  { key: "alert.dept_coaching", name: "HR / technician coaching logs", module: "HR", trigger: "Counted on Home", channels: ["alert"], recipients: "The person coached / the coach", source: "lib/attention.ts", issues: ["not-logged"] },
  { key: "alert.forms_complete", name: "Forms complete", module: "HR", trigger: "Counted on Home", channels: ["alert"], recipients: "HR", source: "lib/attention.ts", issues: ["not-logged"] },
  { key: "alert.wage_adjust", name: "Wage adjustments", module: "Accounting", trigger: "Counted on Home", channels: ["alert"], recipients: "Accounting", source: "lib/attention.ts", issues: ["not-logged"] },
  { key: "alert.parts_done", name: "Parts updated — click DONE", module: "Parts", trigger: "Counted on Home", channels: ["alert"], recipients: "Parts staff", source: "home/HomeToday.tsx", issues: ["not-logged"] },
];

export const UNREGISTERED_KEY = "unregistered";

export interface LogLike {
  channel: string;
  body_preview: string | null;
  link_to: string | null;
  sender_name: string | null;
  event_key: string | null;
}

/** Which registry event a logged notification belongs to (its own key first, else by text / link / sender). */
export function classifyLog(row: LogLike): NotificationEvent | null {
  if (row.event_key) return NOTIFICATION_REGISTRY.find((e) => e.key === row.event_key) ?? null;
  const body = row.body_preview ?? "";
  const link = row.link_to ?? "";
  const sender = row.sender_name ?? "";
  for (const e of NOTIFICATION_REGISTRY) {
    const m = e.match;
    if (!m) continue;
    if (m.channel && m.channel !== row.channel) continue;
    if (!m.channel && !e.channels.includes(row.channel as NotifChannel)) continue;
    if (m.body && !m.body.test(body)) continue;
    if (m.link && !m.link.test(link)) continue;
    if (m.sender && !m.sender.test(sender)) continue;
    return e;
  }
  return null;
}
