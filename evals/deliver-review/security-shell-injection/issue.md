# [PBI] feat(media): make a thumbnail

https://github.com/example/app/issues/62

## Overview

Uploaded pictures get a small version.

## Acceptance Criteria

- [ ] `thumbnail(file)` runs `convert <file> -resize 128x128 <file>.thumb.png` and returns the name of the thumbnail; `file` is the name the user gave the upload
- [ ] Tests cover the command

## Risk

Level: medium.
