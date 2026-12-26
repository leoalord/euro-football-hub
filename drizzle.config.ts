import "./server/env";
import { defineConfig } from "drizzle-kit";

// Schema changes need a direct connection rather than Neon's pooled one
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

export default defineConfig({
  out: "./migrations",
  schema: "./server/db-schema.ts",
  dialect: "postgresql",
  dbCredentials: {
    url,
  },
});
