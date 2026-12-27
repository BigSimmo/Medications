// Structural check of the tracked PowerShell wrapper, not a PowerShell interpreter.
export function hasRemoteSyncGuard(script: string): boolean {
  const definition = script.search(/^[ \t]*function[ \t]+Assert-DatabaseUrlAllowed[ \t]*\{/im);
  const call = script.search(/^[ \t]*Assert-DatabaseUrlAllowed[ \t]*\r?$/im);
  // Not line-anchored: an inline call before the guard must be caught too.
  const migration = script.search(/& \$Node \$Tsx \$SchemaScript\b/);
  return definition >= 0 && definition < call && call < migration;
}
