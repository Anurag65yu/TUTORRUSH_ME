require("dotenv").config();

const app = require("./app");
const connectDB = require("./config/db");

async function start() {
  await connectDB();
  const port = Number(process.env.PORT) || 5000;
  const server = app.listen(port, () => {
    console.log(`TutorRush API listening on port ${port}`);
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      server.close(async () => {
        const mongoose = require("mongoose");
        await mongoose.disconnect();
        process.exit(0);
      });
    });
  }
}

start().catch(error => {
  console.error("API startup failed:", error);
  process.exitCode = 1;
});
