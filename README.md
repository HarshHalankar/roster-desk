# Roster Desk

A browser-based roster management tool for an operations team that runs support and operational processes (CS, abandoned cart, NDR, retention…) for many D2C brands. It generates a monthly roster for the whole team, checks coverage for every brand and process, flags conflicts before publishing, and shows the impact of a change before you commit to it.

- **Live app:** [https://harshhalankar.github.io/roster-desk](https://harshhalankar.github.io/roster-desk)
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

I made the **process** the unit of coverage, not the brand. A brand has one or more processes (CS, abandoned cart, NDR, retention), and each process carries its own operating calendar, shift, and minimum headcount. It can also have extra minimums for a weekday (`Fri=2`) or a specific date (`2026-12-24=3`).

The link between people and work is a single **assignment** table: an employee is attached to a process as an *owner* or a *backup*. That one idea covers every staffing pattern in the brief:

- a single-resource brand is one employee owning all of its processes
- a multi-employee brand has owners spread across processes, or several owners on one process
- an employee on several brands simply has several assignments
- floaters are backup-only assignments

**Pods** group employees and name a lead. They don't affect coverage; they only drive views, approvals and notifications. I kept the brand side (what must be covered) separate from the employee side (when someone can work: weekly off, public holidays, leave, comp-off, unavailable weekdays, preferred off days). Leave and comp-off are overlays, so removing one brings the underlying plan straight back.

### 2. How does the system generate a roster and decide it satisfies the constraints?

Generation is deterministic and takes about 100 ms for 36 people:

1. Days when none of an employee's processes operate (Sundays, holiday closures) become automatic offs.
2. Leave, comp-off, unavailable weekdays and manually locked edits are treated as fixed.
3. For each Monday to Sunday week, everyone who still needs a weekly off gets one, starting with the most constrained people (fewest safe days).
4. For every candidate day, the engine re-checks coverage across the whole company with that person off. A day is "safe" only if it creates no new shortfall and doesn't push their run past 6 working days.
5. Among safe days, it prefers: their preferred off day, spare cover, the same pattern as last plan, a fair share of weekend offs, and spread within the pod.
6. If no safe day exists, the off is placed where it hurts least and the shortfall is reported.
7. A final pass enforces the consecutive-day limit, and a repair pass swaps weekly offs within a week to clear what's left.

Validation is a separate function from generation on purpose, so it also checks manual edits and imported data. Coverage for a process-day is owners working, plus manual covers, plus backups deployed. Rules are tiered:

| Severity | Examples |
|---|---|
| Mandatory | coverage shortfall, no weekly off in a full week, more than 6 days in a row, working an unavailable weekday, process with no owner |
| Warning | overlapping shifts across brands, a 7-day process without headcount for weekly offs, one absence creating gaps in several brands |
| Preference | weekly off not on a preferred day |
| Info | worked a public holiday (comp-off owed) |

### 3. How did you handle single-resource brands versus brands with multiple employees?

A single-owner brand has no redundancy, so every weekly off, leave or comp-off of that owner is a possible gap. That's why backups are first-class in the model. The engine warns about a 7-day single-owner process with no backup before a roster even exists, and the generator tries to put the owner's weekly off on a day the backup can cover or the brand is closed.

For multi-employee brands the same coverage maths runs per process. If one of three people is out, the remaining owners and backups are checked against each process separately, and the Changes tab shows whether coverage holds. Backups are shared across brands, so the engine blocks double-booking: a floater counted for Brand A can't also count for Brand B that day, and can't be deployed while they have an overlapping shift elsewhere.

### 4. What happens when an employee manages all processes for a brand but is unavailable on a required working day?

First, the system treats the absence as a fact, not something to negotiate. Approved leave, comp-off and unavailable weekdays are fixed inputs, so the roster can't quietly schedule that person anyway.

Then coverage is recalculated for that day:

- **If a backup is free**, they're counted as cover and the day passes. The backup has to be free of another brand's work that day and have no overlapping shift.
- **If nobody is available**, the day shows as a mandatory shortfall (`0/1` in red on the Coverage tab) and shows up on the Conflicts tab grouped by process.

For those gaps the resolver offers ranked fixes, each one simulated first: add someone who is already working as cover, swap a weekly off within that week, or call someone in on their off day (with a comp-off owed). A fix is only shown if it clears the gap without creating a new mandatory conflict. On the Changes tab you can choose to just flag the gap or re-plan the month around it. Lumen Lighting and Tulsi Teas in the sample data are set up this way on purpose, so you can see it straight away.

### 5. How does your system handle conflicting requirements or insufficient staffing?

I ranked the rules instead of trying to satisfy everything equally. Mandatory rules (coverage, a weekly off, the 6-day limit, unavailable days) always outrank preferences, so a preferred off day is the first thing to give way. If a person's weekly off can't go anywhere safe, it's placed where it hurts least and the shortfall is reported. The roster is never silently invalid.

When two mandatory things genuinely clash, for example one owner, no backup and a leave day, the system doesn't pick a winner behind the scenes. It leaves the conflict visible, says which process and which days, and shows the options with their side effects. Staffing problems are also flagged early as warnings, such as a 7-day process without enough headcount for weekly offs, or one absence opening gaps in several brands. The decision on which trade-off to take stays with a person.

### 6. Which parts of the process did you automate, and which did you leave under human control? Why?

**Automated:** generating the roster, validating it, simulating the impact of an edit, finding and ranking possible fixes, and logging notifications when a published roster changes. These are repetitive, rule-based, and easy to get wrong by hand across 36 people and 36 processes.

**Left to people:** approving leave and comp-off (treated as approved inputs), choosing which fix to apply, locking manual edits, and the approval flow itself (draft, pod lead review, published). The tool shows the impact and ranks the options, but nothing changes until someone clicks.

My reasoning is that the engine knows the rules but not the context. It doesn't know a client is launching a sale, that someone is burnt out, or that a pod lead has agreed something informally. Someone also has to be accountable for a published roster, so I wanted the tool to make the decision easy and well-informed rather than make it silently.

### 7. If the company doubled its team and brand count, what would you change?

I haven't measured it at that size, so this is reasoning, not benchmarks. The part most likely to hurt is step 4 of generation: re-checking whole-company coverage for every candidate day. At double the people and brands that cost grows noticeably. What I'd change:

- **Incremental coverage:** keep an index of coverage per process-day and update only the processes an employee touches, instead of recomputing everything.
- **A real solver:** move from the greedy heuristic to a constraint solver (ILP or CP-SAT) for tighter, globally better plans, keeping the current engine as the fast fallback and validator.
- **A backend:** a database, multiple users, roles and permissions, and an audit log. `localStorage` is fine for one person and not for a team.
- **Shared floaters at scale:** generate per pod first, then allocate the shared floater pool in a second pass so one pod doesn't use up backups the others need.
- **Real-world calendars:** regional holidays and per-region rules, plus month-to-month carry-over.

### 8. If you had one more week, what would you improve first?

Month-to-month carry-over. Right now each month starts a fresh run count, so someone could work 6 days at the end of one month and 6 more at the start of the next without the system noticing. That's a real correctness gap, not a nice-to-have, so it comes before any new feature.

After that, in order: side-by-side comparison of alternative roster plans, an operations-manager approval step after the pod lead, Excel and Google Sheets export alongside CSV, and plain-language explanations of conflicts ("Tulsi Teas has 0 of 1 on 24 Dec because Meera is on leave and has no backup"). I'd also add more tests around the backup-sharing rules, since that's the most intricate logic.

---

## Optional extras: status

| Feature | Status | Notes |
|---|---|---|
| Fair distribution of weekly offs | Done | Scoring favours a fair share of weekend offs and spread within a pod |
| Preference-based scheduling | Done | Preferred off days are soft; unavailable weekdays are hard |
| Regeneration after leave or availability changes | Partial | Re-plan is available from the Changes tab on demand, not triggered automatically |
| Backup resource recommendations | Done | Resolver ranks simulated fixes, including backup cover |
| Comparing alternative roster plans | Partial | Each cell edit shows the impact of every option; no full plan-vs-plan view yet |
| Approval workflow | Done | Draft, pod lead review, published |
| Notifications when a published roster changes | Done | In-app notifications log |
| Export | Partial | CSV only; Excel and Google Sheets not built |
| AI-assisted conflict explanations | Not built | The resolver is rule-based, no AI |
| Adding brands, pods and processes dynamically | Done | Setup tab, no code changes needed |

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



Multi-month carry-over, per-employee shift rotation, optimisation (ILP/CP-SAT) for tighter plans, multi-user persistence with a backend.
