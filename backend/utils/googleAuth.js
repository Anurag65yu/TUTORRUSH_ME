import { createPublicKey, verify as verifySignature } from "node:crypto";
import { HttpError } from "./http.js";

const GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
let cachedKeys = new Map();
let keysExpireAt = 0;

function decodePart(value) {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
}

async function loadGoogleKeys(force = false) {
  if (!force && cachedKeys.size && Date.now() < keysExpireAt) {
    return cachedKeys;
  }

  let response;
  try {
    response = await fetch(GOOGLE_CERTS_URL, {
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new HttpError(503, "Google sign-in is temporarily unavailable.");
  }
  if (!response.ok) {
    throw new HttpError(503, "Google sign-in is temporarily unavailable.");
  }

  const body = await response.json();
  cachedKeys = new Map(
    (body.keys || [])
      .filter(key => key.kid && key.kty === "RSA" && key.alg === "RS256")
      .map(key => [key.kid, key])
  );
  const cacheControl = response.headers.get("cache-control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] || 3600);
  keysExpireAt = Date.now() + Math.max(60, Math.min(maxAge, 86400)) * 1000;
  return cachedKeys;
}

async function verifyGoogleIdToken(token) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new HttpError(503, "Google sign-in has not been configured yet.");
  }
  if (typeof token !== "string" || token.length > 8192) {
    throw new HttpError(401, "Invalid Google sign-in credential.");
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new HttpError(401, "Invalid Google sign-in credential.");
  }

  let header;
  let claims;
  try {
    header = decodePart(parts[0]);
    claims = decodePart(parts[1]);
  } catch {
    throw new HttpError(401, "Invalid Google sign-in credential.");
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    throw new HttpError(401, "Invalid Google sign-in credential.");
  }

  let keys = await loadGoogleKeys();
  let jwk = keys.get(header.kid);
  if (!jwk) {
    keys = await loadGoogleKeys(true);
    jwk = keys.get(header.kid);
  }
  if (!jwk) {
    throw new HttpError(401, "Invalid Google sign-in credential.");
  }

  let signatureValid = false;
  try {
    const publicKey = createPublicKey({ key: jwk, format: "jwk" });
    signatureValid = verifySignature(
      "RSA-SHA256",
      Buffer.from(`${parts[0]}.${parts[1]}`),
      publicKey,
      Buffer.from(parts[2], "base64url")
    );
  } catch {
    signatureValid = false;
  }
  if (!signatureValid) {
    throw new HttpError(401, "Invalid Google sign-in credential.");
  }

  const now = Math.floor(Date.now() / 1000);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (
    !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) ||
    !audience.includes(clientId) ||
    typeof claims.exp !== "number" ||
    claims.exp <= now ||
    typeof claims.iat !== "number" ||
    claims.iat > now + 60 ||
    typeof claims.sub !== "string" ||
    typeof claims.email !== "string" ||
    claims.email_verified !== true
  ) {
    throw new HttpError(401, "Google account verification failed.");
  }

  return {
    sub: claims.sub,
    email: claims.email.trim().toLowerCase(),
    name: typeof claims.name === "string" ? claims.name.trim() : "",
    picture: typeof claims.picture === "string" && /^https:\/\/(?:lh3\.googleusercontent\.com|lh[0-9]+\.googleusercontent\.com|googleusercontent\.com|[a-z0-9-]+\.ggpht\.com)\//i.test(claims.picture) ? claims.picture : "",
    iat: claims.iat,
  };
}

export { verifyGoogleIdToken };
