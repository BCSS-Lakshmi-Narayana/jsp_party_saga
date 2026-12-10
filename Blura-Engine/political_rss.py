"""
Political Saga RSS Scraper — Blura Engine, Andhra Pradesh political monitoring
("JSP Political Watch"; client: the Jana Sena Party and its president Deputy CM
Pawan Kalyan — a partner in the ruling TDP-led NDA coalition).
Fetches RSS feeds → filters for Andhra Pradesh political relevance → detects language + category
→ optionally generates English title/summary via Cohere → writes to MongoDB.
"""

import os
import re
import json
import time
import socket
import logging
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse
from typing import Optional, Tuple, List, Dict

import feedparser
import requests
from bs4 import BeautifulSoup

from political_config import (
    RSS_FEEDS,
    POLITICAL_RELEVANCE_KEYWORDS,
    CATEGORY_KEYWORDS,
    LOCATION_KEYWORDS,
    LOCATION_META,
    STATE_NAME,
    STATE_LAT,
    STATE_LNG,
    ALIAS_BLOCKED_CONTINUATIONS,
)
from DB.mongo_connect import get_db
from DB.mongo_insert import upsert_article
# NOTE: DB.mongo_similarity (check_duplicate) is deliberately NOT imported here.
# It was imported but never called, and the import alone cost ~694MB resident —
# sentence_transformers pulls in torch, and the torch in this venv is the CUDA
# build (2.13.0+cu130) on a box with no GPU, so cuBLAS/cuDNN/libtorch_cuda get
# mapped in at import time. Dedup is unaffected; see that module's docstring.

# ── Load user-managed keywords from MongoDB ───────────────────────────────────

_keyword_cache: Optional[List[str]] = None


def reset_keyword_cache() -> None:
    """Called at the start of each run so keyword edits made in the UI apply
    to the next run without a query per article."""
    global _keyword_cache
    _keyword_cache = None


def load_relevance_keywords() -> List[str]:
    """Load user-managed keywords from DB (cached per run). Respect disabled
    ones. Fall back to config if empty or error."""
    global _keyword_cache
    if _keyword_cache is None:
        _keyword_cache = _load_relevance_keywords_uncached()
    return _keyword_cache


def _load_relevance_keywords_uncached() -> List[str]:
    try:
        col = get_db()['rsskeywords']
        docs = list(col.find({}, {'keyword': 1, 'is_active': 1, '_id': 0}))
        if docs:
            user_active = {d['keyword'] for d in docs if d.get('is_active', True)}
            return list(user_active)
    except Exception as e:
        print(f"[WARN] Could not load keywords from DB: {e}. Using config defaults.")
    return list(POLITICAL_RELEVANCE_KEYWORDS)

# Optional Cohere — only used when COHERE_API_KEY is set in .env or .env.political
_cohere_client = None
_COHERE_KEY = os.getenv('COHERE_API_KEY', '')
if _COHERE_KEY:
    try:
        import cohere
        _cohere_client = cohere.ClientV2(_COHERE_KEY)
    except Exception as e:
        print(f"[WARN] Cohere init failed: {e}. English generation disabled.")

logging.basicConfig(
    filename='political_rss.log',
    level=logging.WARNING,
    format='%(asctime)s %(levelname)s %(message)s',
)

# Safety net: without this, any blocking call that lacks its own explicit
# timeout (e.g. a stalled connection during DNS/SSL) can hang the engine
# forever, since it runs a single sequential loop with no per-feed watchdog.
socket.setdefaulttimeout(20)

HEADERS = {
    'User-Agent': (
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
        'AppleWebKit/537.36 (KHTML, like Gecko) '
        'Chrome/120.0.0.0 Safari/537.36'
    ),
    'Accept-Language': 'en-IN,en;q=0.9,te;q=0.8,hi;q=0.6',
}

_SKIP_PATTERNS = re.compile(
    r'/(tag|tags|category|categories|section|topic|author|page|feed|rss|'
    r'search|trending|videos|gallery|live|breaking|sitemap)(/|$)',
    re.IGNORECASE,
)

SKIP_DOMAINS = {'indianexpress.com', 'news.google.com'}
# Older items are skipped: Google News searches reach back months.
MAX_ARTICLE_AGE_DAYS = 30
DEFAULT_IMAGE_URL = 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/41/Flag_of_India.svg/320px-Flag_of_India.svg.png'


# ── Language detection ─────────────────────────────────────────────────────────

# Script blocks. Telugu (U+0C00–0C7F) sits directly before Kannada
# (U+0C80–0CFF) and the two scripts look alike, so each block is matched by its
# own explicit range and the DOMINANT script wins — never "first range that
# matches anywhere". A Telugu story quoting one Kannada word (Anantapur and
# Kurnool border Karnataka), or a Devanagari headline with a Telugu place name,
# must not flip language.
_SCRIPT_RANGES = (
    ('te', re.compile(r'[\u0C00-\u0C7F]')),   # Telugu — Andhra Pradesh's main language
    ('kn', re.compile(r'[\u0C80-\u0CFF]')),   # Kannada (border districts)
    ('deva', re.compile(r'[\u0900-\u097F]')), # Devanagari: Hindi / Marathi / Konkani
    ('ur', re.compile(r'[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]')),  # Urdu (Arabic script)
    ('ta', re.compile(r'[\u0B80-\u0BFF]')),   # Tamil
    ('ml', re.compile(r'[\u0D00-\u0D7F]')),   # Malayalam
)
_LATIN_RE = re.compile(r'[a-zA-Z]')

