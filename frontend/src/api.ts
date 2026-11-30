export type Bucket = { name: string; region: string; created: string | null };
export type ObjectRow = { key: string; folder: boolean; size: number | null; modified: string | null; storageClass: string | null };
export type ObjectPage = { rows: ObjectRow[]; next: string | null };
export type AccessBlock = { BlockPublicAcls: boolean; IgnorePublicAcls: boolean; BlockPublicPolicy: boolean; RestrictPublicBuckets: boolean };
export type BucketProperties = {
  bucket: string; region: string; created: string | null; versioning: string; encryption: string | null;
  block: AccessBlock | null; ownership: string | null; tags: { Key: string; Value: string }[];
  website: { index: string; error: string; endpoint: string | null } | null;
};
export type PermissionDetails = { policy: string; acl: string[]; cors: unknown[] };
export type Deletion = { deleted: number; failed: { key: string; version?: string; code: string }[] };
export type Status = { connected: boolean; enabledRegions: string[] };

export class ApiError extends Error {
  constructor(public code: string) { super(code); }
}

export const bucketsPath = "/s3/buckets";
export const pathFor = (bucket: string) => bucketsPath + "/" + encodeURIComponent(bucket);
export const headers = { "x-sbg-console": "1" };

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/v1" + path, {
      method,
      headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("EmulatorUnavailable");
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { code?: string };
    throw new ApiError(error.code ?? "InvalidRequest");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function uploadObject(bucket: string, key: string, file: File, progress: (percent: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const req = new XMLHttpRequest();
    req.open("PUT", "/api/v1" + pathFor(bucket) + "/object?" + new URLSearchParams({ key }));
    req.setRequestHeader("x-sbg-console", "1");
    req.setRequestHeader("content-type", "application/octet-stream");
    if (file.type) req.setRequestHeader("x-sbg-content-type", file.type);
    req.responseType = "json";
    req.timeout = 30000;
    req.upload.onprogress = event => {
      if (event.lengthComputable && event.total) progress(Math.min(99, Math.round(event.loaded / event.total * 100)));
    };
    req.onload = () => {
      if (req.status >= 200 && req.status < 300) { progress(100); resolve(); }
      else reject(new ApiError(req.response?.code ?? "InvalidRequest"));
    };
    req.onerror = req.ontimeout = () => reject(new ApiError("EmulatorUnavailable"));
    req.send(file);
  });
}

export async function readObject(bucket: string, key: string) {
  const response = await fetch("/api/v1" + pathFor(bucket) + "/object?" + new URLSearchParams({ key }), { headers });
  if (!response.ok) throw new ApiError((await response.json().catch(() => ({}))).code ?? "InvalidRequest");
  return response.blob();
}

export async function downloadObject(bucket: string, key: string) {
  const url = URL.createObjectURL(await readObject(bucket, key));
  const link = document.createElement("a");
  link.href = url;
  link.download = key.split("/").at(-1) || "object";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
