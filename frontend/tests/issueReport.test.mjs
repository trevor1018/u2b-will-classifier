// Unit tests for the Google Form link builder: `npm test` (Node's built-in
// runner; Node strips the TypeScript types when importing the module).
import { test } from "node:test";
import assert from "node:assert/strict";
import { caseIssueFormUrl, issueFormConfig, issueFormUrl } from "../src/lib/issueReport.ts";

const FORM = "https://docs.google.com/forms/d/e/FAKE_FORM_ID/viewform";
const config = {
  formUrl: FORM,
  entryCaseId: "111",
  entryCaseName: "222",
  entryCaseUrl: "333",
};
const kase = {
  id: "aB3-_xYz9Q0",
  caseName: "台北 隨機殺人案 & 後續",
  url: "https://www.youtube.com/watch?v=aB3-_xYz9Q0",
};

test("prefills case id, name and url with encoded values", () => {
  const link = caseIssueFormUrl(kase, config);
  assert.equal(
    link,
    `${FORM}?usp=pp_url` +
      "&entry.111=aB3-_xYz9Q0" +
      "&entry.222=%E5%8F%B0%E5%8C%97%20%E9%9A%A8%E6%A9%9F%E6%AE%BA%E4%BA%BA%E6%A1%88%20%26%20%E5%BE%8C%E7%BA%8C" +
      "&entry.333=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DaB3-_xYz9Q0",
  );
});

test("values round-trip through URLSearchParams unchanged", () => {
  const params = new URL(caseIssueFormUrl(kase, config)).searchParams;
  assert.equal(params.get("usp"), "pp_url");
  assert.equal(params.get("entry.111"), kase.id);
  assert.equal(params.get("entry.222"), kase.caseName);
  assert.equal(params.get("entry.333"), kase.url);
  assert.deepEqual([...params.keys()], ["usp", "entry.111", "entry.222", "entry.333"]);
});

test("returns null when no form URL is configured", () => {
  const empty = { ...config, formUrl: "" };
  assert.equal(issueFormUrl(empty), null);
  assert.equal(caseIssueFormUrl(kase, empty), null);
});

test("defaults to the env config, which is empty outside a Vite build", () => {
  assert.deepEqual(issueFormConfig, {
    formUrl: "",
    entryCaseId: "",
    entryCaseName: "",
    entryCaseUrl: "",
  });
  assert.equal(issueFormUrl(), null);
  assert.equal(caseIssueFormUrl(kase), null);
});

test("skips fields whose entry id is unset", () => {
  const link = caseIssueFormUrl(kase, { ...config, entryCaseName: "", entryCaseUrl: "" });
  assert.equal(link, `${FORM}?usp=pp_url&entry.111=aB3-_xYz9Q0`);
});

test("falls back to the plain form link when no entry ids are set", () => {
  const bare = { formUrl: FORM, entryCaseId: "", entryCaseName: "", entryCaseUrl: "" };
  assert.equal(caseIssueFormUrl(kase, bare), FORM);
  assert.equal(issueFormUrl(bare), FORM);
});

test("appends with & when the form URL already has a query", () => {
  const link = caseIssueFormUrl(kase, { ...config, formUrl: `${FORM}?hl=zh-TW` });
  assert.ok(link.startsWith(`${FORM}?hl=zh-TW&usp=pp_url&entry.111=`));
});
