# JSK Creation – website and QR code

## website/
The storefront and warehouse (latest build, v61). Open index.html through a local server
(for example `py -m http.server 8000`), not by double-clicking the file.

## qr-code/link-page/
The mobile link page the QR code opens (index.html). It is a standalone page: open it in any browser.
Host it (for example on Cloudflare Pages or GitHub Pages) and put its public address into the QR code.

## qr-code/card/
- card-front.dc.html, card-back.dc.html: the card artboards (canvas source).
- JSK-Creation-business-card.pdf: print file, front and back, 3.5 x 2 in.
- JSK-Creation-card-mockup.png: preview image.
- qr-code.svg: the QR code itself. It currently encodes the Design artifact link
  (https://claude.ai/artifact/2SYcQS5ydoDSQVtqg86XvZ). Replace it with the public link
  of your hosted link page before printing.
