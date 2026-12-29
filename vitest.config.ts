import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    env: {
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/ssl_kyc",
      REDIS_URL: "redis://localhost:6379",
      KYC_WEBHOOK_SECRET: "test-webhook-secret",
      JWT_SECRET: "test-jwt-secret"
    }
  }
});
