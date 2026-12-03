import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, type Plugin } from "vite";

async function handlePanoProxy(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const parsed = new URL(req.url || "", "http://localhost");
    const targetParam = parsed.searchParams.get("url");
    if (!targetParam) {
      res.statusCode = 400;
      res.end("Missing url parameter");
      return;
    }

    const target = new URL(targetParam);
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      res.statusCode = 400;
      res.end("Only http/https URLs are supported");
      return;
    }

    const upstream = await fetch(target.toString(), {
      headers: {
        Referer: "https://www.zillow.com/",
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      },
    });

    res.statusCode = upstream.status;
    const contentType = upstream.headers.get("content-type");
    if (contentType) {
      res.setHeader("Content-Type", contentType);
    }
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Cache-Control", "public, max-age=3600");

    const body = Buffer.from(await upstream.arrayBuffer());
    res.end(body);
  } catch (err) {
    res.statusCode = 502;
    res.end(err instanceof Error ? err.message : "Proxy fetch failed");
  }
}

function panoCorsProxy(): Plugin {
  return {
    name: "pano-cors-proxy",
    configureServer(server) {
      server.middlewares.use("/__pano-proxy", (req, res) => {
        void handlePanoProxy(req, res);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use("/__pano-proxy", (req, res) => {
        void handlePanoProxy(req, res);
      });
    },
  };
}

export default defineConfig({
  base: "./",
  resolve: {
    dedupe: ["three"],
  },
  plugins: [panoCorsProxy()],
});
