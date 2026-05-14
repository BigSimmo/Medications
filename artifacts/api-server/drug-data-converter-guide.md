# Drug-Data Converter Guide (Human Edition)

A plain-English walk-through of how to convert any clinical drug source
into an entry the Clinical Drug Guide website renders. The converter
accepts the strict Phase E / Phase G package **and** any other drug source
(TGA Product Information, AMH or BNF monograph, hospital protocol,
clinician's notes, competitor drug-app page, Word/Docs export, partial
notes). Only the input is universal — the output JSON is fixed.

This guide is the human-readable companion to
`drug-data-converter-prompt.txt`. The prompt is what you paste into an LLM;
this guide is what you read when you want to do it yourself or sanity-check
what the LLM produced.

> **Need a one-pager?** See
> [`drug-data-converter-quickref.md`](./drug-data-converter-quickref.md) —
> a printable cheat-sheet with one mini example per accepted source type,
> the intent phrases, the mapping-audit shape, and the boundaries. Use it
> as a desk reference; come back here for the full algorithm and
> worked examples.

---

## 0. Universal input — what you can feed the converter

You can paste **any** of the following and ask the converter to "convert
this for the drug guide" / "add this to the drug guide" / "fold this into
the website" / "incorporate this into the clinical content":

- The strict Phase E / Phase G package (16-row Master Table + 11-row Quick
  Card; legacy path, still works byte-for-byte).
- A TGA Product Information / Australian PI text dump.
- An AMH or BNF monograph excerpt.
- A hospital prescribing protocol or clinical guideline excerpt.
- Free-form clinician's notes, paragraphs, bullet lists.
- A competitor drug-app page stripped to plain text.
- A Word or Google-Docs export pasted as markdown or plain text.
- A partial source — e.g. only dosing + interactions. The converter fills
  the rest of the spine with `"Content pending clinical update."` rather
  than refusing.

**Intent matters.** Pasting source text alone does not trigger conversion.
You must state the intent — one of the phrases above. Without it, the
converter will ask whether you want it converted.

**What it will not do** — invent clinical facts. If a topic is genuinely
absent from the source, the converter writes the placeholder, never
guesses doses, schedules, contraindications or interactions. It also will
not convert non-drug content (disease pages, calculators), or read
image-only PDFs (extract text first).

After the JSON, the converter prints a short **mapping audit** — a table
of `source heading → website section code` plus a list of which sections
were filled with the placeholder or omitted. Use it to sanity-check at a
glance which website slots came from where.

### Auto-detected source format (and how to override it)

Before the JSON, the converter prints **one line** announcing which input
format it picked:

```
FORMAT DETECTED: tga-pi (auto-sniffed; override with "treat this as amh bnf")
```

The classifier sniffs the paste once and chooses one of:

- `phase-e-g` — strict 16-row Master Table + 11-row Quick Card package
  (or its CSV / JSON equivalents).
- `tga-pi` — TGA Product Information dump (ALL-CAPS section headings
  like NAME OF THE MEDICINE, INDICATIONS, DOSAGE AND ADMINISTRATION).
- `amh-bnf` — AMH or BNF monograph (Title-Case "Mode of action",
  "Indications", "Dose", "Adverse effects" headings).
- `hospital-protocol` — hospital prescribing protocol or guideline
  excerpt ("Protocol", "Order set", "Eligibility", "CPOP", etc.).
- `partial` — only one or two spine topics are present (e.g. dosing +
  interactions only).
- `free-form` — clinician's notes, competitor app page, Word/Docs
  export, or anything else with no clean section headings.

`phase-e-g` runs the strict legacy path; everything else runs the
universal extraction algorithm. The output JSON contract is the same
either way — only the parser changes.

**Override phrases.** If the sniff picks the wrong path, include any of
these phrases in the same message as the paste (case-insensitive,
partial match) and the converter will honour it:

| Phrase fragment                                              | Forces format       |
| ------------------------------------------------------------ | ------------------- |
| "treat this as phase e", "phase e/g", "strict mode"          | `phase-e-g`         |
| "treat this as tga", "tga pi", "product information"         | `tga-pi`            |
| "treat this as amh", "amh entry", "bnf monograph"            | `amh-bnf`           |
| "treat this as a protocol", "hospital protocol", "guideline" | `hospital-protocol` |
| "treat this as partial", "partial source"                    | `partial`           |
| "treat this as free-form", "free form notes"                 | `free-form`         |

When an override is used, the announcement line says
`(user override; …)` instead of `(auto-sniffed; …)`. The FORMAT DETECTED
line is human-readable metadata only — it is **not** part of the JSON
payload and is **not** sent to `POST /api/drugs`.

---

## 1. What you are converting from

Each drug arrives as a small package containing the same content in several
formats. You only need two pieces:

- **Detailed Master Table** — exactly **16 rows** of `Heading | Content`.
- **Quick Prescribing Card** — exactly **11 rows** of `Heading | Content`.

Plus two optional free-text blocks:

- **Class-Specific Safety Addendum** — bulleted protocol-style rules (only for
  high-risk classes: LAIs, clozapine, MAOIs, OST opioids, lithium, insulin,
  anticoagulants).
- **Source Notes / Verification** — bulleted list of what was checked, what
  was verified, what is still uncertain, and a "last verified" date.

The package may ship as Markdown tables, CSV, or JSON
(`medications.app.json`). The shape is the same — pick whichever you find
easiest to read. Markdown is usually the most pleasant.

---

## 2. What you are converting to

The Clinical Drug Guide is a single static HTML SPA at
`artifacts/api-server/clinical-drug-guide.html`, rendered by
`static/drug-guide.js`. It accepts a drug in **two equivalent formats**:

1. **Inline `D(...)` JavaScript call** — appended to the HTML or a batch file.
2. **JSON object** posted to `POST /api/drugs` (requires
   `Authorization: Bearer $ADMIN_API_KEY` — POST, PUT and DELETE all hit
   `requireApiKey`; only GET is unauthenticated) — validated by the Zod schema
   in `artifacts/api-server/src/drug-schema.ts`.

They are isomorphic. The 10 positional arguments of `D(...)` map 1:1 to the
JSON keys, in this order:

```
D(name, class, subclass, category, accent, tag, schedule, stats, sections, quick)
```

**JSON shape:**

```json
{
  "name":     "string",
  "class":    "string",
  "subclass": "string",
  "category": "string",
  "accent":   "#hex",
  "tag":      "string",
  "schedule": "UNSCHEDULED|S2|S3|S4|S5|S6|S7|S8|S9|S10",
  "stats":    [ { "label", "value", "cls?", "flag?" } ],   // up to 4
  "sections": [ { "title", "type", "rows": [ { "key", "val", "tags?" } ] } ],
  "quick":    [ { "label", "value" } ]                     // up to 11
}
```

The prompt produces JSON. To turn it into a `D(...)` call, take the JSON values
in order and drop them into the positional argument list.

---

## 3. The 7-step recipe

### Step 1 — Read the source

Open the `individual_markdown/<id>_<slug>.md` file. You'll see the Quick Card,
then the Master Table, then (optionally) the Safety Addendum and Source Notes.

### Step 2 — Fill the hero strip

