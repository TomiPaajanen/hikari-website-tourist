import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { put } from "@vercel/blob";

export const guideFilePrefix = "guide-applications/";

function linkSecret() {
  const secret = process.env.GUIDE_FILE_LINK_SECRET;
  if (!secret || secret.length < 32) throw new Error("GUIDE_FILE_LINK_SECRET is missing or too short");
  return secret;
}

function sign(pathname: string) {
  return createHmac("sha256", linkSecret()).update(pathname).digest("base64url");
}

export function isValidFileSignature(pathname: string, signature: string) {
  if (!pathname.startsWith(guideFilePrefix) || pathname.includes("..")) return false;
  const expected = Buffer.from(sign(pathname));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

/** Stores a validated upload in the private Vercel Blob store and returns its pathname. */
export async function storeGuideFile(file: File, fileName: string, kind: "photo" | "attachment") {
  const date = new Date().toISOString().slice(0, 10);
  const pathname = `${guideFilePrefix}${date}/${randomUUID()}/${kind}-${fileName}`;
  const blob = await put(pathname, file, {
    access: "private",
    addRandomSuffix: false,
    contentType: file.type || undefined,
  });
  return blob.pathname;
}

/** Permanent signed link to the download route, safe to place in the private spreadsheet. */
export function guideFileLink(origin: string, pathname: string) {
  const url = new URL("/api/guide-applications/files", origin);
  url.searchParams.set("path", pathname);
  url.searchParams.set("sig", sign(pathname));
  return url.toString();
}
