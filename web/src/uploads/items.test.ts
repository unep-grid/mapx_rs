// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { zipEntries, zipRead } from '@/local-views/zip';

import {
  addParts,
  groupFiles,
  HOSTED_MAX_BYTES,
  payloadOf,
  titleOf,
  UPLOAD_MAX_BYTES,
} from './items';

const f = (name: string, body = 'x') => new File([body], name);

describe('upload datasets', () => {
  it('groups shapefile parts by name, and says which part is missing', () => {
    const items = groupFiles([
      f('rivers.shp'),
      f('rivers.DBF'),
      f('rivers.shx'),
      f('lakes.gpkg'),
      f('roads.shp'),
      f('notes.txt'),
    ]);
    expect(
      items.map((i) => [
        i.filename,
        i.files.length,
        i.issues.map((x) => ('ext' in x ? `${x.code}:${x.ext}` : x.code)),
      ]),
    ).toEqual([
      ['lakes.gpkg', 1, []],
      ['notes.txt', 1, ['unsupported_format']],
      ['rivers.zip', 3, ['missing_part:prj']],
      ['roads.zip', 1, ['missing_part:dbf', 'missing_part:shx', 'missing_part:prj']],
    ]);
    const rivers = items[2];
    if (!rivers) throw new Error('rivers');
    expect(addParts(rivers, [f('rivers.prj')]).item.issues).toEqual([]);
    // Another file dropped on a shapefile's card is not taken in: its own dataset.
    const other = addParts(rivers, [f('lakes.geojson'), f('roads.prj')]);
    expect(other.item).toBe(rivers);
    expect(other.rest.map((x) => x.name)).toEqual(['lakes.geojson', 'roads.prj']);
    const zipped = groupFiles([f('x.zip')])[0];
    if (!zipped) throw new Error('zip');
    expect(addParts(zipped, [f('x.prj')]).rest).toHaveLength(1);
    expect(titleOf('rivers.zip')).toBe('rivers');
    expect(groupFiles([f('t.csv')])[0]?.spatial).toBe(false);
  });

  it('flags files too large for the server', () => {
    const big = { name: 'big.gpkg', size: UPLOAD_MAX_BYTES + 1 } as File;
    expect(groupFiles([big])[0]?.issues).toEqual([{ code: 'too_large' }]);
  });

  it('takes a PMTiles archive as a hosted file, with its own size limit and no settings', () => {
    const pm = { name: 'World.pmtiles', size: UPLOAD_MAX_BYTES + 1 } as File;
    const [item] = groupFiles([pm]);
    expect(item).toMatchObject({ hosted: true, spatial: false, issues: [] });
    const huge = { name: 'huge.pmtiles', size: HOSTED_MAX_BYTES + 1 } as File;
    expect(groupFiles([huge])[0]?.issues).toEqual([{ code: 'too_large' }]);
    expect(groupFiles([f('a.gpkg')])[0]?.hosted).toBe(false);
  });

  it('zips the parts of a shapefile into an archive the server reads', async () => {
    const [item] = groupFiles([
      f('a.shp', 'SHP'),
      f('a.dbf', 'DBF'),
      f('a.shx', 'SHX'),
      f('a.prj', 'PRJ'),
    ]);
    if (!item) throw new Error('item');
    const zip = new Uint8Array(await (await payloadOf(item)).arrayBuffer());
    const entries = zipEntries(zip);
    expect(entries.map((e) => e.name)).toEqual(['a.shp', 'a.dbf', 'a.shx', 'a.prj']);
    const dbf = entries[1];
    if (!dbf) throw new Error('dbf');
    expect(new TextDecoder().decode(await zipRead(zip, dbf, 100))).toBe('DBF');
    // One file goes as it is.
    const one = groupFiles([f('x.gpkg', 'GPKG')])[0];
    if (!one) throw new Error('one');
    expect(await payloadOf(one)).toBe(one.files[0]);
  });
});
