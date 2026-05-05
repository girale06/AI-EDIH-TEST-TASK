# GraphMind — Interaktív Tudásgráf Feltáró

A **GraphMind** egy innovatív eszköz, amely PDF dokumentumokból kinyert szövegek alapján, a **Gemini API** segítségével automatikusan épít fel strukturált **tudásgráfokat** (knowledge graphs). Az entitások közötti összefüggéseket egy látványos, **interaktív D3.js alapú vizualizáción** keresztül fedezheted fel.

## Előfeltételek

A futtatáshoz az alábbi környezeti elemekre lesz szükséged:
*   **Node.js** (LTS verzió javasolt)
*   **Python 3.10+**

## Lokális futtatás és beállítás

### 1. Frontend függőségek telepítése
```bash
npm install
```

### 2. Python környezet és Backend csomagok
Hozz létre egy virtuális környezetet, majd telepítsd a szükséges könyvtárakat:
```bash
python3 -m venv .venv
source .venv/bin/activate   # Windows esetén: .venv\Scripts\activate
pip install -r requirements.txt
```

### 3. Környezeti változók konfigurálása
Hozz létre egy `.env` vagy `.env.local` fájlt a projekt gyökérkönyvtárában az alábbi kulcsokkal:

*   `GEMINI_API_KEY`: **Kötelező.** A Google AI Studio-ban generált API kulcsod.
*   `GEMINI_GRAPH_MODEL`: Opcionális. Az alapértelmezett modell: `gemini-2.5-flash` (a stabil működéshez ez ajánlott a free tier-ben).

### 4. A rendszer indítása
A futtatáshoz **két külön terminálra** lesz szükséged a gyökérkönyvtárból indítva:

*   **Backend:** `npm run dev:api`
    *   Elindítja a **FastAPI** szervert (uvicorn) a **3000**-es porton.
    *   Végpontok: `/api/extract-text`, `/api/build-graph`.
*   **Frontend:** `npm run dev`
    *   Elindítja a **Vite** fejlesztői szervert az **5173**-as porton.
    *   A Vite beépített proxy-n keresztül továbbítja az `/api` kéréseket a backendnek.

A böngészőben nyisd meg a következőt: **http://localhost:5173**

---

## Production

Az éles verzió elkészítéséhez futtasd az `npm run build` parancsot, amely legenerálja a statikus fájlokat a `dist/` mappába.

Éles környezetben (pl. Nginx vagy Apache használatával) állíts be egy **reverse proxy**-t, amely az `/api` útvonalakat a FastAPI alkalmazáshoz (`uvicorn backend.main:app`) irányítja, míg a többi kérést a statikus frontend fájlokhoz.

---

## Technológiai architektúra

*   **Szövegfeldolgozás:** Python alapú **FastAPI** keretrendszer és **pypdf** könyvtár.
*   **LLM Intelligencia:** **Google Gemini API** (entitás-kinyerés és kapcsolat-meghatározás a Python rétegben).
*   **Felhasználói felület:** Modern **React** keretrendszer **Vite** környezetben, **D3.js** motorral hajtott grafikus megjelenítéssel.

## Fejlesztés

Fejlesztéshez felhasznált technológiák:

* **Google AI Studio**: interaktív frontend és projekt struktúra létrehozása
* **Cursor Composer 2 Fast**: debuggolás és mini python backend kialakítása