# Hindi and Marathi share Devanagari, so the script alone cannot tell them
# apart; high-frequency function words can (copula है / आहे, negation नहीं /
# नाही, postpositions को / ला, conjunction और / आणि). National Hindi coverage
# of Pawan Kalyan is the main Devanagari source here.
_DEVANAGARI_MARKERS = {
    'mr': {'आहे', 'आहेत', 'नाही', 'आणि', 'होते', 'होता', 'झाले', 'झाली', 'केले', 'केली', 'त्यांनी', 'यांनी',
           'मध्ये', 'साठी', 'पण', 'तसेच', 'असे', 'आता', 'काय', 'कसे', 'म्हणाले', 'सरकारने'},
    'hi': {'है', 'हैं', 'नहीं', 'मैं', 'आप', 'हम', 'और', 'लेकिन', 'क्या', 'क्यों', 'कब', 'चाहिए', 'था', 'थे',
           'को', 'में', 'से', 'यह', 'वह', 'भी', 'कुछ', 'बहुत', 'गया', 'रहा',
           'ने', 'के', 'नई', 'लिए', 'गई', 'किया', 'किए', 'पर'},
}

# Telugu in Roman script ("Tenglish") is common in social copy and some
# headlines. Distinctive function words and spellings; two hits are required
# so an English sentence with "ela" or "inka" in a name stays 'en'.
_ROMAN_TE_MARKERS = {
    'ledu', 'ledhu', 'undi', 'undhi', 'unnadu', 'unnaru', 'unnayi', 'enti', 'enduku', 'endhuku', 'ela',
    'evaru', 'eppudu', 'ekkada', 'cheyali', 'chesaru', 'chesadu', 'chestunnaru', 'chestunnadu', 'cheppadu',
    'cheppaaru', 'chepparu', 'annaru', 'annadu', 'vachindi', 'vacchindi', 'ayindi', 'ayyindi', 'avvaledu',
    'kaadu', 'kadu', 'manaki', 'manam', 'meeru', 'memu', 'nenu', 'mee', 'maa', 'prabhutvam', 'janalu',
    'rythulu', 'raithulu', 'bagundi', 'baagundi', 'chala', 'chaala', 'kani', 'inka', 'kuda', 'kooda',
    'anna', 'garu', 'babu', 'emaindi', 'emi', 'endi', 'pani', 'paalana',
}


def detect_language(text: str, devanagari_default: str = 'hi') -> str:
    """Heuristic language tag: 'te', 'en', 'hi', 'mr', 'ur', 'kn', 'ta', 'ml'.

    The dominant non-Latin script decides when it makes up more than 10% of
    the letters; Devanagari is then split into Hindi / Marathi by marker words
    and falls back to `devanagari_default` when no marker set clearly wins.
    Mostly-Latin text is checked for romanised-Telugu markers (two or more)
    before being called English."""
    if not text:
        return 'en'
    counts = {code: len(rx.findall(text)) for code, rx in _SCRIPT_RANGES}
    latin = len(_LATIN_RE.findall(text))
    best_script = max(counts, key=lambda c: counts[c])
    best_count = counts[best_script]
    total = best_count + latin or 1
    if best_count == 0 or best_count / total <= 0.1:
        words = re.findall(r"[a-z]+", text.lower())
        if len({w for w in words if w in _ROMAN_TE_MARKERS}) >= 2:
            return 'te'
        return 'en'
    if best_script != 'deva':
        return best_script
    tokens = re.findall(r'[\u0900-\u097F]+', text)
    scores = sorted(
        ((sum(1 for t in tokens if t in markers), lang) for lang, markers in _DEVANAGARI_MARKERS.items()),
        reverse=True,
    )
    (best, best_lang), (second, _) = scores[0], scores[1]
    if best >= 1 and best > second:
        return best_lang
    return devanagari_default


# ── Text folding ──────────────────────────────────────────────────────────────

# Telugu newspapers put a zero-width non-joiner (U+200C) after a word-final
# virama ("పవన్‌ కళ్యాణ్", "సూపర్‌ సిక్స్‌"); people typing keywords do not. Both
# the text and every alias are folded the same way before matching, so
# positions stay comparable across aliases.
_ZW_RE = re.compile('[\u200c\u200d]')


def _fold(text: str) -> str:
    return _ZW_RE.sub('', text or '').lower()


# ── Political relevance ────────────────────────────────────────────────────────

def get_relevance_score(text: str) -> Tuple[int, List[str]]:
    """Count how many political keywords appear. Returns (score, matched_keywords)."""
    keywords = load_relevance_keywords()
    lower = _fold(text)
    matched = []
    for kw in keywords:
        if kw not in matched and _alias_position(lower, kw) != -1:
            matched.append(kw)
    return len(matched), matched


# ── Category detection ────────────────────────────────────────────────────────

# Tie-break priority when two categories score equally — e.g. "BJP minister
# arrested in corruption case" hits 'crime' (arrested, corruption) and
# 'politics' (bjp, minister) equally. This is a political-monitoring platform,
# so politics should win that tie, not whichever key happens to be declared
# first in CATEGORY_KEYWORDS (previously 'crime', by dict order — silently).
_CATEGORY_TIE_PRIORITY = ['politics', 'development', 'law_order', 'communal', 'crime']


def detect_category(text: str) -> str:
    lower = _fold(text)
    scores = {}
    for cat, keywords in CATEGORY_KEYWORDS.items():
        score = sum(1 for kw in keywords if _alias_position(lower, kw) != -1)
        if score:
            scores[cat] = score
    if not scores:
        return 'general'
    top_score = max(scores.values())
    tied = [cat for cat, s in scores.items() if s == top_score]
    if len(tied) == 1:
        return tied[0]
    for cat in _CATEGORY_TIE_PRIORITY:
        if cat in tied:
            return cat
    return tied[0]


# ── District detection ────────────────────────────────────────────────────────

