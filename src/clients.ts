import { PrismaClient } from "@prisma/client";
import IORedis from "ioredis";
import { Queue } from "bullmq";
import { config } from "./config";

export const prisma = new PrismaClient();

export const redis = new IORedis(config.redisUrl, {
  maxRetriesPerRequest: null
});

export const kycQueue = new Queue("kyc-status-updates", {
  connection: redis
});
