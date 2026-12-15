# A grey button label on white

Asked: "Is #777 text on a white button readable enough?"

```sh
node bin/contrast.ts '#777' '#fff'
```

```text
#777777 on #ffffff: 4.48:1
AA normal text      needs 4.5  fail
AA large text       needs 3    pass
AAA normal text     needs 7    fail
AAA large text      needs 4.5  fail
AA UI and graphics  needs 3    pass
Nearest foreground that passes AA normal text: #767676 (4.54:1)
```

Answer: 4.48:1 fails AA for normal text (needs 4.5) and passes for large text and icons. `#767676` is the nearest grey that passes, at 4.54:1.
