"""Reproduce Awtad's offline data from pinned Tanzil Project editions (Python 3.9+).

Read https://tanzil.net/docs/text_license before using --download. The app
requires verbatim text, full notices, and a visible link to the Tanzil Project.
No runtime network requests are made by the reader to load its text.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from urllib.request import Request, urlopen
from xml.etree import ElementTree as ET


ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".work" / "sources"
OUTPUT = ROOT / "data"
URL = "https://tanzil.net/pub/download/index.php?quranType={}&outType={}"
# The XML export stores opening basmalas separately, including the spellings
# specific to surahs 95 and 97. Numbered text makes an independent round trip.
SUFFIX = "&marks=true&sajdah=true&tatweel=true&agree=true"
SOURCES = {
    "quran-data.xml": (
        "https://tanzil.net/res/text/metadata/quran-data.xml",
        "8867c1d88191472adec9db694b3cd9f135b1a2ef580574d32cf888dcb22c5c7a",
    ),
    "uthmani.xml": (
        URL.format("uthmani", "xml") + SUFFIX,
        "8c5aeae20363a98f6963720d29fce040ca8b56a8e75f8b564c257fce7f6d0417",
    ),
    "uthmani.txt": (
        URL.format("uthmani", "txt-2") + SUFFIX,
        "6933e133dd56db778c801bf738848454e43648105a151e8d84d86a7cae39ec5f",
    ),
    "simple-clean.xml": (
        URL.format("simple-clean", "xml") + "&agree=true",
        "140787b7c399b11d54bfa72c237075916084232efa8a4cddf704cc8a2a74b1fe",
    ),
    "simple-clean.txt": (
        URL.format("simple-clean", "txt-2") + "&agree=true",
        "228df2a717671aeb9d2ff573002bd28d6b3f973f4bc7153554e3a81663d67610",
    ),
}


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def read_source(name: str, download: bool) -> bytes:
    url, expected = SOURCES[name]
    path = CACHE / name
    if download:
        request = Request(url, headers={"User-Agent": "Awtad-Quran-Verification/1.0"})
        with urlopen(request, timeout=40) as response:
            content = response.read()
    else:
        content = path.read_bytes()
    digest = hashlib.sha256(content).hexdigest()
    require(digest == expected, f"{name}: unexpected bytes ({digest}). Check the edition and notice before updating.")
    if download:
        CACHE.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    return content


def indexed(rows: ET.Element, count: int):
    require(len(rows) == count, f"Expected {count} elements in {rows.tag}")
    for index, row in enumerate(rows, 1):
        require(int(row.attrib["index"]) == index, f"Unordered {row.tag} #{index}")
        yield row


def metadata(source: bytes) -> dict:
    xml = ET.fromstring(source)
    result = {
        "source": SOURCES["quran-data.xml"][0],
        "version": xml.attrib["version"],
        "copyright": xml.attrib["copyright"],
        "license": xml.attrib["license"],
        "surahs": [],
    }
    start = 0
    for row in indexed(xml.find("suras"), 114):
        a = row.attrib
        require(int(a["start"]) == start, f"Unexpected surah start {a['index']}")
        require(a["type"] in ("Meccan", "Medinan"), f"Unknown revelation {a['type']}")
        result["surahs"].append({
            "id": int(a["index"]), "nameAr": a["name"], "nameEn": a["tname"],
            "meaning": a["ename"], "revelation": a["type"].lower(),
            "ayahCount": int(a["ayas"]), "start": start + 1,
        })
        start += int(a["ayas"])
    require(start == 6236, "Unexpected ayah count")
    for dest, tag, count in [
        ("pages", "pages", 604), ("juzs", "juzs", 30),
        ("quarters", "hizbs", 240), ("sajdahs", "sajdas", 15),
    ]:
        ids = []
        for row in indexed(xml.find(tag), count):
            surah_id, ayah = int(row.attrib["sura"]), int(row.attrib["aya"])
            require(1 <= surah_id <= 114, f"Invalid surah in {tag}")
            surah = result["surahs"][surah_id - 1]
            require(1 <= ayah <= surah["ayahCount"], f"Invalid ayah in {tag}")
            ids.append(surah["start"] + ayah - 1)
        require(ids == sorted(set(ids)), f"Unordered or repeated {tag} references")
        require(tag == "sajdas" or ids[0] == 1, f"Incomplete {tag} references")
        result[dest] = ids
    return result


def edition(name: str, xml_bytes: bytes, txt_bytes: bytes, meta: dict) -> dict:
    xml = ET.fromstring(xml_bytes)
    notice = xml_bytes.decode("utf-8").split("<!--", 1)[1].split("-->", 1)[0].strip()
    require("Tanzil Quran Text" in notice and "TERMS OF USE:" in notice, f"Missing {name} notice")
    require(txt_bytes.endswith((notice + "\n").encode("utf-8")), f"{name} copyright mismatch")
    verses = []
    basmalas = {}
    numbered = []
    for chapter in indexed(xml, 114):
        surah = int(chapter.attrib["index"])
        item = meta["surahs"][surah - 1]
        require(item["nameAr"] == chapter.attrib["name"], f"Unexpected surah name #{surah}")
        for verse in indexed(chapter, item["ayahCount"]):
            ayah = int(verse.attrib["index"])
            text = verse.attrib["text"]
            require(bool(text.strip()), f"Empty {name} {surah}:{ayah}")
            basmala = verse.attrib.get("bismillah")
            require(bool(basmala) == (ayah == 1 and surah not in (1, 9)), f"Unexpected basmala {surah}:{ayah}")
            if basmala:
                basmalas[str(surah)] = basmala
            verses.append(text)
            opening = basmala + " " if basmala else ""
            numbered.append(f"{surah}|{ayah}|{opening}{text}")
    require(len(verses) == 6236 and len(basmalas) == 112, f"Incomplete {name}")
    require(txt_bytes.decode("utf-8").splitlines()[:6236] == numbered, f"{name} text did not round-trip")
    if name == "uthmani":
        require([n for n, v in enumerate(verses, 1) if "۩" in v] == meta["sajdahs"], "Sajdah mismatch")
    return {
        "notice": notice,
        "source": "https://tanzil.net/",
        "basmalas": basmalas,
        "verses": verses,
    }


def main() -> None:
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--download", action="store_true", help="Fetch pinned files from Tanzil instead of the local cache")
    args.add_argument("--check", action="store_true", help="Compare checked-in data without updating it")
    options = args.parse_args()
    files = {name: read_source(name, options.download) for name in SOURCES}
    generated = {"metadata": metadata(files["quran-data.xml"])}
    for name in ("uthmani", "simple-clean"):
        generated[name] = edition(name, files[name + ".xml"], files[name + ".txt"], generated["metadata"])
    OUTPUT.mkdir(exist_ok=True)
    for name, value in generated.items():
        path = OUTPUT / (name + ".json")
        data = (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        if options.check:
            require(json.loads(path.read_bytes()) == value, f"{path.name} differs from source")
        else:
            path.write_bytes(data)
        print(f"{path.name}: {hashlib.sha256(data).hexdigest()}")
    print("Verified 114 surahs, 6236 verses per edition, 112 opening basmalas, 604 pages, 30 juzs and 240 quarters.")


if __name__ == "__main__":
    main()
