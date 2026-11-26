# File storage

User files live in an S3-compatible store (decision-10; SeaweedFS in the dev
stack, any S3 service in production). Code speaks the plain S3 API only.

## Bucket and keys

| Item          | Value                                                  |
|---------------|--------------------------------------------------------|
| Bucket        | `mapx` (created by the migration when missing, private)|
| Addressing    | path style (`<endpoint>/<bucket>/<key>`)               |
| Legacy files  | `user-data/<legacy user id>/<md5 of content>`          |
| Legacy images | `user-data/<legacy user id>/<md5>@<size>.<ext>`        |

The legacy API stored uploads as `user_data/<user id>/<md5>` (no extension)
and served them at `/userdata/<user id>/<md5>`; records embed that URL (story
maps and dashboards in view data). Story map images exist only as resized
variants `<md5>@sm.jpg`, `@md.jpg`, `@lg.jpg` (no original), referenced by
relative `srcset` URLs (`userdata/<user id>/<md5>@sm.jpg 400w, …`). The key
keeps the same tail, so a legacy URL maps to its object by replacing
`userdata/` with `user-data/`.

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
to `mapx-files` (`crates/files`) through the environment; it builds the
binary before reading any credential. Running the binary directly takes
`--dir --endpoint --access-key [--bucket] [--region] [--prefix] [--dry-run]`
(or `MAPX_USER_DATA`, `MAPX_S3_ENDPOINT`, `MAPX_S3_ACCESS_KEY`, …). Secrets
come from the environment only, never from flags: `MAPX_S3_SECRET_KEY`
(required) and `MAPX_LEGACY_DATABASE_URL` (optional, enables the link report;
password through `PGPASSWORD`).

For each file: the file is read in 64 KiB chunks, hashed (SHA-256, MD5) and
held in memory, at most 512 MiB per file (a larger file fails; it is sent in
one PUT). The object is then inspected: `HEAD` for size and metadata and, when
they match, a read-back of the body whose SHA-256 is authoritative. One
criterion decides both skip and post-upload verification: size, both
metadata digests and the read-back SHA-256 must all match the local file.
Absent: uploaded. Failing the criterion: replaced, then inspected again and
counted failed unless it passes. An object that failed verification is
therefore never skipped on a later run, and a re-run uploads nothing. The
`ETag` is not required (multipart and server-side encryption change it); an
`ETag` that is not the content MD5 is only counted (`etag_notes`).

The bucket is created when missing. A `409` answer is accepted only with
`BucketAlreadyOwnedByYou`; `BucketAlreadyExists` or any other answer fails.

**Trust assumptions.** The source directory is trusted and has a single
writer: nobody changes it while the migration runs. The walk never follows
symlinks (the directory given by the operator, which may itself be a symlink
to an exported copy, is resolved once to its real path; symlinks and special files below it are
counted as `skipped_special` and not uploaded), and each file is checked to
be a regular file before it is opened, but there is no handle-based
traversal against concurrent swaps. Likewise the bucket has a single writer
during the migration, so uploads use plain PUTs, not conditional ones.

The link report reads the scratch database restored by `legacy:restore`
(read-only session, refused unless the database is marked
`mapx legacy scratch`). Static SQL selects the record texts that contain
`userdata/`; Rust then extracts `userdata/<user id>/<name>` references
(absolute or relative, the marker not glued to a name character), where
`<name>` is `<md5>` or `<md5>@<size>.<ext>` and must end the text or be
followed by a character that cannot continue a file name (`?`, `#`, `/`, a
quote, space, …), so `<md5>.png` or a longer name never matches. Hidden
entries (`.DS_Store`…) are skipped and counted in `skipped_special`.
Light dump with the full dev `user_data` (4215 files): linked 472,
orphans 3742, dangling 9 of 481 references:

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
