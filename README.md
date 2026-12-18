# LoanSharks Team Draft

A live team draft for an Old School RuneScape clan event. The player pool comes from a Google Sheet. The draft host
signs in with a passphrase and drafts players into teams. Everyone else watches the same draft, and their page
refreshes by itself every 15 seconds.

It's a static site for GitHub Pages: plain HTML, CSS and JavaScript, plus a small Google Apps Script bound to the sheet.

## What it does

- **Teams:** 2 to 12 teams, each with a name, a color and an optional captain. A captain starts on their team and isn't
  in the pool.
- **Pick order:** the editor chooses Snake (1 2 3 4 4 3 2 1…), Round robin (1 2 3 4 1 2 3 4…) or Free pick. In Snake
  and Round robin, clicking a player drafts them to the team on the clock. In Free pick, the editor chooses the team.
- **Editing:** draft a player, move a player to another team or back to the pool, undo (up to the last 200 changes,
  including a reset), reset the draft, and change the teams or the pick order.
- **Viewing:** anyone with the link sees who's on the clock, the next teams up, the pool, every team and the pick order.
  New picks flash in the team's color.
- **Two editors at once:** every change carries the draft's version number. If someone else changed the draft first,
  the change is refused and the page shows the latest draft, so nobody overwrites anyone.

Until `sheetUrl` is set in `js/config.js` the site shows a **sample draft**. It runs the same rules in your browser only,
and its passphrase is `sample`.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `css/site.css` | The page and its in-game look. |
| `js/config.js` | Title, tagline, the sheet's Web app URL and the refresh time. **The only file you need to edit.** |
| `js/rules.js` | The draft rules: whose pick it is, what's allowed, undo. The site and the sheet script share it. |
| `js/data.js` | Reads the draft and sends changes. |
| `js/app.js` | Draws the page and runs the editor's buttons. |
| `js/demo.js` | The sample draft. |
| `apps-script/draft-sheet.gs` | **The file you paste into Apps Script.** Built from `draft-sheet.src.gs` and `js/rules.js`. |
| `apps-script/build.py` | Rebuilds `draft-sheet.gs` after you change `draft-sheet.src.gs` or `js/rules.js`. |
| `test/index.html` | Automated checks: runs the real `draft-sheet.gs` against a pretend sheet. |
| `test/site.html` | The real site against a pretend sheet, to try every button before the event. |

## Setup

### 1. Make the sheet

1. Make a new Google Sheet.
2. Rename the first tab to **Players**. Type `RSN` in A1 and one player per row below it.
   Select column A and use **Format > Number > Plain text** first, so a name like `10-4` doesn't turn into a date.
   You can add players at any time, even during the draft. Names are matched ignoring case, and spaces, underscores
   and hyphens count as the same, like in game.

The script adds the other tabs the first time someone edits the draft:

| Tab | Holds |
| --- | --- |
| Teams | One row per team: number, name, color (shaded in its color) and captain. |
| Draft | Every pick in order: pick number, RSN, team number, team name, round and time. |
| Settings | The pick order, the draft's version number and when it last changed. |
| History | Hidden. What Undo steps back through. |

You can fix a team name by hand on the Teams tab. Picks follow the team number, so they stay put. Make other changes
on the website so Undo keeps track of them.

### 2. Add the script

1. In the sheet: **Extensions > Apps Script**.
2. Replace everything in `Code.gs` with the contents of `apps-script/draft-sheet.gs`, then save.
3. **Project Settings** (the gear) **> Script properties > Add script property**.
   Property: `EDIT_PASSPHRASE`. Value: the phrase the draft host will sign in with. Type it there yourself, and don't
   put it in the repo, in `js/config.js` or in a chat. A few words that are hard to guess work well. Spaces at the ends
   are ignored, and capital letters count.
4. **Deploy > New deployment**, gear icon **> Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Click **Deploy**, allow access when Google asks, and copy the **Web app URL** (it ends in `/exec`).

To change the passphrase later, edit the Script property. It works at once, with no new deployment. Anyone signed in
with the old phrase is signed out at their next change.

After changing the script's code, use **Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy**,
so the same URL keeps working.

### 3. Point the site at the sheet

In `js/config.js`, paste the Web app URL into `sheetUrl`:

```js
sheetUrl: 'https://script.google.com/macros/s/…/exec',
```

You can also change `title`, `tagline` and `refreshSeconds` there. Every viewer asks the sheet once per refresh, and
Apps Script allows plenty for a clan event, but stay at 10 seconds or more.

### 4. Publish on GitHub Pages

1. Commit and push the repo with GitHub Desktop.
2. On GitHub: **Settings > Pages > Build and deployment > Deploy from a branch**, branch `main`, folder `/ (root)`.
3. The site appears at `https://<your-user>.github.io/OSRS-Team-Draft/` after a minute or two.

## Running the draft

1. Open the site and click **Editor sign in** (under the title). Enter the passphrase.
2. Click **Teams** to set the number of teams, their names, colors and captains, then **Save teams**.
3. Choose the **Pick order**.
4. Click players in the pool to draft them. Use **Move** on a player to send them to another team or back to the pool.
5. **Undo** reverses the last change, one at a time. **Reset draft** sends everyone back to the pool, keeping the teams
   and captains, and Undo can bring the picks back.
6. **Sign out** when you're done. The passphrase is kept only for this browser tab.

Making fewer teams sends the players on the removed teams back to the pool. The page asks before it does that.

## Security

- Viewing needs nothing: the Web app URL only gives out the players, the teams and the picks.
- Every change needs `EDIT_PASSPHRASE`, checked by the script. It lives only in the script's Script properties.
- Each wrong passphrase in the last 10 minutes adds a second to the wait for the next wrong one (up to 10 seconds),
  which makes guessing slow. The right passphrase never waits.
- Changes run one at a time (LockService), so two editors can't save over each other.
- Team names and captains are cleaned before they go in the sheet, so text like `=IMPORTXML(…)` can't become a formula.

## Testing

Serve the folder with any static server, for example `python -m http.server 8773`, then open:

- `http://localhost:8773/` for the site (the sample draft until `sheetUrl` is set).
- `http://localhost:8773/test/` for the automated checks of the sheet script.
- `http://localhost:8773/test/site.html` for the site against a pretend sheet. Its passphrase is
  `pretend passphrase`. Open it in two tabs to watch one follow the other. **Another editor picks** makes a change
  from "somewhere else", so you can see what happens when two editors clash.

After changing `js/rules.js` or `apps-script/draft-sheet.src.gs`, run `python apps-script/build.py` and paste the new
`draft-sheet.gs` into Apps Script. The first automated check fails if you forget to build.

## Credits

Art is original. Fonts are the RuneLite client fonts. Old School RuneScape is a trademark of Jagex Ltd; this site isn't
made or endorsed by Jagex.