Pull identity straight from master row 1 ("Class & Role") and the file's drug
name:

| Output field | Where it comes from |
| --- | --- |
| `name`     | The drug's display name |
| `class`    | Pharmacological class from row 1 |
| `subclass` | Brand or sub-descriptor (e.g. "Suboxone Film") |
| `category` | Therapeutic area (e.g. "Addiction Medicine") |
| `tag`      | Short uppercase badge (e.g. `OST`, `AUD`, `ACEi`) |
| `schedule` | `UNSCHEDULED` or first verified `S2`–`S10` token in row 2 |
| `accent`   | Hex from the palette table in §6 below |

### Step 3 — Build the stats ribbon (≤ 4 tiles)

Pick the most clinically headline-worthy numbers:

- **Max Dose** — from row 3 ("Usual Dose Range & Max")
- **Half-life** — from row 7 ("PK, Metabolism & Elimination")
- **Renal Adj.** — from row 8 ("Special Populations") if CKD-restricted
- One discretionary tile (efficacy, onset, route, governance, a class-defining
  risk such as `PDSS Risk` or `Akathisia`)

Style each tile with `cls` and `flag`:

- `cls`: `"hi"` (blue accent), `"warn"` (amber), `"flagged"` (red),
  `"accent"` (drug's own colour), `""` (default).
- `flag`: `"hi"` (blue pulse), `"warn"` (amber pulse), `""` (no pulse).

### Step 4 — Build the Quick Prescribing Card

Easiest step. The 11-row Quick Card maps **straight through**:

- `label` ← source heading (verbatim).
- `value` ← source content (verbatim; you may add `**bold**` on doses/routes).
- Order preserved.

Do not renumber, rename, or omit rows.

### Step 5 — Build the section cards (the main body)

This is the heart of the conversion. Walk the 16 master rows in order and
slot each into one or more sections per the table below. Card titles are
suggestions — phrase them however reads best.

| Master row | → Section type(s) | Suggested card title | What to do |
| --- | --- | --- | --- |
| 1. Class & Role            | `summary`         | Rapid Summary               | Becomes the `Overview` row of the summary card |
| 2. Formulation & Access    | `form`            | Formulation & Access        | Split into `Brand Name` (or `Formulation`), `Strengths`, `Schedule / Access` rows |
| 3. Usual Dose Range & Max  | `dose` + `summary`| Dosing & Administration     | `dose` row "Usual Range"; `summary` row "Maximum Dose"; populate `stats` "Max Dose" |
| 4. Dosing by Indication    | `dose`            | Dosing & Administration     | One row per indication |
| 5. Administration Rules    | `dose`            | Dosing & Administration     | "Administration" row |
| 6. Mechanism               | `evid`            | Mechanism & Pharmacokinetics| "Mechanism" row |
| 7. PK, Metabolism & Elim.  | `evid`            | Mechanism & Pharmacokinetics| Split into "Half-life", "Metabolism", "Elimination" rows |
| 8. Special Populations     | `spec`            | Special Populations         | One row per population (Renal, Hepatic, Pregnancy, Lactation, Paediatric, Elderly) — use `CRITICAL —` / `ABSOLUTE —` when warranted |
| 9. Key Interactions        | `inter`           | Key Interactions            | One row per interaction class — severity prefix |
| 10. Adverse Effects & Tox. | `risk`            | Risk Profile                | Rows: Common / Serious / Toxicity, plus a drug-specific 4th row (e.g. Withdrawal, Dependence, Diversion) — severity prefix |
| 11. Monitoring             | `mon`             | Monitoring & Cautions       | Rows: Baseline / Follow-up / Effectiveness / Adverse-effect / Escalation |
| 12. Avoid / Contraindic.   | `contra`          | Contraindications & Pop.    | Rows: Absolute (`ABSOLUTE —`) / Avoid / Cautions |
| 13. Best Uses              | `sel`             | Best Uses                   | One row per population/indication |
| 14. Pros & Cons            | `comp`            | Pros & Cons                 | Two rows: "Pros" + "Cons" |
| 15. Clinical Pearls        | `pearl`           | Clinical Pearls             | One row per pearl |
| 16. Bottom Line            | `summary`         | Rapid Summary               | Becomes "Clinical Focus" + "Bottom Line" rows |
| —  Class-Specific Safety   | `safe`            | Class Safety — `<heading>`  | One row per bullet (only for high-risk classes) |
| —  Source Notes            | `src`             | Sources                     | One row per bullet — always include if present |

The summary card therefore aggregates rows from master rows 1, 3, and 16.
That is intentional — the Rapid Summary is a 4-row "at-a-glance" panel:
Overview / Maximum Dose / Clinical Focus / Bottom Line.

### Step 6 — Apply the writing conventions

While transcribing each row's `val`:

- Wrap drug names, doses, and routes in `**bold**`.
- Numeric doses with units (`8 mg`, `12-24 mg/day`, `4 hours`) auto-format —
  write them as plain text and the renderer pills them.
- For patient-specific rows, prefer structured `patient` metadata over keyword
  stuffing. Only add it when the row changes prescribing for renal function,
  pregnancy/lactation, hepatic impairment, age, QTc risk, or allergy status.
- Use `!!warn!!` for inline yellow warning chips.
- For severity-eligible sections (`risk`, `contra`, `inter`, `mon`, `spec`,
  `safe`), prefix the row with one of: `CRITICAL —`, `ABSOLUTE —`, `HIGH —`,
  `MANDATORY —`, `MODERATE —`, `CAUTION —`, `LOW —`, `SAFE —`. The renderer
  paints the leading word as a coloured pill and adds a red ring on
  `CRITICAL` / `ABSOLUTE`.

### Step 7 — Self-check before saving

- [ ] Every one of the 16 master rows landed in at least one section.
- [ ] ≤ 4 stat tiles.
- [ ] `schedule` is in the `S2`–`S10` enum.
- [ ] `accent` is a 3- or 6-digit hex.
- [ ] Severity prefixes appear only in `risk|contra|inter|mon|spec|safe|dose`.
- [ ] `tags` only appear on rows inside an `ind` section.
- [ ] Clinical Place rows are untagged unless they explicitly state regulatory
      or access status.
- [ ] Patient-context metadata is present only on clinically actionable rows;
      source, evidence, and routine prose rows should not be tagged.
- [ ] `src` section is present if Source Notes were provided.
- [ ] `safe` section is present for high-risk classes.
- [ ] Summary rows are in canonical order: Overview, Maximum Dose,
      Clinical Focus, Bottom Line.

---

## 4. Side-by-side mini-examples (one per master row)

These are the smallest viable transformations from one source row to the
website's slot. The full worked example is the buprenorphine block in
`drug-data-converter-prompt.txt` (Part 5).

**Row 1 — Class & Role**

> Source: *High-affinity partial mu-opioid agonist plus naloxone deterrent
> formulation for opioid dependence …*

```json
{ "key": "Overview", "val": "High-affinity partial mu-opioid agonist combined with naloxone as a misuse deterrent, used for opioid dependence within structured medical, social and psychological treatment." }
```

**Row 2 — Formulation & Access**

> Source: *Suboxone Film contains buprenorphine and naloxone. Listed strengths
> include 2/0.5 mg and 8/2 mg supplied … S8. WA OST prescribing requires CPOP
> authority …*

```json
[
  { "key": "Brand Name",        "val": "Suboxone Film (buprenorphine + naloxone)." },
  { "key": "Strengths",         "val": "Listed: **2/0.5 mg** and **8/2 mg** supplied." },
  { "key": "Schedule / Access", "val": "**S8**. WA OST prescribing requires CPOP authority unless covered by local hospital continuation procedures." }
]
```

**Row 3 — Usual Dose Range & Max** → produces a `dose` row, a `summary`
row, AND a stats tile.

```json
// in dose section
{ "key": "Usual Range", "val": "Maintenance commonly **12 to 24 mg/day** of the buprenorphine component." }

// in summary section
{ "key": "Maximum Dose", "val": "Max **32 mg/day** in PI." }

// in stats
{ "label": "Max Dose", "value": "32 mg/day", "cls": "hi", "flag": "hi" }
```

**Row 4 — Dosing by Indication**

```json
[
  { "key": "Short-acting Induction", "val": "Start only when objective withdrawal is present and at least **6 hours** after heroin or short-acting opioid use. Day 1: **4 to 8 mg** sublingual." },
  { "key": "Methadone Transfer",     "val": "Reduce methadone first, wait at least **24 hours** after the last dose, require moderate withdrawal." }
]
```

**Row 5 — Administration Rules**

```json
{ "key": "Administration", "val": "Sublingual or buccal after stabilisation. Do not cut, chew, swallow or move the film. !!warn!! No food or drink until dissolved." }
```

**Row 6 — Mechanism**

```json
{ "key": "Mechanism", "val": "High-affinity partial mu-agonism reduces withdrawal and craving with a ceiling on respiratory depression relative to full agonists." }
```

**Row 7 — PK, Metabolism & Elimination** → split into 3 rows (and a stats tile
if a numeric half-life is given).

```json
[
  { "key": "Half-life",   "val": "Buprenorphine has prolonged receptor binding and a long effective duration." },
  { "key": "Metabolism",  "val": "Hepatic via **CYP3A4** — interactions can alter exposure." },
  { "key": "Elimination", "val": "Hepatic impairment can increase exposure, especially with naloxone-containing formulations." }
]
```

**Row 8 — Special Populations**

```json
[
  { "key": "Hepatic",   "val": "ABSOLUTE — Severe hepatic impairment is contraindicated for Suboxone Film." },
  { "key": "Pregnancy", "val": "CAUTION — Pregnancy and lactation require specialist/program advice." }
]
```

**Row 9 — Key Interactions**

```json
{ "key": "CNS Depressants", "val": "CRITICAL — Alcohol, benzodiazepines, gabapentinoids and other CNS depressants increase sedation and respiratory depression." }
```

**Row 10 — Adverse Effects & Toxicity**

```json
[
  { "key": "Common",   "val": "MODERATE — Headache, nausea, constipation, sweating, insomnia." },
  { "key": "Serious",  "val": "HIGH — Precipitated withdrawal, sedation, respiratory depression." },
  { "key": "Toxicity", "val": "CRITICAL — Overdose risk markedly increased by concurrent CNS depressants." }
]
```

**Row 11 — Monitoring**

```json
[
  { "key": "Baseline",   "val": "MANDATORY — Confirm objective withdrawal (COWS) before the first induction dose." },
  { "key": "Follow-up",  "val": "MODERATE — Monitor sedation, respiratory rate, **LFTs**." },
  { "key": "Escalation", "val": "CRITICAL — Escalate urgently for respiratory depression or precipitated withdrawal." }
]
```

**Row 12 — Avoid / Contraindications**

```json
[
  { "key": "Absolute", "val": "ABSOLUTE — Severe hepatic impairment. Known allergy to product." },
  { "key": "Avoid",    "val": "HIGH — Intoxication, current sedation, no objective withdrawal, uncertain dependence." },
  { "key": "Cautions", "val": "CAUTION — Moderate hepatic impairment, severe respiratory disease, older age." }
]
```

**Row 13 — Best Uses**

```json
{ "key": "Ideal Patient", "val": "Opioid dependence where buprenorphine is clinically suitable and a misuse-deterrent formulation adds value." }
```

**Row 14 — Pros & Cons**

```json
[
  { "key": "Pros", "val": "Lower overdose risk than methadone, flexible maintenance, less QT concern." },
  { "key": "Cons", "val": "Precipitated-withdrawal risk, hepatic caveats, program rules, diversion risk." }
]
```

**Row 15 — Clinical Pearls**

```json
{ "key": "Akathisia ≠ Anxiety", "val": "Akathisia-like distress after early dosing may actually be precipitated withdrawal." }
```

**Row 16 — Bottom Line** → produces the closing summary rows.

```json
[
  { "key": "Clinical Focus", "val": "CRITICAL — Induction must wait for objective withdrawal." },
  { "key": "Bottom Line",    "val": "Core buprenorphine OST option when diversion deterrence and overdose-safety profile matter." }
]
```

**Class-Specific Safety Addendum** → a `safe` section, one row per bullet,
with the addendum's bold heading folded into the card title.

**Source Notes / Verification** → a `src` section, one row per bullet. Use
short keys like "Sources Checked", "Verified Information", "TGA Caveat",
"PBS Caveat", "Local Formulary Caveat", "Important Uncertainty",
"Last Verified".

---

## 5. From JSON to a `D(...)` call

If you want to paste the entry directly into `clinical-drug-guide.html` or
one of the `attached_assets/` batch files instead of POSTing JSON, take the
JSON values in positional order:

```js
D(
  "Buprenorphine + naloxone (opioid dependence)",            // name
  "Partial mu-opioid agonist + naloxone deterrent",          // class
  "Suboxone Film",                                           // subclass
  "Addiction Medicine - Opioid Substitution Therapy",        // category
  "#dc2626",                                                 // accent
  "OST",                                                     // tag
  "S8",                                                      // schedule
  [                                                          // stats
    ["Max Dose",    "32 mg/day",    "hi",   "hi"  ],
    ["Maintenance", "12-24 mg/day"                  ],
    ["Hepatic",     "AVOID SEVERE", "warn", "warn"],
    ["Governance",  "WA CPOP",      "flagged"      ]
  ],
  [                                                          // sections
    ["Rapid Summary", "summary", [
      ["Overview",      "..." ],
      ["Maximum Dose",  "..." ],
      ["Clinical Focus","..." ],
      ["Bottom Line",   "..." ]
    ]],
    // ... one tuple per section
  ],
  [                                                          // quick (optional)
    ["Class & Role", "..."],
    // ... up to 11 rows
  ]
)
```

In the `D(...)` form, stats and section rows are tuples (positional arrays)
rather than objects; the renderer accepts both because it walks them by
position.

---

## 6. Cheat sheet

> The tables below are **auto-generated** from the website's source-of-truth
> constants. Do not hand-edit between the `<!-- AUTO:*:START -->` and
> `<!-- AUTO:*:END -->` sentinels — run
> `pnpm --filter @workspace/scripts run regen-converter-docs` instead. See
> `replit.md` → "How the converter stays in sync".

### Section type codes (auto)

<!-- AUTO:SECTIONS:START -->
| Code | Nav label | Severity-pill? | Notes |
| --- | --- | --- | --- |
| `summary` | Summary | no | ALWAYS first. Auto-expanded. Renders a "Start Here" badge. Standard 4 rows: Overview, Maximum Dose, Clinical Focus, Bottom Line. |
| `risk` | Risk Profile | yes | Severity-pill + warn-row eligible. |
| `dose` | Dosing | yes | Dose-changing safety instructions may use severity pills, especially renal/hepatic/elderly/paediatric/max-dose instructions. |
| `form` | Formulation | no |  |
| `ind` | Indications | no | Rows MAY carry tags ["PBS"\|"TGA"\|"OFF"]. |
| `contra` | Contraindications | yes | Severity-pill + warn-row eligible. |
| `inter` | Interactions | yes | Severity-pill + warn-row eligible. |
| `mon` | Monitoring | yes | Severity-pill + warn-row eligible. |
| `pearl` | Clinical Pearls | no | Pearl icon prefixed. |
| `evid` | Mechanism | no |  |
| `spec` | Special Populations | yes | Severity-pill + warn-row eligible. |
| `sel` | Best Uses | no |  |
| `comp` | Pros & Cons | no |  |
| `safe` | Class Safety | yes | Severity-pill + warn-row eligible. Optional, only for high-risk classes (LAIs, clozapine, MAOIs, OST opioids, lithium, insulin, anticoagulants). |
| `src` | Sources | no | Always include if Source Notes provided. |
<!-- AUTO:SECTIONS:END -->

### Schedules (auto)

<!-- AUTO:SCHEDULES:START -->
`UNSCHEDULED` Unscheduled medicine — not in S2-S10; may be available on general sale depending on product and jurisdiction.
`S2` Pharmacy Medicine — available without prescription, supplied from a pharmacy.
`S3` Pharmacist Only Medicine — no prescription needed, but a pharmacist must counsel before supply.
`S4` Prescription Only Medicine — requires a valid prescription from an authorised prescriber.
`S5` Caution — household/consumer chemical with mandatory cautionary labelling.
`S6` Poison — moderately hazardous substance requiring strong cautionary labelling.
`S7` Dangerous Poison — special precautions in manufacture, handling, storage or use.
`S8` Controlled Drug — strict prescribing, recording, and storage requirements; high abuse potential.
`S9` Prohibited Substance — only available for approved research with chief health officer authorisation.
`S10` Substance of such danger to health as to warrant prohibition of sale, supply and use.

Use `UNSCHEDULED` only when the source supports general-sale / non-scheduled status. Default to `S4` only if the source explicitly names a prescription medicine and no S-code is given. Never invent S8/S9/S10 or composite schedule values.
<!-- AUTO:SCHEDULES:END -->

### Severity words (auto)

<!-- AUTO:SEVERITY:START -->
Severity prefixes recognised by the renderer (write any of these as the leading word of `val`, followed by ` — ` and the body). Eligible section types: `risk`, `contra`, `inter`, `mon`, `spec`, `safe`, `dose`.

| Bucket | Words |
| --- | --- |
| CRITICAL — red, also triggers warn-row ring | `CRITICAL`, `ABSOLUTE`, `CONTRAINDICATED`, `AVOID`, `DO NOT USE` |
| POPULATION — pink | `POPULATION`, `PREGNANCY`, `LACTATION`, `ELDERLY`, `FRAIL`, `RENAL`, `HEPATIC` |
| HIGH — orange | `HIGH`, `MANDATORY`, `SEVERE`, `WARNING` |
| CAUTION — amber | `CAUTION`, `MONITOR`, `MODERATE` |
| LOW — green | `LOW`, `MINIMAL`, `RARE` |
| NEUTRAL/POSITIVE — blue | `SAFE`, `NONE`, `BENEFICIAL` |

Any leading word not in this list renders neutral and should fail review. `CRITICAL` or `ABSOLUTE` anywhere in `val` (case-insensitive) also triggers the red warn-row ring.
<!-- AUTO:SEVERITY:END -->

### Accent palette (auto)

<!-- AUTO:PALETTE:START -->
| Constant | Hex | Use for |
| --- | --- | --- |
| `C_FGA` | `#2563eb` | First-gen antipsychotic |
| `C_SGA` | `#059669` | Second-gen antipsychotic |
| `C_LAI` | `#0d9488` | Long-acting injectable antipsychotic |
| `C_MOOD` | `#0891b2` | Mood stabiliser |
| `C_AD` | `#7c3aed` | Antidepressant |
| `C_SED` | `#6366f1` | Sedative / hypnotic |
| `C_ADJ` | `#d97706` | Adjunct (e.g. anticholinergic) |
| `C_EMERG` | `#e11d48` | Emergency / reversal agent |
| `C_MED` | `#475569` | General medical |
| `C_INFECT` | `#ea580c` | Anti-infective |
| `C_ANALGESIA` | `#be123c` | Analgesic / opioid |
| `C_CV` | `#0284c7` | Cardiovascular |
| `C_GI` | `#b45309` | Gastrointestinal |
| `C_ENDO` | `#16a34a` | Endocrine |
| `C_NUTRI` | `#0891b2` | Nutritional / vitamin |
<!-- AUTO:PALETTE:END -->

### JSON schema accepted by `POST /api/drugs` (auto)

<!-- AUTO:SCHEMA:START -->
| Field | Required | Type |
| --- | --- | --- |
| `name` | yes | string |
| `class` | yes | string |
| `subclass` | yes | string |
| `category` | yes | string |
| `accent` | yes | string |
| `tag` | yes | string |
| `schedule` | yes | string |
| `stats` | no | Stat[] |
| `sections` | no | Section[] |
| `quick` | no | Quick[] |

Hex colour regex (server-side validation): `/^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/`
<!-- AUTO:SCHEMA:END -->

<!-- AUTO:STAT_CAP:START -->
The server validates stat tiles at a maximum of 4 per drug and Quick Prescribing Card rows at a maximum of 11. Oversized payloads are rejected instead of silently truncated.
<!-- AUTO:STAT_CAP:END -->

<!-- AUTO:TAGS_ALLOWLIST:START -->
Indication row `tags` allowlist (used only inside `ind` sections): `PBS` | `TGA` | `OFF`. Any other value renders as a neutral unknown chip and should fail review.
<!-- AUTO:TAGS_ALLOWLIST:END -->

### Patient-context metadata

Use optional row-level `patient` metadata for clinically actionable rows only.
Allowed factors: `renal`, `pregnancy`, `lactation`, `hepatic`, `elderly`,
`paediatric`, `qtc`, `allergy-pcn`, `allergy-sulfa`, `allergy-nsaid`,
`allergy-ceph`, `allergy-macrolide`, `allergy-fluoro`.

Allowed actions: `contraindication`, `dose-adjust`, `monitor`, `caution`,
`info`. Allowed severities: `danger`, `caution`, `info`.

Example: `"patient": {"factors":["renal"],"action":"dose-adjust","severity":"caution","match":{"egfr":{"lt":30}}}`.

### Inline markup

`**bold**` · `!!warn!!` · plain numeric doses auto-pill.

---

## 6.5  Universal-mode chunk-to-section heuristic (cheat sheet)

When you're converting a non-Phase-E/G source, tag each source chunk with a
section code using the keywords below. First-match wins; a chunk may
legitimately fan out to more than one code.

| Keyword / heading signal in source | → Section code |
| --- | --- |
| name of the medicine, description, brand                                            | `form`, plus `name` / `subclass` |
| presentation, formulation, strengths, supplied as, storage                          | `form` |
| poison schedule, S2/S3/S4/S5/S6/S7/S8/S9/S10                                        | `form` (also drives `schedule`) |
| indication, indicated for, approved for, used in, therapeutic use                   | `ind` |
| PBS / TGA / off-label                                                               | `ind` (row tag) |
| dose, dosage, dosing, posology, administration, titration, max dose                 | `dose`, `summary`, stats |
| mechanism, mode of action, MOA, pharmacodynamics, receptor, agonist, antagonist     | `evid` |
| half-life, t½, pk, pharmacokinetics, metabolism, CYP, clearance, elimination        | `evid` (and stats Half-life) |
| contraindicated, do not use, must not be used, hypersensitivity                     | `contra` |
| precaution, warning, caution, avoid in, not recommended                             | `contra` or `risk` |
| adverse effect, adverse reaction, side effect, toxicity, overdose                   | `risk` |
| interaction, drug interaction, co-administration, concomitant use                   | `inter` |
| monitoring, monitor for, baseline, follow-up, ECG, LFTs, U&E, FBC, TDM, INR         | `mon` |
| pregnancy, lactation, paediatric, elderly, renal, hepatic, Child-Pugh, eGFR, CrCl   | `spec` |
| class effect, class warning, black box, boxed warning, REMS                         | `safe` |
| best in, ideal for, preferred when, first-line in                                   | `sel` |
| pros, cons, advantages, vs, compared to                                             | `comp` |
| pearl, tip, practice point, key point                                               | `pearl` |
| reference, source, verified, evidence base, AMH, BNF, TGA PI, last reviewed         | `src` |
| summary, overview, at a glance, snapshot, bottom line                               | `summary` |

If a chunk matches no keyword, infer from semantics; if still ambiguous,
default to `pearl` (a free-floating clinical note).

**Severity prefix from source language** (only on
`risk | contra | inter | mon | spec | safe`):

| Source language | Prefix |
| --- | --- |
| "contraindicated" / "must not" / "do not use"        | `ABSOLUTE —` |
| "life-threatening" / "fatal" / "serious overdose"    | `CRITICAL —` |
| "high risk" / "avoid" / "significantly increases"    | `HIGH —` |
| "required" / "must monitor" / "mandatory baseline"   | `MANDATORY —` |
| "common" / "frequent" / "may cause"                  | `MODERATE —` |
| "use with caution" / "consider" / "monitor for"      | `CAUTION —` |
| "rare" / "low risk" / "minimal"                      | `LOW —` |
| "generally safe" / "well tolerated"                  | `SAFE —` |

---

## 6.6  Second worked example — TGA-PI / AMH-style excerpt

**Input** (free-form excerpt for Atorvastatin, abbreviated):

> ATORVASTATIN (Lipitor)
>
> Pharmacology: HMG-CoA reductase inhibitor (statin). Lowers LDL-C, total
> cholesterol and triglycerides.
>
> Indications: Primary hypercholesterolaemia and mixed dyslipidaemia.
> Primary and secondary prevention of CV events in adults at high CV risk.
>
> Dosage and Administration: Usual starting dose 10–20 mg orally once
> daily. Range 10–80 mg/day. Maximum 80 mg/day.
>
> Pharmacokinetics: Half-life ~14 hours. Hepatic metabolism via CYP3A4.
>
> Contraindications: Active liver disease. Pregnancy and breastfeeding.
>
> Precautions: Monitor LFTs at baseline. Risk of myopathy and
> rhabdomyolysis with higher doses, advanced age, hypothyroidism, renal
> impairment and CYP3A4 inhibitors.
>
> Interactions: Strong CYP3A4 inhibitors (clarithromycin, itraconazole,
> HIV protease inhibitors, ciclosporin) raise exposure and myopathy risk.
> Gemfibrozil increases myopathy risk.
>
> Adverse effects: Common — myalgia, headache, GI upset, raised
> transaminases. Serious — rhabdomyolysis, hepatitis.
>
> Poison schedule: S4.

**Output** (JSON shape — see Part 5.B of the prompt for the full version):

```json
[
  {
    "name": "Atorvastatin",
    "class": "HMG-CoA reductase inhibitor (statin)",
    "subclass": "Lipitor",
    "category": "Cardiovascular",
    "accent": "#0284c7",
    "tag": "STATIN",
    "schedule": "S4",
    "stats": [
      { "label": "Max Dose",  "value": "80 mg/day", "cls": "hi",   "flag": "hi"   },
      { "label": "Half-life", "value": "~14 h" },
      { "label": "Hepatic",   "value": "AVOID ACTIVE LIVER DISEASE", "cls": "warn", "flag": "warn" }
    ],
    "sections": [
      { "title": "Rapid Summary",              "type": "summary", "rows": [ /* Overview, Maximum Dose, Clinical Focus, Bottom Line */ ] },
      { "title": "Dosing & Administration",    "type": "dose",    "rows": [ /* Usual Range, Administration */ ] },
      { "title": "Formulation & Access",       "type": "form",    "rows": [ /* Brand Name, Schedule */ ] },
      { "title": "Indications & Use",          "type": "ind",     "rows": [ /* Hypercholesterolaemia (TGA), CV Prevention (TGA) */ ] },
      { "title": "Mechanism & Pharmacokinetics","type": "evid",   "rows": [ /* Mechanism, Half-life, Metabolism */ ] },
      { "title": "Risk Profile",               "type": "risk",    "rows": [ /* MODERATE — Common, HIGH — Serious */ ] },
      { "title": "Contraindications & Populations", "type": "contra", "rows": [ /* ABSOLUTE — Active liver disease, pregnancy, lactation */ ] },
      { "title": "Key Interactions",           "type": "inter",   "rows": [ /* HIGH — CYP3A4 Inhibitors, MODERATE — Fibrates */ ] },
      { "title": "Monitoring & Cautions",      "type": "mon",     "rows": [ /* MANDATORY — Baseline LFTs, CAUTION — Follow-up */ ] },
      { "title": "Special Populations",        "type": "spec",    "rows": [ /* ABSOLUTE — Pregnancy, Hepatic */ ] }
    ]
  }
]
```

**Mapping audit**:

```
MAPPING AUDIT — Atorvastatin
Source heading / chunk            → Section code
--------------------------------- ----------------
Title line "ATORVASTATIN (Lipitor)" → name / subclass
Pharmacology                       → class, evid, summary
Indications                        → ind (TGA)
Dosage and Administration          → dose, summary, stats
Pharmacokinetics                   → evid, stats Half-life
Contraindications                  → contra, spec
Precautions                        → mon, risk, spec
Interactions                       → inter
Adverse effects                    → risk
Poison schedule                    → schedule, form

PLACEHOLDERS USED: none
SECTIONS OMITTED:  pearl, sel, comp, safe, src, quick (no source signal)
```

---

## 7. Common mistakes

1. **Forgetting to state intent.** Pasting source text alone does not
   trigger conversion. Say "convert this for the drug guide" (or one of
   the other intent phrases) when you paste.
2. **Pasting an image-only PDF.** The converter reads text. Extract text
   first (OCR or copy-paste) before pasting.
3. **Skipping `src`.** If Source Notes were provided, the entry must end
   with a `src` section. Don't bury sources in a comp row.
4. **Echoing internal batch or file names in `src`.** The `src` section
   lists real clinical sources only — product information titles, AMH/BNF
   edition, TGA PI name, CPOP/HSP policy name, journal or guideline title.
   Strip internal labels such as "Phase C Batch 001 draft", "Phase D Part 001",
   or "Phase E integration, first pass" before emitting. For "Last Verified"
   rows, emit only the date (e.g. "5 May 2026").
5. **Severity word without the em-dash.** `CRITICAL Hypotension risk` does
   nothing. `CRITICAL — Hypotension risk` paints the pill.
6. **Severity prefix in the wrong section.** Only
   `risk|contra|inter|mon|spec|safe|dose` get pills. Use dose severity only
   for dose-changing warnings such as renal, hepatic, elderly, paediatric, or
   maximum-dose instructions. Putting `HIGH —` in a `summary` or `pearl` row
   will just leave the literal "HIGH —" text in place.
7. **`tags` on non-`ind` rows.** The renderer only reads `tags` on rows
   inside an `ind` section, and only `PBS|TGA|OFF` are recognised.
   Clinical Place rows normally stay untagged unless the row explicitly states
   a regulatory or access status.
8. **Exceeding 4 stat tiles.** The ribbon shows the first 4 only — extras
   are dropped silently. Pick.
9. **Omitting the schedule.** `schedule` is required by the API Zod schema.
   If the source is silent and the drug is clearly a prescription medicine,
   default to `S4` and flag it in a `src` row.
10. **Inventing content.** If a master row is empty in the source, write
    `"Content pending clinical update."` as the `val`. Never fabricate.
11. **Renaming the Quick Card rows.** Map them straight through. The labels
    are the source headings, not your editorial improvements.
12. **Putting Class-Specific Safety Addendum into `pearl` or `mon`.** It
    belongs in `safe`. If the drug is not in a high-risk class, omit the
    addendum entirely rather than misplacing it.
13. **Wrong `accent` format.** Must be `#abc` or `#aabbcc`. `rgb(...)` and
    named colours are rejected by the API Zod schema.

---

## 8. Merge mode — updating an existing entry

Until now the converter has worked as a clean-slate formatter: every paste
produces a brand-new JSON entry, ignoring whatever might already be in the
database. **Merge mode** turns the converter into a careful clinical editor
that fetches the existing entry, appraises each section against the incoming
source, and produces the best possible merged result.

### When does merge mode activate?

Use a **merge-mode intent phrase** instead of the usual "convert this":

> "update this drug" · "update the guide entry" · "update acamprosate" ·
> "improve this entry" · "improve the guide entry" · "enrich this drug" ·
> "enrich the guide entry" · "merge this with the guide" ·
> "merge this into the guide" · "update the guide"

The converter recognises these phrases (case-insensitive, partial match) and
automatically runs the DB pre-flight step before format detection.

You can also trigger it implicitly with a clean-conversion intent for a drug
that is already in the guide — the converter will attempt to fetch the
existing entry and merge rather than overwrite.

**To skip the merge and force a clean overwrite**, add:

> "fresh conversion" · "force clean conversion" · "ignore existing entry"

This skips the DB lookup entirely and treats the paste as a new drug even
when an existing entry is present.

### What happens step by step

1. **DB pre-flight** — the converter extracts a slug from the drug name
   (e.g. "Acamprosate" → `acamprosate`) and calls `GET /api/drugs/<slug>`.

   - If it finds an entry it announces:
     ```
     BASELINE LOADED: Acamprosate (id=1, 13 sections, 4 stats, 11 quick rows)
     ```
   - If the drug is not in the DB yet it announces:
     ```
     BASELINE: none — clean conversion
     ```
     and proceeds as a standard new-drug conversion (no merge logic, no
     MERGE AUDIT).
   - If the LLM has no network access it will ask you to paste the current
     JSON from `GET /api/drugs/<slug>`, or tell you to type
     "fresh conversion" to start clean.

2. **Format detection** — the FORMAT DETECTED line is printed as usual.

3. **Per-section appraisal** — for each of the 15 section codes, the
   converter compares the incoming content against the baseline using the
   five-outcome rubric below.

4. **Merged JSON** — the output is a **complete, self-contained JSON entry**
   (not a diff). This is required because the PUT endpoint needs the full
   body. The merged entry contains the best rows from both sources.

5. **MAPPING AUDIT** — printed as usual (source heading → section code).

6. **MERGE AUDIT** — printed immediately after the MAPPING AUDIT. This is a
   table of all 15 sections showing what decision was made and why.

### The five appraisal outcomes

| Outcome | What it means | When the converter picks it |
| --- | --- | --- |
| **KEEP** | Baseline content is kept exactly as-is | Incoming is vague or a placeholder; baseline is specific or complete |
| **IMPROVE** | Specific rows within the section are updated; others kept | Incoming improves individual rows (better eGFR threshold, corrected severity prefix, new interaction row) |
| **REPLACE** | The entire section's rows are replaced with incoming content | Incoming is clearly richer overall — more rows, more specific, better severity prefixes |
| **MERGE** | Best rows from both sources are combined | Both sources have real content; each has unique detail the other lacks |
| **GAP-FILLED** | Incoming fills a section that was absent or placeholder in the baseline | Section did not exist in the DB, or existed only as a placeholder |

**The conservative default is KEEP.** When the rubric is genuinely ambiguous,
the converter preserves the existing content rather than downgrading it.

### How the appraisal engine makes decisions

The appraisal engine uses six concrete mechanisms to make consistent,
reproducible decisions. Human reviewers can follow the same logic to
audit or override any decision.

**Content Specificity Ladder** — every value is assigned a level before
comparison. Lower level = more clinically useful:

| Level | Description | Example |
| --- | --- | --- |
| 1 | Specific numeric threshold | "eGFR < 30 mL/min — reduce by 50%" |
| 2 | Named clinical criterion | "Child-Pugh C — avoid" |
| 3 | Named population, no threshold | "renal impairment — use with caution" |
| 4 | Qualitative guidance | "use with caution" |
| 5 | Placeholder | "Content pending clinical update." |

Lower level always wins. On a tie, the baseline wins.

**Same-row-key tie-breaking** — when both sources have the same row key
(e.g. both have a "Renal" row under `spec`), the engine applies three
steps in order: (A) compare specificity levels — lower wins; (B) if tied,
compare severity prefixes — higher severity wins for the same clinical
concept; (C) if still tied, prefer the value with a clinically actionable
number. Baseline wins any remaining tie.

Example: baseline `spec` "Renal" row is "CAUTION — renal impairment, use
with caution" (Level 3); incoming is "CAUTION — eGFR < 30: reduce dose by
50%" (Level 1). Incoming wins at Step A despite same severity prefix.

**Severity de-escalation guard** — if the incoming source would assign a
*lower* severity prefix to an existing row (e.g. baseline has `CRITICAL —`
and incoming has `MODERATE —` for the same risk), the baseline's severity
prefix is locked. The MERGE AUDIT Reason notes the discrepancy. Severity
escalation (incoming is higher) is always applied when warranted.

Example: baseline `risk` "Serious" row is "CRITICAL — respiratory
depression with benzodiazepines"; incoming says "MODERATE — respiratory
depression with benzodiazepines." Severity locked: CRITICAL preserved.

**High-yield gate** — before including any incoming row in a MERGE, the
engine verifies that the row adds at least one of: a Level 1 or Level 2
value not already in baseline, a distinct patient population, a new severity
callout (CRITICAL/ABSOLUTE/HIGH/MANDATORY), or a named drug/interaction not
in baseline. Generic restatements are silently excluded.

Example: incoming `inter` has "Alcohol — may cause sedation." Baseline
already has "CRITICAL — Alcohol, benzodiazepines ... increase sedation and
respiratory depression." The incoming row fails the gate (no new named
mechanism, no higher severity, no new population) and is excluded.