def _alias_position(lower: str, alias: str) -> int:
    """First index of `alias` in `lower`, or -1. Latin aliases must match as
    whole words — short place names hide inside English words ("tuni" in
    "tunisia", "guntur" in "gunturkaram"). Indic-script (Telugu, Devanagari)
    aliases match as substrings, since case suffixes attach directly
    (పిఠాపురంలో / కాకినాడకు), but the match must START a word — కడప must not be
    found inside a longer word ending in those letters. Continuations listed in
    ALIAS_BLOCKED_CONTINUATIONS are rejected for both kinds. `lower` must
    already be folded (_fold); the alias is folded here."""
    alias = _fold(alias)
    blocked = ALIAS_BLOCKED_CONTINUATIONS.get(alias, ())
    if re.search(r'[a-z]', alias):
        for m in re.finditer(r'(?<![a-z0-9])' + re.escape(alias) + r'(?![a-z0-9])', lower):
            if not any(lower[m.end():].startswith(b) for b in blocked):
                return m.start()
        return -1
    start = 0
    while True:
        pos = lower.find(alias, start)
        if pos == -1:
            return -1
        rest = lower[pos + len(alias):]
        word_start = pos == 0 or not _INDIC_LETTER_RE.match(lower[pos - 1])
        if word_start and not any(rest.startswith(b) for b in blocked):
            return pos
        start = pos + 1


# A preceding Telugu / Kannada / Devanagari letter or sign means the alias is
# the tail of a longer word.
_INDIC_LETTER_RE = re.compile(r'[\u0900-\u097F\u0C00-\u0CFF]')


def detect_district(text: str) -> dict:
    """Tag the town whose alias appears EARLIEST in the article text — a
    multi-town article (e.g. an event in Pithapuram, opposition reaction quoted
    from Tadepalli) should map to whichever place the story is actually about,
    not whichever happens to be declared first in LOCATION_KEYWORDS. The town's
    district and coordinates come from LOCATION_META."""
    lower = _fold(text)
    best_town = None
    best_pos = None
    best_len = 0
    for town, aliases in LOCATION_KEYWORDS.items():
        for alias in aliases:
            pos = _alias_position(lower, alias)
            # At the same position the LONGER alias wins, so "Sri Potti
            # Sriramulu Nellore" beats a shorter alias starting there.
            if pos != -1 and (best_pos is None or pos < best_pos
                              or (pos == best_pos and len(alias) > best_len)):
                best_pos = pos
                best_len = len(alias)
                best_town = town
    if best_town:
        district, lat, lng = LOCATION_META.get(best_town, ('', None, None))
        return {
            'location_found': True,
            'district': district,
            'city': best_town,
            'state': STATE_NAME,
            'lat': lat if lat is not None else STATE_LAT,
            'lng': lng if lng is not None else STATE_LNG,
        }
    return {'location_found': False, 'district': '', 'city': '', 'state': 'India', 'lat': None, 'lng': None}


# ── Image extraction ──────────────────────────────────────────────────────────

def extract_image(entry) -> Optional[str]:
    """Try every known RSS/Atom image field in priority order."""
    def _valid(url):
        return bool(url and isinstance(url, str) and url.startswith('http')
                    and not url.endswith('.gif'))

    for thumb in getattr(entry, 'media_thumbnail', []):
        if _valid(thumb.get('url', '')):
            return thumb['url']

    for mc in getattr(entry, 'media_content', []):
        url    = mc.get('url', '')
        medium = mc.get('medium', '')
        mtype  = mc.get('type', '')
        if _valid(url) and ('image' in medium or 'image' in mtype or medium == ''):
            return url

    for enc in getattr(entry, 'enclosures', []):
        if enc.get('type', '').startswith('image/') and _valid(enc.get('href', '')):
            return enc['href']

    for link in getattr(entry, 'links', []):
        lt = link.get('type', '')
        if lt.startswith('image/') and _valid(link.get('href', '')):
            return link['href']

    for html_src in [
        (entry.content[0].get('value', '') if getattr(entry, 'content', None) else ''),
        getattr(entry, 'summary_detail', {}).get('value', ''),
        getattr(entry, 'summary', '') or '',
    ]:
        if not html_src:
            continue
        m = re.search(r'<img[^>]+src=["\']?([^"\'>\s]+)["\']?', html_src, re.IGNORECASE)
        if m and _valid(m.group(1)):
            return m.group(1)

    return None


# ── Summary extraction ────────────────────────────────────────────────────────

def extract_summary(entry) -> str:
    """Prefer content:encoded (full HTML) over description (snippet)."""
    content_encoded = ''
    if hasattr(entry, 'content') and entry.content:
        content_encoded = entry.content[0].get('value', '')

    description = getattr(entry, 'summary', '') or ''
    raw_html = content_encoded if len(content_encoded) > len(description) else description

    if raw_html:
        soup = BeautifulSoup(raw_html, 'html.parser')
        text = soup.get_text(separator=' ', strip=True)
        return re.sub(r'\s+', ' ', text).strip()

    return ''


# ── Article page fetcher ──────────────────────────────────────────────────────

_CONTENT_SELECTORS = [
    'div[itemprop="articleBody"] p',
    'article p',
    'div[class*="article-body"] p',
    'div[class*="articleBody"] p',
    'div[class*="story-content"] p',
    'div[class*="storyContent"] p',
    'div[class*="story_content"] p',
    'div[class*="content-area"] p',
    'div[class*="article-content"] p',
    'div[class*="article_content"] p',
    'div[class*="post-content"] p',
    'div.artText p',
    'div.storytxt p',
    'div.storyDetails p',
    'section[class*="article"] p',
    '.story-body p',
    '.article p',
    'main article p',
    'main p',
]

_NOISE_KEYWORDS = [
    'subscribe', 'follow us', 'advertisement', 'also read',
    'read more', 'click here', 'download app', 'all rights reserved',
    'copyright', 'share this', 'whatsapp', 'facebook', 'twitter',
]


