// Regenerates the raster app icons from the designer's logo files in
// public/brand/ (logo-dark.png, logo-light.png — 1024px, rounded tile with
// transparent corners). src/app/icon.svg is the vector favicon.
// Run: node scripts/make-icons.mjs
import sharp from "sharp";

// Home-screen icons must be opaque: fill the corners with the tile colour
// (iOS / Telegram apply their own rounding).
const dark = () => sharp("public/brand/logo-dark.png").flatten({ background: "#14151a" });

await dark().resize(180, 180).png().toFile("src/app/apple-icon.png");
await dark().resize(512, 512).png().toFile("public/brand/icon-512.png");
console.log("apple-icon.png 180, icon-512.png 512");
