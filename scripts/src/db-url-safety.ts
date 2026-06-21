const LOCAL_DATABASE_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "host.docker.internal",
  "db",
]);

export function databaseHostFromUrl(raw: string | undefined): string {
  const value = raw?.trim();
  if (!value) throw new Error("DATABASE_URL must be set.");

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("DATABASE_URL must be a valid connection URL.");
  }

  return url.hostname.toLowerCase().replace(/^\[(.*)\]$/, "$1");
}

export function isLocalDatabaseHost(host: string): boolean {
  return LOCAL_DATABASE_HOSTS.has(host.toLowerCase());
}

export function assertDatabaseUrlIsLocalUnlessAllowed(
  raw: string | undefined,
  allowRemote: boolean,
  action: string,
): void {
  const host = databaseHostFromUrl(raw);
  if (allowRemote || isLocalDatabaseHost(host)) return;

  throw new Error(
    `Refusing to ${action} non-local database "${host}". ` +
      "Use a local DATABASE_URL, or pass --allow-remote only after explicit approval.",
  );
}
