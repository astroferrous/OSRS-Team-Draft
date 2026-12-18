# LoanSharks Team Draft

A live team draft for an Old School RuneScape clan event. The player pool comes from a Google Sheet. Each captain
signs in with their team's passphrase and drafts on their turn; the admin's passphrase can do everything. Everyone else
watches the same draft, and their page refreshes by itself every 15 seconds.

It's a static site for GitHub Pages: plain HTML, CSS and JavaScript, plus a small Google Apps Script bound to the sheet.

## What it does

- **Teams:** 2 to 12 teams, each with a name, a color and an optional captain. A captain starts on their team and isn't
  in the pool.
- **Pick order:** the admin chooses Snake (1 2 3 4 4 3 2 1…), Round robin (1 2 3 4 1 2 3 4…) or Free pick. In Snake
  and Round robin, a pick always goes to the team on the clock. In Free pick, the admin chooses the team.
- **Captains:** each team's captain signs in with that team's own passphrase. When their team is on the clock, they
  click a player, then **Draft**. They can't draft out of turn or for another team, and can't change anything else.
  In Free pick there are no turns, so only the admin drafts.
- **Admin:** the admin's passphrase works for every team, at any turn: draft, move a player to another team or back to
  the pool, undo (up to the last 200 changes, including a reset), reset the draft, change the teams or the pick order,
  and update stats.
- **Viewing:** anyone with the link sees who's on the clock, the next teams up, the pool, every team and the pick order.
  New picks flash in the team's color.
