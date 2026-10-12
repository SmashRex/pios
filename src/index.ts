import { config } from "./config.js";
import { buildServer } from "./server.js";

const app = buildServer();

try {
  await app.listen({ port: config.PORT, host: "0.0.0.0" });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}