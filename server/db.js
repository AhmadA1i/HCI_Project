const fs = require("node:fs");
const path = require("node:path");
const { Pool, types } = require("pg");

types.setTypeParser(20, Number);
types.setTypeParser(1114, (value) => value.replace("T", " "));
types.setTypeParser(1184, (value) => value.replace("T", " ").replace(/([+-]\d{2}:\d{2}|Z)$/, ""));

let pool;
if (process.env.NODE_ENV === "test") {
  const { newDb } = require("pg-mem");
  const memoryDatabase = newDb({ autoCreateForeignKeyIndices: true });
  const adapter = memoryDatabase.adapters.createPg();
  pool = new adapter.Pool();
} else {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required. Configure it with your Supabase Postgres connection string.");
  }
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
}

const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
const initializationSchema = process.env.NODE_ENV === "test"
  ? schema.replace(/^ALTER TABLE \w+ ENABLE ROW LEVEL SECURITY;$/gm, "")
  : schema;

async function initializeDatabase() {
  await pool.query(initializationSchema);
  const result = await pool.query("SELECT COUNT(*)::integer AS count FROM reports WHERE type = 'Found'");
  if (result.rows[0].count > 0) return;

  const today = new Date().toISOString().slice(0, 10);
  const examples = [
    ["Blue water bottle", "Other", "Insulated bottle with a small mountain sticker.", "Central Library, 2nd floor"],
    ["Silver keyring", "Keys", "Three keys on a plain metal ring.", "Student Centre, reception"],
    ["Black card wallet", "Wallet", "Slim black wallet found near the study area.", "Engineering Building, lobby"],
  ];
  for (const [itemName, category, description, location] of examples) {
    await pool.query(`
      INSERT INTO reports (type, item_name, category, description, location, report_date, owner_email)
      VALUES ('Found', $1, $2, $3, $4, $5, 'student@unifind.test')
    `, [itemName, category, description, location, today]);
  }
}

async function query(text, values = []) {
  return pool.query(text, values);
}

async function transaction(operation) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await operation((text, values = []) => client.query(text, values));
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("Database rollback failed.", rollbackError);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function closeDatabase() {
  await pool.end();
}

module.exports = { closeDatabase, initializeDatabase, query, transaction };
