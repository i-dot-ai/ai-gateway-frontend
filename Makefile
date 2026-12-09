.PHONY: test
test:
	npm test

.PHONY: format
format:
	npm run lint
	npm run format:check

.PHONY: build
build:
	npm run build

.PHONY: install
install:
	npm install