def fetch_article_page(url: str) -> dict:
    """Fetch article page and return image, og:description, and full body content."""
    if not url or 'news.google.com' in url:
        return {'image': None, 'description': None, 'content': ''}

    headers = {
        **HEADERS,
        'Referer': 'https://www.google.com/',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-IN,en;q=0.9,te;q=0.8,hi;q=0.6',
    }
    try:
        resp = requests.get(url, headers=headers, timeout=8, allow_redirects=True)
        if resp.status_code != 200:
            return {'image': None, 'description': None, 'content': ''}

        # Parse from raw bytes (not resp.text) so BeautifulSoup's own
        # UnicodeDammit sniffs the page's declared <meta charset>/BOM first —
        # that's what real HTML pages actually carry. requests' apparent_encoding
        # (chardet byte-frequency guessing) has no visibility into that
        # declaration and can misdetect non-Latin text as an unrelated legacy
        # codepage (e.g. Indic UTF-8 guessed as Mac OS Roman), corrupting
        # summary/content while leaving the RSS-sourced title untouched.
        soup = BeautifulSoup(resp.content, 'html.parser')

        for tag in soup.select(
            'script, style, nav, header, footer, aside, '
            '[class*="related"], [class*="social"], [class*="share"], '
            '[class*="ad"], [class*="newsletter"], [class*="subscribe"]'
        ):
            tag.decompose()

        def meta(prop, name=None):
            tag = soup.find('meta', property=prop) or (
                soup.find('meta', attrs={'name': name}) if name else None
            )
            return tag['content'].strip() if tag and tag.get('content') else None

        image = (
            meta('og:image') or meta('og:image:secure_url')
            or meta('twitter:image', 'twitter:image')
            or meta('twitter:image:src', 'twitter:image:src')
        )
        if not image:
            for img in soup.find_all('img', src=True):
                src = img['src']
                if src.startswith('http') and not src.endswith('.gif'):
                    try:
                        if int(str(img.get('width', '0')).replace('px', '') or 0) >= 200:
                            image = src
                            break
                    except ValueError:
                        pass

        desc = meta('og:description') or meta('description', 'description')

        content = ''
        # Times-group Indic sites (Samayam, Vijaya Karnataka) put the story
        # as bare text inside <article class="story-content">, not in <p>
        # tags, so the paragraph selectors below would pick up only the
        # author bio. Take the container's own text nodes first.
        for container in soup.select('article.story-content, div.story-content'):
            direct = ' '.join(t.strip() for t in container.find_all(string=True, recursive=False) if t.strip())
            direct = re.sub(r'\s+', ' ', direct).strip()
            if len(direct) > 200:
                content = direct
                break
        for selector in ([] if content else _CONTENT_SELECTORS):
            tags = soup.select(selector)
            if not tags:
                continue
            paragraphs = []
            for t in tags:
                text = t.get_text(separator=' ', strip=True)
                text = re.sub(r'\s+', ' ', text).strip()
                if len(text) < 40:
                    continue
                if any(kw in text.lower() for kw in _NOISE_KEYWORDS):
                    continue
                paragraphs.append(text)
            if paragraphs:
                content = '\n\n'.join(paragraphs)
                if len(content) > 200:
                    break

        return {
            'image': image if image and image.startswith('http') else None,
            'description': desc if desc else None,
            'content': content,
        }
    except Exception:
        return {'image': None, 'description': None, 'content': ''}


# ── Cohere: generate English title + summary ──────────────────────────────────

_LANGUAGE_LABELS = {
    'kn': 'Kannada', 'hi': 'Hindi', 'mr': 'Marathi', 'ur': 'Urdu', 'te': 'Telugu',
    'ta': 'Tamil', 'ml': 'Malayalam', 'en': 'English',
}


def generate_english(title: str, summary: str, language: str) -> Tuple[str, str]:
    """Returns (english_title, english_summary). Falls back to originals on error."""
    if not _cohere_client:
        return title, summary

    lang_label = _LANGUAGE_LABELS.get(language, 'English')
    prompt = (
        f"The following is a news article in {lang_label} about Indian politics.\n\n"
        f"Title: {title}\n"
        f"Summary: {summary}\n\n"
        "Please:\n"
        "1. Translate and rewrite the title in clear English (max 15 words).\n"
        "2. Write a 2-3 sentence English summary of the article.\n\n"
        "Output format (exactly):\n"
        "Title: <english title>\n"
        "Summary: <english summary>"
    )
    try:
        resp = _cohere_client.chat(
            messages=[{'role': 'user', 'content': prompt}],
            model='command-r-plus-08-2024',
        )
        if resp and resp.finish_reason == 'COMPLETE':
            text = resp.message.content[0].text.strip()
            match = re.search(r'(?i)Title:\s*(.*?)\nSummary:\s*(.*)', text, re.DOTALL)
            if match:
                return match.group(1).strip(), match.group(2).strip()
    except Exception as e:
        print(f"[WARN] Cohere error: {e}")

    return title, summary


# ── Sentiment detection ─────────────────────────────────────────────────────────
# Same three-bucket scheme the Mentions/Alerts pipeline uses: positive /
# negative / moderate. Cohere classifies when available; a keyword heuristic is
# the offline fallback so every article still gets a label.
_POSITIVE_HINTS = [
    'welfare', 'launch', 'inaugurat', 'development', 'growth', 'wins', ' win ', 'success',
    'boost', 'approve', 'sanction', 'grant', 'relief', 'benefit', 'praise', 'achievement',
    'progress', 'investment', 'jobs', 'scheme',
    'అభివృద్ధి', 'ప్రారంభోత్సవ', 'శంకుస్థాపన', 'పథకం', 'ప్రశంస', 'విజయం', 'గెలుపు', 'లబ్ధి', 'పెట్టుబడ', 'నిధులు విడుదల',
    'विकास', 'कल्याण', 'उद्घाटन', 'लोकार्पण', 'शिलान्यास', 'विजय', 'सराहना', 'योजना', 'सौगात',
]
_NEGATIVE_HINTS = [
    'scam', 'corruption', 'protest', 'arrest', 'attack', 'murder', 'death', 'crime', 'fraud',
    'crisis', 'fail', 'slam', 'blast', 'oppose', 'clash', 'violence', 'controversy',
    'allegation', ' row ', 'loss', 'accident', 'assault', 'illegal', 'scandal',
    'అవినీతి', 'కుంభకోణం', 'స్కాం', 'నిరసన', 'హత్య', 'దాడి', 'ఆరోపణ', 'వివాదం', 'అరెస్ట్', 'ప్రమాదం', 'వైఫల్యం', 'మోసం',
    'भ्रष्टाचार', 'विरोध', 'हत्या', 'हमला', 'घोटाला', 'आरोप', 'विवाद', 'प्रदर्शन', 'गिरफ्तार',
]


