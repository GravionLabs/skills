# [PBI] feat(blog): cap the length of a slug

https://github.com/example/app/issues/21

## Overview

Long titles give unusable URLs.

## Acceptance Criteria

- [ ] `slug(title, max)` cuts the slug to at most `max` characters
- [ ] A cut slug never ends with `-`
- [ ] Tests cover the cap and the trailing `-`

## Risk

Level: medium.
