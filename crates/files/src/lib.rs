// SPDX-License-Identifier: GPL-3.0-or-later
//! Migration of legacy MapX `user_data` files to S3 (docs/storage.md).

pub mod checksum;
pub mod db;
pub mod key;
pub mod link;
pub mod migrate;
pub mod plan;
pub mod scan;
pub mod store;
#[doc(hidden)]
pub mod testdir;
