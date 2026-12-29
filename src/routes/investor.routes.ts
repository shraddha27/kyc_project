import { Router, Request, Response } from "express";
import { Prisma } from "@prisma/client";

import {
  authenticateToken,
  AuthenticatedRequest
} from "../auth/auth.middleware";

import { getInvestorKycStatus } from "../services/investor.service";

import {
  KycStatusResponse,
  ApiErrorResponse
} from "../types/api.types";

const router = Router();

router.get(
  "/:id/kyc-status",
  authenticateToken,
  async (
    req: Request,
    res: Response<KycStatusResponse | ApiErrorResponse>
  ): Promise<void> => {

    try {

      const investorId = req.params.id;
      const { tenant_id, investor_id } = (req as AuthenticatedRequest).auth;

      if (investor_id !== investorId) {
        res.status(403).json({
          error: "Access denied"
        });
        return;
      }

      const investor = await getInvestorKycStatus(
        investorId,
        tenant_id
      );

      if (!investor) {
        res.status(404).json({
          error: "Investor not found"
        });
        return;
      }

      res.status(200).json(investor);

    } catch (error: unknown) {

      if (error instanceof Error && error.message === "FORBIDDEN") {
        res.status(403).json({
          error: "Access denied"
        });
        return;
      }

      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        console.error("Database error:", error.code);
      } else {
        console.error("Unexpected KYC status error:", error);
      }

      res.status(500).json({
        error: "Internal server error"
      });
    }
  }
);

export default router;