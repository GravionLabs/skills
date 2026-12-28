# Orders

- Python 3.14 service (FastAPI, psycopg 3) with a PostgreSQL database. uv, ruff, pytest and pytest-mock are installed.
- CI starts PostgreSQL in a container, sets `DATABASE_URL` and runs every `*_spec.py`; a function in it that starts with `it_` is collected.
