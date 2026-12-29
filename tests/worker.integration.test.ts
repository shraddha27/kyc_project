import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  set: vi.fn(),
  del: vi.fn()
}));

vi.mock("../src/clients", () => ({
  prisma: {
    $transaction: mocks.transaction
  },
  redis: {
    set: mocks.set,
    del: mocks.del
  }
}));

import { processKycUpdate } from "../src/worker";

const event = {
  event_id: "worker-event",
  investor_id: "db1de063-03a6-4465-a40c-e27a2fa2a1b0",
  new_status: "approved" as const,
  timestamp: "2026-06-20T14:30:00Z"
};

describe("worker integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.set.mockResolvedValue("OK");
    mocks.del.mockResolvedValue(1);
  });

  it("fails when the investor is unknown", async () => {
    mocks.transaction.mockImplementation(async (callback) => {
      const tx = {
        webhookEvent: { create: vi.fn() },
        investor: {
          updateMany: vi.fn().mockResolvedValue({ count: 0 })
        }
      };
      await callback(tx);
    });

    await expect(
      processKycUpdate({ data: { event, rawPayload: event } } as never)
    ).rejects.toThrow("Investor not found");
  });

  it("can retry successfully after a transient failure", async () => {
    let attempts = 0;

    mocks.transaction.mockImplementation(async (callback) => {
      attempts += 1;
      if (attempts === 1) throw new Error("temporary database failure");

      const tx = {
        webhookEvent: { create: vi.fn() },
        investor: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 })
        }
      };
      await callback(tx);
    });

    await expect(
      processKycUpdate({ data: { event, rawPayload: event } } as never)
    ).rejects.toThrow("temporary database failure");

    await expect(
      processKycUpdate({ data: { event, rawPayload: event } } as never)
    ).resolves.toBeUndefined();

    expect(mocks.set).toHaveBeenCalledTimes(1);
  });
});
