import "dotenv/config";
import { ensurePrivateDocumentsBucket } from "../utils/supabaseStorage.js";

try {
  const created = await ensurePrivateDocumentsBucket();
  console.log(
    created
      ? "Created the private tutor documents bucket."
      : "The private tutor documents bucket is ready."
  );
} catch (error) {
  console.error("Supabase Storage setup failed:", error.message);
  process.exitCode = 1;
}
