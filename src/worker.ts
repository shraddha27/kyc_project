import { Worker, Job } from "bullmq";
import { Prisma } from "@prisma/client";
import { prisma, redis } from "./clients";
import { KycJob } from "./types/kyc.types";

const QUEUE_NAME = "kyc-status-updates";
const IDEMPOTENCY_PREFIX = "kyc:webhook:";
const COMPLETED_TTL_SECONDS = 60 * 60 * 24 * 30;

export async function processKycUpdate(job: Job<KycJob>): Promise<void> {
  const { event, rawPayload } = job.data;
  const processingKey = `${IDEMPOTENCY_PREFIX}${event.event_id}`;
  const completedKey = `${processingKey}:completed`;

  try {
    try {
      await prisma.$transaction(async (tx) => {
        await tx.webhookEvent.create({
          data: {
            event_id: event.event_id,
            provider: "kyc-provider",
            payload: rawPayload as Prisma.InputJsonValue
          }
        });

        const result = await tx.investor.updateMany({
          where: { id: event.investor_id },
          data: { kyc_status: event.new_status }
        });

        if (result.count !== 1) {
          throw new Error(`Investor not found: ${event.investor_id}`);
        }
      });
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "P2002"
      ) {
        // The event was already stored by a previous attempt.
      } else {
        throw error;
      }
    }

    await redis.set(completedKey, "done", "EX", COMPLETED_TTL_SECONDS);
    await redis.del(processingKey);

    console.log("KYC event processed", {
      eventId: event.event_id,
      investorId: event.investor_id,
      status: event.new_status
    });
  } catch (error) {
    console.error("KYC job failed", { eventId: event.event_id, error });
    throw error;
  }
}

export function startWorkers(): void {
  const worker = new Worker<KycJob>(
    QUEUE_NAME,
    processKycUpdate,
    {
      connection: redis,
      concurrency: 10
    }
  );

  worker.on("completed", job => {
    console.log(`KYC job completed: ${job.id}`);
  });

  worker.on("failed", (job, error) => {
    console.error(`KYC job failed: ${job?.id}`, error);
  });

  console.log("KYC workers started");
}

if (require.main === module) {
  startWorkers();
}
