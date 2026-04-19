import { PrismaClient, UserRole, SubscriptionPlan } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

/** Default SaaS tier rows for `PlatformPlan` — same role as the old migration INSERTs (data lives in seed, not in migration SQL). */
async function seedPlatformPlanCatalog() {
  const rows: Array<{
    planKey: (typeof SubscriptionPlan)[keyof typeof SubscriptionPlan];
    name: string;
    monthlyPrice: number;
    maxStaff: number;
    maxBookingsPerMonth: number;
    platformCommissionPercent: number;
    sortOrder: number;
  }> = [
    {
      planKey: SubscriptionPlan.BASIC,
      name: "Basic",
      monthlyPrice: 29,
      maxStaff: 10,
      maxBookingsPerMonth: 500,
      platformCommissionPercent: 2,
      sortOrder: 0,
    },
    {
      planKey: SubscriptionPlan.PRO,
      name: "Pro",
      monthlyPrice: 99,
      maxStaff: 50,
      maxBookingsPerMonth: 5000,
      platformCommissionPercent: 1,
      sortOrder: 1,
    },
    {
      planKey: SubscriptionPlan.ENTERPRISE,
      name: "Enterprise",
      monthlyPrice: 249,
      maxStaff: 500,
      maxBookingsPerMonth: 100_000,
      platformCommissionPercent: 0.25,
      sortOrder: 2,
    },
  ];

  for (const p of rows) {
    await prisma.platformPlan.upsert({
      where: { planKey: p.planKey },
      update: {},
      create: {
        planKey: p.planKey,
        name: p.name,
        monthlyPrice: p.monthlyPrice,
        maxStaff: p.maxStaff,
        maxBookingsPerMonth: p.maxBookingsPerMonth,
        platformCommissionPercent: p.platformCommissionPercent,
        active: true,
        sortOrder: p.sortOrder,
      },
    });
  }
}

async function main() {
  await seedPlatformPlanCatalog();

  const tenant = await prisma.tenant.upsert({
    where: { slug: "demo-salon" },
    update: {},
    create: {
      name: "Demo Beauty Salon",
      slug: "demo-salon",
      subscriptionPlan: SubscriptionPlan.PRO,
    },
  });

  await prisma.subscription.upsert({
    where: { tenantId: tenant.id },
    update: {},
    create: {
      tenantId: tenant.id,
      plan: SubscriptionPlan.PRO,
      status: "ACTIVE",
    },
  });

  const hash = await bcrypt.hash("Demo123!", 12);

  const admin = await prisma.user.upsert({
    where: {
      tenantId_email: { tenantId: tenant.id, email: "admin@demo.com" },
    },
    update: {},
    create: {
      email: "admin@demo.com",
      passwordHash: hash,
      role: UserRole.ADMIN,
      tenantId: tenant.id,
    },
  });

  const staffUser = await prisma.user.upsert({
    where: {
      tenantId_email: { tenantId: tenant.id, email: "stylist@demo.com" },
    },
    update: {},
    create: {
      email: "stylist@demo.com",
      passwordHash: hash,
      role: UserRole.STAFF,
      tenantId: tenant.id,
    },
  });

  await prisma.staff.upsert({
    where: { userId: staffUser.id },
    update: {},
    create: {
      userId: staffUser.id,
      tenantId: tenant.id,
      specialization: "Hair & Color",
      workingHours: {
        mon: { open: "09:00", close: "18:00" },
        tue: { open: "09:00", close: "18:00" },
        wed: { open: "09:00", close: "18:00" },
        thu: { open: "09:00", close: "18:00" },
        fri: { open: "09:00", close: "19:00" },
        sat: { open: "10:00", close: "16:00" },
        sun: null,
      },
    },
  });

  const custUser = await prisma.user.upsert({
    where: {
      tenantId_email: { tenantId: tenant.id, email: "customer@demo.com" },
    },
    update: {},
    create: {
      email: "customer@demo.com",
      passwordHash: hash,
      role: UserRole.CUSTOMER,
      tenantId: tenant.id,
    },
  });

  await prisma.customer.upsert({
    where: { userId: custUser.id },
    update: {},
    create: {
      userId: custUser.id,
      tenantId: tenant.id,
      phone: "+15555550100",
    },
  });

  const services = [
    { name: "Cut & Style", durationMinutes: 45, price: 65 },
    { name: "Full Color", durationMinutes: 90, price: 120 },
    { name: "Blowout", durationMinutes: 30, price: 40 },
  ];
  for (const s of services) {
    await prisma.service.upsert({
      where: {
        tenantId_name: { tenantId: tenant.id, name: s.name },
      },
      update: {},
      create: { tenantId: tenant.id, ...s },
    });
  }

  const products = [
    {
      name: "Shampoo (retail)",
      price: 24,
      stock: 40,
      lowStockThreshold: 5,
    },
    {
      name: "Styling spray",
      price: 18,
      stock: 3,
      lowStockThreshold: 5,
    },
  ];
  for (const p of products) {
    await prisma.product.upsert({
      where: {
        tenantId_name: { tenantId: tenant.id, name: p.name },
      },
      update: {},
      create: { tenantId: tenant.id, ...p },
    });
  }

  console.log("Seed OK — tenant:", tenant.slug, "admin:", admin.email);
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