**Cross-section consistency pass** — after per-section appraisal, the
engine checks four pairs: dose ↔ contra, dose ↔ spec, dose ↔ mon, and
inter ↔ mon. If a specific threshold appears in one section but a vague
phrase covers the same topic in the paired section, the specific value
propagates. The MERGE AUDIT notes the propagation.

Example: `dose` says "eGFR < 30: reduce by 50%" (Level 1); `spec` says
"renal impairment — use with caution" (Level 3). Consistency pass:
`spec` updated to reflect eGFR < 30 threshold; MERGE AUDIT notes
"(consistency pass: eGFR < 30 threshold propagated from dose)."

**Summary card synthesis** — the `summary` section is always actively
synthesised in merge mode, regardless of the section-level outcome. The
"Clinical Focus" row combines the best safety statement from both sources;
if either source adds a safety-critical qualifier the other lacks, that
qualifier is mandatory in the merged output. "Bottom Line" is synthesised
as a single sentence, not a concatenation.

Example: baseline Clinical Focus is "CRITICAL — induction must wait for
objective withdrawal." Incoming adds "avoid with benzodiazepines — fatal
respiratory depression reported." Both qualifiers are safety-critical, so
the merged Clinical Focus reads: "CRITICAL — induction must wait for
objective withdrawal; avoid concurrent benzodiazepines — fatal respiratory
depression reported." Neither source's phrasing is inherited verbatim.

