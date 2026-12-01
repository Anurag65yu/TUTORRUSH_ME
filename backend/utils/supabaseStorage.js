import { createClient } from "@supabase/supabase-js";
import { HttpError } from "./http.js";

const bucketName =
  process.env.SUPABASE_TUTOR_DOCUMENTS_BUCKET || "tutor-qualification-documents";
let storageClient;

function getStorageClient() {
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new HttpError(
      503,
      "Tutor document storage is not configured on the server."
    );
  }
  storageClient ??= createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return storageClient;
}

async function getPrivateDocumentsBucket() {
  const client = getStorageClient();
  const { data: buckets, error } = await client.storage.listBuckets();
  if (error) {
    console.error("Unable to check tutor document storage configuration.");
    throw new HttpError(503, "Tutor document storage is unavailable.");
  }
  const bucket = buckets.find(item => item.name === bucketName);
  if (!bucket) {
    throw new HttpError(
      503,
      "Tutor document storage is not set up. Run npm run setup:storage in the backend."
    );
  }
  if (bucket.public) {
    throw new HttpError(
      503,
      "Tutor document storage must use a private bucket."
    );
  }
  return { client, bucketName };
}


const avatarBucketName = "tutorrush-profile-avatars";

async function getProfileAvatarBucket() {
  const client = getStorageClient();
  const { data: buckets, error: listError } = await client.storage.listBuckets();
  if (listError) {
    throw new HttpError(503, "Profile photo storage is unavailable.");
  }
  let bucket = buckets.find(item => item.name === avatarBucketName);
  if (!bucket) {
    const { error } = await client.storage.createBucket(avatarBucketName, {
      public: true,
      fileSizeLimit: 2 * 1024 * 1024,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
    });
    if (error && error.statusCode !== "409") {
      console.error("Unable to create profile photo storage bucket.");
      throw new HttpError(503, "Profile photo storage is not configured.");
    }
    const { data: refreshedBuckets, error: refreshError } = await client.storage.listBuckets();
    if (refreshError) throw new HttpError(503, "Profile photo storage is unavailable.");
    bucket = refreshedBuckets.find(item => item.name === avatarBucketName);
  }
  if (!bucket || !bucket.public) {
    throw new HttpError(503, "Profile photo storage bucket must allow public image reads.");
  }
  return { client, bucketName: avatarBucketName };
}

async function ensurePrivateDocumentsBucket() {
  const client = getStorageClient();
  const { data: buckets, error: listError } = await client.storage.listBuckets();
  if (listError) {
    throw new Error("Unable to list Supabase Storage buckets.");
  }
  const existing = buckets.find(item => item.name === bucketName);
  if (existing?.public) {
    throw new Error("The tutor documents bucket exists but is public.");
  }
  if (existing) {
    return false;
  }

  const { error } = await client.storage.createBucket(bucketName, {
    public: false,
    fileSizeLimit: 5 * 1024 * 1024,
    allowedMimeTypes: [
      "application/pdf",
      "image/jpeg",
      "image/png",
    ],
  });
  if (error) {
    if (error.statusCode === "403") {
      throw new Error(
        "Supabase denied bucket creation. Use a backend service-role key with Storage permissions or create the private bucket in the Supabase dashboard."
      );
    }
    throw new Error("Unable to create the private tutor documents bucket.");
  }
  return true;
}

export {
  bucketName,
  ensurePrivateDocumentsBucket,
  getPrivateDocumentsBucket,
  getProfileAvatarBucket,
};
