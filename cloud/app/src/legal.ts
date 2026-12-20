/**
 * /privacy and /terms (decision 89): the text Zach approved on 2026-12-20, kept as
 * markdown and rendered here. Only what the two documents use is understood: `###`
 * headings, a table of `|` rows whose first row is the header, `- ` lists, `**bold**`,
 * and the contact address, which becomes a mail link. Change the words here; the
 * renderer escapes everything first.
 */

export const PRIVACY_MD = `Effective 20 December 2026. Hashigo keeps only what it needs to sign you in and sync your study, never sells it, and deletes it when you ask.
### Who runs Hashigo
Hashigo is run by Zachariah Prajeeyachat, an individual in Japan. Contact: titan.zp4@gmail.com.
### What we collect and why
| Data | Why | Where it is kept |
| Google account email and a hashed account id | To sign you in and keep your data separate from other users | Cloudflare (Workers KV) |
| Your cards, decks, templates, review history and settings | To sync your study between your devices | Your device, and Cloudflare (Workers KV) |
| A sign-in cookie | To keep you signed in (up to about 13 months, or until you sign out) | Your browser |
| Daily usage counts | To apply generation limits | Cloudflare (Workers KV) |
We do not use advertising, analytics trackers or third-party cookies.
### Services that process your data
Some features send card text to other companies to make content for you:
- **Anthropic** (Claude) and **Google** (Gemini) write example sentences, translations and emoji lines from the words on your cards.
- **Google Cloud Text-to-Speech** makes audio from card text.
- **Google Cloud Run** runs the pitch-accent service, which reads card text to work out readings and accent.
- **Cloudflare** hosts the app and stores synced data.
- **Google** handles sign-in.
Only card text is sent for generation, never your email. Generated content is cached and may be reused for other users who study the same word.
### Data stored outside Japan
These services may store or process data in the United States and other countries. Under Japan's Act on the Protection of Personal Information (APPI), you are told this so you can decide whether to use Hashigo. Each provider runs its own security measures; see their privacy policies.
### How long we keep it
We keep your data while your account exists. When you delete your account, your synced data and account record are removed from our storage within 30 days. Cached generations keyed by word, which contain no personal data, may remain.
### Your rights
You can ask to see, correct, export or delete your data, and to stop using Hashigo at any time. Use "delete my account" in Settings, the export button in the app, or write to titan.zp4@gmail.com. We answer within 30 days.
### Children
Hashigo is not meant for children under 13.
### Changes
If this policy changes in a way that matters, we say so in the app before it takes effect.`;

export const TERMS_MD = `Effective 20 December 2026. Hashigo is a free beta, offered as is; your cards stay yours, and either of us can end your account at any time.
### The service
Hashigo is a spaced-repetition app for learning Japanese. During the beta it is free, features may change or break, and it may be paused or ended. If we end the beta, we give at least 30 days' notice in the app so you can export your data.
### Your account
You sign in with Google. Keep your Google account secure; anything done in Hashigo while signed in as you counts as you. One person per account.
### Your content
Cards, notes and recordings you add stay yours. You give Hashigo permission to store, sync and process them only to run the service for you, including sending card text to the services named in the privacy policy. Don't add content you have no right to use.
### Generated content
Example sentences, translations, audio and accent marks are made automatically and can be wrong. Check anything important against a dictionary or a teacher. Generated content for a common word may be shared with other users.
### Fair use and limits
Each account has a daily limit on generated content, and the whole service has one too. Don't try to get around limits, for example with several accounts, and don't use automated scripts against the service, attack it, or use it to harm others. We may suspend accounts that do.
### Open source
Hashigo's code is published under the GNU Affero General Public License v3.0 (AGPL-3.0). These terms cover the hosted service at hashigo.titan-zp4.workers.dev, not your rights under that licence.
### No warranty, limited liability
The service is provided as is, without warranties. To the extent the law allows, the operator is not liable for lost data, lost study progress or indirect damages. Export a backup from time to time. Nothing here limits rights you have under Japan's Consumer Contract Act.
### Ending your account
You can delete your account at any time in Settings. We may close an account that breaks these terms, telling you why where we can.
### Changes and law
We announce changes in the app before they take effect; using Hashigo after that means you accept them. These terms are governed by the laws of Japan, and the Tokyo District Court has jurisdiction over disputes.
Contact: titan.zp4@gmail.com`;

const CONTACT = "titan.zp4@gmail.com";

