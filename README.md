# Roster Desk

A browser-based roster management tool for an operations team that runs support and operational processes (CS, abandoned cart, NDR, retention…) for many D2C brands. It generates a monthly roster for the whole team, checks coverage for every brand and process, flags conflicts before publishing, and shows the impact of a change before you commit to it.

- **Live app:** `https://harshhalankar.github.io/roster-desk`
- **Stack:** plain HTML, CSS and JavaScript. No framework, no backend, no build step required. The scheduling engine (`src/engine.js`) is a pure module with no DOM access, so it runs in the browser and in Node (tests).
- **Data:** stored in the browser (`localStorage`). *Setup → Data* exports, imports and resets it.

## Run it

```bash
# any static server works
npx serve .            # or: python3 -m http.server 8080
# open http://localhost:8080
```

`index.html` loads `src/engine.js`, `src/data.js`, `src/app.js` and `style.css` directly, so you can also just double-click it.

```bash
node --test tests/engine.test.js     # 12 engine tests
node build.js                        # writes dist/index.html, one self-contained file for static hosting
```

Deploy `dist/index.html` (or the whole folder) to Netlify, Vercel, GitHub Pages or any static host. No environment variables are needed, so `.env.example` is intentionally empty.

## What is in the sample data

36 employees in 6 pods, 20 brands, 36 processes.

| Pattern | Brands |
|---|---|
| Single dedicated owner (16 of 20 = 80%) | Ember Candles, Fablewear, Gridly Gadgets, Haven Linen, Indigo Pantry, Juno Pet Care, Kiwi Kids, Lumen Lighting, Mosaic Jewels, Nectar Wellness, Orbit Audio, Petal & Pine, Quill Stationers, Ridge Outdoors, Saffron Spice Co, Tulsi Teas |
| Two or three employees, different processes | Brewline Coffee (CS, ACC, NDR), Delta Home (CS, Retention, NDR), Aurora Skincare (ACC) |
| Several employees on one process | Aurora Skincare CS (2 owners), Cobalt Footwear CS (2 owners, both required Fri and Sat) |
| One employee on several brands | Karan Chaudhary (Fablewear + Saffron Spice), Shreya Menon (Gridly Gadgets + Tulsi Teas), on different shifts |
| Floaters / backups | Five floaters back up 365-day and 7-day processes across brands |
| Mixed calendars | 365 days, every day except holidays, Mon–Sat with Sundays and holidays off |

Two brands (Lumen Lighting, Tulsi Teas) are deliberately single-owner with no backup, and have a leave or comp-off in December. They show up as real coverage gaps so you can see detection and resolution straight away. Everything else generates cleanly.

## Tour (maps to the demo video)

1. **Overview** – coverage %, mandatory conflicts, daily coverage strip, approval workflow, activity.
2. **Roster** – Company, Pod, Brand, Process and Employee views. Click any cell to edit it; the dialog shows the impact of each option before you pick one.
3. **Coverage** – every process by day as `have/required`; red cells open the resolver.
4. **Conflicts** – mandatory vs warnings vs preferences, grouped by process, with ranked fixes and "apply best fix to all days".
5. **Changes** – the change-handling demo. Press *Single-resource brand owner out*: the tool shows the new gaps, offers "flag only" or "re-plan", and the resolver proposes cover.
   *One of three out* (Brewline Coffee) shows the remaining employees holding coverage.
   *Brand adds a coverage day* raises Cobalt Footwear's requirement for a Sunday.
6. **Setup** – employees, pods, brands and processes (calendar, shift, minimums), assignments, holidays, leaves. No code changes needed.

Also included: roster approval workflow (draft → pod lead review → published), notifications log when a published roster changes, CSV export, light and dark themes.

---

## Tell us how you think

### 1. How did you model employees, brands, processes, pods and their relationships?

- **Process is the unit of coverage.** A brand has one or more processes. Each process carries its own *operating calendar* (which weekdays it runs, whether it closes on public holidays), *shift*, *minimum headcount*, and optional minimums for a weekday (`Fri=2`) or a date (`2026-12-24=3`).
- **Assignment is the relationship.** An employee is linked to a process as **owner** (primary) or **backup**. This one table expresses every staffing pattern in the brief:
  - single-resource brand = one employee owning every process of the brand;
  - multi-employee brand = owners spread across processes, or several owners on one process;
  - employee on several brands = several assignments;
  - floaters = backup-only assignments.
