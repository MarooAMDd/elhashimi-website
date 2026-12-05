#!/bin/sh
# This script copies the static site into ./public for hosts that expect a public/ folder.
# GitHub Pages workflow in this repo deploys from the repository root (not public/).
# Vercel serves the repository root directly.
rm -rf public
mkdir -p public
cp -a index.html shop.html product.html cart.html checkout.html favorites.html my-orders.html about.html contact.html privacy.html 404.html favicon.ico manus-routes.json robots.txt sitemap.xml sitemap-pages.xml 0c8b9aa424f28063db69aee817cfa7b2.txt public/
cp -a assets public/