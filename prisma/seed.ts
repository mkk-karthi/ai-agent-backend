import { prisma } from "../src/config/prisma";
import { hashPassword } from "../src/utils/password";
import { seedJobSearchTool } from "./seeders/jobSearchTool.seeder";

const main = async () => {
  const password = await hashPassword("Admin@123");

  await prisma.user.upsert({
    where: {
      email: "admin@gmail.com",
    },
    update: {},
    create: {
      email: "admin@gmail.com",
      password,
      firstName: "admin",
      role: "ADMIN",
      authProvider: "LOCAL",
      mailVerifiedAt: new Date(),
    },
  });

  await prisma.provider.upsert({
    where: {
      id: 1,
    },
    update: {
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
      visionModel: "gemini-3.8-flash",
    },
    create: {
      name: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
      visionModel: "gemini-3.8-flash",
    },
    select: { id: true },
  });

  await prisma.provider.upsert({
    where: {
      id: 2,
    },
    update: {
      visionModel: "gpt-6-luna",
    },
    create: {
      name: "openai",
      status: "INACTIVE",
      visionModel: "gpt-6-luna",
    },
    select: { id: true },
  });

  await prisma.provider.upsert({
    where: {
      id: 3,
    },
    update: {
      baseUrl: "https://api.groq.com/openai/v1",
      visionModel: "qwen/qwen3.8-27b",
    },
    create: {
      name: "groq",
      status: "INACTIVE",
      baseUrl: "https://api.groq.com/openai/v1",
      visionModel: "qwen/qwen3.8-27b",
    },
    select: { id: true },
  });

  // Seed Job Search Tool & Agents
  await seedJobSearchTool(prisma);

  console.log("Seeding done");
};

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