function escape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function inline(text: string): string {
  return escape(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .split(CONTACT)
    .join(`<a href="mailto:${CONTACT}">${CONTACT}</a>`);
}

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());

/** The markdown above as HTML. The first paragraph is the lead, under the title. */
export function renderLegal(markdown: string): string {
  const out: string[] = [];
  const lines = markdown.split(/\r?\n/);
  let first = true;
  for (let i = 0; i < lines.length; i += 1) {
    const line = (lines[i] as string).trim();
    if (line === "") continue;
    if (line.startsWith("### ")) {
      out.push(`<h2>${inline(line.slice(4))}</h2>`);
    } else if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] as string).trim().startsWith("|")) rows.push(cells(lines[i++] as string));
      i -= 1;
      const [head, ...body] = rows as [string[], ...string[][]];
      out.push(
        `<table><thead><tr>${head.map((h) => `<th scope="col">${inline(h)}</th>`).join("")}</tr></thead><tbody>` +
          body
            .map((row) => `<tr>${row.map((c, k) => `<td data-label="${escape(head[k] ?? "")}">${inline(c)}</td>`).join("")}</tr>`)
            .join("") +
          `</tbody></table>`,
      );
    } else if (line.startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && (lines[i] as string).trim().startsWith("- ")) items.push((lines[i++] as string).trim().slice(2));
      i -= 1;
      out.push(`<ul>${items.map((item) => `<li>${inline(item)}</li>`).join("")}</ul>`);
    } else {
      out.push(`<p${first ? ' class="lead"' : ""}>${inline(line)}</p>`);
    }
    first = false;
  }
  return out.join("\n");
}

/** A whole page, in the sign-in page's colours and type, readable from 320px up. */
export function legalPage(path: "/privacy" | "/terms"): string {
  const privacy = path === "/privacy";
  const title = privacy ? "Privacy policy" : "Terms of use";
  const other = privacy ? `<a href="/terms">Terms of use</a>` : `<a href="/privacy">Privacy policy</a>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · hashigo</title>
<style>
  :root { color-scheme: light dark; --ink:#3a3a3a; --strong:#262626; --ink2:#686868; --canvas:#f2f2f2; --sunk:#ebebeb; --card:#fcfcfc; --line:#d6d6d6; --accent:#1f5fe0; }
  @media (prefers-color-scheme: dark) { :root { --ink:#e8e8e8; --strong:#ffffff; --ink2:#adadad; --canvas:#262626; --sunk:#3d3d3d; --card:#323232; --line:#4a4a4a; --accent:#5b8cff; } }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--canvas); color:var(--ink); display:flex; justify-content:center;
         font: 16px/1.6 "Hanken Grotesk", "Noto Sans JP", system-ui, sans-serif; }
  main { width:min(42rem, 100%); padding:48px 24px 64px; }
  .back { display:inline-block; margin-bottom:32px; color:var(--ink2); font-weight:600; text-decoration:none; }
  h1 { margin:0 0 12px; font-size:32px; line-height:1.15; font-weight:800; letter-spacing:-0.02em; color:var(--strong); }
  h2 { margin:32px 0 8px; font-size:19px; line-height:1.3; font-weight:700; color:var(--strong); }
  p, li { margin:0 0 12px; }
  .lead { font-size:17px; color:var(--ink2); }
  ul { padding-left:20px; margin:0 0 12px; }
  a { color:var(--accent); overflow-wrap:anywhere; }
  table { width:100%; border-collapse:collapse; margin:8px 0 16px; font-size:15px; }
  th, td { text-align:left; vertical-align:top; padding:10px 8px; border-bottom:1px solid var(--line); }
  th { color:var(--ink2); font-weight:600; }
  footer { margin-top:40px; padding-top:16px; border-top:1px solid var(--line); color:var(--ink2); font-size:15px; }
  :focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  /* A phone: each row becomes a small block, each cell labelled by its column. */
  @media (max-width: 560px) {
    thead { display:none; }
    table, tbody, tr, td { display:block; width:100%; }
    tr { padding:12px 0; border-bottom:1px solid var(--line); }
    td { border:0; padding:2px 0; }
    td::before { content: attr(data-label); display:block; color:var(--ink2); font-size:13px; font-weight:600; }
    td + td { margin-top:6px; }
  }
</style></head>
<body><main>
  <a class="back" href="/">← hashigo</a>
  <h1>${title}</h1>
  ${renderLegal(privacy ? PRIVACY_MD : TERMS_MD)}
  <footer>${other}</footer>
</main></body></html>`;
}
