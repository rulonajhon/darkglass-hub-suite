import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { handleSupabaseTokenRequest } from "./lib/server/supabaseTokenBridge";
import { handleServerTimeRequest } from "./lib/server/serverTime";
import { handleServicePowerRequest } from "./lib/server/servicePowerBridge";
import { handleMarconeRequest } from "./lib/server/marconeBridge";
import { handleEncompassRequest } from "./lib/server/encompassBridge";
import { handleJotformRequest } from "./lib/server/jotformBridge";
import { handleNsaRequest } from "./lib/server/nsaBridge";
import { handleCustomFormsRequest } from "./lib/server/customFormsBridge";
import { handleImageProxyRequest } from "./lib/server/imageProxyBridge";
import { handleGoogleDriveRequest } from "./lib/server/googleDriveBridge";
import { handleSignableDocumentsRequest } from "./lib/server/signableDocumentsBridge";
import { handleCompensationUpdateRequest } from "./lib/server/compensationUpdateBridge";
import { handleLiveChatRequest } from "./lib/server/liveChatBridge";
import { handleAdminUpdateEmailRequest } from "./lib/server/adminUpdateEmailBridge";
import { handleLiveChatStaffRequest } from "./lib/server/liveChatStaffBridge";
import { handleGmailRequest } from "./lib/server/gmailBridge";
import { handleRunAttendanceAlertsRequest } from "./lib/server/attendanceAlerts";
import { handleRunFlashTechOpenAlertsRequest } from "./lib/server/flashTechOpenAlerts";
import { handleAdminPasswordRequest } from "./lib/server/adminPasswordBridge";
import { handleDefaultPasswordRequest } from "./lib/server/defaultPasswordBridge";
import { handleLoginLockoutRequest } from "./lib/server/loginLockoutBridge";
import { handlePasswordResetRequest } from "./lib/server/passwordResetRequestBridge";
import { handleItBypassLoginRequest } from "./lib/server/itBypassLoginBridge";
import { handleServerStatusRequest } from "./lib/server/serverStatus";
import { handleStorageUploadRequest } from "./lib/server/storageUploadBridge";
import { handleEmployeeFilesRequest } from "./lib/server/employeeFilesBridge";
import { handleLockboxFilesRequest } from "./lib/server/lockboxFilesBridge";
import { handleTraineeDecisionRequest } from "./lib/server/traineeDecisions";
import { handleTermsAcceptRequest } from "./lib/server/termsAccept";

const CANONICAL_ORIGIN = "https://adminhubsolution.com";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => ((m as { default?: ServerEntry }).default ?? (m as unknown as ServerEntry)),
    );
  }
  return serverEntryPromise;
}

function brandedErrorResponse(): Response {
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isCatastrophicSsrErrorBody(body: string, responseStatus: number): boolean {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return false;
  }

  if (!payload || Array.isArray(payload) || typeof payload !== "object") {
    return false;
  }

  const fields = payload as Record<string, unknown>;
  const expectedKeys = new Set(["message", "status", "unhandled"]);
  if (!Object.keys(fields).every((key) => expectedKeys.has(key))) {
    return false;
  }

  return (
    fields.unhandled === true &&
    fields.message === "HTTPError" &&
    (fields.status === undefined || fields.status === responseStatus)
  );
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isCatastrophicSsrErrorBody(body, response.status)) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return brandedErrorResponse();
}

