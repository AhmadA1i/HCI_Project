const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "..", ".env") });

const app = require("./app");
const database = require("./db");

const port = process.env.PORT === undefined ? 4000 : Number(process.env.PORT);
let server;

async function start() {
  await database.initializeDatabase();
  server = app.listen(port, "0.0.0.0", () => {
    console.log(`UniFind API listening on http://127.0.0.1:${server.address().port}`);
  });
}

function stop() {
  if (!server) {
    database.closeDatabase().finally(() => process.exit(0));
    return;
  }
  server.close(() => {
    database.closeDatabase().finally(() => process.exit(0));
  });
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
start().catch((error) => {
  console.error("Could not start UniFind API.", error);
  process.exitCode = 1;
});
