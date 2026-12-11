# AXON Games: real boards, screen readiness (DT3, BOARDS1, 2026-12-11)

Logic: `src/games/boards/` (pure, no screen, no storage, no timers). Public door: everything is exported from `src/games` (the index).

## Eleven games, four ways to play
| Game | Mode | Board | Win counts as correct when |
|---|---|---|---|
| chess | match vs AXON | 8x8, full rules | the player wins (draw = not correct) |
| draughts | match | 8x8 English, captures compulsory | the player wins |
| go | match | 5x5, 7x7 or 9x9 by tier, area scoring, komi | the player wins |
| reversi | match | 8x8 | the player has more discs |
| hex | match | 5, 7, 9 or 11 by tier, no swap | the player connects first |
| checkmate-in-one | puzzle | position from a seeded generator | the move is a checkmate |
| checkmate-in-two | puzzle | stored bank, 90 positions | the move forces mate next move |
| chess-tactics | puzzle | stored bank, 28 positions | the move wins the most material in 3 plies |
| chess-endgame-challenge | puzzle | stored bank, 60 positions | mate in one (tiers 1-7) or two (8-15) |
| chess-position-memory | recall | real position shown 3-12 s | the choice is right |
| blindfold-chess | blindfold | no board, moves as words | the choice is right |

## Truth measured
Chess rules: published perft on 5 positions (20, 400, 8,902, 197,281; 48 / 2,039 / 97,862; 14 / 191 / 2,812 / 43,238; 6 / 264 / 9,467; 44 / 1,486 / 62,379), all equal. Draughts perft 7 / 49 / 302 / 1,469 / 7,361 / 36,768, reversi perft 4 / 12 / 56 / 244 / 1,396 / 8,200, all equal. Hex: 200 full boards, exactly one winner each. Go: capture, suicide, ko, passes, scoring by hand-made positions. Puzzle banks re-solved by a second solver written in the test: 90 + 60 + 28 positions, 630 generated rounds.
Strength: tier 1 blunders 55% of the time at depth 1; tier 15 searches 4 plies (chess 3, hex and go 2). A tier-14 AXON beat the scripted player in the reversi and draughts check.

## Honest limits
- Chess AI is a plain alpha-beta with material and position terms: it is a fair sparring partner, not an engine. Tier 15 chess takes up to about one second per move on a development machine; phones will be slower. The screen must show "AXON is thinking".
- Go AI is shallow (2 plies with a no-eye-filling rule). It plays legal, sensible Go on small boards, not strong Go.
- Hex has no swap rule, so the first player has an advantage on large boards.
- Draughts engine can draw a won king endgame (80-ply rule); no repetition rule.
- Puzzle banks are finite (28 tactics). Mate in one is generated, so it never repeats.
- Not built: undo, move notation lists, clocks, saved games, online play, opening books, ratings.
- Colours: Hex uses Orange (AXON accent) and Light, never red and blue, because AXON adds no colours.
