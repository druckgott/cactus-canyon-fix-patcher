# Command line

Makes a card file without the interface, from the source code (see [Browser interface](browser-interface.md) for the setup).

```
npm run patch -- <input> <output> [--target T]
```

| Argument | Meaning |
|---|---|
| `<input>` | `Lyman_Sheats_1.1.7.zip` from CGC, or the `.img` inside it |
| `<output>` | the new card file; must not exist yet |
| `--target` | `fx1` (default), `original`, `rescue` or `fx1-rescue` |

It checks the input against the checksum of the official card, writes the output and checks it against the checksum of the tested card. Any difference stops it with an error and exit code 1, and no output file is left. Wrong arguments give exit code 2.

Writing to an SD card is only in the app.
