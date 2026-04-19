import { prisma } from "../../lib/prisma.js";

export type TenantFeatureSnapshot = {
  tenantId: string;
  appointmentCount30d: number;
  staffCount: number;
  activeServiceCount: number;
  completedOrderCount30d: number;
};

/**
 * Builds lightweight feature vectors from SQL snapshots for offline ML jobs.
 */
export class FeatureEngineeringService {
  async buildTenantSnapshot(tenantId: string): Promise<TenantFeatureSnapshot> {
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - 30);

    const [apptCount, staffCount, svcCount, orders] = await Promise.all([
      prisma.appointment.count({
        where: { tenantId, startTime: { gte: since } },
      }),
      prisma.staff.count({ where: { tenantId } }),
      prisma.service.count({ where: { tenantId, isActive: true } }),
      prisma.order.count({
        where: {
          tenantId,
          status: "COMPLETED",
          createdAt: { gte: since },
        },
      }),
    ]);

    return {
      tenantId,
      appointmentCount30d: apptCount,
      staffCount,
      activeServiceCount: svcCount,
      completedOrderCount30d: orders,
    };
  }
}
