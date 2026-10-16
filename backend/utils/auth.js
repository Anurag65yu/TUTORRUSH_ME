const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");
const AuthSession = require("../models/AuthSession");
const { jwtSecret } = require("../middleware/auth");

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

module.exports = { createAccessToken, createSession, hashToken, randomToken };
