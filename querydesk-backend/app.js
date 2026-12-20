import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env.js";
import authRoutes from "./routes/authRoutes.js";
import complaintRoutes from "./routes/complaintRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import resourceRoutes from "./routes/resourceRoutes.js";
import clusterRoutes from "./routes/clusterRoutes.js";
import { downloadAttachment } from "./controllers/complaintController.js";
import { notFound, errorHandler } from "./middleware/error.js";

const app = express();
if (env.TRUST_PROXY) app.set("trust proxy", env.TRUST_PROXY);

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: env.CLIENT_URLS, allowedHeaders: ["Content-Type", "Authorization"] }));
if (!env.isProd) app.use(morgan("dev"));
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => res.json({ status: "ok" }));

// Routes sit at the root because the frontend calls /auth/login, /complaints, etc. directly.
app.use("/auth", authRoutes);
app.use("/complaints", complaintRoutes);
app.get("/attachments/:cid/:filename", downloadAttachment);
app.use(adminRoutes);     // /staff, /analytics
app.use(resourceRoutes);  // /resources, /bookings
app.use(clusterRoutes);   // /clusters, /hdps/propensity, /hdps/audit-logs

app.use(notFound);
app.use(errorHandler);

export default app;
