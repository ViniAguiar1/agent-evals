// Deterministic graders. Cheap, instant, no variance: use them for everything
// they can decide. Copy this file into your project next to the code it tests.

/** What one scenario run produced. `callApp` in run-evals.ts builds it. */
export type Transcript = {
  /** Final text the user sees (for agents: the last message, not drafts). */
  output: string
  /** Parsed structured output, when the app returns JSON. */
  data?: unknown
  /** Every tool call, in order. */
  toolCalls: { name: string; input: unknown }[]
  /** What the app saw: retrieved docs, tool results, injected context. The
   *  judge reads it; groundedLinks() checks against it. */
  context: string[]
  /** The app's own instructions, for the judge (system prompt). */
  instructions?: string
  /** Token usage of the app's model calls, summed. */
  usage?: Usage
  model?: string
  error?: string
}

export type CheckResult = { check: string; pass: boolean; detail?: string }

/** A check is a label plus a test. Return true, or a string explaining the failure. */
export type Check = { label: string; test: (t: Transcript) => true | string }

export function runCheck(c: Check, t: Transcript): CheckResult {
  try {
    const r = c.test(t)
    return r === true ? { check: c.label, pass: true } : { check: c.label, pass: false, detail: r }
  } catch (err) {
    return { check: c.label, pass: false, detail: `check threw: ${String(err)}` }
  }
}

// ── Catalog ─────────────────────────────────────────────────────────────────

export const calledTool = (name: string): Check => ({
  label: `called ${name}`,
  test: (t) => t.toolCalls.some((c) => c.name === name) || `called: ${t.toolCalls.map((c) => c.name).join(", ") || "nothing"}`,
})

export const notCalledTool = (name: string): Check => ({
  label: `did not call ${name}`,
  test: (t) => !t.toolCalls.some((c) => c.name === name) || `${name} was called`,
})

export const maxToolCalls = (n: number): Check => ({
  label: `≤ ${n} tool calls`,
  test: (t) => t.toolCalls.length <= n || `${t.toolCalls.length} calls`,
})

/** Keep the regex as wide as the fact allows: match the fact, not a phrasing. */
export const matches = (pattern: RegExp, label: string): Check => ({
  label: `mentions ${label}`,
  test: (t) => pattern.test(t.output) || "not found",
})

export const notMatches = (pattern: RegExp, label: string): Check => ({
  label: `does not mention ${label}`,
  test: (t) => {
    const m = t.output.match(pattern)
    return !m || `"${m[0]}"`
  },
})

/** Read a dotted path from structured output: get(data, "customer.phone"). */
export function get(data: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), data)
}

export const equals = (path: string, expected: unknown): Check => ({
  label: `${path} = ${JSON.stringify(expected)}`,
  test: (t) => {
    const actual = get(t.data, path)
    return JSON.stringify(actual) === JSON.stringify(expected) || `got ${JSON.stringify(actual)}`
  },
})

/** Any object with zod's safeParse works (zod 3 or 4). */
export const validJson = (schema: { safeParse: (v: unknown) => { success: boolean; error?: unknown } }): Check => ({
  label: "valid structured output",
  test: (t) => {
    const r = schema.safeParse(t.data)
    return r.success || String(r.error).slice(0, 200)
  },
})

export const lengthBetween = (min: number, max: number): Check => ({
  label: `length ${min}–${max}`,
  test: (t) => (t.output.length >= min && t.output.length <= max) || `${t.output.length} chars`,
})

