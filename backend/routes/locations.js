import express from "express";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../utils/http.js";

const router = express.Router();
const reverseGeocodeCache = new Map();
const forwardGeocodeCache = new Map();
let lastGeocodeAt = 0;
let geocodeQueue = Promise.resolve();

function scheduleGeocode(url) {
  const request = geocodeQueue.then(async () => {
    const waitMs = Math.max(0, 1000 - (Date.now() - lastGeocodeAt));
    if (waitMs) {
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }
    lastGeocodeAt = Date.now();
    const response = await fetch(url, {
      headers: {
        "Accept-Language": "en",
        "User-Agent": "TutorRush/1.0 (https://tutorrush.me)",
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      throw new Error(`Geocoding service returned HTTP ${response.status}.`);
    }
    return response.json();
  });
  geocodeQueue = request.catch(() => {});
  return request;
}

router.get("/reverse-geocode", requireAuth, async (req, res) => {
  const latitude = Number(req.query.latitude);
  const longitude = Number(req.query.longitude);
  if (
    !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    !Number.isFinite(longitude) || longitude < -180 || longitude > 180
  ) {
    throw new HttpError(400, "Valid latitude and longitude are required.");
  }

  const cacheKey = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
  const cached = reverseGeocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json({
      address: cached.address,
      city: cached.city,
      cached: true,
      periodicReverseAllowed: Boolean(process.env.GEOCODING_BASE_URL),
    });
    return;
  }

  const baseUrl = (process.env.GEOCODING_BASE_URL ||
    "https://nominatim.openstreetmap.org").replace(/\/+$/, "");
  try {
    const query = new URLSearchParams({
      format: "jsonv2",
      lat: String(latitude),
      lon: String(longitude),
      zoom: "18",
      addressdetails: "1",
    });
    const result = await scheduleGeocode(
      `${baseUrl}/reverse?${query.toString()}`
    );
    if (typeof result.display_name !== "string" || !result.display_name.trim()) {
      throw new Error("Geocoding service returned no readable address.");
    }
    const addressParts = result.address || {};
    const city = addressParts.city ||
      addressParts.town ||
      addressParts.village ||
      addressParts.municipality ||
      addressParts.suburb ||
      addressParts.county ||
      addressParts.state_district ||
      addressParts.state ||
      result.display_name.split(",").slice(-3).join(", ").slice(0, 100);
    const value = {
      address: result.display_name,
      city,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    };
    reverseGeocodeCache.set(cacheKey, value);
    if (reverseGeocodeCache.size > 5000) {
      reverseGeocodeCache.delete(reverseGeocodeCache.keys().next().value);
    }
    res.json({
      address: value.address,
      city: value.city,
      cached: false,
      periodicReverseAllowed: Boolean(process.env.GEOCODING_BASE_URL),
    });
  } catch (error) {
    console.error("Reverse geocoding failed:", error);
    throw new HttpError(503, "Unable to look up this address. You can enter it manually.");
  }
});

router.get("/search", requireAuth, async (req, res) => {
  const queryText = typeof req.query.query === "string"
    ? req.query.query.trim()
    : "";
  if (queryText.length < 3 || queryText.length > 100) {
    throw new HttpError(400, "Enter an address or area between 3 and 100 characters.");
  }

  const cacheKey = queryText.toLowerCase();
  const cached = forwardGeocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json({ locations: cached.locations, cached: true });
    return;
  }
  const baseUrl = (process.env.GEOCODING_BASE_URL ||
    "https://nominatim.openstreetmap.org").replace(/\/+$/, "");
  try {
    const parameters = new URLSearchParams({
      format: "jsonv2",
      q: queryText,
      limit: "5",
      addressdetails: "1",
    });
    const results = await scheduleGeocode(
      `${baseUrl}/search?${parameters.toString()}`
    );
    const locations = results
      .filter(result =>
        typeof result.display_name === "string" &&
        Number.isFinite(Number(result.lat)) &&
        Number.isFinite(Number(result.lon))
      )
      .map(result => {
        const address = result.address || {};
        return {
          address: result.display_name,
          city: address.city ||
            address.town ||
            address.village ||
            address.municipality ||
            address.suburb ||
            address.county ||
            address.state_district ||
            address.state ||
            "",
          coordinates: {
            type: "Point",
            coordinates: [Number(result.lon), Number(result.lat)],
          },
        };
      });
    const value = {
      locations,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    };
    forwardGeocodeCache.set(cacheKey, value);
    if (forwardGeocodeCache.size > 2000) {
      forwardGeocodeCache.delete(forwardGeocodeCache.keys().next().value);
    }
    res.json({ locations, cached: false });
  } catch (error) {
    console.error("Address search failed:", error);
    throw new HttpError(503, "Unable to search addresses right now. You can choose a map point.");
  }
});

export default router;
