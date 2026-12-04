# Core Mechanics Specification — Central Avenue Sudoku (`hsg-sudoku`)

> Master mechanics specification anchored to `wf-1/CONTRACT.md` and `wf-6/CONTRACT.md`. Updated incrementally through WF-7 Waves 1–4.

- Fixed 180°-symmetric `M_alpha` Alpha Fault constellation: `[(1,1),(1,5),(2,7),(5,2),(4,4),(3,6),(6,1),(7,3),(7,7)]` (0-indexed).
- 5 paper-authentic verbs: Inscribe, Pencil, Rub/Rewind, Scan, Consult.
- Shared fixed-point `human-solver.js` (T1..T4, Classic-before-Vein, zero guessing, zero Unique Rectangles) driving both build-time grading and runtime 4-stage Smart Hints with `hintEliminatedMask[81]`.
- `R5b` Visible-State Sensory Firewall (zero hidden-solution leaks on sweeps, digit retirement, or Conflict-First).
