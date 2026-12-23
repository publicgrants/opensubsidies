import { CONTACT, LICENSE, MAX_ROWS, SITE } from "./config";
import { parametersOf } from "./openapi";
import { QUESTIONS } from "./questions";

/** The documentation, written once as Markdown. The HTML page is made from it. */
export function docsMarkdown(): string {
  const questions = QUESTIONS.map((q) => {
    const parameters = parametersOf(q.input).map(({ name, required, schema }) => {
      const facts = [
        required && "required",
        Array.isArray(schema.enum) && `one of ${schema.enum.join(", ")}`,
        schema.default !== undefined && `default ${schema.default}`,
      ].filter(Boolean);
      return `- \`${name}\`${facts.length ? ` (${facts.join("; ")})` : ""}: ${schema.description}`;
    });
    return [
      `### ${q.title}`,
      `\`GET ${q.path}\` or the MCP tool \`${q.tool}\``,
      q.description,
      ...(parameters.length ? [parameters.join("\n")] : []),
      `Returns: ${q.returns}`,
      `Example: \`${SITE}${q.example}\``,
    ].join("\n\n");
  });

  return `# Who Got Grants: API and MCP server

Public grants from official registers: calls that are open, and who has received money. Read-only and open to everyone. You need no key and no account.

- API: \`${SITE}/api/v1\`
- MCP server: \`${SITE}/mcp\`
- OpenAPI description: ${SITE}/openapi.json
- This page as Markdown: ${SITE}/api.md

## Connect an AI assistant

The MCP server uses streamable HTTP and needs no login.

- Claude: open Settings, Connectors, Add custom connector, and enter \`${SITE}/mcp\`.
- Claude Code: \`claude mcp add --transport http whogotgrants ${SITE}/mcp\`
- Other assistants: add \`${SITE}/mcp\` as a remote MCP server.

Then ask, for example:

- Which EU calls about battery recycling are open now, and when do they close?
- What grants has Equinor received, and from whom?
- Which organizations in Norway have received the largest awards since 2024?
- Which companies have received the most public money in total?

## Questions you can ask

${questions.join("\n\n")}

## Read the answers

Every answer is JSON with \`data\`, and where they apply \`paging\` and \`notes\`. The notes say what the figures cover, so read them before you compare numbers. Every answer also has \`attribution\` with our license and credit.

- \`amount\` is in the original currency. \`amount_eur\` is the same in euro, at the European Central Bank's average rate for the year of the award.
- Grants and awards with the same \`scheme_code\` belong to the same call or programme.
- \`country\` is whose money it is. The recipient's own country is in \`recipient.country\`.
- Dates are written YYYY-MM-DD, or YYYY when the source gives only a year.
- Grants to private persons are left out.
- An error has \`error.code\` and \`error.message\`. The message says what to change.

## Limits

- 60 calls a minute from one address. Above that the answer is 429 with \`Retry-After\`.
- A search returns at most ${MAX_ROWS} rows in all. Add filters to reach the rest.
- Answers may be kept for five minutes.

## License and credit

Our collection is free to use, also commercially, under [${LICENSE.name}](${LICENSE.url}). Credit us and link to the site where you use it:

\`<a href="${SITE}">Data: Who Got Grants</a>, <a href="${LICENSE.url}">${LICENSE.name}</a>\`

The records come from official sources that have their own terms. Each record names its source and the source's license. Where no license is shown, the source has published no reuse terms that we know of, so check with it before you republish its records.

Questions or errors: ${CONTACT}
`;
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Code first, so nothing inside it is read as a link. */
const inline = (text: string) =>
  text
    .split(/(`[^`]+`)/)
    .map((part) =>
      part.startsWith("`")
        ? `<code>${escape(part.slice(1, -1))}</code>`
        : escape(part).replace(
            /\[([^\]]+)\]\((https:[^)]+)\)|https:\/\/[^\s<]+/g,
            (match, label?: string, url?: string) => `<a href="${url ?? match}">${label ?? match}</a>`,
          ),
    )
    .join("");

/** Only the Markdown used above: headings, lists and paragraphs. */
function toHtml(markdown: string): string {
  return markdown
    .trim()
    .split(/\n\n+/)
    .map((block) => {
      const heading = /^(#{1,3}) (.+)$/.exec(block);
      if (heading) {
        const [, marks, title] = heading as unknown as [string, string, string];
        const id = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        return `<h${marks.length} id="${id}">${inline(title)}</h${marks.length}>`;
      }
      if (block.startsWith("- ")) return `<ul>${block.split("\n").map((line) => `<li>${inline(line.slice(2))}</li>`).join("")}</ul>`;
      return `<p>${inline(block)}</p>`;
    })
    .join("\n");
}

export const docsHtml = () => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Who Got Grants API and MCP server</title>
<meta name="description" content="Open API and MCP server for public grants: open calls, and who has received money. No key needed.">
<link rel="canonical" href="${SITE}/api">
<link rel="alternate" type="text/markdown" href="${SITE}/api.md">
<link rel="service-desc" type="application/json" href="${SITE}/openapi.json">
<link rel="license" href="${LICENSE.url}">
<style>
:root { color-scheme: light dark; }
body { font: 1rem/1.6 system-ui, sans-serif; max-width: 46rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
h1, h2, h3 { line-height: 1.25; }
h2 { margin-top: 3rem; }
h3 { margin-top: 2.25rem; }
code { font: .9em ui-monospace, monospace; background: color-mix(in srgb, currentColor 8%, transparent); padding: .1em .3em; border-radius: 3px; overflow-wrap: anywhere; }
li { margin: .3rem 0; }
a { overflow-wrap: anywhere; }
</style>
</head>
<body>
<main>
${toHtml(docsMarkdown())}
</main>
</body>
</html>
`;
