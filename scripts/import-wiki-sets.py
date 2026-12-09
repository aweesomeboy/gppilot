"""Refresh GE set contents from OSRS Wiki Item set (CC BY-NC-SA 3.0)."""
import json
import re
import urllib.request
from pathlib import Path

url = 'https://oldschool.runescape.wiki/w/Item_set?action=raw'
request = urllib.request.Request(url, headers={'User-Agent': 'Flipstone recipe importer'})
text = urllib.request.urlopen(request, timeout=60).read().decode()
sets = {}
for block in re.split(r'\n\|-\n', text):
    name = re.search(r'\{\{plinkt\|([^}|]+)', block)
    pieces = re.search(r'vardefineecho:pieces\|(.+)', block)
    if not name or not pieces:
        continue
    expression = pieces[1]
    if '*' in expression or '/' in expression:
        raise ValueError('Review non-unit quantities: ' + name[1])
    components = re.findall(r'\{\{GEP\|([^}]+)\}\}', expression)
    if len(components) < 2:
        raise ValueError('Missing components: ' + name[1])
    if name[1] in sets and sets[name[1]] != components:
        raise ValueError('Conflicting components: ' + name[1])
    sets[name[1]] = components
out = {'source': 'https://oldschool.runescape.wiki/w/Item_set', 'license': 'CC BY-NC-SA 3.0', 'sets': [{'name': name, 'components': components} for name, components in sets.items()]}
Path('src/lib/wiki-sets.json').write_text(json.dumps(out, indent=2) + '\n')
print(f'Imported {len(sets)} sets, with both exchange directions.')
