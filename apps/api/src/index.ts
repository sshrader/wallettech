import { createDb } from "@wallettech/db";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { TurnkeySigner, turnkeyConfigFromEnv } from "./signer/turnkey.js";

const cfg = loadConfig();
const { db } = createDb();
const turnkeyCfg = turnkeyConfigFromEnv();
const app = await buildApp(db, cfg, { signer: turnkeyCfg ? new TurnkeySigner(turnkeyCfg) : undefined });
app.log.info(turnkeyCfg ? "key service: turnkey configured" : "key service: not configured (wallet generation disabled)");

const port = Number(process.env.PORT ?? 3001);
await app.listen({ port, host: "0.0.0.0" });
