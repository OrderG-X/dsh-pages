<div align="center">

![dsh-pages — the model turns an answer into a page, embedded right in the chat and ready to use](assets/hero.svg)

<p>
  <a href="https://github.com/OrderG-X/dsh-pages/releases"><img src="https://img.shields.io/github/v/release/OrderG-X/dsh-pages?label=release&color=4D6BFE" alt="release" /></a>
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT" />
  <a href="https://github.com/awesome-dsh-plugin/awesome-dsh-plugin"><img src="https://img.shields.io/badge/DSH-plugin-4D6BFE" alt="DSH plugin" /></a>
</p>

<p>
  <a href="README.md">简体中文</a> ·
  <a href="README.en.md"><b>English</b></a>
</p>

</div>

![Ask → the model writes a page → the page sits under the reply, clickable → open the full page on the right → ticks sync live on both sides → follows light mode](assets/demo.gif)

Let the model in DSH (DeepSeek Harness) turn an answer into a web page: comparisons, checklists, charts, calculators, quizzes... The page is **embedded right under the reply** and works as is. It follows DSH's light/dark theme, and whatever you filled in is still there when you reopen it. Every edit is saved as a new version, and old ones stay one click away. The right sidebar shows the full page, and one click exports PNG / PDF / HTML. Buttons on a page can also hand the click back to the AI (built into the quiz, checklist and compare templates; for a hand-written page add `data-dsh-action`), and with Design Studio installed the sidebar gains a "Refine in Design Studio" button that hands the whole page to [dsh-design-studio](https://github.com/OrderG-X/dsh-design-studio).

Common page types (reports, comparisons, checklists, dashboards, timelines, flashcards, quizzes, flowcharts, mind maps, roadmaps) have **ready-made templates**: the model writes only the content, and the plugin handles layout and interaction. It is fast, saves tokens and doesn't break. The model writes a full web page only when no template fits.

