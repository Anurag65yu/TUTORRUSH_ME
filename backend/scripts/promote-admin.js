require("dotenv").config();

const mongoose = require("mongoose");
const User = require("../models/User");

async function promoteAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!email) {
    throw new Error("Set ADMIN_EMAIL to an existing account before promotion.");
  }
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  const result = await User.updateOne(
    { email },
    { $addToSet: { roles: "ADMIN" } }
  );
  if (result.matchedCount !== 1) {
    throw new Error("No account exists for ADMIN_EMAIL.");
  }
  console.log("Administrator role granted.");
}

promoteAdmin()
  .catch(error => {
    console.error("Admin promotion failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
