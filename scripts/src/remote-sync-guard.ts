// Structural check of the tracked PowerShell wrapper, not a PowerShell interpreter.
export function hasRemoteSyncGuard(script: string): boolean {
  const definition = script.search(/^[ \t]*function[ \t]+Assert-DatabaseUrlAllowed[ \t]*\{/im);
  const call = script.search(/^[ \t]*Assert-DatabaseUrlAllowed[ \t]*\r?$/im);
  const migration = script.search(/^[ \t]*& \$Node \$Tsx \$SchemaScript\b/m);
  return definition >= 0 && definition < call && call < migration;
}