- **Player stats:** each player shows their CA tier, EHB, combat level (Cmb), Slayer level, total clue scrolls
  (Clues) and raid KC (CoX, CM CoX, ToB, HMT, ToA with Expert, and TFA), both in the pool and under their name on their
  team. The pool can be sorted by any of them. Each team shows its total EHB, average combat level, average Slayer
  level, average CA tier, number of Grandmasters (GMs), and its clue and raid totals, so everyone can see whether the teams are balanced. EHB, combat,
  Slayer, clues and KC come from [Wise Old Man](https://wiseoldman.net/). CA tiers are typed into the sheet, because
  Wise Old Man doesn't track them.
- **Sounds:** everyone hears a chime when a player is drafted. A signed-in captain hears a ship's bell instead when
  it becomes their turn. Whoever is drafting hears a bubble pop when they click a player in the pool, and the chime
  when they click **Draft**. Sounds start off: click the speaker button to turn them on (browsers only play sound
  after a click on the page). It sits next to **Sign in** under the title, or next to **Sign out** once signed in. The choice is remembered in that browser. The sounds are made in the browser,
  with no sound files.
- **Two people at once:** every change carries the draft's version number. If someone else changed the draft first,
  the change is refused and the page shows the latest draft, so nobody overwrites anyone.

Until `sheetUrl` is set in `js/config.js` the site shows a **sample draft**. It runs the same rules in your browser only.
Its admin passphrase is `sample`, and its captains' are `captain1`, `captain2` and so on, by team number.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `css/site.css` | The page and its in-game look. |
| `js/config.js` | Title, tagline, the sheet's Web app URL and the refresh time. **The only file you need to edit.** |
| `js/rules.js` | The draft rules: whose pick it is, what's allowed, undo. The site and the sheet script share it. |
| `js/data.js` | Reads the draft and sends changes. |
| `js/app.js` | Draws the page and runs the editor's buttons. |
| `js/sound.js` | The pick, turn and click sounds. |
| `js/demo.js` | The sample draft. |
| `apps-script/draft-sheet.gs` | **The file you paste into Apps Script.** Built from `draft-sheet.src.gs` and `js/rules.js`. |
| `apps-script/build.py` | Rebuilds `draft-sheet.gs` after you change `draft-sheet.src.gs` or `js/rules.js`. |
| `test/index.html` | Automated checks: runs the real `draft-sheet.gs` against a pretend sheet. |
| `test/site.html` | The real site against a pretend sheet, to try every button before the event. |

## Setup

### 1. Make the sheet

1. Make a new Google Sheet.
2. Rename the first tab to **Players**. Type `RSN` in A1 and `CA tier` in B1, then one player per row below.
   Select column A and use **Format > Number > Plain text** first, so a name like `10-4` doesn't turn into a date.
   - Column B is each player's Combat Achievement tier: Easy, Medium, Hard, Elite, Master or Grandmaster
     (`GM` works too). Leave it blank if you don't know it.
   - Put the captains on the Players tab too, so their stats show. A captain is never in the pool.
   - Players don't need to be in the clan chat or a Wise Old Man group: the script looks up every name on this tab.
   - You can add players at any time, even during the draft. Names are matched ignoring case, and spaces, underscores
     and hyphens count as the same, like in game.

   The script fills columns C to N the first time stats are updated: EHB, Cmb, Slayer, Clues, CoX, CM CoX, ToB, HMT,
   ToA, TFA, when the stats were updated, and a note when a lookup failed (such as "Not on the hiscores"). Don't type in those
   columns: the next update replaces them.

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
   Property: `ADMIN_PASSPHRASE`. Value: the phrase the admin will sign in with. Then one property per captain:
   `CAPTAIN_PASSPHRASE_1` for team 1 (the first team on the Teams tab), `CAPTAIN_PASSPHRASE_2` for team 2, and so on.
   Give each captain only their own phrase. A team with no captain phrase is drafted by the admin.
   Type the phrases there yourself, and don't put them in the repo, in `js/config.js` or in a chat. A few words that
   are hard to guess work well, and every phrase must be different. Spaces at the ends are ignored, and capital
   letters count. (`EDIT_PASSPHRASE`, the old name for `ADMIN_PASSPHRASE`, still works.)
4. Optional, for player stats (both are Script properties too):
   - `WOM_API_KEY`: a Wise Old Man API key (see [their docs](https://docs.wiseoldman.net/) for how to ask for one).
     Without one, Wise Old Man allows 20 lookups a minute per address, and Apps Script runs on Google's shared
     servers, so other scripts may be using up the same allowance. Updates are slow, and some lookups may be refused.
     With a key it allows 100 a minute, and a 40-player pool updates in under a minute.
   - `WOM_USER_AGENT`: how Wise Old Man can reach you if the script causes trouble, such as your Discord name.
     Wise Old Man asks every app to send one.
5. **Deploy > New deployment**, gear icon **> Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
6. Click **Deploy**, allow access when Google asks, and copy the **Web app URL** (it ends in `/exec`).
   Google asks to let the script "connect to an external service": that's Wise Old Man.
7. Optional: to refresh the stats every hour by itself, choose `setUpStatsTimer` in the function list at the top of
   the Apps Script editor and click **Run** once. Running it again doesn't make a second timer.

To change a passphrase later, edit its Script property. It works at once, with no new deployment. Anyone signed in
with the old phrase is signed out at their next change. Captain phrases follow the team number, so if you reorder or
remove teams, check them.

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

1. Open the site and click **Sign in** (under the title). Enter the admin passphrase. Captains sign in the same way,
   with their team's phrase.
2. Click **Teams** to set the number of teams, their names, colors and captains, then **Save teams**.
3. Choose the **Pick order**.
4. Click **Update stats** before the draft to look every player up on Wise Old Man. The page shows its progress, and
   pauses by itself if Wise Old Man asks it to slow down. Viewers see the stats as soon as they're saved.
   Wise Old Man's numbers are as fresh as each player's last update there; a player it didn't track yet is added
   and read from the hiscores. Hiscores only list kill counts and clue totals above a minimum, so a low one shows as `–`.
5. When a team is on the clock, its captain (or the admin) clicks a player in the pool, then **Draft** under them.
   Clicking the player again lets go. Sort the pool by a stat to find, say, the highest EHB player left. The admin can
   use **Move** on a player to send them to another team or back to the pool.
6. **Undo** reverses the last change, one at a time. **Reset draft** sends everyone back to the pool, keeping the teams
   and captains, and Undo can bring the picks back.
7. **Sign out** when you're done. The passphrase is kept only for this browser tab.

Making fewer teams sends the players on the removed teams back to the pool. The page asks before it does that.

## Security

- Viewing needs nothing: the Web app URL only gives out the players, the teams and the picks.
- Every change needs the admin's or a captain's passphrase, checked by the script. They live only in the script's
  Script properties, and no answer ever contains one.
- A captain's phrase only drafts for their own team, on their turn. The script checks this against the draft as it is
  at that moment, so a captain can't pick out of turn even with two tabs open.
- Each wrong passphrase in the last 10 minutes adds a second to the wait for the next wrong one (up to 10 seconds),
  which makes guessing slow. The right passphrases never wait.
- Changes run one at a time (LockService), so two people can't save over each other.
- Looking up stats needs the admin passphrase. Players' stats are public anyway, on the hiscores and Wise Old Man.
- Team names and captains are cleaned before they go in the sheet, so text like `=IMPORTXML(…)` can't become a formula.

## Testing

Serve the folder with any static server, for example `python -m http.server 8773`, then open:

- `http://localhost:8773/` for the site (the sample draft until `sheetUrl` is set).
- `http://localhost:8773/test/` for the automated checks of the sheet script.
- `http://localhost:8773/test/site.html` for the site against a pretend sheet. Its admin passphrase is
  `pretend passphrase`, and its captains' are `pretend captain 1`, `pretend captain 2` and so on. Open it in two tabs to watch one follow the other. **Another editor picks** makes a change
  from "somewhere else", so you can see what happens when two editors clash. Wise Old Man is pretend there too:
  **Update stats** makes up numbers.

After changing `js/rules.js` or `apps-script/draft-sheet.src.gs`, run `python apps-script/build.py` and paste the new
`draft-sheet.gs` into Apps Script. The first automated check fails if you forget to build.

## Credits

Art is original. Fonts are the RuneLite client fonts. Old School RuneScape is a trademark of Jagex Ltd; this site isn't
made or endorsed by Jagex.
