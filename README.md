# Natan Muleta portfolio

Portfolio site with a playable Texas hold'em table. The rules engine and the animation are separate: each move returns the new game state plus a list of steps, and the page plays those steps in order.

- `engine.js`: poker rules, hand ranking and the dealer's decisions, with no page code
- `app.js`: table, animation queue and page interactions
- `tests/`: engine tests, run with `npm test`

It is a static site with no build step. To view it locally, serve the folder:

```
python -m http.server 4173
```
