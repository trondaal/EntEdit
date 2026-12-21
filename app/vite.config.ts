import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import pkg from "./package.json";

const graphdb: ProxyOptions = {
  target: "http://localhost:7200",
  changeOrigin: true,
  rewrite: (path) => path.replace(/^\/graphdb/, ""),
};

/**
 * The Workbench serves <base href="/">, so under /graphdb/ its scripts and styles would be
 * looked for at the site root and the graph visualization links open a page that never
 * loads. Rewrites the tag, as nginx.conf does for the Docker image.
 */
const workbench: ProxyOptions = {
  ...graphdb,
  selfHandleResponse: true,
  configure: (proxy) => {
    // A compressed page could not be rewritten
    proxy.on("proxyReq", (request) => request.setHeader("Accept-Encoding", "identity"));
    proxy.on("proxyRes", (upstream, _request, response) => {
      const headers = { ...upstream.headers };
      const isPage = headers["content-type"]?.startsWith("text/html");
      if (isPage) delete headers["content-length"];
      response.writeHead(upstream.statusCode ?? 502, headers);
      if (!isPage) {
        upstream.pipe(response);
        return;
      }
      const chunks: Buffer[] = [];
      upstream.on("data", (chunk: Buffer) => chunks.push(chunk));
      upstream.on("end", () =>
        response.end(
          Buffer.concat(chunks)
            .toString("utf8")
            .replace('<base href="/"', '<base href="/graphdb/"'),
        ),
      );
    });
  },
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // The build the interaction log says it was recorded with
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    chunkSizeWarningLimit: 600,
  },
  base: "/entedit/", // Set this to your subfolder name
  server: {
    proxy: {
      // SPARQL traffic goes through untouched; the first match wins
      "/graphdb/repositories": graphdb,
      "/graphdb": workbench,
    },
  },
});
