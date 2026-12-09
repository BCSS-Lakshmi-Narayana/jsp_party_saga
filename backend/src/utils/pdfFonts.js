/**
 * pdfFonts — embeds the report fonts into HTML before it is rendered to PDF.
 *
 * Reports name Inter (Latin) and Noto Sans Devanagari (Hindi). Loading them
 * from Google Fonts at render time is unreliable: the page could finish
 * loading before the font files arrived, and Chrome then printed with system
 * fallbacks — Segoe UI and an unnamed Devanagari face, which is why Hindi text
 * showed irregular spacing. The font files ship in backend/assets/fonts and are
 * inlined as data URIs, so every PDF embeds the same fonts with no network.
 *
 * Static TrueType files, one per weight (Inter 400–800, Noto Sans Devanagari
 * 400–700). Variable web fonts were tried first: Chrome writes those into the
 * PDF as Type3 outlines, which copy and extract Hindi text poorly. Static
 * TrueType embeds as real fonts with a full text map.
 */
const fs = require('fs');
const path = require('path');

const FONT_DIR = path.join(__dirname, '../../assets/fonts');

let cachedCss = null;
const fontFaceCss = () => {
    if (cachedCss !== null) return cachedCss;
    try {
        const css = fs.readFileSync(path.join(FONT_DIR, 'fonts.css'), 'utf8');
        cachedCss = css.replace(/url\(([^)]+\.(woff2|ttf))\)/g, (_, file, ext) => {
            const data = fs.readFileSync(path.join(FONT_DIR, file.trim())).toString('base64');
            return `url(data:font/${ext};base64,${data})`;
        });
    } catch (err) {
        console.warn(`[pdfFonts] fonts not embedded (${err.message}); falling back to linked fonts`);
        cachedCss = '';
    }
    return cachedCss;
};

/** Insert the embedded @font-face rules at the top of <head>. */
const embedFonts = (html) => {
    const css = fontFaceCss();
    if (!css || typeof html !== 'string') return html;
    const tag = `<style data-embedded-fonts>${css}</style>`;
    return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${tag}`) : `${tag}${html}`;
};

module.exports = { embedFonts };
