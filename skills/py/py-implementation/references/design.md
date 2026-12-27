# Python design

The border of a unit is the package. These rules add to `implementation` `references/design.md`,
which holds in every language; a convention of the project wins over both.

## Rules

- **A package per subject, a small surface.** `__init__.py` re-exports what a caller uses
  (`__all__`); other modules of the package are internal (`_name`).
  - Bad: a `utils.py` for everything; `from billing._tax import _rate` outside `billing`
  - Good: `billing/__init__.py` with `__all__ = ["Invoice", "total"]`
- **No import cycles.** Move what both need to a module below them. An import inside a function
  only hides the cycle; an `if TYPE_CHECKING:` import is no cycle.
- **No work at import time:** no I/O, connection, environment read or thread at module level.
  Definitions, constants and `logging.getLogger(__name__)` are no work; the entry point starts things.
  - Bad: `db = connect(os.environ["DB_URL"])` at module level
  - Good: `def open_db(url: str) -> Db: return connect(url)`, called by the entry point
- **`Protocol` at a real seam** (a second implementation, or I/O a test replaces), not a base class
  that only declares methods. No second implementation and no seam: use the class itself.
  - Bad: `class Store(ABC)` with one subclass
  - Good: `class Store(Protocol): def save(self, order: Order) -> None: ...`
- **I/O at the edge.** The deciding functions take values and return values.
- **Typed data, not dicts passed through:** `dataclass` inside, Pydantic (where the project uses it)
  at the edge, converted once.
  - Bad: `def total(order: dict) -> float: return order["net"] * order["rate"]`
  - Good: `def total(order: Order) -> Decimal: return order.net * order.rate`

## Check

A repository that wants one uses these; the skill installs and configures nothing by itself.

- Ruff `C901` (complexity of a function) and `PLR0915` (statements of a function)
- import-linter for the borders between packages: `layers` or `forbidden` contracts, and
  `acyclic_siblings` against cycles
