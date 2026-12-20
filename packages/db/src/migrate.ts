import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { createDb } from "./client.js";

const { db, pool } = createDb();
const folder = fileURLToPath(new URL("../migrations", import.meta.url));

await migrate(db, { migrationsFolder: folder });
console.log("migrations applied");
await pool.end();
