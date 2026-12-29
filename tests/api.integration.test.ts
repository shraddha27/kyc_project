import { createHmac } from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  exists: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
  queueAdd: vi.fn()
}));

const serviceMocks = vi.hoisted(() => ({
  getInvestorKycStatus: vi.fn()
}));

vi.mock("../src/clients", () => ({
  redis: {
    exists: mocks.exists,
    set: mocks.set,
    del: mocks.del
  },
  kycQueue: {
    add: mocks.queueAdd
  },
  prisma: {}
}));

vi.mock("../src/services/investor.service", () => serviceMocks);

import { app } from "../src/server";

const secret = "test-webhook-secret";
const investorId = "db1de063-03a6-4465-a40c-e27a2fa2a1b0";

function body(eventId: string) {
  return JSON.stringify({
    event_id: eventId,
    investor_id: investorId,
    new_status: "approved",
    timestamp: "2026-06-20T14:30:00Z"
  });
}

function signature(rawBody: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

describe("API integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.exists.mockResolvedValue(0);
    mocks.set.mockResolvedValue("OK");
    mocks.del.mockResolvedValue(1);
    mocks.queueAdd.mockResolvedValue({ id: "job" });
  });

  it("rejects an invalid signature", async () => {
    const rawBody = body("invalid-signature");

    const response = await request(app)
      .post("/webhooks/kyc")
      .set("Content-Type", "application/json")
      .set("X-KYC-Signature", "bad")
      .send(rawBody);

    expect(response.status).toBe(401);
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid payload", async () => {
    const rawBody = JSON.stringify({ event_id: "invalid-payload" });

    const response = await request(app)
      .post("/webhooks/kyc")
      .set("Content-Type", "application/json")
      .set("X-KYC-Signature", signature(rawBody))
      .send(rawBody);

    expect(response.status).toBe(400);
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("returns 200 without reprocessing an already processed event", async () => {
    const rawBody = body("already-processed");
    mocks.exists.mockResolvedValue(1);

    const response = await request(app)
      .post("/webhooks/kyc")
      .set("Content-Type", "application/json")
      .set("X-KYC-Signature", signature(rawBody))
      .send(rawBody);

    expect(response.status).toBe(200);
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.queueAdd).not.toHaveBeenCalled();
  });

  it("allows only one concurrent duplicate webhook to be queued", async () => {
    const rawBody = body("concurrent-event");
    const validSignature = signature(rawBody);
    let claimGranted = false;

    mocks.set.mockImplementation(async () => {
      if (claimGranted) return null;
      claimGranted = true;
      return "OK";
    });

    const responses = await Promise.all([
      request(app)
        .post("/webhooks/kyc")
        .set("Content-Type", "application/json")
        .set("X-KYC-Signature", validSignature)
        .send(rawBody),
      request(app)
        .post("/webhooks/kyc")
        .set("Content-Type", "application/json")
        .set("X-KYC-Signature", validSignature)
        .send(rawBody)
    ]);

    expect(responses.map(response => response.status)).toEqual([200, 200]);
    expect(mocks.queueAdd).toHaveBeenCalledTimes(1);
  });

  it("returns 500 and releases the claim when queueing fails", async () => {
    const rawBody = body("queue-failure");
    mocks.queueAdd.mockRejectedValue(new Error("queue unavailable"));

    const response = await request(app)
      .post("/webhooks/kyc")
      .set("Content-Type", "application/json")
      .set("X-KYC-Signature", signature(rawBody))
      .send(rawBody);

    expect(response.status).toBe(500);
    expect(mocks.del).toHaveBeenCalled();
  });

  it("returns 401 when JWT is missing", async () => {
    const response = await request(app).get(`/investors/${investorId}/kyc-status`);

    expect(response.status).toBe(401);
  });

  it("returns 401 for an invalid JWT", async () => {
    const response = await request(app)
      .get(`/investors/${investorId}/kyc-status`)
      .set("Authorization", "Bearer invalid-token");

    expect(response.status).toBe(401);
  });

  it("returns 404 for an unknown investor", async () => {
    serviceMocks.getInvestorKycStatus.mockResolvedValue(null);
    const token = jwt.sign(
      { tenant_id: "tenant-1", investor_id: investorId },
      "test-jwt-secret"
    );

    const response = await request(app)
      .get(`/investors/${investorId}/kyc-status`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(404);
  });

  it("returns 403 for a cross-tenant status request", async () => {
    serviceMocks.getInvestorKycStatus.mockRejectedValue(new Error("FORBIDDEN"));
    const token = jwt.sign(
      { tenant_id: "tenant-2", investor_id: investorId },
      "test-jwt-secret"
    );

    const response = await request(app)
      .get(`/investors/${investorId}/kyc-status`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(403);
  });
});
