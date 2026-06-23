export function splitEnvList(value: string | undefined): string[] {
  return (
    value
      ?.split(",")
      .map((item) => item.trim())
      .filter(Boolean) ?? []
  );
}

export function getAllowedOrigins(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return new Set<string>([
    ...splitEnvList(env["REPLIT_DOMAINS"]).map((domain) => `https://${domain}`),
    ...splitEnvList(env["ALLOWED_ORIGINS"]),
    ...(env["NODE_ENV"] !== "production"
      ? [
          "http://localhost",
          "http://localhost:8080",
          "http://localhost:8081",
          "http://127.0.0.1:8080",
          "http://127.0.0.1:8081",
        ]
      : []),
  ]);
}

export function isCorsOriginAllowed(origin: string | undefined, allowedOrigins: ReadonlySet<string>): boolean {
  if (!origin) return false;
  return allowedOrigins.has(origin);
}
