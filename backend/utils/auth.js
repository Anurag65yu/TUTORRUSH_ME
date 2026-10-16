import { jwtSecret } from "../middleware/auth.js";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import AuthSession from "../models/AuthSession.js";

const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function randomToken() {
  return crypto.randomBytes(48).toString("base64url");
}

function createAccessToken(user) {
  return jwt.sign({}, jwtSecret(), {
    algorithm: "HS256",
    subject: user._id.toString(),
    issuer: "tutorrush-api",
    audience: "tutorrush-client",
    expiresIn: process.env.ACCESS_TOKEN_TTL || "15m",
  });
}

async function createSession(user, userAgent) {
  const refreshToken = randomToken();
  await AuthSession.create({
    userId: user._id,
    refreshTokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
    userAgent: userAgent?.slice(0, 500),
  });

  return {
    accessToken: createAccessToken(user),
    refreshToken,
    tokenType: "Bearer",
    expiresIn: process.env.ACCESS_TOKEN_TTL || "15m",
  };
}

export { createAccessToken, createSession, hashToken, randomToken };
