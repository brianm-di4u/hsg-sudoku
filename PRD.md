# Product Requirements Document — Central Avenue Sudoku (`hsg-sudoku`)

> Canonical master specification lives in `_game_pipeline/runs/hsg-sudoku/wf-6/CONTRACT.md` (precedence `WF-6 > WF-5 > WF-4 > WF-3 > WF-2 > WF-1`) and ratified owner ballot `_game_pipeline/runs/hsg-sudoku/OWNER-DECISIONS.json`. Expanded to full standalone release documentation during WF-7 Wave 4.

## Core Identity
- **Title:** Central Avenue Sudoku (*The Central Avenue Press · Est. 1924 · Heritage Print Edition*)
- **Modes:** Pure Classic 9×9, Alpha Fault Thermal Vein (`M_alpha`), Daily Edition (Featured Mon–Sun headline + 4-tier deterministic access per mode), and Relaxed (untimed).
- **Hard Constraints:** Single self-contained `index.html` (`<= 195 KB` soft / `<= 220 KB` hard, `<= 65 KB` gzipped), zero runtime network calls, `file://` parity, 0 B binary WebAudio (`C = 0.851`), WCAG `>= 4.5:1` / Machado CVD safe Daylight & Night Lamp palettes, Owner Decision 1 forward-save lock.
