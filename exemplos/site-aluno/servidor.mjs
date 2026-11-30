import Fastify from "fastify";
import staticFiles from "@fastify/static";
import { randomUUID } from "node:crypto";
import { access } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createEmulator } from "../../backend/dist/emulator.js";
import { bucketRegion, maxUpload, validateBucket } from "../../backend/dist/s3.js";

const [bucket, dist] = process.argv.slice(2);
if (!bucket) throw new Error("Uso: npm run site:aluno -- nome-do-bucket [pasta-dist]");
validateBucket(bucket);
const root = dist ? resolve(dist) : fileURLToPath(new URL("./public/", import.meta.url));
await access(join(root, "index.html"));
const emulator = createEmulator();
const region = await bucketRegion(await emulator.s3(), bucket).catch(() => {
  throw new Error("Confira se o emulador está rodando, se o bucket existe e se os arquivos de conexão local estão disponíveis.");
});
const origin = "http://127.0.0.1:3000";
const app = Fastify({ bodyLimit: maxUpload });
const formats = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
app.addContentTypeParser(Object.keys(formats), { parseAs: "buffer" }, (_req, body, done) => done(null, body));
app.addHook("onRequest", async (req, reply) => {
  if (req.headers.host !== "127.0.0.1:3000" || (req.method === "POST" && req.headers.origin !== origin)) {
    return reply.code(403).send({ message: "Abra o site pelo endereço local indicado no terminal." });
  }
});

app.post("/api/imagens", async (req, reply) => {
  const type = req.headers["content-type"]?.split(";")[0];
  const bytes = req.body;
  if (!Buffer.isBuffer(bytes) || !Object.hasOwn(formats, type)) {
    return reply.code(415).send({ message: "Escolha uma imagem PNG, JPEG ou WebP." });
  }
  const signatures = {
    "image/jpeg": bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
    "image/png": bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    "image/webp": bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP",
  };
  if (!signatures[type]) return reply.code(415).send({ message: "O conteúdo não corresponde ao formato da imagem." });
  const key = "imagens/" + randomUUID() + "." + formats[type];
  try {
    const s3 = await emulator.s3(region);
    await s3.putObject({ Bucket: bucket, Key: key, Body: bytes, ContentType: type });
  } catch {
    return reply.code(503).send({ message: "Falha ao gravar a imagem. Confira o emulador e o bucket." });
  }
  return reply.code(201).send({ bucket, key, uri: `s3://${bucket}/${key}` });
});

await app.register(staticFiles, { root });
await app.listen({ host: "127.0.0.1", port: 3000 });
console.log(`Site do aluno em ${origin} · destino s3://${bucket}/imagens/`);
