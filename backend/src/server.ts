import Fastify from "fastify";
import staticFiles from "@fastify/static";
import { fileURLToPath } from "node:url";
import { createEmulator, EmulatorUnavailable } from "./emulator.js";
import { bucketRegion, enabledRegions, LabError, registerS3, validateBucket } from "./s3.js";

const emulator = createEmulator();
const apiPort = Number(process.env.SBG_CONSOLE_PORT ?? 8080);
const websitePort = Number(process.env.SBG_WEBSITE_PORT ?? 8081);
const bindHost = process.env.SBG_CONTAINER === "true" ? "0.0.0.0" : "127.0.0.1";
const adminHost = `127.0.0.1:${apiPort}`;
const adminOrigin = `http://${adminHost}`;

const app = Fastify({ requestTimeout: 30000 });
app.addHook("onRequest", async (request, reply) => {
  if (request.headers.host !== adminHost) throw new LabError("Forbidden", 403);
  reply.header("x-content-type-options", "nosniff")
    .header("cross-origin-resource-policy", "same-origin")
    .header("x-frame-options", "DENY")
    .header("content-security-policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  if (!request.url.startsWith("/api/")) return;
  reply.header("cache-control", "no-store");
  const origin = request.headers.origin;
  if (request.headers["x-sbg-console"] !== "1" || request.headers["sec-fetch-site"] === "cross-site"
    || (origin !== undefined && origin !== adminOrigin) || request.method === "OPTIONS") {
    throw new LabError("Forbidden", 403);
  }
});

app.setErrorHandler((error, _request, reply) => {
  if (error instanceof LabError) return reply.code(error.statusCode).send({ code: error.code });
  if (error instanceof EmulatorUnavailable) return reply.code(503).send({ code: "EmulatorUnavailable" });
  const failure = error as { name?: string; code?: string; statusCode?: number; $metadata?: { httpStatusCode?: number } };
  const status = failure.$metadata?.httpStatusCode ?? failure.statusCode;
  if (status && status >= 400 && status < 500) {
    return reply.code(status).send({ code: failure.name ?? "InvalidRequest" });
  }
  return reply.code(503).send({ code: "EmulatorUnavailable" });
});

app.addContentTypeParser("application/octet-stream", (_request, stream, done) => done(null, stream));
const status = async () => {
  await (await emulator.s3()).listBuckets({ MaxBuckets: 1 });
  return { connected: true, enabledRegions };
};
app.get("/api/v1/status", status);
app.get("/healthz", status);
registerS3(app, emulator, websitePort);
await app.register(staticFiles, { root: fileURLToPath(new URL("../../frontend/dist/", import.meta.url)), index: false });
app.get("/", (_request, reply) => reply.sendFile("index.html"));
app.setNotFoundHandler((request, reply) => {
  if (request.method === "GET" && !request.url.startsWith("/api/") && request.headers.accept?.includes("text/html")) {
    return reply.sendFile("index.html");
  }
  return reply.code(404).send({ code: "NotFound" });
});

const website = Fastify({ exposeHeadRoutes: false, requestTimeout: 15000 });
website.route({
  method: ["GET", "HEAD"], url: "/*",
  async handler(request, reply) {
    const host = request.headers.host?.match(/^([a-z0-9.-]+)\.localhost:(\d+)$/);
    if (!host || Number(host[2]) !== websitePort) return reply.code(404).send("Not found");
    reply.header("cache-control", "no-store")
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'self' data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'none'; object-src 'none'; base-uri 'self'");
    try {
      const bucket = validateBucket(host[1]);
      const region = await bucketRegion(await emulator.s3(), bucket);
      const upstream = await emulator.website(bucket, region, request.method as "GET" | "HEAD", request.url);
      const code = upstream.statusCode ?? 503;
      if (code >= 300 && code < 400 && upstream.headers.location) {
        const expected = `${bucket}.s3-website.${region}.localhost`;
        const redirect = new URL(upstream.headers.location, `http://${expected}`);
        upstream.resume();
        if (redirect.hostname !== expected) return reply.code(403).send("External redirect blocked");
        return reply.code(code).header("location", redirect.pathname + redirect.search).send();
      }
      for (const header of ["content-type", "content-length", "etag", "last-modified", "content-encoding"] as const) {
        const value = upstream.headers[header];
        if (value) reply.header(header, value);
      }
      if (request.method === "HEAD") {
        upstream.resume();
        return reply.code(code).send();
      }
      reply.raw.on("close", () => upstream.destroy());
      return reply.code(code).send(upstream);
    } catch (error) {
      if (error instanceof LabError || (error instanceof Error && error.name === "NoSuchBucket")) {
        return reply.code(404).send("Not found");
      }
      return reply.code(503).send("Local website is temporarily unavailable");
    }
  },
});

await Promise.all([app.listen({ host: bindHost, port: apiPort }), website.listen({ host: bindHost, port: websitePort })]);
process.stdout.write(`Console: ${adminOrigin}\n`);
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => { void Promise.all([app.close(), website.close()]); });
}
