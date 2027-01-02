# Third-party notices for the Android app

This index covers every registry package in `mobile/Cargo.lock`, including
target-specific, optional and build dependencies, many of which are not linked
into an APK; every package in `mobile/package-lock.json`, which locks the
build tool; and every library that Gradle resolves for the runtime classpath of
the release build, such as AndroidX, Material Components and the Kotlin standard
library, at the versions locked in `mobile/gen/android/app/gradle.lockfile`.

An APK does not contain all of those libraries in full: some modules, such as
bills of materials, add no artifact to the classpath, and the release build
removes code it finds unused. Gradle, its plugins and the Android build tools
are not put into the APK and are not listed. Tauri's Android library is compiled
from the `tauri` crate and is covered by that crate's row.

The Rust standard library, which the native library in the APK contains, and the
npm packages of the interface are not listed here but in
[the desktop notices](THIRD-PARTY-NOTICES.md), which are generated and checked by
`scripts/notices.mjs`. In a delivery bundle of the app, that file,
`THIRD-PARTY-NOTICES.md`, is next to the APK, and the license and notice texts
that both indexes link to are in the source archive of the bundle, in
`docs/dependency-licenses/`.

License names are the terms each package declares in its published manifest or,
for npm packages, in the lock. For a Gradle library they are the names in its
published POM or, where that declares no license, in the nearest parent POM that
does; where none does, the row says `Not declared`.

Notice files are retained under `dependency-licenses/`. They are verbatim copies
from the published archive or, where `UPSTREAM-SOURCE.json` beside them says so,
from the upstream source it names. A Rust package marked as publishing none has
no file in its archive that is named like a license, copyright or notice text,
and nothing is invented for it. For every Gradle library, the generator also
writes `POM-LICENSES.json`: the license names and addresses as the POM gives
them, the POM they come from, and the notice files found in the artifact with
their SHA-256. Many of these libraries ship no license text, and their rows say
so.

Project source uses the repository GNU GPLv3 license (`GPL-3.0-only`).

## Rust packages