- **Pods** group employees and name a lead. They do not affect coverage, only views, approvals and notifications.
- **Brand calendar and employee schedule are separate things.** The brand side is the process calendar and requirement. The employee side is: automatic offs, weekly off, public-holiday off, leave and comp-off (an overlay from the `leaves` table), unavailable weekdays (hard) and preferred off days (soft).
- Employees with no owned process follow the processes they back up. A roster cell is `W`, `WO`, `PH`; `L` and `CO` are overlays, so removing a leave brings back the underlying plan.

### 2. How does the system generate a roster and decide it satisfies the constraints?

**Generation** (`generate` in `engine.js`, deterministic, runs in about 100 ms for 36 people):

1. Fill automatic offs: days when none of an employee's processes operate (Sunday for Mon–Sat processes, holidays for holiday-closed ones) become `WO`/`PH`. A Sunday closure counts as that week's weekly off.
2. Leave, comp-off, unavailable weekdays and locked manual edits are fixed.
3. For each Monday–Sunday week, give every employee who still needs a weekly off one. Employees are handled **most-constrained first** (fewest safe days).
4. For every candidate day the engine **re-evaluates coverage for the whole company** with that person off. A day is safe only if it creates no new shortfall and does not push their run of working days past 6.
5. Among safe days it scores: preferred off day, spare cover, same pattern as last plan (stability), same weekday as last week, fair share of weekend offs, spread within a pod.
6. If no safe day exists, the weekly off is still placed where it hurts least and the shortfall is reported. **Mandatory coverage outranks a preference, and the roster is never silently invalid.**
7. A final pass enforces the consecutive-day limit, and a repair pass swaps weekly offs within a week to clear remaining shortfalls.

**Validation** (`validate`) is independent of the generator, so it also checks manual edits and imported data. Coverage for a process-day = owners working + manual covers + backups deployed. A backup can serve several processes of *one* brand, never two brands on the same day, and not while an owned process in another brand has an overlapping shift.

| Severity | Rules |
|---|---|
| Mandatory | coverage shortfall (no one available / below minimum), no weekly off in a full week, more than 6 days in a row, working an unavailable weekday, process with no owner |
| Warning | overlapping shifts across brands, 7-day process without headcount for weekly offs, one absence creating gaps in several brands, manual work on closed days, employee missing from roster |
| Preference | weekly off not on a preferred day |
| Info | worked a public holiday (comp-off owed) |

### 3. How did you handle single-resource brands versus brands with multiple employees?

- A single-resource brand has no internal redundancy, so every weekly off, leave or comp-off of its owner is a potential gap. The model therefore treats **backups as first-class**. The engine flags a 7-day single-owner process with no backup (`HEADCOUNT` warning) before any roster exists, and the generator places the owner's weekly off on a day their backup can cover, or on a day the brand is closed.
- For multi-employee brands the same coverage maths applies per process. If one of three employees is out, the remaining owners and backups are evaluated against each process separately, and the *Changes* tab shows whether coverage holds.
- Backups are shared across brands, so the engine guards against double-booking: a floater counted for Brand A is not also counted for Brand B on the same day.
- When a gap cannot be avoided the resolver offers ranked, simulated fixes: add an already-working person as cover, swap a weekly off within the week, or call someone in on an off day (comp-off owed). Only fixes that clear the gap without creating new mandatory conflicts are shown.

---

## Assumptions

- One weekly off per Monday–Sunday week. Month-edge weeks with fewer than 5 days need none, but the 6-day run limit still applies. A week containing two or more leave/holiday days needs no separate weekly off. All of these are in `settings` and easy to change.
- Working a public holiday earns a comp-off (shown as info). Leaves and comp-offs are treated as approved inputs.
- Previous-month carry-over is not modelled; each month starts a fresh run count.
- Shifts are coarse windows (Morning, General, Evening, Night). Two brands on the same person must not overlap.
- Holidays in the sample are national ones only; regional holidays can be added in *Setup → Holidays*.

## Project layout

```
index.html        entry point (dev)
style.css
src/engine.js     scheduling + validation + suggestions (pure JS)
src/data.js       sample dataset
src/app.js        UI
tests/            node --test
build.js          bundles to dist/index.html
scripts/          Playwright helpers used for screenshots
APPROACH.md       short approach note
```

## Ideas not built

Multi-month carry-over, per-employee shift rotation, optimisation (ILP/CP-SAT) for tighter plans, multi-user persistence with a backend.
