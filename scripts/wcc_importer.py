#!/usr/bin/env python3
"""Warrnambool Camera Club - MyPhotoClub public competition importer.

Normal update: python scripts/wcc_importer.py
Historical scan: python scripts/wcc_importer.py --initial
Reprocess discovered posts: python scripts/wcc_importer.py --reprocess

New photographers are registered automatically from structured result cells.
Existing name and folder mappings are retained for older page layouts.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

BASE_URL = "https://warrnambool.myphotoclub.com.au/"
LISTING_PAGES = [BASE_URL, *(urljoin(BASE_URL, f"page/{n}/") for n in (2, 3, 4))]
DATA_DIR = Path(__file__).resolve().parent.parent / "site" / "data"
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36"
REQUEST_DELAY = 0.6
MAX_RETRIES = 3

# Legacy fallback only. New names are learned from structured HTML.
KNOWN_MEMBERS = [
    "Andrew Iverach", "Barry Allen", "Bob Artis",
    "Chandika Isuru Lakmal Kumarage Don", "Craig Homberg",
    "Debbie Iverach", "Graham Dixon", "Jason Carter", "Lyn McConnell",
    "Mark Wishart", "Mark Kirby", "Phillip Morris", "Richard Conway",
    "Stan McCullagh", "Tania Jacobson", "Vivian Carter",
]
RESULT_MARKERS = [
    "1st Place", "2nd Place", "3rd Place", "First Place", "Second Place",
    "Third Place", "Highly Commended", "Honourable Mention",
    "Honorable Mention", "Commended", "Merit", "Accepted",
]
RESULT_RE = re.compile(
    r"\b(" + "|".join(re.escape(x) for x in sorted(RESULT_MARKERS, key=len, reverse=True)) + r")\b",
    re.I,
)
RESULT_POST_RE = re.compile(r"^\s*Results for competitions in\s+", re.I)
IOTY_RE = re.compile(r"\b(image\s+of\s+the\s+year|ioty)\b", re.I)
CLOUDFRONT_RE = re.compile(r"d1yqbttab18pa1\.cloudfront\.net", re.I)
FOLDER_RE = re.compile(r"d1yqbttab18pa1\.cloudfront\.net/(\d+)/")
ENTRY_COUNT_RE = re.compile(r"There were\s+(\d+)\s+entries", re.I)
DATE_RE = re.compile(
    r"\bon\s+(January|February|March|April|May|June|July|August|September|October|November|December)"
    r"\s+(\d{1,2}),\s+(\d{4})\b", re.I,
)


def now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def read_json(path: Path, default):
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    with temp.open("w", encoding="utf-8") as f:
        json.dump(value, f, ensure_ascii=False, indent=2)
        f.write("\n")
    temp.replace(path)


def clean_text(value: str) -> str:
    return re.sub(r"\s+", " ", value.replace("\xa0", " ")).strip(" |")


def normalise_image_url(src: str, page_url: str) -> str:
    return urljoin(page_url, src)


def large_url(small_url: str) -> str:
    return re.sub(r"-small(\.[A-Za-z0-9]+)(?:\?.*)?$", r"-large\1", small_url)


def cloudfront_folder(url: str) -> str | None:
    m = FOLDER_RE.search(url)
    return m.group(1) if m else None


def is_ioty(name: str) -> bool:
    return bool(IOTY_RE.search(name or ""))


def is_ioty_award(result: str) -> bool:
    # Only award/placegetter images belong in the separate IOTY collection.
    return clean_text(result).lower() != "accepted"


def fetch(session: requests.Session, url: str, *, allow_missing: bool = False) -> tuple[str | None, requests.Response | None]:
    last_error = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            r = session.get(url, timeout=30, allow_redirects=True)
            title = ""
            if "html" in r.headers.get("Content-Type", "").lower() and r.text:
                soup = BeautifulSoup(r.text, "html.parser")
                if soup.title:
                    title = clean_text(soup.title.get_text(" ", strip=True))
            print(f"  HTTP {r.status_code} | final: {r.url}" + (f" | title: {title}" if title else ""))
            if r.status_code == 404 and allow_missing:
                # Some historical archive pages return 404 with valid HTML.
                body = r.text or ""
                if body.strip():
                    print("  NOTE: HTTP 404 returned with HTML body; parsing the body for result posts.")
                    time.sleep(REQUEST_DELAY)
                    return body, r
                return None, r
            r.raise_for_status()
            time.sleep(REQUEST_DELAY)
            return r.text, r
        except requests.RequestException as exc:
            last_error = exc
            if attempt < MAX_RETRIES:
                wait = attempt * 1.5
                print(f"  Request failed ({exc}); retrying in {wait:.1f}s...")
                time.sleep(wait)
            else:
                break
    raise last_error


def discover_result_posts(session: requests.Session, pages: list[str]) -> tuple[list[dict], list[dict]]:
    found: dict[str, dict] = {}
    diagnostics: list[dict] = []
    for page_url in pages:
        print(f"Scanning listing: {page_url}")
        try:
            html, response = fetch(session, page_url, allow_missing=True)
        except Exception as exc:
            print(f"  ERROR: could not retrieve listing page: {exc}", file=sys.stderr)
            diagnostics.append({"page": page_url, "status": "error", "error": str(exc), "checkedAt": now_iso()})
            continue
        status = response.status_code if response is not None else None
        final_url = response.url if response is not None else page_url
        diagnostics.append({
            "page": page_url, "status": status, "finalUrl": final_url,
            "htmlBodyParsed": bool(html), "checkedAt": now_iso(),
        })
        if html is None:
            print("  Listing returned 404 with no usable HTML body. Continuing.")
            continue
        soup = BeautifulSoup(html, "html.parser")
        page_hits = 0
        for a in soup.find_all("a", href=True):
            text = clean_text(a.get_text(" ", strip=True))
            href = urljoin(final_url, a["href"])
            if RESULT_POST_RE.search(text):
                found[href] = {"url": href, "title": text, "listing_page": page_url}
                page_hits += 1
        print(f"  Result posts found on this listing: {page_hits}")
    return list(found.values()), diagnostics


def post_title(soup: BeautifulSoup, fallback: str) -> str:
    for selector in ("h1", "article h2", ".entry-title", "h2"):
        node = soup.select_one(selector)
        if node:
            text = clean_text(node.get_text(" ", strip=True))
            if RESULT_POST_RE.search(text):
                return RESULT_POST_RE.sub("", text).strip()
    return RESULT_POST_RE.sub("", fallback or "").strip() or "Unknown competition"


def post_date(soup: BeautifulSoup) -> str | None:
    time_node = soup.find("time")
    if time_node and time_node.get("datetime"):
        return time_node["datetime"]
    m = DATE_RE.search(clean_text(soup.get_text(" ", strip=True)))
    if m:
        try:
            return datetime.strptime(" ".join(m.groups()), "%B %d %Y").date().isoformat()
        except ValueError:
            pass
    return None


def expected_entry_count(soup: BeautifulSoup) -> int | None:
    m = ENTRY_COUNT_RE.search(clean_text(soup.get_text(" ", strip=True)))
    return int(m.group(1)) if m else None


def candidate_container(img):
    """Find a legacy per-image container containing the result text."""
    node = img
    best = None
    for _ in range(8):
        node = getattr(node, "parent", None)
        if node is None:
            break
        text = clean_text(node.get_text(" ", strip=True))
        if RESULT_RE.search(text):
            if len(text) <= 700:
                best = node
                if getattr(node, "name", "") in {"td", "li", "figure", "article"}:
                    break
            elif best is not None:
                break
    return best


def text_for_image(img) -> str:
    node = candidate_container(img)
    if node is None:
        return ""
    text = clean_text(node.get_text(" ", strip=True))
    return clean_text(re.sub(r"\bThumbnail\b", "", text, flags=re.I))


def split_result(raw_text: str) -> tuple[str, str, str] | None:
    m = RESULT_RE.search(raw_text)
    if not m:
        return None
    left = clean_text(raw_text[:m.start()].rstrip("–—- "))
    result = clean_text(m.group(1))
    right = clean_text(raw_text[m.end():].lstrip("–—- "))
    return (left, result, right) if left else None


def member_from_left(left: str, known_members: list[str]) -> tuple[str | None, str | None]:
    for member in sorted(known_members, key=len, reverse=True):
        pattern = r"(?:^|\s)" + re.escape(member) + r"\s*$"
        if re.search(pattern, left, re.I):
            return member, clean_text(re.sub(pattern, "", left, flags=re.I))
    return None, None


def structured_fields(img) -> dict | None:
    """Read title, photographer/result and section from the observed MyPhotoClub cell."""
    cell = img.find_parent("td")
    if cell is None:
        return None
    paragraphs = cell.find_all("p", recursive=False)
    if len(paragraphs) < 4 or paragraphs[3].find("img") is not img:
        return None
    title = clean_text(paragraphs[0].get_text(" ", strip=True))
    member_result = clean_text(paragraphs[1].get_text(" ", strip=True))
    section = clean_text(paragraphs[2].get_text(" ", strip=True))
    # Split on the spaced separator, not on hyphens inside a surname.
    match = re.fullmatch(r"(.+?)\s+[–—-]\s+(.+)", member_result)
    if not match:
        return None
    member = clean_text(match.group(1))
    result = clean_text(match.group(2))
    if not (title and member and section and RESULT_RE.fullmatch(result)):
        return None
    return {
        "rawText": clean_text(cell.get_text(" ", strip=True)),
        "left": f"{title} {member}", "member": member, "title": title,
        "result": result, "section": section,
    }


def collect_raw_entries(soup: BeautifulSoup, page_url: str) -> list[dict]:
    entries = []
    seen_urls = set()
    for img in soup.find_all("img"):
        src = img.get("src") or img.get("data-src") or img.get("data-lazy-src") or ""
        if not src or not CLOUDFRONT_RE.search(src):
            continue
        src = normalise_image_url(src, page_url)
        if src in seen_urls:
            continue
        fields = structured_fields(img)
        if fields is None:
            # Retain existing parsing behaviour for older results pages.
            raw_text = text_for_image(img)
            parsed = split_result(raw_text)
            if not parsed:
                continue
            left, result, section = parsed
            fields = {"rawText": raw_text, "left": left, "result": result, "section": section}
        entries.append({
            "image": src, "largeImage": large_url(src),
            "folderId": cloudfront_folder(src), **fields,
        })
        seen_urls.add(src)
    return entries


def parse_post(session, info: dict, member_ids: dict[str, str]) -> tuple[dict, list[dict], list[dict]]:
    url = info["url"]
    print(f"Importing result: {url}")
    html, _response = fetch(session, url)
    if html is None:
        raise RuntimeError("Result post unexpectedly returned no HTML")
    soup = BeautifulSoup(html, "html.parser")
    competition = post_title(soup, info.get("title", ""))
    date = post_date(soup)
    expected = expected_entry_count(soup)
    raw_entries = collect_raw_entries(soup, url)
    known_members = list(KNOWN_MEMBERS)
    known_members.extend(x for x in member_ids.values() if x not in known_members)
    parsed = []
    unresolved = []

    # Learn photographer identities from explicit structured names first.
    # Conflicting names for one folder remain subject to manual review.
    for e in raw_entries:
        if e.get("member") and e.get("title"):
            member, title = e["member"], e["title"]
        else:
            member, title = member_from_left(e["left"], known_members)
        folder = e["folderId"]
        if member and folder:
            existing = member_ids.get(folder)
            if existing and existing.casefold() != member.casefold():
                unresolved.append({
                    "reason": "CloudFront folder maps to conflicting member names",
                    "competition": competition, "post": url, **e,
                    "detectedMember": member, "existingMember": existing,
                })
                continue
            if existing:
                member = existing
            else:
                member_ids[folder] = member
                print(f"  New photographer registered: {member} (Folder ID: {folder})")
            if member not in known_members:
                known_members.append(member)
        e["member"] = member
        e["title"] = title
        parsed.append(e)

    # Resolve older flattened entries using the newly learned folder mapping.
    final = []
    for e in parsed:
        if not e["member"] and e["folderId"] in member_ids:
            member = member_ids[e["folderId"]]
            member2, title = member_from_left(e["left"], [member])
            if member2:
                e["member"], e["title"] = member2, title
        if not e["member"] or not e["title"]:
            unresolved.append({
                "reason": "Could not separate photographer name from image title",
                "competition": competition, "post": url, **e,
            })
            continue
        final.append({
            "member": e["member"], "title": e["title"], "competition": competition,
            "competitionDate": date, "section": e["section"], "result": e["result"],
            "image": e["image"], "largeImage": e["largeImage"],
            "folderId": e["folderId"], "sourcePost": url,
        })
    meta = {
        "title": competition, "url": url, "date": date,
        "expectedEntries": expected, "cdnEntriesFound": len(raw_entries),
        "entriesImported": len(final), "entriesForReview": len(unresolved),
        "processedAt": now_iso(),
    }
    return meta, final, unresolved


def stable_key(photo: dict) -> str:
    # Do not deduplicate IOTY resubmissions against monthly entries.
    return "|".join([photo.get("sourcePost", ""), photo.get("image", ""), photo.get("member", "")])


MONTH_NAMES = (
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
)
MONTH_RE = re.compile(r"\b(" + "|".join(MONTH_NAMES) + r")\b", re.I)
YEAR_RE = re.compile(r"\b(?:19|20)\d{2}\b")
COLOUR_QUALIFIER = r"(?:monochrome|mono|colou?r|black\s*(?:and|&)\s*white|b&w)"


def gallery_set_subject(section: str) -> str:
    """Extract the set subject without print/EDPI or colour qualifiers."""
    section = clean_text(section or "")
    if not re.search(r"\bset\b", section, re.I):
        return ""
    # Known source formats include 'EDPI Set – PAREIDOLIA',
    # 'Print Set – COLOUR- PANORAMA', and 'EDPI Set Subject Mono – Old Wood'.
    tail = re.split(r"\bset(?:\s+subject)?\b", section, maxsplit=1, flags=re.I)[1]
    tail = tail.strip(" –—:-")
    tail = re.sub(r"^" + COLOUR_QUALIFIER + r"\b[\s–—:-]*", "", tail, flags=re.I)
    tail = re.sub(r"[\s–—:-]+" + COLOUR_QUALIFIER + r"$", "", tail, flags=re.I)
    tail = clean_text(tail).strip(" –—:-")
    return tail.title() if tail.isupper() else tail


def enrich_gallery_metadata(photo: dict) -> bool:
    """Backfill missing filter metadata; never overwrite existing valid values."""
    before = dict(photo)
    competition = photo.get("competition") or ""
    date = photo.get("competitionDate") or ""
    try:
        result_date = datetime.fromisoformat(date.replace("Z", "+00:00"))
    except (ValueError, TypeError, AttributeError):
        result_date = None
    year_match = YEAR_RE.search(competition)
    month_match = MONTH_RE.search(competition)
    if not photo.get("competitionYear"):
        photo["competitionYear"] = int(year_match.group()) if year_match else (result_date.year if result_date else None)
    if not photo.get("competitionMonth"):
        photo["competitionMonth"] = month_match.group().capitalize() if month_match else (MONTH_NAMES[result_date.month - 1] if result_date else "")
    if photo.get("setSubject") is None:
        photo["setSubject"] = gallery_set_subject(photo.get("section") or "")
    return photo != before


def sort_photos(items: list[dict]) -> list[dict]:
    return sorted(items, key=lambda x: (
        x.get("member", "").casefold(), x.get("competitionDate") or "",
        x.get("competition", "").casefold(), x.get("title", "").casefold(),
    ))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--initial", action="store_true", help="Scan all four known listing pages. Without this flag, scan page 1 only.")
    parser.add_argument("--reprocess", action="store_true", help="Reprocess result posts even if already present in processed.json.")
    args = parser.parse_args()
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    photos_path = DATA_DIR / "photos.json"
    ioty_path = DATA_DIR / "ioty.json"
    processed_path = DATA_DIR / "processed.json"
    review_path = DATA_DIR / "review.json"
    member_ids_path = DATA_DIR / "member_ids.json"
    photos = read_json(photos_path, [])
    ioty = read_json(ioty_path, [])
    processed = read_json(processed_path, {"posts": {}})
    review = read_json(review_path, [])
    member_ids = read_json(member_ids_path, {})
    session = requests.Session()
    session.headers.update({
        "User-Agent": USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
        "Accept-Language": "en-AU,en;q=0.9",
        "Cache-Control": "no-cache", "Pragma": "no-cache",
        "Upgrade-Insecure-Requests": "1", "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Site": "none", "Sec-Fetch-User": "?1",
    })
    # Normal scheduled/manual updates continue to scan page 1 only.
    pages = LISTING_PAGES if args.initial else [BASE_URL]
    posts, listing_diagnostics = discover_result_posts(session, pages)
    posts.sort(key=lambda x: x["url"])
    print(f"Found {len(posts)} result post(s) on the listing page(s).")
    existing_photo_keys = {stable_key(x) for x in photos}
    existing_ioty_keys = {stable_key(x) for x in ioty}
    imported_posts = new_regular = new_ioty = 0
    new_review = []
    for info in posts:
        if not args.reprocess and info["url"] in processed.get("posts", {}):
            print(f"Skipping already processed: {info['url']}")
            continue
        try:
            meta, entries, unresolved = parse_post(session, info, member_ids)
        except Exception as exc:
            print(f"ERROR importing {info['url']}: {exc}", file=sys.stderr)
            new_review.append({
                "reason": "Post import failed", "post": info["url"],
                "error": str(exc), "recordedAt": now_iso(),
            })
            continue
        expected = meta.get("expectedEntries")
        found = meta.get("cdnEntriesFound", 0)
        complete_enough = expected is None or found >= expected
        for photo in entries:
            if is_ioty(photo["competition"]):
                if is_ioty_award(photo["result"]):
                    key = stable_key(photo)
                    if key not in existing_ioty_keys:
                        ioty.append(photo)
                        existing_ioty_keys.add(key)
                        new_ioty += 1
            else:
                key = stable_key(photo)
                if key not in existing_photo_keys:
                    photos.append(photo)
                    existing_photo_keys.add(key)
                    new_regular += 1
        new_review.extend(unresolved)
        if complete_enough:
            processed.setdefault("posts", {})[info["url"]] = meta
            imported_posts += 1
        else:
            new_review.append({
                "reason": "Entry-count validation failed; post not marked processed",
                "competition": meta["title"], "post": info["url"],
                "expectedEntries": expected, "cdnEntriesFound": found,
                "recordedAt": now_iso(),
            })
    processed["lastRun"] = now_iso()
    processed["mode"] = "initial" if args.initial else "monthly"
    processed["listingDiagnostics"] = listing_diagnostics
    # Repair already-imported photos as well as enriching new imports.
    # Run even when every result post has already been processed.
    enriched_regular = sum(enrich_gallery_metadata(photo) for photo in photos)
    enriched_ioty = sum(enrich_gallery_metadata(photo) for photo in ioty)
    print(f"  Gallery metadata updated: {enriched_regular} regular, {enriched_ioty} IOTY records")
    write_json(photos_path, sort_photos(photos))
    write_json(ioty_path, sort_photos(ioty))
    write_json(processed_path, processed)
    write_json(member_ids_path, dict(sorted(member_ids.items())))
    if new_review:
        review.extend(new_review)
    write_json(review_path, review)
    print()
    print("Import complete")
    print(f"  Result posts newly processed : {imported_posts}")
    print(f"  Regular images added         : {new_regular}")
    print(f"  IOTY award images added      : {new_ioty}")
    print(f"  New review records           : {len(new_review)}")
    print(f"  Total regular images         : {len(photos)}")
    print(f"  Total IOTY award images      : {len(ioty)}")
    print()
    print(f"Data written to: {DATA_DIR}")
    if new_review:
        print("IMPORTANT: review data/review.json before publishing.")
        print("Review records requiring attention:")
        for index, record in enumerate(new_review, start=1):
            print(f"  Review record {index}:")
            print(json.dumps(record, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