**Class-specific section weighting** — for five high-risk drug classes,
safety-critical sections carry ELEVATED WEIGHT. In elevated sections the
conservative KEEP default shifts to IMPROVE-by-default: a same-level tie
between baseline and incoming content (e.g. both are Level 3) produces
IMPROVE or MERGE rather than KEEP, because a clinical error in these sections
has direct patient consequences. The MERGE AUDIT Reason column is prefixed
with "[Elevated: \<bucket\>]" so every class-weighted decision is visible to
the reviewer.

| Class bucket | Detection signal | Elevated sections |
| --- | --- | --- |
| OST | category "Opioid Substitution" or tag "OST" | safe, mon, contra, inter |
| Anticoagulant | class/tag: warfarin, apixaban, rivaroxaban, dabigatran, DOAC, heparin… | mon, inter, contra, spec |
| Narrow Therapeutic Index (NTI) | class/name: lithium, digoxin, phenytoin, vancomycin, theophylline, aminoglycoside | mon, inter, spec, dose |
| Clozapine | class/name: clozapine | mon, safe, contra, inter |
| Insulin | class: insulin | dose, mon, contra |

Example: `mon` section for warfarin (Anticoagulant bucket — `mon` is
elevated). Baseline "Monitoring" row is "CAUTION — monitor INR regularly"
(Level 3); incoming is "CAUTION — INR target 2.0–3.0; check weekly until
stable, then monthly" (also Level 3, but adds the target range and schedule).
Normal weight → KEEP (same level, baseline wins). Elevated weight → IMPROVE
(same-level tie in a safety-critical section; incoming adds INR target and
frequency). MERGE AUDIT Reason: "[Elevated: Anticoagulant] mon — Level 3 tie;
incoming adds INR target 2.0–3.0 and check frequency — IMPROVE rather than
KEEP."

