// Crée (ou met à jour) un administrateur sans toucher aux autres données.
// Usage (dans le conteneur de l'API) :
//   docker exec -e ADMIN_EMAIL=moi@exemple.com -e ADMIN_PASSWORD='MotDePasseSolide1!' cloudops-api node prisma/create-admin.js
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error('ADMIN_EMAIL et ADMIN_PASSWORD sont obligatoires');
  }
  if (password.length < 8) {
    throw new Error('ADMIN_PASSWORD doit contenir au moins 8 caractères');
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.upsert({
    where: { email },
    update: { role: 'ADMIN', passwordHash, isActive: true },
    create: {
      email,
      passwordHash,
      firstName: process.env.ADMIN_FIRST_NAME || 'Admin',
      lastName: process.env.ADMIN_LAST_NAME || 'CloudOps',
      role: 'ADMIN',
    },
  });
  console.log(`Administrateur prêt : ${user.email}`);
}

main()
  .catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
