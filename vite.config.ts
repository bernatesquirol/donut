import { createSocket } from "node:dgram";
import { copyFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { offlineFile } from "./offlineFile";

/**
 * GitHub Pages serves no history fallback: a request for /creator has no
 * matching file and 404s. Pages does serve 404.html for unknown paths, so an
 * identical copy of index.html boots the router and it resolves the path
 * itself. Vite's dev server already falls back to index.html, so this is only
 * needed for the built site.
 */
function pagesSpaFallback(): Plugin {
  let outDir = "dist";
  return {
    name: "pages-spa-fallback",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const index = resolve(outDir, "index.html");
      if (existsSync(index)) copyFileSync(index, resolve(outDir, "404.html"));
    },
  };
}

/**
 * This computer's address on the local network, or "" without one. Asking
 * which address would be used to reach the internet skips the virtual adapters
 * (WSL, VPNs) that a list of interfaces would include. Nothing is sent:
 * connecting a UDP socket only picks the route.
 */
function lanHost(): Promise<string> {
  return new Promise((done) => {
    const socket = createSocket("udp4");
    const finish = (host: string) => {
      socket.close();
      done(host);
    };
    socket.once("error", () => finish(""));
    socket.connect(53, "1.1.1.1", () => finish(socket.address().address));
  });
}

// https://vite.dev/config/
export default defineConfig(async ({ command, isPreview }) => ({
  // The project page lives at <user>.github.io/donut/. Rename this to
  // the new repository when you fork the starter, or every asset 404s on
  // Pages. Dev keeps the root so local URLs stay short.
  //
  // `isPreview` matters: `vite preview` runs as command "serve" but serves
  // the built index.html, which already has the Pages base baked into every
  // asset URL. Without it, preview 404s on its own bundle.
  base: command === "build" || isPreview ? "/donut/" : "/",
  plugins: [pagesSpaFallback(), offlineFile()],
  define: {
    // Dev only: lets the QR code point phones here instead of at "localhost".
    "import.meta.env.VITE_LAN_HOST": JSON.stringify(
      command === "serve" && !isPreview ? await lanHost() : "",
    ),
  },
  server: {
    // Listen on the network too, so phones on the same Wi-Fi can join.
    host: true,
    port: 8080,
    open: true,
  },
}));
