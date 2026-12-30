# i18n Manager

Local UI for editing translations and shared content. The website continues to use regular and minified JSON under `js/i18n`.

Use Node.js 22 or newer. From the repository root, run:

```bash
npm run i18n:manager
```

Or run it directly with Node:

```bash
node tools/i18n-manager/server.js
```

Then open:

```text
http://localhost:4173
```

If that port is already in use, the manager automatically tries the next available port and prints the final URL in the terminal.

The manager and offline checks use built-in Node.js modules. Only the browser tests require Playwright.

Books, featured books, events, legends, awards and projects have searchable record lists. Search by title, English title or ID. Duplicate creates a copy in the current locale with a new ID. Changes stay in memory until you save. Non-English forms show English text beside matching fields, or above them on smaller screens. Unkeyed arrays omit references to avoid mismatching entries. Image previews use local WebP assets.

Use the same lowercase ID for a record in every language. Nested articles, events, talks, trainings, slides, reviews and social profiles use `recordId` to preserve existing website IDs. Switching languages keeps the selected record when available.

The first visit opens the first content file. Later visits restore the last valid file and record.

## Importing speaking engagements

Open **Speaking engagements** in any language. The shared file is `js/data/speaking-engagements.json`. Use **Speaking page labels** for headings and filters.

1. Choose **Import Excel** and select your updated `cv_as_excel.xlsx`. Your browser reads the workbook locally. Only rows with **Is Speaker?** set to **Yes** on **Honors & Awards** are considered.
2. Review the rows. The importer matches issuer and month and compares the honor and description. Duplicate issuer/month combinations stop the import. For a corrected issuer or month, match the row to the old engagement to retain its ID and links. Matching updates its name and month. Missing rows stay in the file.
3. Select changes to acknowledge them. English summaries stay intact unless you choose to replace them. Other translations remain intact. Choose **Apply to draft**. Undo is available.
4. Review the event name, category, role, title and translations. New entries start as unfeatured speakers in Other with the issuer as name and English text from the sheet. Blank translations fall back to English. Choose **Save** to write the shared JSON. Repeat after each workbook update.

## Editing shortcuts

| Action | Windows and Linux | macOS |
|---|---|---|
| Save open file | Ctrl+S | Cmd+S |
| Undo | Ctrl+Z | Cmd+Z |
| Redo | Ctrl+Shift+Z or Ctrl+Y | Cmd+Shift+Z |
| Focus content search | Ctrl+K | Cmd+K |

Undo and redo keep up to 60 changes in the open file, including moves, deletion and raw JSON edits. Saving keeps this history. Undoing a saved edit creates a draft that must be saved again. Reloading or opening another file resets history. Catalog changes, sync and review decisions are separate from draft history.

Drag a record onto another entry in its list to move it to that position. The ordering buttons remain available for keyboard and touch users. Under **Awards, projects & resources**, open **servicesList** and **services** to move services within or between groups. The group structure stays local to the current language.

Use **Choose image** for books, featured books, events and legends. The picker reads existing WebP files from the repository. Browser storage remembers navigation visibility, language, file, record IDs, expanded sections and record search filters. It does not store draft translations.

## Syncing a saved file

1. Open and save the language and file to copy from. Use **Preview sync** to compare it with every other language.
2. Select additions, replacements or deletions for each target. Nothing starts selected. New files, records and fields copy the source values verbatim, including text that still needs translating. Added records are appended. **Select visible additions** respects the filter and excludes replacements and deletions.
3. Use **Review selected** to see all selections, including those hidden by a filter. Leave intentional differences unchecked. **Back** preserves selections and **Cancel** discards them.
4. **Apply changes** validates the whole selection before writing any file. If files changed on disk, reopen the preview. If the source changed, reload it first. Differences in existing arrays without stable IDs and incompatible types require manual editing.

**Translation coverage** compares saved, nonempty text against English. It counts unchanged text as filled and excludes technical fields such as image paths and URLs. Primitive lists are compared by populated count. Compare grouped services manually. English includes the knight legend while the other locales include the cave legend.

## Shared catalog

Open Profile, Books, Events, Awards or Legends and choose **Shared catalog**. Find a record by ID, title or value. Check the languages under **Uses default** before saving. Changing a default updates those languages together. Different local values are preserved. An override equal to the new default starts inheriting it.

