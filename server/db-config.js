function createPoolConfig(env = process.env) {
  const connectionString = env.DATABASE_URL?.trim();
  const poolOptions = {
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  };

  if (connectionString) return { ...poolOptions, connectionString };

  const required = ["DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD"];
  const missing = required.filter((name) => !env[name]?.trim());
  if (missing.length) {
    throw new Error(`Configure DATABASE_URL or all Supabase pooler variables: ${required.join(", ")}.`);
  }

  const port = Number(env.DB_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("DB_PORT must be a valid TCP port number.");
  }

  return {
    ...poolOptions,
    host: env.DB_HOST.trim(),
    port,
    database: env.DB_NAME.trim(),
    user: env.DB_USER.trim(),
    password: env.DB_PASSWORD,
    ssl: true,
  };
}

module.exports = { createPoolConfig };
