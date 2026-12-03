#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Audit of the user code of a legacy MapX database (docs/user-code.md):
# dashboard widget scripts and custom code (cc) views in `mx_views_latest`.
# Read-only (each query in a READ ONLY transaction); counts only, no code out.
#
#   sh scripts/legacy-user-code-audit.sh <out_dir> [psql args...]
#
# Examples:
#   sh scripts/legacy-user-code-audit.sh _audit_db/v2_out "postgres://user@host:5432/mapx"
#   PSQL="docker exec -i <container> psql -U <user> -d <db>" \
#     sh scripts/legacy-user-code-audit.sh _audit_db/v2_out
#
# Writes one CSV per query into <out_dir> (keep it out of git), prints one line
# per file and ends with "audit exit=<code>". Project ids are replaced by a rank
# unless PROJECT_IDS=1.
set -u

fail() { echo "FAIL $1"; echo "audit exit=${2:-1}"; exit "${2:-1}"; }

out=${1:-}
[ -n "$out" ] || fail "usage: legacy-user-code-audit.sh <out_dir> [psql args...]" 2
shift
mkdir -p "$out" || fail "cannot create $out" 2

# Every script, widget or cc, with its view (one CTE, inlined in each query).
code="SELECT v.id, v.type, v.project, v.date_modified, 'widget'::text AS kind, w->>'script' AS src
  FROM mx_views_latest v,
       jsonb_array_elements(CASE WHEN jsonb_typeof(v.data#>'{dashboard,widgets}') = 'array'
                                 THEN v.data#>'{dashboard,widgets}' ELSE '[]' END) w
  WHERE coalesce(w->>'script', '') <> ''
  UNION ALL
  SELECT v.id, v.type, v.project, v.date_modified, 'cc', v.data->>'methods'
  FROM mx_views_latest v
  WHERE v.type = 'cc' AND coalesce(v.data->>'methods', '') <> ''"

if [ "${PROJECT_IDS:-0}" = 1 ]; then
  project="project"
else
  project="'P' || row_number() OVER (ORDER BY count(DISTINCT id) DESC, count(*) DESC)"
fi

status=0

# q <name> [psql args...]: run the query read on stdin as CSV into <out>/<name>.csv.
q() {
  name=$1
  shift
  sql=$(cat)
  file="$out/$name.csv"
  # shellcheck disable=SC2086 # PSQL is a command line, split on purpose.
  if printf 'BEGIN READ ONLY;\nCOPY (WITH code AS (%s)\n%s) TO STDOUT WITH CSV HEADER;\nCOMMIT;\n' \
    "$code" "$sql" | ${PSQL:-psql} -X -q -v ON_ERROR_STOP=1 "$@" >"$file" 2>"$file.err"; then
    rm -f "$file.err"
    echo "ok   $name: $(($(wc -l <"$file") - 1)) rows"
  else
    echo "FAIL $name: $(head -c 300 "$file.err" | tr '\n' ' ')"
    status=1
  fi
}

q 01_code_by_kind_and_deps "$@" <<'SQL'
SELECT kind, type, count(*) AS scripts, count(DISTINCT id) AS views,
       count(DISTINCT project) AS projects,
       count(*) FILTER (WHERE src ~ 'modulesLoad|moduleLoad')            AS loader,
       count(*) FILTER (WHERE src ~ 'modules\.\w+')                      AS modules_dot,
       count(*) FILTER (WHERE src ~ 'mx\.helpers|\mel\(')                AS helpers,
       count(*) FILTER (WHERE src ~ '\mmx\.')                            AS mx_global,
       count(*) FILTER (WHERE src ~ '\mmap\.\w+\s*\(')                   AS map_calls,
       count(*) FILTER (WHERE src ~ '\mfetch\(|XMLHttpRequest|\$\.ajax') AS network,
       count(*) FILTER (WHERE src ~ 'document\.|window\.')               AS dom
FROM code GROUP BY 1, 2 ORDER BY 1, 2
SQL

q 02_modules_declared_and_loaded "$@" <<'SQL'
SELECT 'declared' AS how, m AS module, count(DISTINCT v.id) AS views
FROM mx_views_latest v,
     jsonb_array_elements_text(CASE WHEN jsonb_typeof(v.data#>'{dashboard,modules}') = 'array'
                                    THEN v.data#>'{dashboard,modules}' ELSE '[]' END) m
GROUP BY 2
UNION ALL
SELECT 'loaded', x[1], count(DISTINCT id)
FROM code, regexp_matches(src, 'modules?Load\(\s*\[?\s*["''](\w[\w-]*)', 'g') AS x
GROUP BY 2 ORDER BY 1, 3 DESC
SQL

q 03_extensions "$@" <<'SQL'
SELECT x[1] AS extension, count(DISTINCT id) AS views, count(DISTINCT project) AS projects
FROM code, regexp_matches(src, 'moduleLoad\(\s*["'']extension["'']\s*,\s*["''](\w+)', 'g') AS x
GROUP BY 1 ORDER BY 2 DESC
SQL

q 04_script_shapes "$@" <<'SQL'
SELECT kind, count(*) AS scripts, count(DISTINCT shape) AS shapes,
       count(DISTINCT shape) FILTER (WHERE n >= 5) AS shapes_used_5_plus
FROM (SELECT kind, shape, count(*) OVER (PARTITION BY kind, shape) AS n
      FROM (SELECT kind, md5(regexp_replace(regexp_replace(src,
              '/\*[\s\S]*?\*/|//[^\n]*', '', 'g'), '\s+', '', 'g')) AS shape FROM code) s) t
GROUP BY 1 ORDER BY 1
SQL

q 05_helpers "$@" <<'SQL'
SELECT fn, count(*) AS uses, count(DISTINCT id) AS views
FROM (SELECT id, (regexp_matches(src, 'mx\.helpers\.(\w+)', 'g'))[1] AS fn FROM code
      UNION ALL
      SELECT id, trim(split_part(trim(f), ':', 1))
      FROM code,
           regexp_matches(src, '\{([^{}]*)\}\s*=\s*mx\.helpers', 'g') AS d,
           regexp_split_to_table(d[1], ',') AS f) used
WHERE fn ~ '^\w+$' GROUP BY 1 ORDER BY 3 DESC, 2 DESC
SQL

q 06_map_methods "$@" <<'SQL'
SELECT m[1] AS method, count(*) AS uses, count(DISTINCT id) AS views
FROM code, regexp_matches(src, '\mmap\.(\w+)\s*\(', 'g') AS m
GROUP BY 1 ORDER BY 3 DESC, 2 DESC
SQL

q 07_projects "$@" <<SQL
SELECT $project AS project, count(DISTINCT id) AS views, count(*) AS scripts,
       round(100.0 * count(DISTINCT id) / sum(count(DISTINCT id)) OVER (), 1) AS pct_views
FROM code GROUP BY code.project ORDER BY 2 DESC
SQL

q 08_age "$@" <<'SQL'
SELECT extract(year FROM date_modified)::int AS year, kind,
       count(DISTINCT id) AS views, count(*) AS scripts
FROM code GROUP BY 1, 2 ORDER BY 1, 2
SQL

q 09_hosts "$@" <<'SQL'
SELECT lower(h[1]) AS host, count(*) AS uses, count(DISTINCT id) AS views
FROM code, regexp_matches(src, 'https?://([A-Za-z0-9.-]+)', 'g') AS h
GROUP BY 1 ORDER BY 3 DESC
SQL

echo "audit exit=$status"
exit "$status"
