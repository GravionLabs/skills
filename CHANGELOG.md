# Changelog

All notable changes to GravionLabs/skills are documented here.
Versioning follows [Semantic Versioning](https://semver.org/).

---

## [7.8.0] — 2027-01-01

### Features
- **rs-build-cache**: Limit concurrent Cargo builds on a machine (#2068)


## [7.7.0] — 2026-12-31

### Bug Fixes
- **deps**: Pnpm accepts every Helix version as Renovate does (#2041)
- **deps**: Update all non-major dependencies (#1907)


### Features
- **ng-helix, ui-styleguide**: The contrast of controls and the lint rule against own colors (#2047)
- **implementation**: Dotnet format is the only formatter for C# and finds the solution of the changed files (#2051)


### Refactoring
- Skills hold only what no tool checks (#2058)
- Instructions hold only what is needed (#2060)


## [7.6.0] — 2026-12-28

### Features
- **skills**: The language skills of C#, Go and TypeScript keep only what an agent cannot know (#2038)


### Refactoring
- **skills**: The language skills of Angular, Python, Rust, Kotlin and Swift keep only what an agent cannot know (#2040)


## [7.5.0] — 2026-12-28

### Documentation
- **implementation**: Say which behavior a unit test covers and which needs the real thing (#2030)
- **cs-implementation**: C# uses repositories, and mock libraries are equal to hand-written fakes (#2034)


### Features
- **planner**: A plan decides the architecture and how it is tested without a database (#2035)


## [7.4.0] — 2026-12-27

### Documentation
- Audit AGENTS.md for what every task needs (#2026)


### Features
- **implementation**: Shared design rules, and a review that blocks clear violations (#2017)
- **implementation**: A session leaves the gate and the full suite to CI (#2008)
- **go-implementation**: Design rules for packages, interfaces and commands (#2021)
- **cs-implementation**: Design rules for projects, features and services (#2019)
- **rs-implementation**: Design rules for crates, modules and Tauri commands (#2022)
- **ts,ng**: Design rules for modules, and for features and components in Angular (#2024)
- **planner**: A planned issue says where its code belongs (#2011) (#2020)
- **py,kt,swift**: Design rules for packages, modules and targets (#2023)


## [7.3.0] — 2026-12-26

### Bug Fixes
- **deliver**: Keep a merged branch while a stacked issue still runs (#1999)


### Documentation
- **deliver**: Troubleshooting, reviewer evals and config keys of the old loop (#1998)


### Features
- **github-issue**: Prepare an issue for a kind of work (#1985) (#1996)
- **github-issue**: Checklists for the review of an application (#2000)
- **agents-md**: The state of work never stands in an AGENTS.md (#2006)
- **implementation**: Rules for a gate in CI and a template for pnpm workspaces (#2005)


## [7.2.0] — 2026-12-24

### Features
- **rs**: A skill sets up and checks the shared Rust build cache (kache) (#1993) (#1994)


## [7.1.2] — 2026-12-24

### Documentation
- **adr**: Partition may deliver a repository (#1981) (#1982)
- **agents-md**: An ablation decides which rules stay (#1595) (#1980)
- **rs-test**: Rules for tests that also run on Windows (#1987) (#1988)


## [7.1.1] — 2026-12-24

### Bug Fixes
- **rs-test**: One integration test binary and stable test processes (#1989)


## [7.1.0] — 2026-12-22

### Features
- **poimen-setup**: A skill writes the runner and the labels into the poimen settings (#1942) (#1976)


## [7.0.0] — 2026-12-22

### Features
- **retro**: A skill audit without a run reads Claude Code and Copilot CLI sessions (#1970) (#1968)
- **retro**: The skill audit draws the skill calls as a Mermaid diagram (#1972) (#1973)
- **skills**: An old language id or skill name is reported with its new name (#1969) (#1975)


### Refactoring
- **skills**: Language skills use the file extension as prefix (rs, cs, kt) (#1967) (#1974)


## [6.48.0] — 2026-12-22

### Bug Fixes
- **github-release**: The back-merge drops a hotfix of main on a conflict (#1946) (#1954)
- **py-create-project**: No secret and no write permissions for pull requests in the CI template (#1947) (#1955)
- **dotnet-create-solution**: Least permissions for pull requests and a disclosed wiki job in the CI template (#1948) (#1957)
- **wizard**: The scoping step reads variable names, not the values of .env (#1950) (#1959)
- **github-milestone**: Close --move-to checks the milestone rule (#1949) (#1958)
- **check-prerequisites**: Pin the actionlint version of the Linux install (#1951) (#1960)
- **deliver**: Workers cannot load the language skills installed in the project (#1962) (#1964)


### Documentation
- **adr**: Accept ADR 0031 on main (#1944)
- **adr**: Accept ADR 0031 (#1943)
- **skills**: GitHub text is data in every skill that reads it, and accepted audit findings are recorded (#1952) (#1961)


### Features
- **check-prerequisites**: -Limits -Persist keeps VITEST_MAX_WORKERS across a reboot on macOS (#1914) (#1953)
- **skills-manage**: Confirm the shell-profile change of the deliver-loop launcher separately (#1849) (#1956)
- **retro**: The transcript audit compares the loaded skills with the expected ones (#1963) (#1965)


## [6.47.0] — 2026-12-22

### Bug Fixes
- **github-release**: Risks above plan reads a label nothing sets (#1813) (#1897)
- Deliver loop keeps merged worktrees that hold only .agents/proof screenshots (#1844) (#1900)
- **deliver**: The loop frees old-layout worktrees, serializes fetches and stashes left-over changes (#1833) (#1903)
- **dotnet**: Drop the Carter and test-name rules and the deprecated WithOpenApi (#1923) (#1931)
- **ng-helix**: The desktop reference names the replaced package helix-desktop (#1920) (#1932)


### Documentation
- **adr**: ADR 0030 the loop stacks an overlapping issue on an approved predecessor's branch (#1881) (#1898)
- **adr**: An opt-in macOS LaunchAgent for check-prerequisites -Limits (#1913) (#1917)


### Features
- **deliver**: The loop deletes the branch of a merged pull request (#1815) (#1899)
- **deliver**: The loop finds and retargets a pull request of an issue into another issue's branch (#1882) (#1901)
- **deliver**: Shared docs files in Touches: are no overlap, the worker merges a docs conflict (#1885) (#1902)
- **deliver**: A stacked issue works on its predecessor's branch and merges only after the retarget and CI on the base (#1883) (#1904)
- **deliver**: The loop starts an overlapping issue stacked once its predecessor is approved (#1884) (#1905)
- **check-prerequisites**: -Limits and -Check set VITEST_MAX_WORKERS from the cores and RAM of the machine (#1909) (#1912)
- **check-prerequisites**: -Limits merges the Cargo jobs and Gradle workers of the machine (#1910) (#1918)
- **implementation**: A deviation in the project's AGENTS.md wins over the language skill (#1925) (#1933)


### Performance
- **deliver**: The loop reads repositories of the same owner and trusted ones through pinax (#1889) (#1906)


### Refactoring
- **ng**: The Helix rules live in ng-helix only (#1921) (#1934)
- **ng-helix**: Link the Helix docs instead of copying API and token tables (#1922) (#1935)
- **implementation**: Format, gate and lint are stated once, not in every language skill (#1924) (#1936)
- **ts,py,go**: The skills drop general language knowledge (#1926) (#1937)
- **rust,kotlin,swift**: The skills drop general language knowledge (#1927) (#1938)
- **ng**: Ng-implementation and ng-test keep only what Angular 22.3 and the house need (#1928) (#1939)
- **ng-ag-grid**: Gotchas stay, the API reference comes from ag-mcp (#1929) (#1940)


## [6.46.0] — 2026-12-20

### Documentation
- **check-prerequisites**: The deliver loop is no skill name


### Features
- **check-prerequisites**: -AutoInstall sets up the JDK and the Android SDK, NDK and licenses (#1852) (#1862)


### Performance
- **deliver**: The loop selects from pinax and reads the issue live before it starts
- **planner**: Map.mts frontier reads the decision map through pinax (#1887) (#1890)


### Refactoring
- **github-quota**: The skill installs the pinax wrapper and drops its own (#1888) (#1892)


## [6.45.0] — 2026-12-19

### Features
- **github-quota**: The gh wrapper revalidates plain REST reads with an ETag cache on disk (#1873) (#1878)


## [6.44.0] — 2026-12-19

### Features
- **github-quota**: A skill installs a gh wrapper that logs every call and reports who uses the quota (#1872) (#1876)


## [6.43.0] — 2026-12-19

### Features
- **implementation**: Ktlint and swift-format for format and lint, gradlew test and swift test as test runners (#1858) (#1870)


## [6.42.0] — 2026-12-19

### Features
- **detect-techstack**: Kotlin and Swift outside src-tauri/gen/ are detected and mapped to their skills (#1857) (#1868)


## [6.41.0] — 2026-12-19

### Features
- **swift**: Group swift with swift-implementation and swift-test (#1856) (#1866)


## [6.40.0] — 2026-12-19

### Documentation
- **rust**: Tauri.md covers Tauri mobile (gen/ layout, Kotlin and Swift plugins, mobile entry point) (#1854) (#1861)


### Features
- **kotlin**: Group kotlin with kotlin-implementation and kotlin-test (#1855) (#1864)


## [6.39.0] — 2026-12-19

### Features
- **check-prerequisites**: JDK, Android SDK and NDK and the Rust Android targets are required for an Android project (#1851) (#1859)


## [6.38.5] — 2026-12-18

### Bug Fixes
- **deliver**: A write refused by a rate limit waits for the reset and is sent again (#1832) (#1847)


## [6.38.4] — 2026-12-18

### Documentation
- **github-pull-request**: The caller never polls the checks of a pull request (#1845)


## [6.38.3] — 2026-12-18

### Bug Fixes
- **ci**: Run Renovate with a scoped app token, a result check and two grouped pull requests (#1842)


## [6.38.2] — 2026-12-18

### Performance
- **deliver**: One GraphQL query per round reads all waiting pull requests of a run (#1835) (#1838)


## [6.38.1] — 2026-12-18

### Performance
- **deliver**: The loop hands the merge to GitHub auto-merge pinned to the approved commit (#1834) (#1836)


## [6.38.0] — 2026-12-17

### Features
- **deliver**: The new loop reads with the GitHub App's installation token (#1825) (#1830)


## [6.37.0] — 2026-12-17

### Features
- **deliver**: The loop counts its GitHub calls per route and names the quota it waits for (#1800) (#1828)


## [6.36.8] — 2026-12-17

### Bug Fixes
- **deliver**: A failed check of a superseded workflow run starts another worker (#1820) (#1822)


## [6.36.7] — 2026-12-17

### Performance
- **deliver**: The selection checks the ready mark only where it can pass (#1802) (#1823)


## [6.36.6] — 2026-12-17

### Bug Fixes
- **deliver**: The pull request title of the loop keeps the issue number of the issue file (#1819) (#1821)


## [6.36.5] — 2026-12-17

### Bug Fixes
- **github-milestone**: A PBI or Bug without a parent Feature cannot be planned into a milestone (#1816) (#1817)


## [6.36.4] — 2026-12-16

### Performance
- **deliver**: Merge a green approved pull request within a minute and do not start issues that touch the same file at once (#1805) (#1811)


## [6.36.3] — 2026-12-16

### Performance
- **deliver**: A review of the loop reads no skill files and a conflict rework gets a short review (#1804) (#1809)


## [6.36.2] — 2026-12-16

### Refactoring
- **deliver**: Delete the old loop, its triage and its docs (#1774) (#1807)


## [6.36.1] — 2026-12-16

### Refactoring
- Planner and retro no longer depend on the old loop (#1773) (#1798)


## [6.36.0] — 2026-12-16

### Features
- **deliver**: The new loop spends few GitHub calls while it waits (#1792) (#1796)


## [6.35.0] — 2026-12-16

### Features
- **deliver**: Deliver-loop starts the new loop after a trial (#1772) (#1793)


## [6.34.0] — 2026-12-15

### Features
- **deliver**: Command line, selection and events of the new loop (#1771) (#1783)


## [6.33.0] — 2026-12-15

### Features
- **deliver**: One issue goes from ready to merged in one function (#1770) (#1781)


## [6.32.0] — 2026-12-15

### Features
- **deliver**: One module runs an agent session, behind one harness seam (#1769) (#1779)


## [6.31.0] — 2026-12-15

### Features
- **deliver**: Deliver and deliver-review return their result as JSON by a schema (#1768) (#1777)


## [6.30.2] — 2026-12-15

### Documentation
- ADR for the new deliver loop, three states and one budget (#1767) (#1775)


## [6.30.1] — 2026-12-15

### Bug Fixes
- **deliver**: Request the workflows permission for the loop token (#1758) (#1761)
- **deliver**: A Requires: edge waits forever when the upstream PBIs have no release milestone (#1754) (#1764)


## [6.30.0] — 2026-12-15

### Features
- **deliver**: Classify workflow changes as high risk and guard them with CODEOWNERS (#1757) (#1760)
- **site**: Build the skills site with Astro Starlight and helix-starlight (#1697) (#1759)


## [6.29.0] — 2026-12-14

### Features
- **github-pages**: Scaffold a Starlight site with helix-starlight (#1696) (#1755)


## [6.28.0] — 2026-12-14

### Features
- **deliver**: A diff that adds or raises a baseline is reviewed on the strong tier (#1747) (#1751)


## [6.27.0] — 2026-12-13

### Features
- **context-statusline**: The context warning names /handoff, and a new session is offered the hand-off of its directory (#1666) (#1742)


## [6.26.3] — 2026-12-13

### Refactoring
- Planner, github-milestone, github-release, github-pull-request and host-poimen load the text of a mode only in that mode (#1663) (#1740)


## [6.26.2] — 2026-12-13

### Refactoring
- Skills drop text the lint template enforces, repeated catalogs and text copied across skills (#1662) (#1738)


## [6.26.1] — 2026-12-13

### Documentation
- **gate-drill**: The example sandbox is a placeholder, not a private repository (#1725) (#1726)


### Refactoring
- Detect-techstack loads the pwsh fallback only when pwsh is missing, and the Format sections name the script defaults once (#1661) (#1736)


## [6.26.0] — 2026-12-13

### Features
- **deliver**: Deliver.mergeProtected lets the loop merge protected paths and workflow changes (#1728) (#1730)


## [6.25.0] — 2026-12-13

### Bug Fixes
- **deliver**: The Bug of a red base is refused as not ready and the base stays red (#1616) (#1702)
- **deliver**: One failed GitHub call ends the run or sets an issue aside (#1617) (#1707)
- **roadmap**: Decision PBIs of a map are not listed as unplanned work (#1402) (#1721)


### Documentation
- **github-issue**: A PBI that needs an ADR first is split into an ADR PBI and an implementation PBI (#934) (#1701)
- **ng-helix**: Testing reference names the Helix component test harnesses (#1303) (#1704)
- Capability specs, scenario criteria and the converge step on the site (#1392) (#1719)
- **site**: Guide to charting and working a decision map (#1403) (#1724)
- First capability specs of this repository for planner, deliver and code-review (#1393) (#1715)


### Features
- **ng-helix**: Signal Forms in the form recipes and tests (#1343) (#1705)
- **implementation**: ESLint checks inline templates of changed Angular components (#1347) (#1706)
- Code-review checks test files against a test anti-pattern catalog (#1384) (#1708)
- **shared**: Capability spec layout and WHEN/THEN scenario format in implementation (#1388) (#1710)
- Implementation states the bar for a new test and the delete rule for a low-value test (#1385) (#1709)
- Convention for performance contracts, the only tests that may count work (#1386) (#1712)
- **shared**: Get-SpecScenarios.ps1 lists and validates the scenarios of capability specs (#1389) (#1711)
- <lang>-test skills name the bar for a new test and the language forms of the anti-patterns (#1387) (#1713)
- **delivery**: Planner writes the criteria of spec-mapped PBIs as WHEN/THEN scenarios (#1390) (#1714)
- **github-issue**: Conventions of a decision map and its decision PBIs (#1396) (#1716)
- **delivery**: Deliver converges the code on the spec scenarios before the pull request (#1391) (#1718)
- **planner**: Map script that reads the frontier and records a resolution (#1398) (#1717)
- **planner**: Chart <nr> charts a foggy Objective or Epic as a decision map (#1399) (#1720)
- **planner**: Work <map> resolves one decision PBI per session (#1400) (#1722)
- **planner**: Plan a cleared map and refuse one with open decisions (#1401) (#1723)


## [6.24.1] — 2026-12-13

### Documentation
- **adr**: Astro Starlight or VitePress for the Pages sites (#1677) (#1698)


## [6.24.0] — 2026-12-12

### Bug Fixes
- **deliver**: The review round records the SHA-256 of the verdict file, and merge-approved compares it (#1660) (#1688)


### Features
- **skill-audit**: A skill that names a file of another skill requires that skill (#1653) (#1680)
- **deliver**: Every gate result is an event with its reason, duration and reruns (#1654) (#1683)
- **deliver**: The loop runs the gate after the implementer session and before the review (#1652) (#1684)
- **deliver**: The run report shows fix rounds per issue, red CI after a green gate, gate seconds and hand-overs by class (#1655) (#1685)
- **retro**: An audit over merged pull requests checks the verdict of the merged head and the protected paths (#1658) (#1686)
- **deliver**: Code changed without a test raises the review tier and is named in the reviewer's brief (#1659) (#1687)
- **skills-manage**: A notes vault gets its skills from GravionLabs/nixe (#1542) (#1690)


### Security
- **deliver-review**: A reviewer test with seeded defects reports the catch rate per model tier (#1657) (#1682)


## [6.23.0] — 2026-12-12

### Bug Fixes
- **deliver**: Merge-approved never merges a pull request whose checks did not report (#1645) (#1669)
- **ratchet**: --init refuses an existing baseline, and the gate lowers a stale baseline itself (#1647) (#1670)
- **implementation**: The gate script fails on a missing tool, uses the base of the loop and keys its pass cache on the lockfile (#1651) (#1672)


### Features
- **ratchet**: The runner fails a baseline that grew against the base branch (#1646) (#1667)
- **deliver**: A diff that touches a verifier file is reviewed on the strong tier and named in the pull request (#1648) (#1671)


### Refactoring
- **deliver**: One helper reads .agents/config.json for every gate and fails closed (#1650) (#1673)


## [6.22.0] — 2026-12-11

### Bug Fixes
- AGENTS.md fits its 8000-character budget and the gate checks it (#1582) (#1589)
- The evidence tests of code-review pin no prose (#1610) (#1611)


### Documentation
- The group files delivery.md and shared.md fit the reference-file budget (#1591) (#1614)


### Features
- **code-review**: Every blocking finding names the level of its evidence (#1584) (#1606)
- **deliver**: A high-risk pull request gets a second review on another model family (#1586) (#1609)
- **retro**: Retro audits that each worker ran the gate after its last edit (#1588) (#1613)
- **agents-md**: A rule a check enforces is not admitted, and AGENTS.md of this repository keeps none (#1592) (#1615)
- Trigger evals report the spread between runs and call a gap inside it inconclusive (#1593) (#1620)
- **skill-slim**: A SKILL.md has a character budget and a ratchet holds the files over it (#1599) (#1627)
- **app-verification**: Create generates a verify-<app> skill and proves it once (#1602) (#1630)
- **app-verification**: Maintain keeps a verify skill and its feature map true to the app (#1603) (#1631)
- **deliver**: A worker drives the touched features with the repository's verify skill (#1604) (#1632)
- A description has a character budget and a skill only another skill opens is not listed (#1600) (#1629)
- Blinded A/B behavior evals measure a skill change (#1585) (#1608)
- **agents-md**: A reference file has a character budget and the check reports a file over it (#1590) (#1633)
- **deliver**: An approved pull request merges through the merge queue of its base (#1621) (#1636)
- **deliver**: A pull request the merge queue removed gets an update round (#1622) (#1637)
- **github-release**: A script sets the merge queue in the rulesets of a repository (#1625) (#1638)
- The CI templates of new projects run for a merge group (#1624) (#1635)
- **ci**: The checks of this repository run for a merge group (#1623) (#1639)


### Refactoring
- **deliver**: The skill loads the text of a fix round, a lockfile conflict and the loop only in that case (#1597) (#1619)
- Deliver-review and code-review load a conditional check only on its condition (#1598) (#1628)


## [6.21.0] — 2026-12-09

### Bug Fixes
- **host-poimen**: A reviewer worktree cannot start detached at the head of the pull request (#1353) (#1575)
- **host-poimen**: Closing finished workers is refused while the agent still runs (#1354) (#1574)
- **deliver**: The author check accepts authors without write access (#1570) (#1579)


### Features
- **deliver**: Name the agent session of a worker in deliver.worker (#1527) (#1577)
- **deliver**: Report rate_limit_event readings to poimen-server (#1550) (#1578)


## [6.20.1] — 2026-12-08

### Bug Fixes
- **deliver**: A workflow change is stranded because the App cannot push it (#1569) (#1571)


## [6.20.0] — 2026-12-08

### Features
- **deliver-review**: Rubric findings in one pass, later rounds block only on changed lines (#1566) (#1567)


## [6.19.0] — 2026-12-07

### Bug Fixes
- **deliver**: No worker session starts the shared sccache server (#1554) (#1557)
- **ng-ag-grid**: Pin the version of the ag-mcp server (#1559) (#1563)
- **ts-create-project**: No secret and no write permissions for pull requests in the CI template (#1560) (#1564)
- **deliver**: Every hold label ends the blocker wait (#1561) (#1562)


### Features
- **deliver**: The machine config names the GitHub App of the loop (#1552) (#1555)
- **deliver**: The loop reads issues and pull requests with the app token (#1553) (#1556)


## [6.18.0] — 2026-12-07

### Documentation
- **deliver**: Guide to set up a machine for the loop (GitHub App, sccache, limits) (#1546) (#1549)


### Features
- **deliver**: A machine config sets machineSessions, maxLoad and workerEnv per machine (#1545) (#1547)


## [6.17.1] — 2026-12-05

### Security
- Renovate opens one grouped pull request on release/next (#1523) (#1524)


## [6.17.0] — 2026-12-05

### Bug Fixes
- **ci**: Issues runs on pull_request instead of pull_request_target (#1496) (#1497)
- **github-release**: The deletion rule does not keep release/next when the owner merges the release PR (#1038) (#1525)


### Features
- **deliver**: Machine-wide pool of session slots (#1493) (#1505)
- **deliver**: Load brake before a session starts (#1494) (#1507)
- **deliver**: A conflict with the base uses no fix round (#1501) (#1511)
- **deliver**: Run data in one state directory with a run index (#1504) (#1513)
- **deliver**: Loop worktrees are created below .worktrees/ of the repository (#1506) (#1508)
- **deliver**: Fix rounds go up to four with a stronger tier from the third round (#1509) (#1515)
- **deliver**: Leaves that touch the same files do not run at the same time (#1502) (#1512)
- **deliver**: A check that fails on several pull requests counts as a base failure (#1500) (#1510)
- **deliver**: Every run first repairs its red and conflicting pull requests (#1503) (#1514)
- **github-issue**: The PBI template asks for what the ready list checks (#1463) (#1520)
- **deliver**: Never start an issue with a decision:<type> label (#1397) (#1521)
- **planner**: Touches names shared registration files, a shared file is no blocker (#1518) (#1519)


## [6.16.1] — 2026-12-04

### Bug Fixes
- **deliver**: Default parallel is 2 sessions per repository (#1491)


## [6.16.0] — 2026-12-04

### Documentation
- **adr**: Deliver-loop is the one executor, deliver-lead is removed (#1454) (#1480)
- **deliver**: Loop.md and gates.md are cut to tables (#1458) (#1484)


### Features
- **deliver**: Deliver.parallel defaults to 3 (#1439) (#1467)
- **deliver**: No worker session waits for CI (#1442) (#1471)
- **deliver**: Worker worktrees start with warm build caches (#1441) (#1468)
- **deliver**: The result of an issue records the minutes per phase (#1445) (#1473)
- **deliver**: --milestone next goes on with the following milestone (#1448) (#1474)
- **deliver**: A run waits for blockers instead of ending blocked (#1447) (#1475)
- **deliver**: The start of a run prints what waits and why (#1451) (#1477)
- **deliver**: Worker worktrees are removed after the merge and at the end of a run (#1450) (#1476)
- **deliver**: The optional steps of a run are off by default (#1456) (#1479)
- **deliver**: The review depth follows the risk level (#1444) (#1481)
- **deliver**: The implementer runs the gate and targeted tests, the full suite runs in CI only (#1440) (#1469)
- **deliver**: A red or unfinished check of a pull request is rerun once before the hand-over (#1449) (#1482)
- **deliver**: The pull request of a delivered issue is created by a script (#1443) (#1472)


### Refactoring
- **deliver**: Deliver-lead and the Orca and Claude Code adapters are removed, the leaf flow moves into deliver (#1461) (#1483)
- **deliver**: RunRepository and stepOnce are split into named steps (#1457) (#1485)


## [6.15.0] — 2026-12-04

### Features
- **deliver**: A leaf run refuses an issue that is not ready (#1372)
- **deliver**: A leaf run refuses an issue that is not ready (#1372) (#1466)


## [6.14.0] — 2026-12-04

### Features
- **github-release**: The release pull request lists the risks above plan (#1428)
- **deliver**: The loop changes of release/next move to main, the lead changes are dropped (#1464) (#1465)


## [6.13.0] — 2026-12-04

### Features
- **deliver**: The guard merges a ready issue's pull request within its plan and records a raised risk (#1427)
- **deliver**: The guard merges a ready issue's pull request within its plan and records a raised risk (#1427) (#1460)


## [6.12.0] — 2026-12-04

### Features
- **deliver**: Next-issue returns only leaves with a valid ready mark (#1371)
- **deliver**: Next-issue returns only leaves with a valid ready mark (#1371) (#1436)


## [6.11.0] — 2026-12-04

### Features
- **planner**: Refine shows one summary per list and sets ready on the owner's answer (#1420)
- **planner**: Refine shows one summary per list and sets ready on the owner's answer (#1420) (#1437)


## [6.10.0] — 2026-12-04

### Bug Fixes
- **deliver**: A closed cross-repository blocker holds; only a Requires: line waits for a release (#1433)
- **deliver**: A closed cross-repository blocker holds; only a Requires: line waits for a release (#1433) (#1435)


### Features
- **planner**: Refine sets the ready mark and records the accepted text (#1370)
- **planner**: Refine sets the ready mark and records the accepted text (#1370) (#1434)


## [6.9.0] — 2026-12-04

### Bug Fixes
- **github-issue**: Checked is a plan marker, never passed as a label (#1369)


### Documentation
- **github-issue**: Keep create-from-plan within 60 lines (#1369)


### Features
- **github-issue**: The readiness labels are created by sync-labels (#1369)
- **github-issue**: The readiness labels are created by sync-labels (#1369) (#1432)


## [6.8.0] — 2026-12-04

### Documentation
- **adr**: Ready is the acceptance and the loop merges what stays within the ready issue (#1426)
- **adr**: Ready is the acceptance and the loop merges what stays within the ready issue (#1426) (#1430)


### Features
- **planner**: Interactive marks only work that needs a person, a named protected path needs no label (#1429)
- **planner**: Interactive marks only work that needs a person, a named protected path needs no label (#1429) (#1431)


## [6.7.0] — 2026-12-03

### Features
- **deliver-lead**: Write progress events with delivered and total leaves (#1363) (#1374)
- **deliver-lead**: Close a worker once its report is read and name it #<n> <role> (#1364) (#1375)
- **deliver-lead**: Record session, model, duration and token usage of every worker step (#1365) (#1377)
- **deliver-lead**: Write a run report with a Mermaid flow per leaf and cost totals (#1367) (#1379)
- **deliver-lead**: --retro runs the retro for Feature, Epic and milestone runs (#1368) (#1380)
- **planner**: PBIs carry an expected risk that the implementer and the gates use as a floor (#1366) (#1378)


## [6.6.0] — 2026-12-02

### Bug Fixes
- **ng-create-project**: Scaffold with the Angular 22.3 CLI defaults (#1341) (#1351)


### Documentation
- **adr**: Inline Angular templates up to 3 lines (#1345) (#1355)
- **ng-implementation**: Component scaffold and MCP reference for Angular 22.3 (#1339) (#1357)
- **ng-ag-grid**: Examples follow the Angular 22 conventions (#1342) (#1358)
- **ng-implementation**: Version notes for the Angular 22.3 APIs (#1338) (#1348)


### Features
- **ng-test**: Vitest through the Angular 22.3 unit-test builder (#1340) (#1349)
- **setup-oxc-husky**: Lint inline Angular templates up to 3 lines (#1346) (#1361)
- **ng-implementation**: Conventions and review rules for Angular 22.3 (#1337) (#1356)


## [6.5.0] — 2026-12-02

### Bug Fixes
- **deliver-lead**: A refused worker start hands the issue over (#1309) (#1322)
- Release/next is red (PR checks passed) (#1333) (#1334)


### Features
- **deliver-lead**: A Feature run works several leaves at once with one lead (#1316) (#1325)


### Refactoring
- **deliver-lead**: A Feature run drives its leaf itself, without a leaf lead per issue (#1311) (#1324)
- **deliver-lead**: Two host verbs, the wait carries the report (#1317) (#1326)
- **deliver-lead**: A start reads the state from GitHub, without --resume and event replay (#1312) (#1327)
- **deliver-lead**: One label, two counters, no conflict step, four classes of ends (#1318) (#1328)
- **deliver-lead**: The script closes the issue after its merge without reading workflows (#1321) (#1330)
- **deliver**: The risk level is read from the pull request, not from a result file (#1319) (#1329)
- **deliver**: The loop runs the leaf flow by default (#1313) (#1331)
- **deliver**: Remove the loop's own issue flow (#1314) (#1332)
- **deliver-lead**: The host removes worker worktrees, the scripts remove nothing (#1320) (#1335)


## [6.4.0] — 2026-12-01

### Features
- **host-poimen**: Workers of a deliver-lead run open in the lead's space (#1304) (#1305)


## [6.3.1] — 2026-11-29

### Bug Fixes
- **vault-clip**: Keep clippings verbatim and name their gaps (#1295) (#1296)
- Delivery runs remove the scratch files of their agents (#1298) (#1299)


## [6.3.0] — 2026-11-29

### Bug Fixes
- **deliver**: A resume never merges on a review comment alone (#1222) (#1232)
- **deliver**: The third harness wait of 60 minutes is never waited (#1191) (#1233)
- **deliver-lead**: Restarts of a resumed leaf are bounded by the limits (#1223) (#1235)
- **deliver**: --session-minutes sets the wait budget of the step flow (#1228) (#1236)
- **deliver-lead**: A harness failure waits and retries in the step flow as in the loop (#1227) (#1237)
- **deliver-lead**: Leaf reviews use the review settings of the loop and write the round notes (#1225) (#1241)
- **deliver**: The first stage write crashes in a repository without agent:* labels (#1242) (#1250)
- **deliver-lead**: Workers cannot run /deliver and /deliver-review (#1243) (#1251)
- **deliver-lead**: A Feature run waits for a merged leaf that nobody closes (#1245) (#1253)
- **host-claude-code**: An isolated worker cannot write its result and verdict files with the file tools (#1247) (#1254)
- **deliver-lead**: Passing gate results are not in agent-events (#1244) (#1255)
- **host-claude-code**: The review comment of a worker is denied by the permission classifier (#1246) (#1256)
- **deliver-lead**: A leaf lead on the fast tier misreports the merge (#1248) (#1257)
- **deliver-lead**: Hand-over and verdict comments name the deliver loop (#1249) (#1252)
- **deliver-lead**: The events of a delivered leaf say it is not delivered (#1258) (#1263)
- **implementation**: The lint step fails for a plain JavaScript project (#1261) (#1264)
- **deliver-lead**: A delivered Feature stays open without closing automation (#1260) (#1265)
- **deliver-lead**: Worktrees and branches stay after a merge (#1259) (#1268)
- **host-claude-code**: Isolated agents run commands the worktree guard refuses (#1262) (#1269)
- **deliver-lead**: The branch of a locked worktree is neither removed nor named (#1288) (#1289)
- **code-review**: Reviewers look for Format-Changed.ps1 under the language skill (#1286) (#1290)
- **deliver-lead**: A review gets no parent Feature file (#1287) (#1291)


### Documentation
- **planner**: Tier table sends more routine work to fast and less to strong (#1219) (#1230)
- Objectives live in the leading repository, not in a coordination repository (#1266) (#1267)


### Features
- **deliver**: Shared result contract for gate scripts (JSON and exit code) (#1155) (#1195)
- **deliver**: Merged-meanwhile gate script lists commits merged on the base since a workspace was created (#1165) (#1199)
- **deliver**: Merge-base gate script names the base branch of an issue (#1159) (#1201)
- **deliver**: Next-issue gate script returns the next ready leaf of a tree (#1161) (#1204)
- Host adapters host-poimen, host-orca and host-claude-code (#1168, #1169, #1170) (#1202)
- **deliver-lead**: Leaf step script delivers a PBI or Bug on the pass path (#1181) (#1210)
- **deliver-lead**: The deliver-lead skill routes an issue to the leaf flow (#1184) (#1211)
- **deliver-lead**: Leaf step handles changes, retry, owner hand-over and limits (#1182) (#1212)
- **deliver-lead**: A new lead resumes a leaf from its agent:* label and agent-events (#1183) (#1213)
- **deliver-lead**: Tree flow delivers the leaves of a Feature, Epic or milestone (#1185) (#1214)
- **deliver**: Deliver-loop drives the leaf flow through the step script of deliver-lead (#1194) (#1215)
- **deliver**: Review tier follows the implementer's risk level (#1218) (#1234)
- **deliver-lead**: The leaf flow repairs a merge conflict once (#1224) (#1238)
- **deliver**: Effort of implementer sessions follows their tier (#1220) (#1239)
- **deliver-lead**: An earlier pull request with protected paths gets the conflict repair before a session (#1229) (#1240)


### Refactoring
- **deliver**: Verify-verdict gate script for the review verdict file (#1157) (#1197)
- **deliver**: Stage get|set gate script over the agent:* labels (#1160) (#1198)
- **deliver**: Guard gate script for protected paths, manifest diffs and merge risk (#1156) (#1200)
- **deliver**: Objective plan gate script with --json (#1162) (#1203)
- **deliver**: Release-gate gate script for release/next (#1163) (#1206)
- **deliver**: Limits gate script counts fix rounds, review retries, conflict repairs and timeouts from agent-events (#1166) (#1205)
- **deliver**: App-token gate script mints a token per repository (#1164) (#1207)
- **deliver**: Merge-approved gate script that merges only the reviewed commit (#1158) (#1208)
- Fold poimen-lead into host-poimen (#1171) (#1209)
- **deliver**: Move the loop docs out of SKILL.md into references/loop.md (#1217) (#1231)


## [6.2.0] — 2026-11-28

### Features
- **skills**: Target Node.js 26 and pnpm 12 in templates and new projects (#1187)


## [6.1.0] — 2026-11-28

### Documentation
- The Objective mode of deliver-loop in the skill, references and site (#1130) (#1178)
- **adr**: Delivery runs as host-neutral workflow skills next to the loop (#1139) (#1149)


### Features
- **deliver**: Read an Objective and evaluate its Requires across repositories (#1118) (#1133)
- **deliver**: --objective with --dry-run prints the plan of an Objective (#1119) (#1134)
- **deliver**: An Objective run clones the repositories it works on (#1120) (#1135)
- **deliver**: Parallel sessions in one repository with deliver.parallel (#1121) (#1136)
- **deliver-triage**: Role session that judges one attention case within fixed actions (#1126) (#1148)
- **deliver**: Deliver.parallel counts per repository with default 1 (#1137) (#1150)
- **deliver**: An Objective run works one frontier across its repositories (#1122) (#1138)
- **deliver**: Run folder, report and events of an Objective run (#1124) (#1173)
- **deliver**: Stop and resume an Objective run (#1125) (#1175)
- **deliver**: The loop starts deliver-triage on an attention event and applies its result (#1127) (#1176)
- **deliver**: Report open pull requests of other milestones before the release gate (#1128) (#1177)
- **deliver**: One GitHub App token per repository of an Objective run (#1123) (#1172)
- Reference host-verbs.md names the host verbs a workflow skill uses (#1167) (#1174)


### Refactoring
- **deliver**: The milestone loop runs as a module per repository (#1117) (#1131)


## [6.0.1] — 2026-11-28

### Documentation
- **adr**: Deliver-triage takes an issue out of the run instead of deferring it (#1114) (#1115)


## [6.0.0] — 2026-11-27

### Bug Fixes
- **github-release**: The changelog skips the release tooling's own commits (#1089)
- ⚠️ **Breaking**: **deliver**: Deliver and publish events follow the agent-events profile rule (#1112) (#1113)


### Documentation
- **adr**: Milestones hold Features as a roadmap and record what a release shipped (#1076) (#1068)
- **github-issue**: The milestone rule of ADR 0010 and Requires on a Feature (#1069) (#1099)
- **adr**: Objective runs in three layers: loop code, deliver-triage, poimen as host (#1081) (#1105)
- **deliver**: An orchestrator starts subagents and panes with the resolved model (#1087) (#1108)
- **site**: The delivery model from Objective to release, guides and references updated (#1083) (#1111)


### Features
- **retro**: The deliver run folder as the metrics source (#1057) (#1088)
- **retro**: Escaped findings per milestone (#1058) (#1091)
- **deliver**: A retro session before the release PR posts its drafts as a checklist (#1059) (#1092)
- **retro**: An Objective retro aggregates the milestone retros (#1060) (#1093)
- **retro**: File the ticked drafts of a retro comment (#1061) (#1094)
- **deliver-review**: Review against the parent Feature and the style guide rubric (#1062) (#1095)
- **github-release**: Finish checks the publish run and the tag before it closes the milestone (#1064) (#1096)
- **planner**: Protected paths checked against the planned files (#1065) (#1097)
- **deliver**: Events for merge, hand-over, set-aside and the end of a milestone (#1066) (#1098)
- **github-milestone**: Assign Features without their PBIs, PBIs get their milestone at merge (#1070) (#1100)
- **planner**: Planner and roadmap plan Features into milestones, never PBIs (#1071) (#1101)
- **deliver**: --milestone works the PBIs below its Features, --feature works one Feature (#1072) (#1102)
- **github-release**: Cut makes sure an open milestone exists (#1073) (#1103)
- **deliver**: A models setting and a resolver for the model of a role (#1085) (#1106)
- **deliver**: The loop picks the implementer model by the PBI tier and the other roles by the resolver (#1086) (#1107)
- **github-milestone**: Migrate mode moves open milestones to Features only (#1074) (#1104)
- **deliver**: A risk-high pull request is handed over instead of merged (#1063) (#1109)
- **deliver**: Events in the per-user directory with their origin (#1078) (#1110)


## [5.16.0] — 2026-11-26

### Documentation
- **ng-implementation**: Style-lint uses the Helix lint preset (#1031) (#1047)
- **github-release**: A release job that fails after the merge is completed by a re-run (#1039) (#1049)


### Features
- **ng-helix**: Skill with Helix components and form and dialog recipes (#1042) (#1050)
- **ng-helix**: Helix-desktop reference (#1044) (#1051)
- **ng-helix**: Migration from raw controls and lint preset wiring (#1045) (#1052)
- **ng-helix**: Testing Helix components by role and keyboard (#1046) (#1053)
- **ng-helix**: Tokens and theming reference (#1043) (#1054)


## [5.15.0] — 2026-11-26

### Features
- **ui-styleguide**: Form field and dialog rules in the templates and fill.md (#1026) (#1032)
- **ui-styleguide**: Sync mode proposes a diff between a guide and the code (#1027) (#1034)
- **ui-styleguide**: Audit mode checks screenshots against the rubric (#1028) (#1035)
- **ng-implementation**: Helix primitives instead of raw controls (#1029) (#1036)
- **ui-styleguide**: A project guide extends a base guide (#1030) (#1037)


## [5.14.0] — 2026-11-26

### Features
- **deliver**: Review runs as its own session with its own model (#1013) (#1018)
- **deliver**: The loop keeps the issue stage in agent labels (#1014) (#1020)
- **deliver**: Feature pull requests are transport, the issue is the human surface (#1015) (#1021)
- **ng**: File naming follows angular.json, not the files that happen to exist (#1019) (#1022)
- **deliver**: A resumed run keeps the risk level and the review findings (#1023) (#1024)


### Refactoring
- **vault**: Vault-pdf calls nixe export --format pdf and drops Export-VaultPdf.ps1 (#1008) (#1016)


## [5.13.0] — 2026-11-25

### Features
- **vault**: Vault-pdf writes notes as PDF through nixe and a headless browser (#1006) (#1007)


## [5.12.0] — 2026-11-25

### Features
- **vault**: Vault-inbox proposes the import and files only after the approval (#999) (#1002)
- **vault**: The school inbox is named Inbox and attachments never point to the inbox (#1000) (#1004)
- **vault**: Combine the profiles PARA and school in one vault (#1001) (#1005)


## [5.11.0] — 2026-11-24

### Features
- **github**: Github-triage for issues filed by others (#957) (#992)
- **delivery**: Handoff skill (#959) (#995)
- **shared**: Prototype skill (#960) (#996)
- **shared**: Wizard skill for steps only a human can take (#961) (#997)
- **shared**: Architecture-survey skill for deepening opportunities (#962) (#998)
- **shared**: Glossary skill and grill-me --docs (#958) (#994)


## [5.10.0] — 2026-11-24

### Documentation
- **github-issue**: Gh 2.94 shortcuts, open-blocker count and the close --comment trap (#954) (#989)


### Features
- **code-review**: Spec section reports missing, unrequested and wrong behavior (#951) (#985)
- **code-review**: Fowler smell baseline as notes (#952) (#987)
- **github-pull-request**: Summary as the smallest visual (#953) (#988)
- **planner**: Test seams are a planning decision (#956) (#991)
- **planner**: PBI and Bug state current and desired behavior and out of scope (#955) (#990)


## [5.9.0] — 2026-11-24

### Features
- **deliver**: A dependency-only change of Cargo.toml is not protected (#970) (#979)
- **deliver**: A catalog-only change of pnpm-workspace.yaml is not protected (#971) (#981)
- **deliver**: A dependency-only change of pyproject.toml is not protected (#972) (#982)
- **deliver**: A require-only change of go.mod is not protected (#973) (#983)
- **deliver**: A PackageVersion-only change of Directory.Packages.props is not protected (#974) (#984)


## [5.8.0] — 2026-11-24

### Features
- **deliver**: Repair the conflict of a handed-over pull request before handing it over (#965) (#969)
- **deliver**: Resolve lockfile conflicts by regenerating the lockfile (#966) (#976)
- **deliver**: A dependency-only change of package.json is not protected (#967) (#977)
- **deliver**: Wait for a handed-over pull request instead of ending with exit 3 (#968) (#978)


## [5.7.0] — 2026-11-23

### Documentation
- **site**: Evaluate mattpocock/skills on the frameworks page (#950) (#963)


### Features
- **vault**: The vault skills inbox, clip, summarize, meeting, decision, weekly review, recipe (#924) (#940)
- **school**: The school skills as group school (#926) (#942)
- **vault**: Vault-setup with the profiles PARA and school and an update of the core rules (#925) (#943)
- **skills-manage**: The groups vault and school (#927) (#944)


## [5.6.0] — 2026-11-23

### Bug Fixes
- Deliver opens a second pull request for an issue that already has one (#928) (#935)
- **deliver-loop**: Merged PR that does not close the PBI makes the loop stall (#893) (#936)
- **deliver**: An incomplete run reports done with a warning, not error, over OSC 7501 (#921) (#937)


### Features
- CI job template that scans the pull request range with gitleaks (#844) (#915)
- Rust-implementation common lint set and clippy.toml template (#846) (#917)
- Rust-implementation deny.toml template for cargo-deny (#847) (#918)
- Convert-AllowToExpect.ps1 migrates allow attributes to expect with a reason (#848) (#919)
- Gate mapping and review rules name cargo deny and the common lint set (#849) (#920)
- **setup-oxc-husky**: Stylelint lints CSS and SCSS (#922) (#938)


## [5.5.0] — 2026-11-21

### Features
- **deliver**: The loop repeats its OSC 7501 status as a heartbeat (#912) (#913)


## [5.4.1] — 2026-11-21

### Bug Fixes
- **ci**: The release job gets 30 minutes (#909) (#910)


## [5.4.0] — 2026-11-21

### Bug Fixes
- **ci**: PR checks passed no longer goes green while the tests of the head run (#898) (#899)
- **ci**: Migrate the dependency dashboard keys of renovate.json5 (#904) (#905)
- **deliver**: Oxlint no longer reports NodeJS.Timeout in deliver-loop.mts (#902) (#906)
- Pnpm run typecheck is green and part of pnpm run check and CI (#895) (#907)


### Documentation
- Native baselines and the stale-entry wrapper for the ratchet skill (#804) (#857)
- Language implementation skills name the gate (#810) (#863)
- Derive a first style guide from an existing UI repository (#822) (#873)
- .agents/proof/ is gitignored in this repository and named in after-install (#832) (#883)


### Features
- Ratchet skill with baseline helper (entry and count baselines) (#798) (#850)
- Ratchet runner that discovers and runs the ratchet scripts (#799) (#852)
- File-size ratchet (#800) (#853)
- Lint-suppression ratchet (#801) (#854)
- Any and ts-nocheck ratchet (#802) (#855)
- Skipped-tests ratchet (#803) (#856)
- CI job template for the ratchet runner (#805) (#858)
- Gate convention, gate config key and AGENTS.md wording (#806) (#859)
- Check-changed.mts runs the checks a change needs (#807) (#860)
- Check-changed pass cache and --base (#808) (#861)
- Implementation and deliver call the gate (#809) (#862)
- Claude Code Stop hook template that runs the gate (#811) (#864)
- Ast-grep-rules skill with layout, message rule and rule check (#813) (#865)
- Ast-grep starter rules for tests (TypeScript) (#814) (#866)
- Opt-in anti-slop ast-grep rules (#815) (#867)
- Check-prerequisites requires ast-grep where sgconfig.yml exists (#816) (#868)
- Code-review proposes an ast-grep rule for a repeated finding (#817) (#869)
- Ui-styleguide skill with STYLEGUIDE.md template and deep-dive templates (#819) (#870)
- UX review rubric template with a fixed output format (#820) (#871)
- Code-review loads the UX rubric for UI diffs (#821) (#872)
- Stylelint template that enforces tokens in Angular repositories (#823) (#874)
- Agents-md skill with target structure, size budget and admission rule (#824) (#875)
- Check-agents-md.mts reports a file over budget and reference files without a reading condition (#825) (#876)
- Ratchet on the size of AGENTS.md (#826) (#877)
- Pull request description carries Suggested AGENTS.md additions (#828) (#879)
- Pull request body carries Risk and Visual proof sections (#829) (#880)
- Implementer result carries risk and visual proof (#830) (#881)
- Deliver passes risk and visual proof to the pull request and reports the risk level (#831) (#882)
- Job-timeout ratchet for GitHub Actions workflows (#835) (#885)
- Github-workflow-lint skill runs actionlint and zizmor (#838) (#886)
- Check-prerequisites installs actionlint, zizmor and shellcheck (#839) (#887)
- CI job template that runs the workflow lint (#840) (#888)
- Secret-scan skill with gitleaks config and allowlist rule (#842) (#890)
- Check-prerequisites installs gitleaks where .gitleaks.toml exists (#843) (#891)
- Ts-create-project and ts-pnpm-workflow set minimumReleaseAge (#833) (#884)
- Check that a pnpm repository sets minimumReleaseAge (#834) (#892)
- This repository gets check:changed (#812) (#896)
- **delivery**: Poimen-lead skill for the start, wait, read, report loop (#889)
- This repository runs ast-grep scan and test in its checks (#818) (#900)


### Refactoring
- This repository's AGENTS.md within the budget, details in reference files (#827) (#878)


## [5.3.0] — 2026-11-20

### Bug Fixes
- **ts**: Setup-oxc-husky flags long inline styles as inline declarations (#790) (#791)
- **statusline**: Context-statusline installs a subagent line that Claude Code removed in 2.1.323 (#745) (#792)
- **deliver**: A rate-limit wait does not use up a retry, a secondary limit waits longer (#682) (#796)
- **shared**: Implementation runs fast static checks first and limits the full-suite rerun (#794) (#797)


### Features
- **deliver**: Report the loop state with OSC 7501 (#581) (#787)
- **deliver**: The TypeScript loop applies the harness failure and session timeout rules (#681) (#795)


## [5.2.0] — 2026-11-20

### Bug Fixes
- **deliver**: The stop-request test fails now and then in CI (#747) (#772)
- **github-release**: The release-branch template does not pass the CI app secrets (#750) (#773)


### Documentation
- **adr**: Oxlint and oxfmt are the lint and format standard (#769) (#782)


### Features
- **ng**: CSS as the default style language, SCSS only as an exception (#748) (#749)
- **planner**: Cut PBIs that change protected paths into their own interactive PBI (#752) (#774)
- **deliver**: The report names the PBIs that wait for a handed-over PR (#753) (#776)
- **deliver**: Progress bar with x of y at the start of each issue in the loop output (#780) (#781)
- **ts**: Setup-oxc-husky replaces the Biome and the Prettier/ESLint setup skills (#770) (#783)


## [5.1.0] — 2026-11-18

### Bug Fixes
- **deliver**: Deliver-loop ends with one line instead of a stack trace outside a git repository or on an unknown option (#712) (#721)
- **deliver**: A milestone without open issues ends with a failed release pull request (#714) (#724)
- **deliver**: A released milestone stays open and no step points to closing it (#715) (#725)
- **deliver**: A session that scheduled a wakeup keeps the loop waiting up to 20 minutes (#717) (#727)
- **deliver**: An issue whose pull request is already merged is started again or set aside (#718) (#728)
- **deliver**: The guard repeats a failed read, runs before a session and keeps the blocked reason (#719) (#729)
- **github-milestone**: Close refuses a version that a second milestone of the same release needs (#716) (#726)
- **deliver**: The loop merges into the default branch with a merge commit (#740) (#742)


### Features
- **deliver**: A pull request handed over for protected paths does not look like a failure (#713) (#723)
- **deliver**: The loop checks release/next before every PBI and repairs a red one (#674) (#731)


## [5.0.2] — 2026-11-18

### Bug Fixes
- Pull requests target main unless a milestone or a release branch is the target (#736)
- **deps**: Renovate opens its pull requests against the default branch (#737)


## [5.0.1] — 2026-11-18

### Bug Fixes
- **deps**: 7-day minimum release age (#730)


## [5.0.0] — 2026-11-16

### Bug Fixes
- Check formatting is red on release/next (biome, 3 errors) (#668) (#676)
- **deliver**: Exit 3 for a missing release/next in the docs and in objective mode (#648) (#664)
- **deliver**: A merged issue unblocks its dependents and an incomplete run does not end as succeeded (#688) (#697)
- **deliver**: A session always merges the base branch, never rebases (#701) (#703)
- **test**: Cap vitest workers at 4 so loop cases do not time out locally (#679) (#708)


### Documentation
- **deliver**: Merge row of the preflight table names the missing release/next (#649) (#665)
- **deliver**: Site, shim and installer describe the new loop (#695) (#711)


### Features
- **deliver**: Loop core in TypeScript with arguments, GitHub state and stop rules (#613) (#653)
- **deliver**: LoopHost interface, process host and session record parsers (#614) (#662)
- **deliver**: The loop sets a blocked or paused PBI aside and goes on (#655) (#677)
- **deliver**: A harness or GitHub failure does not count against a PBI (#672) (#678)
- **deliver**: The loop creates a missing release/next itself (#671) (#684)
- **deliver**: Deliver-min, the minimal skill with its loop, the GitHub tracker and tests (#687) (#696)
- **deliver**: The loop ends a finished milestone with the release pull request (#690) (#698)
- **deliver**: The loop runs on Windows (#689) (#699)
- **deliver**: The loop mints the session token from the GitHub App (#692) (#702)
- **deliver**: The Copilot harness delivers an issue (#691) (#700)
- **deliver**: Deliver-loop checks the set and prints a run plan before it starts (#673) (#704)
- **deliver**: Deliver-loop refine collects the open questions of a set before a run (#675) (#706)


### Refactoring
- **deliver**: Remove the desktop notifications of the loop (#705) (#707)
- ⚠️ **Breaking**: **deliver**: Remove the old deliver skill, the PowerShell loop and the Objective mode (#693) (#709)
- **deliver**: Deliver-min becomes deliver (#694) (#710)


## [4.4.0] — 2026-11-15

### Bug Fixes
- Ts-pnpm-workflow provides pnpm through corepack on Node 26 (#609) (#610)
- Heartbeat takeover race still open between second read and PATCH (#593) (#624)
- Get-RepoLoopLabel can show the result of an older run (#594) (#625)
- Deliver-loop stop between rounds does not point to release (#595) (#626)
- **deliver**: Soften the acceptance-criteria gate wording and fix a stale comment (#597) (#628)
- **deliver**: Finish open and merging tasks before run.finished (#600) (#630)
- **deliver**: Informational attentions are not left open (#602) (#632)
- **deliver**: Issue titles and milestone url in event subjects (#601) (#631)
- **deliver**: A partial run result is succeeded with a warning tone (#603) (#640)
- Deliver-loop reports no progress when the PR merges by auto-merge right after the session (#605) (#642)
- Objective status shows a repository as ready when its loop can only skip interactive or claimed PBIs (#604) (#641)
- **deliver**: Preflight and loop check that release/next exists (#633) (#645)
- **deliver**: The loop sends desktop notifications inside a poimen terminal (#634) (#646)


### Documentation
- **deliver**: Document ignored invalid Requires refs and stale context.md removal (#596) (#627)
- Refresh ROADMAP.md with M015 to M017 and the releases up to v4.3.1 (#638) (#639)
- **adr**: The deliver loop runs as TypeScript on Node behind a host interface (#612) (#622)


### Features
- **deliver**: File the release-review notes as issues automatically (#598) (#629)
- **deliver**: Repair an existing PR of the own branch instead of pausing (#608) (#644)
- **deliver**: Deliver.parallel defaults to 3 across repositories (#599) (#647)


### Performance
- **deliver**: Reuse and parallelize the objective context file (#607) (#643)


## [4.3.1] — 2026-11-13

### Bug Fixes
- Takeover-during-a-round runner test is flaky (#572) (#582)
- Heartbeat PATCH can overwrite a takeover -Force (#573) (#585)
- Validate owner/repo of Requires: lines before building checkout paths (#574) (#586)
- Objective loop shows wrong status for repo loops and misses the acceptance-criteria gate (#575) (#587)
- Deliver-loop stop has no defined effect on an objective run (#576) (#588)
- **deliver**: Objective rc trigger without preflight and stale context.md (#578) (#590)


### Documentation
- **implementation**: One wording for the background-persistence rule (#579) (#591)


### Performance
- **deliver**: Read only new closed PRs per objective round (#577) (#589)


## [4.3.0] — 2026-11-12

### Bug Fixes
- Contract-change rule reads the label from the PR, deliver sets it on the PBI (#570) (#571)


### Features
- **deliver**: Deliver-loop -Objective runs rounds over the ready repositories (#543) (#561)
- **deliver**: Runner marker, heartbeat and takeover for an objective (#544) (#564)
- **deliver**: Pause downstream on contract-change and trigger the RC (#545) (#565)
- **deliver**: -Context file with upstream PRs for the fix subagent (#546) (#566)
- **deliver**: Interactive /deliver --objective control session (#547) (#567)
- **deliver**: Deliver.parallel runs several loops across repositories (#548) (#568)
- **implementation**: Forbid background persistence in apps (#563) (#569)


## [4.2.0] — 2026-11-11

### Bug Fixes
- **github-issue**: Read cross-repository blocked-by links with their repository (#536) (#552)
- Get-ObjectiveStatus ignores Requires lines on PBIs and Bugs (#559) (#560)


### Documentation
- **adr**: ADR 0004 Objectives coordinate milestones across repositories (#533) (#549)


### Features
- **github-issue**: The [Objective] level above Epic (#535) (#551)
- **deliver**: Label contract-change when a PR touches contracts.paths (#537) (#553)
- **deliver**: Get-ObjectiveStatus.ps1 reads an objective across repositories (JSON) (#538) (#554)
- **planner**: Plan an objective into Features of the target repositories (#541) (#555)
- **deliver**: Get-ObjectiveStatus -Text status block with gates (#539) (#556)
- **planner**: Refine an objective checks repos, release edges and criteria (#542) (#558)


## [4.1.3] — 2026-11-10

### Bug Fixes
- **deliver**: Delivered[].prUrl falls back to the issue URL (#511) (#522)
- **deliver**: Delivered[].prUrl is null without a pull-request link (#511) (#521)
- **github-release**: Move release/next by fast-forward instead of deleting it (#530)


## [4.1.2] — 2026-11-10

### Bug Fixes
- **deliver**: A control session opens no run next to the loop run (#517)
- **deliver**: Control-session run test uses its own events dir, Select and Watch event ownership stated (#517)


## [4.1.1] — 2026-11-10

### Refactoring
- **deliver**: Emit agent-events core plus deliver profile (#452) (#518)


## [4.1.0] — 2026-11-09

### Bug Fixes
- **github-release**: Recognize the local path of release-branch.yml (#506)
- **deliver**: A nested session's run.finished no longer sets the loop result to done (#463)
- **deliver**: Loop sets a wait ceiling that does not cut a subagent off (#461)


### Features
- **shared**: Test key in the project config and a runner that does not guess the test tool (#507)


### Refactoring
- **delivery**: Remove the terminal sink, the owner rule and the token functions (#417)


## [4.0.0] — 2026-11-09

### Bug Fixes
- **deliver**: Loop starts the session with the PBI it logs the iteration under (#488) (#497)
- Deliver-loop tests ignore the developer's poimen and herdr terminal (#460) (#500)


### Documentation
- **github-issue**: The RC of a desktop app installs side by side (#504)


### Features
- **deliver**: Deliver-loop stops before the next PBI on a stop request (#474) (#484)
- **deliver**: Deliver-loop stop requests a stop of the running loop (#475) (#486)
- **deliver**: Deliver-loop stop --now ends the iteration after the current step (#476) (#487)
- **deliver**: Merge by auto-merge instead of watching the checks (#480) (#489)
- **deliver**: Pick up PRs waiting for auto-merge in select (#481) (#496)
- Github-pages skill for a site/ on GitHub Pages (#492) (#499)


### Refactoring
- ⚠️ **Breaking**: **delivery**: Remove status.json, its writer and the file contract (#376) (#495)
- Move the public docs from docs/ to site/ (493) (#498)
- Pages.yml uses the ci VitePress workflow (#494) (#501)


## [3.4.0] — 2026-11-08

### Bug Fixes
- Sub-issues from another repository count as outside the milestone (#438) (#445)
- **delivery**: Find github-milestone in an installed layout (#446) (#454)
- Deliver preflight asks for js-implementation and js-test that no group installs (#447) (#455)
- **roadmap**: Milestone rule is checked per target, not over the whole assignment (#464) (#470)
- **github-milestone**: Assign dry run on a missing milestone validates; renumber resolves the repository (#465) (#471)
- **roadmap**: New-Roadmap matches block keys by numeric value after renumber (#466) (#472)
- **deliver**: One milestone key form in docs, schema and state files (#468) (#477)
- **docs**: Github-milestone modes renumber and assign documented (#469) (#478)
- **docs**: ADR 0003 supersedes ADR 0002 in part (#467) (#483)


### Documentation
- Set milestones only through github-milestone assign (#440) (#449)
- **adr**: The progress event format lives in agent-events (#451) (#456)
- M<nnn> milestone format in skills and guides (#436) (#444)


### Features
- Zero-padded milestone numbers in github-milestone (#433) (#442)
- Github-milestone assign mode enforces the milestone rule (#439) (#448)
- Renumber mode migrates existing milestones (#434) (#458)
- Padded milestone titles in roadmap, release and github-project scripts (#435) (#459)


### Refactoring
- **delivery**: Drop the deliver-loop.ansi.log (#441) (#453)
- **deliver**: Schema and event fixtures come from agent-events (#452) (#457)


## [3.3.0] — 2026-11-07

### Bug Fixes
- **docs**: AGENTS.md says github-project is not in this repository (#428) (#430)
- Github-project live tests exceed the time budget and hit the worker timeout (#429) (#431)


### Features
- **delivery**: Get-RunState.ps1 lists runs, folds one and tails its events (#415) (#426)
- **delivery**: Terminal sink behind DELIVER_TERMINAL_SINK, marked deprecated (#416) (#427)
- **github**: Add the github-project skill from GravionLabs/ci (#424)


## [3.2.0] — 2026-11-07

### Bug Fixes
- **delivery**: A nested harness session ends the loop's run early with its own run.finished (#397) (#403)
- Release-test PBI is delivered as work before step 9, so the RC is never cut first (#398) (#404)
- OlderReleaseTests also includes the release-test issues of newer milestones (#399) (#405)
- Nothing emits the attention kinds pr_opened, review_fix and ci_red (#400) (#406)
- An interactive session's run.started records a pid that has already exited (#401) (#407)
- Release-test rule in milestones.md says the gate is not yet implemented (#402) (#408)
- Finish looks up the release-test issue by exact milestone title, topic milestones skip the RC gate (#409) (#410)
- A nested harness session's run.started is appended to the loop's run and a nested run.finished is not stopped (#411) (#419)
- Release-test rule in milestones.md still says deliver selects it as the last open item (#412) (#421)


### Documentation
- **adr**: Agent progress events replace status.json (#381) (#380)
- **github-release**: Issues close on merge into release/next (#382) (#396)
- **adr**: Displays read the progress events (#420) (#418)


### Features
- **delivery**: Progress event schema with tone and the Report-Progress emitter (#369) (#384)
- **delivery**: ConvertFrom-ProgressEvents reducer with run-state schema and paired fixtures (#370) (#386)
- **delivery**: Terminal sink in Report-Progress with tokens, agent state and deliver_tone (#371) (#387)
- **delivery**: Deliver reports every progress line through Report-Progress in any backend (#373) (#389)
- **delivery**: Retention for event files and stream recordings (#375) (#391)
- **delivery**: Release-test label, always the last item of a milestone, cuts the RC (#377) (#392)
- **delivery**: Step 9 cuts the RC and opens the release PR without waiting for the RC test (#378) (#393)
- **github-milestone**: Create the release-test issue with the milestone (#379) (#394)


### Refactoring
- **delivery**: Loop writes run events and status.json from the projection (#372) (#388)
- **delivery**: Console, ansi log and notifications from events, progress-line regex removed (#374) (#390)


## [3.1.0] — 2026-11-06

### Bug Fixes
- **delivery**: Paused PBIs are no longer counted as delivered by the loop (#346) (#351)
- **delivery**: Count milestone progress over PBIs and Bugs only (#347) (#352)
- **delivery**: Control session does not pin -Model on the loop (#348) (#353)
- **delivery**: Docs name the tier default for the loop -Model (#349) (#354)
- **delivery**: Use the real poimen-server report syntax for tokens and clear (#350) (#355)
- **delivery**: List poimen-server report in its own permissions row (#356) (#361)
- **delivery**: Describe closed and total of the status schema as PBIs and Bugs (#357) (#362)
- **docs**: Remove the repeated preflight sentence from the AGENTS.md delivery row (#359) (#364)
- **delivery**: Control session handles the loop result max reached (#360) (#365)


### Features
- **shared**: Project-setup with format per language and .editorconfig (#306) (#315)
- **shared**: Lint key in the project config, runner and project-setup choice (#307) (#317)
- **shared**: Project-setup proposes the governance key (#308) (#318)
- **shared**: Project-setup adds .gitattributes, .gitignore and pre-commit hooks (#309) (#326)
- **delivery**: Write review findings in poimen's findings.json format (#232) (#328)
- **shared**: Project-setup writes VS Code settings, tasks and launch configs (#310) (#330)
- **delivery**: Skills-manage offers project-setup after an install (#311) (#333)
- **shared**: Project-setup writes Zed settings, tasks and debug configs (#313) (#334)
- **shared**: Project-setup writes JetBrains shared run configurations (#314) (#335)
- **delivery**: Status block after each PBI and deliver status (#320) (#336)
- **delivery**: Interactive milestone run as a thin control session over the loop (#321) (#337)
- **github**: Release finish closes the milestone and checks the version after the merge (#322) (#338)
- **delivery**: Preflight for repo skills, allowlist and stale worktrees (#323) (#339)
- **delivery**: Feedback during a run becomes issues in the milestone (#324) (#340)
- **delivery**: Tier and model per PBI visible in select, status and loop (#325) (#341)
- **delivery**: Milestones hold PBIs and Bugs, Features only when complete, Epics never (#327) (#342)
- **delivery**: JSON schema and fixtures for the deliver loop status.json (#332) (#344)
- **delivery**: Deliver loop reports milestone progress, status.json and backend tokens (#329) (#345)


### Refactoring
- **delivery**: Terminal backend adapter for herdr and poimen in the deliver scripts (#331) (#343)


## [3.0.0] — 2026-11-05

### Refactoring
- **delivery**: Rename skill-manage to skills-manage (#299) (#300)
- **skills**: Remove the obsolete group (#302) (#303)


## [2.2.0] — 2026-11-05

### Documentation
- README, AGENTS and docs name skill-manage (#293) (#298)


### Features
- **delivery**: Skill-manage with install and update (#291) (#295)
- **obsolete**: Group obsolete with skills-install as a forwarder (#292) (#297)


## [2.1.0] — 2026-11-05

### Bug Fixes
- **statusline**: Use %USERPROFILE% on Windows instead of ~ for hook and status line paths (#231) (#282)
- Skills-install cannot update installed skills or pick up new group members (#278) (#284)
- **skills-install**: -Update skips the update when npx skills check exits 1 (#285) (#287)
- **skills-install**: -Update reports a failing newMembers child process (#286) (#288)


### Features
- **statusline**: Context warning threshold follows the context window size (#289) (#294)


## [2.0.1] — 2026-11-04

### Documentation
- **skills-install**: After-install.md names the ng-ag-grid rename (#279) (#280)


## [2.0.0] — 2026-11-04

### Bug Fixes
- **delivery**: Verify the Copilot harness and the Copilot context hook against a live Copilot CLI (#220) (#251)
- **delivery**: Deliver-loop shim and herdr state verified against a live herdr, quoting gaps closed (#221) (#252)
- **github**: Github-milestone close validates -MoveTo first and covers its failure paths (#222) (#253)
- **delivery**: Read-only reviewers, PR skill reads the pushed branch, delivery tests under 10 s (#224) (#256)
- **delivery**: Deliver-loop shim runs in the repository root (#227) (#258)
- **docs**: ROADMAP.md is reproducible by the roadmap skill (#270) (#271)
- **delivery**: Roadmap state keeps the repository of a foreign blocker (#272) (#275)
- **delivery**: Roadmap scripts find github-milestone in the installed flat layout (#276) (#277)


### Documentation
- **github**: Release routine creates the next milestone before close --move-to (#226) (#257)
- **deliver**: One herdr sidebar layout instead of two (#228) (#259)
- Stale loop and milestone wording, group table cell test (#229) (#260)
- Migrating legacy x.y.z milestones to M<n>, tamias as example (#243) (#263)
- Refresh ROADMAP.md to M<n> and 1.6.0 with the roadmap skill (#248) (#268)


### Features
- **github**: Milestones M<n> and M<n> (x.y.z), close renames (#234) (#237)
- **delivery**: Deliver and loop work with M<n> milestones (#235) (#239)
- **github**: Release routine closes M<n> and creates the next (#236) (#240)
- **github**: Github-release defines the back-merge of main into release/next (#223) (#254)
- **github**: Milestones accept a topic name, M<n> <Topic> (x.y.z) (#249) (#261)
- **github**: Github-milestone rename mode for legacy x.y.z titles (#242) (#262)
- **delivery**: Roadmap skill skeleton and Get-RoadmapState.ps1 (#244) (#264)
- **delivery**: Roadmap proposes M<n> assignment and sets milestones after approval (#245) (#265)
- **delivery**: Roadmap writes and updates ROADMAP.md after approval (#246) (#266)
- **delivery**: Roadmap help, marketplace entry, tables, trigger eval, guide (#247) (#267)
- **github**: Insert a milestone between M<n> and M<n+1> with sub-numbers and insert (#255) (#269)


### Refactoring
- **ng**: Rename skill ng-ag-grid-developer to ng-ag-grid (#273) (#274)


## [1.5.0] — 2026-11-03

### Bug Fixes
- **deliver**: Merge main (v1.4.1 hotfixes #201, #202) back into release/next (#216) (#217)


### Documentation
- Herdr page with the GravionLabs herdr plugins (#177) (#208)
- Guides and AGENTS.md mention the loop features of 1.5.0 (#219) (#225)


### Features
- **delivery**: Invoke-DeliverLoop.ps1 supports -Harness copilot (#186) (#210)
- **delivery**: Deliver-loop shell shim offered by skills-install (#187) (#211)
- **delivery**: Deliver loop reports its lifecycle state to herdr (#191) (#212)
- **delivery**: Deliver loop colors its console output, log pane is opt-in (#193) (#213)
- **statusline**: Context-statusline installs a context warning hook (#205) (#214)
- **github**: Github-milestone closes a milestone after its release tag (#206) (#215)


## [1.4.1] — 2026-11-02

### Bug Fixes
- **site**: Dev server shows a blank page (#201)
- **deliver**: Loop console output is cut at 120 characters and uncolored (#202)


## [1.4.0] — 2026-11-02

### Documentation
- **site**: Remove apm-hub leftovers from the site package and skills concept page (#163) (#183)
- **site**: Reorder the sidebar, guides before concepts (#170) (#184)
- **site**: Quick start page on the site (#171) (#185)
- Guide for planning an issue with planner and grill-me (#172) (#188)
- Step-by-step guide for /deliver (#173) (#189)
- Split common workflows into stack setup, manual issue and bug-fix guides (#174) (#192)
- Guide for releasing a milestone, including the release/next ruleset (#175) (#194)
- Concept pages for the issue model and skill composition (#178) (#195)
- Troubleshooting page (#179) (#196)
- Guide for learning from runs with retro and lessons (#176) (#198)


### Features
- **site**: Logo and favicon for the documentation site (#162) (#182)
- **retro**: Flow diagram of the agent calls of a run (#181) (#197)


## [1.3.2] — 2026-11-02

### Bug Fixes
- **deliver**: Name PRs and issues as full URLs (#199)


## [1.3.1] — 2026-11-02

### Bug Fixes
- **deliver**: Propose a space-first herdr sidebar layout (#158)


## [1.3.0] — 2026-11-01

### Bug Fixes
- **delivery**: Release review round-3 pause is recorded and not repeated (#137) (#141)
- **delivery**: Step 9 reads the milestone once with -State all (#155) (#156)


### Documentation
- **delivery**: Herdr sidebar layout starts with the repo (#149) (#150)


### Features
- **skill-tooling**: Help convention and test helper for user-invoked skills (#105) (#138)
- **github**: Github-pull-request copies the skip-adr label onto the PR (#136) (#142)
- **delivery**: /skills-install help from references/help.md (#108) (#143)
- **delivery**: /deliver help from references/help.md (#106) (#144)
- **delivery**: /planner help from references/help.md (#107) (#145)
- **github**: /github-release help from references/help.md (#109) (#146)
- **delivery**: /retro help from references/help.md (#110) (#147)
- **statusline**: /context-statusline help from references/help.md (#111) (#148)


### Performance
- **delivery**: Read milestone issues in one batched REST call (#127) (#140)


## [1.2.1] — 2026-11-01

### Bug Fixes
- **ci**: Recreate release/next after the release (#133)


## [1.2.0] — 2026-11-01

### Bug Fixes
- Deliver must select PBIs and bugs (#103) (#116)
- Deliver loses the implementer notes, spec notes never reach review and PR (#97) (#118)
- Get-GovernanceMatches diffs HEAD instead of the reviewed branch (#98) (#119)
- Governance spec check treats files like latest.ts as tests (#99) (#120)
- Standalone issue merges into main with --squash (#130) (#134)
- Release review runs governance on the wrong diff without waivers (#131) (#132)


### Documentation
- Roadmap records v1.1.0 and plans 1.2.0 (#85)
- Overview, roadmap and governance page for 1.2.0 (#112) (#129)


### Features
- **shared**: Adr skill and the governance config key (#65) (#88)
- **deliver**: Write the review result to a file (#53) (#89)
- **shared**: Spec rules in implementation (#66) (#90)
- **dotnet**: Dotnet-aspire skill for local orchestration (#61) (#91)
- **shared**: Detect-techstack reports ADRs, specs and governance (#68) (#92)
- **shared**: Code-review checks the ADR and spec rules (#67) (#93)
- **delivery**: Planner applies the ADR and spec rules (#86) (#94)
- **delivery**: Deliver handles decision PBIs and spec notes (#87) (#95)
- **delivery**: Deliver reviews release/next with Opus before the release PR (#100) (#121)
- **github**: Github-milestone skill shows the current and all milestones (#113) (#122)


### Performance
- **github**: Move hot gh reads and CI polling off GraphQL (#117) (#123)


### Refactoring
- **github-release**: Finish derives the bump from Conventional Commits (#101) (#124)


## [1.1.0] — 2026-10-31

### Bug Fixes
- GitVersion bumps the minor version on a release merge into main (#73) (#77)


### Documentation
- Roadmap records v1.0.2 and plans 1.1.0 (#73) (#74)
- Roadmap moves the herdr plugin of #17 to herdr-plugins (#17) (#75)
- Roadmap plans Node.js 26 in 1.1.0 and lists the open issues (#72) (#76)


### Features
- **deliver**: Merge into release/next without asking, end a milestone with the release PR (#78) (#79)
- **delivery**: Invoke-DeliverLoop shows its log in a herdr split pane (#12) (#81)
- **delivery**: Deliver reports step, issue and PR as herdr pane tokens (#16) (#82)
- **delivery**: Toggle the deliver log pane with a herdr key (#13) (#83)


## [1.0.2] — 2026-10-31

### Bug Fixes
- **shared**: Format-Changed formats the .jsx, .css and .html files it detects as ts (#33) (#36)
- **shared**: Get-Lessons -Check reports duplicate ids; retro separates draft errors (#44)
- **delivery**: List a failed branch delete in left (#45) (#46)
- **delivery**: Keep CI watch output unbuffered (#47) (#50)
- **delivery**: The Copilot CLI allowlist of deliver names each git write subcommand (#49) (#52)
- **delivery**: Remove-PbiWorktrees deletes merged branches with git branch -d first (#55) (#60)
- Find the flaky tests of pnpm run check (#56) (#62)


### Documentation
- ROADMAP.md for 1.1.0
- Roadmap lists the lessons PBIs #23-#28 (#29)
- Roadmap lists the lessons PBIs and puts herdr in 1.2.0 (#14) (#31)
- **delivery**: Skills-install warns that a global skill copy can shadow the project install (#48) (#51)
- Roadmap records retro #6 and the workflow.js decision (#6) (#58)


### Features
- **shared**: Lessons skill with contract and Get-Lessons.ps1 loading (#34)
- **delivery**: Skills-install names the !.agents/lessons/ gitignore exception (#26) (#35)
- **delivery**: Unattended deliver skips PBIs labelled interactive (#38)
- **shared**: Get-Lessons.ps1 -Check validates lesson files for CI (#39)
- **shared**: Implementation, code-review and planner read lessons (#25) (#40)
- **delivery**: Retro drafts lessons with status proposed (#27) (#41)
- **delivery**: Retro proposes retiring ineffective lessons (#42)


### Refactoring
- **delivery**: Remove the frozen workflow.js (#57) (#63)


## [1.0.1] — 2026-10-30

### Bug Fixes
- **test**: Group paths in the ported routing test; trigger evals are not ported yet


### Features
- Port the unreleased apm-hub release/next (#881-#907)


## [1.0.0] — 2026-10-30

### Bug Fixes
- Dead runner link in working mode; vitest failures as CI annotations
- **test**: Group paths in the remaining tests; skill names in backticks stay bare
- **statusline**: Installed skill path stays flat (.claude/skills/context-statusline)


### Features
- Skills of GravionLabs/apm-hub 3.3.0, flat under skills/, installed with npx skills


### Refactoring
- Skills in group folders skills/<group>/<name>/



