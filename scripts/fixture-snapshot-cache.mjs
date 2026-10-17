import fs from "node:fs";

export function createJsonSnapshotCache(file, transform = (value) => value) {
  let previousText;
  let cached;
  return () => {
    const text = fs.readFileSync(file, "utf8");
    if (text === previousText) return cached;
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error(`No fixture drug data found at ${file}`);
    }
    cached = transform(parsed);
    previousText = text;
    return cached;
  };
}