> **In one line:** a DeepSeek Harness (DSH) plugin. The model uses `show_page` to turn an answer into a page that shows right in the chat and is interactive. The 10 common templates need content only. Pages follow light/dark, have versions, are checked automatically after saving, and can be exported. Buttons on a page can hand the action back to the AI, and the whole page can be handed to Design Studio for refinement.
>
> **Use it for:** "Make that into a page", "Build me a mortgage calculator", "Compare these three phones" — whenever a page is clearer than a paragraph of text.
>
> **Install:** on the DSH Plugins page, click Add plugin and enter `@orderg-x/dsh-pages` (an npm package; if npm can't be reached it switches to a mirror in China automatically), then restart DSH. Preserves the previous DSH 0.1 / 0.2 / 0.3 version ranges and admits the entire DSH 0.4.x series (including prereleases) under DSH’s own version check, but not 0.5 or its prereleases. The 0.3.0-rc.4, rc.5 and 0.4.0-alpha.1 Web profiles were tested on macOS, Windows and Linux for page generation, sidebar, version switching, state synchronization and HTML / PNG exports. Later admitted versions require ongoing regression testing. Ordinary npm peer dependency resolution may differ from DSH’s prerelease-inclusive check for later patch prereleases (e.g. 0.4.1-alpha.1).

## Install

On the DSH Plugins page, click Add plugin and enter the package name:

```
@orderg-x/dsh-pages
```

This is an npm package. When you install by package name and DSH can't reach the official npm registry, it switches to a mirror in China (npmmirror) automatically, without going through GitHub. You can also enter the release package URL `https://github.com/OrderG-X/dsh-pages/releases/latest/download/dsh-pages.tgz`, but then GitHub must be reachable.

**Restart DSH** after installing (the client code is bundled when DSH starts, so the pages won't show up until you restart). The plugin appears as "Pages" on the DSH Plugins page.

**Updating:** on DSH 0.2.2 or later, open it on the Plugins page and click "Update to …". On older DSH, uninstall it and add it again as above. A new version can be installed about a day after release, because the pnpm that DSH uses skips brand-new versions by default. To get it right away, uninstall it and add the release tarball instead (a tarball install can't use Update later).

For development you can link a local directory: enter this repo's absolute path in Add plugin. It installs as `link:`, and code changes also need a restart.

## What it looks like

1. **While writing:** a skeleton card appears in the tool group: "Writing the page… 12.0 KB written".
2. **When done:** the page is embedded right under the reply, already at the height of its content (measured during the check, so it doesn't jump). If it is too tall it starts collapsed; click "Expand" to see all of it. For long reports the model can choose to show just a thumbnail card.
3. **Right sidebar:** click "Open on the right" to see the full page. At the top you can flip between versions (‹ v2 / 3 ›), export, and refresh. With Design Studio installed there is also "Refine in Design Studio". "‹ All pages" lists every page you've made, with thumbnails. The "+" in the right sidebar also has a "My pages" entry.
4. **Edit again:** say "make the title bigger", and the model calls the tool again with the `page_id`, saving v2. In the chat, earlier turns still show v1 and new turns show v2.
5. **My pages:** with many pages you can search by title. To remove one, click "×" then "Delete?", and the whole page moves to the trash (`~/.dsh/dsh-pages/trash/`; move it back into `pages/` to restore it).
6. **On your phone** (with [dsh-mobile](https://github.com/OrderG-X/dsh-mobile)): pages are still embedded in the chat, and the title bar buttons shorten automatically. "Open on the right" fills the whole screen.

## Templates

![Eight templates: report, compare, checklist, dashboard, timeline, flashcards, quiz, flow](assets/templates.jpg)

![Mind map and the two roadmap styles: top-down research route and time-based swimlanes](assets/diagrams.jpg)

The model passes `template` and `data` (content only), and the plugin lays out the page: colors, light/dark, phone layout, interaction and saving are all built in. This is much faster than having the model write a whole web page from scratch, and it doesn't break. If `data` is wrong, the tool says exactly what is wrong, and the model fixes it.

All templates share one design: a short blue line and a small category label above the title; big numbers as the stars; a single accent color (DeepSeek blue), with green, red and amber meaning only good, bad and watch out; panels are white with a thin border, and lists are separated by thin lines. Chart colors are picked in an order that stays distinguishable for color-blind users.

When a template doesn't fit and the model writes a full HTML page itself (calculators, small games, unusual layouts), the same design is applied on save: headings, body text, tables, buttons and inputs look like this without any styling of their own, and ready-made color variables and classes for headers, panels, big numbers, inputs and switches are available (the tool description lists them for the model). This stylesheet lives in a CSS `@layer`, so the page's own styles always win and nothing gets broken.

| Template | Good for | What you can do on the page |
| --- | --- | --- |
| `report` | Reviews, research, summaries | Summary, metric cards, sections (text / list / table / callout), sources |
| `compare` | Choosing a phone or a plan | Switch between cards and table, "Differences only", best value marked automatically (higher or lower is better), recommended item highlighted |
| `checklist` | To-dos, trips, moving | Ticks saved automatically, progress bar, "Hide done", reset |
| `dashboard` | Weekly reports, sales, traffic | Metric cards with up/down change, bar / line / donut charts (drawn by the plugin, no external library), hover to see values |
| `timeline` | Plans, history, progress | Done / in progress / not started |
| `flashcards` | Vocabulary, concepts | Click a card to flip it, "Got it" counter, show only the ones you haven't got, shuffle |
| `quiz` | Self-tests, making questions | Click to see right or wrong, with explanation and score, retry |
| `flow` | Approvals, step-by-step procedures | Layers laid out automatically, branches, cross-layer and backward connectors routed around each other |
| `mindmap` | Sorting out ideas, reading notes, knowledge structure | Center in the middle with branches to both sides; falls back to one side, then to a vertical outline on phones; click a node to fold it (remembered), expand / collapse all; a Markdown outline works too |
| `roadmap` | Technical routes for grant proposals and theses, product / project roadmaps | Two styles: top-down stages (stage names on the left, dashed groups, arrows between layers or one connector per link); time-based swimlanes (overlapping items wrap to a new row, milestones, the current period marked, scrolls sideways when there are many periods) |

Text can use `**bold**`, `` `code` ``, and `[links](https://…)`. Button text on the page follows the language of the content (Chinese / English).

## Light and dark

- Cards and the right sidebar use DSH's own design variables, so they follow DSH.
- The page itself switches too, **without reloading** (filled-in forms and dragged sliders stay as they are). When the page is sent out, a small script is added that sets `data-theme="light|dark"`, `data-bs-theme`, `.dark` and `color-scheme` on `<html>`. Your own variables, Tailwind, DaisyUI and Bootstrap all pick it up.
- A `@media (prefers-color-scheme: dark)` written in the page is also changed to follow DSH (if DSH is set to dark and the system is light, the page still goes dark).
- Pages the model writes itself come with the light/dark variables of the design above (`--bg` `--surface` `--fg` `--muted` `--line` `--accent` and so on). Use them and the page switches automatically.

## Pages can store things

In the sandbox, touching `localStorage` / `sessionStorage` / cookies / IndexedDB normally throws an error and the whole page crashes. The plugin replaces them with working versions:

- `localStorage` is stored in DSH per page: how many to-dos you ticked, the numbers you typed into a calculator. They are still there after you reopen DSH or the model makes a new version. Each page can store up to about 250,000 characters.
- If the same page is open in the chat and in the right sidebar at once: a page that listens to the `storage` event follows the other side as soon as it changes. A page that doesn't listen reloads in full to the new content when the mouse moves back to the other side (so the old copy never overwrites what was just changed).
- `sessionStorage` lasts only for this opening; cookies read as empty; IndexedDB is treated as unavailable.

## Page actions go back to the AI

A button on a page doesn't only change the page itself — the click can also be handed to the AI:

- The quiz, checklist and compare templates come with buttons (for example, ask the AI to explain missed questions). Clicking sends a clearly tagged message to the model in the **current session**, and the model goes on to edit that page.
- For a page the model writes itself: add `data-dsh-action="the sentence to send to the AI"` to a button, put `data-dsh-action="summary"` on a `<form>` (submitting collects form inputs automatically), or call `window.dshSend('...')` inside a real user click handler.
- Safety boundary: clicking a page action opens a trusted confirmation bar in the DSH parent UI showing the exact message text, and only sends after the user explicitly clicks "Send to AI" — completely blocking any untrusted page script from auto-prompting the AI, backed by a source prefix, 600ms cooldown, 4,000-char cap and per-frame handshake token.
- A successful send shows "Sent to AI". If it can't be sent (no current session, and so on) it says which step failed instead of failing silently.

Both the page embedded in the chat and the full page in the right sidebar can send actions back. These interfaces exist on both DSH 0.2.2 and 0.2.3.

## Refine in Design Studio

While looking at a full page in the right sidebar, if [dsh-design-studio](https://github.com/OrderG-X/dsh-design-studio) is installed and enabled on this machine, the toolbar gains a "Refine in Design Studio" button:

1. It takes the whole HTML of the version you are looking at (without the injected small script);
2. saves it into Design Studio's design directory and has Design Studio open that screen;
3. switches straight to the "Design Studio" tab in the right sidebar, where you can keep tuning the layout, editing text and exporting.

If Design Studio isn't installed (or isn't enabled), the button doesn't appear and nothing else changes. The hand-over shows progress, and any step that fails is reported in the note.

## Automatic check

After saving, the page is opened in an invisible Chrome / Edge on your machine (with the same sandbox as in the chat). It takes a second or two, and the result goes to the model together with the tool result:

- Script errors, libraries that fail to load from the CDN, requests blocked by the sandbox
- Blank page
- Horizontal overflow at chat width (720px) and phone width (390px), naming the element
- A light background in dark mode
- Embedding it the way the chat does and measuring the embedded height; pages that use 100vh plus margins and keep growing are called out

For anything blocked by the sandbox, the message says how to fix it (for example "the page can't fetch data over the network, write the data into the page directly"), and the model just follows it.

If there are problems, the model fixes them and calls the tool again; if there are none, no more checking is needed. It also grabs a light and a dark thumbnail for "My pages". If Chrome / Edge isn't installed, the check is skipped.

## Usage

| Parameter | Required | Description |
| --- | --- | --- |
| `title` | Yes | Page title, keep it short |
| `template` | One of the two | Use a template: `report` / `compare` / `checklist` / `dashboard` / `timeline` / `flashcards` / `quiz` / `flow` / `mindmap` / `roadmap`, together with `data` |
| `data` | With a template | The template's content (JSON). Each template's fields are in the tool description; for examples see `test/fixtures/template-samples.mjs` |
| `html` | One of the two | Without a template: a complete, self-contained HTML page; write styles and scripts in the page, and libraries can be loaded from cdn.jsdelivr.net / cdnjs.cloudflare.com / unpkg.com |
| `page_id` | No | To edit an existing page, pass the `page_id` returned last time; it is saved as a new version |
| `display` | No | `inline` (default, embedded in the chat) or `card` (only a thumbnail card; click to open it on the right) |

## Security

- **Pages are locked in a sandbox:** the response header carries `Content-Security-Policy: sandbox allow-scripts …`, so the page runs in an opaque origin and can't reach DSH's APIs or cookies. `connect-src 'none'` means no fetch / XHR / WebSocket. Images, audio and video accept only `data:` / `blob:` (icons can be loaded from the three CDNs), so a page can't build an image URL out of what the user typed and send it out. Scripts and styles can only be loaded from the three CDNs.
- **Pages that navigate away on their own:** during the check this is always blocked and the model is told. In the chat, a page that navigates away is pulled back to the original page. Still, a browser can't stop the navigation before it is sent, so don't type passwords or the like into a page.
- **Login required:** both the page and the APIs have their login checked by DSH's own `connection` service. Older DSH versions without that service accept only local connections and check Host / Sec-Fetch-Site / Origin (against DNS rebinding and cross-site requests).
- **APIs that change things** (export, show in folder, delete page, save page data) accept only JSON sent from the same origin. "Show in folder" only accepts files exported this time.
- **Exported local HTML files** are outside the CSP response header of the DSH server, so when you open one directly in a browser it runs as an ordinary local web page (it can reach the network and navigate away) and no longer has the sandbox above — don't treat an exported file as still sandboxed.
- **What a page stores** can only go into its own page (which page is decided by the chat outside, not by what the page says), only strings are accepted, with a size limit. It is escaped when sent back to the page, so a stored `</script>` can't break out. The small script is placed at the very start of the document, and a `<head>` written inside a comment can't fool it.
- **The headless browser used for the check** has none of DSH's cookies. Only when it gets a free slot and is really about to open the page is it given a token that is valid for one minute, works for that one page only, and accepts local connections only. If what loads isn't that page (token expired, page gone), the result is not recorded and no thumbnail is saved. The browser runs with `--remote-debugging-pipe` (no port opened), and the temporary user directory is deleted after use.
- **Stored files:** writes to the same page are queued, and there is a cross-process lock too (so the DSH desktop app and the command line editing the same page at once don't lose versions). `meta.json` is validated when read, version numbers must be positive integers, and a broken record doesn't take down the list. Page data is stored as "what changed", so two windows (a computer and a phone, say) each editing their own part don't wipe each other out; it is saved immediately when the page closes.

## Where it's stored

`~/.dsh/dsh-pages/pages/<page_id>/`: `meta.json` (title, versions, check results), `v1.html` (the HTML exactly as the model gave it), `v1.jpg` / `v1-dark.jpg` (thumbnails), `state.json` (the page's own localStorage). Deleted pages are in `~/.dsh/dsh-pages/trash/`. Exported files go to Downloads.

## Architecture

```
server   show_page ──save a version──▶ headless Chrome check (token load) ──▶ result + page_id + URL back to the model
routes   /dsh-pages/page?id=&v=&theme=   CSP sandbox · injects light/dark and height scripts (&download=1 is the clean full page)
         /dsh-pages/api/{list,meta,thumb,export,reveal,delete,state}
client   turnTail slot (page / thumbnail card under the reply) · toolview slot (skeleton card while writing) · "Pages" tab in the right sidebar
         buttons on a page go back to the AI (dsp-action → current session) · "Refine in Design Studio" (only when dsh-design-studio is detected)
```

- `lib/index.js` — tools, routes, gatekeeping, export
- `lib/design.js` — the shared design (color variables, base look, ready-made classes), used by templates and hand-written pages
- `lib/templates.js` — the 10 templates: content validation, layout, the small in-page interaction scripts
- `lib/store.js` — saving pages, versions and page data, deleting pages (writes to the same page are queued)
- `lib/runtime.js` — the small script injected into pages: light/dark, reporting height, opening external links in a new window, logging errors, a working localStorage, relaying button actions back out
- `lib/check.js` — the check, full-page screenshots, saving PDF
- `lib/browser.js` — headless Chrome / Edge (CDP over a pipe, closed automatically when idle)
- `lib/client.js` — the client (`exports.inject` is the client **short service name**)
- `cordis.patch.yml` — bundle patch

## Tests

```sh
npm test                                          # server, client, templates, check (uses a real browser when Chrome / Edge is available)
node e2e/e2e-pages.mjs [--light] # runs the full flow against a temporary DSH web build (defaults to latest), a fake model, and headless Chrome
```

## Verified

Verified against real DeepSeek Harness `0.2.2-rc.5` and `0.2.3-alpha.3` installations (`dsh-compat.mjs`: install, backend boot, zero frontend errors in headless Chrome) plus 100+ automated tests covering real headless-Chrome user-click action relay, unattended `postMessage`/`dshSend` blocking, all 10 templates at 720px and 390px in light/dark mode, independent loopback PNG/PDF export with the 25M-pixel cap, cross-process lock & stale-lock cleanup, and client + Design Studio handoff contracts. Earlier versions also passed 35 full end-to-end checks on a temporary DSH web build.

## Feedback

Hit a problem or want a new feature? [Open an issue](https://github.com/OrderG-X/dsh-pages/issues/new/choose). When reporting a problem, include your DSH version and plugin version so it can be fixed faster.
