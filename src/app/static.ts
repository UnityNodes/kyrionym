import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import type { ServerResponse } from "node:http";

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
};

const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdnjs.cloudflare.com",
  "style-src 'self' https://api.fontshare.com",
  "font-src 'self' https://cdn.fontshare.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function resolveStatic(webDir: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0")) return null;
  const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  const root = resolve(webDir);
  const full = resolve(root, relative);
  if (!full.startsWith(root + sep)) return null;
  return TYPES[extname(full)] ? full : null;
}

const OWN_ASSET = /(src|href)="\/([\w./-]+\.(?:js|css))"/g;
const VERSION_LENGTH = 12;

async function versionAssets(html: string, webDir: string): Promise<string> {
  const paths = [...new Set([...html.matchAll(OWN_ASSET)].map((m) => m[2] ?? ""))];
  const versions = new Map<string, string>();
  for (const p of paths) {
    const file = resolveStatic(webDir, `/${p}`);
    const body = file === null ? null : await readFile(file).catch(() => null);
    if (body !== null) versions.set(p, createHash("sha256").update(body).digest("hex").slice(0, VERSION_LENGTH));
  }
  return html.replace(OWN_ASSET, (whole, attr: string, p: string) => {
    const v = versions.get(p);
    return v ? `${attr}="/${p}?v=${v}"` : whole;
  });
}

export async function serveStatic(res: ServerResponse, webDir: string, pathname: string): Promise<boolean> {
  const file = resolveStatic(webDir, pathname);
  if (file === null) return false;
  const body = await readFile(file).catch(() => null);
  if (body === null) return false;
  const type = TYPES[extname(file)] ?? "application/octet-stream";
  const isPage = type.startsWith("text/html");
  const payload = isPage ? await versionAssets(body.toString("utf8"), webDir) : body;
  res.writeHead(200, {
    "content-type": type,
    "cache-control": isPage ? "no-cache" : "public, max-age=3600",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    ...(isPage ? { "content-security-policy": PAGE_CSP } : {}),
  });
  res.end(payload);
  return true;
}
