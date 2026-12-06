const { createClient } = require("@supabase/supabase-js");

const bucketName = process.env.SUPABASE_STORAGE_BUCKET || "unifind-photos";
let client;
let testFiles;

if (process.env.NODE_ENV === "test") {
  testFiles = new Map();
} else {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for photo storage.");
  }
  client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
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
