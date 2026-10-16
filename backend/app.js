require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const mongoose = require("mongoose");
const api = require("./routes");
const paymentWebhook = require("./routes/paymentWebhook");
const { HttpError } = require("./utils/http");

const app = express();

app.disable("x-powered-by");
app.use(helmet());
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

module.exports = app;
