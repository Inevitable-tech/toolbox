import sharp from "sharp";
import { CAPTURE_SAMPLE_HEIGHT, CAPTURE_SAMPLE_WIDTH, isUnusableCapture } from "../screenshot-preview.ts";
import { isPublicTarget } from "./public-target.ts";

export function captureWorkerConfig() {
  const base = URL.parse(process.env.CAPTURE_WORKER_URL ?? "");
  const token = process.env.CAPTURE_WORKER_TOKEN;
  if (base?.protocol === "https:" && !base.username && !base.password && token && token.length >= 32) {
    return { endpoint: new URL("/capture", base), token };
  }
}

export async function captureWebsite(target: string, config: NonNullable<ReturnType<typeof captureWorkerConfig>>) {
  if (!isPublicTarget(target)) return null;

  const response = await fetch(config.endpoint, {
    method: "POST",
    redirect: "error",
    headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
    body: JSON.stringify({ url: target }),
    signal: AbortSignal.timeout(25000),
    cache: "no-store",
  });
  const type = response.headers.get("content-type") ?? "";
  if (response.status === 422) {
    await response.body?.cancel();
    return null;
  }
  if (!response.ok || !/^image\/jpeg\b/i.test(type) || !response.body) {
    await response.body?.cancel();
    throw new Error("Cloudflare capture HTTP " + response.status);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 2_000_000) {
      await reader.cancel();
      throw new Error("Cloudflare capture response exceeded its size limit");
    }
    chunks.push(value);
  }
  const image = sharp(Buffer.concat(chunks), { limitInputPixels: 2_000_000 });
  if ((await image.metadata()).format !== "jpeg") return null;
  const { data, info } = await image.clone()
    .resize(CAPTURE_SAMPLE_WIDTH, CAPTURE_SAMPLE_HEIGHT, { fit: "fill", kernel: "linear" })
    .toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (isUnusableCapture(data, info.width, info.height)) return null;
  return image.resize({ width: 960, withoutEnlargement: true }).jpeg({ quality: 84 }).toBuffer();
}
