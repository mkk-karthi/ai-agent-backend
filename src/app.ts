import path from "path";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import routes from "./routes";
import cookieParser from "cookie-parser";
import { errorMiddleware } from "./middlewares/error.middleware";
import rateLimit from "express-rate-limit";
import { RedisStore, type RedisReply } from "rate-limit-redis";
import { prisma } from "./config/prisma";
import { redisClient } from "./config/redis";
import { appConfig } from "./config/app.config";
import { setupSwagger } from "./docs";

const app = express();

const allowedOrigins: string[] = ["https://localhost:3000", "http://localhost:3000"];
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(
  cors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin) return callback(null, true);

      if (allowedOrigins.indexOf(origin) > -1) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(cookieParser());

setupSwagger(app);

app.use(
  rateLimit({
    windowMs: appConfig.security.rateLimit.windowMs,
    max: appConfig.security.rateLimit.max,
    statusCode: 429,
    passOnStoreError: true,
    store: new RedisStore({
      sendCommand: (...args: string[]) =>
        redisClient.call(...(args as [string, ...string[]])) as Promise<RedisReply>,
    }),
    message: { success: false, code: 429, message: "Too Many Requests" },
  }),
);

app.use(morgan("dev"));

app.get("/health", async (req, res) => {
  try {
    // Verify both DB and Redis connections internally without exposing server internals
    await Promise.all([
      prisma.$queryRaw`SELECT 1`,
      redisClient.ping(),
    ]);

    return res.status(200).json({ status: "ok" });
  } catch (err: any) {
    return res.status(503).json({ status: "error" });
  }
});

const staticOptions = {
  setHeaders: (res: express.Response) => {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  },
};

app.use(
  "/uploads/agent",
  express.static(path.join(process.cwd(), "uploads", "admin", "agent"), staticOptions),
);
app.use(
  "/api/uploads/agent",
  express.static(path.join(process.cwd(), "uploads", "admin", "agent"), staticOptions),
);

app.use("/api", routes);

app.use(errorMiddleware);

export default app;