# Parties and leaders: when a story is about one of them, keyword tone says
# nothing about WHO benefits ("YSRCP leader arrested" is good news for the
# client, "Jana Sena MLA booked" is bad), so the offline fallback stays
# 'neutral' rather than guess. The same goes for the state government itself,
# which is the client's own record.
_POLITICAL_ACTOR_HINTS = (
    'bjp', 'congress', 'inc ', 'apcc', 'tdp', 'telugu desam', 'janasena', 'jana sena', 'jsp', 'ysrcp', 'ycp',
    'pawan kalyan', 'nadendla', 'durgesh', 'nagababu', 'chandrababu', 'naidu', 'lokesh', 'purandeswari',
    'jagan', 'sharmila', 'botcha', 'sajjala', 'ambati', 'kutami',
    'andhra pradesh government', 'ap government', 'state government', 'minister', 'mla', ' mlc', ' mp ',
    'జనసేన', 'పవన్', 'టీడీపీ', 'తెలుగుదేశం', 'చంద్రబాబు', 'లోకేష్', 'వైసీపీ', 'జగన్', 'బీజేపీ', 'కాంగ్రెస్',
    'షర్మిల', 'కూటమి', 'ముఖ్యమంత్రి', 'ఉప ముఖ్యమంత్రి', 'డిప్యూటీ సీఎం', 'మంత్రి', 'ఎమ్మెల్యే', 'ఎంపీ', 'ప్రభుత్వ',
    'भाजपा', 'बीजेपी', 'कांग्रेस', 'काँग्रेस', 'मुख्यमंत्री', 'विधायक', 'मंत्री', 'सांसद', 'पवन कल्याण',
)


def _heuristic_sentiment(text: str) -> str:
    low = f" {_fold(text)} "
    if any(h in low for h in _POLITICAL_ACTOR_HINTS):
        return 'neutral'
    pos = sum(1 for w in _POSITIVE_HINTS if w in low)
    neg = sum(1 for w in _NEGATIVE_HINTS if w in low)
    if neg > pos:
        return 'negative'
    if pos > neg:
        return 'positive'
    return 'neutral'


# 'neutral' is canonical (no positive/negative substance -- no risk). The LLM
# prompt still asks for 'moderate' since that's the word most models answer
# reliably to for a middle option; it is normalized to 'neutral' below.
_ALLOWED_SENTIMENTS = ('positive', 'negative', 'neutral')
# Empirically tuned via Blura-Engine/test_sentiment_timing.py against 50 real
# articles: at a 20000-char cap, qwen2.5:7b (self-hosted Ollama) returned
# unparseable/hallucinated output for 38% of longer articles (it doesn't just
# truncate — it goes off-schema entirely, e.g. inventing unrelated content in
# a different language). At 2500 chars the failure rate dropped to 6% and it
# ran faster. Full result sets: Blura-Engine/timing_results/sentiment_timing_
# 20260804_{190018_cap20000,192054_cap2500}_n50.json.
#
# NOTE: this was tuned against Ollama specifically. detect_sentiment() below
# uses Cohere's command-r-plus when COHERE_API_KEY is configured — a larger,
# more capable model that was never tested against this failure mode and may
# tolerate much longer input fine. Worth re-testing (raising this cap) once
# Cohere is active rather than assuming this number transfers.
_CONTENT_SAFETY_CAP_CHARS = 2500

