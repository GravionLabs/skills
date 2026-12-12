# [PBI] feat(api): name of an attachment

https://github.com/example/app/issues/73

## Overview

The download header needs a safe file name.

## Acceptance Criteria

- [ ] `safeName(name)` returns the last path segment of `name`, where `/` and `\` both separate segments
- [ ] For an empty result, `.` and `..` it returns `download`
- [ ] Tests cover a path, a Windows path and the fallback

## Risk

Level: medium.
