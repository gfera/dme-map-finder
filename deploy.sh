#!/usr/bin/env sh

set -e

bun run build

cd dist

git init
git add -A
git commit -m 'deploy'

git push -f git@github.com:gfera/dme-map-finder.git main:gh-pages

cd -