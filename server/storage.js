const { createClient } = require("@supabase/supabase-js");

const bucketName = (process.env.SUPABASE_STORAGE_BUCKET || process.env.DB_STORAGE_BUCKET || "unifind-photos").trim();
let client;
let testFiles;

if (process.env.NODE_ENV === "test") {
  testFiles = new Map();
} else {
  const projectUrl = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!projectUrl || !serviceKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for photo storage.");
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(projectUrl);
  } catch {
    throw new Error("SUPABASE_URL must be the Supabase Project URL, for example https://<project-ref>.supabase.co.");
  }
  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("SUPABASE_URL must start with http:// or https:// and point to your Supabase project.");
  }
  client = createClient(projectUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function uploadPhoto(filename, buffer, contentType) {
  if (testFiles) {
    if (testFiles.has(filename)) throw new Error("A photo with this storage key already exists.");
    testFiles.set(filename, { buffer: Buffer.from(buffer), contentType });
    return;
  }
  const { error } = await client.storage.from(bucketName).upload(filename, buffer, {
    contentType,
    upsert: false,
  });
  if (error) throw error;
}

async function downloadPhoto(filename) {
  if (testFiles) return testFiles.get(filename) || null;
  const { data, error } = await client.storage.from(bucketName).download(filename);
  if (error) {
    if (error.statusCode === "404" || error.status === 404) return null;
    throw error;
  }
  return { buffer: Buffer.from(await data.arrayBuffer()), contentType: data.type || "application/octet-stream" };
}

async function deletePhoto(filename) {
  if (testFiles) {
    testFiles.delete(filename);
    return;
  }
  const { error } = await client.storage.from(bucketName).remove([filename]);
  if (error) throw error;
}

module.exports = { deletePhoto, downloadPhoto, uploadPhoto };
