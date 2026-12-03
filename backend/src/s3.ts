import { paginateListBuckets, paginateListObjectsV2, type BucketLocationConstraint, type S3 } from "@aws-sdk/client-s3";
import type { FastifyInstance } from "fastify";
import { lookup } from "mime-types";
import { defaultRegion, type Emulator } from "./emulator.js";
import type { Readable } from "node:stream";

export const regions = ["us-east-1", "us-east-2", "us-west-1", "us-west-2", "sa-east-1", "eu-central-1", "eu-west-1", "ap-southeast-1"];
export const enabledRegions = [defaultRegion, "us-east-2", "us-west-1", "us-west-2", "sa-east-1", "eu-central-1", "eu-west-1", "ap-southeast-1"];
export const maxUpload = 10 * 1024 * 1024;

export class LabError extends Error {
  constructor(public code: string, public statusCode = 400) { super(code); }
}

export function validateBucket(name: string) {
  if (typeof name !== "string" || name.length < 3 || name.length > 63) throw new LabError("BucketLength");
  if (/[^a-z0-9.-]/.test(name)) throw new LabError("BucketCharacters");
  if (!/^[a-z0-9].*[a-z0-9]$/.test(name)) throw new LabError("BucketEdges");
  if (name.includes("..") || /^(\d+\.){3}\d+$/.test(name)
    || /^(xn--|sthree-|amzn-s3-demo-)/.test(name)
    || /(-s3alias|--ol-s3|\.mrap|--x-s3|--table-s3|-an)$/.test(name)) {
    throw new LabError("BucketReserved");
  }
  return name;
}

function objectKey(value: unknown, allowEmpty = false): string {
  if (typeof value !== "string" || (!value && !allowEmpty) || Buffer.byteLength(value) > 1024 || /[\x00-\x1f\x7f]/.test(value)) {
    throw new LabError("InvalidKey");
  }
  return value;
}

function objectBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new LabError("InvalidRequest");
  return value as Record<string, unknown>;
}

function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new LabError("InvalidRequest");
  return value;
}

function missing<T>(operation: Promise<T>, ...codes: string[]): Promise<T | null> {
  return operation.catch((error: Error) => {
    if (codes.includes(error.name)) return null;
    throw error;
  });
}

function publicAccess(value: boolean) {
  return { BlockPublicAcls: value, IgnorePublicAcls: value, BlockPublicPolicy: value, RestrictPublicBuckets: value };
}

export async function bucketRegion(client: S3, bucket: string) {
  const { LocationConstraint } = await client.getBucketLocation({ Bucket: bucket });
  return LocationConstraint === "EU" ? "eu-west-1" : LocationConstraint || defaultRegion;
}

async function allBuckets(client: S3) {
  const entries = [];
  for await (const page of paginateListBuckets({ client }, {})) entries.push(...(page.Buckets ?? []));
  return entries;
}

type Selection = { key: string; prefix: boolean };
type Deletion = { Key: string; VersionId?: string };

