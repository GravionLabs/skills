# current, list, <name>

`current` → the lowest open `M<nnn>` (legacy: an open `x.y.z` title above `latestTag` comes first). `current: null` → print `hint` and stop. Otherwise render it as a milestone detail (below).

`current` and `<name>` (a milestone detail): one header line `<title> (<state>) · due <dueOn or —> · <closed>/<open + closed> closed (<progress> %)`, then one table of the open issues (those of the milestone plus the open PBIs and Bugs below its Features):

| Group            | Issue     | Note                    |
| :--------------- | :-------- | :---------------------- |
| ready            | #12 title |                         |
| blocked          | #13 title | blocked by #11, o/ci#10 |
| needs-decision   | #14 title |                         |
| needs-refinement | #15 title |                         |
| claimed          | #16 title | @login                  |
| ready            | #17 title | via #9                  |

Order the rows ready, blocked, needs-decision, needs-refinement, claimed; a blocker with `repository` is written `<repository>#<number>`, else `#<number>`; an issue with `via` adds `via #<feature>` to its note; omit empty groups; write `no open issues`, not an empty table. `shipped[]` non-empty → a line `Shipped: #a title, #b title` (the closed PBIs and Bugs of the milestone). `warnings[]` non-empty → a `Warnings` list below the table: `epic-in-milestone` as `Epic #n has a milestone, remove it`. `releasePr` set → end with `Release PR: #<number> <url>`.

`list` → one table `Milestone | State | Open | Closed | Progress | Due | Tag`, in the script's order (legacy semver, then M number, other titles last); `Tag` is `v<version>` (the version in the parentheses, legacy: the title) when `tagged`, else `—`. Below it `Latest release: <latestTag>`.

## Gotchas

- Each open issue appears in one group only, in the precedence `needs-decision`, `needs-refinement`, blocked (open blockers), claimed (any assignee), ready. Pull requests are never listed. Below a Feature only PBIs and Bugs of the same repository are added; `closed` and `progress` count the issues of the milestone only.
- The release PR comes from `github-release` (`scripts/Get-ReleaseState.ps1`); without that skill installed `releasePr` is null.
