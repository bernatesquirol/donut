import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { build, type Plugin, type Rollup } from "vite";

/**
 * Makes `offline.html`: the admin and the big screen in one file that opens
 * from the disk. The admin downloads it with a session put in it: see
 * src/file. Written beside the built site; in dev, made when asked for.
 */
export function offlineFile(): Plugin {
  let root = "";
  let outDir = "";
  return {
    name: "offline-file",
    configResolved(config) {
      root = config.root;
      outDir = resolve(root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use("/offline.html", (_req, res, next) => {
        page(root).then((html) => {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(html);
        }, next);
      });
    },
    async closeBundle() {
      if (existsSync(resolve(outDir, "index.html")))
        writeFileSync(resolve(outDir, "offline.html"), await page(root));
    },
  };
}

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/** Inside an HTML script, whatever the text says. */
const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

async function page(root: string): Promise<string> {
  const data = (path: string) =>
    `data:${MIME[extname(path)]};base64,` +
    readFileSync(resolve(root, "public", path)).toString("base64");
  // Apart, because their styles would step on each other's.
  const [admin, screen] = await Promise.all([
    bundle(root, "admin"),
    bundle(root, "screen"),
  ]);
  const style = readFileSync(resolve(root, "public/style.css"), "utf8")
    // Licensed, and not ours to hand out: only the computer's own.
    .replace(/url\("fonts\/american-typewriter[^)]*\)\s*format\([^)]*\),/, "")
    .replace(/url\("(fonts\/[^"]+)"\)/g, (_, path) => `url("${data(path)}")`);
  const assets = Object.fromEntries(
    ["assets/el-donut.png", "assets/radio-mandra.png"].map((path) => [
      `/${path}`,
      data(path),
    ]),
  );
  return `<!doctype html>
<html lang="ca">
<head>
<meta charset="UTF-8" />
<script type="application/json" id="donut-session">null</script>
<link rel="icon" type="image/png" href="${data("favicon.png")}" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<title>El Donut</title>
<style>${style}</style>
</head>
<body>
<div id="app"></div>
<script type="application/json" id="donut-assets">${json(assets)}</script>
<script type="application/json" id="donut-pages">${json({ admin, screen })}</script>
<script>
const pages = JSON.parse(document.getElementById("donut-pages").textContent);
const asked = new URLSearchParams(location.search).get("page");
const { css, js } = pages[asked] ?? pages.admin;
const style = document.createElement("style");
style.textContent = css;
const script = document.createElement("script");
script.type = "module";
script.textContent = js;
document.head.append(style, script);
</script>
</body>
</html>
`;
}

async function bundle(root: string, name: string) {
  const none = resolve(root, "src/file/none.ts");
  const built = (await build({
    root,
    configFile: false,
    publicDir: false,
    logLevel: "warn",
    mode: "production",
    // No key of Firebase gets in, from .env or from the computer's.
    envDir: resolve(root, "src/file"),
    envPrefix: "DONUT_FILE_",
    define: { "import.meta.env.VITE_FILE": '"yes"' },
    resolve: { alias: { "firebase/app": none, "firebase/database": none } },
    build: {
      write: false,
      cssCodeSplit: false,
      modulePreload: false,
      chunkSizeWarningLimit: 5000,
      rollupOptions: {
        input: resolve(root, `src/file/${name}.ts`),
        output: { inlineDynamicImports: true },
      },
    },
  })) as Rollup.RollupOutput;
  let js = "";
  let css = "";
  for (const file of built.output) {
    if (file.type === "chunk") js += file.code;
    else if (file.fileName.endsWith(".css")) css += String(file.source);
  }
  return { js, css };
}
