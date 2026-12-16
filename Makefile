.PHONY: setup check format test helper

setup:
	bun install

check:
	bun run check

format:
	bun run format

test:
	bun test

helper:
	cd native/lsim-helper && swift build
