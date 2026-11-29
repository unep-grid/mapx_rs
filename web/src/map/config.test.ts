// SPDX-License-Identifier: GPL-3.0-or-later
import { assetBase, DEFAULT_ASSET_BASE } from './config';

const origin = 'http://app.mapx.rs';

describe('asset base', () => {
  it('defaults to the MapX API S3 proxy', () => {
    expect(assetBase({}, origin)).toBe(DEFAULT_ASSET_BASE);
    expect(assetBase({ VITE_MAPX_ASSET_BASE_URL: '  ' }, origin)).toBe(DEFAULT_ASSET_BASE);
  });

  it('accepts absolute and same-origin bases, without a trailing slash', () => {
    expect(assetBase({ VITE_MAPX_ASSET_BASE_URL: 'http://api.mapx.rs/s3/' }, origin)).toBe(
      'http://api.mapx.rs/s3',
    );
    expect(assetBase({ VITE_MAPX_ASSET_BASE_URL: '/s3' }, origin)).toBe('http://app.mapx.rs/s3');
  });

  it('refuses other schemes, queries and fragments', () => {
    expect(() => assetBase({ VITE_MAPX_ASSET_BASE_URL: 'ftp://x/s3' }, origin)).toThrow(/http/);
    expect(() => assetBase({ VITE_MAPX_ASSET_BASE_URL: 'https://x/s3?a=1' }, origin)).toThrow(
      /query/,
    );
  });
});
