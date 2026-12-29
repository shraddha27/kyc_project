import { Router, Request, Response } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { kycQueue, redis } from "../clients";
import { config } from "../config";
import { kycWebhookSchema } from "../types/kyc.types";

const router = Router();
const IDEMPOTENCY_PREFIX = "kyc:webhook:";
const IN_PROGRESS_TTL_SECONDS = 60 * 60;

function isValidSignature(rawBody: Buffer, suppliedSignature: string): boolean {
  const signature = suppliedSignature.startsWith("sha256=")
    ? suppliedSignature.slice("sha256=".length)
    : suppliedSignature;

  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;

  const expected = createHmac("sha256", config.webhookSecret)
    .update(rawBody)
    .digest();

  const actual = Buffer.from(signature, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

router.post(
  "/kyc",
  async (req: Request, res: Response): Promise<void> => {
    const rawBody = req.body;
    const signature = req.header("x-kyc-signature");

    if (!Buffer.isBuffer(rawBody)) {
      res.status(400).json({ error: "Expected an application/json payload" });
      return;
    }

    if (!signature || !isValidSignature(rawBody, signature)) {
      console.warn("Rejected KYC webhook: invalid signature", {
        ip: req.ip,
        receivedAt: new Date().toISOString()
      });
      res.status(401).json({ error: "Invalid signature" });
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody.toString("utf8"));
    } catch {
      res.status(400).json({ error: "Invalid JSON payload" });
      return;
    }

    const parsed = kycWebhookSchema.safeParse(payload);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid payload",
        details: parsed.error.issues.map(issue => ({
          field: issue.path.join("."),
          message: issue.message
        }))
      });
      return;
    }

    const event = parsed.data;
    const idempotencyKey = `${IDEMPOTENCY_PREFIX}${event.event_id}`;

    const completedKey = `${idempotencyKey}:completed`;

    try {
      if (await redis.exists(completedKey)) {
        res.status(200).json({ message: "Event already processed" });
        return;
      }

      const claimed = await redis.set(
        idempotencyKey,
        "queued",
        "EX",
        IN_PROGRESS_TTL_SECONDS,
        "NX"
      );

      if (claimed === null) {
        res.status(200).json({ message: "Event already received" });
        return;
      }

      try {
        await kycQueue.add(
          "update-investor-kyc",
          { event, rawPayload: payload },
          {
            jobId: event.event_id,
            attempts: 5,
            backoff: { type: "exponential", delay: 2_000 },
            removeOnComplete: true,
            removeOnFail: false
          }
        );
      } catch (queueError) {
        await redis.del(idempotencyKey);
        throw queueError;
      }

      res.status(200).json({ message: "Webhook accepted" });
    } catch (error) {
      console.error("Could not accept KYC webhook", {
        eventId: event.event_id,
        error
      });
      res.status(500).json({ error: "Internal server error" });
    }
  }
);

export default router;