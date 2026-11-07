"""Refresh the bundled OSRS Wiki recipe snapshot (requires mwparserfromhell).

Run with Python after installing requests and mwparserfromhell. Public Wiki text
is CC BY-NC-SA; each imported recipe retains its source and any conditions.
"""
import json
import os
import re
import time
from pathlib import Path
import requests
import mwparserfromhell

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path(os.environ.get("WIKI_RECIPE_CACHE", "/tmp/recipe-audit/pages"))
CACHE.mkdir(parents=True, exist_ok=True)
SESSION = requests.Session()
SESSION.headers["User-Agent"] = "GPPilot recipe catalogue audit (https://gppilot.lovable.app)"
API = "https://oldschool.runescape.wiki/api.php"

def get(params):
    for attempt in range(5):
        try:
            response = SESSION.get(API, params={"format": "json", **params}, timeout=45)
            response.raise_for_status()
            result = response.json()
            if "error" in result:
                raise ValueError(result["error"])
            return result
        except (requests.RequestException, ValueError):
            if attempt == 4:
                raise
            time.sleep(2 ** attempt)

def plain(value):
    return mwparserfromhell.parse(str(value)).strip_code().strip()

def quantity(value):
    text = str(value).strip().replace(",", "")
    if not re.fullmatch(r"\d+(?:\.\d+)?", text):
        return None
    number = float(text)
    return number if number > 0 else None

def main():
    mapping = SESSION.get("https://prices.runescape.wiki/api/v1/osrs/mapping", timeout=45).json()
    names = {item["name"].lower(): item["name"] for item in mapping}
    titles = list(names.values())
    recipes, seen, skipped = [], set(), 0
    for offset in range(0, len(titles), 50):
        path = CACHE / f"{offset}.json"
        if path.exists():
            result = json.loads(path.read_text())
        else:
            result = get({"action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main", "redirects": 1, "titles": "|".join(titles[offset:offset + 50])})
            path.write_text(json.dumps(result))
            time.sleep(0.15)
        for page in result.get("query", {}).get("pages", {}).values():
            revisions = page.get("revisions", [])
            if not revisions:
                continue
            text = revisions[0].get("slots", {}).get("main", {}).get("*", "")
            for template in mwparserfromhell.parse(text).filter_templates():
                if str(template.name).strip().lower() != "recipe":
                    continue
                fields = {str(param.name).strip().lower(): str(param.value).strip() for param in template.params}
                inputs, outputs, coins, valid = [], [], 0, True
                for prefix, target in [("mat", inputs), ("output", outputs)]:
                    for i in range(1, 30):
                        key = f"{prefix}{i}"
                        if key not in fields:
                            continue
                        raw_name = plain(fields[key])
                        qty = quantity(fields.get(key + "quantity", "1"))
                        canonical = names.get(raw_name.lower())
                        if qty is None:
                            valid = False
                        elif prefix == "mat" and raw_name == "Coins":
                            coins += qty
                        elif raw_name and not any(char in raw_name for char in "{}|"):
                            target.append({"name": canonical or raw_name, "qty": qty})
                        else:
                            valid = False
                if not valid or not inputs or not outputs or not any(line["name"].lower() in names for line in inputs + outputs):
                    skipped += 1
                    continue
                skills = [f"{plain(fields[f'skill{i}'])} {plain(fields.get(f'skill{i}lvl', ''))}".strip() for i in range(1, 8) if plain(fields.get(f"skill{i}", ""))]
                method = plain(fields.get("facilities", ""))
                subtitle = plain(fields.get("output1subtxt", ""))
                conditions = [plain(value) for key, value in fields.items() if key in ("notes", "ticksnote") or key.endswith(("quantitynote", "itemnote"))]
                conditions = list(dict.fromkeys(value for value in conditions if value))
                identity = json.dumps([sorted((x["name"], x["qty"]) for x in inputs), sorted((x["name"], x["qty"]) for x in outputs), coins, method, subtitle, conditions])
                if identity in seen:
                    continue
                seen.add(identity)
                recipe = {"name": f"Making {outputs[0]['name']}" + (f" ({subtitle or method})" if subtitle or method else ""), "category": skills[0].split()[0] if skills else "Processing", "inputs": inputs, "outputs": outputs, "source": "https://oldschool.runescape.wiki/w/" + requests.utils.quote(page["title"].replace(" ", "_"), safe=""), "members": fields.get("members", "").lower() == "yes"}
                if skills:
                    recipe["skill"] = " + ".join(skills)
                if method or subtitle:
                    recipe["method"] = subtitle or method
                ticks = quantity(fields.get("ticks", ""))
                # Multi-item actions and conditional yields cannot safely imply a per-item time/profit.
                if ticks and not any("inventory" in c.lower() or "multiple bars" in c.lower() for c in conditions):
                    recipe["time"] = round(ticks * 0.6, 2)
                tools = plain(fields.get("tools", ""))
                if tools and tools.lower() != "none":
                    recipe["tools"] = [tools]
                if coins:
                    recipe["extra"] = {"label": "Coins", "gp": coins}
                if conditions:
                    recipe["notes"] = " · ".join(conditions)
                if any("chance" in c.lower() or "probability" in c.lower() for c in conditions):
                    recipe["conditional"] = True
                recipes.append(recipe)
        print(f"{min(offset + 50, len(titles))}/{len(titles)} items; {len(recipes)} recipes", flush=True)
    # Unique stable labels are needed for favorites and row expansion.
    counts = {}
    for recipe in recipes:
        label = recipe["name"]
        counts[label] = counts.get(label, 0) + 1
        if counts[label] > 1:
            recipe["name"] += f" — variant {counts[label]}"
    output = ROOT / "src/lib/wiki-recipes.json"
    output.write_text(json.dumps({"source": "OSRS Wiki (CC BY-NC-SA)", "itemCount": len(titles), "skippedTemplates": skipped, "recipes": recipes}, ensure_ascii=False, indent=2) + "\n")
    print(f"Saved {len(recipes)} recipes to {output}")

if __name__ == "__main__":
    main()