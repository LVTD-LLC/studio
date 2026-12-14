# Studio artwork

Edit the vectors and layouts in render.cjs. From the repository root:

    deps=$(mktemp -d)
    npm install --prefix "$deps" @resvg/resvg-js@2.6.2 fontkit@2.0.4 fflate@0.8.2
    NODE_PATH="$deps/node_modules" node app/og-image/render.cjs

The exporter outlines the bundled Inter font, writes the site assets and ZIP
to app/assets, and prints the unpacked export directory. No build-time or
runtime Node dependency. Keep the card text in sync with the hero and OG_IMAGE_ALT.
