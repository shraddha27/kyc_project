import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config";
import { JwtClaims, ApiErrorResponse } from "../types/api.types";

export interface AuthenticatedRequest extends Request {
  auth: JwtClaims;
}

export function authenticateToken(
  req: Request,
  res: Response<ApiErrorResponse>,
  next: NextFunction
): void {

  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({
      error: "Authorization token required"
    });
    return;
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, config.jwtSecret);

    if (
      typeof decoded === "string" ||
      typeof decoded.tenant_id !== "string" ||
      typeof decoded.investor_id !== "string"
    ) {
      res.status(401).json({
        error: "Invalid token claims"
      });
      return;
    }

    (req as AuthenticatedRequest).auth = {
      tenant_id: decoded.tenant_id,
      investor_id: decoded.investor_id
    };

    next();

  } catch {
    res.status(401).json({
      error: "Invalid or expired token"
    });
  }
}