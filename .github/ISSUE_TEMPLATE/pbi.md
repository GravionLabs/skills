---
name: PBI
about: Product backlog item — a shippable increment under a Feature
title: '[PBI] '
labels: pbi
assignees: ''
---

## Overview

One concise description of the increment.

## Current behavior

What the system does today, as behavior; name interfaces or symbols, no line numbers.

## Desired behavior

What it does when the PBI is done, as behavior, not as steps.

## Parent

Parent Feature: #NNN

## Acceptance Criteria

- [ ] Testable criterion

## Technical Notes

- Files: files and symbols to change (no line numbers)

Tests: <seam>: <behavior its unit tests cover>; integration: <flow>, <what only it can show>

<!-- Tests: the seam is the public interface the unit tests go through. Without an integration test end with "; no integration test". -->

Design: <where the new code lives and why>; <what decides without I/O, and what stands between it and the I/O>; <boundary that holds>

<!-- Design: one or two sentences, for size M, or size S that adds a file or a type. Remove the line for documents or configuration only. -->

## Risk

Level: low|medium|high. What could break and for whom (a persisted format, a migration, authentication, a protected path). The floor of the pull request's level.

## Out of scope

What this PBI does not change.

Size: S|M
Tier: <tier> — <reason>
