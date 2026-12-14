# PostgreSQL 16 with PostGIS (map and geometry functions), as in the proposal.
# Built on the official postgres:16 image rather than postgis/postgis, so the operating-system
# libraries (and therefore text sorting) match databases created earlier with postgres:16.
FROM postgres:16
RUN apt-get update \
 && apt-get install -y --no-install-recommends "postgresql-${PG_MAJOR}-postgis-3" \
 && rm -rf /var/lib/apt/lists/*
