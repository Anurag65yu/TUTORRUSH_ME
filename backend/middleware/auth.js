const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { HttpError } = require("../utils/http");

function jwtSecret() {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new HttpError(
      500,
      "Server authentication is not configured. Set JWT_ACCESS_SECRET to at least 32 bytes."
    );
  }
  return secret;
}

async function requireAuth(req, res, next) {
  try {
    const authorization = req.get("authorization") || "";
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      throw new HttpError(401, "Authentication is required.");
    }

    const secret = jwtSecret();
    let claims;
    try {
      claims = jwt.verify(match[1], secret, {
        algorithms: ["HS256"],
        issuer: "tutorrush-api",
        audience: "tutorrush-client",
      });
    } catch {
      throw new HttpError(401, "Access token is invalid or expired.");
    }

    const user = await User.findById(claims.sub);
    if (!user || user.accountStatus !== "ACTIVE") {
      throw new HttpError(401, "This account cannot access the service.");
    }

    req.user = {
      id: user._id,
      email: user.email,
      roles: user.roles?.length ? user.roles : [user.role],
      emailVerified: user.emailVerified,
    };
    next();
  } catch (error) {
    next(error);
  }
}

function requireRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.some(role => req.user.roles.includes(role))) {
      return next(new HttpError(403, "You are not authorized for this action."));
    }
    next();
  };
}

function requireVerifiedEmail(req, res, next) {
  if (!req.user?.emailVerified) {
    return next(new HttpError(403, "Verify your email before continuing."));
  }
  next();
}

module.exports = { jwtSecret, requireAuth, requireRoles, requireVerifiedEmail };
