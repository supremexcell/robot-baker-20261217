# robot-baker-20261217

[![make.fun bounty](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef)
[![rank](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/supremexcell/robot-baker-20261217/rank.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef)
[![reward](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/supremexcell/robot-baker-20261217/reward.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef)

Entry for the make.fun bounty "One Image: A Friendly Robot Trying to
Bake Bread": a single square 1024x1024 picture of a tiny, earnest
kitchen robot dusted in flour, proudly holding a hilariously lopsided
loaf of sourdough bread overhead like a trophy.

`main.ts` (Node 22, standard library only) validates the shipped
`entry.png` — PNG signature, every chunk CRC, exactly 1024x1024, at
most 1,048,576 bytes — then copies it to the output directory and
verifies the copy is byte-identical via SHA-256.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=/output node main.ts
```

This writes `/output/entry.png`. `MAKEFUN_OUTPUT_DIR` defaults to
`/output` when unset. The program clears only the contents of the
output directory, never the directory itself, and exits non-zero with
a clear message if the image fails any check.
