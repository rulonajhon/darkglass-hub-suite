import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/appErrorLog", () => ({ logAppError: vi.fn() }));

afterEach(() => {
  vi.doUnmock("html2canvas");
  vi.doUnmock("jspdf");
  vi.resetModules();
});

describe("loadPdfLibraries", () => {
  it("returns html2canvas and jsPDF", async () => {
    vi.doMock("html2canvas", () => ({ default: () => "canvas" }));
    vi.doMock("jspdf", () => ({ jsPDF: class FakePdf {} }));
    const { loadPdfLibraries } = await import("./pdfCapture");
    const libs = await loadPdfLibraries();
    expect(typeof libs.html2canvas).toBe("function");
    expect(typeof libs.jsPDF).toBe("function");
  });

  it("says the app was updated when a library comes back empty (its file from before a deploy is gone)", async () => {
    vi.doMock("html2canvas", () => ({ default: () => "canvas" }));
    vi.doMock("jspdf", () => ({ jsPDF: undefined }));
    const { loadPdfLibraries, PDF_APP_UPDATED_MESSAGE } = await import("./pdfCapture");
    await expect(loadPdfLibraries()).rejects.toThrow(PDF_APP_UPDATED_MESSAGE);
  });

  it("preloadPdfLibraries never throws, even when loading fails", async () => {
    vi.doMock("html2canvas", () => ({ default: undefined }));
    vi.doMock("jspdf", () => ({ jsPDF: undefined }));
    const { preloadPdfLibraries } = await import("./pdfCapture");
    expect(() => preloadPdfLibraries()).not.toThrow();
    await new Promise((r) => setTimeout(r, 0)); // an unhandled rejection would fail the run here
  });
});