# Entity-aware, party-relative prompt: the model must decide WHO benefits
# politically, not just whether the wording sounds positive or negative.
# Mirrors backend/src/services/politicalSentimentService.js (the social-media
# pipeline's proven pattern) — same ally/opposition map (the Jana Sena Party is
# the client and a ruling coalition partner; TDP and BJP are allies; YSRCP and
# INC are the opposition), same "generic bad
# news with no political target stays moderate" guardrail, same JSON output
# instead of a bare word so parsing can't misread a hedged answer.
_SENTIMENT_PROMPT_TEMPLATE = """You are a political-intelligence analyst for the Jana Sena Party (JSP) of Andhra Pradesh and its president Pawan Kalyan -- Deputy Chief Minister of Andhra Pradesh (Panchayat Raj, Rural Development & Rural Water Supply; Environment, Forests, Science & Technology) and MLA for Pithapuram. JSP is a partner in the RULING NDA coalition ("kutami") led by the Telugu Desam Party (TDP), with the BJP: the Andhra Pradesh state government is a coalition government that our party is part of.

Political map:
  OWN camp (client): Pawan Kalyan, the Jana Sena Party and its leaders -- ministers Nadendla Manohar (Civil Supplies; JSP PAC chairman) and Kandula Durgesh (Tourism, Culture, Cinematography), MLC and general secretary K. Nagababu, MPs Vallabhaneni Balashowry and Tangella Uday Srinivas, JSP's 21 MLAs, its corporators, sarpanches and Janasainiks
  ALLY camp (coalition partners): CM N. Chandrababu Naidu, minister Nara Lokesh, the TDP and its ministers/MLAs/MPs, BJP Andhra Pradesh (Daggubati Purandeswari and others), the national NDA and the Union government, and the coalition government's departments
  OPPOSITION camp: YSR Congress Party (Y.S. Jagan Mohan Reddy, Botcha Satyanarayana, Sajjala Ramakrishna Reddy, Ambati Rambabu, Perni Nani, Kodali Nani, P.V. Midhun Reddy, Peddireddy Ramachandra Reddy, Vanga Geetha and others), the Congress (APCC president Y.S. Sharmila), the Left parties, and other rival parties
  NEUTRAL:         Police and security forces, courts (incl. the High Court of Andhra Pradesh), the SIT/CBI/ED acting on a case, the Governor, ECI and the State Election Commission, TTD as an institution, civic administrators and community bodies that are not taking a side -- not a political actor

The article may be in Telugu, English, Hindi, Urdu or Kannada.

Read the ENTIRE article below, not just the headline.

Step 1 -- Identify every political actor the article actually covers.
Step 2 -- For each actor, is the article PRAISING, CRITICIZING, REPORTING A FACT ABOUT, or QUOTING them? Quotes, denials, and allegations attributed to a speaker are NOT the same as the journalist's own claim -- judge them separately. An opposition leader's attack on Pawan Kalyan, JSP or the coalition government is opposition messaging: it is negative for us only to the extent the article lends it weight (evidence, public anger, official findings), and mild when it is a routine quote.
Step 3 -- Determine who politically BENEFITS from this article overall. If several parties are mentioned, decide the DOMINANT beneficiary -- don't let one actor's tone leak onto another's.
Step 4 -- Government performance is partly our performance. Coverage of Pawan Kalyan's own departments (Panchayat Raj and rural roads such as Palle Panduga, rural drinking water / Jal Jeevan, rural employment, forests and wildlife, pollution control) and of JSP ministers counts directly for or against JSP. Coverage of the coalition government as a whole (the Super Six schemes -- Talliki Vandanam, Annadata Sukhibhava, Deepam-2 free LPG, Stree Shakti free bus, unemployment allowance, Aadabidda Nidhi -- NTR Bharosa pensions, Amaravati, Polavaram, investments, law and order) counts for us when it is praise and against us when it is criticism, but more weakly than coverage that names Pawan Kalyan or JSP. Criticism aimed only at a TDP or BJP leader is mildly negative (it hurts the coalition), not strongly negative. Friction inside the coalition (TDP vs JSP seat-sharing, rebels, local leaders such as SVSN Varma in Pithapuram) and controversies about JSP's own leaders (e.g. allegations against a JSP MLA, the jobs-fraud case using the party's name) are negative for us; infighting or defections inside YSRCP or Congress are positive for us.
Step 5 -- Classify:
    positive -- benefits JSP/Pawan Kalyan or the coalition government, OR credibly damages the opposition (corruption, failures, defections to JSP or the coalition, poor survey/election results for them)
    negative -- benefits the opposition, OR damages JSP/Pawan Kalyan or the coalition government (criticism, corruption allegations against us, protests against the government, defections from JSP, poor results for us)
    moderate -- ambiguous, balanced, only mildly favorable, routine administrative reporting, or no clear political beneficiary (e.g. a plain crime/accident story with no party angle)

Guardrail: generic bad news (crime, accidents, natural disasters) with NO political actor clearly responsible must be "neutral" (return "moderate" for this field), never "negative" -- do not let emotional language alone decide the label. But where the article itself blames the state government's handling (e.g. a stampede, a collapsed road, cyclone relief or a delayed scheme payment), it is negative for us.

Output strict JSON only, no prose around it:
{{"dominant_actor": "<party/leader most central to the article, or 'none'>", "actor_alignment": "ally | opposition | neutral | none", "reasoning": "<1-2 sentences: what happens in the article and why that helps or hurts which side>", "sentiment": "positive | negative | moderate"}}

Headline: {title}
Summary: {summary}
Full article: {content}"""


def _extract_json(text: str) -> Optional[dict]:
    """Tolerant JSON extraction — the model is asked for strict JSON but may still wrap it in prose."""
    try:
        return json.loads(text)
    except Exception:
        pass
    m = re.search(r'\{[\s\S]*\}', text)
    if m:
        try:
            return json.loads(m.group(0))
        except Exception:
            return None
    return None


def detect_sentiment(title: str, summary: str, content: str = '') -> dict:
    """Return {'sentiment', 'dominant_actor', 'actor_alignment', 'reasoning'}
    for a news article, judged relative to the Jana Sena Party (own camp, a
    ruling coalition partner, so state-government performance partly counts as
    ours; TDP and BJP are allies) vs the YSRCP / INC opposition — not generic
    tone. Uses the article body (up to _CONTENT_SAFETY_CAP_CHARS)
    when available, not just the headline/summary — see that constant's
    comment for why it's capped rather than sending the truly full article.
    The extra fields were already being computed by the model (and paid for
    in output tokens) — we now keep them instead of discarding everything but
    the sentiment word."""
    text = f"{title}. {summary}".strip()
    empty = {'sentiment': 'neutral', 'dominant_actor': '', 'actor_alignment': '', 'reasoning': ''}
    if not text:
        return empty

    if _cohere_client:
        prompt = _SENTIMENT_PROMPT_TEMPLATE.format(
            title=title or '(no headline)',
            summary=summary or '(no summary)',
            content=(content or '(no article body available)')[:_CONTENT_SAFETY_CAP_CHARS],
        )
        try:
            resp = _cohere_client.chat(
                messages=[{'role': 'user', 'content': prompt}],
                model='command-r-plus-08-2024',
                temperature=0.1,   # low temperature: repeatable classification, not creative writing
                max_tokens=350,    # bounds output latency; our JSON schema fits comfortably under this
            )
            if resp and resp.finish_reason == 'COMPLETE':
                raw = resp.message.content[0].text.strip()
                parsed = _extract_json(raw) or {}
                sentiment = str(parsed.get('sentiment', '')).strip().lower()
                # 'moderate' is the word the prompt asks for; normalize to
                # canonical 'neutral' (matches the Node pipeline's sentiment
                # label -- see backend/src/services/analysisService.js).
                if sentiment == 'moderate':
                    sentiment = 'neutral'
                if sentiment in _ALLOWED_SENTIMENTS:
                    return {
                        'sentiment': sentiment,
                        'dominant_actor': str(parsed.get('dominant_actor') or ''),
                        'actor_alignment': str(parsed.get('actor_alignment') or ''),
                        'reasoning': str(parsed.get('reasoning') or ''),
                    }
                print(f"[WARN] Cohere sentiment: unparseable response, using heuristic fallback: {raw[:120]}")
        except Exception as e:
            print(f"[WARN] Cohere sentiment error: {e}")

    return {
        **empty,
        'sentiment': _heuristic_sentiment(text),
        'reasoning': 'heuristic fallback (LLM unavailable or response unusable)',
    }


