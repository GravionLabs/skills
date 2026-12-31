# Background persistence: the exception

The check `persistence` of the pull request (`GravionLabs/ci`) fails a mechanism that runs or starts when the app is not running, and an installer that starts a script host. The only exception needs an accepted ADR (`adr`) and the explicit approval of the owner; the file with the mechanism names the ADR in a line `persistence-allowed: <path of the ADR>`. Then:

- opt-in, never on by default
- removed by the uninstaller (NSIS `NSIS_HOOK_PREUNINSTALL`, or package removal) and covered by a test
- signed binaries

Without both, do not add the mechanism; ask the owner.
