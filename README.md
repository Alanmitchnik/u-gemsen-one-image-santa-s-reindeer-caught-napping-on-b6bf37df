# Santa's Reindeer, Caught Napping on the Job

![make.fun entry](https://make.fun/badge/u-gemsen-one-image-santa-s-reindeer-caught-napping-on-b6bf37df)

A wordless Christmas Eve picture, drawn by a program: the reindeer has
curled up asleep inside the sleigh, on top of the presents, harness half
slipped off and dangling over the side. Santa stands in the snow holding
the empty reins, one boot tapping, while an alarm clock rings at nobody.

`main.ts` draws the whole scene procedurally into an RGBA buffer
(ellipses, polygons, thick strokes, sagging bezier reins) and encodes a
1024x768 PNG by hand (zlib deflate + table-driven CRC32, no
dependencies), writing it to `MAKEFUN_OUTPUT_DIR` or `/output` as
`entry.png`.

Run it with Node 22.18 or later:

```sh
MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
```
