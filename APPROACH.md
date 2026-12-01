# Approach note

**Problem.** Weekly offs, leaves and holidays are personal; coverage is a property of a brand's process. A roster is valid only if every process has enough people on every day it operates. So I made *process-day coverage* the central object and treated each employee's schedule as something that must satisfy it.

**Model.** Pods → employees. Brands → processes. An *assignment* (owner or backup) links employee and process. Each process has its own operating calendar, shift and minimum staffing (with weekday and date overrides). This one relation covers single-resource brands, multi-employee brands, shared processes, employees on several brands and floaters, and all of it is editable in the UI.

**Generator.** Deterministic constraint-driven scheduler. Automatic offs (days a person's processes are closed) come first, then weekly offs are placed most-constrained-first. Each candidate day is tested by recomputing company-wide coverage with that person off. Safe days are ranked by preference, spare cover, stability and fairness. If nothing is safe the least harmful day is used and the gap is reported, so a roster is never silently wrong. A repair pass swaps offs inside a week to remove leftovers.

**Validator.** Separate from the generator, so manual edits are checked too. Distinguishes mandatory rules (coverage, weekly off, 6-day limit, availability) from warnings (shift overlap, headcount risk, ripple across brands) and preferences. Backups are resolved per day with a "one brand per day" rule to avoid double-counting floaters.

**Change handling.** A change (leave, comp-off, new date requirement, calendar change) is previewed on a copy: new conflicts if only flagged, and the result of a *stable* re-plan, which keeps every unaffected weekly off and reports how many cells moved. The resolver proposes ranked cover, swap or call-in options, each simulated before it is offered.

**Why not an optimiser?** An ILP/CP-SAT model could give tighter plans, but this approach is explainable (every gap names who is out and why), instant in the browser, and easy to extend with new rules. The validator is the source of truth either way, so a solver could be swapped in later.

**Use of AI tools.** Built with an AI coding assistant for scaffolding and iteration. Design decisions, rule semantics and test cases were specified and checked by hand against the brief (12 engine tests plus browser flow checks).
