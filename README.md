# Rubik's Cube Solver — make.fun bounty

[![Rubik's Cube Solver](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/mekmek02/rubiks-cube-solver-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/mekmek02/rubiks-cube-solver-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

Entry for the [Rubik's Cube solver bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) (pot $175 USDC, fee $0).

## Approach

Kociemba two-phase, implemented from scratch in a single self-contained
`main.ts` (Node 22, no dependencies, no install, no network):

- **Cubie model** — corners/edges with orientation, all 18 moves derived
  from cube geometry.
- **Kociemba coordinates** — twist (2187), flip (2048), slice (495),
  corner/edge/slice permutations, with BFS pruning tables built at runtime.
- **Two-phase search** — phase 1 reaches the G1 subgroup, phase 2 solves
  inside it with G1 moves only. A single phase-1 enumeration tries the
  shortest phase-2 solution at every G1 state.
- **6 frames** — the search runs in 3 rotation axes × original/inverse and
  keeps the shortest solution. Different frames give different G1
  decompositions, which is worth several moves per cube.

Every search is capped by a fixed node budget (10,000,000 nodes per frame),
never by the wall clock, so two runs on the same set produce byte-identical
output.

## Practice-set score

**728,407** on the kit practice set (house baseline two-phase 1.0.0:
564,967; optimal: 843,270). Solutions: 16–20 moves per cube, all solved,
total runtime ~24 s locally for the whole set of 10 (limit 60 s).

## Run locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