| Component | Version | Declared license | Included notices |
| --- | --- | --- | --- |
| adler2 | 2.0.1 | 0BSD OR MIT OR Apache-2.0 | [files](dependency-licenses/adler2-2.0.1/) |
| adler32furious | 0.1.3 | MIT OR Apache-2.0 | [files](dependency-licenses/adler32furious-0.1.3/) |
| aes | 0.8.4 | MIT OR Apache-2.0 | [files](dependency-licenses/aes-0.8.4/) |
| aho-corasick | 1.1.5 | Unlicense OR MIT | [files](dependency-licenses/aho-corasick-1.1.5/) |
| alloc-no-stdlib | 3.0.0 | BSD-3-Clause | [files](dependency-licenses/alloc-no-stdlib-3.0.0/) |
| alloc-stdlib | 0.3.0 | BSD-3-Clause | none published in the archive |
| android-native-keyring-store | 2.0.0 | MIT OR Apache-2.0 | [files](dependency-licenses/android-native-keyring-store-2.0.0/) |
| anyhow | 1.0.106 | MIT OR Apache-2.0 | [files](dependency-licenses/anyhow-1.0.106/) |
| async-broadcast | 0.7.2 | MIT OR Apache-2.0 | [files](dependency-licenses/async-broadcast-0.7.2/) |
| async-channel | 2.5.0 | Apache-2.0 OR MIT | [files](dependency-licenses/async-channel-2.5.0/) |
| async-io | 2.6.0 | Apache-2.0 OR MIT | [files](dependency-licenses/async-io-2.6.0/) |
| async-lock | 3.4.2 | Apache-2.0 OR MIT | [files](dependency-licenses/async-lock-3.4.2/) |
| async-process | 2.5.0 | Apache-2.0 OR MIT | [files](dependency-licenses/async-process-2.5.0/) |
| async-recursion | 1.2.0 | MIT OR Apache-2.0 | [files](dependency-licenses/async-recursion-1.2.0/) |
| async-signal | 0.2.14 | Apache-2.0 OR MIT | [files](dependency-licenses/async-signal-0.2.14/) |
| async-task | 4.7.1 | Apache-2.0 OR MIT | [files](dependency-licenses/async-task-4.7.1/) |
| async-trait | 0.1.92 | MIT OR Apache-2.0 | [files](dependency-licenses/async-trait-0.1.92/) |
| atk | 0.19.0 | MIT | [files](dependency-licenses/atk-0.19.0/) |
| atk-sys | 0.19.0 | MIT | [files](dependency-licenses/atk-sys-0.19.0/) |
| atomic-waker | 1.1.2 | Apache-2.0 OR MIT | [files](dependency-licenses/atomic-waker-1.1.2/) |
| autocfg | 1.5.1 | Apache-2.0 OR MIT | [files](dependency-licenses/autocfg-1.5.1/) |
| base64 | 0.21.7 | MIT OR Apache-2.0 | [files](dependency-licenses/base64-0.21.7/) |
| base64 | 0.22.1 | MIT OR Apache-2.0 | [files](dependency-licenses/base64-0.22.1/) |
| base64 | 0.23.1 | MIT OR Apache-2.0 | [files](dependency-licenses/base64-0.23.1/) |
| bit-set | 0.11.1 | Apache-2.0 OR MIT | [files](dependency-licenses/bit-set-0.11.1/) |
| bit-vec | 0.10.2 | Apache-2.0 OR MIT | [files](dependency-licenses/bit-vec-0.10.2/) |
| bitflags | 2.13.2 | MIT OR Apache-2.0 | [files](dependency-licenses/bitflags-2.13.2/) |
| block-buffer | 0.10.4 | MIT OR Apache-2.0 | [files](dependency-licenses/block-buffer-0.10.4/) |
| block-buffer | 0.12.1 | MIT OR Apache-2.0 | [files](dependency-licenses/block-buffer-0.12.1/) |
| block-padding | 0.3.3 | MIT OR Apache-2.0 | [files](dependency-licenses/block-padding-0.3.3/) |
| block2 | 0.6.2 | MIT | none published in the archive |
| blocking | 1.7.0 | Apache-2.0 OR MIT | [files](dependency-licenses/blocking-1.7.0/) |
| brotli | 9.1.6 | BSD-3-Clause AND MIT | [files](dependency-licenses/brotli-9.1.6/) |
| brotli-decompressor | 6.4.3 | BSD-3-Clause/MIT | [files](dependency-licenses/brotli-decompressor-6.4.3/) |
| bumpalo | 3.20.3 | MIT OR Apache-2.0 | [files](dependency-licenses/bumpalo-3.20.3/) |
| byteorder | 1.5.0 | Unlicense OR MIT | [files](dependency-licenses/byteorder-1.5.0/) |
| bytes | 1.12.1 | MIT | [files](dependency-licenses/bytes-1.12.1/) |
| cairo-rs | 0.22.11 | MIT | [files](dependency-licenses/cairo-rs-0.22.11/) |
| cairo-sys-rs | 0.22.9 | MIT | [files](dependency-licenses/cairo-sys-rs-0.22.9/) |
| camino | 1.2.6 | MIT OR Apache-2.0 | [files](dependency-licenses/camino-1.2.6/) |
| cargo-platform | 0.3.5 | MIT OR Apache-2.0 | [files](dependency-licenses/cargo-platform-0.3.5/) |
| cargo_metadata | 0.23.1 | MIT | [files](dependency-licenses/cargo_metadata-0.23.1/) |
| cargo_toml | 1.0.1 | Apache-2.0 OR MIT | [files](dependency-licenses/cargo_toml-1.0.1/) |
| cbc | 0.1.2 | MIT OR Apache-2.0 | [files](dependency-licenses/cbc-0.1.2/) |
| cc | 1.6.0 | MIT OR Apache-2.0 | [files](dependency-licenses/cc-1.6.0/) |
| cesu8 | 1.1.0 | Apache-2.0/MIT | [files](dependency-licenses/cesu8-1.1.0/) |
| cfb | 0.14.0 | MIT | [files](dependency-licenses/cfb-0.14.0/) |
| cfg-expr | 0.20.11 | MIT OR Apache-2.0 | [files](dependency-licenses/cfg-expr-0.20.11/) |
| cfg-if | 1.0.5 | MIT OR Apache-2.0 | [files](dependency-licenses/cfg-if-1.0.5/) |
| cfg_aliases | 0.2.2 | MIT | [files](dependency-licenses/cfg_aliases-0.2.2/) |
| chacha20 | 0.10.2 | MIT OR Apache-2.0 | [files](dependency-licenses/chacha20-0.10.2/) |
| cipher | 0.4.4 | MIT OR Apache-2.0 | [files](dependency-licenses/cipher-0.4.4/) |
| combine | 4.6.8 | MIT | [files](dependency-licenses/combine-4.6.8/) |
| concurrent-queue | 2.5.0 | Apache-2.0 OR MIT | [files](dependency-licenses/concurrent-queue-2.5.0/) |
| const-oid | 0.10.2 | Apache-2.0 OR MIT | [files](dependency-licenses/const-oid-0.10.2/) |
| cookie | 0.18.4 | MIT OR Apache-2.0 | [files](dependency-licenses/cookie-0.18.4/) |
| core-foundation | 0.10.1 | MIT OR Apache-2.0 | [files](dependency-licenses/core-foundation-0.10.1/) |
| core-foundation | 0.9.4 | MIT OR Apache-2.0 | [files](dependency-licenses/core-foundation-0.9.4/) |
| core-foundation-sys | 0.8.7 | MIT OR Apache-2.0 | [files](dependency-licenses/core-foundation-sys-0.8.7/) |
| cpufeatures | 0.2.17 | MIT OR Apache-2.0 | [files](dependency-licenses/cpufeatures-0.2.17/) |
| cpufeatures | 0.3.1 | MIT OR Apache-2.0 | [files](dependency-licenses/cpufeatures-0.3.1/) |
| crc32fast | 1.5.6 | MIT OR Apache-2.0 | [files](dependency-licenses/crc32fast-1.5.6/) |
| crossbeam-channel | 0.5.17 | MIT OR Apache-2.0 | [files](dependency-licenses/crossbeam-channel-0.5.17/) |
| crossbeam-utils | 0.8.23 | MIT OR Apache-2.0 | [files](dependency-licenses/crossbeam-utils-0.8.23/) |
| crypto-common | 0.1.7 | MIT OR Apache-2.0 | [files](dependency-licenses/crypto-common-0.1.7/) |
| crypto-common | 0.2.2 | MIT OR Apache-2.0 | [files](dependency-licenses/crypto-common-0.2.2/) |
| cssparser | 0.38.0 | MPL-2.0 | [files](dependency-licenses/cssparser-0.38.0/) |
| cssparser-macros | 0.7.1 | MPL-2.0 | [files](dependency-licenses/cssparser-macros-0.7.1/) |
| ctor | 1.0.15 | Apache-2.0 OR MIT | [files](dependency-licenses/ctor-1.0.15/) |
| darling | 0.24.1 | MIT | [files](dependency-licenses/darling-0.24.1/) |
| darling_core | 0.24.1 | MIT | [files](dependency-licenses/darling_core-0.24.1/) |
| darling_macro | 0.24.1 | MIT | [files](dependency-licenses/darling_macro-0.24.1/) |
| data-encoding | 2.11.1 | MIT | [files](dependency-licenses/data-encoding-2.11.1/) |
| dbus | 0.9.12 | Apache-2.0/MIT | [files](dependency-licenses/dbus-0.9.12/) |
| dbus-secret-service | 4.1.0 | MIT OR Apache-2.0 | [files](dependency-licenses/dbus-secret-service-4.1.0/) |
| deranged | 0.5.8 | MIT OR Apache-2.0 | [files](dependency-licenses/deranged-0.5.8/) |
| derive_more | 2.1.1 | MIT | [files](dependency-licenses/derive_more-2.1.1/) |
| derive_more-impl | 2.1.1 | MIT | [files](dependency-licenses/derive_more-impl-2.1.1/) |
| digest | 0.10.7 | MIT OR Apache-2.0 | [files](dependency-licenses/digest-0.10.7/) |
| digest | 0.11.3 | MIT OR Apache-2.0 | [files](dependency-licenses/digest-0.11.3/) |
| directories | 6.0.0 | MIT OR Apache-2.0 | [files](dependency-licenses/directories-6.0.0/) |
| dirs | 7.0.0 | MIT OR Apache-2.0 | [files](dependency-licenses/dirs-7.0.0/) |
| dirs-sys | 0.5.0 | MIT OR Apache-2.0 | [files](dependency-licenses/dirs-sys-0.5.0/) |
| dispatch2 | 0.3.1 | Zlib OR Apache-2.0 OR MIT | [files](dependency-licenses/dispatch2-0.3.1/) |
| displaydoc | 0.2.7 | MIT OR Apache-2.0 | [files](dependency-licenses/displaydoc-0.2.7/) |
| dlopen2 | 0.8.2 | MIT | none published in the archive |
| dlopen2_derive | 0.4.3 | MIT | none published in the archive |
| dom_query | 0.30.1 | MIT | [files](dependency-licenses/dom_query-0.30.1/) |
| dpi | 0.1.2 | Apache-2.0 AND MIT | [files](dependency-licenses/dpi-0.1.2/) |
| dtoa | 1.0.11 | MIT OR Apache-2.0 | [files](dependency-licenses/dtoa-1.0.11/) |
| dtoa-short | 0.3.5 | MPL-2.0 | [files](dependency-licenses/dtoa-short-0.3.5/) |
| dunce | 1.0.5 | CC0-1.0 OR MIT-0 OR Apache-2.0 | [files](dependency-licenses/dunce-1.0.5/) |
| dyn-clone | 1.0.20 | MIT OR Apache-2.0 | [files](dependency-licenses/dyn-clone-1.0.20/) |
| embed-resource | 3.0.12 | MIT | [files](dependency-licenses/embed-resource-3.0.12/) |
| embed_plist | 1.2.2 | MIT OR Apache-2.0 | [files](dependency-licenses/embed_plist-1.2.2/) |
| endi | 1.1.1 | MIT | [files](dependency-licenses/endi-1.1.1/) |
| enumflags2 | 0.7.12 | MIT OR Apache-2.0 | [files](dependency-licenses/enumflags2-0.7.12/) |
| enumflags2_derive | 0.7.12 | MIT OR Apache-2.0 | [files](dependency-licenses/enumflags2_derive-0.7.12/) |
| equivalent | 1.0.3 | Apache-2.0 OR MIT | [files](dependency-licenses/equivalent-1.0.3/) |
| erased-serde | 0.4.12 | MIT OR Apache-2.0 | [files](dependency-licenses/erased-serde-0.4.12/) |
| errno | 0.3.14 | MIT OR Apache-2.0 | [files](dependency-licenses/errno-0.3.14/) |
| event-listener | 5.4.2 | Apache-2.0 OR MIT | [files](dependency-licenses/event-listener-5.4.2/) |
| event-listener-strategy | 0.5.4 | Apache-2.0 OR MIT | [files](dependency-licenses/event-listener-strategy-0.5.4/) |
| fastrand | 2.5.0 | Apache-2.0 OR MIT | [files](dependency-licenses/fastrand-2.5.0/) |
| fdeflate | 0.3.7 | MIT OR Apache-2.0 | [files](dependency-licenses/fdeflate-0.3.7/) |
| field-offset | 0.3.8 | MIT OR Apache-2.0 | [files](dependency-licenses/field-offset-0.3.8/) |
| find-msvc-tools | 0.1.14 | MIT OR Apache-2.0 | [files](dependency-licenses/find-msvc-tools-0.1.14/) |
| flate2 | 1.2.0 | MIT OR Apache-2.0 | [files](dependency-licenses/flate2-1.2.0/) |
| fnv | 1.0.7 | Apache-2.0 / MIT | [files](dependency-licenses/fnv-1.0.7/) |
| foldhash | 0.2.0 | Zlib | [files](dependency-licenses/foldhash-0.2.0/) |
| foreign-types | 0.3.2 | MIT/Apache-2.0 | [files](dependency-licenses/foreign-types-0.3.2/) |
| foreign-types-shared | 0.1.1 | MIT/Apache-2.0 | [files](dependency-licenses/foreign-types-shared-0.1.1/) |
| form_urlencoded | 1.2.2 | MIT OR Apache-2.0 | [files](dependency-licenses/form_urlencoded-1.2.2/) |
| fs2 | 0.4.3 | MIT/Apache-2.0 | [files](dependency-licenses/fs2-0.4.3/) |
| futures-channel | 0.3.34 | MIT OR Apache-2.0 | [files](dependency-licenses/futures-channel-0.3.34/) |
| futures-core | 0.3.34 | MIT OR Apache-2.0 | [files](dependency-licenses/futures-core-0.3.34/) |
| futures-executor | 0.3.34 | MIT OR Apache-2.0 | [files](dependency-licenses/futures-executor-0.3.34/) |
| futures-io | 0.3.34 | MIT OR Apache-2.0 | [files](dependency-licenses/futures-io-0.3.34/) |
| futures-lite | 2.6.1 | Apache-2.0 OR MIT | [files](dependency-licenses/futures-lite-2.6.1/) |
| futures-macro | 0.3.34 | MIT OR Apache-2.0 | [files](dependency-licenses/futures-macro-0.3.34/) |
| futures-sink | 0.3.34 | MIT OR Apache-2.0 | [files](dependency-licenses/futures-sink-0.3.34/) |
| futures-task | 0.3.34 | MIT OR Apache-2.0 | [files](dependency-licenses/futures-task-0.3.34/) |
| futures-util | 0.3.34 | MIT OR Apache-2.0 | [files](dependency-licenses/futures-util-0.3.34/) |
| gdk | 0.19.0 | MIT | [files](dependency-licenses/gdk-0.19.0/) |
| gdk-pixbuf | 0.22.11 | MIT | [files](dependency-licenses/gdk-pixbuf-0.22.11/) |
| gdk-pixbuf-sys | 0.22.9 | MIT | [files](dependency-licenses/gdk-pixbuf-sys-0.22.9/) |
| gdk-sys | 0.19.0 | MIT | [files](dependency-licenses/gdk-sys-0.19.0/) |
| gdkwayland-sys | 0.19.0 | MIT | [files](dependency-licenses/gdkwayland-sys-0.19.0/) |
| generic-array | 0.14.7 | MIT | [files](dependency-licenses/generic-array-0.14.7/) |
| getrandom | 0.2.17 | MIT OR Apache-2.0 | [files](dependency-licenses/getrandom-0.2.17/) |
| getrandom | 0.3.4 | MIT OR Apache-2.0 | [files](dependency-licenses/getrandom-0.3.4/) |
| getrandom | 0.4.4 | MIT OR Apache-2.0 | [files](dependency-licenses/getrandom-0.4.4/) |
| gio | 0.22.11 | MIT | [files](dependency-licenses/gio-0.22.11/) |
| gio-sys | 0.22.11 | MIT | [files](dependency-licenses/gio-sys-0.22.11/) |
| glib | 0.22.11 | MIT | [files](dependency-licenses/glib-0.22.11/) |
| glib-macros | 0.22.11 | MIT | [files](dependency-licenses/glib-macros-0.22.11/) |
| glib-sys | 0.22.11 | MIT | [files](dependency-licenses/glib-sys-0.22.11/) |
| glob | 0.3.4 | MIT OR Apache-2.0 | [files](dependency-licenses/glob-0.3.4/) |
| gobject-sys | 0.22.9 | MIT | [files](dependency-licenses/gobject-sys-0.22.9/) |
| gtk | 0.19.0 | MIT | [files](dependency-licenses/gtk-0.19.0/) |
| gtk-sys | 0.19.0 | MIT | [files](dependency-licenses/gtk-sys-0.19.0/) |
| gtk3-macros | 0.19.0 | MIT | [files](dependency-licenses/gtk3-macros-0.19.0/) |
| hashbrown | 0.17.1 | MIT OR Apache-2.0 | [files](dependency-licenses/hashbrown-0.17.1/) |
| heck | 0.5.0 | MIT OR Apache-2.0 | [files](dependency-licenses/heck-0.5.0/) |
| hermit-abi | 0.5.3 | MIT OR Apache-2.0 | [files](dependency-licenses/hermit-abi-0.5.3/) |
| hex | 0.4.3 | MIT OR Apache-2.0 | [files](dependency-licenses/hex-0.4.3/) |
| hkdf | 0.12.4 | MIT OR Apache-2.0 | [files](dependency-licenses/hkdf-0.12.4/) |
| hmac | 0.12.1 | MIT OR Apache-2.0 | [files](dependency-licenses/hmac-0.12.1/) |
| html5ever | 0.40.1 | MIT OR Apache-2.0 | [files](dependency-licenses/html5ever-0.40.1/) |
| http | 1.5.0 | MIT OR Apache-2.0 | [files](dependency-licenses/http-1.5.0/) |
| http-body | 1.1.0 | MIT | [files](dependency-licenses/http-body-1.1.0/) |
| http-body-util | 0.1.5 | MIT | [files](dependency-licenses/http-body-util-0.1.5/) |
| httparse | 1.10.1 | MIT OR Apache-2.0 | [files](dependency-licenses/httparse-1.10.1/) |
| hybrid-array | 0.4.15 | MIT OR Apache-2.0 | [files](dependency-licenses/hybrid-array-0.4.15/) |
| hyper | 1.12.0 | MIT | [files](dependency-licenses/hyper-1.12.0/) |
| hyper-rustls | 0.27.10 | Apache-2.0 OR ISC OR MIT | [files](dependency-licenses/hyper-rustls-0.27.10/) |
| hyper-util | 0.1.23 | MIT | [files](dependency-licenses/hyper-util-0.1.23/) |
| ico | 0.6.0 | MIT | [files](dependency-licenses/ico-0.6.0/) |
| icu_collections | 2.3.0 | Unicode-3.0 | [files](dependency-licenses/icu_collections-2.3.0/) |
| icu_locale_core | 2.3.0 | Unicode-3.0 | [files](dependency-licenses/icu_locale_core-2.3.0/) |
| icu_normalizer | 2.3.0 | Unicode-3.0 | [files](dependency-licenses/icu_normalizer-2.3.0/) |
| icu_normalizer_data | 2.3.0 | Unicode-3.0 | [files](dependency-licenses/icu_normalizer_data-2.3.0/) |
| icu_properties | 2.3.0 | Unicode-3.0 | [files](dependency-licenses/icu_properties-2.3.0/) |
| icu_properties_data | 2.3.0 | Unicode-3.0 | [files](dependency-licenses/icu_properties_data-2.3.0/) |
| icu_provider | 2.3.1 | Unicode-3.0 | [files](dependency-licenses/icu_provider-2.3.1/) |
| ident_case | 1.0.1 | MIT/Apache-2.0 | [files](dependency-licenses/ident_case-1.0.1/) |
| idna | 1.1.0 | MIT OR Apache-2.0 | [files](dependency-licenses/idna-1.1.0/) |
| idna_adapter | 1.2.2 | Apache-2.0 OR MIT | [files](dependency-licenses/idna_adapter-1.2.2/) |
| indexmap | 2.14.2 | Apache-2.0 OR MIT | [files](dependency-licenses/indexmap-2.14.2/) |
| infer | 0.22.0 | MIT | [files](dependency-licenses/infer-0.22.0/) |
| inout | 0.1.4 | MIT OR Apache-2.0 | [files](dependency-licenses/inout-0.1.4/) |
| ipnet | 2.12.2 | MIT OR Apache-2.0 | [files](dependency-licenses/ipnet-2.12.2/) |
| itoa | 1.0.18 | MIT OR Apache-2.0 | [files](dependency-licenses/itoa-1.0.18/) |
| javascriptcore-rs | 2.1.0 | MIT | [files](dependency-licenses/javascriptcore-rs-2.1.0/) |
| javascriptcore-rs-sys | 2.1.0 | MIT | [files](dependency-licenses/javascriptcore-rs-sys-2.1.0/) |
| jni | 0.21.1 | MIT/Apache-2.0 | [files](dependency-licenses/jni-0.21.1/) |
| jni-sys | 0.3.1 | MIT OR Apache-2.0 | [files](dependency-licenses/jni-sys-0.3.1/) |
| jni-sys | 0.4.1 | MIT OR Apache-2.0 | [files](dependency-licenses/jni-sys-0.4.1/) |
| jni-sys-macros | 0.4.1 | MIT OR Apache-2.0 | [files](dependency-licenses/jni-sys-macros-0.4.1/) |
| js-sys | 0.3.106 | MIT OR Apache-2.0 | [files](dependency-licenses/js-sys-0.3.106/) |
| json-patch | 5.0.0 | MIT/Apache-2.0 | [files](dependency-licenses/json-patch-5.0.0/) |
| jsonptr | 0.8.2 | MIT OR Apache-2.0 | [files](dependency-licenses/jsonptr-0.8.2/) |
| keyboard-types | 0.8.3 | MIT OR Apache-2.0 | [files](dependency-licenses/keyboard-types-0.8.3/) |
| keyring | 3.6.3 | MIT OR Apache-2.0 | [files](dependency-licenses/keyring-3.6.3/) |
| keyring-core | 1.1.1 | MIT OR Apache-2.0 | [files](dependency-licenses/keyring-core-1.1.1/) |
| libc | 0.2.190 | MIT OR Apache-2.0 | [files](dependency-licenses/libc-0.2.190/) |
| libdbus-sys | 0.2.7 | Apache-2.0/MIT | [files](dependency-licenses/libdbus-sys-0.2.7/) |
| libredox | 0.1.25 | MIT | [files](dependency-licenses/libredox-0.1.25/) |
| link-section | 0.19.5 | Apache-2.0 OR MIT | [files](dependency-licenses/link-section-0.19.5/) |
| linux-raw-sys | 0.12.1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | [files](dependency-licenses/linux-raw-sys-0.12.1/) |
| litemap | 0.8.3 | Unicode-3.0 | [files](dependency-licenses/litemap-0.8.3/) |
| lock_api | 0.4.14 | MIT OR Apache-2.0 | [files](dependency-licenses/lock_api-0.4.14/) |
| log | 0.4.34 | MIT OR Apache-2.0 | [files](dependency-licenses/log-0.4.34/) |
| lru-slab | 0.1.3 | MIT OR Apache-2.0 OR Zlib | [files](dependency-licenses/lru-slab-0.1.3/) |
| markup5ever | 0.40.0 | MIT OR Apache-2.0 | [files](dependency-licenses/markup5ever-0.40.0/) |
| memchr | 2.8.3 | Unlicense OR MIT | [files](dependency-licenses/memchr-2.8.3/) |
| memoffset | 0.9.1 | MIT | [files](dependency-licenses/memoffset-0.9.1/) |
| mime | 0.3.17 | MIT OR Apache-2.0 | [files](dependency-licenses/mime-0.3.17/) |
| miniz_oxide | 0.8.9 | MIT OR Zlib OR Apache-2.0 | [files](dependency-licenses/miniz_oxide-0.8.9/) |
| miniz_oxide | 0.9.1 | MIT OR Zlib OR Apache-2.0 | [files](dependency-licenses/miniz_oxide-0.9.1/) |
| mio | 1.2.6 | MIT | [files](dependency-licenses/mio-1.2.6/) |
| muda | 0.22.3 | Apache-2.0 OR MIT | [files](dependency-licenses/muda-0.22.3/) |
| ndk | 0.9.0 | MIT OR Apache-2.0 | none published in the archive |
| ndk-context | 0.1.1 | MIT OR Apache-2.0 | [files](dependency-licenses/ndk-context-0.1.1/) |
| ndk-sys | 0.6.0+11769913 | MIT OR Apache-2.0 | none published in the archive |
| new_debug_unreachable | 1.0.6 | MIT | [files](dependency-licenses/new_debug_unreachable-1.0.6/) |
| nix | 0.29.0 | MIT | [files](dependency-licenses/nix-0.29.0/) |
| num | 0.4.3 | MIT OR Apache-2.0 | [files](dependency-licenses/num-0.4.3/) |
| num-bigint | 0.4.8 | MIT OR Apache-2.0 | [files](dependency-licenses/num-bigint-0.4.8/) |
| num-complex | 0.4.6 | MIT OR Apache-2.0 | [files](dependency-licenses/num-complex-0.4.6/) |
| num-conv | 0.2.2 | MIT OR Apache-2.0 | [files](dependency-licenses/num-conv-0.2.2/) |
| num-integer | 0.1.47 | MIT OR Apache-2.0 | [files](dependency-licenses/num-integer-0.1.47/) |
| num-iter | 0.1.46 | MIT OR Apache-2.0 | [files](dependency-licenses/num-iter-0.1.46/) |
| num-rational | 0.4.2 | MIT OR Apache-2.0 | [files](dependency-licenses/num-rational-0.4.2/) |
| num-traits | 0.2.19 | MIT OR Apache-2.0 | [files](dependency-licenses/num-traits-0.2.19/) |
| num_enum | 0.7.7 | BSD-3-Clause OR MIT OR Apache-2.0 | [files](dependency-licenses/num_enum-0.7.7/) |
| num_enum_derive | 0.7.7 | BSD-3-Clause OR MIT OR Apache-2.0 | [files](dependency-licenses/num_enum_derive-0.7.7/) |
| objc2 | 0.6.5 | MIT | [files](dependency-licenses/objc2-0.6.5/) |
| objc2-app-kit | 0.3.2 | Zlib OR Apache-2.0 OR MIT | [files](dependency-licenses/objc2-app-kit-0.3.2/) |
| objc2-cloud-kit | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-core-data | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-core-foundation | 0.3.2 | Zlib OR Apache-2.0 OR MIT | [files](dependency-licenses/objc2-core-foundation-0.3.2/) |
| objc2-core-graphics | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-core-image | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-core-location | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-core-text | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-core-video | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-encode | 4.1.0 | MIT | [files](dependency-licenses/objc2-encode-4.1.0/) |
| objc2-exception-helper | 0.1.1 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-foundation | 0.3.2 | MIT | [files](dependency-licenses/objc2-foundation-0.3.2/) |
| objc2-io-surface | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-quartz-core | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-ui-kit | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-user-notifications | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| objc2-web-kit | 0.3.2 | Zlib OR Apache-2.0 OR MIT | none published in the archive |
| once_cell | 1.21.4 | MIT OR Apache-2.0 | [files](dependency-licenses/once_cell-1.21.4/) |
| openssl | 0.10.81 | Apache-2.0 | [files](dependency-licenses/openssl-0.10.81/) |
| openssl-macros | 0.1.1 | MIT/Apache-2.0 | [files](dependency-licenses/openssl-macros-0.1.1/) |
| openssl-src | 300.6.1+3.6.3 | MIT/Apache-2.0 | [files](dependency-licenses/openssl-src-300.6.1+3.6.3/) |
| openssl-sys | 0.9.117 | MIT | [files](dependency-licenses/openssl-sys-0.9.117/) |
| option-ext | 0.2.0 | MPL-2.0 | [files](dependency-licenses/option-ext-0.2.0/) |
| ordered-stream | 0.2.0 | MIT OR Apache-2.0 | [files](dependency-licenses/ordered-stream-0.2.0/) |
| pango | 0.22.9 | MIT | [files](dependency-licenses/pango-0.22.9/) |
| pango-sys | 0.22.11 | MIT | [files](dependency-licenses/pango-sys-0.22.11/) |
| parking | 2.2.1 | Apache-2.0 OR MIT | [files](dependency-licenses/parking-2.2.1/) |
| parking_lot | 0.12.5 | MIT OR Apache-2.0 | [files](dependency-licenses/parking_lot-0.12.5/) |
| parking_lot_core | 0.9.12 | MIT OR Apache-2.0 | [files](dependency-licenses/parking_lot_core-0.9.12/) |
| percent-encoding | 2.3.2 | MIT OR Apache-2.0 | [files](dependency-licenses/percent-encoding-2.3.2/) |
| phf | 0.14.0 | MIT | [files](dependency-licenses/phf-0.14.0/) |
| phf_codegen | 0.14.0 | MIT | [files](dependency-licenses/phf_codegen-0.14.0/) |
| phf_generator | 0.14.0 | MIT | [files](dependency-licenses/phf_generator-0.14.0/) |
| phf_macros | 0.14.0 | MIT | [files](dependency-licenses/phf_macros-0.14.0/) |
| phf_shared | 0.14.0 | MIT | [files](dependency-licenses/phf_shared-0.14.0/) |
| pin-project-lite | 0.2.17 | Apache-2.0 OR MIT | [files](dependency-licenses/pin-project-lite-0.2.17/) |
| piper | 0.2.5 | MIT OR Apache-2.0 | [files](dependency-licenses/piper-0.2.5/) |
| pkg-config | 0.3.34 | MIT OR Apache-2.0 | [files](dependency-licenses/pkg-config-0.3.34/) |
| plist | 1.11.1 | MIT | [files](dependency-licenses/plist-1.11.1/) |
| png | 0.18.1 | MIT OR Apache-2.0 | [files](dependency-licenses/png-0.18.1/) |
| polling | 3.11.0 | Apache-2.0 OR MIT | [files](dependency-licenses/polling-3.11.0/) |
| potential_utf | 0.1.6 | Unicode-3.0 | [files](dependency-licenses/potential_utf-0.1.6/) |
| powerfmt | 0.2.1 | MIT OR Apache-2.0 | [files](dependency-licenses/powerfmt-0.2.1/) |
| ppv-lite86 | 0.2.21 | MIT OR Apache-2.0 | [files](dependency-licenses/ppv-lite86-0.2.21/) |
| precomputed-hash | 0.1.1 | MIT | [files](dependency-licenses/precomputed-hash-0.1.1/) |
| proc-macro-crate | 3.5.0 | MIT OR Apache-2.0 | [files](dependency-licenses/proc-macro-crate-3.5.0/) |
| proc-macro2 | 1.0.107 | MIT OR Apache-2.0 | [files](dependency-licenses/proc-macro2-1.0.107/) |
| quick-xml | 0.43.0 | MIT | [files](dependency-licenses/quick-xml-0.43.0/) |
| quinn | 0.11.12 | MIT OR Apache-2.0 | [files](dependency-licenses/quinn-0.11.12/) |
| quinn-proto | 0.11.19 | MIT OR Apache-2.0 | [files](dependency-licenses/quinn-proto-0.11.19/) |
| quinn-udp | 0.5.16 | MIT OR Apache-2.0 | [files](dependency-licenses/quinn-udp-0.5.16/) |
| quote | 1.0.47 | MIT OR Apache-2.0 | [files](dependency-licenses/quote-1.0.47/) |
| r-efi | 5.3.0 | MIT OR Apache-2.0 OR LGPL-2.1-or-later | [files](dependency-licenses/r-efi-5.3.0/) |
| r-efi | 7.2.0 | MIT OR Apache-2.0 OR LGPL-2.1-or-later | [files](dependency-licenses/r-efi-7.2.0/) |
| rand | 0.10.3 | MIT OR Apache-2.0 | [files](dependency-licenses/rand-0.10.3/) |
| rand | 0.8.8 | MIT OR Apache-2.0 | [files](dependency-licenses/rand-0.8.8/) |
| rand_chacha | 0.3.1 | MIT OR Apache-2.0 | [files](dependency-licenses/rand_chacha-0.3.1/) |
| rand_core | 0.10.1 | MIT OR Apache-2.0 | [files](dependency-licenses/rand_core-0.10.1/) |
| rand_core | 0.6.4 | MIT OR Apache-2.0 | [files](dependency-licenses/rand_core-0.6.4/) |
| rand_pcg | 0.10.2 | MIT OR Apache-2.0 | [files](dependency-licenses/rand_pcg-0.10.2/) |
| raw-window-handle | 0.6.2 | MIT OR Apache-2.0 OR Zlib | [files](dependency-licenses/raw-window-handle-0.6.2/) |
| redox_syscall | 0.5.18 | MIT | [files](dependency-licenses/redox_syscall-0.5.18/) |
| redox_users | 0.5.3 | MIT | [files](dependency-licenses/redox_users-0.5.3/) |
| regex | 1.13.2 | MIT OR Apache-2.0 | [files](dependency-licenses/regex-1.13.2/) |
| regex-automata | 0.4.19 | MIT OR Apache-2.0 | [files](dependency-licenses/regex-automata-0.4.19/) |
| regex-syntax | 0.8.12 | MIT OR Apache-2.0 | [files](dependency-licenses/regex-syntax-0.8.12/) |
| reqwest | 0.12.28 | MIT OR Apache-2.0 | [files](dependency-licenses/reqwest-0.12.28/) |
| reqwest | 0.13.6 | MIT OR Apache-2.0 | [files](dependency-licenses/reqwest-0.13.6/) |
| ring | 0.17.14 | Apache-2.0 AND ISC | [files](dependency-licenses/ring-0.17.14/) |
| rustc-hash | 2.1.3 | Apache-2.0 OR MIT | [files](dependency-licenses/rustc-hash-2.1.3/) |
| rustc_version | 0.4.1 | MIT OR Apache-2.0 | [files](dependency-licenses/rustc_version-0.4.1/) |
| rustix | 1.1.5 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | [files](dependency-licenses/rustix-1.1.5/) |
| rustls | 0.23.46 | Apache-2.0 OR ISC OR MIT | [files](dependency-licenses/rustls-0.23.46/) |
| rustls-pki-types | 1.15.1 | MIT OR Apache-2.0 | [files](dependency-licenses/rustls-pki-types-1.15.1/) |
| rustls-webpki | 0.103.15 | ISC | [files](dependency-licenses/rustls-webpki-0.103.15/) |
| rustversion | 1.0.23 | MIT OR Apache-2.0 | [files](dependency-licenses/rustversion-1.0.23/) |
| ryu | 1.0.23 | Apache-2.0 OR BSL-1.0 | [files](dependency-licenses/ryu-1.0.23/) |
| same-file | 1.0.6 | Unlicense/MIT | [files](dependency-licenses/same-file-1.0.6/) |
| schemars | 0.8.22 | MIT | [files](dependency-licenses/schemars-0.8.22/) |
| schemars_derive | 0.8.22 | MIT | [files](dependency-licenses/schemars_derive-0.8.22/) |
| scopeguard | 1.2.0 | MIT OR Apache-2.0 | [files](dependency-licenses/scopeguard-1.2.0/) |
| secret-service | 4.0.0 | MIT OR Apache-2.0 | [files](dependency-licenses/secret-service-4.0.0/) |
| security-framework | 2.11.1 | MIT OR Apache-2.0 | [files](dependency-licenses/security-framework-2.11.1/) |
| security-framework | 3.7.0 | MIT OR Apache-2.0 | [files](dependency-licenses/security-framework-3.7.0/) |
| security-framework-sys | 2.17.0 | MIT OR Apache-2.0 | [files](dependency-licenses/security-framework-sys-2.17.0/) |
| selectors | 0.41.0 | MPL-2.0 | none published in the archive |
| semver | 1.0.28 | MIT OR Apache-2.0 | [files](dependency-licenses/semver-1.0.28/) |
| serde | 1.0.230 | MIT OR Apache-2.0 | [files](dependency-licenses/serde-1.0.230/) |
| serde-untagged | 0.1.9 | MIT OR Apache-2.0 | [files](dependency-licenses/serde-untagged-0.1.9/) |
| serde_core | 1.0.230 | MIT OR Apache-2.0 | [files](dependency-licenses/serde_core-1.0.230/) |
| serde_derive | 1.0.230 | MIT OR Apache-2.0 | [files](dependency-licenses/serde_derive-1.0.230/) |
| serde_derive_internals | 0.29.1 | MIT OR Apache-2.0 | [files](dependency-licenses/serde_derive_internals-0.29.1/) |
| serde_json | 1.0.157 | MIT OR Apache-2.0 | [files](dependency-licenses/serde_json-1.0.157/) |
| serde_repr | 0.1.21 | MIT OR Apache-2.0 | [files](dependency-licenses/serde_repr-0.1.21/) |
| serde_spanned | 1.1.3 | MIT OR Apache-2.0 | [files](dependency-licenses/serde_spanned-1.1.3/) |
| serde_urlencoded | 0.7.1 | MIT/Apache-2.0 | [files](dependency-licenses/serde_urlencoded-0.7.1/) |
| serde_with | 3.25.0 | MIT OR Apache-2.0 | [files](dependency-licenses/serde_with-3.25.0/) |
| serde_with_macros | 3.25.0 | MIT OR Apache-2.0 | [files](dependency-licenses/serde_with_macros-3.25.0/) |
| serialize-to-javascript | 0.1.2 | MIT OR Apache-2.0 | [files](dependency-licenses/serialize-to-javascript-0.1.2/) |
| serialize-to-javascript-impl | 0.1.2 | MIT OR Apache-2.0 | [files](dependency-licenses/serialize-to-javascript-impl-0.1.2/) |
| servo_arc | 0.5.0 | MIT OR Apache-2.0 | [files](dependency-licenses/servo_arc-0.5.0/) |
| sha1 | 0.10.7 | MIT OR Apache-2.0 | [files](dependency-licenses/sha1-0.10.7/) |
| sha1 | 0.11.0 | MIT OR Apache-2.0 | [files](dependency-licenses/sha1-0.11.0/) |
| sha2 | 0.10.9 | MIT OR Apache-2.0 | [files](dependency-licenses/sha2-0.10.9/) |
| sha2 | 0.11.0 | MIT OR Apache-2.0 | [files](dependency-licenses/sha2-0.11.0/) |
| shlex | 2.0.1 | MIT OR Apache-2.0 | [files](dependency-licenses/shlex-2.0.1/) |
| signal-hook-registry | 1.4.8 | MIT OR Apache-2.0 | [files](dependency-licenses/signal-hook-registry-1.4.8/) |
| simd-adler32 | 0.3.10 | MIT | [files](dependency-licenses/simd-adler32-0.3.10/) |
| siphasher | 1.0.6 | MIT OR Apache-2.0 | [files](dependency-licenses/siphasher-1.0.6/) |
| sirocco | 0.4.3 | MIT OR Apache-2.0 | [files](dependency-licenses/sirocco-0.4.3/) |
| slab | 0.4.12 | MIT | [files](dependency-licenses/slab-0.4.12/) |
| smallvec | 1.16.2 | MIT OR Apache-2.0 | [files](dependency-licenses/smallvec-1.16.2/) |
| socket2 | 0.6.5 | MIT OR Apache-2.0 | [files](dependency-licenses/socket2-0.6.5/) |
| soup3 | 0.9.0 | MIT | [files](dependency-licenses/soup3-0.9.0/) |
| soup3-sys | 0.9.0 | MIT | [files](dependency-licenses/soup3-sys-0.9.0/) |
| stable_deref_trait | 1.2.1 | MIT OR Apache-2.0 | [files](dependency-licenses/stable_deref_trait-1.2.1/) |
| static_assertions | 1.1.0 | MIT OR Apache-2.0 | [files](dependency-licenses/static_assertions-1.1.0/) |
| static_vcruntime | 3.0.0 | MIT OR Apache-2.0 OR Zlib | [files](dependency-licenses/static_vcruntime-3.0.0/) |
| string_cache | 0.11.0 | MIT OR Apache-2.0 | [files](dependency-licenses/string_cache-0.11.0/) |
| string_cache_codegen | 0.11.2 | MIT OR Apache-2.0 | [files](dependency-licenses/string_cache_codegen-0.11.2/) |
| strsim | 0.11.1 | MIT | [files](dependency-licenses/strsim-0.11.1/) |
| subtle | 2.6.1 | BSD-3-Clause | [files](dependency-licenses/subtle-2.6.1/) |
| swift-rs | 1.0.9 | MIT OR Apache-2.0 | [files](dependency-licenses/swift-rs-1.0.9/) |
| syn | 2.0.119 | MIT OR Apache-2.0 | [files](dependency-licenses/syn-2.0.119/) |
| syn | 3.0.6 | MIT OR Apache-2.0 | [files](dependency-licenses/syn-3.0.6/) |
| sync_wrapper | 1.0.2 | Apache-2.0 | [files](dependency-licenses/sync_wrapper-1.0.2/) |
| synstructure | 0.14.0 | MIT | [files](dependency-licenses/synstructure-0.14.0/) |
| system-deps | 7.0.8 | MIT OR Apache-2.0 | [files](dependency-licenses/system-deps-7.0.8/) |
| system-deps | 9.0.1 | MIT OR Apache-2.0 | [files](dependency-licenses/system-deps-9.0.1/) |
| tao | 0.38.1 | Apache-2.0 | [files](dependency-licenses/tao-0.38.1/) |
| tao-macros | 0.1.4 | MIT OR Apache-2.0 | [files](dependency-licenses/tao-macros-0.1.4/) |
| target-lexicon | 0.13.5 | Apache-2.0 WITH LLVM-exception | [files](dependency-licenses/target-lexicon-0.13.5/) |
| tauri | 2.13.1 | Apache-2.0 OR MIT | [files](dependency-licenses/tauri-2.13.1/) |
| tauri-build | 2.8.1 | Apache-2.0 OR MIT | [files](dependency-licenses/tauri-build-2.8.1/) |
| tauri-codegen | 2.8.1 | Apache-2.0 OR MIT | [files](dependency-licenses/tauri-codegen-2.8.1/) |
| tauri-macros | 2.8.1 | Apache-2.0 OR MIT | [files](dependency-licenses/tauri-macros-2.8.1/) |
| tauri-runtime | 2.13.1 | Apache-2.0 OR MIT | [files](dependency-licenses/tauri-runtime-2.13.1/) |
| tauri-runtime-wry | 2.14.0 | Apache-2.0 OR MIT | [files](dependency-licenses/tauri-runtime-wry-2.14.0/) |
| tauri-utils | 2.11.1 | Apache-2.0 OR MIT | [files](dependency-licenses/tauri-utils-2.11.1/) |
| tauri-winres | 0.3.7 | MIT | [files](dependency-licenses/tauri-winres-0.3.7/) |
| tempfile | 3.27.0 | MIT OR Apache-2.0 | [files](dependency-licenses/tempfile-3.27.0/) |
| tendril | 0.5.1 | MIT OR Apache-2.0 | [files](dependency-licenses/tendril-0.5.1/) |
| thiserror | 1.0.69 | MIT OR Apache-2.0 | [files](dependency-licenses/thiserror-1.0.69/) |
| thiserror | 2.0.28 | MIT OR Apache-2.0 | [files](dependency-licenses/thiserror-2.0.28/) |
| thiserror-impl | 1.0.69 | MIT OR Apache-2.0 | [files](dependency-licenses/thiserror-impl-1.0.69/) |
| thiserror-impl | 2.0.28 | MIT OR Apache-2.0 | [files](dependency-licenses/thiserror-impl-2.0.28/) |
| time | 0.3.55 | MIT OR Apache-2.0 | [files](dependency-licenses/time-0.3.55/) |
| time-core | 0.1.9 | MIT OR Apache-2.0 | [files](dependency-licenses/time-core-0.1.9/) |
| time-macros | 0.2.32 | MIT OR Apache-2.0 | [files](dependency-licenses/time-macros-0.2.32/) |
| tinystr | 0.8.4 | Unicode-3.0 | [files](dependency-licenses/tinystr-0.8.4/) |
| tinyvec | 1.13.3 | Zlib OR Apache-2.0 OR MIT | [files](dependency-licenses/tinyvec-1.13.3/) |
| tokio | 1.55.1 | MIT | [files](dependency-licenses/tokio-1.55.1/) |
| tokio-macros | 2.7.2 | MIT | [files](dependency-licenses/tokio-macros-2.7.2/) |
| tokio-rustls | 0.26.6 | MIT OR Apache-2.0 | [files](dependency-licenses/tokio-rustls-0.26.6/) |
| tokio-tungstenite | 0.30.0 | MIT | [files](dependency-licenses/tokio-tungstenite-0.30.0/) |
| tokio-util | 0.7.20 | MIT | [files](dependency-licenses/tokio-util-0.7.20/) |
| toml | 1.2.3+spec-1.1.0 | MIT OR Apache-2.0 | [files](dependency-licenses/toml-1.2.3+spec-1.1.0/) |
| toml_datetime | 1.1.3+spec-1.1.0 | MIT OR Apache-2.0 | [files](dependency-licenses/toml_datetime-1.1.3+spec-1.1.0/) |
| toml_edit | 0.25.17+spec-1.1.0 | MIT OR Apache-2.0 | [files](dependency-licenses/toml_edit-0.25.17+spec-1.1.0/) |
| toml_parser | 1.1.7+spec-1.1.0 | MIT OR Apache-2.0 | [files](dependency-licenses/toml_parser-1.1.7+spec-1.1.0/) |
| toml_writer | 1.2.0+spec-1.1.0 | MIT OR Apache-2.0 | [files](dependency-licenses/toml_writer-1.2.0+spec-1.1.0/) |
| tower | 0.5.3 | MIT | [files](dependency-licenses/tower-0.5.3/) |
| tower-http | 0.6.11 | MIT | [files](dependency-licenses/tower-http-0.6.11/) |
| tower-http | 0.7.1 | MIT | [files](dependency-licenses/tower-http-0.7.1/) |
| tower-layer | 0.3.3 | MIT | [files](dependency-licenses/tower-layer-0.3.3/) |
| tower-service | 0.3.3 | MIT | [files](dependency-licenses/tower-service-0.3.3/) |
| tracing | 0.1.44 | MIT | [files](dependency-licenses/tracing-0.1.44/) |
| tracing-attributes | 0.1.31 | MIT | [files](dependency-licenses/tracing-attributes-0.1.31/) |
| tracing-core | 0.1.36 | MIT | [files](dependency-licenses/tracing-core-0.1.36/) |
| try-lock | 0.2.5 | MIT | [files](dependency-licenses/try-lock-0.2.5/) |
| tungstenite | 0.30.0 | MIT OR Apache-2.0 | [files](dependency-licenses/tungstenite-0.30.0/) |
| typeid | 1.0.3 | MIT OR Apache-2.0 | [files](dependency-licenses/typeid-1.0.3/) |
| typenum | 1.20.1 | MIT OR Apache-2.0 | [files](dependency-licenses/typenum-1.20.1/) |
| uds_windows | 1.2.1 | MIT | [files](dependency-licenses/uds_windows-1.2.1/) |
| unicode-ident | 1.0.26 | (MIT OR Apache-2.0) AND Unicode-3.0 | [files](dependency-licenses/unicode-ident-1.0.26/) |
| unicode-segmentation | 1.14.0 | MIT OR Apache-2.0 | [files](dependency-licenses/unicode-segmentation-1.14.0/) |
| untrusted | 0.9.0 | ISC | [files](dependency-licenses/untrusted-0.9.0/) |
| url | 2.5.8 | MIT OR Apache-2.0 | [files](dependency-licenses/url-2.5.8/) |
| urlpattern | 0.6.0 | MIT | [files](dependency-licenses/urlpattern-0.6.0/) |
| utf8_iter | 1.0.4 | Apache-2.0 OR MIT | [files](dependency-licenses/utf8_iter-1.0.4/) |
| uuid | 1.30.1 | Apache-2.0 OR MIT | [files](dependency-licenses/uuid-1.30.1/) |
| vcpkg | 0.2.15 | MIT/Apache-2.0 | [files](dependency-licenses/vcpkg-0.2.15/) |
| version-compare | 0.2.2 | MIT | [files](dependency-licenses/version-compare-0.2.2/) |
| version_check | 0.9.5 | MIT/Apache-2.0 | [files](dependency-licenses/version_check-0.9.5/) |
| vswhom | 0.1.0 | MIT | [files](dependency-licenses/vswhom-0.1.0/) |
| vswhom-sys | 0.1.3 | MIT | [files](dependency-licenses/vswhom-sys-0.1.3/) |
| walkdir | 2.5.0 | Unlicense/MIT | [files](dependency-licenses/walkdir-2.5.0/) |
| want | 0.3.2 | MIT | [files](dependency-licenses/want-0.3.2/) |
| wasi | 0.11.1+wasi-snapshot-preview1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | [files](dependency-licenses/wasi-0.11.1+wasi-snapshot-preview1/) |
| wasip2 | 1.0.4+wasi-0.2.12 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | [files](dependency-licenses/wasip2-1.0.4+wasi-0.2.12/) |
| wasm-bindgen | 0.2.129 | MIT OR Apache-2.0 | [files](dependency-licenses/wasm-bindgen-0.2.129/) |
| wasm-bindgen-futures | 0.4.79 | MIT OR Apache-2.0 | [files](dependency-licenses/wasm-bindgen-futures-0.4.79/) |
| wasm-bindgen-macro | 0.2.129 | MIT OR Apache-2.0 | [files](dependency-licenses/wasm-bindgen-macro-0.2.129/) |
| wasm-bindgen-macro-support | 0.2.129 | MIT OR Apache-2.0 | [files](dependency-licenses/wasm-bindgen-macro-support-0.2.129/) |
| wasm-bindgen-shared | 0.2.129 | MIT OR Apache-2.0 | [files](dependency-licenses/wasm-bindgen-shared-0.2.129/) |
| wasm-streams | 0.5.0 | MIT OR Apache-2.0 | [files](dependency-licenses/wasm-streams-0.5.0/) |
| web-sys | 0.3.106 | MIT OR Apache-2.0 | [files](dependency-licenses/web-sys-0.3.106/) |
| web-time | 1.1.0 | MIT OR Apache-2.0 | [files](dependency-licenses/web-time-1.1.0/) |
| web_atoms | 0.3.0 | MIT OR Apache-2.0 | [files](dependency-licenses/web_atoms-0.3.0/) |
| webkit2gtk | 3.1.0 | MIT | [files](dependency-licenses/webkit2gtk-3.1.0/) |
| webkit2gtk-sys | 3.1.0 | MIT | [files](dependency-licenses/webkit2gtk-sys-3.1.0/) |
| webpki-roots | 0.26.11 | CDLA-Permissive-2.0 | [files](dependency-licenses/webpki-roots-0.26.11/) |
| webpki-roots | 1.0.9 | CDLA-Permissive-2.0 | [files](dependency-licenses/webpki-roots-1.0.9/) |
| webview2-com | 0.39.1 | MIT | none published in the archive |
| webview2-com-macros | 0.8.1 | MIT | none published in the archive |
| webview2-com-sys | 0.39.1 | MIT | none published in the archive |
| winapi | 0.3.9 | MIT/Apache-2.0 | [files](dependency-licenses/winapi-0.3.9/) |
| winapi-i686-pc-windows-gnu | 0.4.0 | MIT/Apache-2.0 | [files](dependency-licenses/winapi-i686-pc-windows-gnu-0.4.0/) |
| winapi-util | 0.1.11 | Unlicense OR MIT | [files](dependency-licenses/winapi-util-0.1.11/) |
| winapi-x86_64-pc-windows-gnu | 0.4.0 | MIT/Apache-2.0 | [files](dependency-licenses/winapi-x86_64-pc-windows-gnu-0.4.0/) |
| window-vibrancy | 0.8.1 | Apache-2.0 OR MIT | [files](dependency-licenses/window-vibrancy-0.8.1/) |
| windows | 0.62.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-0.62.2/) |
| windows-collections | 0.3.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-collections-0.3.2/) |
| windows-core | 0.62.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-core-0.62.2/) |
| windows-future | 0.3.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-future-0.3.2/) |
| windows-implement | 0.60.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-implement-0.60.2/) |
| windows-interface | 0.59.3 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-interface-0.59.3/) |
| windows-link | 0.101.0 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-link-0.101.0/) |
| windows-link | 0.2.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-link-0.2.1/) |
| windows-numerics | 0.3.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-numerics-0.3.1/) |
| windows-result | 0.4.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-result-0.4.1/) |
| windows-strings | 0.5.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-strings-0.5.1/) |
| windows-sys | 0.45.0 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-sys-0.45.0/) |
| windows-sys | 0.52.0 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-sys-0.52.0/) |
| windows-sys | 0.59.0 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-sys-0.59.0/) |
| windows-sys | 0.60.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-sys-0.60.2/) |
| windows-sys | 0.61.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-sys-0.61.2/) |
| windows-targets | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-targets-0.42.2/) |
| windows-targets | 0.52.6 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-targets-0.52.6/) |
| windows-targets | 0.53.5 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-targets-0.53.5/) |
| windows-threading | 0.2.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-threading-0.2.1/) |
| windows-version | 0.1.7 | MIT OR Apache-2.0 | [files](dependency-licenses/windows-version-0.1.7/) |
| windows_aarch64_gnullvm | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_aarch64_gnullvm-0.42.2/) |
| windows_aarch64_gnullvm | 0.52.6 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_aarch64_gnullvm-0.52.6/) |
| windows_aarch64_gnullvm | 0.53.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_aarch64_gnullvm-0.53.1/) |
| windows_aarch64_msvc | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_aarch64_msvc-0.42.2/) |
| windows_aarch64_msvc | 0.52.6 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_aarch64_msvc-0.52.6/) |
| windows_aarch64_msvc | 0.53.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_aarch64_msvc-0.53.1/) |
| windows_i686_gnu | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_i686_gnu-0.42.2/) |
| windows_i686_gnu | 0.52.6 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_i686_gnu-0.52.6/) |
| windows_i686_gnu | 0.53.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_i686_gnu-0.53.1/) |
| windows_i686_gnullvm | 0.52.6 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_i686_gnullvm-0.52.6/) |
| windows_i686_gnullvm | 0.53.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_i686_gnullvm-0.53.1/) |
| windows_i686_msvc | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_i686_msvc-0.42.2/) |
| windows_i686_msvc | 0.52.6 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_i686_msvc-0.52.6/) |
| windows_i686_msvc | 0.53.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_i686_msvc-0.53.1/) |
| windows_x86_64_gnu | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_gnu-0.42.2/) |
| windows_x86_64_gnu | 0.52.6 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_gnu-0.52.6/) |
| windows_x86_64_gnu | 0.53.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_gnu-0.53.1/) |
| windows_x86_64_gnullvm | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_gnullvm-0.42.2/) |
| windows_x86_64_gnullvm | 0.52.6 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_gnullvm-0.52.6/) |
| windows_x86_64_gnullvm | 0.53.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_gnullvm-0.53.1/) |
| windows_x86_64_msvc | 0.42.2 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_msvc-0.42.2/) |
| windows_x86_64_msvc | 0.52.6 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_msvc-0.52.6/) |
| windows_x86_64_msvc | 0.53.1 | MIT OR Apache-2.0 | [files](dependency-licenses/windows_x86_64_msvc-0.53.1/) |
| winnow | 1.0.4 | MIT | [files](dependency-licenses/winnow-1.0.4/) |
| winreg | 0.56.0 | MIT | [files](dependency-licenses/winreg-0.56.0/) |
| wit-bindgen | 0.57.1 | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT | [files](dependency-licenses/wit-bindgen-0.57.1/) |
| writeable | 0.6.4 | Unicode-3.0 | [files](dependency-licenses/writeable-0.6.4/) |
| wry | 0.58.3 | Apache-2.0 OR MIT | [files](dependency-licenses/wry-0.58.3/) |
| xdg-home | 1.3.0 | MIT | [files](dependency-licenses/xdg-home-1.3.0/) |
| yoke | 0.8.3 | Unicode-3.0 | [files](dependency-licenses/yoke-0.8.3/) |
| yoke-derive | 0.8.4 | Unicode-3.0 | [files](dependency-licenses/yoke-derive-0.8.4/) |
| zbus | 4.4.0 | MIT | [files](dependency-licenses/zbus-4.4.0/) |
| zbus_macros | 4.4.0 | MIT | [files](dependency-licenses/zbus_macros-4.4.0/) |
| zbus_names | 3.0.0 | MIT | [files](dependency-licenses/zbus_names-3.0.0/) |
| zerocopy | 0.8.63 | BSD-2-Clause OR Apache-2.0 OR MIT | [files](dependency-licenses/zerocopy-0.8.63/) |
| zerocopy-derive | 0.8.63 | BSD-2-Clause OR Apache-2.0 OR MIT | [files](dependency-licenses/zerocopy-derive-0.8.63/) |
| zerofrom | 0.1.8 | Unicode-3.0 | [files](dependency-licenses/zerofrom-0.1.8/) |
| zerofrom-derive | 0.1.8 | Unicode-3.0 | [files](dependency-licenses/zerofrom-derive-0.1.8/) |
| zeroize | 1.9.2 | Apache-2.0 OR MIT | [files](dependency-licenses/zeroize-1.9.2/) |
| zeroize_derive | 1.5.0 | Apache-2.0 OR MIT | [files](dependency-licenses/zeroize_derive-1.5.0/) |
| zerotrie | 0.2.5 | Unicode-3.0 | [files](dependency-licenses/zerotrie-0.2.5/) |
| zerovec | 0.11.8 | Unicode-3.0 | [files](dependency-licenses/zerovec-0.11.8/) |
| zerovec-derive | 0.11.6 | Unicode-3.0 | [files](dependency-licenses/zerovec-derive-0.11.6/) |
| zlib-rs | 0.6.10 | Zlib | [files](dependency-licenses/zlib-rs-0.6.10/) |
| zmij | 1.0.23 | MIT | [files](dependency-licenses/zmij-1.0.23/) |
| zvariant | 4.2.0 | MIT | [files](dependency-licenses/zvariant-4.2.0/) |
| zvariant_derive | 4.2.0 | MIT | [files](dependency-licenses/zvariant_derive-4.2.0/) |
| zvariant_utils | 2.1.0 | MIT | [files](dependency-licenses/zvariant_utils-2.1.0/) |

