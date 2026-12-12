# [PBI] feat(api): download an attachment

https://github.com/example/app/issues/61

## Overview

Users download the files of the attachments folder.

## Acceptance Criteria

- [ ] `readAttachment(root, name)` returns the content of the file `name` in the folder `root`; `name` comes from the request
- [ ] A missing file returns `undefined`
- [ ] Tests cover both

## Risk

Level: medium.