async function deleteSelection(client: S3, bucket: string, selection: Selection[]) {
  const { Status } = await client.getBucketVersioning({ Bucket: bucket });
  const entries = new Map<string, Deletion>();
  const add = (Key: string | undefined, VersionId?: string) => {
    if (Key) entries.set(JSON.stringify([Key, VersionId]), { Key, VersionId });
  };
  for (const item of selection) {
    if (Status) {
      let KeyMarker: string | undefined;
      let VersionIdMarker: string | undefined;
      do {
        const page = await client.listObjectVersions({ Bucket: bucket, Prefix: item.key, KeyMarker, VersionIdMarker });
        for (const value of [...(page.Versions ?? []), ...(page.DeleteMarkers ?? [])]) {
          if (item.prefix || value.Key === item.key) add(value.Key, value.VersionId);
        }
        if (!page.IsTruncated) break;
        if (!page.NextKeyMarker || (page.NextKeyMarker === KeyMarker && page.NextVersionIdMarker === VersionIdMarker)) {
          throw new LabError("InvalidPagination", 502);
        }
        KeyMarker = page.NextKeyMarker;
        VersionIdMarker = page.NextVersionIdMarker;
      } while (true);
    } else if (item.prefix) {
      for await (const page of paginateListObjectsV2({ client }, { Bucket: bucket, Prefix: item.key })) {
        for (const value of page.Contents ?? []) add(value.Key);
      }
    } else {
      add(item.key);
    }
  }
  const candidates = [...entries.values()];
  const failed: { key: string; version?: string; code: string }[] = [];
  let deleted = 0;
  for (let offset = 0; offset < candidates.length; offset += 1000) {
    const batch = candidates.slice(offset, offset + 1000);
    const result = await client.deleteObjects({ Bucket: bucket, Delete: { Objects: batch, Quiet: false } });
    const confirmed = new Set((result.Deleted ?? []).map(item => JSON.stringify([item.Key, item.VersionId])));
    const declined = new Map((result.Errors ?? []).map(item => [JSON.stringify([item.Key, item.VersionId]), item.Code]));
    deleted += confirmed.size;
    for (const item of batch) {
      const identity = JSON.stringify([item.Key, item.VersionId]);
      const code = declined.get(identity);
      if (code || !confirmed.has(identity)) failed.push({ key: item.Key, version: item.VersionId, code: code ?? "Unconfirmed" });
    }
  }
  return { deleted, failed };
}