// Merge all available secret sources (Cloudflare bindings, adapter env,
// process.env), keeping the first defined, non-empty value per key. On
// Cloudflare the adapter `env` enumerates secret KEYS but returns undefined
// VALUES, so the canonical source is `env` from "cloudflare:workers".
async function resolveServerEnv(env: unknown): Promise<Record<string, string>> {
  let cfEnv: Record<string, unknown> = {};
  try {
    const mod = await import("cloudflare:workers");
    cfEnv = ((mod as any).env as Record<string, unknown>) ?? {};
  } catch {
    // not on Cloudflare (dev/Node) — ignore
  }
  const procEnv: Record<string, unknown> =
    typeof process !== "undefined" && process.env ? (process.env as any) : {};
  const adapterEnv = (env as Record<string, unknown>) ?? {};

  const merged: Record<string, string> = {};
  for (const src of [cfEnv, adapterEnv, procEnv]) {
    for (const k of Object.keys(src)) {
      const v = (src as any)[k];
      if (merged[k] === undefined && typeof v === "string" && v !== "") {
        merged[k] = v;
      }
    }
  }
  return merged;
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    // Serve the Firebase -> Supabase token bridge AND the ServicePower bridge
    // from the Worker itself. Handled OUTSIDE the try/catch below so their JSON
    // error responses are returned verbatim instead of being swallowed into the
    // 500 HTML page.
    const url = new URL(request.url);
    // The app's real address is adminhubsolution.com — anyone landing on the
    // Worker's *.workers.dev address (old bookmarks/links) is sent to the same
    // page there. Page navigations only: /api/* (OAuth callbacks, anything
    // POSTing here) and /assets/* (a tab already open on workers.dev loading
    // its next code chunk) are served as before.
    if (
      url.hostname.endsWith(".workers.dev") &&
      (request.method === "GET" || request.method === "HEAD") &&
      !url.pathname.startsWith("/api/") &&
      !url.pathname.startsWith("/assets/")
    ) {
      return Response.redirect(`${CANONICAL_ORIGIN}${url.pathname}${url.search}`, 302);
    }
    if (url.pathname === "/api/supabase-token") {
      const merged = await resolveServerEnv(env);
      return await handleSupabaseTokenRequest(request, merged);
    }
    if (url.pathname === "/api/server-time") {
      return await handleServerTimeRequest();
    }
    if (url.pathname === "/api/login-lockout") {
      const merged = await resolveServerEnv(env);
      return await handleLoginLockoutRequest(request, merged);
    }
    if (url.pathname === "/api/password-reset-request") {
      const merged = await resolveServerEnv(env);
      return await handlePasswordResetRequest(request, merged);
    }
    if (url.pathname === "/api/servicepower") {
      const merged = await resolveServerEnv(env);
      return await handleServicePowerRequest(request, merged);
    }
    if (url.pathname === "/api/marcone") {
      const merged = await resolveServerEnv(env);
      return await handleMarconeRequest(request, merged);
    }
    if (url.pathname === "/api/encompass") {
      const merged = await resolveServerEnv(env);
      return await handleEncompassRequest(request, merged);
    }
    if (url.pathname === "/api/jotform") {
      const merged = await resolveServerEnv(env);
      return await handleJotformRequest(request, merged);
    }
    if (url.pathname === "/api/nsa") {
      const merged = await resolveServerEnv(env);
      return await handleNsaRequest(request, merged);
    }
    if (url.pathname === "/api/custom-forms") {
      const merged = await resolveServerEnv(env);
      return await handleCustomFormsRequest(request, merged);
    }
    if (url.pathname === "/api/image-proxy") {
      return await handleImageProxyRequest(request);
    }
    if (url.pathname === "/api/google-drive") {
      const merged = await resolveServerEnv(env);
      return await handleGoogleDriveRequest(request, merged);
    }
    if (url.pathname === "/api/gmail") {
      const merged = await resolveServerEnv(env);
      return await handleGmailRequest(request, merged);
    }
    if (url.pathname === "/api/signable-documents") {
      const merged = await resolveServerEnv(env);
      return await handleSignableDocumentsRequest(request, merged);
    }
    if (url.pathname === "/api/compensation-update") {
      const merged = await resolveServerEnv(env);
      return await handleCompensationUpdateRequest(request, merged);
    }
    if (url.pathname === "/api/run-attendance-alerts") {
      const merged = await resolveServerEnv(env);
      return await handleRunAttendanceAlertsRequest(request, merged);
    }
    if (url.pathname === "/api/run-flash-tech-alerts") {
      const merged = await resolveServerEnv(env);
      return await handleRunFlashTechOpenAlertsRequest(request, merged);
    }
    if (url.pathname === "/api/live-chat") {
      const merged = await resolveServerEnv(env);
      return await handleLiveChatRequest(request, merged);
    }
    if (url.pathname === "/api/live-chat-staff") {
      const merged = await resolveServerEnv(env);
      return await handleLiveChatStaffRequest(request, merged);
    }
    if (url.pathname === "/api/admin-update-email") {
      const merged = await resolveServerEnv(env);
      return await handleAdminUpdateEmailRequest(request, merged);
    }
    if (url.pathname === "/api/admin-reset-password") {
      const merged = await resolveServerEnv(env);
      return await handleAdminPasswordRequest(request, merged);
    }
    if (url.pathname === "/api/default-password") {
      const merged = await resolveServerEnv(env);
      return await handleDefaultPasswordRequest(request, merged);
    }
    if (url.pathname === "/api/it-bypass-login") {
      const merged = await resolveServerEnv(env);
      return await handleItBypassLoginRequest(request, merged);
    }
    if (url.pathname === "/api/server-status") {
      const merged = await resolveServerEnv(env);
      return await handleServerStatusRequest(request, merged);
    }
    if (url.pathname === "/api/employee-files") {
      const merged = await resolveServerEnv(env);
      return await handleEmployeeFilesRequest(request, merged);
    }
    if (url.pathname === "/api/lockbox-files") {
      const merged = await resolveServerEnv(env);
      return await handleLockboxFilesRequest(request, merged);
    }
    if (url.pathname === "/api/storage-upload") {
      const merged = await resolveServerEnv(env);
      return await handleStorageUploadRequest(request, merged);
    }
    if (url.pathname === "/api/trainee-decision") {
      const merged = await resolveServerEnv(env);
      return await handleTraineeDecisionRequest(request, merged);
    }
    if (url.pathname === "/api/terms-accept") {
      const merged = await resolveServerEnv(env);
      return await handleTermsAcceptRequest(request, merged);
    }

    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return brandedErrorResponse();
    }
  },

  // Cron Trigger (see wrangler.jsonc "triggers.crons") — dispatches on which
  // schedule fired: hourly runs the NSA parts pull, the Flash Tech
  // "trip turned Open" alert check, the ServicePower paid-claim check, and
  // (once a week) the password reset check below; every 5 minutes runs the
  // attendance grace-period check.
  async scheduled(event: { cron?: string }, env: unknown, ctx: { waitUntil: (p: Promise<unknown>) => void }) {
    const merged = await resolveServerEnv(env);

    // AHS Server Status (migration 0385): when each schedule last ran.
    ctx.waitUntil(
      import("./lib/server/serverStatus").then(({ readStatusEnv, recordCronHeartbeat }) => {
        const statusEnv = readStatusEnv(merged);
        return statusEnv ? recordCronHeartbeat(statusEnv, event?.cron === "*/5 * * * *" ? "every-5-min" : "hourly") : undefined;
      }).catch((error) => console.error("cron heartbeat failed:", error)),
    );

    if (event?.cron === "*/5 * * * *") {
      // Check every service and save it to the Server Status history.
      ctx.waitUntil(
        import("./lib/server/serverStatus").then(
          ({ runAndRecordServerStatus }) => runAndRecordServerStatus(merged),
        ).then(
          (result) => { if (result.down.length) console.log("serverStatus:", JSON.stringify(result)); },
          (error) => console.error("serverStatus failed:", error),
        ),
      );
      ctx.waitUntil(
        import("./lib/server/attendanceAlerts").then(
          ({ runAttendanceAlertCheck }) => runAttendanceAlertCheck(merged),
        ).then(
          (result) => console.log("attendanceAlerts:", JSON.stringify(result)),
          (error) => console.error("attendanceAlerts failed:", error),
        ),
      );
      // Late clock-out check: Time Out later than last Work Done + drive
      // home/branch + 10 min -> HR is notified (lateClockOutCheck.ts, 0362).
      ctx.waitUntil(
        import("./lib/server/lateClockOutCheck").then(
          ({ runLateClockOutCheck }) => runLateClockOutCheck(merged),
        ).then(
          (result) => { if (result.checked || result.errors.length) console.log("lateClockOutCheck:", JSON.stringify(result)); },
          (error) => console.error("lateClockOutCheck failed:", error),
        ),
      );
      // Force-clock-out technicians who never clocked out — resolved per
      // technician in their own timezone, so this fires within ~5 min of
      // their local midnight (see technicianForcedCheckout.ts).
      ctx.waitUntil(
        import("./lib/server/technicianForcedCheckout").then(
          ({ runTechnicianForcedCheckout }) => runTechnicianForcedCheckout(merged),
        ).then(
          (result) => console.log("technicianForcedCheckout:", JSON.stringify(result)),
          (error) => console.error("technicianForcedCheckout failed:", error),
        ),
      );
      return;
    }

    ctx.waitUntil(
      import("./lib/server/nsaPartsSync").then(
        ({ runNsaPartsSync }) => runNsaPartsSync(merged),
      ).then(
        (result) => console.log("nsaPartsSync:", JSON.stringify(result)),
        (error) => console.error("nsaPartsSync failed:", error),
      ),
    );

    // No separate cron entry for this either — a trip's Upcoming->Open
    // transition is a calendar-date boundary, not something that needs
    // 5-minute granularity, so the hourly tick is plenty (catches it within
    // an hour of midnight).
    ctx.waitUntil(
      import("./lib/server/flashTechOpenAlerts").then(
        ({ runFlashTechOpenAlertCheck }) => runFlashTechOpenAlertCheck(merged),
      ).then(
        (result) => console.log("flashTechOpenAlerts:", JSON.stringify(result)),
        (error) => console.error("flashTechOpenAlerts failed:", error),
      ),
    );

    // Expired Google email connections -> a bell to every IT person, once a
    // day (runs at 14:00 UTC only; emailConnectionHealth.ts).
    ctx.waitUntil(
      import("./lib/server/emailConnectionHealth").then(
        ({ runEmailConnectionAlert }) => runEmailConnectionAlert(merged as Record<string, string | undefined>),
      ).then(
        (result) => { if (!result.skipped) console.log("emailConnectionAlert:", JSON.stringify(result)); },
        (error) => console.error("emailConnectionAlert failed:", error),
      ),
    );

    // Yesterday's missed technician clock-ins -> "meeting required" + notify
    // their managers (migration 0348). Idempotent, so every hourly tick can
    // run it; only the first one after midnight Central actually adds rows.
    ctx.waitUntil(
      import("./lib/server/missedClockInMeetings").then(
        ({ runMissedClockInMeetings }) => runMissedClockInMeetings(merged),
      ).then(
        (result) => { if (result.newMeetings || result.errors.length) console.log("missedClockInMeetings:", JSON.stringify(result)); },
        (error) => console.error("missedClockInMeetings failed:", error),
      ),
    );
    // No Time In by 10 AM local time today -> "meeting required" right away
    // (same table/kind as above, so the next-day check never doubles it).
    ctx.waitUntil(
      import("./lib/server/missedClockInMeetings").then(
        ({ runNoClockInByTenMeetings }) => runNoClockInByTenMeetings(merged),
      ).then(
        (result) => { if (result.newMeetings || result.errors.length) console.log("noClockInByTenMeetings:", JSON.stringify(result)); },
        (error) => console.error("noClockInByTenMeetings failed:", error),
      ),
    );
    // Missed Time Out not corrected before the next Time In -> correction
    // meeting (migration 0349). Also idempotent.
    ctx.waitUntil(
      import("./lib/server/missedClockInMeetings").then(
        ({ runMissedTimeOutMeetings }) => runMissedTimeOutMeetings(merged),
      ).then(
        (result) => { if (result.newMeetings || result.errors.length) console.log("missedTimeOutMeetings:", JSON.stringify(result)); },
        (error) => console.error("missedTimeOutMeetings failed:", error),
      ),
    );

    // CL-Claimed tickets whose claim ServicePower shows paid -> CL-Data-Closed
    // (short-paid ones stay and are flagged) — only for companies that turned
    // it on (companies.settings.spClaimAutoDataClose); see spClaimPaymentSync.ts.
    ctx.waitUntil(
      import("./lib/server/spClaimPaymentSync").then(
        ({ runSpClaimPaymentSync }) => runSpClaimPaymentSync(merged, { apply: true }),
      ).then(
        (result) => {
          if (result.checked || result.errors.length) {
            const { decisions, ...counts } = result;
            console.log("spClaimPaymentSync:", JSON.stringify({ ...counts, closedTickets: decisions.filter((d) => d.outcome === "close" && d.applied).map((d) => d.ticketNo) }));
          }
        },
        (error) => console.error("spClaimPaymentSync failed:", error),
      ),
    );

    // ServicePower auto-pull: open calls from the chosen sources (e.g. GE,
    // SQUARE TRADE, ELECTROLUX) that aren't tickets yet are added; ones already
    // in AHS only get their EMPTY fields filled (never status / technician /
    // schedule / check-ins). Only companies that turned it on
    // (companies.settings.spAutoPull, migration 0475); see servicePowerAutoPull.ts.
    ctx.waitUntil(
      import("./lib/server/servicePowerAutoPull").then(
        ({ runServicePowerAutoPull }) => runServicePowerAutoPull(merged, { apply: true }),
      ).then(
        (result) => {
          if (result.companies || result.errors.length) {
            console.log("servicePowerAutoPull:", JSON.stringify({
              companies: result.companies,
              added: result.added,
              errors: result.errors,
              perCompany: result.results.map((r) => ({ companyId: r.companyId, calls: r.calls, matching: r.matching, alreadyInAhs: r.alreadyInAhs, added: r.added, filled: r.filled })),
            }));
          }
        },
        (error) => console.error("servicePowerAutoPull failed:", error),
      ),
    );

    // Trainee -> Regular once their Field Start day arrives (Central time),
    // even if nobody opens HR -> Training List. Idempotent.
    ctx.waitUntil(
      import("./lib/server/traineeGraduation").then(
        ({ runTraineeGraduation }) => runTraineeGraduation(merged),
      ).then(
        (result) => { if (result.graduated.length || result.errors.length) console.log("traineeGraduation:", JSON.stringify(result)); },
        (error) => console.error("traineeGraduation failed:", error),
      ),
    );

    // Ask each trainee's manager "hire, keep training, or let go?" after 2
    // weeks of training and on the last training day. One notification per
    // checkpoint (hr_trainee_decisions, migration 0407).
    ctx.waitUntil(
      import("./lib/server/traineeDecisions").then(
        ({ runTraineeDecisionPrompts }) => runTraineeDecisionPrompts(merged),
      ).then(
        (result) => { if (result.newlyAsked.length || result.errors.length) console.log("traineeDecisionPrompts:", JSON.stringify(result)); },
        (error) => console.error("traineeDecisionPrompts failed:", error),
      ),
    );

    // Marcone / Encompass credits on returned parts -> Part Transaction
    // "Credited" badge + Credit # (migration 0406).
    ctx.waitUntil(
      import("./lib/server/partCreditSync").then(
        ({ runPartCreditSync }) => runPartCreditSync(merged),
      ).then(
        (result) => { if (result.credited.length || result.rejected.length || result.errors.length) console.log("partCreditSync:", JSON.stringify(result)); },
        (error) => console.error("partCreditSync failed:", error),
      ),
    );

    // Logistics → Stock Deduction: the stock as it is at the start of the
    // day, saved once a day (first hourly run of the Chicago day) for "This
    // month" and "Ordered despite stock" (migration 0538; skips until run).
    ctx.waitUntil(
      import("./lib/server/stockDeductionSnapshot").then(
        ({ runStockDeductionSnapshot }) => runStockDeductionSnapshot(merged),
      ).then(
        (result) => { if (result.rows || result.errors.length) console.log("stockDeductionSnapshot:", JSON.stringify(result)); },
        (error) => console.error("stockDeductionSnapshot failed:", error),
      ),
    );

    // No separate cron entry for this either — the hourly tick above lands on an
    // exact America/Chicago hour boundary too (see passwordResetSchedule.ts's
    // header comment), so this just checks "is it Monday 00:00 Chicago time
    // right now" every time the hourly cron fires anyway.
    ctx.waitUntil(
      import("./lib/server/passwordResetSchedule").then(({ isWeeklyPasswordResetTick, runWeeklyPasswordReset }) =>
        isWeeklyPasswordResetTick() ? runWeeklyPasswordReset(merged) : null,
      ).then(
        (result) => { if (result) console.log("weeklyPasswordReset:", JSON.stringify(result)); },
        (error) => console.error("weeklyPasswordReset failed:", error),
      ),
    );
  },
};
