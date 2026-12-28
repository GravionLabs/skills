# Python design

These rules add to `implementation` `references/design.md`, which holds in every language; a
convention of the project wins over both.

## Rules

- **A package per subject, a small surface.** `__init__.py` re-exports what a caller uses
  (`__all__`); other modules of the package are internal (`_name`). No `utils.py`.
- **An import inside a function only hides a cycle:** move what both need to a module below them.
  An `if TYPE_CHECKING:` import is no cycle.
- **No work at import time:** no I/O, connection, environment read or thread at module level; the
  entry point starts things.
- **A rule is a function of values**, the time included: `def is_overdue(invoice: Invoice, now: datetime) -> bool`.
  Its unit tests call it directly and cover its cases, also in a project whose tests all open a
  database. The real database is only for the access, in clearly fewer tests that do not repeat
  these cases.
- **The flow around it** reads, calls the rule and writes. It takes the database as a small
  `Protocol` with only the methods it calls, not the connection of the driver; its few
  unit tests pass a `create_autospec` mock or a fake:

  ```python
  class Invoices(Protocol):
      def find(self, invoice_id: int) -> Invoice | None: ...
      def save_reminder(self, reminder: Reminder) -> None: ...

  def remind(invoices: Invoices, invoice_id: int, now: datetime) -> Reminder: ...
  ```

- **`Protocol` only at such a seam** or for a second implementation, never a base class that only
  declares methods; else use the class itself.
- **Typed data, not dicts passed through:** `dataclass` inside, Pydantic (where the project uses it)
  at the edge, converted once.

## Check

A repository that wants one uses these; the skill installs and configures nothing by itself.

- Ruff `C901` (complexity of a function) and `PLR0915` (statements of a function)
- import-linter for the borders between packages: `layers` or `forbidden` contracts, and
  `acyclic_siblings` against cycles
