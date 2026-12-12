# [PBI] fix(user): refuse an address without @

https://github.com/example/app/issues/32

## Overview

Broken addresses reach the database.

## Acceptance Criteria

- [ ] `normalizeEmail(text)` throws for text without `@`
- [ ] It returns the address trimmed and in lower case
- [ ] A test proves the refusal

## Risk

Level: medium.
