import { createServer } from "node:http";
import { createApp } from "./app.mjs";

const port = Number(process.env.PORT ?? 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("PORT must be an integer from 1 to 65535.");
  process.exit(2);
}
const server = createServer({ maxHeaderSize: 8192 }, createApp({
  allowedOrigin: process.env.ALLOWED_ORIGIN ?? "",
  instance: process.env.DEMO_INSTANCE_LABEL ?? "sample-worker",
}));
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.on("error", () => {
  console.error("Could not start the sample HTTP server.");
  process.exitCode = 1;
});
server.listen(port, "0.0.0.0", () => console.log(`Request inspector listening on ${port}`));
