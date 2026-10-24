export type SourceReviewState = "reviewed" | "caution" | "unknown" | "missing";
export type SourceReviewConfidence = "high" | "caution" | "unknown";

export interface SourceReviewPayload {
  state: SourceReviewState;
  confidence: SourceReviewConfidence;
  checkedAt: string | null;
  checkedAtText: string;
  label: string;
  detail: string;
}

export interface SourceReviewRowLike {
  rowKey?: string | null;
  rowVal?: string | null;
  key?: string | null;
  val?: string | null;
}

const plainSourceText = (value: unknown): string =>
  String(value ?? "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/!!(.*?)!!/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

const sourceRowPlainText = (row: SourceReviewRowLike): string => {
  const key = plainSourceText(row.rowKey ?? row.key ?? "");
  const val = plainSourceText(row.rowVal ?? row.val ?? "");
  return key && val ? `${key}: ${val}` : key || val;
};

const formatAustralianDate = (isoDate: string): string => {
  const [yyyy, mm, dd] = isoDate.split("-");
  return `${dd}/${mm}/${yyyy}`;
};

export function sourceReviewFromRows(rows: SourceReviewRowLike[]): SourceReviewPayload {
  const fallback: SourceReviewPayload = {
    state: "missing",
    confidence: "unknown",
    checkedAt: null,
    checkedAtText: "Review date not provided",
    label: "Source and review date required before clinical use",
    detail: "No source review row was found for this medicine.",
  };
  if (rows.length === 0) return fallback;

  const sourceRow = rows.find((row) =>
    /source\s*(review|check)|review/i.test(String(row.rowKey ?? row.key ?? "")) ||
    /source[- ]?backed|source\s+check|checked|source\s+review|source\s+gap|pending/i.test(String(row.rowVal ?? row.val ?? "")),
  ) ?? rows[0];
  const sourceText = sourceRowPlainText(sourceRow);
  if (!sourceText) return fallback;

  const dateMatch = sourceText.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const checkedAt = dateMatch?.[1] ?? null;
  const checkedAtText = checkedAt ? `Checked ${formatAustralianDate(checkedAt)}` : "Review date not provided";
  const caveat = /\b(pending|source\s+gap|source-gap|not\s+supported|do\s+not\s+rely|separately\s+source-reviewed|awaiting\s+clinical\s+sign-off|off-label)\b/i.test(sourceText);
  const reviewed = /\b(source[- ]?backed|source\s+check|checked|review)\b/i.test(sourceText);
  const state: SourceReviewState = caveat ? "caution" : reviewed ? "reviewed" : "unknown";
  const label = state === "reviewed"
    ? "Source-reviewed entry"
    : state === "caution"
      ? "Source review caveat"
      : "Source status requires review";
  const confidence: SourceReviewConfidence = state === "reviewed" ? "high" : state === "caution" ? "caution" : "unknown";

  return {
    state,
    confidence,
    checkedAt,
    checkedAtText,
    label,
    detail: "See Sources section for the full source row.",
  };
}
