import { z } from "zod";

export const kycWebhookSchema = z.object({
  event_id: z.string().min(1),
  investor_id: z.string().uuid(),
  new_status: z.enum(["pending", "approved", "rejected"]),
  timestamp: z.string().datetime({ offset: true })
}).strict();

export type KycWebhook = z.infer<typeof kycWebhookSchema>;

export interface KycJob {
  event: KycWebhook;
  rawPayload: unknown;
}