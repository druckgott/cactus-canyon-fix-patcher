// License texts come hard-wrapped at about 80 characters; in a wide dialog they read better as flowing paragraphs.
// Lines of one paragraph are joined. Kept apart: blank lines, list items, numbered points, copyright lines, indented
// code, headings in capitals, and everything between a pair of rules (the package headers of the list).
const RULE = /^\s*[=\-_*]{3,}\s*$/;
const COPYRIGHT = /^\s*(Copyright\b|COPYRIGHT\b|\(c\)|©)/;
const OWN_LINE = /^(\s*([-*•]\s|\(?[0-9a-z]{1,3}[.)]\s)|\s{4,})/i;

export function reflow(text: string): string {
  const out: string[] = [];
  let header = false;
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const prev = out.at(-1);
    if (RULE.test(line)) {
      header = !header;
      out.push(line);
      continue;
    }
    const join =
      !header &&
      line.trim() !== '' &&
      !OWN_LINE.test(line) &&
      !COPYRIGHT.test(line) &&
      prev !== undefined &&
      prev.trim() !== '' &&
      !RULE.test(prev) &&
      !COPYRIGHT.test(prev) &&
      !/^\s{4,}/.test(prev) &&
      /[a-z]/.test(prev); // a line without lower case is a heading
    if (join) out[out.length - 1] = `${prev} ${line.trim()}`;
    else out.push(line);
  }
  return out.join('\n');
}
