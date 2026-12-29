import { prisma } from "../clients";

export async function getInvestorKycStatus(
  investorId: string,
  tenantId: string
) {

  const investor = await prisma.investor.findUnique({
    where: {
      id: investorId
    },
    select: {
      id: true,
      tenant_id: true,
      email: true,
      kyc_status: true
    }
  });

  if (!investor) {
    return null;
  }

  if (investor.tenant_id !== tenantId) {
    throw new Error("FORBIDDEN");
  }

  const latestEvent = await prisma.webhookEvent.findFirst({
    where: {
      payload: {
        path: ["investor_id"],
        equals: investorId
      }
    },
    orderBy: {
      processed_at: "desc"
    },
    select: {
      processed_at: true
    }
  });

  return {
    id: investor.id,
    email: investor.email,
    kyc_status: investor.kyc_status,
    last_webhook_at:
      latestEvent?.processed_at.toISOString() ?? null
  };
}