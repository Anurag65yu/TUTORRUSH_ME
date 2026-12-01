import "dotenv/config";
import { HttpError } from "./utils/http.js";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import mongoose from "mongoose";
import api from "./routes/index.js";
import paymentWebhook from "./routes/paymentWebhook.js";

const app = express();

app.disable("x-powered-by");
app.use(helmet());

const allowedOrigins = new Set(
  (process.env.CORS_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean)
);

app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && allowedOrigins.has(origin)) {
    res.set("Access-Control-Allow-Origin", origin);
    res.vary("Origin");
    res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  }
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

app.get("/health", (req, res) => {
  res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({
    status: mongoose.connection.readyState === 1 ? "ok" : "starting",
    database: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
  });
});

app.use(
  "/api/auth",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  })
);
app.use(
  "/api/contact",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  })
);

app.post(
  "/api/payments/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
  paymentWebhook
);
app.use(express.json({ limit: "1mb" }));
app.use("/api", api);

app.use((req, res, next) =>
  next(new HttpError(404, "API endpoint not found."))
);

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  if (error.name === "ValidationError") {
    return res.status(400).json({
      error: "Validation failed.",
      details: Object.values(error.errors).map(item => ({
        field: item.path,
        message: item.message,
      })),
    });
  }
  if (error.code === 11000) {
    return res.status(409).json({
      error: "A record with a unique value already exists.",
      fields: Object.keys(error.keyPattern || {}),
    });
  }
  if (error.name === "CastError") {
    return res.status(400).json({ error: "Invalid resource identifier." });
  }

  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) {
    console.error("API request failed:", error);
  }
  res.status(status).json({
    error: status >= 500 ? "An internal server error occurred." : error.message,
  });
});

export default app;
