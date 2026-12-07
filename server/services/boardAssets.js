const { createHash, randomUUID } = require("node:crypto");
const { createReadStream } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");

const assetPattern = /^[0-9a-f]{64}\.(png|jpeg|gif|webp|avif)$/;
const sourcePattern = /^data:image\/(png|jpeg|gif|webp|avif);base64,([A-Za-z0-9+/]+={0,2})$/;
const localRoot = path.resolve(process.env.BOARD_ASSET_DIR || path.join(__dirname, "../.board-assets"));
const bucket = process.env.BOARD_ASSET_BUCKET;
let s3;

function objectStorage() {
  if (!s3) {
    const { S3Client, PutObjectCommand, GetObjectCommand } = require("@aws-sdk/client-s3");
    const endpoint = process.env.BOARD_ASSET_ENDPOINT;
    const client = new S3Client({
      region: process.env.BOARD_ASSET_REGION || process.env.AWS_REGION || "us-east-1",
      ...(endpoint && { endpoint, forcePathStyle: true }),
      maxAttempts: 2,
    });
    s3 = {
      put: (input) => client.send(new PutObjectCommand(input), { abortSignal: AbortSignal.timeout(6000) }),
      get: (input) => client.send(new GetObjectCommand(input), { abortSignal: AbortSignal.timeout(12000) }),
    };
  }
  return s3;
}

function imageType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6))) return "gif";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (bytes.toString("ascii", 4, 8) === "ftyp") {
    const limit = Math.min(bytes.readUInt32BE(0), bytes.length);
    for (let offset = 8; offset + 4 <= limit; offset += 4) {
      if (offset !== 12 && ["avif", "avis"].includes(bytes.toString("ascii", offset, offset + 4))) return "avif";
    }
  }
  return null;
}

async function saveImage(boardId, stroke) {
  if (stroke.type !== "image" || !stroke.src) return stroke;
  const match = sourcePattern.exec(stroke.src);
  const bytes = match && Buffer.from(match[2], "base64");
  if (!bytes || bytes.length > 2_000_000 || imageType(bytes) !== match[1]) {
    const error = new Error("Image content does not match a supported image format");
    error.code = "INVALID_IMAGE";
    throw error;
  }
  const assetId = `${createHash("sha256").update(bytes).digest("hex")}.${match[1]}`;
  const key = `boards/${boardId}/${assetId}`;
  if (bucket) {
    try {
      await objectStorage().put({ Bucket: bucket, Key: key, Body: bytes, ContentType: `image/${match[1]}`, IfNoneMatch: "*" });
    } catch (error) {
      if (error.$metadata?.httpStatusCode !== 412) throw error;
    }
  } else {
    const filename = path.join(localRoot, key);
    const staging = `${filename}.${randomUUID()}.tmp`;
    await fs.mkdir(path.dirname(filename), { recursive: true });
    try {
      await fs.writeFile(staging, bytes, { flag: "wx" });
      await fs.rename(staging, filename);
    } finally {
      await fs.rm(staging, { force: true });
    }
  }
  const { src, ...element } = stroke;
  return { ...element, assetId };
}

async function openImage(boardId, assetId) {
  const match = assetPattern.exec(assetId);
  if (!match) return null;
  const key = `boards/${boardId}/${assetId}`;
  const contentType = `image/${match[1]}`;
  try {
    if (bucket) {
      const object = await objectStorage().get({ Bucket: bucket, Key: key });
      return { stream: object.Body, size: object.ContentLength, contentType };
    }
    const filename = path.join(localRoot, key);
    const { size } = await fs.stat(filename);
    return { stream: createReadStream(filename), size, contentType };
  } catch (error) {
    if (error.code === "ENOENT" || error.$metadata?.httpStatusCode === 404) return null;
    throw error;
  }
}

module.exports = { saveImage, openImage };
