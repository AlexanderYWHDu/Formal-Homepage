# Formal homepage

Alexander Du's homepage for academic and job applications: a one-page CV with notes in the margin. It is live at <https://alexanderywhdu.github.io/Formal-Homepage/>.

The site is static and has no build step. Open `site/index.html` in a browser to see it.

Only `site/` is published. `mockups/` holds the designs that were considered, and `docs/design.md` (in Chinese) explains the choice.

## Edit the content

All the text is in `site/index.html`.

- **Black text** is the CV. It is what gets printed.
- **`<aside>`** is a note in blue. It isn't printed. To leave a note out, delete the whole element.
- **`<mark>`** is the phrase in the CV that a note is about.
- **`class="personal"`** makes a whole section blue and keeps it off the printed CV. Writings in Philosophy uses it, because it is a personal interest.
- **The email address** appears twice on the `mailto:` line, in the link and in the text. Change both.

To add an entry, copy a whole `<div class="row">` block. To show it on the timeline too, set these attributes on its `entry` element:

| Attribute | Value |
| --- | --- |
| `id` | A short name that no other entry uses. The timeline links to it |
| `data-row` | The line it belongs to: `Robotics`, `Machine learning`, `Research` or `Philosophy` |
| `data-label` | The name on the chart. Keep it short |
| `data-start` | When it started, as `2026-09` or `2026-09-27` |
| `data-end` | When it ended, in the same format, or `now` if it is still going on. Leave it out for something that took a day |

When something is finished, replace `now` with the month it ended, and its line will settle. To add a line or change the order, edit `data-rows` on the element with `id="chart"`.

After an edit, use Print the CV to check that it still fits on one page. A push to `main` that changes `site/` publishes the site.

## Files

| File | Content |
| --- | --- |
| `site/index.html` | All the text |
| `site/style.css` | Styles. The last block is for print |
| `site/car.js` | The car at the top: lidar, map, hybrid A*, and A* and RRT for comparison |
| `site/timeline.js` | The timeline, drawn from the `data-` attributes on the page |

The typeface is STIX Two Text. Its license is in `site/fonts/OFL.txt`.
