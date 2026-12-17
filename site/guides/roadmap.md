# Plan the roadmap

`roadmap` decides which release each open Feature belongs to; PBIs and Bugs are not proposed, their milestone is set at merge (one without a parent issue may be planned by hand with `/github-milestone assign`; `roadmap` then shows it in its milestone). It proposes `M<nnn>` milestones, asks the open decisions, sets the milestones after approval and keeps `ROADMAP.md`. It is user-invoked; `/roadmap help` prints its usage. `planner` creates the issues and asks for a milestone only for the Features it creates.

## The path

```text
/roadmap
```

1. **Read.** The open issues with size, parent, blockers and milestone come from GitHub; nothing is stored.
2. **Propose.** A table ordered by the blocked-by graph: a blocker lands in the same or an earlier milestone than the Features it blocks. PBIs and Bugs count towards their Feature with size and blockers; one without a Feature is listed as `unplanned, ships at merge`, or in its milestone when it already has one. A decision PBI of a map (`decision:<type>`) is a question, not work: it is not listed, and its Epic's row counts it (`2 decisions open`). Size fills a release. Existing open `M<nnn>` come first; a new one is marked `(new)`.
3. **Decide.** Open points (scope per release, missing size, `needs-decision`, cycles) go to `grill-me`. Unresolved Features stay out.
4. **Set.** After you approve the table, the milestones are set and a missing `M<nnn>` is created.
5. **Write.** `ROADMAP.md` is shown as a diff first and written only after your approval. Generated parts sit between `roadmap:begin` and `roadmap:end` markers; your own text outside them is never changed.

Nothing is changed before you approve a proposal. `roadmap` never renames or closes a milestone; that is `github-milestone` at release time.

## Next

Deliver a milestone as described in [Release a milestone](release.md).
