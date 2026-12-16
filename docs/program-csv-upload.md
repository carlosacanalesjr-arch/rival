# Uploading program workouts (CSV)

**Admin > Upload** (or **Admin > Programs > Upload workouts (CSV)**) updates program workouts from a CSV file. Choosing a file shows what would be added, changed or removed, and any errors by row. Nothing changes until you tap **Confirm**. Every upload is logged, and the latest one can be undone from the **Upload log**.

Members' enrollment, level, current week and completed days are stored separately and are never reset by an upload. For one-off edits, the per-program editor in Admin > Programs still works.

## Steps
1. Download the template from Admin > Upload (also `public/templates/program-workouts-template.csv`). It holds the full HYROX Beginner program as an example.
2. Open it in Google Sheets, Excel or Numbers and edit it. One row per exercise; any number of programs in one file.
3. Save or download it as **CSV**: in Google Sheets, File > Download > Comma-separated values; in Excel, Save As > CSV UTF-8; in Numbers, File > Export To > CSV.
4. In Admin > Upload, tap **Choose a CSV file**, check the preview, and tap **Confirm**.

## Columns
| Column | What to put | Required |
|---|---|---|
| program | The program's name or id, as in Admin > Programs (e.g. `5K`, `HYROX Beginner`) | Yes |
| level | Blank for HYROX and for workouts every level shares. `Beginner`, `Intermediate`, `Advanced` (`Test-Ready` for Public Safety Prep) to give one level its own workouts. Required for Fire Department Prep. | Sometimes |
| month/phase | e.g. `Month 1: Base`. Groups the weeks in the 3-Month Breakdown. | No |
| week | Program week: 1, 2, 3… | Yes |
| day | 1 to 7 | Yes |
| order | Exercise order within the day. Blank keeps the file's order. | No |
| exercise | Exercise name | Yes |
| sets | Whole number | No |
| reps | e.g. `12`, `8-10`, `250m` | No |
| time/distance | e.g. `20 min`, `5 km` | No |
| rest | e.g. `90 sec` | No |
| notes | Coaching cues | No |
| video_url, image_url | Full links (`https://…`) | No |
| todays_focus | The day's title. Put it on the day's first row. | No |
| equipment | Comma separated. Put it on the day's first row. | No |
| section | Optional extra column: `warm-up`, `main` or `cooldown` (blank = main) | No |
| intensity | Optional extra column: e.g. `Zone 2`, `RPE 7` | No |

## Good to know
- A program in the file gets exactly the weeks and days in the file; anything missing shows as removed in the preview. Programs not in the file are left alone.
- A program with any error is left out of the upload until it's fixed; other programs in the file can still go in.
- Keep a day's week and day numbers when you edit it, so members' checked-off days stay on the right day. Ticks on single exercises follow their position in the day.
- Pilates classes are edited in Admin > Pilates.
- Needs `supabase/migrations/20261226000000_program_sheet_sync.sql` run once in Supabase. Until then the preview works, but Confirm asks you to run it.
