/** Loads .env for local runs. Real environment variables always win. */
import fs from "fs";

if (process.env.NODE_ENV !== "production" && fs.existsSync(".env")) {
  for (const line of fs.readFileSync(".env", "utf-8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    const value = match[2].replace(/^(["'])(.*)\1$/, "$2");
    if (value) process.env[match[1]] ??= value;
  }
}
