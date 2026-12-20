import { createDb } from "@wallettech/db";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

const cfg = loadConfig();
const { db } = createDb();
const app = await buildApp(db, cfg);

const port = Number(process.env.PORT ?? 3001);
await app.listen({ port, host: "0.0.0.0" });