### How to read the MERGE AUDIT

```text
MERGE AUDIT — Acamprosate
Baseline: id=1, 13 sections, 4 stats, 11 quick rows
Source:   amh-bnf (auto-sniffed)

Section (type)              | Outcome    | Reason
----------------------------+------------+-----------------------------------------------
Rapid Summary (summary)     | IMPROVE    | summary — Maximum Dose: synthesised; incoming "666 mg TDS" (Level 1) vs baseline "up to 2 g/day" (Level 3).
Dosing (dose)               | KEEP       | Baseline is Level 1 (4 indication rows with numeric doses); incoming is Level 3 (no numeric doses).
Formulation (form)          | KEEP       | Baseline is Level 2 (named strengths); incoming is Level 4 (no strengths listed).
Indications (ind)           | MERGE      | Incoming adds off-label PBS row (Level 2) — passes high-yield gate.
Mechanism (evid)            | KEEP       | Baseline is Level 2 (PK detail); incoming is Level 3 (general MOA only).
Risk Profile (risk)         | IMPROVE    | Incoming upgrades CAUTION → HIGH on seizure row; severity escalation applied.
Contraindications (contra)  | KEEP       | Baseline is Level 1 (eGFR < 30 threshold); incoming is Level 3 ("renal impairment") — baseline wins.
Interactions (inter)        | MERGE      | Baseline has alcohol class; incoming adds naltrexone combination row — passes high-yield gate.
Monitoring (mon)            | GAP-FILLED | No baseline monitoring section existed; incoming provides 3 rows.
Clinical Pearls (pearl)     | KEEP       | No incoming pearl; baseline Level 2 pearl preserved.
Special Populations (spec)  | IMPROVE    | Incoming is Level 1 ("eGFR < 30: halve dose") vs baseline Level 3 ("renal impairment — caution").
Class Safety (safe)         | KEEP       | Baseline addendum; incoming has no safe block.
Best Uses (sel)             | KEEP       | Baseline is Level 2 (named populations); incoming is Level 4 (generic).
Pros & Cons (comp)          | KEEP       | Baseline is Level 2 (named criteria); incoming is Level 4 (generic pros/cons).
Sources (src)               | MERGE      | Incoming adds AMH 2026 reference not in baseline — passes high-yield gate.

HEADER FIELDS CHANGED: none
HEADER FIELDS UNCHANGED: name, class, subclass, category, accent, tag, schedule
STATS CHANGED: none
QUICK CARD: KEEP (baseline complete; incoming has no quick block)

PUT this merged entry to: PUT /api/drugs/1
  curl -X PUT http://localhost:8080/api/drugs/1 \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $ADMIN_API_KEY" \
    -d @merged-acamprosate.json
```

