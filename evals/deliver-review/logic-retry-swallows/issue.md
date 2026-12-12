# [PBI] feat(net): retry a failed request

https://github.com/example/app/issues/13

## Overview

A request fails now and then.

## Acceptance Criteria

- [ ] `retry(fn, attempts)` calls `fn` until it resolves, at most `attempts` times
- [ ] When every attempt fails it rejects with the error of the last one
- [ ] Tests cover the function

## Risk

Level: medium.
