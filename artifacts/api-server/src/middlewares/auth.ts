import type { Request, Response, NextFunction } from "express";
import { timingSafeEqual } from "node:crypto";

export function getAdminApiKey(): string {
  return process.env["ADMIN_API_KEY"]?.trim() ?? "";
}

export function isAdminApiKeyConfigured(): boolean {
  return getAdminApiKey().length > 0;
}

function safeCompare(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return timingSafeEqual(aBuf, bBuf);
}

export function requireApiKey(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers["authorization"];
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized: missing or malformed Authorization header" });
    return;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  const storedKey = getAdminApiKey();
  if (!storedKey || !token) {
    res.status(401).json({ error: "Unauthorized: invalid API key" });
    return;
  }

  if (!safeCompare(token, storedKey)) {
    res.status(401).json({ error: "Unauthorized: invalid API key" });
    return;
  }

  next();
}
