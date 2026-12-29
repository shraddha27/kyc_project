import express from "express";
import { config } from "./config";

import webhookRoutes from "./routes/webhook.routes";
import investorRoutes from "./routes/investor.routes";

const app = express();

app.use(
  "/webhooks",
  express.raw({
    type: "application/json",
    limit: "256kb"
  })
);

app.use("/webhooks", webhookRoutes);
app.use("/investors", investorRoutes);

app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

export { app };

if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`Server running on port ${config.port}`);
  });
}