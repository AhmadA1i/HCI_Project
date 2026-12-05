const app = require("./app");

const port = process.env.PORT === undefined ? 4000 : Number(process.env.PORT);
const server = app.listen(port, "127.0.0.1", () => {
  console.log(`UniFind API listening on http://127.0.0.1:${server.address().port}`);
});

function stop() {
  server.close(() => process.exit(0));
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