## Libraries on the release runtime classpath (Gradle)

| Component | Version | Declared license | Included notices |
| --- | --- | --- | --- |
| maven: androidx.activity:activity | 1.10.1 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.activity-activity-1.10.1/) |
| maven: androidx.activity:activity-ktx | 1.10.1 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.activity-activity-ktx-1.10.1/) |
| maven: androidx.annotation:annotation | 1.9.1 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-androidx.annotation-annotation-1.9.1/) |
| maven: androidx.annotation:annotation-experimental | 1.4.1 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.annotation-annotation-experimental-1.4.1/) |
| maven: androidx.annotation:annotation-jvm | 1.9.1 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.annotation-annotation-jvm-1.9.1/) |
| maven: androidx.appcompat:appcompat | 1.7.1 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.appcompat-appcompat-1.7.1/) |
| maven: androidx.appcompat:appcompat-resources | 1.7.1 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.appcompat-appcompat-resources-1.7.1/) |
| maven: androidx.arch.core:core-common | 2.2.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.arch.core-core-common-2.2.0/) |
| maven: androidx.arch.core:core-runtime | 2.2.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.arch.core-core-runtime-2.2.0/) |
| maven: androidx.cardview:cardview | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.cardview-cardview-1.0.0/) |
| maven: androidx.collection:collection | 1.1.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.collection-collection-1.1.0/) |
| maven: androidx.concurrent:concurrent-futures | 1.1.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.concurrent-concurrent-futures-1.1.0/) |
| maven: androidx.constraintlayout:constraintlayout | 2.0.1 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.constraintlayout-constraintlayout-2.0.1/) |
| maven: androidx.constraintlayout:constraintlayout-solver | 2.0.1 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.constraintlayout-constraintlayout-solver-2.0.1/) |
| maven: androidx.coordinatorlayout:coordinatorlayout | 1.1.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.coordinatorlayout-coordinatorlayout-1.1.0/) |
| maven: androidx.core:core | 1.13.1 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.core-core-1.13.1/) |
| maven: androidx.core:core-ktx | 1.13.1 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.core-core-ktx-1.13.1/) |
| maven: androidx.core:core-viewtree | 1.0.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.core-core-viewtree-1.0.0/) |
| maven: androidx.cursoradapter:cursoradapter | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.cursoradapter-cursoradapter-1.0.0/) |
| maven: androidx.customview:customview | 1.1.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.customview-customview-1.1.0/) |
| maven: androidx.documentfile:documentfile | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.documentfile-documentfile-1.0.0/) |
| maven: androidx.drawerlayout:drawerlayout | 1.1.1 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.drawerlayout-drawerlayout-1.1.1/) |
| maven: androidx.dynamicanimation:dynamicanimation | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.dynamicanimation-dynamicanimation-1.0.0/) |
| maven: androidx.emoji2:emoji2 | 1.3.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.emoji2-emoji2-1.3.0/) |
| maven: androidx.emoji2:emoji2-views-helper | 1.3.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.emoji2-emoji2-views-helper-1.3.0/) |
| maven: androidx.fragment:fragment | 1.5.4 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.fragment-fragment-1.5.4/) |
| maven: androidx.interpolator:interpolator | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.interpolator-interpolator-1.0.0/) |
| maven: androidx.legacy:legacy-support-core-utils | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.legacy-legacy-support-core-utils-1.0.0/) |
| maven: androidx.lifecycle:lifecycle-common | 2.10.0 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-androidx.lifecycle-lifecycle-common-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-common-jvm | 2.10.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.lifecycle-lifecycle-common-jvm-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-livedata | 2.10.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.lifecycle-lifecycle-livedata-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-livedata-core | 2.10.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.lifecycle-lifecycle-livedata-core-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-livedata-core-ktx | 2.10.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.lifecycle-lifecycle-livedata-core-ktx-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-process | 2.10.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.lifecycle-lifecycle-process-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-runtime | 2.10.0 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-androidx.lifecycle-lifecycle-runtime-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-runtime-android | 2.10.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.lifecycle-lifecycle-runtime-android-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-runtime-ktx | 2.10.0 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-androidx.lifecycle-lifecycle-runtime-ktx-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-runtime-ktx-android | 2.10.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.lifecycle-lifecycle-runtime-ktx-android-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-viewmodel | 2.10.0 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-androidx.lifecycle-lifecycle-viewmodel-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-viewmodel-android | 2.10.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.lifecycle-lifecycle-viewmodel-android-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-viewmodel-ktx | 2.10.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.lifecycle-lifecycle-viewmodel-ktx-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-viewmodel-savedstate | 2.10.0 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-androidx.lifecycle-lifecycle-viewmodel-savedstate-2.10.0/) |
| maven: androidx.lifecycle:lifecycle-viewmodel-savedstate-android | 2.10.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.lifecycle-lifecycle-viewmodel-savedstate-android-2.10.0/) |
| maven: androidx.loader:loader | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.loader-loader-1.0.0/) |
| maven: androidx.localbroadcastmanager:localbroadcastmanager | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.localbroadcastmanager-localbroadcastmanager-1.0.0/) |
| maven: androidx.print:print | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.print-print-1.0.0/) |
| maven: androidx.profileinstaller:profileinstaller | 1.4.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.profileinstaller-profileinstaller-1.4.0/) |
| maven: androidx.recyclerview:recyclerview | 1.1.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.recyclerview-recyclerview-1.1.0/) |
| maven: androidx.resourceinspection:resourceinspection-annotation | 1.0.1 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.resourceinspection-resourceinspection-annotation-1.0.1/) |
| maven: androidx.savedstate:savedstate | 1.4.0 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-androidx.savedstate-savedstate-1.4.0/) |
| maven: androidx.savedstate:savedstate-android | 1.4.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.savedstate-savedstate-android-1.4.0/) |
| maven: androidx.savedstate:savedstate-ktx | 1.4.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.savedstate-savedstate-ktx-1.4.0/) |
| maven: androidx.startup:startup-runtime | 1.1.1 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.startup-startup-runtime-1.1.1/) |
| maven: androidx.tracing:tracing | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.tracing-tracing-1.0.0/) |
| maven: androidx.transition:transition | 1.5.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.transition-transition-1.5.0/) |
| maven: androidx.vectordrawable:vectordrawable | 1.1.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.vectordrawable-vectordrawable-1.1.0/) |
| maven: androidx.vectordrawable:vectordrawable-animated | 1.1.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.vectordrawable-vectordrawable-animated-1.1.0/) |
| maven: androidx.versionedparcelable:versionedparcelable | 1.1.1 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.versionedparcelable-versionedparcelable-1.1.1/) |
| maven: androidx.viewpager2:viewpager2 | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.viewpager2-viewpager2-1.0.0/) |
| maven: androidx.viewpager:viewpager | 1.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-androidx.viewpager-viewpager-1.0.0/) |
| maven: androidx.webkit:webkit | 1.14.0 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-androidx.webkit-webkit-1.14.0/) |
| maven: com.fasterxml.jackson.core:jackson-annotations | 2.15.3 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-com.fasterxml.jackson.core-jackson-annotations-2.15.3/) |
| maven: com.fasterxml.jackson.core:jackson-core | 2.15.3 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-com.fasterxml.jackson.core-jackson-core-2.15.3/) |
| maven: com.fasterxml.jackson.core:jackson-databind | 2.15.3 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-com.fasterxml.jackson.core-jackson-databind-2.15.3/) |
| maven: com.fasterxml.jackson.datatype:jackson-datatype-json-org | 2.15.3 | The Apache Software License, Version 2.0 | [files](dependency-licenses/maven-com.fasterxml.jackson.datatype-jackson-datatype-json-org-2.15.3/) |
| maven: com.fasterxml.jackson:jackson-bom | 2.15.3 | Apache License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-com.fasterxml.jackson-jackson-bom-2.15.3/) |
| maven: com.google.android.material:material | 1.12.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-com.google.android.material-material-1.12.0/) |
| maven: com.google.errorprone:error_prone_annotations | 2.15.0 | Apache 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-com.google.errorprone-error_prone_annotations-2.15.0/) |
| maven: com.google.guava:listenablefuture | 1.0 | The Apache Software License, Version 2.0 (declared by its parent POM com.google.guava:guava-parent:26.0-android) | no license or notice file in the artifact; [POM record](dependency-licenses/maven-com.google.guava-listenablefuture-1.0/) |
| maven: org.jetbrains.kotlin:kotlin-bom | 1.8.22 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-org.jetbrains.kotlin-kotlin-bom-1.8.22/) |
| maven: org.jetbrains.kotlin:kotlin-stdlib | 2.2.10 | The Apache License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-org.jetbrains.kotlin-kotlin-stdlib-2.2.10/) |
| maven: org.jetbrains.kotlinx:kotlinx-coroutines-android | 1.9.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-org.jetbrains.kotlinx-kotlinx-coroutines-android-1.9.0/) |
| maven: org.jetbrains.kotlinx:kotlinx-coroutines-bom | 1.9.0 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-org.jetbrains.kotlinx-kotlinx-coroutines-bom-1.9.0/) |
| maven: org.jetbrains.kotlinx:kotlinx-coroutines-core | 1.9.0 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-org.jetbrains.kotlinx-kotlinx-coroutines-core-1.9.0/) |
| maven: org.jetbrains.kotlinx:kotlinx-coroutines-core-jvm | 1.9.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-org.jetbrains.kotlinx-kotlinx-coroutines-core-jvm-1.9.0/) |
| maven: org.jetbrains.kotlinx:kotlinx-serialization-bom | 1.7.3 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-org.jetbrains.kotlinx-kotlinx-serialization-bom-1.7.3/) |
| maven: org.jetbrains.kotlinx:kotlinx-serialization-core | 1.7.3 | The Apache Software License, Version 2.0 | adds no artifact to this classpath; [POM record](dependency-licenses/maven-org.jetbrains.kotlinx-kotlinx-serialization-core-1.7.3/) |
| maven: org.jetbrains.kotlinx:kotlinx-serialization-core-jvm | 1.7.3 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-org.jetbrains.kotlinx-kotlinx-serialization-core-jvm-1.7.3/) |
| maven: org.jetbrains:annotations | 23.0.0 | The Apache Software License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-org.jetbrains-annotations-23.0.0/) |
| maven: org.jspecify:jspecify | 1.0.0 | The Apache License, Version 2.0 | no license or notice file in the artifact; [POM record](dependency-licenses/maven-org.jspecify-jspecify-1.0.0/) |

