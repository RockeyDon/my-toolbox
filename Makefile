.PHONY: dev check test-unit test-e2e build package

dev:
	pnpm tauri dev

check:
	pnpm check
	cargo fmt --manifest-path desktop/Cargo.toml -- --check
	cargo clippy --manifest-path desktop/Cargo.toml --all-targets -- -D warnings

test-unit:
	pnpm test
	cargo test --manifest-path desktop/Cargo.toml

test-e2e:
	pnpm test:e2e

build:
	pnpm tauri build
	mkdir -p artifacts
	rm -rf artifacts/工具箱.app
	cp -R desktop/target/release/bundle/macos/工具箱.app artifacts/

package:
	pnpm tauri build --bundles dmg
	mkdir -p artifacts
	cp desktop/target/release/bundle/dmg/*.dmg artifacts/
