# Contributing to PDFno

Thank you for helping make **PDFno** faster, safer, and more useful for students, businesses, and privacy-conscious users everywhere!

## Guiding Principles

1. **100% Client-Side Only**: Never add server-side document uploads, external file-processing APIs, tracking cookies, or forced accounts.
2. **Smooth Responsiveness**: Heavy PDF or image work should yield or run inside Web Workers so the interface stays responsive.
3. **Zero Watermarks & Zero Paywalls**: Every tool remains free for personal, academic, and commercial use.

## How to Share Feedback or Report a Bug

You can use the built-in **Feedback & Contact** modal in PDFno's footer (which generates a clean diagnostic summary without attaching your files) or reach out directly:

- **GitHub**: [@abhishektiwari050](https://github.com/abhishektiwari050)
- **Email**: [abhishektiwari53910@gmail.com](mailto:abhishektiwari53910@gmail.com)
- **Phone**: `8860110144`

When reporting a bug, please include:
- The tool name (e.g., *Compress PDF*, *True Redact*, *Offline OCR*)
- Your browser and device (e.g., Chrome on Windows, Safari on iPhone)
- Steps to reproduce (please never send confidential or personal documents)

## Pull Request Checklist

1. Fork the repository and create a focused branch (`git checkout -b fix/short-description`).
2. Keep changes strictly typed (`npm run lint`) and verify a clean production build (`npm run build`).
3. Confirm zero outbound file-upload network requests in browser DevTools.
4. Open a pull request describing what changed and why.
