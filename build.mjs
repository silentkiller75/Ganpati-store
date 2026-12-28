// Makes public/report.js from src/report.jsx. With --check, it only says whether that was done.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
const { outputFiles: [out] } = await build({ entryPoints: ["src/report.jsx"], bundle: true, minify: true, jsx: "automatic", target: "es2022", define: { "process.env.NODE_ENV": '"production"' }, legalComments: "inline", write: false });
if (!process.argv.includes("--check")) writeFileSync("public/report.js", out.contents);
else if (readFileSync("public/report.js", "utf8") !== out.text) { console.error("public/report.js is old. Run: npm run build"); process.exit(1); }
