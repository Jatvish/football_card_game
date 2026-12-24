"""Uploads the player photos to your Roblox account and connects them to the Roblox cards.

Roblox games can only show images that are uploaded to Roblox. This converts public/players/*.webp
to PNG, uploads each one as a Decal with Roblox Open Cloud, and writes the ids to
roblox/src/shared/Photos.lua. It skips photos already listed there, so it can be run again.

You need:
  1. An Open Cloud API key from create.roblox.com > Open Cloud > API Keys, with the Assets API
     allowed to read and write. Save it in a file called roblox-api-key.txt next to this repo's
     folder or inside it, or set ROBLOX_API_KEY. Never commit it.
  2. Your Roblox user id (the number in your profile's web address).

Run: python scripts/upload-roblox-photos.py <your user id>
Then: node scripts/build-roblox-place.mjs
Needs Python 3 with Pillow (pip install pillow).
"""
import io, json, os, re, sys, time, urllib.error, urllib.request, uuid
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'roblox/src/shared/Photos.lua'
API = 'https://apis.roblox.com/assets/v1'


def api_key():
    if os.environ.get('ROBLOX_API_KEY'):
        return os.environ['ROBLOX_API_KEY'].strip()
    for p in (ROOT / 'roblox-api-key.txt', ROOT.parent / 'roblox-api-key.txt'):
        if p.exists():
            return p.read_text(encoding='utf-8').strip()
    sys.exit('No API key: put it in roblox-api-key.txt or set ROBLOX_API_KEY.')


def request(method, url, key, body=None, content_type=None):
    req = urllib.request.Request(url, data=body, method=method, headers={'x-api-key': key, **({'Content-Type': content_type} if content_type else {})})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read() or b'{}')
        except urllib.error.HTTPError as e:
            if e.code == 429 or e.code >= 500:
                time.sleep(5 * (attempt + 1))
                continue
            raise SystemExit(f'Roblox said {e.code}: {e.read().decode(errors="replace")[:300]}')
    raise SystemExit('Roblox kept refusing; try again later.')


def upload(key, user, card):
    png = io.BytesIO()
    Image.open(ROOT / 'public' / card['photo']['src'].lstrip('/')).convert('RGB').save(png, 'PNG')
    meta = {'assetType': 'Decal', 'displayName': f"Final Whistle {card['name']}"[:50],
            'description': f"Photo: {card['photo']['author']}, {card['photo']['license']}"[:1000],
            'creationContext': {'creator': {'userId': str(user)}}}
    b = uuid.uuid4().hex
    body = (f'--{b}\r\nContent-Disposition: form-data; name="request"\r\nContent-Type: application/json\r\n\r\n{json.dumps(meta)}\r\n'
            f'--{b}\r\nContent-Disposition: form-data; name="fileContent"; filename="{card["id"]}.png"\r\nContent-Type: image/png\r\n\r\n').encode() + png.getvalue() + f'\r\n--{b}--\r\n'.encode()
    op = request('POST', API + '/assets', key, body, 'multipart/form-data; boundary=' + b)
    op_id = op.get('operationId') or op.get('path', '').split('/')[-1]
    for _ in range(30):
        if op.get('done'):
            return op['response']['assetId']
        time.sleep(2)
        op = request('GET', f'{API}/operations/{op_id}', key)
    raise SystemExit(f'{card["name"]}: Roblox did not finish the upload in time; run the script again.')


def write(ids):
    lines = '\n'.join(f'  {k} = {v},' for k, v in sorted(ids.items()))
    text = OUT.read_text(encoding='utf-8')
    OUT.write_text(re.sub(r'Photos\.ids = \{.*?\n\}', 'Photos.ids = {\n' + lines + '\n}', text, flags=re.S), encoding='utf-8')


def main():
    if len(sys.argv) < 2 or not sys.argv[1].isdigit():
        sys.exit('Usage: python scripts/upload-roblox-photos.py <your Roblox user id>')
    user, key = sys.argv[1], api_key()
    ids = {k: int(v) for k, v in re.findall(r'\b([A-Z]\d\d) = (\d+),', OUT.read_text(encoding='utf-8'))}
    cards = [c for c in json.loads((ROOT / 'data/players.json').read_text(encoding='utf-8'))['cards'] if c.get('photo')]
    todo = [c for c in cards if c['id'] not in ids]
    print(f'{len(ids)} already uploaded, {len(todo)} to go.')
    for i, c in enumerate(todo, 1):
        ids[c['id']] = int(upload(key, user, c))
        write(ids)
        print(f'{i}/{len(todo)} {c["name"]} -> {ids[c["id"]]}', flush=True)
        time.sleep(1.2)
    print('Done. Now run: node scripts/build-roblox-place.mjs')


if __name__ == '__main__':
    main()