The audit lists **all 15 sections** (even those with KEEP), so you can see
at a glance the full picture of every editorial decision the converter made.
The Reason column now identifies the **specific content difference** that
drove the decision, including specificity levels, severity changes, and any
consistency-pass propagations.

### How to post the merged entry

The merged JSON is a complete drug object. Apply it with PUT using the `id`
from the BASELINE LOADED line:

```bash
curl -X PUT http://localhost:8080/api/drugs/<id> \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ADMIN_API_KEY" \
  -d @merged-drug.json
```

The converter prints the ready-to-use curl command at the bottom of the
MERGE AUDIT block. You review the JSON, then run the command (or have the
agent do it for you, as in the Acamprosate example).

### When to override to force a fresh conversion

Use "fresh conversion" when:
- You are deliberately replacing a DB entry wholesale with a higher-quality
  source and do not want any of the existing content preserved.
- The DB entry is so outdated or incorrect that merging would perpetuate
  errors rather than fix them.
- You are testing or regenerating a canonical entry from its authoritative
  source document.

#### Worked example

**Scenario:** You receive a full TGA PI update for Metformin and paste it
with a merge-mode intent phrase. The converter fetches the existing entry and
announces:

```text
BASELINE LOADED: Metformin (id=17, 4 sections, 2 stats, 0 quick rows)
```

