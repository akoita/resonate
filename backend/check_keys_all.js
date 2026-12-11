const { PrismaClient } = require("@prisma/client");

async function check() {
  const prisma = new PrismaClient({ adapter: new (require('@prisma/adapter-pg').PrismaPg)({ connectionString: process.env.DATABASE_URL }) });
  
  const wallets = await prisma.wallet.findMany({
    take: 10
  });
  
  console.log("All Wallets:", wallets);
  await prisma.$disconnect();
}

check().catch(console.error);
