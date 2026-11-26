# File storage

User files live in an S3-compatible store (decision-10; SeaweedFS in the dev
stack, any S3 service in production). Code speaks the plain S3 API only.

## Bucket and keys

| Item          | Value                                                  |
|---------------|--------------------------------------------------------|
| Bucket        | `mapx` (created by the migration when missing, private)|
| Addressing    | path style (`<endpoint>/<bucket>/<key>`)               |
| Legacy files  | `user-data/<legacy user id>/<md5 of content>`          |

The legacy API stored uploads as `user_data/<user id>/<md5>` (no extension)
and served them at `/userdata/<user id>/<md5>`; records embed that URL (story
maps and dashboards in view data). The key keeps the same tail, so a legacy
URL maps to its object by replacing `/userdata/` with `user-data/`.

Every object carries:

- `x-amz-meta-sha256`, `x-amz-meta-md5`: content digests, lowercase hex;
- `Content-Type` sniffed from the content (JPEG, PNG, GIF, WebP, PDF, else
  `application/octet-stream`).

## Migration of legacy user_data

```sh
npm run legacy:files -- [user_data dir] [--dry-run]
```

Default directory `_legacy_data/user_data` (git-ignored, private). The script
(`scripts/legacy-files.sh`) reads the S3 endpoint and credentials and the
database credentials from the running `mapx-rs` containers and passes them
to `mapx-files` (`crates/files`) through the environment. Running the binary
directly takes `--dir --endpoint --access-key --secret-key [--bucket]
[--database-url]` or the matching `MAPX_*` variables (`--help`).

For each file: SHA-256 and MD5 are computed; the object is looked up by key.
Same size and same `sha256` metadata: skipped. Absent: uploaded. Different or
without checksum: replaced. After each upload the object is read back and
size, both metadata digests and the `ETag` (MD5 of a single-part upload) must
match, or the file counts as failed. A re-run therefore uploads nothing.

The link report reads the scratch database restored by `legacy:restore`
(read-only session, refused unless the database is marked
`mapx legacy scratch`) and extracts `/userdata/<user id>/<md5>` references
with static SQL:

| Count          | Meaning                                                   |
|----------------|-----------------------------------------------------------|
| `linked`       | files referenced by a current record (latest view version or project) |
| `history_only` | files referenced only by older view versions              |
| `orphans`      | files referenced by no record                             |
| `nonstandard`  | files outside the `<user id>/<md5>` layout                |
| `references`   | distinct references held by current records               |
| `dangling`     | current references with no file in the directory          |

Output is counts only (no file names, no content) and ends with
`files exit=<code>`: 0 ok, 1 a file failed or the link report failed, 2
usage or setup error.

The client has no TLS backend yet (dev stack is plain HTTP on 127.0.0.1):
an HTTPS production endpoint needs a TLS feature, whose certificate store
licence must pass `cargo deny` first.
