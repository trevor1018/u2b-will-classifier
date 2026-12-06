/** Issue reporting goes to a Google Form. Its URL and the ids of the fields
 *  we prefill come from build-time env vars (see README「問題回報表單」);
 *  with no form URL configured every report entry is hidden. */

export interface IssueFormConfig {
  /** The form's viewform URL, e.g. https://docs.google.com/forms/d/e/<id>/viewform */
  formUrl: string;
  /** Numeric ids of the fields the per-case link prefills ("" = skip it). */
  entryCaseId: string;
  entryCaseName: string;
  entryCaseUrl: string;
}

export interface IssueCase {
  id: string;
  caseName: string;
  url: string;
}

// Optional chaining keeps this module importable outside Vite (unit tests),
// where import.meta.env does not exist.
const env = import.meta.env;

export const issueFormConfig: IssueFormConfig = {
  formUrl: (env?.VITE_ISSUE_FORM_URL ?? "").trim(),
  entryCaseId: (env?.VITE_ISSUE_FORM_ENTRY_CASE_ID ?? "").trim(),
  entryCaseName: (env?.VITE_ISSUE_FORM_ENTRY_CASE_NAME ?? "").trim(),
  entryCaseUrl: (env?.VITE_ISSUE_FORM_ENTRY_CASE_URL ?? "").trim(),
};

/** The plain form link, or null when no form is configured. */
export function issueFormUrl(config: IssueFormConfig = issueFormConfig): string | null {
  return config.formUrl || null;
}

/** The form link prefilled with one case's identity, or null when no form is
 *  configured. Fields whose entry id is unset are left out. */
export function caseIssueFormUrl(
  c: IssueCase,
  config: IssueFormConfig = issueFormConfig,
): string | null {
  if (!config.formUrl) return null;
  const fields: [string, string][] = [
    [config.entryCaseId, c.id],
    [config.entryCaseName, c.caseName],
    [config.entryCaseUrl, c.url],
  ];
  const params = fields
    .filter(([entry]) => entry)
    .map(([entry, value]) => `entry.${entry}=${encodeURIComponent(value)}`);
  if (params.length === 0) return config.formUrl;
  const sep = config.formUrl.includes("?") ? "&" : "?";
  return `${config.formUrl}${sep}usp=pp_url&${params.join("&")}`;
}
