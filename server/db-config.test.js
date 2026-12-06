const test = require("node:test");
const assert = require("node:assert/strict");
const { createPoolConfig } = require("./db-config");

test("database config accepts a Supabase Postgres connection URI", () => {
  const config = createPoolConfig({ DATABASE_URL: "postgresql://db.example.test/postgres?sslmode=require" });
  assert.equal(config.connectionString, "postgresql://db.example.test/postgres?sslmode=require");
});

test("database config builds an SSL session-pooler connection from individual settings", () => {
  const config = createPoolConfig({
    DB_HOST: "aws-0-region.pooler.supabase.com",
    DB_PORT: "5432",
    DB_NAME: "postgres",
    DB_USER: "postgres.projectref",
    DB_PASSWORD: "test-password",
  });
  assert.equal(config.host, "aws-0-region.pooler.supabase.com");
  assert.equal(config.port, 5432);
  assert.equal(config.database, "postgres");
  assert.equal(config.user, "postgres.projectref");
  assert.equal(config.password, "test-password");
  assert.equal(config.ssl, true);
});

test("database config reports missing pooler fields and invalid ports", () => {
  assert.throws(() => createPoolConfig({}), /DATABASE_URL or all Supabase pooler variables/);
  assert.throws(() => createPoolConfig({
    DB_HOST: "aws-0-region.pooler.supabase.com",
    DB_PORT: "not-a-port",
    DB_NAME: "postgres",
    DB_USER: "postgres.projectref",
    DB_PASSWORD: "test-password",
  }), /DB_PORT must be a valid TCP port number/);
});
