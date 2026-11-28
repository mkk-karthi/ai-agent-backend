import cluster from "node:cluster";
import os from "node:os";
import app from "./app";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { redisClient } from "./config/redis";
import logger from "./utils/logger";

const createServer = async () => {
  try {
    await prisma.$connect();
    logger.info(`[Worker ${process.pid}] Database Connected`);

    const server = app.listen(env.PORT, () =>
      logger.info(`[Worker ${process.pid}] Server running on http://localhost:${env.PORT}`),
    );

    const shutdown = async () => {
      logger.info(`[Worker ${process.pid}] Shutting down worker...`);

      server.close(async () => {
        await Promise.allSettled([
          prisma.$disconnect(),
          redisClient.status !== "end" ? redisClient.quit() : Promise.resolve(),
        ]);
        logger.info(`[Worker ${process.pid}] Connections closed`);
        process.exit(0);
      });
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  } catch (error) {
    logger.error(`[Worker ${process.pid}] Failed to start server:`, error);
    await prisma.$disconnect();
    process.exit(1);
  }
};

const startCluster = () => {
  const numCPUs = os.availableParallelism ? os.availableParallelism() : os.cpus().length;
  logger.info(`[Primary ${process.pid}] Starting cluster with ${numCPUs} workers...`);

  const setupWorkerIPC = (worker: cluster.Worker) => {
    worker.on("message", (msg: any) => {
      if (msg && msg.type === "STOP_STREAM") {
        for (const id in cluster.workers) {
          const targetWorker = cluster.workers[id];
          if (targetWorker && targetWorker.id !== worker.id) {
            targetWorker.send(msg);
          }
        }
      }
    });
  };

  for (let i = 0; i < numCPUs; i++) {
    const worker = cluster.fork();
    setupWorkerIPC(worker);
  }

  cluster.on("exit", (worker, code, signal) => {
    logger.warn(
      `[Primary ${process.pid}] Worker ${worker.process.pid} died (code: ${code}, signal: ${signal}). Spawning replacement worker...`,
    );
    const newWorker = cluster.fork();
    setupWorkerIPC(newWorker);
  });

  const shutdownPrimary = () => {
    logger.info(`[Primary ${process.pid}] Shutting down cluster...`);
    for (const id in cluster.workers) {
      cluster.workers[id]?.process.kill();
    }
    process.exit(0);
  };

  process.on("SIGINT", shutdownPrimary);
  process.on("SIGTERM", shutdownPrimary);
};

if (env.ENABLE_CLUSTER && cluster.isPrimary) {
  startCluster();
} else {
  createServer();
}
