/** Channel boilerplate lines that YouTube descriptions carry on almost every
 *  upload: membership playlist / join links such as
 *  「會員專享影片：https://…」 or 「加入會員：https://…」. They say nothing
 *  about the case, so the drawer drops them. Only whole lines made of a
 *  membership label plus a URL match; other links (e.g. 「上集：https://…」)
 *  are kept. */
const BOILERPLATE_LINE =
  /^\s*(?:會員影片列表|會員專享影片|会员专享影片|會員影片|加入會員)\s*[:：]?\s*https?:\/\/\S+\s*$/;

/** The case description without channel boilerplate lines, or "" if
 *  nothing else is left. */
export function cleanDescription(description: string | undefined): string {
  if (!description) return "";
  return description
    .split("\n")
    .filter((line) => !BOILERPLATE_LINE.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