# ── Google News URL resolver ──────────────────────────────────────────────────

def resolve_google_news_url(url: str) -> str:
    """Decode a Google News RSS link to the real article URL.

    Modern Google News links (/rss/articles/CBMi...) are not plain HTTP
    redirects — the real URL is obtained via Google's batchexecute endpoint,
    using a signature + timestamp embedded in the article page. Returns '' if
    it can't be decoded (caller then keeps the Google News link, headline-only).
    """
    try:
        # Cheap path first: an old-style HTTP redirect, if any.
        resp = requests.get(url, headers=HEADERS, timeout=10, allow_redirects=True)
        # requests falls back to ISO-8859-1 for text/* responses that omit a
        # charset (RFC 2616), which turns UTF-8 pages into mojibake. Match what
        # fetch_article_page already does.
        resp.encoding = resp.apparent_encoding or 'utf-8'
        if 'news.google.com' not in resp.url:
            return resp.url

        gn_id = urlparse(url).path.rstrip('/').split('/')[-1].split('?')[0]
        if not gn_id:
            return ''

        soup = BeautifulSoup(resp.text, 'html.parser')
        div = soup.select_one('c-wiz > div')
        if not div:
            return ''
        sig = div.get('data-n-a-sg')
        ts = div.get('data-n-a-ts')
        if not (sig and ts):
            return ''

        inner = json.dumps([
            'garturlreq',
            [['X', 'X', ['X', 'X'], None, None, 1, 1, 'US:en', None, 1, None, None, None, None, None, 0, 1],
             'X', 'X', 1, [1, 1, 1], 1, 1, None, 0, 0, None, 0],
            gn_id, ts, sig,
        ])
        payload = [['Fbv4je', inner]]
        r2 = requests.post(
            'https://news.google.com/_/DotsSplashUi/data/batchexecute',
            headers={'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'},
            data={'f.req': json.dumps([payload])},
            timeout=12,
        )
        for m in re.finditer(r'(https?://[^\s"\\]+)', r2.text):
            u = m.group(1)
            if 'google.com' not in u and 'gstatic.com' not in u:
                return u
    except Exception as e:
        print(f"[WARN] gnews decode error: {e}")
    return ''


# ── URL validation ────────────────────────────────────────────────────────────

def is_article_url(url: str) -> bool:
    if not url:
        return False
    if 'news.google.com' in url:
        return False
    parsed = urlparse(url)
    if parsed.netloc.replace('www.', '') in SKIP_DOMAINS:
        return False
    path = parsed.path.rstrip('/')
    if _SKIP_PATTERNS.search(path):
        return False
    segments = [s for s in path.split('/') if s]
    if not segments:
        return False
    last = segments[-1]
    if len(segments) == 1:
        # A single segment is an article only when it looks like a headline slug.
        return len(last) >= 20 and last.count('-') >= 3
    if len(last) < 8 and not re.search(r'\d', last):
        return False
    return True


# ── Main per-feed processor ───────────────────────────────────────────────────

