import { createHmac } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "../src/server";
import { kycQueue, prisma, redis } from "../src/clients";
import { processKycUpdate } from "../src/worker";

const secret = "test-webhook-secret";
const tenantId = "realtime-test-tenant";

function sign(body: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

describe("real PostgreSQL and Redis integration", () => {
  beforeAll(async () => {
    await prisma.tenant.upsert({
      where: { id: tenantId },
      update: {},
      create: { id: tenantId, name: "Realtime test tenant" }
    });
  });

  afterAll(async () => {
    await kycQueue.obliterate({ force: true });
    await redis.quit();
    await prisma.$disconnect();
  });

  it("queues only one job for concurrent duplicate webhook requests", async () => {
    const investorId = "4ed5f8b7-6be2-4eb7-9f47-bc74ebdc65a1";
    const eventId = "realtime-concurrent-event";
    await prisma.investor.upsert({
      where: { id: investorId },
      update: { tenant_id: tenantId },
      create: {
        id: investorId,
        tenant_id: tenantId,
        email: "realtime-concurrent@example.com",
        kyc_status: "pending"
      }
    });
    await redis.del(`kyc:webhook:${eventId}`);
    await redis.del(`kyc:webhook:${eventId}:completed`);

    const body = JSON.stringify({
      event_id: eventId,
      investor_id: investorId,
      new_status: "approved",
      timestamp: "2026-06-20T14:30:00Z"
    });
    const signature = sign(body);
    const queueSpy = vi.spyOn(kycQueue, "add");

    const responses = await Promise.all(
      Array.from({ length: 6 }, () =>
        request(app)
          .post("/webhooks/kyc")
          .set("Content-Type", "application/json")
          .set("X-KYC-Signature", signature)
          .send(body)
      )
    );

    expect(responses.every(response => response.status === 200)).toBe(true);
    expect(queueSpy).toHaveBeenCalledTimes(1);
    queueSpy.mockRestore();
    const deadline = Date.now() + 5000;
    let eventCount = 0;
    while (Date.now() < deadline) {
      eventCount = await prisma.webhookEvent.count({
        where: { event_id: eventId }
      });
      if (eventCount === 1) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    expect(eventCount).toBe(1);
  });

  it("queues one job for each event across multiple concurrent requests", async () => {
    const events = [
      {
        eventId: "realtime-multi-event-1",
        investorId: "12e66a54-c6cb-4ef6-a4ab-1b0e829a4e41",
        email: "realtime-multi-1@example.com"
      },
      {
        eventId: "realtime-multi-event-2",
        investorId: "e4fa6f6f-1d9a-4d2f-98f7-3d2f0a25fc8d",
        email: "realtime-multi-2@example.com"
      },
      {
        eventId: "realtime-multi-event-3",
        investorId: "bfbdcb8f-b9b3-4b2d-b45f-37e2ca9e1f20",
        email: "realtime-multi-3@example.com"
      }
    ];

    await Promise.all(
      events.map(event =>
        prisma.investor.upsert({
          where: { id: event.investorId },
          update: { tenant_id: tenantId },
          create: {
            id: event.investorId,
            tenant_id: tenantId,
            email: event.email,
            kyc_status: "pending"
          }
        })
      )
    );

    await Promise.all(
      events.flatMap(event => [
        redis.del(`kyc:webhook:${event.eventId}`),
        redis.del(`kyc:webhook:${event.eventId}:completed`)
      ])
    );

    const queueSpy = vi.spyOn(kycQueue, "add");
    const requests = events.flatMap(event => {
      const body = JSON.stringify({
        event_id: event.eventId,
        investor_id: event.investorId,
        new_status: "approved",
        timestamp: "2026-06-20T14:30:00Z"
      });
      const signature = sign(body);

      return Array.from({ length: 6 }, () =>
        request(app)
          .post("/webhooks/kyc")
          .set("Content-Type", "application/json")
          .set("X-KYC-Signature", signature)
          .send(body)
      );
    });

    const responses = await Promise.all(requests);

    expect(responses.every(response => response.status === 200)).toBe(true);
    expect(queueSpy).toHaveBeenCalledTimes(events.length);

    queueSpy.mockRestore();
  }, 15000);

  it("retries the worker after the investor becomes available", async () => {
    const investorId = "7e1a9ef7-6c5f-4c20-ae5f-f1de19d2ec37";
    const eventId = "realtime-retry-event";
    await prisma.webhookEvent.deleteMany({ where: { event_id: eventId } });
    await prisma.investor.deleteMany({ where: { id: investorId } });
    await redis.del(`kyc:webhook:${eventId}`);
    await redis.del(`kyc:webhook:${eventId}:completed`);

    const event = {
      event_id: eventId,
      investor_id: investorId,
      new_status: "approved" as const,
      timestamp: "2026-06-20T14:30:00Z"
    };
    const job = { data: { event, rawPayload: event } } as never;

    await expect(processKycUpdate(job)).rejects.toThrow(`Investor not found`);

    await prisma.investor.create({
      data: {
        id: investorId,
        tenant_id: tenantId,
        email: "realtime-retry@example.com",
        kyc_status: "pending"
      }
    });

    await expect(processKycUpdate(job)).resolves.toBeUndefined();
    expect(await redis.get(`kyc:webhook:${eventId}:completed`)).toBe("done");
  });
});
