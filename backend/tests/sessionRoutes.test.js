import assert from "node:assert/strict";
import express from "express";
import test from "node:test";
import api from "../routes/index.js";

test("session lifecycle routes are mounted under /api with the declared methods", async t => {
  const app = express();
  app.use(express.json());
  app.use("/api", api);
  app.use((req, res) => res.status(404).json({ error: "API endpoint not found." }));
  app.use((error, req, res, next) => {
    res.status(error.status || 500).json({ error: error.message });
  });

  const server = app.listen(0);
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  const apiUrl = `http://127.0.0.1:${server.address().port}/api`;
  const sessionId = "507f1f77bcf86cd799439011";
  const requests = [
    { method: "GET", path: `/appointments/${sessionId}`, expectedStatus: 401 },
    { method: "GET", path: `/sessions/${sessionId}`, expectedStatus: 401 },
    { method: "GET", path: `/sessions/${sessionId}/meeting`, expectedStatus: 404 },
    {
      method: "POST",
      path: `/sessions/${sessionId}/meeting`,
      expectedStatus: 404,
      expectedError: "API endpoint not found.",
    },
    { method: "PATCH", path: `/sessions/${sessionId}/meeting`, expectedStatus: 401 },
    { method: "POST", path: `/sessions/${sessionId}/start`, expectedStatus: 401 },
    { method: "POST", path: `/sessions/${sessionId}/join`, expectedStatus: 401 },
    { method: "POST", path: `/sessions/${sessionId}/request-end`, expectedStatus: 401 },
    { method: "PATCH", path: `/sessions/${sessionId}/request-end`, expectedStatus: 401 },
    { method: "POST", path: `/sessions/${sessionId}/complete`, expectedStatus: 401 },
    { method: "GET", path: `/reviews/appointment/${sessionId}`, expectedStatus: 401 },
    { method: "GET", path: "/tutors/earnings", expectedStatus: 401 },
    { method: "POST", path: "/tutors/withdrawals", expectedStatus: 401 },
    { method: "GET", path: "/admin/withdrawals", expectedStatus: 401 },
    { method: "GET", path: "/admin/sessions", expectedStatus: 401 },
    { method: "GET", path: `/admin/sessions/${sessionId}`, expectedStatus: 401 },
    {
      method: "POST",
      path: `/admin/withdrawals/${sessionId}/review`,
      expectedStatus: 401,
    },
  ];

  for (const { method, path, expectedStatus, expectedError } of requests) {
    const response = await fetch(`${apiUrl}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: path.endsWith("/meeting") && method === "PATCH"
        ? JSON.stringify({ meetingReference: "https://meet.google.com/abc-defg-hij" })
        : undefined,
    });
    assert.equal(response.status, expectedStatus, `${method} ${path || "/"}`);
    if (expectedError) {
      assert.deepEqual(await response.json(), { error: expectedError });
    }
  }
});
