# Syncing program workouts from Google Sheets

You write the workouts in a Google Sheet. In the app, go to **Admin > Sheets** (or **Admin > Programs > Sync from Google Sheets**) and tap **Read the sheet**. You'll see everything that would be added, changed or removed, plus any mistakes in the sheet. Nothing changes until you tap **Confirm**. Every sync is logged, and you can undo the latest one.

The sheet stays private. The app reads it with its own Google "robot" account, called a *service account*. You share the sheet with that account as a **Viewer**, so the app can read it but never change it.

Members' enrollment and progress (the days they've checked off) are never reset by a sync.

---

## Part 1: One-time setup in Google Cloud (about 15 minutes)

You need the Google account that owns your existing **Kairos** project in Google Cloud.

### Step 1. Turn on the Google Sheets API

1. Go to **console.cloud.google.com** and sign in.
2. At the top left, next to "Google Cloud", click the project picker and choose **Kairos**.
3. In the search bar at the top, type **Google Sheets API** and click it in the results (it's under "Marketplace" or "APIs").
4. Click the blue **Enable** button. If it says **Manage** instead, it's already on, so move to step 2.

### Step 2. Create the service account (the app's robot reader)

1. In the search bar, type **Service Accounts** and click it (it's under "IAM & Admin").
2. Make sure **Kairos** is still the project shown at the top.
3. Click **+ Create service account** at the top.
4. **Service account name:** type `kairos-sheets`. The ID fills in by itself.
5. Click **Create and continue**.
6. On "Grant this service account access to project", **don't pick any role**. Just click **Continue**, then **Done**. (It needs no access to your Google Cloud project, only to the one sheet you'll share with it.)
7. You're back at the list. Copy the new account's **email**. It looks like `kairos-sheets@your-project-id.iam.gserviceaccount.com`. You'll need it in Part 3.

### Step 3. Create its key

1. In the list, click the `kairos-sheets` email.
2. Click the **Keys** tab.
3. Click **Add key > Create new key**, choose **JSON**, then click **Create**.
4. A file downloads (something like `kairos-123abc.json`). **This file is a password.** Don't email it, put it in the code or a chat, or upload it anywhere except Vercel in the next step.

> If Google says *"Service account key creation is disabled"*, your organization blocks keys. In the search bar open **Organization Policies**, find **Disable service account key creation** (`iam.disableServiceAccountKeyCreation`), click **Manage policy**, choose **Override parent's policy** > **Not enforced**, and save. You need the "Organization Policy Administrator" role for this; if you don't have it, ask whoever manages your Google Workspace.

### Step 4. Add the key and your sheet to Vercel

1. Go to **vercel.com**, open the **rival** project, then **Settings > Environment Variables**.
2. Add the key:
   - **Key (name):** `GOOGLE_SERVICE_ACCOUNT_KEY`
   - **Value:** open the downloaded JSON file in a plain text editor (TextEdit or Notepad), select everything, copy it, and paste it here. It starts with `{` and ends with `}`.
   - **Environments:** Production (and Preview if you want to test on preview links).
   - Optionally switch on **Sensitive**, so nobody can view it again later.
   - Click **Save**.
3. Add the sheet (make the sheet first, in Part 2, if you haven't yet):
   - **Key:** `GOOGLE_PROGRAMS_SHEET_ID`
   - **Value:** paste the sheet's link from your browser's address bar (e.g. `https://docs.google.com/spreadsheets/d/1AbC…/edit`). The whole link is fine.
   - Click **Save**.
4. Go to **Deployments**, click the **⋯** next to the latest one, and choose **Redeploy**. New variables only take effect after a redeploy.
5. After saving the key in Vercel, delete the downloaded JSON file from your computer, and empty the trash.

### Step 5. Share the sheet with the service account

1. Open your sheet in Google Sheets and click **Share** (top right).
2. Paste the service account email from step 2. (Admin > Sheets also shows it, with a Copy button.)
3. Set the permission to **Viewer**.
4. Untick **Notify people** (the robot has no inbox) and click **Share**.
5. Keep "General access" as **Restricted**. The sheet doesn't need to be public.

### Step 6. Run the database file (once)

In Supabase, open **SQL Editor**, paste the whole of `supabase/migrations/20261226000000_program_sheet_sync.sql`, and click **Run**. This creates the sync log and lets members see synced workouts. Until it's run, Admin > Sheets can still read the sheet and show the preview, but Confirm will ask you to run it first.

Then open **Admin > Sheets**. Both setup lines should be green.

---

## Part 2: The sheet

**Start from the template:** download it from Admin > Sheets (**Download template (CSV)**), or use `public/templates/program-sheet-template.csv` in the repo. In Google Sheets, choose **File > Import > Upload**, pick the file, and choose **Insert new sheet(s)**. The template is the full built-in HYROX Beginner program, so you can see how everything fits.

**One tab per program.** Rename each tab however you like (e.g. "5K"). The first row is the column headings; then **one row per exercise**. Tabs without the program/week/day/exercise headings (a notes tab, say) are skipped, and so are hidden tabs.

| Column | What to put | Required |
|---|---|---|
| program | The program's name as it shows in Admin > Programs (e.g. `5K`, `HYROX Beginner`). Same on every row of the tab. | Yes |
| level | `Beginner`, `Intermediate`, `Advanced` (Public Safety Prep: `Test-Ready` instead of Advanced). See "Levels" below. | Sometimes |
| month/phase | e.g. `Month 1`, `Month 2: Build`, or `Foundation`. Groups the weeks in the program's 3-Month Breakdown. | No |
| week | Program week number, 1, 2, 3… (not week of the month) | Yes |
| day | Day of that week, 1 to 7 | Yes |
| order | Order of the exercise within the day: 1, 2, 3… Blank keeps the sheet's row order. | No |
| exercise | Exercise name | Yes |
| sets | Whole number, e.g. `4` | No |
| reps | e.g. `12`, `8-10`, `250m`, `AMRAP` | No |
| time/distance | e.g. `20 min`, `5 km` | No |
| rest | e.g. `90 sec` | No |
| notes | Coaching cues | No |
| video_url | A full link (`https://…`), shown as "Watch video" | No |
| image_url | A full link to an image (`https://…`) | No |
| todays_focus | The day's title, e.g. `Ski & Sled Technique`. Fill it in on the first row of each day. | No |
| equipment | The day's equipment, separated by commas, e.g. `Sled, Rower`. Fill it in on the first row of each day. | No |
| section | `warm-up`, `main` or `cooldown`. Blank means main. (Extra column, at the end of the template.) | No |
| intensity | e.g. `Zone 2`, `Easy`, `RPE 7`. (Extra column, at the end of the template.) | No |

Headings are matched loosely: `Video URL`, `video_url` and `Video` all work.

**Levels:**
- **HYROX** programs (Beginner, Intermediate and Advanced are separate programs): leave the level blank.
- **DEKA, Running, Strength & Conditioning:** leave the level blank to give every level the same workouts, or fill in the level on every row to give that level its own workouts. Levels you don't include keep their current workouts.
- **Fire Department Prep:** the level is required on every row.
- Pilates classes aren't in the sheet. They're edited in Admin > Pilates.

**A tab replaces that program's workouts.** Weeks and days missing from the tab are shown as *removed* in the preview. Programs with no tab are left alone. Deleting a tab doesn't wipe a program.

---

## Part 3: Syncing

1. Edit the sheet.
2. In the app, go to **Admin > Sheets** and tap **Read the sheet**.
3. Check the preview:
   - **Errors** are listed by tab and row (e.g. *Row 14: Sets "three" isn't a whole number*). A tab with any error isn't synced until it's fixed; the other tabs still can be.
   - **What will change** lists, for each program, days added (+), changed (~) and removed (−). Tap **Details** to see each exercise.
   - **Warnings** don't stop the sync (e.g. an unused column).
4. Tap **Confirm**. If the sheet was edited after you read it, you'll get a fresh preview to check instead, so you never confirm something you didn't see.

**Undo:** the **Sync log** shows each sync: when, by whom, and what changed. The latest sync has an **Undo** button (tap it twice). That puts back the workouts from before it. After that, the one before can be undone too.

**What members keep:** their enrollment, level, current week and every completed day are stored separately and never touched. Days are matched by week and day number, so keep a day's number the same when you edit its exercises. Checked-off *individual exercises* are matched by position in the day, so reordering a day's exercises can move those ticks. If a program gets shorter, the preview warns you; members past the new last week keep their progress.

**Day edits made in the app:** the older in-app day editor (Admin > Programs > a program) saves edits only on the device you made them on. After a sync, those edits are cleared on that device, so you see what members see.

---

## Troubleshooting

| Message in Admin > Sheets | Fix |
|---|---|
| GOOGLE_SERVICE_ACCOUNT_KEY isn't set | Step 4, then redeploy |
| …isn't a valid JSON key | Paste the whole JSON file again, from `{` to `}` |
| The Google Sheets API is turned off | Step 1, wait a minute, try again |
| The sheet isn't shared with the service account | Step 5, with the exact email shown |
| Sheet not found | Check GOOGLE_PROGRAMS_SHEET_ID is the right link, then redeploy |
| Google turned down the service account key | The key was deleted: Step 3 again, update Vercel, redeploy |
| Run …program_sheet_sync.sql in Supabase first | Step 6 |

To turn the app's access off, remove the service account from the sheet's Share list, or delete its key in Google Cloud (Service Accounts > kairos-sheets > Keys).
