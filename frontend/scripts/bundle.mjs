/**
 * Bundle the React app with esbuild-wasm.
 * Used when Windows Application Control blocks Rollup/esbuild native binaries.
 */
import * as esbuild from "esbuild-wasm";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "dist");

await esbuild.initialize();
mkdirSync(outDir, { recursive: true });

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ["src/main.jsx"],
  bundle: true,
  format: "esm",
  outfile: join(outDir, "assets", "app.js"),
  jsx: "automatic",
  loader: { ".js": "jsx", ".jsx": "jsx" },
  define: {
    "process.env.NODE_ENV": '"production"',
    "import.meta.env.VITE_API_URL": '""',
    "import.meta.env.DEV": "false",
    "import.meta.env.PROD": "true",
    "import.meta.env.MODE": '"production"',
  },
  logLevel: "info",
});

writeFileSync(
  join(outDir, "index.html"),
  `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>AutoParts Business Analytics</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <script>
      tailwind.config = {
        theme: {
          extend: {
            fontFamily: { sans: ["DM Sans", "Segoe UI", "sans-serif"] }
          }
        }
      }
    </script>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  </head>
  <body class="bg-slate-50 text-slate-800 antialiased">
    <div id="root"></div>
    <script type="module" src="./assets/app.js"></script>
  </body>
</html>
`,
);

console.log("Wrote frontend/dist for Flask static hosting.");
await esbuild.stop();