Editing a field in the ordinary form changes just the selected language, including English. **Use default** restores inheritance when you save. For a new local record, save it first, open the catalog and select a local value to establish a shared default. Use **Preview sync** to copy missing records to other locales. Record presence and order, active flags and translated text remain local.

| Location | Role |
|---|---|
| `tools/i18n-data/catalog.json` | Common authors, links, images, video IDs, social metadata and review dates keyed by collection and record ID |
| `tools/i18n-data/locales/<language>/` | Local text, record order and overrides for the five catalog-backed files |
| `js/i18n/<language>/` | Generated regular JSON for catalog files. General text, speaking and custom files are still edited directly here |
| `js/i18n/<language>/min/` | Generated compact copies |

The manager updates the relevant inputs and outputs on save. For manual edits to catalog inputs, run `npm run i18n:build` then `npm run i18n:check`. The build replaces differing generated outputs. Preserve any intentional edits to those outputs in the corresponding locale inputs first. Commit inputs and generated outputs together.

## Reviewing translations

Open **Translation coverage** and select a language's review counts under a file, or use **Review translation** on a saved non-English file. Filter by status or search both languages. **Edit** opens the corresponding local record. **Select visible** only includes the current results. Changing the filter or search clears your selection.

| Status | Meaning |
|---|---|
| Unreviewed | Filled without approval, including copied English text |
| Reviewed | Both saved values match the approved versions |
| Outdated | English changed since the last decision |
| Changed | The local value changed since the last decision |
| Missing | A translation is absent or blank |
| Local only | The locale contains an additional entry |
| Shared | A configured shared text field matches English |
| Excluded | The reviewer explicitly accepted a difference or omission |

**Mark reviewed**, **Exclude** and **Reset** save immediately. A source change reopens an exclusion. Missing and local-only entries can be excluded but cannot be approved. Unkeyed lists are compared as a whole. Review counts differ from the raw fill count, which still shows intentional omissions.

Commit the generated `tools/i18n-manager/reviews/<language>/<file>.json` alongside translation changes to share decisions. These files contain stable field keys, status and fingerprints of the two values. They are separate from website data. The manager rejects a decision if another edit or review changed the file after the dialog opened.

## Validation and saves

**Validate** checks the open draft, including unsaved edits. Malformed links and invalid award types block saves. The site prepends HTTPS to `link` values. Use a domain and path there and a full HTTP(S) URL for `externalLink`. Missing image variants, placeholder differences, blank translations, stray whitespace and unusual video IDs produce warnings.

The GitHub workflow runs the tests and offline checks on pushes and pull requests. For an optional live check of a trusted checkout, `npm run i18n:links` contacts unique destinations from the saved `link` and `externalLink` fields, following redirects. It retries suspected missing pages with GET and fails for confirmed HTTP 404 or 410 results. Access restrictions and network failures are reported as unverified. Embedded HTML links are outside this check.

The manager stages every affected file before replacing any of them. Each replacement is atomic. If a replacement fails, the manager attempts to restore earlier files. A process or machine crash between replacements can still leave mismatched files. Run `npm run i18n:check` to detect mismatches. After reviewing the inputs, use `npm run i18n:build` for catalog outputs and **Minify language** for other compact copies.

## Running the tests

Run these commands from the repository root.

```bash
npm run i18n:test
npm run i18n:check
```

The first command exercises the model, storage, catalog, review and sync APIs. The second compares filenames, checks the six main and ten nested collections, validates links and local image references, and checks regular and compact JSON against the editable inputs. Warnings are printed separately from errors.

Install the browser test dependencies once, and repeat after the test lockfile changes.

```bash
npm ci --prefix tools/i18n-e2e --ignore-scripts
npm --prefix tools/i18n-e2e run install-browser
npm run i18n:e2e
```

The browser suite runs headless Chromium. Each scenario starts its own loopback server on an available port and uses a temporary copy of the manager, translations, catalog and preview images. It leaves the working tree and saved review decisions untouched. No separate running manager is required.

The [GitHub Actions workflow](../../.github/workflows/i18n.yml) runs the offline checks first, then installs Chromium and its Linux dependencies and runs the browser tests. External link checks remain opt-in.