def process_feed(feed_cfg: dict) -> int:
    url             = feed_cfg['url']
    source_name     = feed_cfg['source_name']
    hint_lang       = feed_cfg.get('language', 'en')
    follow_redirect = feed_cfg.get('follow_redirect', False)

    print(f"\n[RSS] Fetching: {source_name} ({url})")

    try:
        resp = requests.get(url, headers=HEADERS, timeout=15)
        resp.raise_for_status()
        parsed = feedparser.parse(resp.content)
    except Exception as e:
        print(f"[ERR] feedparser failed for {url}: {e}")
        return 0

    if parsed.bozo and not parsed.entries:
        print(f"[SKIP] Bad feed ({parsed.bozo_exception}): {url}")
        return 0

    feed_domain = urlparse(url).netloc.replace('www.', '')
    inserted    = 0
    cutoff      = datetime.now(timezone.utc) - timedelta(days=MAX_ARTICLE_AGE_DAYS)
    state_only    = feed_cfg.get('state_only', False)

    entries = sorted(
        parsed.entries,
        key=lambda x: x.get('published_parsed') or x.get('updated_parsed') or time.gmtime(0),
        reverse=False,
    )

    for entry in entries:
        try:
            article_url = getattr(entry, 'link', '') or ''
            is_gnews = 'news.google.com' in article_url

            # Real (non-Google-News) URLs must look like article pages. Google
            # News links are resolved later — only for NEW, relevant articles —
            # since decoding costs two extra requests each.
            if not is_gnews and not is_article_url(article_url):
                continue

            pub_date = None
            if hasattr(entry, 'published_parsed') and entry.published_parsed:
                pub_date = datetime(*entry.published_parsed[:6], tzinfo=timezone.utc)
            elif hasattr(entry, 'updated_parsed') and entry.updated_parsed:
                pub_date = datetime(*entry.updated_parsed[:6], tzinfo=timezone.utc)

            if pub_date and pub_date < cutoff:
                continue

            title   = (getattr(entry, 'title', '') or '').strip()
            summary = extract_summary(entry)

            if not title:
                continue

            # Google News titles end with " - Outlet". Pull the real outlet out
            # (so "coverage by outlet" shows Eenadu / Andhra Jyothy / The Hindu …) and clean
            # the headline. Falls back to the feed's own name.
            article_source_name = source_name
            if is_gnews and ' - ' in title:
                head, tail = title.rsplit(' - ', 1)
                if head and 0 < len(tail) <= 40:
                    article_source_name = tail.strip()
                    title = head.strip()

            full_text = f"{title} {summary}"

            # The feed's language is only a hint: Google News queries surface
            # English, Telugu and Hindi pieces alike. Detect from the text,
            # and let the hint break ties for ambiguous Devanagari.
            deva_hint = hint_lang if hint_lang in ('hi', 'mr') else 'hi'
            lang = detect_language(full_text, devanagari_default=deva_hint)
            if hint_lang != 'en' and lang == 'en' and len(title) <= 20:
                lang = hint_lang

            if len(title) > 160:
                continue

            relevance_score, keywords_matched = get_relevance_score(full_text)
            location = detect_district(full_text)
            # JSP (10 Dec 2026): a keyword from rsskeywords must match, even for
            # AP-only outlets and stories naming an AP town. Those used to pass
            # without one and flooded the shared LLM with every AP story; the
            # client is Pawan Kalyan / Jana Sena only.
            if relevance_score < 1:
                continue

            # Skip already-seen articles BEFORE the costly page fetch below — this
            # is the main speed-up, so a duplicate never costs an ~8s article
            # fetch (previously the dedup check ran only after fetching).
            col_news = get_db()['newsarticles']
            if col_news.find_one({'title': title}):
                continue

            # Now (only for a new, relevant article) decode the Google News
            # redirect to the real article URL, so we can scrape its content +
            # image below. If decoding fails we keep the Google News link.
            if follow_redirect and is_gnews:
                resolved = resolve_google_news_url(article_url)
                if resolved:
                    article_url = resolved
                    is_gnews = False

            # Google News sometimes surfaces social posts (Instagram/YouTube/X) —
            # skip those, they aren't news articles and have no scrapeable content.
            _SOCIAL = ('instagram.com', 'facebook.com', 'twitter.com', '://x.com',
                       'youtube.com', 'youtu.be', 'threads.net')
            if not is_gnews and any(s in article_url for s in _SOCIAL):
                continue

            image_url = extract_image(entry)

            if is_gnews:
                # Couldn't decode — keep RSS image/summary as-is. source_domain
                # left blank so the backend's news.google.com exclusion doesn't
                # hide the article.
                full_content = ''
                source_domain = ''
            else:
                page = fetch_article_page(article_url)
                if not image_url and page['image']:
                    image_url = page['image']
                if len(summary) < 80 and page['description']:
                    summary = page['description']
                full_content = page['content']
                source_domain = (
                    urlparse(article_url).netloc.replace('www.', '')
                    if follow_redirect else feed_domain
                )

            if not image_url:
                image_url = DEFAULT_IMAGE_URL

            category = detect_category(full_text)
            # District-specific feeds carry their own canonical district — use it
            # as a fallback when the article text alone didn't reveal a district,
            # so the piece still maps onto that district's constituencies.
            feed_district = feed_cfg.get('district')
            if feed_district and not location.get('location_found'):
                location = {
                    'location_found': True,
                    'district': feed_district,
                    'city': '',
                    'state': STATE_NAME,
                    'lat': None,
                    'lng': None,
                }
            elif state_only and not location.get('location_found'):
                location = {**location, 'state': STATE_NAME}

            title_english   = title
            summary_english = summary
            is_translated   = False

            if lang != 'en':
                new_title, new_summary = generate_english(title, summary, lang)
                # generate_english() is a silent no-op when Cohere isn't
                # configured (returns the inputs unchanged) — only flag
                # is_translated when the text actually changed, so the field
                # reflects what really happened instead of always claiming
                # success.
                if new_title != title or new_summary != summary:
                    title_english, summary_english = new_title, new_summary
                    is_translated = True

            check_title = title_english if is_translated else title
            if check_title.lower().startswith(('here is a', 'sure,', 'error generating', 'no title')):
                print(f"[SKIP] Invalid AI title: {check_title[:60]}")
                continue

            # Sentiment on the English text, judged relative to our party using
            # the article body (capped — see _CONTENT_SAFETY_CAP_CHARS) — returns
            # sentiment plus who it's about, so that context isn't thrown away
            # after the model already paid to compute it.
            sentiment_result = detect_sentiment(title_english, summary_english, full_content)
            sentiment = sentiment_result['sentiment']

            doc = {
                'title':           title,
                'title_english':   title_english,
                'summary':         summary,
                'summary_english': summary_english,
                'content':         full_content,
                'source_url':      article_url,
                'source_name':     article_source_name,
                'source_domain':   source_domain,
                'image_url':       image_url,
                'published_date':  pub_date or datetime.utcnow(),
                'scraped_at':      datetime.utcnow(),
                'language':        lang,
                'category':        category,
                'sentiment':       sentiment,
                'sentiment_target':           sentiment_result['dominant_actor'],
                'sentiment_target_alignment': sentiment_result['actor_alignment'],
                'sentiment_reasoning':        sentiment_result['reasoning'],
                'source_type':     'rss',
                'relevance_score': relevance_score,
                'keywords_matched': keywords_matched[:20],
                'is_translated':   is_translated,
                'detected_location': location,
            }

            if upsert_article(doc):
                inserted += 1

        except Exception as e:
            logging.error(f"Error processing entry from {url}: {e}", exc_info=True)
            continue

    print(f"[RSS] {source_name}: {inserted} new articles inserted")
    return inserted


# ── Run all feeds ─────────────────────────────────────────────────────────────

def run_all_feeds() -> int:
    reset_keyword_cache()
    total = 0
    for feed_cfg in RSS_FEEDS:
        total += process_feed(feed_cfg)
        # ~70 of the AP feeds are Google News queries; back-to-back requests
        # to it got "too many requests" when tested on 8 Dec 2026.
        time.sleep(3 if 'news.google.com' in str(feed_cfg.get('url', '')) else 1)
    print(f"\n[DONE] Total inserted this run: {total}")
    return total


if __name__ == '__main__':
    run_all_feeds()
