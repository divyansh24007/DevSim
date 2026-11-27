import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const srcDir = resolve(root, "src", "two26");
const outDir = resolve(root, "public");

if (existsSync(outDir)) {
  rmSync(outDir, { recursive: true, force: true });
}
mkdirSync(resolve(outDir, "two26"), { recursive: true });
cpSync(srcDir, resolve(outDir, "two26"), { recursive: true });
cpSync(resolve(srcDir, "index.html"), resolve(outDir, "index.html"));
console.log("Prepared static CDN assets in public/ and public/two26/ cleanly.");