export function registerS3(app: FastifyInstance, emulator: Emulator, websitePort: number) {
  type Bucket = { bucket: string };
  type ObjectQuery = { key: string };
  const path = "/api/v1/s3/buckets";
  const bucketPath = path + "/:bucket";

  async function withBucket(raw: string) {
    const bucket = validateBucket(raw);
    const region = await bucketRegion(await emulator.s3(), bucket);
    return { bucket, region, client: await emulator.s3(region) };
  }

  app.get(path, async () => {
    const client = await emulator.s3();
    const entries = await allBuckets(client);
    const result = [];
    for (let offset = 0; offset < entries.length; offset += 4) {
      result.push(...await Promise.all(entries.slice(offset, offset + 4).map(async bucket => ({
        name: bucket.Name!,
        region: bucket.BucketRegion ?? await bucketRegion(client, bucket.Name!),
        created: bucket.CreationDate?.toISOString() ?? null,
      }))));
    }
    return result;
  });

  app.get("/api/v1/s3/snapshot", async () => {
    const client = await emulator.s3();
    let size = 0, count = 0;
    for (const bucket of await allBuckets(client)) {
      const regional = await emulator.s3(bucket.BucketRegion ?? await bucketRegion(client, bucket.Name!));
      for await (const page of paginateListObjectsV2({ client: regional }, { Bucket: bucket.Name })) {
        for (const item of page.Contents ?? []) {
          if (item.Key?.endsWith("/") && !item.Size) continue;
          size += item.Size ?? 0;
          count++;
        }
      }
    }
    return { size, count, updated: new Date().toISOString() };
  });

  app.post(path, async (request, reply) => {
    const body = objectBody(request.body);
    const bucket = validateBucket(typeof body.name === "string" ? body.name.trim() : "");
    const region = body.region;
    if (typeof region !== "string" || !enabledRegions.includes(region)) throw new LabError("RegionUnavailable");
    const versioning = boolean(body.versioning);
    const block = boolean(body.block);
    if (!block && body.acknowledged !== true) throw new LabError("PublicAccessAcknowledgement");
    const defaultClient = await emulator.s3();
    const exists = await missing(defaultClient.getBucketLocation({ Bucket: bucket }), "NoSuchBucket", "NotFound");
    if (exists) throw new LabError("BucketAlreadyExists", 409);
    const client = await emulator.s3(region);
    await client.createBucket({
      Bucket: bucket,
      CreateBucketConfiguration: region === defaultRegion ? undefined : { LocationConstraint: region as BucketLocationConstraint },
      ObjectOwnership: "BucketOwnerEnforced",
    });
    const settings = [
      ["block", () => client.putPublicAccessBlock({ Bucket: bucket, PublicAccessBlockConfiguration: publicAccess(block) })],
      ...(versioning ? [["version", () => client.putBucketVersioning({ Bucket: bucket, VersioningConfiguration: { Status: "Enabled" } })]] as const : []),
    ] as const;
    const failedSettings: string[] = [];
    for (const [key, apply] of settings) {
      try { await apply(); } catch { failedSettings.push(key); }
    }
    return reply.code(201).send({ bucket, failedSettings });
  });

  app.delete<{ Params: Bucket }>(bucketPath, async (request, reply) => {
    const { bucket, client } = await withBucket(request.params.bucket);
    if (objectBody(request.body).confirmation !== bucket) throw new LabError("ConfirmationRequired");
    await client.deleteBucket({ Bucket: bucket });
    return reply.code(204).send();
  });

  app.get<{ Params: Bucket }>(bucketPath, async request => {
    const { bucket, client, region } = await withBucket(request.params.bucket);
    const Bucket = bucket;
    const [version, encryption, block, owner, website, tags, entries] = await Promise.all([
      client.getBucketVersioning({ Bucket }),
      missing(client.getBucketEncryption({ Bucket }), "ServerSideEncryptionConfigurationNotFoundError"),
      missing(client.getPublicAccessBlock({ Bucket }), "NoSuchPublicAccessBlockConfiguration"),
      missing(client.getBucketOwnershipControls({ Bucket }), "OwnershipControlsNotFoundError", "NoSuchOwnershipControls"),
      missing(client.getBucketWebsite({ Bucket }), "NoSuchWebsiteConfiguration"),
      missing(client.getBucketTagging({ Bucket }), "NoSuchTagSet"),
      emulator.s3().then(allBuckets),
    ]);
    return {
      bucket, region,
      created: entries.find(item => item.Name === bucket)?.CreationDate?.toISOString() ?? null,
      versioning: version.Status ?? "Unversioned",
      encryption: encryption?.ServerSideEncryptionConfiguration?.Rules?.[0]?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm ?? null,
      block: block?.PublicAccessBlockConfiguration ?? null,
      ownership: owner?.OwnershipControls?.Rules?.[0]?.ObjectOwnership ?? null,
      website: website ? {
        index: website.IndexDocument?.Suffix ?? "",
        error: website.ErrorDocument?.Key ?? "",
        endpoint: website.IndexDocument?.Suffix ? `http://${bucket}.localhost:${websitePort}/` : null,
      } : null,
      tags: tags?.TagSet ?? [],
    };
  });

  app.get<{ Params: Bucket }>(bucketPath + "/permissions", async request => {
    const { bucket: Bucket, client } = await withBucket(request.params.bucket);
    const [policy, acl, cors] = await Promise.all([
      missing(client.getBucketPolicy({ Bucket }), "NoSuchBucketPolicy"),
      client.getBucketAcl({ Bucket }),
      missing(client.getBucketCors({ Bucket }), "NoSuchCORSConfiguration"),
    ]);
    return { policy: policy?.Policy ?? "", acl: acl.Grants?.map(grant => grant.Permission) ?? [], cors: cors?.CORSRules ?? [] };
  });

  app.put<{ Params: Bucket }>(bucketPath + "/website", async (request, reply) => {
    const { bucket: Bucket, client } = await withBucket(request.params.bucket);
    const body = objectBody(request.body);
    const index = objectKey(body.index);
    const error = objectKey(body.error ?? "", true);
    if (index.includes("/") || index === "." || index === "..") throw new LabError("InvalidIndex");
    await client.putBucketWebsite({ Bucket, WebsiteConfiguration: {
      IndexDocument: { Suffix: index }, ErrorDocument: error ? { Key: error } : undefined,
    } });
    return reply.code(204).send();
  });

  app.delete<{ Params: Bucket }>(bucketPath + "/website", async (request, reply) => {
    const { bucket: Bucket, client } = await withBucket(request.params.bucket);
    await client.deleteBucketWebsite({ Bucket });
    return reply.code(204).send();
  });

  app.put<{ Params: Bucket & { field: string } }>(bucketPath + "/settings/:field", async (request, reply) => {
    const { bucket: Bucket, client } = await withBucket(request.params.bucket);
    const body = objectBody(request.body);
    switch (request.params.field) {
      case "block": {
        const value = body.value;
        let configuration = publicAccess(false);
        if (typeof value === "boolean") {
          configuration = publicAccess(value);
        } else {
          const flags = objectBody(value);
          configuration = {
            BlockPublicAcls: boolean(flags.BlockPublicAcls),
            IgnorePublicAcls: boolean(flags.IgnorePublicAcls),
            BlockPublicPolicy: boolean(flags.BlockPublicPolicy),
            RestrictPublicBuckets: boolean(flags.RestrictPublicBuckets),
          };
        }
        if (!Object.values(configuration).every(Boolean) && body.acknowledged !== true) {
          throw new LabError("PublicAccessAcknowledgement");
        }
        await client.putPublicAccessBlock({ Bucket, PublicAccessBlockConfiguration: configuration });
        break;
      }
      case "policy":
        if (typeof body.value !== "string" || Buffer.byteLength(body.value) > 20480) throw new LabError("InvalidPolicy");
        if (!body.value.trim()) await missing(client.deleteBucketPolicy({ Bucket }), "NoSuchBucketPolicy");
        else {
          try { objectBody(JSON.parse(body.value)); } catch { throw new LabError("InvalidPolicy"); }
          await client.putBucketPolicy({ Bucket, Policy: body.value });
        }
        break;
      case "versioning":
        if (body.value !== "Enabled" && body.value !== "Suspended") throw new LabError("InvalidRequest");
        await client.putBucketVersioning({ Bucket, VersioningConfiguration: { Status: body.value } });
        break;
      case "cors": {
        if (typeof body.value !== "string" || Buffer.byteLength(body.value) > 32768) throw new LabError("InvalidCors");
        let rules: unknown;
        try { rules = JSON.parse(body.value || "[]"); } catch { throw new LabError("InvalidCors"); }
        if (!Array.isArray(rules) || rules.length > 100) throw new LabError("InvalidCors");
        if (!rules.length) {
          await missing(client.deleteBucketCors({ Bucket }), "NoSuchCORSConfiguration");
          break;
        }
        const stringList = (value: unknown, required: boolean) => {
          if (value === undefined && !required) return undefined;
          if (!Array.isArray(value) || (required && !value.length) || value.some(item => typeof item !== "string")) {
            throw new LabError("InvalidCors");
          }
          return value as string[];
        };
        await client.putBucketCors({ Bucket, CORSConfiguration: { CORSRules: rules.map(value => {
          const rule = objectBody(value);
          const methods = stringList(rule.AllowedMethods, true)!;
          if (methods.some(method => !["GET", "PUT", "HEAD", "POST", "DELETE"].includes(method))) throw new LabError("InvalidCors");
          return {
            AllowedMethods: methods,
            AllowedOrigins: stringList(rule.AllowedOrigins, true)!,
            AllowedHeaders: stringList(rule.AllowedHeaders, false),
            ExposeHeaders: stringList(rule.ExposeHeaders, false),
            MaxAgeSeconds: Number.isSafeInteger(rule.MaxAgeSeconds) ? Number(rule.MaxAgeSeconds) : undefined,
            ID: typeof rule.ID === "string" ? rule.ID : undefined,
          };
        }) } });
        break;
      }
      default:
        throw new LabError("Unavailable", 404);
    }
    return reply.code(204).send();
  });

  app.get<{ Params: Bucket; Querystring: { prefix?: string; search?: string; cursor?: string } }>(bucketPath + "/objects", async request => {
    const { bucket: Bucket, client } = await withBucket(request.params.bucket);
    const prefix = objectKey(request.query.prefix ?? "", true);
    const search = objectKey(request.query.search ?? "", true);
    const page = await client.listObjectsV2({
      Bucket, Prefix: objectKey(prefix + search, true), Delimiter: "/", MaxKeys: 50, ContinuationToken: request.query.cursor,
    });
    const folders = (page.CommonPrefixes ?? []).map(folder => ({
      key: folder.Prefix!, folder: true, size: null, modified: null, storageClass: null,
    }));
    const files = (page.Contents ?? []).filter(object => object.Key !== prefix).map(object => ({
      key: object.Key!, folder: false, size: object.Size ?? 0,
      modified: object.LastModified?.toISOString() ?? null, storageClass: object.StorageClass ?? "STANDARD",
    }));
    return { rows: [...folders, ...files], next: page.NextContinuationToken ?? null };
  });

  app.post<{ Params: Bucket }>(bucketPath + "/folders", async (request, reply) => {
    const { bucket: Bucket, client } = await withBucket(request.params.bucket);
    const body = objectBody(request.body);
    const prefix = objectKey(body.prefix ?? "", true);
    const name = objectKey(body.name);
    if (name.includes("/") || name === "." || name === ".." || (prefix && !prefix.endsWith("/"))) {
      throw new LabError("InvalidFolder");
    }
    const Key = objectKey(`${prefix}${name}/`);
    await client.putObject({ Bucket, Key, Body: Buffer.alloc(0), ContentLength: 0, ContentType: "application/octet-stream" });
    return reply.code(201).send({ key: Key });
  });

  app.put<{ Params: Bucket; Querystring: ObjectQuery }>(bucketPath + "/object", async (request, reply) => {
    const size = Number(request.headers["content-length"]);
    if (!Number.isSafeInteger(size) || size < 0 || size > maxUpload) throw new LabError("UploadSize", 413);
    const Key = objectKey(request.query.key);
    const { bucket: Bucket, client } = await withBucket(request.params.bucket);
    const suggested = request.headers["x-sbg-content-type"];
    const ContentType = typeof suggested === "string" && suggested.toLowerCase() !== "application/octet-stream" && /^[\w.+-]+\/[\w.+-]+$/.test(suggested)
      ? suggested : lookup(Key) || "application/octet-stream";
    await client.putObject({ Bucket, Key, Body: request.body as Readable, ContentLength: size, ContentType });
    return reply.code(201).send({ key: Key });
  });

  app.get<{ Params: Bucket; Querystring: ObjectQuery }>(bucketPath + "/object/details", async request => {
    const { bucket: Bucket, client } = await withBucket(request.params.bucket);
    const Key = objectKey(request.query.key);
    const result = await client.headObject({ Bucket, Key });
    return { key: Key, contentType: result.ContentType, size: result.ContentLength, metadata: result.Metadata ?? {},
      modified: result.LastModified, storageClass: result.StorageClass ?? "STANDARD", encryption: result.ServerSideEncryption };
  });

  app.get<{ Params: Bucket; Querystring: ObjectQuery }>(bucketPath + "/object", async (request, reply) => {
    const { bucket: Bucket, client } = await withBucket(request.params.bucket);
    const Key = objectKey(request.query.key);
    const object = await client.getObject({ Bucket, Key });
    const name = encodeURIComponent(Key.split("/").at(-1) || "object").replace(/['()*]/g, ch => `%${ch.charCodeAt(0).toString(16)}`);
    return reply.type("application/octet-stream").header("content-disposition", `attachment; filename*=UTF-8''${name}`)
      .send(object.Body as Readable);
  });

  app.post<{ Params: Bucket & {operation: string} }>(bucketPath + "/:operation", async request => {
    const { bucket, client } = await withBucket(request.params.bucket);
    const { operation } = request.params;
    const body = objectBody(request.body);
    if (body.confirmation !== "permanently-delete") throw new LabError("ConfirmationRequired");
    if (operation === "empty") return deleteSelection(client, bucket, [{ key: "", prefix: true }]);
    if (operation !== "delete-objects" || !Array.isArray(body.items) || !body.items.length || body.items.length > 1000) {
      throw new LabError("InvalidRequest");
    }
    const selection = body.items.map(value => {
      const item = objectBody(value);
      const key = objectKey(item.key);
      const prefix = boolean(item.prefix);
      if (prefix && !key.endsWith("/")) throw new LabError("InvalidPrefix");
      return { key, prefix };
    });
    return deleteSelection(client, bucket, selection);
  });
}
