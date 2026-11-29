import { S3 } from "@aws-sdk/client-s3";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { homedir } from "node:os";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { Agent, request } from "node:https";
import { createHash } from "node:crypto";

export const defaultRegion = "us-east-1";

export function localEndpoint(value: string): URL {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    !["127.0.0.1", "aws-emulator"].includes(url.hostname) ||
    url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
    !url.port || (url.hostname === "aws-emulator" && url.port !== "9297")
  ) {
    throw new Error("The S3 endpoint must be the authorized local emulator.");
  }
  return url;
}

export class EmulatorUnavailable extends Error {
  constructor() { super("EmulatorUnavailable"); }
}

export function createEmulator() {
  const endpoint = localEndpoint(process.env.SBG_EMULATOR_ENDPOINT ?? "https://127.0.0.1:9297");
  const directory = process.env.SBG_EMULATOR_FILES ?? join(homedir(), ".aws", "emulator", endpoint.port);
  let current: { key: string; agent: Agent; clients: Map<string, S3> } | undefined;

  async function connection() {
    try {
      const [ca, credentials] = await Promise.all([
        readFile(join(directory, "ca.pem")),
        readFile(join(directory, "emulator_credentials"), "utf8"),
      ]);
      const profile = credentials.split(/^\s*\[default\]\s*$/m)[1]?.split(/\r?\n\s*\[/)[0];
      const accessKeyId = profile?.match(/^\s*aws_access_key_id\s*=\s*(\S+)/m)?.[1];
      const secretAccessKey = profile?.match(/^\s*aws_secret_access_key\s*=\s*(\S+)/m)?.[1];
      if (!accessKeyId?.startsWith("EMULATOR") || !secretAccessKey || ca.length === 0) {
        throw new EmulatorUnavailable();
      }
      const key = createHash("sha256").update(ca).update(credentials).digest("hex");
      if (current?.key !== key) {
        current?.agent.destroy();
        current = { key, agent: new Agent({ ca, servername: "localhost", rejectUnauthorized: true, keepAlive: true, maxSockets: 8 }), clients: new Map() };
      }
      return { ...current, credentials: { accessKeyId, secretAccessKey } };
    } catch {
      throw new EmulatorUnavailable();
    }
  }

  async function s3(region = defaultRegion) {
    const session = await connection();
    let client = session.clients.get(region);
    if (!client) {
      client = new S3({
        endpoint: endpoint.origin,
        region,
        credentials: session.credentials,
        forcePathStyle: true,
        followRegionRedirects: false,
        maxAttempts: 1,
        requestChecksumCalculation: "WHEN_REQUIRED",
        requestHandler: new NodeHttpHandler({
          httpsAgent: session.agent,
          connectionTimeout: 2000,
          requestTimeout: 15000,
          throwOnRequestTimeout: true,
        }),
      });
      session.clients.set(region, client);
    }
    return client;
  }

  async function website(bucket: string, region: string, method: "GET" | "HEAD", path: string) {
    const { agent } = await connection();
    return new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
      const upstream = request({
        protocol: endpoint.protocol, hostname: endpoint.hostname, port: endpoint.port,
        servername: "localhost", agent, method, path, timeout: 10000,
        headers: { host: `${bucket}.s3-website.${region}.localhost` },
      }, resolve);
      upstream.on("timeout", () => upstream.destroy(new EmulatorUnavailable()));
      upstream.on("error", () => reject(new EmulatorUnavailable()));
      upstream.end();
    });
  }

  return { s3, website };
}

export type Emulator = ReturnType<typeof createEmulator>;
