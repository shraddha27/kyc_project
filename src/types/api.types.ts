export interface WebhookPayload {
  event_id: string;
  investor_id: string;
  new_status: "pending" | "approved" | "rejected";
  timestamp: string;
}

export interface JwtClaims {
  tenant_id: string;
  investor_id: string;
  iat?: number;
  exp?: number;
}

export interface KycStatusResponse {
  id: string;
  email: string;
  kyc_status: string;
  last_webhook_at: string | null;
}

export interface ApiErrorResponse {
  error: string;
}