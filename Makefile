.PHONY: setup install check format test helper

setup:
	bun install

# A wrapper, not a compiled binary: lsim open bundles the viewer from source at start-up.
install: setup
	@mkdir -p $(HOME)/.local/bin
	@printf '#!/bin/sh\nexec bun "%s/apps/cli/src/index.ts" "$$@"\n' "$(CURDIR)" > $(HOME)/.local/bin/lsim
	@chmod +x $(HOME)/.local/bin/lsim
	@echo "lsim -> $(HOME)/.local/bin/lsim (runs this checkout)"

check:
	bun run check

format:
	bun run format

test:
	bun test

helper:
	cd native/lsim-helper && swift build