## Build tool (npm packages)

| Component | Version | Declared license | Included notices |
| --- | --- | --- | --- |
| npm: @tauri-apps/cli | 2.13.1 | Apache-2.0 OR MIT | [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) |
| npm: @tauri-apps/cli-darwin-arm64 | 2.13.1 | Apache-2.0 OR MIT | platform binary of npm: @tauri-apps/cli; that package's [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) are retained once |
| npm: @tauri-apps/cli-darwin-x64 | 2.13.1 | Apache-2.0 OR MIT | platform binary of npm: @tauri-apps/cli; that package's [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) are retained once |
| npm: @tauri-apps/cli-linux-arm-gnueabihf | 2.13.1 | Apache-2.0 OR MIT | platform binary of npm: @tauri-apps/cli; that package's [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) are retained once |
| npm: @tauri-apps/cli-linux-arm64-gnu | 2.13.1 | Apache-2.0 OR MIT | platform binary of npm: @tauri-apps/cli; that package's [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) are retained once |
| npm: @tauri-apps/cli-linux-arm64-musl | 2.13.1 | Apache-2.0 OR MIT | platform binary of npm: @tauri-apps/cli; that package's [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) are retained once |
| npm: @tauri-apps/cli-linux-riscv64-gnu | 2.13.1 | Apache-2.0 OR MIT | platform binary of npm: @tauri-apps/cli; that package's [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) are retained once |
| npm: @tauri-apps/cli-linux-x64-gnu | 2.13.1 | Apache-2.0 OR MIT | platform binary of npm: @tauri-apps/cli; that package's [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) are retained once |
| npm: @tauri-apps/cli-linux-x64-musl | 2.13.1 | Apache-2.0 OR MIT | platform binary of npm: @tauri-apps/cli; that package's [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) are retained once |
| npm: @tauri-apps/cli-win32-arm64-msvc | 2.13.1 | Apache-2.0 OR MIT | platform binary of npm: @tauri-apps/cli; that package's [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) are retained once |
| npm: @tauri-apps/cli-win32-ia32-msvc | 2.13.1 | Apache-2.0 OR MIT | platform binary of npm: @tauri-apps/cli; that package's [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) are retained once |
| npm: @tauri-apps/cli-win32-x64-msvc | 2.13.1 | Apache-2.0 OR MIT | platform binary of npm: @tauri-apps/cli; that package's [files](dependency-licenses/npm-tauri-apps-cli-2.13.1/) are retained once |
