#!/usr/bin/env python3
# Baja las 78 cartas Rider-Waite-Smith (1909, dominio público) de Wikimedia Commons a
# tmp/tarot/<id>.jpg, con los ids de convex/corpus/tarot.json. Idempotente.
# Correr desde la raíz: python3 scripts/tarot-imagenes.py
import json, os, time, urllib.parse, urllib.request

UA = {"User-Agent": "tarot-deck-fetch/1.0"}
MAYORES = ["Fool", "Magician", "High Priestess", "Empress", "Emperor", "Hierophant", "Lovers",
           "Chariot", "Strength", "Hermit", "Wheel of Fortune", "Justice", "Hanged Man", "Death",
           "Temperance", "Devil", "Tower", "Star", "Moon", "Sun", "Judgement", "World"]
PALOS = {"bastos": "Wands", "copas": "Cups", "espadas": "Swords", "oros": "Pents"}

def get(url, intentos=5):
    for i in range(intentos):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA)).read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or i == intentos - 1: raise
            time.sleep(30 * (i + 1))  # límite de Commons: esperar y reintentar

cartas = {f"m{i:02d}": f"File:RWS Tarot {i:02d} {n}.jpg" for i, n in enumerate(MAYORES)}
cartas |= {f"{p}-{n:02d}": f"File:{en}{n:02d}.jpg" for p, en in PALOS.items() for n in range(1, 15)}
listo = lambda k: os.path.exists(f"tmp/tarot/{k}.jpg") and os.path.getsize(f"tmp/tarot/{k}.jpg") > 0
faltan = {k: t for k, t in cartas.items() if not listo(k)}
os.makedirs("tmp/tarot", exist_ok=True)

por_titulo = {t: k for k, t in faltan.items()}
items = list(faltan.values())
for i in range(0, len(items), 50):  # la API acepta 50 títulos por consulta
    q = urllib.parse.urlencode({"action": "query", "prop": "imageinfo", "iiprop": "url",
                                "iiurlwidth": 600, "format": "json", "titles": "|".join(items[i:i + 50])})
    data = json.loads(get(f"https://commons.wikimedia.org/w/api.php?{q}"))
    norm = {n["to"]: n["from"] for n in data["query"].get("normalized", [])}
    for p in data["query"]["pages"].values():
        k = por_titulo[norm.get(p["title"], p["title"])]
        open(f"tmp/tarot/{k}.jpg", "wb").write(get(p["imageinfo"][0]["thumburl"]))
        print(k, "←", p["title"])
        time.sleep(1)
print(len(os.listdir("tmp/tarot")), "cartas")
