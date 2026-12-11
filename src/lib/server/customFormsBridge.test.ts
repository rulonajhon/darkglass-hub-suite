import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./jotformBridge", () => ({
  getGoogleAccessToken: async () => "token",
  uploadFileToStorage: async (_bucket: string, _token: string, path: string) => `https://storage.test/${path}`,
}));
vi.mock("./discordNotify", () => ({ postDiscordSubmissionNotice: vi.fn(), postDiscordTestMessage: vi.fn() }));
vi.mock("./notificationLogServer", () => ({ bellForNonHrRecipients: vi.fn(), routedRecipientsServer: vi.fn(async () => []) }));

import { handleCustomFormsRequest } from "./customFormsBridge";

const ENV = {
  VITE_SUPABASE_URL: "https://db.test",
  SUPABASE_SERVICE_KEY: "key",
  VITE_FIREBASE_PROJECT_ID: "p",
  FIREBASE_SERVICE_ACCOUNT_EMAIL: "sa@test",
  FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY: "pk",
  VITE_FIREBASE_STORAGE_BUCKET: "bucket",
};
const field = (id: string, type: string, label: string, over: Record<string, unknown> = {}) => ({ id, name: id, type, label, required: true, config: {}, ...over });
const FORM = {
  id: "f1", company_id: "c1", title: "Offer letter", description: null, notify_firebase_uids: [], document_template: null, drive_upload_enabled: false, discord_webhook_url: null,
  fields: [
    field("head", "heading", ""),
    field("ceo_sig", "signature", "CEO Signature", { fillBy: "company" }),
    field("ceo_date", "datePicker", "CEO Date", { fillBy: "company" }),
    field("emp_sig", "signature", "Employee Signature"),
    field("emp_date", "datePicker", "Date"),
  ],
};

let inserted: any[] = [];
beforeEach(() => {
  inserted = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (String(url).includes("/rest/v1/hr_custom_forms?")) return new Response(JSON.stringify([FORM]));
    if (String(url).includes("/rest/v1/hr_custom_form_submissions") && init?.method === "POST") {
      inserted.push(JSON.parse(String(init.body)));
      return new Response("[]", { status: 201 });
    }
    return new Response("[]");
  });
});
afterEach(() => vi.unstubAllGlobals());

const submit = async (responses: Record<string, unknown>, files: Record<string, File> = {}) => {
  const fd = new FormData();
  fd.append("responses", JSON.stringify(responses));
  fd.append("submitterName", "Test Person");
  for (const [k, v] of Object.entries(files)) fd.append(k, v);
  const res = await handleCustomFormsRequest(new Request("https://x.test/api/custom-forms?slug=s", { method: "POST", body: fd }), ENV);
  return { status: res.status, body: (await res.json()) as { error?: string } };
};
const sig = () => new File([new Uint8Array([1, 2, 3])], "sig.png", { type: "image/png" });
const savedResponses = () => {
  const row = Array.isArray(inserted[0]) ? inserted[0][0] : inserted[0];
  return row.responses as Record<string, unknown>;
};

describe("a public form that also has a company signature", () => {
  it("submits without the company's part", async () => {
    const r = await submit({ emp_date: "2026-12-11" }, { file_emp_sig: sig() });
    expect(r).toMatchObject({ status: 200 });
    expect(Object.keys(savedResponses()).sort()).toEqual(["emp_date", "emp_sig"]);
  });

  it("ignores a company signature or date sent through the public link", async () => {
    const r = await submit({ emp_date: "2026-12-11", ceo_date: "2026-12-11" }, { file_emp_sig: sig(), file_ceo_sig: sig() });
    expect(r.status).toBe(200);
    expect(savedResponses()).not.toHaveProperty("ceo_sig");
    expect(savedResponses()).not.toHaveProperty("ceo_date");
  });

  it("still asks for the person's own part", async () => {
    const r = await submit({ emp_date: "2026-12-11" });
    expect(r).toEqual({ status: 400, body: { error: '"Employee Signature" is required.' } });
    expect(inserted).toEqual([]);
  });
});
