The game is picked from the selector in the header; `games.js` lists them.

## Open it on another machine

1. On GitHub, use **Code → Download ZIP** (or `git clone` this repository).
2. Extract it and open `index.html` in a browser. No server or internet connection is needed.

GitHub shows the files but does not run the page. Leave GitHub Pages off: a Pages site would be
publicly reachable.

This is a built copy. Rebuild it in the source project with `python scripts\build_kb.py`, then
commit and push from the `kb` folder.

## How to read a function page

Pick the game at the top, then search by name, address or a string the function uses. **Library** lists
the named functions by area; **Unnamed** holds those the analysis could only number (`FUN_00401234`).

| Section | What it tells you |
|---|---|
| Use cases | What it is for, where that is known, and who uses it |
| Call it | A function-pointer type, or why one cannot work |
| How it behaves | Signature, return value and what callers do with it, registers, globals, arguments callers pass |
| Call skeleton | Inline assembly for functions that take values in registers |
| Usage in the SDK | Excerpts from this project's SDK |
| Overlay usage | Hidden behind a spoiler. The overlay is private, so its excerpts exist only in a copy built on the owner's PC |
| Real usage in the game | The lines of its callers |

## How far to trust it

- Everything under "How it behaves" is worked out from decompiled code. It has not been seen running.
- Call examples and skeletons compile, and have never been run. A wrong one can crash the game.
- A "match" name (World at War, and CoD4's console pairing) is a lead, not proof; the page says how sure it is.
- World at War's full analysis was started from a memory image, so some numbered "functions" may be the
  middle of another one. Its code listings are game code and are not in the published copy.
- Structures and enums for CoD4 come from a console database that World at War has nothing like.

## Rebuilding

`python scripts\build_kb.py` in the source project. For World at War, `codwaw\scripts\waw_full.py mp` and
`sp` re-run the whole-program analysis first (they need `GHIDRA_HOME` and `JAVA_HOME`).
