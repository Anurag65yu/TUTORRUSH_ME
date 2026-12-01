import "dotenv/config";
import mongoose from "mongoose";
import Subject from "../models/Subject.js";

const subjects = [
  { name: "Accountancy", slug: "accountancy" },
  { name: "Biology", slug: "biology" },
  { name: "Business Studies", slug: "business-studies" },
  { name: "Chemistry", slug: "chemistry" },
  { name: "Computer Science", slug: "computer-science" },
  { name: "Economics", slug: "economics" },
  { name: "English", slug: "english" },
  { name: "Geography", slug: "geography" },
  { name: "Hindi", slug: "hindi" },
  { name: "History", slug: "history" },
  { name: "Mathematics", slug: "mathematics" },
  { name: "Physics", slug: "physics" },
  { name: "Political Science", slug: "political-science" },
  { name: "Science", slug: "science" },
];

try {
  await mongoose.connect(process.env.MONGODB_URI);
  const result = await Subject.bulkWrite(
    subjects.map(subject => ({
      updateOne: {
        filter: { slug: subject.slug },
        update: { $setOnInsert: { ...subject, isActive: true } },
        upsert: true,
      },
    })),
    { ordered: false }
  );
  console.log(`Catalogue ready. Added ${result.upsertedCount} default subjects.`);
} catch (error) {
  console.error("Catalogue seeding failed:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
