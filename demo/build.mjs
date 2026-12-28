// Makes demo/out: the store with its server running in the browser, for trying things safely.
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
rmSync("demo/out", { recursive: true, force: true });
cpSync("public", "demo/out", { recursive: true });
for (const f of ["_headers", "app.webmanifest", "admin.webmanifest", "sw.js", "icons"]) rmSync("demo/out/" + f, { recursive: true });
for (const f of ["worker.js", "seed.js"]) cpSync("src/" + f, "demo/out/" + f);
cpSync("demo/demo.js", "demo/out/demo.js");
cpSync("node_modules/sql.js/dist/sql-asm.js", "demo/out/sql.js");
const html = readFileSync("demo/out/index.html", "utf8");
writeFileSync("demo/out/index.html", html.replace(/<link rel="(manifest|icon|apple-touch-icon)".*\n/g, "").replace('<script src="art.js">', '<script src="sql.js"></script>\n<script src="demo.js"></script>\n<script src="art.js">'));