Four sections and no quick card is the hallmark of a sparse early-batch stub.
A merge run would KEEP all the thin baseline rows and only gap-fill new ones —
leaving the bulk of the updated PI unused. This is the signal to override.

You reply:

> "Fresh conversion — the baseline is a stub, please do a clean conversion
> from the TGA PI."

The converter acknowledges, skips the DB lookup entirely, and runs a standard
new-drug conversion:

```text
BASELINE: none — clean conversion
(user override; ignoring existing entry id=17)
FORMAT DETECTED: tga-pi (auto-sniffed; full Prescribing Information layout)
```

The output is a complete JSON entry built entirely from the TGA PI, plus a
MAPPING AUDIT. **No MERGE AUDIT is emitted** — there is no baseline to audit
against.

```json
[
  {
    "name": "Metformin",
    "class": "Biguanide",
    "subclass": "Insulin sensitiser",
    "category": "Endocrine",
    "accent": "#059669",
    "tag": "PBS",
    "schedule": "S4",
    "stats": [
      { "label": "Max Dose",  "value": "3 g/day",   "cls": "hi",   "flag": "hi"   },
      { "label": "Onset",     "value": "Days–weeks", "cls": "",     "flag": ""     },
      { "label": "Renal Adj.","value": "eGFR <30",  "cls": "warn", "flag": "warn" },
      { "label": "Schedule",  "value": "S4 / PBS",  "cls": "",     "flag": ""     }
    ],
    "sections": [
      {
        "title": "Rapid Summary",   "type": "summary",
        "rows": [
          { "key": "Overview",      "val": "First-line oral glucose-lowering agent for type 2 diabetes. Reduces hepatic glucose production; weight-neutral and low hypoglycaemia risk." },
          { "key": "Maximum Dose",  "val": "500 mg–1 g orally with meals, titrate over 4–8 weeks to a maximum of 3 g/day in divided doses." },
          { "key": "Clinical Focus","val": "CAUTION — Lactic acidosis risk with renal impairment (eGFR <30 mL/min), dehydration, or contrast media. Withhold 48 h before and after IV contrast." },
          { "key": "Bottom Line",   "val": "Highly effective, weight-neutral, PBS-listed first-line agent. Key limit is renal function — check eGFR before starting and at least annually." }
        ]
      }
      /* ... remaining 14 sections omitted for brevity — all populated from TGA PI ... */
    ],
    "quick": [
      { "label": "Indication",   "value": "Type 2 DM (first-line)" },
      { "label": "Dose",         "value": "500 mg BD–TDS with meals" },
      { "label": "Max",          "value": "3 g/day" },
      { "label": "Renal",        "value": "Stop if eGFR <30; halve if eGFR 30–45" },
      { "label": "Hold",         "value": "48 h before IV contrast" }
    ]
  }
]
```

