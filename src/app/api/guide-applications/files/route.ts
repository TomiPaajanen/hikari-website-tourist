import { get } from "@vercel/blob";
import type { NextRequest } from "next/server";
import { isValidFileSignature } from "@/lib/guide-files";

// Only images open in the browser; everything else (PDF, Word, zip) is downloaded.
const inlineTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export async function GET(request: NextRequest) {
  const pathname = request.nextUrl.searchParams.get("path") ?? "";
  const signature = request.nextUrl.searchParams.get("sig") ?? "";

  let valid = false;
  try {
    valid = isValidFileSignature(pathname, signature);
  } catch {
    console.error("Guide file link secret is not configured.");
    return new Response("File unavailable.", { status: 500 });
  }
  if (!valid) return new Response("Not found.", { status: 404 });

  let result: Awaited<ReturnType<typeof get>>;
  try {
    result = await get(pathname, { access: "private" });
  } catch {
    console.error("Guide file download from Blob failed.");
    return new Response("File unavailable.", { status: 502 });
  }
  if (!result || result.statusCode !== 200) return new Response("Not found.", { status: 404 });

  const contentType = result.blob.contentType || "application/octet-stream";
  const fileName = pathname.slice(pathname.lastIndexOf("/") + 1);
  const disposition = inlineTypes.has(contentType) ? "inline" : "attachment";

  return new Response(result.stream, {
    headers: {
      "content-type": contentType,
      "content-disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, nofollow",
      "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
