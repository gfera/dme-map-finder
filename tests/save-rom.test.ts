import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveBinaryAs } from "@/utils/download";

const content = new Uint8Array([1, 2, 3]).buffer;

describe("saveBinaryAs", () => {
  beforeEach(() => vi.stubGlobal("window", {}));
  afterEach(() => vi.unstubAllGlobals());

  it("writes to the file chosen in the dialog", async () => {
    const writable = { write: vi.fn(), close: vi.fn() };
    const picker = vi.fn().mockResolvedValue({
      name: "tuned.bin",
      createWritable: async () => writable,
    });

    expect(await saveBinaryAs(picker, "a-modified.bin", content)).toBe(
      "tuned.bin"
    );
    expect(picker.mock.calls[0][0].suggestedName).toBe("a-modified.bin");
    expect(writable.write).toHaveBeenCalledWith(content);
    expect(writable.close).toHaveBeenCalled();
  });

  it("returns null when the dialog is cancelled", async () => {
    const picker = vi
      .fn()
      .mockRejectedValue(new DOMException("cancelled", "AbortError"));

    expect(await saveBinaryAs(picker, "a.bin", content)).toBeNull();
  });

  it("reports other failures", async () => {
    const picker = vi.fn().mockRejectedValue(new Error("denied"));

    await expect(saveBinaryAs(picker, "a.bin", content)).rejects.toThrow(
      "denied"
    );
  });
});