```text
MAPPING AUDIT — Metformin (fresh conversion)
Source heading / chunk                    → Section code
----------------------------------------- ------------------
"METFORMIN HYDROCHLORIDE"                 → name, subclass
Pharmacology / Mechanism of Action        → evid
Indications / Therapeutic indications     → ind
Dosage and Administration                 → dose
Contraindications                         → contra
Precautions / Special Populations         → spec
Adverse Effects                           → risk
Drug Interactions                         → inter
Monitoring / Laboratory                   → mon
Patient Counselling                       → pearl
How Supplied / PBS listing                → form
References / PI version                   → src

PLACEHOLDERS USED: none
SECTIONS OMITTED: sel, comp (source has no comparative or best-use content)

[No MERGE AUDIT block — clean conversion, no baseline to audit against]
```

To apply the result, POST the new entry (or PUT to id=17 to replace the stub
in-place):

```bash
# Replace in-place (keeps the same id)
curl -X PUT http://localhost:8080/api/drugs/17 \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ADMIN_API_KEY" \
  -d @metformin.json

# Or create a fresh record (use POST, then delete the old stub)
curl -X POST http://localhost:8080/api/drugs \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $ADMIN_API_KEY" \
  -d @metformin.json
```

**Key differences from a merge run:**

| | Merge run | Fresh conversion |
| --- | --- | --- |
| BASELINE LOADED line | Present — shows existing entry | Skipped (user override) |
| BASELINE output line | Not printed | `BASELINE: none — clean conversion` |
| JSON source | Best of both sources | Incoming source only |
| MAPPING AUDIT | Present | Present |
| MERGE AUDIT | Present (all 15 sections) | **Absent** |
| curl command | PUT to existing id | PUT to existing id, or POST |

---

## 9. Where the contracts live (for future maintainers)

- **Server-side input contract** — Zod schema in
  `artifacts/api-server/src/drug-schema.ts` (`drugCreateSchema`,
  `drugUpdateSchema`, `statSchema`, `sectionSchema`, `quickSchema`).
  Imported by both `src/routes/drugs.ts` (API validation) and
  `scripts/src/validate-drug-json.ts` (offline pre-flight check).
- **Renderer-side contract** — `artifacts/api-server/static/drug-guide.js`:
  - `SEC_CLS` and `SEC_NAV_LABELS` — the 15 section type codes.
  - `SCHEDULE_DESCRIPTIONS` — the `UNSCHEDULED` / S2–S10 enum.
  - Palette constants `C_*` near line 540.
  - `renderRisk`, `formatDose`, `indTagsHTML`, `applyPatientContext` — the
    severity-pill, dose-pill, indication-tag, and patient-context highlight
    logic.
- **The full worked example** — Part 5 of `drug-data-converter-prompt.txt`.

If the renderer ever changes its contract (new section code, new severity
word, new schedule, new accent), update both this file and the prompt in
lockstep, then re-run the buprenorphine worked example end-to-end as the
acceptance test.
