# rubiks-cube-solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/pasmaeldo/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/pasmaeldo/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A Rubik's Cube solver in Node 22, standard library only: Herbert Kociemba's two-phase algorithm, written from scratch. Phase 1 drives the cube into the subgroup G1 (twist, flip, slice coordinates); phase 2 solves inside G1 (corner permutation, U/D edge permutation, slice permutation). Both phases are IDA* with pruning tables built by breadth-first search, strengthened by combined tables (twist×flip, twist×slice, flip×slice, corner-perm×slice, edge-perm×slice) shipped under `tables/`. Search runs on a fixed node budget — never wall-clock — so two runs answer byte for byte the same.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `/input/<id>/cube.txt` for the ten cubes of a set and writes `/output/<id>/solution.txt` for each: a whitespace-separated move string in the half-turn metric (U, U2 and U' each count one move).

---

<sub>Entered on [make.fun](https://make.fun/?ref=seca0d54&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
