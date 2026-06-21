import json, sys
sys.stdout.reconfigure(encoding='utf-8')
from pathlib import Path

f = list(Path('data').glob('12.29*'))[0]
d = json.loads(f.read_text(encoding='utf-8'))
print('Type:', type(d))
if isinstance(d, dict):
    print('Keys:', list(d.keys()))
elif isinstance(d, list):
    print('List length:', len(d))
    if d:
        print('First item keys:', list(d[0].keys()) if isinstance(d[0], dict) else type(d[0]))