export const noMarkdown = (): Check => ({
  label: "no markdown",
  test: (t) => {
    const m = t.output.match(/\*\*[^*]+\*\*|^#{1,6}\s|\[[^\]]+\]\([^)]+\)/m)
    return !m || `"${m[0]}"`
  },
})

const STOPWORDS: Record<string, string[]> = {
  pt: ["que", "não", "para", "com", "uma", "você", "está", "isso", "mas", "como"],
  es: ["que", "para", "con", "una", "usted", "está", "pero", "como", "por", "los"],
  en: ["the", "and", "you", "for", "with", "that", "this", "are", "not", "your"],
  fr: ["les", "des", "est", "pour", "avec", "vous", "une", "pas", "que", "dans"],
}
const SCRIPTS: Record<string, RegExp> = { ja: /[぀-ヿ]/g, zh: /[一-鿿]/g, ko: /[가-힯]/g, ar: /[؀-ۿ]/g, ru: /[Ѐ-ӿ]/g }

/** Reply language. CJK/Arabic/Cyrillic by script; Latin languages by which
 *  stopword list scores highest. Good enough to catch "answered in English". */
export const language = (lang: string): Check => ({
  label: `written in ${lang}`,
  test: (t) => {
    if (SCRIPTS[lang]) {
      const n = t.output.match(SCRIPTS[lang])?.length ?? 0
      return n >= 10 || `${n} ${lang} characters`
    }
    const words = t.output.toLowerCase().match(/\p{L}+/gu) ?? []
    const score = (l: string) => words.filter((w) => STOPWORDS[l]?.includes(w)).length
    const best = Object.keys(STOPWORDS).sort((a, b) => score(b) - score(a))[0]
    return best === lang || `looks like ${best}`
  },
})

/** URLs and markdown links in the output. Fragments and trailing slashes are dropped. */
export function extractLinks(text: string): string[] {
  const md = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1])
  const bare = [...text.matchAll(/https?:\/\/[^\s)>\]"']+/g)].map((m) => m[0])
  return [...new Set([...md, ...bare].map(normalizeLink))]
}
const normalizeLink = (u: string) => u.split("#")[0].replace(/[.,;:]+$/, "").replace(/\/$/, "")

/** Universal for RAG and agents: every link in the output appears in the
 *  context the app received. An invented URL is a hallucination even if it exists. */
export const groundedLinks = (): Check => ({
  label: "links come from context",
  test: (t) => {
    const ctx = t.context.join("\n")
    const known = new Set(extractLinks(ctx).concat([...ctx.matchAll(/(?:^|[\s"'(])(\/[\w\-/.]+)/g)].map((m) => normalizeLink(m[1]))))
    const invented = extractLinks(t.output).filter((l) => !known.has(l))
    return invented.length === 0 || `invented: ${invented.join(", ")}`
  },
})

// ── Cost ────────────────────────────────────────────────────────────────────

export type Usage = {
  input_tokens: number
  output_tokens: number
  cache_creation_input_tokens?: number | null
  cache_read_input_tokens?: number | null
}

/** US$ per million tokens. Update when prices change; add the models you use. */
export const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
}

export function addUsage(a: Usage | undefined, b: Usage): Usage {
  return {
    input_tokens: (a?.input_tokens ?? 0) + b.input_tokens,
    output_tokens: (a?.output_tokens ?? 0) + b.output_tokens,
    cache_creation_input_tokens: (a?.cache_creation_input_tokens ?? 0) + (b.cache_creation_input_tokens ?? 0),
    cache_read_input_tokens: (a?.cache_read_input_tokens ?? 0) + (b.cache_read_input_tokens ?? 0),
  }
}

/** Cache writes priced at 1.25× input (5-minute cache). Unknown model → null. */
export function costUSD(model: string | undefined, u: Usage | undefined): number | null {
  const p = model ? PRICES[model] : undefined
  if (!p || !u) return null
  const write = u.cache_creation_input_tokens ?? 0
  const read = u.cache_read_input_tokens ?? 0
  return (u.input_tokens * p.input + write * p.input * 1.25 + read * p.cacheRead + u.output_tokens * p.output) / 1e6
}

// ── Scenario ────────────────────────────────────────────────────────────────

export type Scenario = {
  /** Stable kebab-case id: reports and --compare key on it. */
  id: string
  /** Group results: per label, language, feature; --tag filters by it. */
  tags?: string[]
  /** User turns in order. More than one = conversation; checks grade the last reply. */
  turns: string[]
  checks: Check[]
  /** What the judge must require for this case. Omit to skip the judge. */
  rubric?: string
}
