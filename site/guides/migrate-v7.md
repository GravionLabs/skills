# Migrating to v7

v7 names the language skills of Rust, C# and Kotlin after their file extension, like `ts-*` and `py-*`. The language ids change with them. The old ids are no aliases: each repository that uses one needs the steps below. A script that meets an old id stops or reports it and names the new one.

| Old id   | New id |
| :------- | :----- |
| `rust`   | `rs`   |
| `dotnet` | `cs`   |
| `kotlin` | `kt`   |

## Skills

| Old skill               | New skill           |
| :---------------------- | :------------------ |
| `rust-implementation`   | `rs-implementation` |
| `rust-test`             | `rs-test`           |
| `dotnet-implementation` | `cs-implementation` |
| `dotnet-test`           | `cs-test`           |
| `kotlin-implementation` | `kt-implementation` |
| `kotlin-test`           | `kt-test`           |

`npx skills update` cannot follow a rename. Remove each old skill and add the new one, with `-g` for a user-wide install:

```powershell
npx skills remove rust-test
npx skills add GravionLabs/skills --skill rs-test
```

Update `skills-manage` first (`npx skills update`): `/skills-manage` then lists the old skills that are still installed, with both commands for each. It removes nothing. As long as both are installed, a `deliver` worker reads only the new one.

## Config keys

Rename the keys below `format`, `lint` and `test` in `.agents/config.json`:

| Old key                                       | New key                           |
| :-------------------------------------------- | :-------------------------------- |
| `format.rust`, `lint.rust`, `test.rust`       | `format.rs`, `lint.rs`, `test.rs` |
| `format.dotnet`, `lint.dotnet`, `test.dotnet` | `format.cs`, `lint.cs`, `test.cs` |
| `format.kotlin`, `lint.kotlin`, `test.kotlin` | `format.kt`, `lint.kt`, `test.kt` |

The same ids are the values of `-Language`, for example in `lefthook.yml`: `-Language rust` is now `-Language rs`. The format and test scripts run nothing while an old key or value is left.

## `lang:` scopes

Rename the scopes of the lessons in `.agents/lessons/`: `lang:rust` to `lang:rs`, `lang:dotnet` to `lang:cs`, `lang:kotlin` to `lang:kt`. A lesson with an old scope is not loaded and is listed as skipped; `Get-Lessons.ps1 -Check` fails on it.

## Groups

The groups `rust` and `kotlin` are now `rs` and `kt`: `/skills-manage rs kt`. The group `dotnet` keeps its name.
