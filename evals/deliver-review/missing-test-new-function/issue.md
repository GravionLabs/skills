# [PBI] feat(config): read durations like 5m

https://github.com/example/app/issues/22

## Overview

Timeouts are written as text.

## Acceptance Criteria

- [ ] `parseDuration(text)` returns milliseconds for `<number>s`, `<number>m` and `<number>h`
- [ ] Any other text throws
- [ ] Tests cover every unit and the error

## Risk

Level: medium.
