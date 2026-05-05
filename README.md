# GraphMind — ismeretfájl feltáró

PDF dokumentumokból szöveget nyer ki, egy **Gemini API** felhívásával **ismeretfájat** állít elő (entitások és kapcsolatok), majd egy **interaktív D3-megjelenítőn** játszhatsz rá.

## Követelmények

- Node.js (LTS ajánlott)
- Python 3.10+

## Lokális futtatás

1. **Frontend függőségek**

   ```bash
   npm install
   ```

2. **Python környezet és API csomagok**

   ```bash
   python3 -m venv .venv
   source .venv/bin/activate   # Windows: .venv\Scripts\activate
   pip install -r requirements.txt
   ```

3. **API kulcs a projekt gyökerében** állítsd be a `.env` vagy `.env.local` fájlban (ugyanazzal a kulccsal töltődik a háttér-szerver indításakor):

   - `GEMINI_API_KEY` — kötelező
   - `GEMINI_GRAPH_MODEL` — opcionális (alapértelmezés: `gemini-2.0-flash`)

   A változtatások hatásához indítsd újra a `npm run dev:api` folyamatot.

4. **Két terminál**, a tároló gyökérkönyvtárából:

   - Backend: `npm run dev:api` — FastAPI és uvicorn a **3000**-es porton (`/api/extract-text`, `/api/build-graph`)

   - Frontend: `npm run dev` — Vite a **5173**-as porton; az `/api` útvonalat a Vite proxyn át küldi a háttér-szervernek

5. Böngészőben nyisd meg: **http://localhost:5173**

## Production build

A `npm run build` kimappolja az állományokat a `dist/` mappába. Az éles környezetben állíts be egy fordító proxyt, ami az `/api` elérési utakat ugyanehhez a FastAPI alkalmazásnak (`uvicorn backend.main:app`) továbbítja, külön kiszolgálóra vagy közös infra mellett — ahogy az architektúrád diktálja.

## Architektúra röviden

- PDF szöveg: **FastAPI + pypdf**
- Graf generálás: **Google Gemini** (kulcs és hívás a Python rétegben)
- Felület: **React + Vite + D3**
