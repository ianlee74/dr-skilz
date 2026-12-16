# Plan for #27: Review meter misalignment

1. **Add failing renderer checks.**
   - Files: `tests/renderer.mjs`.
   - In the review section, right after `await p.locator(".scorecard").waitFor();` (around line 678):
     - For each `.scorecard .bar`, collect the rounded `top` and `height` of every `<i>` and assert they are all equal.
     - Assert every `.scorecard .bar i.on` has computed `marginTop` `"0px"`.
     - Assert `.scorecard .overall b` has computed `marginTop` `"0px"`.
   - After `await p.getByText("The file changed since this review.").waitFor();` (around line 751), assert that paragraph's computed `marginTop` is `"10px"`.
   - Check: `npm run build && npm run test:renderer` fails on the meter alignment and overall-margin assertions (red row's filled blocks are 10px lower; overall `b` has 10px).

2. **Scope the review message rule to paragraphs.**
   - Files: `src/style.css`.
   - Change `.review .warn, .review .bad { margin: 10px 0 0; }` (around line 1706) to `.review p.warn, .review p.bad { margin: 10px 0 0; }`.
   - Check: `npm run build && npm run test:renderer` passes; `npm test` passes.

3. **Look at it.**
   - Files: none.
   - `npm start`, open a skill, run a review with mixed scores. Red, yellow and green rows line up with the grey blocks; the overall number sits in the same place for every colour; the stale warning keeps its gap above the scorecard.
