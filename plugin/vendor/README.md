# Preview codecs

Vendored from the exact development dependencies in `package-lock.json`:

- jpeg-js 0.4.4: `lib/decoder.js` → `jpeg-decoder.js` (BSD-3-Clause).
- upng-js 2.1.0: `UPNG.js` → `upng.js` (MIT).
- pako 1.0.11: `dist/pako.min.js` → `pako.js` (MIT / Zlib).

The corresponding licenses are included next to these files. No install script is required.

Local modifications: UPNG's pako import points to `./pako.js`. The JPEG decoder accepts
`previewMaxEdge`, reducing the output width/height before its built-in `copyToImageData`
resampling. It still decodes the JPEG coefficients, with a 384 MB allocation limit set
by `preview.js`; it does not produce or replace the original image.

The preview path can also inspect decoded pixels for local selection alignment.
All saved and placed originals remain byte-for-byte copies of API output. PNG
decoding has a 72 megapixel preflight limit; unsupported or larger previews are
skipped without discarding their original files.
